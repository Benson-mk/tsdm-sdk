<?php

// Verify failure modes against actual InnoDB and the pinned schema. This is a
// disposable lab, with no authentication endpoint or connect-to-site option.
const CUTOFF = 1700000000;
mysqli_report(MYSQLI_REPORT_ERROR | MYSQLI_REPORT_STRICT);

function connectLab(): mysqli {
    $db = mysqli_init();
    $db->options(MYSQLI_OPT_INT_AND_FLOAT_NATIVE, true);
    $db->real_connect('database', 'notice_cutoff', getenv('TSDM_NOTICE_DB_KEY'), 'notice_cutoff');
    $db->query('SET SESSION innodb_lock_wait_timeout = 1');
    return $db;
}

function expectThat(bool $condition, string $expectation): void {
    if (!$condition) {
        throw new RuntimeException($expectation);
    }
}

function seedMember(mysqli $db, int $uid, int $newprompt): void {
    $db->query("INSERT INTO pre_common_member (uid, username, loginname, newprompt, newpm) VALUES ($uid, 'fixture$uid', 'fixture$uid', $newprompt, 7)");
    if ($newprompt > 0) {
        $serialized = serialize(['system' => $newprompt]);
        $statement = $db->prepare('INSERT INTO pre_common_member_newprompt (uid, data) VALUES (?, ?)');
        $statement->bind_param('is', $uid, $serialized);
        $statement->execute();
    }
}

function addNotice(mysqli $db, int $uid, int $dateline, int $new = 1): int {
    $db->query("INSERT INTO pre_home_notification (uid, `type`, `new`, note, dateline, from_id, from_idtype, from_num, category) VALUES ($uid, 'system', $new, 'fixture', $dateline, 8, 'fixture', 1, 3)");
    return $db->insert_id;
}

function readRows(mysqli $db, int $uid): array {
    return $db->query("SELECT id, dateline, `new`, from_num FROM pre_home_notification WHERE uid = $uid ORDER BY id")->fetch_all(MYSQLI_ASSOC);
}

function visibleCounters(mysqli $db, int $uid): array {
    $member = $db->query("SELECT newprompt, newpm FROM pre_common_member WHERE uid = $uid")->fetch_assoc();
    $prompt = $db->query("SELECT data FROM pre_common_member_newprompt WHERE uid = $uid")->fetch_row();
    return ['notice' => $member['newprompt'], 'pm' => $member['newpm'], 'categories' => $prompt ? unserialize($prompt[0], ['allowed_classes' => false]) : []];
}

function selectUnreadForUpdate(mysqli $db, int $uid): array {
    return $db->query("SELECT id, dateline FROM pre_home_notification FORCE INDEX (`uid`) WHERE uid = $uid AND `new` = 1 FOR UPDATE")->fetch_all(MYSQLI_ASSOC);
}

function lockUnread(mysqli $db, int $uid, bool $gapLocks = true): array {
    $db->query('SET TRANSACTION ISOLATION LEVEL '.($gapLocks ? 'REPEATABLE READ' : 'READ COMMITTED'));
    $db->begin_transaction();
    return selectUnreadForUpdate($db, $uid);
}

function stageClear(mysqli $db, int $uid): void {
    $db->query("UPDATE pre_home_notification SET `new` = 0, from_num = 0 WHERE uid = $uid AND `new` = 1");
    $db->query("DELETE FROM pre_common_member_newprompt WHERE uid = $uid");
    $db->query("UPDATE pre_common_member SET newprompt = 0 WHERE uid = $uid");
}

function clearLocked(mysqli $db, int $uid): void {
    stageClear($db, $uid);
    $db->commit();
}

function conditionalClear(mysqli $db, int $uid): string {
    return decideClear($db, $uid, lockUnread($db, $uid));
}

function decideClear(mysqli $db, int $uid, array $unread): string {
    foreach ($unread as $row) {
        if ($row['dateline'] >= CUTOFF) {
            $db->rollback();
            return 'newer-unread';
        }
    }
    clearLocked($db, $uid);
    return 'cleared';
}

function expectLockWait(callable $statement, string $description): void {
    try {
        $statement();
    } catch (mysqli_sql_exception $exception) {
        expectThat($exception->getCode() === 1205, $description.' must report a lock wait timeout');
        return;
    }
    throw new RuntimeException($description.' ran while the guard held its range lock');
}

// Candidate coordination on the actual stock member row. This sample exercises
// one system category and leaves other writer and category policies to staging.
function lockMember(mysqli $db, int $uid): void {
    $db->query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
    $db->begin_transaction();
    $present = $db->query("SELECT uid FROM pre_common_member WHERE uid = $uid FOR UPDATE")->fetch_row();
    expectThat($present === [$uid], 'The notice owner must exist');
}

function publishWithinAuthority(mysqli $db, int $uid, int $dateline, ?int $previousId = null): void {
    lockMember($db, $uid);
    if ($previousId === null) {
        addNotice($db, $uid, $dateline);
    } else {
        $db->query("UPDATE pre_home_notification SET `new` = 1, dateline = $dateline, from_num = from_num + 1 WHERE id = $previousId AND uid = $uid");
        expectThat($db->affected_rows === 1, 'The candidate writer must re-flag the exact row');
    }
    // The fixture uses the system category only. Persist both prompt projections
    // before releasing the member-row lock, leaving the separate PM field alone.
    $unread = count(selectUnreadForUpdate($db, $uid));
    $db->query("UPDATE pre_common_member SET newprompt = $unread WHERE uid = $uid");
    $categories = serialize(['system' => $unread]);
    $statement = $db->prepare('REPLACE INTO pre_common_member_newprompt (uid, data) VALUES (?, ?)');
    $statement->bind_param('is', $uid, $categories);
    $statement->execute();
    $db->commit();
}

$ack = connectLab();
$writer = connectLab();
$observer = connectLab();
$schema = file_get_contents('/stock/sql_install.php');
foreach (['pre_common_member', 'pre_common_member_newprompt', 'pre_home_notification'] as $name) {
    expectThat(preg_match('/^CREATE TABLE '.$name.'\s*\(.*?\) ENGINE = InnoDB;/ms', $schema, $match) === 1, 'Missing stock InnoDB table '.$name);
    $ack->query($match[0]);
}

// A matching timestamp defers every row and all prompt state. Test a later
// timestamp and a previously observed ID re-flagged at the boundary separately.
$after = CUTOFF + 1;
foreach ([101 => CUTOFF, 102 => $after, 103 => CUTOFF] as $uid => $dateline) {
    seedMember($ack, $uid, 2);
    addNotice($ack, $uid, CUTOFF - 3);
    if ($uid === 103) {
        $previousId = addNotice($ack, $uid, CUTOFF - 2);
        $writer->query("UPDATE pre_home_notification SET dateline = $dateline, `new` = 1 WHERE id = $previousId");
    } else {
        addNotice($ack, $uid, $dateline);
    }
    $prior = readRows($observer, $uid);
    expectThat(conditionalClear($ack, $uid) === 'newer-unread', 'A boundary row must veto the clear');
    $fresh = readRows($observer, $uid);
    expectThat($fresh === $prior, 'The entire unread set must survive a veto');
    expectThat(visibleCounters($observer, $uid) === ['notice' => 2, 'pm' => 7, 'categories' => ['system' => 2]], 'A veto must preserve both prompt surfaces');
    if ($uid === 103) expectThat($fresh[1]['id'] === $previousId, 'The veto must also work for a re-flagged known ID');
}

seedMember($ack, 201, 2);
addNotice($ack, 201, CUTOFF - 2);
addNotice($ack, 201, CUTOFF - 1);
expectThat(conditionalClear($ack, 201) === 'cleared', 'Older-only unread rows must clear');
expectThat(array_column(readRows($observer, 201), 'new') === [0, 0], 'The clear must retain the history rows');
expectThat(array_column(readRows($observer, 201), 'from_num') === [0, 0], 'The clear must reset the grouped count');
expectThat(visibleCounters($observer, 201) === ['notice' => 0, 'pm' => 7, 'categories' => []], 'The clear must preserve the distinct PM badge');
expectThat(array_column(readRows($observer, 101), 'new') === [1, 1], 'Other members must be untouched');

// Actual lock-wait controls. There are three inserts/updates to discriminate:
// insertion next to existing unread, insertion into an empty unread range and
// changing an entirely separate secondary-index entry from read to unread.
seedMember($ack, 301, 1);
$unreadId = addNotice($ack, 301, CUTOFF - 1);
$readId = addNotice($ack, 301, CUTOFF - 2, 0);
lockUnread($ack, 301);
expectLockWait(fn () => addNotice($writer, 301, CUTOFF), 'New insert at the cutoff');
expectLockWait(fn () => $writer->query("UPDATE pre_home_notification SET `new` = 1, dateline = $after WHERE id = $readId"), 'Re-flag of a read row');
expectLockWait(fn () => $writer->query("UPDATE pre_home_notification SET dateline = $after WHERE id = $unreadId"), 'Refresh of a locked unread row');
$ack->rollback();

seedMember($ack, 302, 0);
expectThat(lockUnread($ack, 302) === [], 'The unread range must start empty');
expectLockWait(fn () => addNotice($writer, 302, CUTOFF), 'Insert into the empty UID range');
$ack->rollback();

seedMember($ack, 303, 0);
expectThat(lockUnread($ack, 303, false) === [], 'The control range must start empty');
$id = addNotice($writer, 303, CUTOFF);
clearLocked($ack, 303);
$phantom = readRows($observer, 303)[0];
expectThat($phantom['id'] === $id && $phantom['new'] === 0, 'Under READ COMMITTED a cutoff insert can slip past the check and be incorrectly cleared');

// Reproduce the stock two-stage re-flag order: a nonlocking oldnote read and
// a later write whose counter branch is driven by that saved oldnote value.
seedMember($ack, 401, 1);
$grouped = addNotice($ack, 401, CUTOFF - 1);
$preimage = $writer->query("SELECT `new` FROM pre_home_notification WHERE id = $grouped")->fetch_assoc();
expectThat($preimage['new'] === 1, 'Stock re-flag must observe the old unread state');
expectThat(conditionalClear($ack, 401) === 'cleared', 'The complete clear commits between writer stages');
$writer->query("UPDATE pre_home_notification SET `new` = 1, dateline = $after, from_num = 2 WHERE id = $grouped");
if (empty($preimage['new'])) {
    $writer->query('UPDATE pre_common_member SET newprompt = newprompt + 1 WHERE uid = 401');
}
$reflagRows = readRows($observer, 401);
$reflagProjection = visibleCounters($observer, 401);
expectThat($reflagRows[0]['id'] === $grouped && $reflagRows[0]['new'] === 1, 'The grouped row must be unread again');
expectThat($reflagProjection === ['notice' => 0, 'pm' => 7, 'categories' => []], 'The saved preimage allows a missing badge even after an atomic clear');

// Stock inserts can expose the unread row before their following counter SQL.
seedMember($ack, 402, 0);
addNotice($writer, 402, CUTOFF - 1);
expectThat(conditionalClear($ack, 402) === 'cleared', 'The row is present during the writer’s split operation');
$writer->query('UPDATE pre_common_member SET newprompt = newprompt + 1 WHERE uid = 402');
$categories = serialize(['system' => 1]);
$statement = $writer->prepare('INSERT INTO pre_common_member_newprompt (uid, data) VALUES (402, ?)');
$statement->bind_param('s', $categories);
$statement->execute();
expectThat(readRows($observer, 402)[0]['new'] === 0, 'The old inserted notice has been acknowledged');
$splitProjection = visibleCounters($observer, 402);
expectThat($splitProjection === ['notice' => 1, 'pm' => 7, 'categories' => ['system' => 1]], 'The deferred stock projection causes a phantom badge');

// A saved category map can also overwrite a newer aggregate independently of
// the total count. This is the stock writer's separate read and write of data.
seedMember($ack, 403, 1);
addNotice($ack, 403, CUTOFF - 2);
addNotice($writer, 403, CUTOFF - 1);
$writer->query('UPDATE pre_common_member SET newprompt = newprompt + 1 WHERE uid = 403');
$oldMap = visibleCounters($writer, 403)['categories'];
expectThat($oldMap === ['system' => 1], 'The split writer retains old category state');
expectThat(conditionalClear($ack, 403) === 'cleared', 'Acknowledge before that writer resumes');
publishWithinAuthority($observer, 403, CUTOFF);
$oldMap['system']++;
$staleMap = serialize($oldMap);
$statement = $writer->prepare('UPDATE pre_common_member_newprompt SET data = ? WHERE uid = 403');
$statement->bind_param('s', $staleMap);
$statement->execute();
$mapProjection = visibleCounters($observer, 403);
expectThat($mapProjection === ['notice' => 1, 'pm' => 7, 'categories' => ['system' => 2]], 'A delayed stock category write replaces the fresh map');
expectThat(array_column(readRows($observer, 403), 'new') === [0, 0, 1], 'Only one row is unread despite the stale category count');

// Positive control for a coordinated race. If acknowledgment wins, the writer
// observes the acknowledged row after acquiring the same member lock and
// publishes a new prompt in the same transaction as its change to the row.
seedMember($ack, 501, 1);
$shared = addNotice($ack, 501, CUTOFF - 1);
lockMember($ack, 501);
$checked = selectUnreadForUpdate($ack, 501);
expectLockWait(fn () => lockMember($writer, 501), 'Shared writer entry before reading oldnote');
$writer->rollback();
expectThat(decideClear($ack, 501, $checked) === 'cleared', 'The older notice clears before a new coordinated write');
publishWithinAuthority($writer, 501, CUTOFF, $shared);
expectThat(readRows($observer, 501)[0]['new'] === 1, 'The coordinated writer leaves the new occurrence unread');
expectThat(visibleCounters($observer, 501) === ['notice' => 1, 'pm' => 7, 'categories' => ['system' => 1]], 'The coordinated writer also restores the correct badge');

seedMember($ack, 502, 1);
addNotice($ack, 502, CUTOFF - 1);
publishWithinAuthority($writer, 502, CUTOFF);
lockMember($ack, 502);
expectThat(decideClear($ack, 502, selectUnreadForUpdate($ack, 502)) === 'newer-unread', 'A coordinated cutoff insert wins and defers every row');
expectThat(array_column(readRows($observer, 502), 'new') === [1, 1], 'The older and new unread row both survive');
expectThat(visibleCounters($observer, 502) === ['notice' => 2, 'pm' => 7, 'categories' => ['system' => 2]], 'The veto preserves the coordinated writer’s prompt projections');

// Transaction rollback must restore both row and projection state. A legacy
// nontransactional notification table silently violates this prerequisite.
seedMember($ack, 601, 1);
$rollbackId = addNotice($ack, 601, CUTOFF - 1);
lockUnread($ack, 601);
stageClear($ack, 601);
$ack->rollback();
expectThat(readRows($observer, 601)[0]['new'] === 1, 'InnoDB restores the unread flag on rollback');
expectThat(visibleCounters($observer, 601) === ['notice' => 1, 'pm' => 7, 'categories' => ['system' => 1]], 'InnoDB restores both notice projections on rollback');
$ack->query('CREATE TABLE pre_legacy_notice LIKE pre_home_notification');
$ack->query('ALTER TABLE pre_legacy_notice ENGINE = MyISAM');
$ack->query("INSERT INTO pre_legacy_notice SELECT * FROM pre_home_notification WHERE id = $rollbackId");
$ack->begin_transaction();
$ack->query("UPDATE pre_legacy_notice SET `new` = 0 WHERE id = $rollbackId");
$ack->query('UPDATE pre_common_member SET newprompt = 0 WHERE uid = 601');
$ack->rollback();
$legacy = $observer->query("SELECT `new` FROM pre_legacy_notice WHERE id = $rollbackId")->fetch_row();
expectThat($legacy === [0] && visibleCounters($observer, 601)['notice'] === 1, 'MyISAM retains the row change despite rollback of the member counter');

echo json_encode([
    'engine' => $ack->server_info,
    'conditionalClear' => ['olderOnly' => 'cleared', 'atCutoff' => 'newer-unread', 'afterCutoff' => 'newer-unread', 'reflaggedId' => 'newer-unread'],
    'rangeLockWaits' => ['newInsert', 'readToUnread', 'refreshUnread', 'emptyRangeInsert'],
    'readCommitted' => 'incorrectly-cleared-cutoff-insert',
    'staleReflag' => $reflagProjection + ['unreadRows' => 1],
    'lateProjection' => $splitProjection + ['unreadRows' => 0],
    'staleCategoryMap' => $mapProjection + ['unreadRows' => 1],
    'rollback' => ['InnoDB' => 'restored', 'MyISAM' => 'partially-applied'],
    'sharedMemberLock' => ['writerWaits' => true, 'laterReflag' => visibleCounters($observer, 501), 'earlyCutoffInsert' => visibleCounters($observer, 502)],
], JSON_THROW_ON_ERROR | JSON_PRETTY_PRINT), PHP_EOL;
