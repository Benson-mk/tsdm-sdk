<?php

if (PHP_SAPI !== 'cli' || getcwd() !== '/forum' || !is_file('/forum/data/install.lock')) {
    exit(1);
}
const CURSCRIPT = 'fixture';
const APPTYPEID = 127;
define('EXPIRY_FIXTURE_OPERATION', $_SERVER['argv'][1] ?? '');
$_SERVER['REQUEST_METHOD'] = 'GET';
$_SERVER['REQUEST_URI'] = '/';
$_SERVER['HTTP_HOST'] = '127.0.0.1';
$_SERVER['REMOTE_ADDR'] = '127.0.0.1';
require '/forum/source/class/class_core.php';
set_exception_handler(static function (Throwable $failure): never {
    fwrite(STDERR, get_class($failure).' '.$failure->getCode().' '.$failure->getMessage().PHP_EOL);
    exit(1);
});
$app = C::app();
$app->init_user = $app->init_session = $app->init_cron = false;
$app->init();

function observedRows(string $sql, string $table, array $numeric): array {
    $rows = DB::fetch_all($sql, [$table]);
    foreach ($rows as &$row) {
        foreach ($numeric as $column) $row[$column] = (int)$row[$column];
        if (isset($row['id'])) $row['id'] = (string)$row['id'];
    }
    return $rows;
}

function observe(): array {
    return [
        'notices' => observedRows('SELECT id,uid,`new`,dateline,note,from_num FROM %t ORDER BY id', 'home_notification', ['uid','new','dateline','from_num']),
        'archive' => observedRows('SELECT pid,uid,fromuid,dateline,note FROM %t ORDER BY pid', 'home_pokearchive', ['pid','uid','fromuid','dateline']),
        'pending' => observedRows('SELECT uid,fromuid,dateline,note FROM %t ORDER BY uid,fromuid', 'home_poke', ['uid','fromuid','dateline']),
        'prompts' => observedRows('SELECT uid,newprompt,newpm FROM %t WHERE uid IN (1,2) ORDER BY uid', 'common_member', ['uid','newprompt','newpm']),
        'maps' => observedRows('SELECT uid,data FROM %t WHERE uid IN (1,2) ORDER BY uid', 'common_member_newprompt', ['uid']),
    ];
}

function seed(array $rows, int $clock, bool $exactArchive = false): void {
    DB::query('DELETE FROM %t', ['home_notification']);
    DB::query('DELETE FROM %t', ['home_pokearchive']);
    DB::query('DELETE FROM %t', ['home_poke']);
    foreach ($rows as [$uid, $new, $date, $label]) {
        $group = $label === 'Grouped candidate';
        DB::insert('home_notification', ['uid' => $uid, 'type' => $group ? 'post' : 'system',
            'new' => $new, 'dateline' => $date, 'note' => $label, 'category' => $group ? 1 : 3,
            'from_id' => $group ? 41 : 0, 'from_idtype' => $group ? 'post' : '', 'from_num' => 3]);
    }
    // The boundary case seeds and expires in one request. Separate
    // processes need margins so wall-clock drift cannot change the case.
    foreach ($exactArchive ? [-1, 0, 1] : [-3600, 3600, 7200] as $offset) {
        DB::insert('home_pokearchive', ['uid' => 1, 'fromuid' => 2, 'pokeuid' => 3,
            'dateline' => $clock - 7*86400 + $offset, 'note' => 'Archive '.$offset]);
    }
    DB::insert('home_poke', ['uid' => 1, 'fromuid' => 2, 'fromusername' => 'labmember',
        'dateline' => $clock - 8*86400, 'note' => 'Pending regardless of archive age']);
    foreach ([1 => [3, 7], 2 => [2, 4]] as $uid => [$total, $pm]) {
        DB::update('common_member', ['newprompt' => $total, 'newpm' => $pm], ['uid' => $uid]);
        DB::insert('common_member_newprompt', ['uid' => $uid, 'data' => serialize(['system' => $total])], false, true);
        table_common_member::t()->clear_cache($uid);
        table_common_member_newprompt::t()->clear_cache($uid);
    }
}

function optimizeCount(): int {
    $status = DB::fetch_first("SHOW SESSION STATUS LIKE 'Com_optimize'");
    return (int)$status['Value'];
}

$clock = TIMESTAMP;
$result = match (EXPIRY_FIXTURE_OPERATION) {
    'observe' => observe(),
    'check-hook' => ['candidateApplied' => str_contains(file_get_contents('/forum/source/child/cron/cron_cleannotification.php'),
        '\ForumNotice\expireNotices(TIMESTAMP);')],
    'boundary' => (static function () use ($clock, &$_G): array {
        $read = $clock - 2*86400;
        $unread = $clock - 30*86400;
        $rows = [[1, 0, $read-1, 'Read before cutoff'], [1, 0, $read, 'Read at cutoff'],
            [1, 0, $read+1, 'Read inside cutoff'], [1, 1, $unread-1, 'Unread before cutoff'],
            [1, 1, $unread, 'Unread at cutoff'], [1, 1, $unread+1, 'Unread inside cutoff'],
            [2, 1, $unread-1, 'Other unread before cutoff'], [2, 1, $unread, 'Other unread at cutoff'],
            [2, 2, $unread-1, 'Other flag'], [0, 0, $read-1, 'Zero UID']];
        for ($uid = 1000; $uid < 1140; $uid++) {
            $rows[] = [$uid, 1, $unread-1, 'Archived member'];
        }
        seed($rows, $clock, exactArchive: true);
        $before = observe();
        $optimized = optimizeCount();
        require '/forum/source/child/cron/cron_cleannotification.php';
        return ['clock' => $clock, 'before' => $before, 'after' => observe(), 'optimizeStatements' => optimizeCount() - $optimized];
    })(),
    'seed-overlap' => (static function () use ($clock): array {
        seed([[1, 0, $clock-3*86400, 'Old read'], [1, 1, $clock-3*86400, 'Transition candidate'],
            [1, 1, $clock-60, 'Recent unread'], [2, 1, $clock-31*86400, 'Other old unread'],
            [2, 1, $clock-60, 'Other recent unread']], $clock);
        return observe();
    })(),
    'seed-refresh' => (static function () use ($clock): array {
        seed([[1, 1, $clock-31*86400, 'Grouped candidate'], [2, 1, $clock-60, 'Other recent unread']], $clock);
        return observe();
    })(),
    'refresh' => (static function () use (&$_G): array {
        $_G['uid'] = 2;
        $_G['member'] = table_common_member::t()->fetch(2);
        $_G['username'] = $_G['member']['username'];
        helper_notification::notification_add(1, 'post', 'post_reply',
            ['from_id' => 41, 'from_idtype' => 'post', 'from_num' => 1, 'tid' => 41, 'subject' => 'Grouped expiry fixture'], 0, 1);
        return ['refreshed' => true];
    })(),
    'seed-failure' => (static function () use ($clock): array {
        seed([[1, 0, $clock-3*86400, 'First read'], [1, 1, $clock-31*86400, 'First unread'],
            [2, 0, $clock-3*86400, 'Second read'], [2, 1, $clock-31*86400, 'Second unread']], $clock);
        return observe();
    })(),
    'inject-failure' => (static function (): array {
        $table = DB::table('home_notification');
        DB::query("CREATE TRIGGER fixture_fail_expiry BEFORE DELETE ON `$table` FOR EACH ROW
            BEGIN IF OLD.uid = 2 AND OLD.`new` = 1 THEN
                SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Fixture expiration failure'; END IF; END");
        return [];
    })(),
    'restore' => (static function (): array {
        DB::query('DROP TRIGGER fixture_fail_expiry');
        return [];
    })(),
    'run' => (static function () use (&$_G): array {
        $optimized = optimizeCount();
        $completed = true;
        try {
            $completed = (require '/forum/source/child/cron/cron_cleannotification.php') !== false;
        } catch (mysqli_sql_exception|DbException $failure) {
            if ($failure->getCode() !== 1644 || !str_contains($failure->getMessage(), 'Fixture expiration failure')) throw $failure;
            $completed = false;
        } catch (RuntimeException $failure) {
            if ($failure->getMessage() !== 'Forum notice storage statement failed') throw $failure;
            $completed = false;
        }
        return ['completed' => $completed, 'optimizeStatements' => optimizeCount() - $optimized];
    })(),
    default => throw new RuntimeException('Unknown expiry fixture operation'),
};
echo json_encode($result, JSON_THROW_ON_ERROR), PHP_EOL;
