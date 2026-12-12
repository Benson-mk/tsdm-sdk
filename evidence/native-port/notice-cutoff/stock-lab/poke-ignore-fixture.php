<?php

if (PHP_SAPI !== 'cli' || getcwd() !== '/forum' || !is_file('/forum/data/install.lock')) {
    exit(1);
}
const CURSCRIPT = 'fixture';
const APPTYPEID = 127;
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

function rows(string $sql, string $table, array $fields): array {
    $data = DB::fetch_all($sql, [$table]);
    foreach ($data as &$row) {
        foreach ($fields as $field) $row[$field] = (int)$row[$field];
        if (isset($row['id'])) $row['id'] = (string)$row['id'];
    }
    return $data;
}

$arguments = $_SERVER['argv'];
if ($arguments[1] === 'enable-pm') {
    require_once libfile('function/cache');
    table_common_setting::t()->update_setting('pmstatus', '1');
    updatecache('setting');
    echo '{}';
} elseif ($arguments[1] === 'observe-acp-session') {
    $rows = DB::fetch_all('SELECT uid, errorcount FROM %t WHERE uid = 1 AND panel = 1', ['common_admincp_session']);
    echo json_encode(['requiresForumAuth' => (bool)getglobal('config/admincp/mustlogin'),
        'errorCounts' => array_map('intval', array_column($rows, 'errorcount'))], JSON_THROW_ON_ERROR);
} elseif ($arguments[1] === 'observe-cleanup-members') {
    loaducenter();
    $memberIds = static fn(string $table): array => array_map('intval', array_column(
        DB::fetch_all('SELECT uid FROM %t WHERE uid IN (1, 2, 3) ORDER BY uid', [$table]), 'uid'));
    $ucenter = array_values(array_filter([1, 2, 3], static fn(int $id): bool => (bool)uc_get_user($id, 1)));
    $archive = null;
    if (getglobal('setting/membersplit')) {
        $archive = $memberIds('common_member_archive');
    }
    echo json_encode(['main' => $memberIds('common_member'), 'archive' => $archive,
        'ucenter' => $ucenter], JSON_THROW_ON_ERROR);
} elseif ($arguments[1] === 'enable-identified-avatar') {
    require_once libfile('function/cache');
    table_common_setting::t()->update_setting('avatarmethod', 2);
    updatecache('setting');
    echo '{}';
} elseif ($arguments[1] === 'seed-exact-native-unarchive') {
    require_once libfile('function/cache');
    table_common_member_archive::t()->check_table();
    table_common_setting::t()->update_setting('membersplit', 1);
    updatecache('setting');
    $tables = ['common_member', 'common_member_count', 'common_member_status', 'common_member_profile', 'common_member_field_home', 'common_member_field_forum'];
    if (!DB::result_first('SELECT uid FROM %t WHERE uid = 2', ['common_member_profile'])) {
        DB::insert('common_member_profile', ['uid' => 2, 'fields' => '{}']);
    }
    foreach ($tables as $table) {
        $archive = $table.'_archive';
        if ((int)DB::result_first('SELECT COUNT(*) FROM %t WHERE uid = 2', [$table]) !== 1) throw new RuntimeException('Missing seed row for '.$table);
        DB::query('INSERT INTO %t SELECT * FROM %t WHERE uid = 2', [$archive, $table]);
        DB::delete($table, ['uid' => 2]);
        C::t($table)->clear_cache(2);
    }
    echo '{}';
} elseif ($arguments[1] === 'seed-native-unarchive-profile-collision') {
    DB::query('INSERT INTO %t SELECT * FROM %t WHERE uid = 2', ['common_member_profile', 'common_member_profile_archive']);
    DB::update('common_member_profile', ['realname' => 'Disposable stale active profile row'], ['uid' => 2]);
    echo '{}';
} elseif ($arguments[1] === 'observe-exact-native-unarchive') {
    $report = [];
    foreach (['common_member', 'common_member_count', 'common_member_status', 'common_member_profile', 'common_member_field_home', 'common_member_field_forum'] as $name) {
        foreach (['master' => $name, 'archive' => $name.'_archive'] as $scope => $table) {
            $report[$name][$scope] = array_map(static function (array $row): array {
                ksort($row);
                return ['uid' => (int)$row['uid'], 'sha256' => hash('sha256', json_encode($row, JSON_THROW_ON_ERROR))];
            }, DB::fetch_all('SELECT * FROM %t WHERE uid IN (2,3) ORDER BY uid', [$table]));
        }
    }
    echo json_encode($report, JSON_THROW_ON_ERROR);
} elseif ($arguments[1] === 'seed-stock-profile-reset') {
    if ($arguments[2] === 'default') {
        DB::query("ALTER TABLE %t ALTER COLUMN fields SET DEFAULT '{}'", ['common_member_profile']);
    }
    foreach ([2, 3] as $uid) {
        $fields = ['realname' => 'Disposable display', 'bio' => 'Disposable bio', 'field1' => 'Disposable hidden value',
            'fields' => json_encode(['disposable' => $uid], JSON_THROW_ON_ERROR)];
        if (DB::result_first('SELECT uid FROM %t WHERE uid = %d', ['common_member_profile', $uid])) {
            DB::update('common_member_profile', $fields, ['uid' => $uid]);
        } else {
            DB::insert('common_member_profile', ['uid' => $uid] + $fields);
        }
        DB::update('common_member_field_forum', ['customstatus' => 'Disposable status', 'sightml' => 'Disposable signature'], ['uid' => $uid]);
        DB::update('common_member_field_home', ['spacename' => $uid === 2 ? "labmember's Space" : 'Disposable bystander space',
            'spacedescription' => 'Disposable description'], ['uid' => $uid]);
        table_common_member_profile::t()->clear_cache($uid);
        table_common_member_field_forum::t()->clear_cache($uid);
        table_common_member_field_home::t()->clear_cache($uid);
    }
    echo '{}';
} elseif ($arguments[1] === 'observe-stock-profile-reset') {
    $profiles = rows('SELECT uid, realname, bio, field1, fields FROM %t WHERE uid IN (2, 3) ORDER BY uid', 'common_member_profile', ['uid']);
    $forum = rows('SELECT uid, customstatus, sightml FROM %t WHERE uid IN (2, 3) ORDER BY uid', 'common_member_field_forum', ['uid']);
    $home = rows('SELECT uid, spacename, spacedescription FROM %t WHERE uid IN (2, 3) ORDER BY uid', 'common_member_field_home', ['uid']);
    $members = rows('SELECT uid, status, adminid, groupid FROM %t WHERE uid IN (2, 3) ORDER BY uid', 'common_member', ['uid','status','adminid','groupid']);
    $history = rows('SELECT uid, operatorid, action, reason FROM %t WHERE uid IN (2, 3) ORDER BY cid', 'common_member_crime', ['uid','operatorid','action']);
    echo json_encode(['profiles' => $profiles, 'forum' => $forum, 'home' => $home, 'members' => $members, 'history' => $history], JSON_THROW_ON_ERROR);
} elseif (in_array($arguments[1], ['seed-native-postcomments', 'drift-native-postcomments'], true)) {
    $seed = $arguments[1] === 'seed-native-postcomments';
    for ($index = 0; $index < ($seed ? 43 : 1); $index++) {
        DB::insert('forum_postcomment', ['tid' => 80, 'pid' => 82, 'authorid' => 2, 'author' => 'labmember',
            'comment' => 'Disposable target comment '.$index, 'dateline' => TIMESTAMP - ($index + 60), 'rpid' => $index % 2 ? 83 : 0]);
    }
    if ($seed) {
        foreach ([82, 84] as $pid) {
            DB::insert('forum_postcomment', ['tid' => 80, 'pid' => $pid, 'authorid' => 3, 'author' => 'labthird',
                'comment' => 'Disposable survivor '.$pid, 'dateline' => TIMESTAMP - 60]);
            DB::insert('forum_postcache', ['pid' => $pid, 'comment' => 'fixture', 'rate' => '', 'dateline' => TIMESTAMP]);
        }
    }
    echo '{}';
} elseif ($arguments[1] === 'observe-native-postcomments') {
    $comments = rows('SELECT id, pid, authorid, rpid, comment FROM %t WHERE tid = 80 ORDER BY id', 'forum_postcomment', ['pid', 'authorid', 'rpid']);
    $cache = rows('SELECT pid FROM %t WHERE pid IN (82, 84) ORDER BY pid', 'forum_postcache', ['pid']);
    echo json_encode(['rows' => $comments, 'cache' => $cache], JSON_THROW_ON_ERROR);
} elseif ($arguments[1] === 'seed-native-avatar') {
    require_once libfile('function/cache');
    loaducenter();
    if (!UC_STANDALONE || !in_array($arguments[2], ['0', '1', '2'], true)) throw new RuntimeException('Unexpected avatar fixture storage');
    foreach ([2, 3] as $uid) {
        foreach (['big', 'middle', 'small'] as $size) {
            foreach (['', 'real'] as $type) {
                $asset = DISCUZ_ROOT.getglobal('setting/avatarpath').uc_avatar_path($uid, $size, $type);
                if (!is_dir(dirname($asset))) mkdir(dirname($asset), 0777, true);
                $source = DISCUZ_ROOT.'source/data/seccode/background/background'.$uid.'.jpg';
                if (!copy($source, $asset) || getimagesize($asset)[2] !== IMAGETYPE_JPEG) throw new RuntimeException('Avatar fixture did not seed a JPEG');
            }
        }
        table_common_member::t()->update($uid, ['avatarstatus' => 1]);
    }
    table_common_setting::t()->update_setting('avatarmethod', (int)$arguments[2]);
    updatecache('setting');
    echo '{}';
} elseif ($arguments[1] === 'toggle-native-avatar-middle') {
    loaducenter();
    $active = DISCUZ_ROOT.getglobal('setting/avatarpath').uc_avatar_path(2, 'middle');
    $held = $active.'.held';
    $success = match ($arguments[2]) {
        'missing' => rename($active, $held), 'restore' => rename($held, $active), default => false,
    };
    if (!$success) throw new RuntimeException('Avatar middle fixture could not be moved');
    echo '{}';
} elseif ($arguments[1] === 'observe-native-avatar') {
    loaducenter();
    $files = [];
    foreach ([2, 3] as $uid) {
        foreach (['big', 'middle', 'small'] as $size) {
            foreach (['', 'real'] as $type) {
                $path = uc_avatar_path($uid, $size, $type);
                $asset = DISCUZ_ROOT.getglobal('setting/avatarpath').$path;
                $files[$uid][$path] = is_file($asset) ? hash_file('sha256', $asset) : null;
            }
        }
    }
    $members = rows('SELECT uid, avatarstatus FROM %t WHERE uid IN (2, 3) ORDER BY uid', 'common_member', ['uid', 'avatarstatus']);
    echo json_encode(['members' => $members, 'mode' => (int)getglobal('setting/avatarmethod'),
        'standalone' => (bool)UC_STANDALONE, 'files' => $files], JSON_THROW_ON_ERROR);
} elseif ($arguments[1] === 'seed-native-restriction-comments') {
    foreach ([[2, 0], [2, 83], [3, 83]] as [$uid, $rpid]) {
        DB::insert('forum_postcomment', ['tid' => 80, 'pid' => 82, 'authorid' => $uid, 'rpid' => $rpid]);
    }
    echo '{}';
} elseif ($arguments[1] === 'seed-native-restriction-terms') {
    $scenario = $arguments[2];
    $expiry = $scenario === 'clear' ? 0 : TIMESTAMP + 86400;
    $group = in_array($scenario, ['clear', 'extended'], true) ? 10 : 4;
    $main = match ($scenario) {
        'lift' => ['time' => $expiry, 'adminid' => 2, 'groupid' => 2],
        'lift-zero' => ['time' => $expiry, 'adminid' => 0, 'groupid' => 0],
        'lift-unknown' => ['time' => $expiry],
        'switch' => ['time' => $expiry, 'adminid' => 0, 'groupid' => 10],
        default => [],
    };
    $terms = match ($scenario) {
        'clear' => [],
        'extended' => ['ext' => [3 => $expiry]],
        default => ['main' => $main, 'ext' => [4 => $expiry]],
    };
    DB::update('common_member', ['status' => 0, 'groupid' => $group, 'adminid' => $group === 4 ? -1 : 0,
        'groupexpiry' => $expiry, 'extgroupids' => $scenario === 'extended' ? '3' : ''], ['uid' => 2]);
    table_common_member_field_forum::t()->update(2, ['groupterms' => $terms ? serialize($terms) : '']);
    table_common_member::t()->clear_cache(2);
    echo '{}';
} elseif ($arguments[1] === 'observe-native-restriction') {
    $memberFields = ['uid', 'status', 'adminid', 'groupid', 'groupexpiry'];
    $member = rows('SELECT uid, status, adminid, groupid, groupexpiry FROM %t WHERE uid = 2', 'common_member', $memberFields)[0];
    $unrelated = rows('SELECT uid, status, adminid, groupid, groupexpiry FROM %t WHERE uid IN (1, 3) ORDER BY uid', 'common_member', $memberFields);
    $terms = dunserialize(DB::result_first('SELECT groupterms FROM %t WHERE uid = 2', ['common_member_field_forum']));
    $history = rows('SELECT operatorid, action, reason FROM %t WHERE uid = 2 ORDER BY cid', 'common_member_crime', ['operatorid', 'action']);
    $comments = rows('SELECT authorid, rpid FROM %t WHERE tid = 80 ORDER BY id', 'forum_postcomment', ['authorid', 'rpid']);
    $historyTime = (int)DB::result_first('SELECT dateline FROM %t WHERE uid = 2 ORDER BY cid DESC LIMIT 1', ['common_member_crime']);
    echo json_encode(['member' => $member, 'unrelated' => $unrelated, 'termExpiry' => $terms['main']['time'] ?? null,
        'restoreGroup' => $terms['main']['groupid'] ?? null, 'extExpiry' => $terms['ext'] ?? [], 'history' => $history,
        'historyTime' => $historyTime, 'comments' => $comments], JSON_THROW_ON_ERROR);
} elseif ($arguments[1] === 'seed-native-authored-posts') {
    require_once libfile('function/cache');
    $slots = [0, 1, 2];
    $info = [0 => ['memo' => 'Base'], 1 => ['memo' => 'Split'], 2 => ['memo' => 'Empty']];
    foreach ([1, 2] as $slot) DB::query('CREATE TABLE %t LIKE %t', ['forum_post_'.$slot, 'forum_post']);
    table_common_setting::t()->update_batch(['timeoffset' => 0, 'posttableids' => $slots, 'posttable_info' => $info]);
    savecache('posttableids', $slots);
    savecache('posttable_info', $info);
    updatecache('setting');
    $fid = (int)DB::result_first("SELECT fid FROM %t WHERE type = 'forum' AND status = 1 ORDER BY fid LIMIT 1", ['forum_forum']);
    if (!$fid) throw new RuntimeException('The stock fixture has no forum board');
    $cutoff = gmmktime(0, 0, 0, 1, 1, 2020);
    foreach ([0 => 12100, 1 => 12200] as $slot => $base) {
        $table = $slot ? 'forum_post_'.$slot : 'forum_post';
        DB::insert('forum_thread', ['tid' => $base, 'fid' => $fid, 'posttableid' => $slot, 'authorid' => 3,
            'author' => 'labthird', 'subject' => 'Disposable authored posts '.$slot, 'dateline' => $cutoff - 600]);
        $create = static function (int $offset, int $uid, int $time) use ($table, $base, $fid): void {
            DB::insert($table, ['pid' => $base + $offset, 'fid' => $fid, 'tid' => $base, 'position' => $offset,
                'first' => $offset === 1 ? 1 : 0, 'authorid' => $uid, 'author' => $uid === 2 ? 'labmember' : 'labthird',
                'subject' => 'Fixture post '.$offset, 'message' => 'Disposable authored-post fixture.',
                'premsg' => '', 'bestanswer' => 0, 'dateline' => $time]);
        };
        $create(1, 3, $cutoff - 600);
        foreach (range(2, $slot ? 4 : 22) as $offset) $create($offset, 2, $cutoff - 500 + $offset);
        $create(30, 2, $cutoff);
    }
    echo json_encode(['fid' => $fid, 'cutoff' => $cutoff], JSON_THROW_ON_ERROR);
} elseif ($arguments[1] === 'observe-native-authored-posts') {
    $tables = [];
    foreach ([0 => 'forum_post', 1 => 'forum_post_1', 2 => 'forum_post_2'] as $slot => $table) {
        $values = rows('SELECT pid, tid, fid, authorid, dateline, invisible FROM %t WHERE pid BETWEEN 12101 AND 12230 ORDER BY pid',
            $table, ['pid', 'tid', 'fid', 'authorid', 'dateline', 'invisible']);
        $tables[] = ['tableId' => (string)$slot, 'posts' => $values];
    }
    echo json_encode($tables, JSON_THROW_ON_ERROR);
} elseif ($arguments[1] === 'configure-exact-modcp-recycle') {
    require_once libfile('function/cache');
    $fid = (int)$arguments[2];
    table_forum_forum::t()->update($fid, ['recyclebin' => 1]);
    updatecache('forums');
    foreach ([0 => 12100, 1 => 12200] as $slot => $base) {
        $table = $slot ? 'forum_post_'.$slot : 'forum_post';
        DB::insert($table, ['pid' => $base + 28, 'fid' => $fid, 'tid' => $base, 'position' => 28,
            'first' => 0, 'authorid' => 3, 'author' => 'labthird', 'subject' => 'Unselected bystander reply',
            'message' => 'Disposable bystander fixture.', 'premsg' => '', 'bestanswer' => 0, 'dateline' => 1577836400]);
        $replies = (int)DB::result_first('SELECT COUNT(*) FROM %t WHERE tid = %d AND first = 0', [$table, $base]);
        DB::update('forum_thread', ['replies' => $replies, 'maxposition' => 30, 'lastpost' => 1577836800,
            'lastposter' => 'labmember'], ['tid' => $base]);
    }
    echo '{}';
} elseif ($arguments[1] === 'seed-native-single-rating') {
    require_once libfile('function/cache');
    $fid = (int)DB::result_first("SELECT fid FROM %t WHERE type = 'forum' AND status = 1 ORDER BY fid LIMIT 1", ['forum_forum']);
    if (!$fid) throw new RuntimeException('The stock fixture has no forum board');
    $settings = table_common_setting::t();
    $credits = $settings->fetch_setting('extcredits', true);
    $credits[1]['unit'] = 'points';
    $credits[2]['unit'] = 'stars';
    $group = (int)DB::result_first('SELECT groupid FROM %t WHERE uid = 2', ['common_member']);
    // Keep an eligible group while the stock handler recalculates both members' points.
    $groupCredit = (int)DB::result_first('SELECT creditshigher FROM %t WHERE groupid = %d', ['common_usergroup', $group]);
    $settings->update_batch(['extcredits' => $credits, 'dupkarmarate' => 0, 'karmaratelimit' => 0, 'creditsformula' => (string)$groupCredit]);
    DB::update('common_usergroup_field', ['raterange' => "1\t1\t-8\t8\t20\n2\t0\t-5\t7\t12", 'reasonpm' => 0], ['groupid' => $group]);
    DB::update('common_member_count', ['extcredits1' => 30, 'extcredits2' => 8], ['uid' => 2]);
    DB::update('common_member_count', ['extcredits1' => 25, 'extcredits2' => 8], ['uid' => 3]);
    table_common_member_count::t()->clear_cache(2);
    table_common_member_count::t()->clear_cache(3);
    updatecache(['setting','usergroups']);
    $tid = 14600;
    $title = 'Disposable native rating thread';
    $time = TIMESTAMP - 60;
    DB::insert('forum_thread', ['tid' => $tid, 'fid' => $fid, 'posttableid' => 0, 'authorid' => 3,
        'author' => 'labthird', 'subject' => $title, 'dateline' => $time, 'lastpost' => $time + 3,
        'lastposter' => 'labthird', 'displayorder' => 0, 'maxposition' => 3, 'replies' => 2]);
    foreach (['Disposable rated thread opening', 'Disposable rated reply', 'Disposable unrated sibling'] as $index => $message) {
        $position = $index + 1;
        DB::insert('forum_post', ['pid' => $tid + $position, 'fid' => $fid, 'tid' => $tid, 'position' => $position,
            'first' => $index === 0 ? 1 : 0, 'authorid' => 3, 'author' => 'labthird', 'subject' => $title, 'message' => $message,
            'premsg' => '', 'bestanswer' => 0, 'dateline' => $time + $position, 'invisible' => 0]);
    }
    DB::insert('forum_ratelog', ['pid' => 14602, 'uid' => 1, 'username' => 'labfounder', 'extcredits' => 2,
        'dateline' => $time, 'score' => 2, 'reason' => 'Disposable bystander rating']);
    echo json_encode(['fid' => $fid, 'group' => $group], JSON_THROW_ON_ERROR);
} elseif ($arguments[1] === 'require-native-rating-notice') {
    require_once libfile('function/cache');
    $group = (int)DB::result_first('SELECT groupid FROM %t WHERE uid = 2', ['common_member']);
    DB::update('common_usergroup_field', ['reasonpm' => 3], ['groupid' => $group]);
    updatecache('usergroups');
    echo '{}';
} elseif ($arguments[1] === 'observe-native-single-rating') {
    $balances = rows('SELECT uid, extcredits1, extcredits2 FROM %t WHERE uid IN (1, 2, 3) ORDER BY uid',
        'common_member_count', ['uid','extcredits1','extcredits2']);
    $thread = rows('SELECT tid, rate FROM %t WHERE tid = 14600', 'forum_thread', ['tid','rate']);
    $posts = rows('SELECT pid, authorid, rate, ratetimes FROM %t WHERE tid = 14600 ORDER BY pid',
        'forum_post', ['pid','authorid','rate','ratetimes']);
    $ratings = rows('SELECT pid, uid, extcredits, score, reason, dateline FROM %t WHERE pid BETWEEN 14601 AND 14603 ORDER BY pid, uid, extcredits',
        'forum_ratelog', ['pid','uid','extcredits','score','dateline']);
    $creditLog = rows('SELECT uid, operation, relatedid, extcredits1, extcredits2 FROM %t WHERE relatedid BETWEEN 14601 AND 14603 ORDER BY relatedid, uid',
        'common_credit_log', ['uid','relatedid','extcredits1','extcredits2']);
    $notices = rows("SELECT id, uid, authorid, note FROM %t WHERE `type` = 'rate' ORDER BY id", 'home_notification', ['uid','authorid']);
    $raterGroup = (int)DB::result_first('SELECT groupid FROM %t WHERE uid = 2', ['common_member']);
    echo json_encode(compact('balances','thread','posts','ratings','creditLog','notices','raterGroup'), JSON_THROW_ON_ERROR);
} elseif ($arguments[1] === 'seed-native-modcp-registration') {
    require_once libfile('function/cache');
    loaducenter();
    $activeGroup = 10;
    table_common_setting::t()->update_batch(['regverify' => 2, 'newusergroupid' => $activeGroup]);
    updatecache('setting');
    $key = getenv('TSDM_STOCK_MEMBER_KEY');
    if (!$key) throw new RuntimeException('Missing disposable member key');
    $candidates = [];
    foreach (['validate', 'ignore', 'delete', 'freeze', 'bystander'] as $index => $verdict) {
        $name = 'labapply'.$index;
        $email = $name.'@example.invalid';
        $uid = (int)uc_user_register($name, $key, $email);
        if ($uid !== 4 + $index) throw new RuntimeException('Unexpected registration fixture UID');
        $group = $verdict === 'freeze' ? $activeGroup : 8;
        table_common_member::t()->insert_user($uid, $name, md5(random_bytes(24)), $email, '127.0.0.1', $group,
            ['credits' => array_fill(0, 9, 0), 'emailstatus' => 1, 'profile' => ['fields' => '{}']]);
        if ($verdict === 'freeze') table_common_member::t()->update($uid, ['freeze' => 2]);
        DB::insert('common_member_validate', ['uid' => $uid, 'submitdate' => TIMESTAMP - 60 + $index,
            'submittimes' => 1, 'status' => 0, 'message' => 'Disposable application '.$name, 'remark' => '']);
        DB::insert('common_member_account', ['uid' => $uid, 'atype' => 1, 'account' => 'fixture-'.$name]);
        $candidates[] = ['id' => (string)$uid, 'name' => $name, 'verdict' => $verdict];
    }
    echo json_encode(['candidates' => $candidates, 'activeGroup' => $activeGroup], JSON_THROW_ON_ERROR);
} elseif ($arguments[1] === 'change-native-modcp-registration') {
    $uid = (int)$arguments[2];
    if ($uid < 4 || $uid > 8) throw new InvalidArgumentException('Out-of-range registration fixture UID');
    $field = $arguments[4] ?? 'message';
    if (!in_array($field, ['message', 'remark'], true)) throw new InvalidArgumentException('Unexpected registration fixture field');
    table_common_member_validate::t()->update($uid, [$field => $arguments[3]]);
    echo '{}';
} elseif ($arguments[1] === 'observe-native-modcp-registration') {
    loaducenter();
    $members = rows('SELECT uid, username, groupid, adminid, freeze, status FROM %t WHERE uid BETWEEN 4 AND 8 ORDER BY uid',
        'common_member', ['groupid','adminid','freeze','status']);
    $validations = rows('SELECT uid, status, admin, moddate, submitdate, submittimes, message, remark FROM %t WHERE uid BETWEEN 4 AND 8 ORDER BY uid',
        'common_member_validate', ['status','moddate','submitdate','submittimes']);
    foreach ($members as &$member) $member['uid'] = (string)$member['uid'];
    unset($member);
    foreach ($validations as &$validation) $validation['uid'] = (string)$validation['uid'];
    unset($validation);
    $related = [];
    foreach (['common_member_status','common_member_count','common_member_profile','common_member_field_forum','common_member_field_home','common_member_account'] as $table) {
        $related[$table] = array_map('strval', array_column(DB::fetch_all('SELECT uid FROM %t WHERE uid BETWEEN 4 AND 8 ORDER BY uid', [$table]), 'uid'));
    }
    $ucenter = [];
    foreach (range(4, 8) as $uid) if (uc_get_user($uid, 1)) $ucenter[] = (string)$uid;
    echo json_encode(['members' => $members, 'validations' => $validations, 'related' => $related, 'ucenter' => $ucenter], JSON_THROW_ON_ERROR);
} elseif ($arguments[1] === 'seed-native-modcp-split-reply') {
    require_once libfile('function/cache');
    $fid = (int)$arguments[2];
    foreach (['forum_post_1', 'forum_post_2'] as $table) DB::query('CREATE TABLE %t LIKE %t', [$table, 'forum_post']);
    $info = [0 => ['memo' => 'Base'], 1 => ['memo' => 'Split'], 2 => ['memo' => 'Empty']];
    table_common_setting::t()->update_batch(['posttableids' => [0,1,2], 'posttable_info' => $info]);
    savecache('posttableids', [0,1,2]);
    savecache('posttable_info', $info);
    updatecache('setting');
    DB::query('INSERT INTO %t SELECT * FROM %t WHERE tid = 14300', ['forum_post_1', 'forum_post']);
    DB::delete('forum_post', ['tid' => 14300]);
    DB::update('forum_thread', ['posttableid' => 1, 'maxposition' => 14], ['tid' => 14300]);
    table_forum_thread::t()->clear_cache(14300);
    $time = (int)DB::result_first('SELECT dateline FROM %t WHERE tid = 14300', ['forum_thread']);
    foreach (range(5, 14) as $position) {
        $pid = 14300 + $position;
        $dateline = $time + $position;
        DB::insert('forum_post_1', ['pid' => $pid, 'fid' => $fid, 'tid' => 14300, 'position' => $position,
            'first' => 0, 'authorid' => 2, 'author' => 'labmember', 'subject' => 'Disposable split reply',
            'message' => 'Disposable split pending '.$pid, 'premsg' => '', 'bestanswer' => 0,
            'dateline' => $dateline, 'invisible' => -2]);
        DB::insert('forum_post_moderate', ['id' => $pid, 'status' => 0, 'dateline' => $dateline]);
    }
    DB::insert('forum_thread', ['tid' => 14500, 'fid' => $fid, 'posttableid' => 0, 'authorid' => 3,
        'author' => 'labthird', 'subject' => 'Disposable unselected base parent', 'dateline' => $time,
        'lastpost' => $time + 1, 'lastposter' => 'labthird', 'maxposition' => 2]);
    foreach ([1 => 0, 2 => -2] as $position => $invisible) {
        DB::insert('forum_post', ['pid' => 14500 + $position, 'fid' => $fid, 'tid' => 14500, 'position' => $position,
            'first' => $position === 1 ? 1 : 0, 'authorid' => 3, 'author' => 'labthird',
            'subject' => 'Disposable base subject', 'message' => 'Disposable base post '.$position,
            'premsg' => '', 'bestanswer' => 0, 'dateline' => $time + $position, 'invisible' => $invisible]);
    }
    DB::insert('forum_post_moderate', ['id' => 14502, 'status' => 0, 'dateline' => $time + 2]);
    echo '{}';
} elseif ($arguments[1] === 'observe-native-modcp-split-reply') {
    $base = rows('SELECT pid, tid, invisible, message, dateline, authorid FROM %t WHERE tid = 14500 ORDER BY pid',
        'forum_post', ['pid','tid','invisible','dateline','authorid']);
    $split = rows('SELECT pid, tid, invisible, message, dateline, authorid FROM %t WHERE tid = 14300 ORDER BY pid',
        'forum_post_1', ['pid','tid','invisible','dateline','authorid']);
    $pending = rows('SELECT id, status FROM %t WHERE id BETWEEN 14303 AND 14502 ORDER BY id', 'forum_post_moderate', ['status']);
    $threads = rows('SELECT tid, posttableid, replies, lastpost, lastposter FROM %t WHERE tid = 14300',
        'forum_thread', ['tid','posttableid','replies','lastpost']);
    echo json_encode(['base' => $base, 'split' => $split, 'pending' => $pending, 'thread' => $threads[0]], JSON_THROW_ON_ERROR);
} elseif ($arguments[1] === 'seed-native-modcp-pending-reply') {
    $fid = (int)DB::result_first("SELECT fid FROM %t WHERE type = 'forum' AND status = 1 ORDER BY fid LIMIT 1", ['forum_forum']);
    if (!$fid) throw new RuntimeException('The stock fixture has no forum board');
    if (isset($arguments[2])) {
        require_once libfile('function/cache');
        if (!in_array($arguments[2], ['0', '1'], true)) throw new InvalidArgumentException('Invalid fixture recycle policy');
        table_forum_forum::t()->update($fid, ['recyclebin' => (int)$arguments[2]]);
        updatecache('forums');
    }
    $tid = 14300;
    $time = TIMESTAMP - 60;
    $title = 'Disposable pending reply parent';
    DB::insert('forum_thread', ['tid' => $tid, 'fid' => $fid, 'posttableid' => 0, 'authorid' => 3,
        'author' => 'labthird', 'subject' => $title, 'dateline' => $time, 'lastpost' => $time + 2, 'lastposter' => 'labthird',
        'displayorder' => 0, 'maxposition' => 4, 'replies' => 1]);
    $posts = [
        [1, 3, 0, 'Disposable reply fixture opener'],
        [2, 3, 0, 'Disposable visible sibling'],
        [3, 2, -2, 'Disposable exact pending reply'],
        [4, 2, -2, 'Disposable unselected pending reply'],
    ];
    foreach ($posts as [$position, $uid, $invisible, $message]) {
        $pid = $tid + $position;
        DB::insert('forum_post', ['pid' => $pid, 'fid' => $fid, 'tid' => $tid, 'position' => $position,
            'first' => $position === 1 ? 1 : 0, 'authorid' => $uid, 'author' => $uid === 2 ? 'labmember' : 'labthird',
            'subject' => $title, 'message' => $message, 'premsg' => '', 'bestanswer' => 0,
            'dateline' => $time + $position, 'invisible' => $invisible]);
        if ($invisible === -2) DB::insert('forum_post_moderate', ['id' => $pid, 'status' => 0, 'dateline' => $time + $position]);
    }
    echo json_encode(['fid' => $fid], JSON_THROW_ON_ERROR);
} elseif ($arguments[1] === 'read-native-modcp-reply-delete-policy') {
    $recycle = DB::result_first('SELECT recyclebin FROM %t WHERE fid = %d', ['forum_forum', (int)$arguments[2]]);
    echo json_encode(['recycle' => (int)$recycle], JSON_THROW_ON_ERROR);
} elseif ($arguments[1] === 'change-native-modcp-pending-reply') {
    DB::update('forum_post', ['message' => $arguments[2]], ['pid' => 14303]);
    table_forum_post::t()->clear_cache(14303);
    echo '{}';
} elseif ($arguments[1] === 'observe-native-modcp-pending-reply') {
    $threads = rows('SELECT tid, fid, displayorder, replies, lastpost, lastposter FROM %t WHERE tid = 14300',
        'forum_thread', ['tid','fid','displayorder','replies','lastpost']);
    $posts = rows('SELECT pid, tid, invisible, message, dateline, authorid FROM %t WHERE tid = 14300 ORDER BY pid',
        'forum_post', ['pid','tid','invisible','dateline','authorid']);
    $pending = rows('SELECT id, status FROM %t WHERE id IN (14303,14304) ORDER BY dateline DESC',
        'forum_post_moderate', ['status']);
    echo json_encode(['threads' => $threads, 'posts' => $posts, 'pending' => $pending], JSON_THROW_ON_ERROR);
} elseif ($arguments[1] === 'seed-native-modcp-pending-thread') {
    require_once libfile('function/cache');
    $fid = (int)DB::result_first("SELECT fid FROM %t WHERE type = 'forum' AND status = 1 ORDER BY fid LIMIT 1", ['forum_forum']);
    if (!$fid) throw new RuntimeException('The stock fixture has no forum board');
    table_common_setting::t()->update_setting('topicperpage', 10);
    updatecache('setting');
    foreach (range(0, 10) as $index) {
        $tid = 14100 + 10 * $index;
        $author = $index === 0 ? 'labmember' : 'labthird';
        $uid = $index === 0 ? 2 : 3;
        $time = TIMESTAMP - 60 + $index;
        $title = 'Disposable pending thread '.$tid;
        DB::insert('forum_thread', ['tid' => $tid, 'fid' => $fid, 'posttableid' => 0, 'authorid' => $uid,
            'author' => $author, 'subject' => $title, 'dateline' => $time, 'lastpost' => $time, 'lastposter' => $author,
            'displayorder' => -2, 'maxposition' => 1]);
        DB::insert('forum_post', ['pid' => $tid + 1, 'fid' => $fid, 'tid' => $tid, 'position' => 1,
            'first' => 1, 'authorid' => $uid, 'author' => $author, 'subject' => $title,
            'message' => 'Disposable pending opener '.$tid, 'premsg' => '', 'bestanswer' => 0,
            'dateline' => $time, 'invisible' => -2]);
        DB::insert('forum_thread_moderate', ['id' => $tid, 'status' => 0, 'dateline' => $time]);
    }
    echo json_encode(['fid' => $fid], JSON_THROW_ON_ERROR);
} elseif ($arguments[1] === 'change-native-modcp-pending-thread') {
    DB::update('forum_post', ['message' => $arguments[2]], ['pid' => 14101]);
    table_forum_post::t()->clear_cache(14101);
    echo '{}';
} elseif ($arguments[1] === 'observe-native-modcp-pending-thread') {
    $threads = rows('SELECT tid, fid, displayorder, moderated, authorid FROM %t WHERE tid BETWEEN 14100 AND 14200 ORDER BY tid',
        'forum_thread', ['tid','fid','displayorder','moderated','authorid']);
    $posts = rows('SELECT pid, tid, invisible, message FROM %t WHERE tid BETWEEN 14100 AND 14200 ORDER BY pid',
        'forum_post', ['pid','tid','invisible']);
    $pending = rows('SELECT id, status FROM %t WHERE id BETWEEN 14100 AND 14200 ORDER BY dateline DESC',
        'forum_thread_moderate', ['status']);
    echo json_encode(['threads' => $threads, 'posts' => $posts, 'pending' => $pending], JSON_THROW_ON_ERROR);
} elseif ($arguments[1] === 'seed-native-authored-thread-placement') {
    require_once libfile('function/cache');
    $fid = (int)$arguments[2];
    DB::query('CREATE TABLE %t LIKE %t', ['forum_thread_1', 'forum_thread']);
    table_forum_thread::t()->move_thread_by_tid([12100], 0, 1);
    table_forum_thread::t()->clear_cache(12100);
    $tableids = table_forum_thread::t()->fetch_thread_table_ids();
    $info = [0 => ['memo' => 'Primary threads'], 1 => ['memo' => 'Archive', 'displayname' => 'Disposable archive']];
    table_common_setting::t()->update_batch(['threadtableids' => $tableids, 'threadtable_info' => $info]);
    savecache('threadtableids', $tableids);
    savecache('threadtable_info', $info);
    updatecache('setting');
    DB::update('forum_post', ['invisible' => -5], ['pid' => 12102]);
    DB::update('forum_post_1', ['invisible' => -5], ['pid' => 12202]);
    DB::insert('forum_thread', ['tid' => 12300, 'fid' => $fid, 'posttableid' => 0, 'authorid' => 3,
        'author' => 'labthird', 'subject' => 'Unselected live thread', 'dateline' => 1577836400, 'lastpost' => 1577836400]);
    DB::insert('forum_post', ['pid' => 12301, 'fid' => $fid, 'tid' => 12300, 'position' => 1, 'first' => 1,
        'authorid' => 3, 'author' => 'labthird', 'subject' => 'Unselected live thread', 'message' => 'Disposable bystander opener.',
        'premsg' => '', 'bestanswer' => 0, 'dateline' => 1577836400]);
    echo '{}';
} elseif ($arguments[1] === 'clear-native-authored-thread-cache') {
    table_forum_thread::t()->clear_cache(12100);
    echo '{}';
} elseif ($arguments[1] === 'observe-native-authored-thread-placement') {
    $fid = (int)$arguments[2];
    $threads = $posts = [];
    foreach ([0 => 'forum_thread', 1 => 'forum_thread_1'] as $slot => $table) {
        $values = rows('SELECT tid, fid, posttableid, displayorder, digest, moderated, authorid FROM %t WHERE tid IN (12100,12200,12300) ORDER BY tid',
            $table, ['tid','fid','posttableid','displayorder','digest','moderated','authorid']);
        foreach ($values as $row) $threads[] = ['table' => (string)$slot, ...$row];
    }
    foreach ([0 => 'forum_post', 1 => 'forum_post_1'] as $slot => $table) {
        $values = rows('SELECT pid, tid, fid, authorid, first, invisible FROM %t WHERE tid IN (12100,12200,12300) ORDER BY pid',
            $table, ['pid','tid','fid','authorid','first','invisible']);
        foreach ($values as $row) $posts[] = ['table' => (string)$slot, ...$row];
    }
    $credit = rows('SELECT uid, extcredits1, extcredits2, posts, threads FROM %t WHERE uid IN (1,2,3) ORDER BY uid',
        'common_member_count', ['uid','extcredits1','extcredits2','posts','threads']);
    $recycle = (int)DB::result_first('SELECT recyclebin FROM %t WHERE fid = '.intval($fid), ['forum_forum']);
    echo json_encode(['threads' => $threads, 'posts' => $posts, 'credit' => $credit, 'recycle' => $recycle], JSON_THROW_ON_ERROR);
} elseif ($arguments[1] === 'seed-native-modcp-thread-bin') {
    require_once libfile('function/cache');
    table_common_setting::t()->update_setting('topicperpage', 2);
    updatecache('setting');
    $fid = (int)$arguments[2];
    DB::update('forum_thread', ['displayorder' => -1, 'subject' => 'Disposable restore-target thread'], ['tid' => 12100]);
    DB::update('forum_thread', ['displayorder' => -1, 'lastpost' => 1577836900], ['tid' => 12200]);
    DB::update('forum_post', ['invisible' => -1], ['tid' => 12100]);
    DB::update('forum_post_1', ['invisible' => -1], ['tid' => 12200]);
    DB::insert('forum_thread', ['tid' => 12300, 'fid' => $fid, 'posttableid' => 0, 'authorid' => 3,
        'author' => 'labthird', 'subject' => 'Disposable unrelated recycled thread', 'dateline' => 1577837000,
        'lastpost' => 1577837000, 'displayorder' => -1]);
    DB::insert('forum_post', ['pid' => 12301, 'fid' => $fid, 'tid' => 12300, 'position' => 1, 'first' => 1, 'authorid' => 3,
        'author' => 'labthird', 'subject' => 'Disposable bystander', 'message' => 'Disposable bystander opener.',
        'premsg' => '', 'bestanswer' => 0, 'dateline' => 1577837000, 'invisible' => -1]);
    echo '{}';
} elseif (in_array($arguments[1], ['hide-native-modcp-thread-bin-target', 'return-native-modcp-thread-bin-target'], true)) {
    $flag = $arguments[1] === 'hide-native-modcp-thread-bin-target' ? -2 : -1;
    DB::update('forum_thread', ['displayorder' => $flag], ['tid' => 12300]);
    echo '{}';
} elseif ($arguments[1] === 'observe-native-modcp-thread-bin') {
    $threads = rows('SELECT tid, fid, posttableid, replies, displayorder, authorid FROM %t WHERE tid IN (12100,12200,12300) ORDER BY tid',
        'forum_thread', ['tid','fid','posttableid','replies','displayorder','authorid']);
    $postFields = ['pid','tid','fid','authorid','first','invisible'];
    $base = rows('SELECT pid, tid, fid, authorid, first, invisible FROM %t WHERE tid IN (12100,12200,12300) ORDER BY pid', 'forum_post', $postFields);
    $split = rows('SELECT pid, tid, fid, authorid, first, invisible FROM %t WHERE tid IN (12100,12200,12300) ORDER BY pid', 'forum_post_1', $postFields);
    $credit = rows('SELECT uid, extcredits2, posts, threads FROM %t WHERE uid IN (1,2,3) ORDER BY uid', 'common_member_count', ['uid','extcredits2','posts','threads']);
    echo json_encode(['threads' => $threads, 'posts' => [...$base, ...$split], 'credit' => $credit], JSON_THROW_ON_ERROR);
} elseif ($arguments[1] === 'seed-native-modcp-post-bin') {
    require_once libfile('function/cache');
    table_common_setting::t()->update_setting('topicperpage', 2);
    updatecache('setting');
    DB::update('forum_post', ['invisible' => -5], ['pid' => 12102]);
    DB::query('UPDATE %t SET invisible = -5 WHERE pid IN (12202, 12203, 12204, 12228)', ['forum_post_1']);
    DB::update('forum_thread', ['replies' => 22], ['tid' => 12100]);
    DB::update('forum_thread', ['replies' => 1], ['tid' => 12200]);
    echo '{}';
} elseif ($arguments[1] === 'hide-native-modcp-post-bin-target') {
    DB::update('forum_post_1', ['invisible' => -1], ['pid' => 12204]);
    echo '{}';
} elseif ($arguments[1] === 'return-native-modcp-post-bin-target') {
    DB::update('forum_post_1', ['invisible' => -5], ['pid' => 12204]);
    echo '{}';
} elseif ($arguments[1] === 'set-exact-modcp-recycle') {
    require_once libfile('function/cache');
    $fid = (int)$arguments[2];
    $policy = $arguments[3];
    if (!in_array($policy, ['0', '1'], true) ||
        $fid !== (int)DB::result_first('SELECT fid FROM %t WHERE tid = 12100', ['forum_thread']) || !$fid) {
        throw new InvalidArgumentException('Expected disposable board and recycle policy');
    }
    table_forum_forum::t()->update($fid, ['recyclebin' => (int)$policy]);
    updatecache('forums');
    echo '{}';
} elseif ($arguments[1] === 'observe-exact-modcp-recycle') {
    $fid = (int)$arguments[2];
    $tables = [];
    foreach ([0 => 'forum_post', 1 => 'forum_post_1', 2 => 'forum_post_2'] as $slot => $table) {
        $values = rows('SELECT pid, tid, fid, authorid, first, invisible FROM %t WHERE pid BETWEEN 12101 AND 12230 ORDER BY pid',
            $table, ['pid', 'tid', 'fid', 'authorid', 'first', 'invisible']);
        $tables[] = ['tableId' => (string)$slot, 'posts' => $values];
    }
    $threads = rows('SELECT tid, fid, posttableid, replies, displayorder, authorid FROM %t WHERE tid IN (12100,12200) ORDER BY tid',
        'forum_thread', ['tid', 'fid', 'posttableid', 'replies', 'displayorder', 'authorid']);
    $credit = rows('SELECT uid, extcredits1, extcredits2, extcredits3, extcredits4, extcredits5, extcredits6, extcredits7, extcredits8 FROM %t WHERE uid IN (1,2,3) ORDER BY uid',
        'common_member_count', ['uid','extcredits1','extcredits2','extcredits3','extcredits4','extcredits5','extcredits6','extcredits7','extcredits8']);
    $recycle = (int)DB::result_first('SELECT recyclebin FROM %t WHERE fid = '.intval($fid), ['forum_forum']);
    echo json_encode(['recycle' => $recycle, 'tables' => $tables, 'threads' => $threads, 'credit' => $credit], JSON_THROW_ON_ERROR);
} elseif ($arguments[1] === 'recycle-native-authored-post-fixture') {
    DB::update('forum_post', ['invisible' => -5], ['pid' => 12102, 'authorid' => 2]);
    echo '{}';
} elseif ($arguments[1] === 'remove-native-authored-post-fixture') {
    DB::delete('forum_post', ['pid' => 12102, 'authorid' => 2]);
    DB::delete('forum_post_1', ['pid' => 12202, 'authorid' => 2]);
    echo '{}';
} elseif ($arguments[1] === 'seed-native-credit-reward') {
    require_once libfile('function/cache');
    require_once libfile('function/credit');
    table_common_setting::t()->update_setting('extcredits', [
        1 => ['title' => 'Fixture Coins', 'unit' => 'coins', 'ratio' => 0, 'available' => 1],
        2 => ['title' => 'Fixture Stars', 'unit' => 'stars', 'ratio' => 0, 'available' => 1],
        3 => ['title' => 'Fixture Seals', 'unit' => 'seals', 'ratio' => 0, 'available' => 1],
    ]);
    updatecache('setting');
    foreach ([1 => [61, 8, 17, 47], 2 => [46, -5, 23, 41], 3 => [-6, 4, 31, 43]] as $uid => [$coins, $stars, $seals, $disabled]) {
        DB::update('common_member_count', [
            'extcredits1' => $coins, 'extcredits2' => $stars, 'extcredits3' => $seals, 'extcredits4' => $disabled,
        ], ['uid' => $uid]);
        table_common_member_count::t()->clear_cache($uid);
        if ($uid !== 3) credit_log($uid, 'RPR', $uid, ['extcredits1' => 1]);
    }
    echo '{}';
} elseif ($arguments[1] === 'probe-native-credit-reward-schema') {
    // The test changes connection-local settings and leaves the forum write path unchanged.
    $db = DB::object();
    $stockMode = $db->result_first('SELECT @@SESSION.sql_mode');
    $globalMode = $db->result_first('SELECT @@GLOBAL.sql_mode');
    $omitted = [];
    foreach ($db->fetch_all('SHOW COLUMNS FROM '.DB::table('common_credit_log')) as $column) {
        if (preg_match('/^extcredits[3-8]$/', $column['Field'])) {
            $omitted[] = ['name' => $column['Field'], 'nullable' => $column['Null'], 'default' => $column['Default']];
        }
    }
    $data = ['uid' => 2, 'operation' => 'RPR', 'relatedid' => 4242, 'dateline' => TIMESTAMP, 'extcredits1' => 6, 'extcredits2' => -4];
    $probeCount = static fn(): int => (int)DB::result_first('SELECT COUNT(*) FROM %t WHERE uid = 2 AND relatedid = 4242', ['common_credit_log']);
    $db->query('START TRANSACTION');
    try {
        $db->query("SET SESSION sql_mode = 'STRICT_TRANS_TABLES'");
        $strictMode = $db->result_first('SELECT @@SESSION.sql_mode');
        $strictInsert = DB::insert('common_credit_log', $data, true, false, true);
        $strictError = $db->errno();
        $strict = ['sqlMode' => $strictMode, 'inserted' => (bool)$strictInsert, 'errno' => $strictError, 'rows' => $probeCount()];
        $db->query('SET SESSION sql_mode = '.DB::quote($stockMode));
        DB::insert('common_credit_log', $data, true);
        $values = DB::fetch_first('SELECT extcredits3, extcredits4, extcredits5, extcredits6, extcredits7, extcredits8 FROM %t WHERE uid = 2 AND relatedid = 4242',
            ['common_credit_log']);
    } finally {
        $db->query('ROLLBACK');
        $db->query('SET SESSION sql_mode = '.DB::quote($stockMode));
    }
    echo json_encode(['driver' => get_class($db), 'globalMode' => $globalMode, 'stockSessionMode' => $stockMode,
        'omittedColumns' => $omitted, 'strict' => $strict,
        'permissive' => ['sqlMode' => $stockMode, 'omittedValues' => array_map('intval', array_values($values)), 'rollbackRows' => $probeCount()]], JSON_THROW_ON_ERROR);
} elseif (in_array($arguments[1], ['drift-native-credit-reward-ledger', 'fill-native-credit-reward-ledger'], true)) {
    require_once libfile('function/credit');
    $count = (int)DB::result_first("SELECT COUNT(*) FROM %t WHERE uid = 2 AND operation = 'RPR'", ['common_credit_log']);
    $target = $arguments[1] === 'drift-native-credit-reward-ledger' ? $count + 1 : (int)$arguments[2];
    if ($target < $count || $target > 51) throw new InvalidArgumentException('Out-of-range stock reward ledger fixture count');
    while ($count++ < $target) credit_log(2, 'RPR', 2, ['extcredits1' => 1]);
    echo '{}';
} elseif ($arguments[1] === 'observe-native-credit-reward') {
    $currency = array_map(static fn(int $i): string => 'extcredits'.$i, range(1, 8));
    $counts = rows('SELECT uid, '.implode(', ', $currency).' FROM %t WHERE uid IN (1, 2, 3) ORDER BY uid', 'common_member_count', ['uid', ...$currency]);
    $deltas = implode(', ', array_map(static fn(string $column): string => 'l.'.$column, $currency));
    $balances = implode(', ', array_map(static fn(string $column): string => 'f.ac_'.$column, $currency));
    $logs = DB::fetch_all("SELECT l.logid, l.uid, l.operation, l.relatedid, l.dateline, f.uid field_uid, f.dateline field_dateline, $deltas, $balances
        FROM %t l LEFT JOIN %t f ON f.logid = l.logid WHERE l.uid IN (1, 2, 3) AND l.operation = 'RPR' ORDER BY l.logid",
        ['common_credit_log', 'common_credit_log_field']);
    foreach ($logs as &$row) {
        foreach (['logid', 'uid', 'relatedid', 'dateline', 'field_uid', 'field_dateline'] as $name) {
            $row[$name] = $row[$name] === null ? null : (int)$row[$name];
        }
        $row['delta'] = [];
        $row['after'] = [];
        foreach ($currency as $name) {
            $row['delta'][] = (int)$row[$name];
            $row['after'][] = $row['ac_'.$name] === null ? null : (int)$row['ac_'.$name];
            unset($row[$name], $row['ac_'.$name]);
        }
    }
    unset($row);
    $notices = rows('SELECT id, uid FROM %t WHERE uid IN (1, 2, 3) ORDER BY id', 'home_notification', ['uid']);
    echo json_encode(['rows' => $counts, 'logs' => $logs, 'notices' => $notices], JSON_THROW_ON_ERROR);
} elseif ($arguments[1] === 'seed-native-online-roster') {
    require_once libfile('function/friend');
    require_once libfile('function/cache');
    table_common_setting::t()->update_setting('friendstatus', 1);
    updatecache('setting');
    $useMemory = !C::memory()->gotcluster && C::memory()->gotset &&
        C::memory()->gothash && C::memory()->goteval && C::memory()->gotsortedset;
    $session = $useMemory ? new memory_common_session() : C::t('common_session');
    for ($uid = 4; $uid <= 30; $uid++) {
        $name = sprintf('stockroster%02d', $uid);
        table_common_member::t()->insert_user($uid, $name, md5(random_bytes(24)), $name.'@example.invalid', '127.0.0.1', 10,
            ['credits' => array_fill(0, 9, 0), 'emailstatus' => 1, 'profile' => ['fields' => '{}']]);
        $session->insert(['sid' => sprintf('r%05d', $uid), 'uid' => $uid, 'username' => $name, 'invisible' => (int)($uid === 30),
            'ip' => '127.0.0.1', 'lastactivity' => TIMESTAMP - $uid - 60, 'groupid' => 10,
            'action' => 0, 'lastolupdate' => 0, 'fid' => 0, 'tid' => 0]);
    }
    foreach ([5, 6, 30] as $friend) {
        DB::insert('home_friend', ['uid' => 2, 'fuid' => $friend, 'fusername' => sprintf('stockroster%02d', $friend),
            'gid' => 1, 'dateline' => TIMESTAMP - 60]);
    }
    friend_cache(2);
    echo '{}';
} elseif ($arguments[1] === 'observe-native-online-roster') {
    require_once libfile('function/friend');
    $session = new discuz_session();
    $rows = static fn(array $entries): array => array_values(array_map(static fn(array $entry): array =>
        ['id' => (string)$entry['uid'], 'name' => $entry['username'], 'invisible' => (bool)$entry['invisible']], $entries));
    $eligible = static fn(array $entry): bool => (int)$entry['uid'] >= 4;
    $members = $rows(array_filter($session->fetch_member(1, 0), $eligible));
    $friendIds = array_column(rows('SELECT fuid FROM %t WHERE uid = 2 ORDER BY fuid', 'home_friend', ['fuid']), 'fuid');
    $friends = array_values(array_filter($members, static fn(array $entry): bool => in_array((int)$entry['id'], $friendIds, true)));
    $wireFriends = $rows($session->fetch_all_by_uid($friendIds, 0, 24));
    $redisRangeError = null;
    if (getenv('TSDM_NATIVE_NOTICE_REDIS') === '1') {
        $redis = new Redis();
        $redis->connect('redis');
        $redis->eval('local start = ARGV[1]; return 0 >= start', ['0'], 0);
        $redisRangeError = $redis->getLastError();
        $redis->close();
    }
    echo json_encode(compact('members','friends','wireFriends','redisRangeError'), JSON_THROW_ON_ERROR);
} elseif ($arguments[1] === 'seed-native-member-profile') {
    require_once libfile('function/cache');
    require_once libfile('function/friend');
    table_common_setting::t()->update_batch(['homepagestyle' => 1, 'allowquickviewprofile' => 1,
        'friendstatus' => 1, 'nsprofiles' => 0]);
    $member = DB::fetch_first('SELECT groupid FROM %t WHERE uid = 2', ['common_member']);
    $viewer = DB::fetch_first('SELECT groupid FROM %t WHERE uid = 3', ['common_member']);
    DB::update('common_usergroup_field', ['allowviewprofile' => 1], ['groupid' => $viewer['groupid']]);
    DB::update('common_usergroup_field', ['maxsigsize' => 200], ['groupid' => $member['groupid']]);
    foreach (['bio', 'site'] as $field) {
        DB::update('common_member_profile_setting', ['available' => 1, 'invisible' => 0], ['fieldid' => $field]);
    }
    DB::update('common_member', ['email' => 'profile-owner@example.invalid', 'emailstatus' => 1, 'credits' => 372,
        'regdate' => 1700050000, 'timeoffset' => '8'], ['uid' => 2]);
    DB::update('common_member_count', ['extcredits1' => 416, 'oltime' => 17], ['uid' => 2]);
    DB::update('common_member_status', ['regip' => '192.0.2.41', 'regport' => 12345,
        'lastip' => '192.0.2.42', 'port' => 23456, 'lastvisit' => 1700053600,
        'lastactivity' => 1700057200, 'lastpost' => 1700060800, 'buyercredit' => 5], ['uid' => 2]);
    $fields = ['bio' => 'Disposable private bio', 'site' => 'https://profile-site.example.invalid/'];
    if (DB::result_first('SELECT uid FROM %t WHERE uid = 2', ['common_member_profile'])) {
        DB::update('common_member_profile', $fields, ['uid' => 2]);
    } else {
        DB::insert('common_member_profile', ['uid' => 2, 'fields' => '{}'] + $fields);
    }
    DB::update('common_member_field_home', ['privacy' => serialize(['profile' => ['bio' => 3]])], ['uid' => 2]);
    DB::update('common_member_field_forum', ['customstatus' => 'Disposable profile title',
        'sightml' => '<strong>Disposable signature</strong>'], ['uid' => 2]);
    DB::insert('common_member_username_history', ['username' => 'stock-old-profile-name', 'uid' => 2, 'dateline' => 1700040000]);
    DB::insert('home_friend', ['uid' => 2, 'fuid' => 1, 'fusername' => DB::result_first('SELECT username FROM %t WHERE uid = 1', ['common_member']), 'gid' => 1, 'dateline' => TIMESTAMP - 60]);
    friend_cache(2);
    foreach (['common_member', 'common_member_count', 'common_member_status', 'common_member_profile',
              'common_member_field_forum', 'common_member_field_home'] as $table) C::t($table)->clear_cache(2);
    updatecache(['setting','usergroups','profilesetting']);
    echo '{}';
} elseif ($arguments[1] === 'native-member-profile-ordinary-layout') {
    require_once libfile('function/cache');
    table_common_setting::t()->update_setting('homepagestyle', 0);
    DB::update('common_member', ['emailstatus' => 0], ['uid' => 2]);
    table_common_member::t()->clear_cache(2);
    updatecache('setting');
    echo '{}';
} elseif ($arguments[1] === 'observe-native-member-profile-visits') {
    $rows = rows('SELECT uid, vuid FROM %t WHERE uid = 2 ORDER BY vuid', 'home_visitor', ['uid','vuid']);
    echo json_encode($rows, JSON_THROW_ON_ERROR);
} elseif ($arguments[1] === 'observe-native-member-profile') {
    $member = DB::fetch_first('SELECT m.uid, m.username, m.groupid, m.email, m.emailstatus, m.credits,
        c.extcredits1, c.oltime, c.friends, s.regip, s.lastip, p.bio, p.site, f.customstatus, f.sightml
        FROM %t m JOIN %t c USING (uid) JOIN %t s USING (uid) JOIN %t p USING (uid) JOIN %t f USING (uid) WHERE m.uid = 2',
        ['common_member', 'common_member_count', 'common_member_status', 'common_member_profile', 'common_member_field_forum']);
    echo json_encode($member, JSON_THROW_ON_ERROR);
} elseif ($arguments[1] === 'seed-native-stock-friends') {
    require_once libfile('function/cache');
    require_once libfile('function/friend');
    table_common_setting::t()->update_batch(['friendstatus' => 1, 'friendgroupnum' => 4]);
    $members = rows('SELECT uid, username, groupid FROM %t WHERE uid IN (1, 2, 3) ORDER BY uid', 'common_member', ['uid','groupid']);
    $names = array_column($members, 'username', 'uid');
    foreach ($members as $member) {
        DB::update('common_usergroup_field', ['allowfriend' => 1, 'maxfriendnum' => 20], ['groupid' => $member['groupid']]);
        DB::update('common_member_field_home', ['allowasfriend' => 1], ['uid' => $member['uid']]);
    }
    foreach ([[1,2], [1,3], [2,1], [3,1]] as [$uid, $fuid]) {
        DB::insert('home_friend', ['uid' => $uid, 'fuid' => $fuid,
            'fusername' => $names[$fuid], 'gid' => 1, 'dateline' => TIMESTAMP - 60]);
    }
    foreach ([1, 2, 3] as $uid) friend_cache($uid);
    updatecache(['setting','usergroups']);
    echo '{}';
} elseif ($arguments[1] === 'observe-native-stock-friends') {
    $edges = rows('SELECT uid, fuid, fusername, gid FROM %t WHERE uid IN (1, 2, 3) ORDER BY uid, fuid',
        'home_friend', ['uid','fuid','gid']);
    $pending = rows('SELECT uid, fuid, fusername, gid, note FROM %t WHERE uid IN (1, 2, 3) ORDER BY uid, fuid',
        'home_friend_request', ['uid','fuid','gid']);
    $counts = rows('SELECT uid, friends FROM %t WHERE uid IN (1, 2, 3) ORDER BY uid', 'common_member_count', ['uid','friends']);
    $notices = rows("SELECT id, uid, authorid, `new`, from_id, from_idtype FROM %t WHERE `type` = 'friend' AND uid IN (1, 2, 3) ORDER BY id",
        'home_notification', ['uid','authorid','new','from_id']);
    echo json_encode(compact('edges','pending','counts','notices'), JSON_THROW_ON_ERROR);
} elseif ($arguments[1] === 'seed-native-stock-favorites') {
    require_once libfile('function/cache');
    table_common_setting::t()->update_setting('favoritestatus', 1);
    updatecache('setting');
    $forum = DB::fetch_first("SELECT fid, name FROM %t WHERE type = 'forum' AND status = 1 ORDER BY fid LIMIT 1", ['forum_forum']);
    $fid = (int)$forum['fid'];
    if (!$fid) throw new RuntimeException('The stock fixture has no forum board');
    $tid = 15000;
    $subject = 'Disposable native favorite thread';
    DB::insert('forum_thread', ['tid' => $tid, 'fid' => $fid, 'posttableid' => 0, 'authorid' => 3,
        'author' => 'labthird', 'subject' => $subject, 'dateline' => TIMESTAMP - 60, 'lastpost' => TIMESTAMP - 60,
        'lastposter' => 'labthird', 'displayorder' => 0, 'maxposition' => 1, 'favtimes' => 1]);
    DB::insert('forum_post', ['pid' => 15001, 'fid' => $fid, 'tid' => $tid, 'position' => 1,
        'first' => 1, 'authorid' => 3, 'author' => 'labthird', 'subject' => $subject,
        'message' => 'Disposable native favorite thread body', 'dateline' => TIMESTAMP - 60, 'invisible' => 0,
        'premsg' => '', 'bestanswer' => 0]);
    DB::update('forum_forum', ['favtimes' => 1], ['fid' => $fid]);
    foreach ([['tid', $tid, $subject], ['fid', $fid, $forum['name']]] as [$kind, $id, $title]) {
        DB::insert('home_favorite', ['uid' => 3, 'idtype' => $kind, 'id' => $id,
            'title' => $title, 'description' => 'Independent member favorite', 'dateline' => TIMESTAMP - 60]);
    }
    echo json_encode(compact('fid', 'tid'), JSON_THROW_ON_ERROR);
} elseif ($arguments[1] === 'observe-native-stock-favorites') {
    $fid = (int)$arguments[2];
    $rows = rows('SELECT favid, uid, idtype, id, title, description FROM %t WHERE uid IN (2, 3) ORDER BY favid',
        'home_favorite', ['favid', 'uid', 'id']);
    $counters = [
        'thread' => (int)DB::result_first('SELECT favtimes FROM %t WHERE tid = 15000', ['forum_thread']),
        'forum' => (int)DB::result_first('SELECT favtimes FROM %t WHERE fid = %d', ['forum_forum', $fid]),
    ];
    echo json_encode(compact('rows', 'counters'), JSON_THROW_ON_ERROR);
} elseif (in_array($arguments[1], ['seed-native-stock-mentions', 'observe-native-stock-mentions'], true)) {
    if ($arguments[1] === 'seed-native-stock-mentions') {
        DB::insert('home_follow', ['uid' => 2, 'username' => 'labmember', 'followuid' => 3,
            'fusername' => 'labthird', 'status' => 0, 'dateline' => TIMESTAMP]);
        DB::insert('home_friend', ['uid' => 2, 'fuid' => 1,
            'fusername' => 'labfounder', 'dateline' => TIMESTAMP]);
    }
    $edges = static function(string $table, string $target): array {
        return array_map(static fn(array $row): array => [$row['uid'], $row[$target], $row['fusername']],
            rows("SELECT uid, $target, fusername FROM %t WHERE uid IN (2, 3) ORDER BY uid, $target", $table, ['uid', $target]));
    };
    echo json_encode(['follow' => $edges('home_follow', 'followuid'), 'friend' => $edges('home_friend', 'fuid')], JSON_THROW_ON_ERROR);
} elseif ($arguments[1] === 'toggle-exact-comments') {
    require_once libfile('function/cache');
    if (!in_array($arguments[2], ['0', '2'], true)) throw new InvalidArgumentException('Unexpected comment limit');
    table_common_setting::t()->update_setting('commentnumber', $arguments[2]);
    updatecache('setting');
    echo '{}';
} elseif ($arguments[1] === 'enable-exact-comment-scores') {
    require_once libfile('function/cache');
    table_common_setting::t()->update_setting('commentitem', '0'.chr(0).chr(0).chr(0)."Clarity\nDetail\nContext");
    updatecache('setting');
    echo '{}';
} elseif ($arguments[1] === 'seed-exact-comment-sibling-parent') {
    $parent = table_forum_postcomment::t()->insert([
        'tid' => 14900, 'pid' => 14903, 'authorid' => 1, 'author' => 'labfounder',
        'comment' => 'Disposable sibling parent', 'dateline' => TIMESTAMP,
    ], true);
    echo json_encode(['id' => (string)$parent], JSON_THROW_ON_ERROR);
} elseif ($arguments[1] === 'fail-exact-comment-effects') {
    $table = DB::table('forum_post');
    DB::query("CREATE TRIGGER fixture_fail_exact_comment_effects BEFORE UPDATE ON `$table` FOR EACH ROW
        BEGIN
            IF OLD.pid = 14902 THEN
                SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Disposable exact comment effect failure';
            END IF;
        END");
    echo '{}';
} elseif ($arguments[1] === 'prepare-exact-comment-race') {
    $table = DB::table('forum_postcomment');
    $barrier = DB::table('fixture_exact_comment_barrier');
    DB::query("CREATE TABLE `$barrier` (id INT PRIMARY KEY) ENGINE=InnoDB");
    DB::query("INSERT INTO `$barrier` VALUES (1)");
    DB::query("CREATE TRIGGER fixture_exact_comment_race BEFORE INSERT ON `$table` FOR EACH ROW
        BEGIN DECLARE waited INT;
            IF NEW.exactparent IS NOT NULL THEN
                SELECT id INTO waited FROM `$barrier` WHERE id = 1 FOR UPDATE;
            END IF;
        END");
    echo '{}';
} elseif ($arguments[1] === 'drop-exact-comment-race-parent') {
    DB::delete('forum_postcomment', ['id' => 9002]);
    echo '{}';
} elseif ($arguments[1] === 'check-exact-comment-collision') {
    // This is the stock predicate used when a forum post with the same numeric ID is deleted.
    $legacy = table_forum_postcomment::t()->insert(['tid' => 14900, 'pid' => 14902, 'rpid' => 9003,
        'author' => 'labthird', 'authorid' => 3, 'comment' => 'Legacy post-derived collision', 'dateline' => TIMESTAMP - 30], true);
    table_forum_postcomment::t()->delete_by_rpid(9003);
    $exact = rows('SELECT id, rpid, exactparent FROM %t WHERE tid = 14900 AND exactparent = 9003 ORDER BY id',
        'forum_postcomment', ['rpid','exactparent']);
    echo json_encode(['legacyRemoved' => !table_forum_postcomment::t()->fetch($legacy), 'exact' => $exact], JSON_THROW_ON_ERROR);
} elseif ($arguments[1] === 'install-exact-comment-schema') {
    DB::query('ALTER TABLE %t ADD COLUMN exactparent INT UNSIGNED NULL DEFAULT NULL', ['forum_postcomment']);
    echo '{}';
} elseif ($arguments[1] === 'seed-native-post-comment') {
    require_once libfile('function/cache');
    $settings = table_common_setting::t();
    $group = (int)DB::result_first('SELECT groupid FROM %t WHERE uid = 2', ['common_member']);
    $groupCredit = (int)DB::result_first('SELECT creditshigher FROM %t WHERE groupid = %d', ['common_usergroup', $group]);
    $commentItems = ($arguments[2] ?? '') === 'nested' ? '' : '0'.chr(0).chr(0).chr(0)."Clarity\nDetail\nContext";
    $settings->update_batch(['allowpostcomment' => [1], 'commentnumber' => 2, 'commentfirstpost' => 1, 'commentpostself' => 0,
        'commentitem' => $commentItems, 'floodctrl' => 0, 'creditsformula' => (string)$groupCredit]);
    DB::update('common_usergroup_field', ['allowcommentpost' => 3, 'allowcommentitem' => 1], ['groupid' => $group]);
    updatecache(['setting','usergroups']);
    $fid = (int)DB::result_first("SELECT fid FROM %t WHERE type = 'forum' AND status = 1 ORDER BY fid LIMIT 1", ['forum_forum']);
    if (!$fid) throw new RuntimeException('The stock fixture has no forum board');
    $tid = 14900;
    $title = 'Disposable native post-comment thread';
    $time = TIMESTAMP - 60;
    DB::insert('forum_thread', ['tid' => $tid, 'fid' => $fid, 'posttableid' => 0, 'authorid' => 3,
        'author' => 'labthird', 'subject' => $title, 'dateline' => $time, 'lastpost' => $time + 3,
        'lastposter' => 'labmember', 'displayorder' => 0, 'maxposition' => 3, 'replies' => 2, 'comments' => 3]);
    foreach (['Disposable comment opener', 'Disposable commented reply', 'Disposable untouched reply'] as $index => $message) {
        $position = $index + 1;
        DB::insert('forum_post', ['pid' => $tid + $position, 'fid' => $fid, 'tid' => $tid, 'position' => $position,
            'first' => $index === 0 ? 1 : 0, 'authorid' => $index === 2 ? 2 : 3, 'author' => $index === 2 ? 'labmember' : 'labthird',
            'subject' => $title, 'message' => $message, 'comment' => $index === 1 ? 1 : 0, 'premsg' => '', 'bestanswer' => 0,
            'dateline' => $time + $position, 'invisible' => 0]);
    }
    foreach (range(1,3) as $index) {
        DB::insert('forum_postcomment', ['id' => 9000 + $index, 'tid' => $tid, 'pid' => 14902, 'authorid' => 1,
            'author' => 'labfounder', 'comment' => 'Disposable old comment '.$index, 'dateline' => $time + $index]);
    }
    if (in_array($arguments[2] ?? '', ['moderator-removal', 'moderator-removal-scores', 'moderator-removal-final'], true)) {
        DB::update('forum_postcomment', ['authorid' => 2, 'author' => 'labmember'], ['id' => 9001]);
        DB::insert('forum_postcomment', ['id' => 9004, 'tid' => $tid, 'pid' => 14903, 'authorid' => 2,
            'author' => 'labmember', 'comment' => 'Disposable sibling comment', 'dateline' => $time + 4]);
        DB::update('forum_post', ['comment' => 1], ['pid' => 14903]);
        if ($arguments[2] === 'moderator-removal-final') {
            DB::update('forum_post', ['authorid' => 3, 'author' => 'labthird'], ['pid' => 14903]);
        }
        DB::update('forum_thread', ['comments' => 4], ['tid' => $tid]);
        if ($arguments[2] === 'moderator-removal-scores') {
            DB::update('forum_postcomment', ['score' => 1, 'comment' => 'Clarity: <i>4</i> <br />Disposable old comment 1'], ['id' => 9001]);
            DB::update('forum_postcomment', ['score' => 1, 'comment' => 'Clarity: <i>2</i> <br />Disposable old comment 2'], ['id' => 9002]);
            DB::insert('forum_postcomment', ['id' => 9006, 'tid' => $tid, 'pid' => 14902, 'authorid' => -1,
                'author' => '', 'comment' => 'Clarity: <i>3.0</i> ', 'dateline' => $time + 5]);
        }
    }
    echo json_encode(['fid' => $fid, 'group' => $group], JSON_THROW_ON_ERROR);
} elseif ($arguments[1] === 'drop-native-post-comment-parent') {
    $parent = table_forum_postcomment::t()->fetch(9001);
    if (!$parent || (int)$parent['pid'] !== 14902 || (int)$parent['tid'] !== 14900 || (int)$parent['authorid'] !== 1) {
        throw new RuntimeException('The expected disposable parent was not present');
    }
    table_forum_postcomment::t()->delete(9001);
    echo json_encode(['removed' => '9001'], JSON_THROW_ON_ERROR);
} elseif ($arguments[1] === 'set-native-moderator-comment-policy') {
    require_once libfile('function/cache');
    $reasonpm = $arguments[2] ?? '';
    if (!in_array($reasonpm, ['0', '1', '2', '3'], true)) {
        throw new RuntimeException('Unexpected fixture notice policy');
    }
    $group = (int)DB::result_first('SELECT groupid FROM %t WHERE uid = 1', ['common_member']);
    DB::update('common_usergroup_field', ['reasonpm' => (int)$reasonpm], ['groupid' => $group]);
    updatecache('usergroups');
    echo json_encode(['reasonpm' => (int)$reasonpm], JSON_THROW_ON_ERROR);
} elseif ($arguments[1] === 'seed-native-moderator-comment-guest') {
    DB::insert('forum_postcomment', ['id' => 9005, 'tid' => 14900, 'pid' => 14903, 'authorid' => 0,
        'author' => '', 'comment' => 'Disposable guest bystander', 'dateline' => TIMESTAMP - 10]);
    DB::query('UPDATE %t SET comments = comments + 1 WHERE tid = 14900', ['forum_thread']);
    table_forum_postcache::t()->delete(14903);
    echo json_encode(['id' => 9005], JSON_THROW_ON_ERROR);
} elseif ($arguments[1] === 'observe-native-post-comment') {
    $comments = rows('SELECT id, tid, pid, author, authorid, score, rpid, dateline, comment FROM %t WHERE tid = 14900 ORDER BY id',
        'forum_postcomment', ['tid','pid','authorid','score','rpid','dateline']);
    $posts = rows('SELECT pid, authorid, comment, invisible, message FROM %t WHERE tid = 14900 ORDER BY pid', 'forum_post', ['pid','authorid','comment','invisible']);
    $thread = rows('SELECT tid, replies, comments FROM %t WHERE tid = 14900', 'forum_thread', ['tid','replies','comments']);
    $notices = rows("SELECT id, uid, authorid, `new`, from_id, from_idtype, note FROM %t WHERE `type` = 'pcomment' ORDER BY id",
        'home_notification', ['uid','authorid','new','from_id']);
    $credits = rows('SELECT uid, extcredits1, extcredits2, posts FROM %t WHERE uid IN (1, 2, 3) ORDER BY uid',
        'common_member_count', ['uid','extcredits1','extcredits2','posts']);
    echo json_encode(compact('comments','posts','thread','notices','credits'), JSON_THROW_ON_ERROR);
} elseif ($arguments[1] === 'seed-native-report-roundtrip') {
    require_once libfile('function/cache');
    $settings = table_common_setting::t();
    $settings->update_batch(['report_reward' => ['min' => -5, 'max' => 5], 'creditstrans' => '1',
        'report_receive' => ['adminuser' => [1], 'supmoderator' => []]]);
    updatecache('setting');
    $fid = (int)DB::result_first("SELECT fid FROM %t WHERE type = 'forum' AND status = 1 ORDER BY fid LIMIT 1", ['forum_forum']);
    if (!$fid) throw new RuntimeException('The stock fixture has no forum board');
    $tid = 14700;
    $title = 'Disposable native report thread';
    $time = TIMESTAMP - 60;
    DB::insert('forum_thread', ['tid' => $tid, 'fid' => $fid, 'posttableid' => 0, 'authorid' => 1,
        'author' => 'labfounder', 'subject' => $title, 'dateline' => $time, 'lastpost' => $time + 3,
        'lastposter' => 'labmember', 'displayorder' => 0, 'maxposition' => 3, 'replies' => 2]);
    foreach (['Disposable report opener', 'Disposable reported reply', 'Disposable reporter-owned reply'] as $index => $message) {
        $position = $index + 1;
        DB::insert('forum_post', ['pid' => $tid + $position, 'fid' => $fid, 'tid' => $tid, 'position' => $position,
            'first' => $index === 0 ? 1 : 0, 'authorid' => $index === 2 ? 2 : 1, 'author' => $index === 2 ? 'labmember' : 'labfounder',
            'subject' => $title, 'message' => $message, 'premsg' => '', 'bestanswer' => 0,
            'dateline' => $time + $position, 'invisible' => 0]);
    }
    $url = 'forum.php?mod=redirect&goto=findpost&ptid=0&pid=14701';
    DB::insert('common_report', ['id' => 801, 'urlkey' => md5($url), 'url' => $url, 'message' => 'Disposable unrelated pending report',
        'uid' => 3, 'username' => 'labthird', 'dateline' => $time, 'fid' => $fid]);
    echo json_encode(['fid' => $fid], JSON_THROW_ON_ERROR);
} elseif ($arguments[1] === 'seed-native-reported-split-post') {
    require_once libfile('function/cache');
    $fid = (int)$arguments[2];
    $tid = 14800;
    $time = TIMESTAMP - 60;
    $title = 'Disposable archived report thread';
    DB::query('CREATE TABLE %t LIKE %t', ['forum_post_1', 'forum_post']);
    $info = [0 => ['memo' => 'Base'], 1 => ['memo' => 'Split']];
    table_common_setting::t()->update_batch(['posttableids' => [0,1], 'posttable_info' => $info, 'postperpage' => 10]);
    savecache('posttableids', [0,1]);
    savecache('posttable_info', $info);
    updatecache('setting');
    DB::insert('forum_thread', ['tid' => $tid, 'fid' => $fid, 'posttableid' => 1, 'authorid' => 1,
        'author' => 'labfounder', 'subject' => $title, 'dateline' => $time, 'lastpost' => $time + 12,
        'lastposter' => 'labfounder', 'displayorder' => 0, 'maxposition' => 12, 'replies' => 11]);
    foreach (range(1,12) as $position) {
        DB::insert('forum_post_1', ['pid' => $tid + $position, 'fid' => $fid, 'tid' => $tid, 'position' => $position,
            'first' => $position === 1 ? 1 : 0, 'authorid' => 1, 'author' => 'labfounder', 'subject' => $title,
            'message' => 'Disposable archived report floor '.$position, 'premsg' => '', 'bestanswer' => 0,
            'dateline' => $time + $position, 'invisible' => 0]);
    }
    foreach ([803 => 'forum.php?mod=redirect&goto=findpost&ptid=0&pid=14812',
        804 => 'forum.php?mod=redirect&goto=findpost&ptid=14800&pid=14812', 805 => 'https://unrelated.invalid/'] as $id => $url) {
        DB::insert('common_report', ['id' => $id, 'urlkey' => md5($url), 'url' => $url, 'message' => 'Disposable reported target '.$id,
            'uid' => 3, 'username' => 'labthird', 'dateline' => $time + $id - 803, 'fid' => $fid]);
    }
    echo '{}';
} elseif ($arguments[1] === 'observe-native-reported-split-post') {
    $post = rows('SELECT pid, tid, fid, position, authorid, invisible FROM %t WHERE pid = 14812', 'forum_post_1',
        ['pid','tid','fid','position','authorid','invisible']);
    $baseCount = (int)DB::result_first('SELECT COUNT(*) FROM %t WHERE pid = 14812', ['forum_post']);
    $reports = rows('SELECT id, url, opuid FROM %t WHERE id BETWEEN 803 AND 805 ORDER BY id', 'common_report', ['opuid']);
    echo json_encode(compact('post','baseCount','reports'), JSON_THROW_ON_ERROR);
} elseif ($arguments[1] === 'observe-native-report-roundtrip') {
    $reports = rows('SELECT id, url, message, uid, username, num, dateline, opuid, opname, optime, opresult, fid FROM %t ORDER BY id',
        'common_report', ['uid','num','dateline','opuid','optime','fid']);
    $posts = rows('SELECT pid, tid, authorid, invisible, message FROM %t WHERE tid = 14700 ORDER BY pid',
        'forum_post', ['pid','tid','authorid','invisible']);
    $notices = rows("SELECT id, uid, authorid, `new`, from_idtype, note FROM %t WHERE `type` = 'report' ORDER BY id", 'home_notification', ['uid','authorid','new']);
    $creditLog = rows("SELECT uid, relatedid FROM %t WHERE operation = 'RPC' ORDER BY logid", 'common_credit_log', ['uid','relatedid']);
    echo json_encode(compact('reports','posts','notices','creditLog'), JSON_THROW_ON_ERROR);
} elseif ($arguments[1] === 'seed-native-reports') {
    require_once libfile('function/cache');
    table_common_setting::t()->update_setting('report_reward', ['min' => -5, 'max' => 5]);
    table_common_setting::t()->update_setting('creditstrans', '1');
    updatecache('setting');
    $modcp = ($arguments[2] ?? '') === 'modcp';
    $fid = $modcp ? (int)DB::result_first("SELECT fid FROM %t WHERE type = 'forum' AND status = 1 ORDER BY fid LIMIT 1", ['forum_forum']) : 0;
    if ($modcp && !$fid) throw new RuntimeException('The stock fixture has no forum board');
    foreach (['pending' => 800, 'resolved' => 900] as $scope => $base) {
        foreach (range(1, 24) as $index) {
            $id = $base + $index;
            $url = "https://report-target.invalid/$scope/$id";
            if ($modcp && $id === 803) $url = '/forum.php?mod=redirect&goto=findpost&ptid=12100&pid=12103';
            $resolved = $scope === 'resolved';
            DB::insert('common_report', ['id' => $id, 'urlkey' => md5($url), 'url' => $url, 'message' => "Fixture report $id",
                'uid' => 2, 'username' => 'labmember', 'num' => 1, 'dateline' => TIMESTAMP - 7 * 86400 + $index,
                'opuid' => $resolved ? 1 : 0, 'opname' => $resolved ? 'labfounder' : '',
                'optime' => $resolved ? TIMESTAMP - 6 * 86400 + $index : 0, 'opresult' => $resolved ? 'ignore' : '', 'fid' => $modcp ? ($id === 824 ? 0 : $fid) : (2 + $index % 2)]);
        }
    }
    echo $modcp ? json_encode(['fid' => $fid], JSON_THROW_ON_ERROR) : '{}';
} elseif ($arguments[1] === 'change-native-modcp-report') {
    DB::update('common_report', ['message' => $arguments[2]], ['id' => 803]);
    echo '{}';
} elseif ($arguments[1] === 'move-native-report') {
    DB::update('common_report', ['opuid' => 1, 'opname' => 'labfounder', 'optime' => TIMESTAMP, 'opresult' => 'ignore'], ['id' => 801]);
    echo '{}';
} elseif ($arguments[1] === 'observe-native-reports') {
    $reports = rows('SELECT id, url, message, uid, num, dateline, opuid, opname, optime, opresult, fid FROM %t ORDER BY id',
        'common_report', ['uid', 'num', 'dateline', 'opuid', 'optime', 'fid']);
    $rpc = rows("SELECT logid, uid, relatedid FROM %t WHERE uid = 2 AND operation = 'RPC' ORDER BY logid", 'common_credit_log', ['logid', 'uid', 'relatedid']);
    $notices = rows("SELECT id, uid FROM %t WHERE uid = 2 AND type = 'report' ORDER BY id", 'home_notification', ['uid']);
    echo json_encode(['rows' => $reports, 'rpc' => $rpc, 'notices' => $notices], JSON_THROW_ON_ERROR);
} elseif ($arguments[1] === 'observe-native-report-reward') {
    $balances = rows('SELECT uid, extcredits1, extcredits2, extcredits3 FROM %t WHERE uid IN (1, 2, 3) ORDER BY uid',
        'common_member_count', ['uid', 'extcredits1', 'extcredits2', 'extcredits3']);
    $rpc = rows("SELECT logid, uid, relatedid, extcredits1, extcredits2 FROM %t WHERE operation = 'RPC' ORDER BY logid",
        'common_credit_log', ['logid', 'uid', 'relatedid', 'extcredits1', 'extcredits2']);
    $notices = rows("SELECT id, uid, `new`, type, note FROM %t ORDER BY id", 'home_notification', ['uid', 'new']);
    $prompts = rows('SELECT uid, newprompt, newpm FROM %t WHERE uid IN (1, 2, 3) ORDER BY uid',
        'common_member', ['uid', 'newprompt', 'newpm']);
    echo json_encode(['balances' => $balances, 'rpc' => $rpc, 'notices' => $notices, 'prompts' => $prompts], JSON_THROW_ON_ERROR);
} elseif ($arguments[1] === 'seed-native-credit-set') {
    require_once libfile('function/cache');
    table_common_setting::t()->update_setting('extcredits', [
        1 => ['title' => 'Fixture Coins', 'unit' => 'coins', 'ratio' => 0, 'available' => 1],
        2 => ['title' => 'Fixture Stars', 'unit' => 'stars', 'ratio' => 0, 'available' => 1],
    ]);
    updatecache('setting');
    foreach ([2 => [46, -5, 23], 3 => [61, 8, 31]] as $uid => [$coins, $stars, $disabled]) {
        DB::update('common_member_count', ['extcredits1' => $coins, 'extcredits2' => $stars, 'extcredits3' => $disabled], ['uid' => $uid]);
        table_common_member_count::t()->clear_cache($uid);
    }
    echo '{}';
} elseif ($arguments[1] === 'drift-native-credit-set') {
    DB::update('common_member_count', ['extcredits2' => -6], ['uid' => 2]);
    table_common_member_count::t()->clear_cache(2);
    echo '{}';
} elseif ($arguments[1] === 'observe-native-credit-set') {
    $balances = rows('SELECT uid, extcredits1, extcredits2, extcredits3 FROM %t WHERE uid IN (1, 2, 3) ORDER BY uid',
        'common_member_count', ['uid', 'extcredits1', 'extcredits2', 'extcredits3']);
    $notices = rows("SELECT id, uid FROM %t WHERE uid IN (1, 2, 3) AND from_idtype = 'changecredits' ORDER BY id",
        'home_notification', ['uid']);
    echo json_encode(['balances' => $balances, 'notices' => $notices], JSON_THROW_ON_ERROR);
} elseif ($arguments[1] === 'observe-native-credit-notice') {
    $balances = rows('SELECT uid, extcredits1, extcredits2, extcredits3 FROM %t WHERE uid IN (1, 2, 3) ORDER BY uid',
        'common_member_count', ['uid', 'extcredits1', 'extcredits2', 'extcredits3']);
    $notices = rows("SELECT id, uid, `new`, type, authorid, from_idtype, from_num, note FROM %t ORDER BY id",
        'home_notification', ['uid', 'new', 'authorid', 'from_num']);
    $prompts = rows('SELECT uid, newprompt, newpm FROM %t WHERE uid IN (1, 2, 3) ORDER BY uid',
        'common_member', ['uid', 'newprompt', 'newpm']);
    echo json_encode(['balances' => $balances, 'notices' => $notices, 'prompts' => $prompts], JSON_THROW_ON_ERROR);
} elseif ($arguments[1] === 'seed-native-group-edit') {
    foreach ([[71, 0, 'Fixture discretionary'], [72, 3, 'Fixture fixed moderation'], [73, 0, 'Fixture extended']] as [$id, $role, $title]) {
        DB::insert('common_usergroup', ['groupid' => $id, 'radminid' => $role, 'type' => 'special', 'grouptitle' => $title, 'allowvisit' => 1]);
        $fields = DB::fetch_first('SELECT * FROM %t WHERE groupid = 10', ['common_usergroup_field']);
        $fields['groupid'] = $id;
        DB::insert('common_usergroup_field', $fields);
        if ($role) {
            $permissions = DB::fetch_first('SELECT * FROM %t WHERE admingid = %d', ['common_admingroup', $role]);
            $permissions['admingid'] = $id;
            DB::insert('common_admingroup', $permissions);
        }
    }
    require_once libfile('function/cache');
    updatecache('usergroups');
    $offset = DB::result_first('SELECT timeoffset FROM %t WHERE uid = 1', ['common_member']);
    if ($offset === '' || (float)$offset === 9999.0) $offset = getglobal('setting/timeoffset');
    $seconds = (int)((float)$offset * 3600);
    $main = gmdate('Y-m-d', TIMESTAMP + $seconds + 5 * 86400);
    $extension = gmdate('Y-m-d', TIMESTAMP + $seconds + 2 * 86400);
    echo json_encode(['main' => $main, 'extension' => $extension, 'offsetHours' => (int)$offset,
        'past' => gmdate('Y-m-d', TIMESTAMP + $seconds - 86400),
        'mainTime' => strtotime($main.'T00:00:00Z') - $seconds,
        'extensionTime' => strtotime($extension.'T00:00:00Z') - $seconds], JSON_THROW_ON_ERROR);
} elseif ($arguments[1] === 'observe-native-group-edit') {
    $members = rows('SELECT uid, groupid, adminid, groupexpiry, extgroupids FROM %t WHERE uid IN (1, 2, 3) ORDER BY uid',
        'common_member', ['uid', 'groupid', 'adminid', 'groupexpiry']);
    $terms = dunserialize(DB::result_first('SELECT groupterms FROM %t WHERE uid = 2', ['common_member_field_forum'])) ?: [];
    $notices = rows("SELECT id, uid, from_idtype FROM %t WHERE uid = 2 AND from_idtype = 'changeusergroup' ORDER BY id",
        'home_notification', ['uid']);
    echo json_encode(['target' => $members[1], 'unrelated' => [$members[0], $members[2]], 'terms' => $terms, 'notices' => $notices], JSON_THROW_ON_ERROR);
} elseif (in_array($arguments[1], ['set-native-combined-expiry', 'clear-native-combined-expiry'], true)) {
    $expiry = $arguments[1] === 'set-native-combined-expiry' ? TIMESTAMP + 86400 : 0;
    $terms = $expiry ? ['main' => ['time' => $expiry, 'adminid' => 0, 'groupid' => 10]] : [];
    DB::update('common_member', ['groupexpiry' => $expiry], ['uid' => 2]);
    DB::update('common_member_field_forum', ['groupterms' => $expiry ? serialize($terms) : ''], ['uid' => 2]);
    table_common_member::t()->clear_cache(2);
    echo '{}';
} elseif ($arguments[1] === 'seed-native-combined') {
    if (in_array($arguments[2], ['lift', 'lift-zero', 'lift-unknown', 'switch'], true)) {
        $expiry = TIMESTAMP + 86400;
        $main = match ($arguments[2]) {
            'lift' => ['time' => $expiry, 'adminid' => 2, 'groupid' => 2],
            'lift-zero' => ['time' => $expiry, 'adminid' => 0, 'groupid' => 0],
            'lift-unknown' => ['time' => $expiry],
            default => ['time' => $expiry, 'adminid' => 0, 'groupid' => 10],
        };
        DB::update('common_member', ['adminid' => -1, 'groupid' => 4, 'groupexpiry' => $expiry], ['uid' => 2]);
        DB::update('common_member_field_forum', ['groupterms' => serialize([
            'main' => $main, 'ext' => [4 => $expiry],
        ])], ['uid' => 2]);
        table_common_member::t()->clear_cache(2);
    }
    if ($arguments[2] === 'extended') {
        $expiry = TIMESTAMP + 86400;
        DB::update('common_member', ['extgroupids' => '3', 'groupexpiry' => $expiry], ['uid' => 2]);
        DB::update('common_member_field_forum', ['groupterms' => serialize(['ext' => [3 => $expiry]])], ['uid' => 2]);
        table_common_member::t()->clear_cache(2);
    }
    foreach ([[2, 0], [2, 83], [3, 83]] as [$uid, $rpid]) {
        DB::insert('forum_postcomment', ['tid' => 80, 'pid' => 82, 'authorid' => $uid, 'rpid' => $rpid]);
    }
    $audit = DB::table('fixture_combined_ban_notice');
    $notice = DB::table('home_notification');
    DB::query("CREATE TABLE `$audit` (seq INT NOT NULL AUTO_INCREMENT PRIMARY KEY, step VARCHAR(7), noticeid BIGINT, origin VARCHAR(12)) ENGINE=InnoDB");
    DB::query("CREATE TRIGGER fixture_combined_ban_insert AFTER INSERT ON `$notice` FOR EACH ROW
        INSERT INTO `$audit` (step, noticeid, origin) SELECT 'insert', NEW.id, NEW.from_idtype
        WHERE NEW.uid = 2 AND NEW.from_idtype IN ('banspeak', 'banvisit', 'banstatus')");
    DB::query("CREATE TRIGGER fixture_combined_ban_delete AFTER DELETE ON `$notice` FOR EACH ROW
        INSERT INTO `$audit` (step, noticeid, origin) SELECT 'delete', OLD.id, OLD.from_idtype
        WHERE OLD.uid = 2 AND OLD.from_idtype IN ('banspeak', 'banvisit', 'banstatus')");
    echo '{}';
} elseif ($arguments[1] === 'observe-native-combined') {
    $member = rows('SELECT uid, status, adminid, groupid, groupexpiry FROM %t WHERE uid = 2',
        'common_member', ['uid', 'status', 'adminid', 'groupid', 'groupexpiry'])[0];
    $terms = dunserialize(DB::result_first('SELECT groupterms FROM %t WHERE uid = 2', ['common_member_field_forum']));
    $history = rows('SELECT operatorid, action, reason FROM %t WHERE uid = 2 ORDER BY cid', 'common_member_crime', ['operatorid', 'action']);
    $comments = rows('SELECT authorid, rpid FROM %t WHERE tid = 80 ORDER BY id', 'forum_postcomment', ['authorid', 'rpid']);
    $historyTime = (int)DB::result_first('SELECT dateline FROM %t WHERE uid = 2 ORDER BY cid DESC LIMIT 1', ['common_member_crime']);
    $noticeEvents = rows('SELECT step, noticeid, origin FROM %t ORDER BY seq', 'fixture_combined_ban_notice', ['noticeid']);
    echo json_encode(['member' => $member, 'termExpiry' => $terms['main']['time'] ?? null, 'restoreGroup' => $terms['main']['groupid'] ?? null,
        'extExpiry' => $terms['ext'] ?? [],
        'history' => $history, 'historyTime' => $historyTime, 'comments' => $comments, 'noticeEvents' => $noticeEvents], JSON_THROW_ON_ERROR);
} elseif (in_array($arguments[1], ['downgrade-ban-others-operator', 'restore-ban-others-operator'], true)) {
    $downgrade = $arguments[1] === 'downgrade-ban-others-operator';
    if ($downgrade) {
        DB::insert('common_admincp_member', ['uid' => 1, 'cpgroupid' => 0, 'customperm' => '']);
    } else {
        DB::delete('common_admincp_member', ['uid' => 1]);
    }
    DB::update('common_member', ['adminid' => $downgrade ? 2 : 1], ['uid' => 1]);
    table_common_member::t()->clear_cache(1);
    echo '{}';
} elseif ($arguments[1] === 'seed-ban-others') {
    foreach ([1, 2, 3] as $uid) {
        DB::insert('home_clickuser', ['uid' => $uid, 'id' => 80 + $uid]);
        DB::insert('forum_promotion', ['uid' => $uid, 'ip' => '192.0.2.'.$uid]);
    }
    foreach ([[1, 2], [2, 3], [3, 1]] as [$uid, $peer]) {
        foreach (['home_visitor' => 'vuid', 'home_follow' => 'followuid', 'home_friend' => 'fuid', 'home_friend_request' => 'fuid'] as $table => $column) {
            DB::insert($table, ['uid' => $uid, $column => $peer, 'dateline' => TIMESTAMP]);
        }
    }
    foreach ([[1, 2, 'uid'], [2, 1, 'blog'], [3, 2, 'blog'], [3, 1, 'uid']] as [$uid, $id, $type]) {
        DB::insert('home_feed', ['uid' => $uid, 'id' => $id, 'idtype' => $type, 'title_template' => 'Fixture',
            'title_data' => '', 'body_template' => '', 'body_data' => '', 'body_general' => '', 'target_ids' => '']);
    }
    echo '{}';
} elseif ($arguments[1] === 'observe-ban-others') {
    $results = [
        'clicks' => rows('SELECT uid, id FROM %t WHERE id IN (81, 82, 83) ORDER BY uid', 'home_clickuser', ['uid', 'id']),
        'promotions' => rows('SELECT uid FROM %t WHERE ip IN (\'192.0.2.1\', \'192.0.2.2\', \'192.0.2.3\') ORDER BY uid', 'forum_promotion', ['uid']),
        'visitors' => rows('SELECT uid, vuid FROM %t ORDER BY uid, vuid', 'home_visitor', ['uid', 'vuid']),
        'follows' => rows('SELECT uid, followuid FROM %t ORDER BY uid, followuid', 'home_follow', ['uid', 'followuid']),
        'friends' => rows('SELECT uid, fuid FROM %t ORDER BY uid, fuid', 'home_friend', ['uid', 'fuid']),
        'requests' => rows('SELECT uid, fuid FROM %t ORDER BY uid, fuid', 'home_friend_request', ['uid', 'fuid']),
        'feeds' => rows('SELECT uid, id AS sourceid, idtype FROM %t WHERE title_template = \'Fixture\' ORDER BY feedid', 'home_feed', ['uid', 'sourceid']),
        'status' => rows('SELECT uid, status, adminid, groupid FROM %t WHERE uid = 2', 'common_member', ['uid', 'status', 'adminid', 'groupid']),
        'history' => rows('SELECT uid, operatorid, action FROM %t WHERE uid = 2 ORDER BY cid', 'common_member_crime', ['uid', 'operatorid', 'action']),
    ];
    echo json_encode($results, JSON_THROW_ON_ERROR);
} elseif ($arguments[1] === 'seed-orphan-notices') {
    foreach ([0, 77] as $recipient) {
        foreach ([2, 3] as $author) {
            DB::insert('home_notification', ['uid' => $recipient, 'new' => 1, 'authorid' => $author,
                'type' => 'system', 'note' => 'Historical notice for missing member', 'dateline' => TIMESTAMP]);
        }
    }
    echo '{}';
} elseif ($arguments[1] === 'prepare-lifecycle-barrier') {
    require_once DISCUZ_PLUGIN('forum_notice').'/storage.php';
    [$db, , $table] = \ForumNotice\primaryNoticeStorage();
    $barrier = DB::table('fixture_notice_lifecycle_barrier');
    \ForumNotice\statement($db, "CREATE TABLE `$barrier` (id INT PRIMARY KEY) ENGINE=InnoDB");
    \ForumNotice\statement($db, "INSERT INTO `$barrier` VALUES (1)");
    \ForumNotice\statement($db, "CREATE TRIGGER fixture_hold_notice_lifecycle BEFORE DELETE ON `$table` FOR EACH ROW
        BEGIN DECLARE blocked INT;
            SELECT id INTO blocked FROM `$barrier` WHERE id = 1 FOR UPDATE;
        END");
    // Match the negative probe for subject 2 and discovered owners 1 and 2.
    $plan = \ForumNotice\statement($db, "EXPLAIN SELECT uid FROM `$table` FORCE INDEX (PRIMARY)
        WHERE (uid IN (2) OR authorid IN (2)) AND uid NOT IN (1, 2) LIMIT 1 FOR UPDATE")->fetch_assoc();
    $environment = \ForumNotice\statement($db, 'SELECT VERSION() AS version, @@autocommit AS autocommit, @@tx_isolation AS isolation')->fetch_assoc();
    echo json_encode(['plan' => $plan, 'environment' => $environment], JSON_THROW_ON_ERROR);
} elseif ($arguments[1] === 'restore-lifecycle-barrier') {
    DB::query('DROP TRIGGER fixture_hold_notice_lifecycle');
    DB::query('DROP TABLE %t', ['fixture_notice_lifecycle_barrier']);
    echo '{}';
} elseif ($arguments[1] === 'publish-newly-affected-recipient') {
    $_G['uid'] = 2;
    $_G['member'] = table_common_member::t()->fetch(2);
    $_G['username'] = $_G['member']['username'];
    helper_notification::notification_add(3, 'post', 'post_reply',
        ['from_id' => 82, 'from_idtype' => 'post', 'from_num' => 1, 'tid' => 82, 'subject' => 'Lifecycle overlap fixture'], 0, 1);
    echo '{}';
} elseif ($arguments[1] === 'fail-lifecycle-delete') {
    $table = DB::table('home_notification');
    DB::query("CREATE TRIGGER fixture_fail_lifecycle_delete BEFORE DELETE ON `$table` FOR EACH ROW
        BEGIN IF OLD.uid = 2 THEN
            SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Fixture notice cleanup failure'; END IF; END");
    echo '{}';
} elseif ($arguments[1] === 'restore-lifecycle-delete') {
    DB::query('DROP TRIGGER fixture_fail_lifecycle_delete');
    echo '{}';
} elseif ($arguments[1] === 'toggle-poke-eligibility') {
    $block = $arguments[3] === '1';
    require_once libfile('function/cache');
    switch ($arguments[2]) {
        case 'disabled greetings':
            table_common_setting::t()->update_setting('friendstatus', $block ? 0 : 1);
            updatecache('setting');
            break;
        case 'permission':
        case 'new user prerequisite':
            $groupid = DB::result_first('SELECT groupid FROM %t WHERE uid = 1', ['common_member']);
            $field = $arguments[2] === 'permission' ? 'allowpoke' : 'disablepostctrl';
            DB::update('common_usergroup_field', [$field => $block ? 0 : 1], ['groupid' => $groupid]);
            table_common_setting::t()->update_setting('newbiespan', $block && $field === 'disablepostctrl' ? 100000 : 0);
            updatecache(['setting', 'usergroups']);
            break;
        case 'recipient blacklist':
            if ($block) DB::insert('home_blacklist', ['uid' => 2, 'buid' => 1, 'dateline' => TIMESTAMP]);
            else DB::delete('home_blacklist', ['uid' => 2, 'buid' => 1]);
            break;
        case 'locked actor':
            DB::update('common_member', ['status' => $block ? -1 : 0], ['uid' => 1]);
            table_common_member::t()->clear_cache(1);
            break;
        case 'missing recipient':
            DB::update('common_member', ['uid' => $block ? 4 : 2], ['uid' => $block ? 2 : 4]);
            table_common_member::t()->clear_cache([2, 4]);
            break;
        default:
            throw new RuntimeException('Unknown Poke eligibility fixture');
    }
    echo '{}';
} elseif ($arguments[1] === 'remove-pending-reply') {
    DB::delete('home_poke', ['uid' => 1, 'fromuid' => 2]);
    echo '{}';
} elseif ($arguments[1] === 'filter-outbound-poke') {
    $privacy = $arguments[2] === '1' ? serialize(['filter_note' => ['poke|1' => 1]]) : '';
    table_common_member_field_home::t()->update(2, ['privacy' => $privacy]);
    echo '{}';
} elseif ($arguments[1] === 'enforce-ajax-validation') {
    $path = '/forum/config/config_global.php';
    $config = preg_replace('/\?>\s*\z/', '', file_get_contents($path));
    if (file_put_contents($path, $config."\n\$_config['output']['ajaxvalidate'] = 1;\n") === false) {
        throw new RuntimeException('Could not enable AJAX validation in the fixture');
    }
    echo '{}';
} elseif (in_array($arguments[1], ['seed', 'seed-reply', 'seed-reply-large'], true)) {
    $reply = $arguments[1] !== 'seed';
    $large = $arguments[1] === 'seed-reply-large';
    $outbound = $reply ? ($arguments[2] ?? '') : 'unread';
    if (!in_array($outbound, ['missing', 'read', 'unread'], true)) throw new RuntimeException('Invalid prior outbound state');
    foreach (['home_poke', 'home_pokearchive', 'home_notification', 'common_member_newprompt'] as $table) {
        DB::query('DELETE FROM %t WHERE uid IN (1, 2, 3)', [$table]);
    }
    $older = TIMESTAMP - 60;
    foreach ([[1, 2, 'labmember'], [1, 3, 'labthird'], [2, 1, 'labfounder'], [2, 3, 'labthird']] as [$uid, $sender, $name]) {
        DB::insert('home_poke', ['uid' => $uid, 'fromuid' => $sender, 'fromusername' => $name, 'iconid' => 3,
            'note' => "Greeting from $name", 'dateline' => $older]);
        DB::insert('home_pokearchive', ['uid' => $uid, 'fromuid' => $sender, 'pokeuid' => $uid + $sender, 'iconid' => 3,
            'note' => "Greeting from $name", 'dateline' => $older]);
    }
    $exact = null;
    foreach ([[1, 2, 'poke', 1], [1, 3, 'poke', 1], [1, 2, 'poke', 0], [1, 0, 'poke', 0],
        [1, 2, 'comment', 1], [2, 1, 'poke', 1], [2, 3, 'poke', 1], [3, 0, 'system', 1]] as [$uid, $author, $type, $unread]) {
        if ($reply && $type === 'poke' && !$unread) continue;
        if ($uid === 2 && $author === 1 && $outbound === 'missing') continue;
        if ($uid === 2 && $author === 1 && $outbound === 'read') $unread = 0;
        $data = ['uid' => $uid, 'authorid' => $author, 'type' => $type,
            'new' => $unread, 'note' => "Seed notice $uid $author $type $unread", 'dateline' => $older,
            'category' => $type === 'system' ? 3 : 2, 'from_num' => $unread ? 2 : 0];
        if ($reply && $type === 'poke' && $author) {
            $name = [1 => 'labfounder', 2 => 'labmember', 3 => 'labthird'][$author];
            $data['author'] = $name;
            $data['from_id'] = $author;
            $data['from_idtype'] = 'pokequery';
            $data['note'] = lang('notification', 'poke_request', ['fromurl' => "home.php?mod=space&uid=$author",
                'fromusername' => $name, 'fromuid' => $author, 'pokemsg' => 'Seed greeting']);
        }
        if ($large && $uid === 1 && $type === 'poke') {
            $data['id'] = $author === 2 ? '9007199254740993' : '9007199254740992';
        }
        $id = DB::insert('home_notification', $data, true);
        if ($exact === null) $exact = (string)$id;
    }
    $otherTotal = $outbound === 'unread' ? 2 : 1;
    foreach ([1 => [3, 7, ['poke' => 2, 'comment' => 1]], 2 => [$otherTotal, 3, ['poke' => $otherTotal]], 3 => [1, 5, ['system' => 1]]] as $uid => [$total, $pm, $map]) {
        DB::update('common_member', ['newprompt' => $total, 'newpm' => $pm], ['uid' => $uid]);
        DB::insert('common_member_newprompt', ['uid' => $uid, 'data' => serialize($map)]);
        table_common_member::t()->clear_cache($uid);
        table_common_member_newprompt::t()->clear_cache($uid);
    }
    echo json_encode(['target' => $exact], JSON_THROW_ON_ERROR);
} elseif (in_array($arguments[1], ['remove-selected-poke', 'refresh-selected-poke'], true)) {
    $id = $arguments[2] ?? '';
    if (!ctype_digit($id)) throw new RuntimeException('Invalid fixture notice ID');
    $where = ['id' => $id, 'uid' => 1, 'type' => 'poke', 'authorid' => 2];
    if ($arguments[1] === 'remove-selected-poke') {
        DB::delete('home_notification', $where);
    } else {
        DB::update('home_notification', ['dateline' => TIMESTAMP, 'new' => 1, 'from_num' => 1], $where);
    }
    echo '{}';
} elseif ($arguments[1] === 'at-cutoff') {
    [$id, $cutoff] = array_slice($arguments, 2);
    if (!ctype_digit($id) || !ctype_digit($cutoff) || (int)$cutoff > TIMESTAMP) throw new RuntimeException('Invalid fixture boundary');
    DB::update('home_notification', ['dateline' => (int)$cutoff], ['id' => $id, 'uid' => 1]);
    echo '{}';
} elseif ($arguments[1] === 'fail-notice-delete') {
    $table = DB::table('home_notification');
    DB::query("CREATE TRIGGER fixture_fail_poke_ignore BEFORE DELETE ON `$table` FOR EACH ROW
        BEGIN IF OLD.uid = 1 AND OLD.type = 'poke' THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Fixture Poke Ignore notice delete failure'; END IF; END");
    echo '{}';
} elseif ($arguments[1] === 'restore-notice-delete') {
    DB::query('DROP TRIGGER fixture_fail_poke_ignore');
    echo '{}';
} elseif ($arguments[1] === 'fail-reply-badge') {
    $table = DB::table('common_member');
    DB::query("CREATE TRIGGER fixture_fail_poke_reply BEFORE UPDATE ON `$table` FOR EACH ROW
        BEGIN IF NEW.uid = 1 AND NEW.newprompt < OLD.newprompt THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Fixture Poke Reply badge failure'; END IF; END");
    echo '{}';
} elseif ($arguments[1] === 'restore-reply-badge') {
    DB::query('DROP TRIGGER fixture_fail_poke_reply');
    echo '{}';
} elseif ($arguments[1] === 'observe') {
    $data = [
        'pending' => rows('SELECT * FROM %t ORDER BY uid, fromuid', 'home_poke', ['uid', 'fromuid', 'dateline', 'iconid']),
        'archive' => rows('SELECT * FROM %t ORDER BY pid', 'home_pokearchive', ['pid', 'pokeuid', 'uid', 'fromuid', 'dateline', 'iconid']),
        'notices' => rows('SELECT * FROM %t ORDER BY id', 'home_notification', ['uid', 'new', 'authorid', 'dateline', 'from_id', 'from_num', 'category']),
        'prompts' => rows('SELECT uid,newprompt,newpm FROM %t WHERE uid IN (1,2,3) ORDER BY uid', 'common_member', ['uid', 'newprompt', 'newpm']),
        'maps' => rows('SELECT uid,data FROM %t WHERE uid IN (1,2,3) ORDER BY uid', 'common_member_newprompt', ['uid']),
    ];
    echo json_encode($data, JSON_THROW_ON_ERROR);
} else {
    throw new RuntimeException('Unknown Poke Ignore fixture operation');
}
