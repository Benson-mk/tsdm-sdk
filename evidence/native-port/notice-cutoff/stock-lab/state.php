<?php

if (PHP_SAPI !== 'cli' || getcwd() !== '/forum') {
    exit(1);
}
define('NOTICE_FIXTURE_OPERATION', $argv[1] ?? '');
if (!is_file('/forum/data/install.lock')) {
    if (NOTICE_FIXTURE_OPERATION !== 'configure-template') {
        exit(1);
    }
    $templateOptions = '';
    if (getenv('TSDM_NATIVE_NOTICE_ACK') === '1') {
        $key = bin2hex(random_bytes(32));
        $templateOptions .= "\n\$_config['forum_notice']['atomic_ack_key'] = '$key';\n";
        if (getenv('TSDM_NATIVE_NOTICE_REDIS') === '1') {
            $templateOptions .= "\$_config['memory']['redis']['server'] = 'redis';\n";
        }
    }
    if (getenv('TSDM_NATIVE_ACP_SHARED_COOKIE') === '1') {
        $templateOptions .= "\n\$_config['admincp']['mustlogin'] = 1;\n";
    }
    if ($templateOptions === '') exit;
    $configPath = '/forum/config/config_global_default.php';
    $template = preg_replace('/\?>\s*\z/', '', file_get_contents($configPath));
    if (file_put_contents($configPath, $template.$templateOptions) === false) {
        exit(1);
    }
    exit;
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

switch (NOTICE_FIXTURE_OPERATION) {
    case 'install':
        require_once libfile('function/cache');
        require_once libfile('function/admincp');
        require_once libfile('function/plugin');
        $importtxt = file_get_contents('/notice-plugin/discuz_plugin_forum_notice.json');
        $definition = getimportdata('Discuz! Plugin', 0, 1);
        if (($definition['plugin']['identifier'] ?? null) !== 'forum_notice' || !$id = plugininstall($definition)) {
            throw new RuntimeException('Could not register the notice fixture');
        }
        table_common_plugin::t()->update($id, ['available' => 1]);
        updatecache(['plugin', 'setting', 'styles']);
        echo '{"installed":true}';
        break;
    case 'verify-ack-config':
        echo json_encode(['keyConfigured' => is_string(getglobal('config/forum_notice/atomic_ack_key')),
            'writerInstalled' => class_exists('helper_notification') && defined('helper_notification::FORUM_NOTICE_ATOMIC'),
            'driver' => get_class(DB::object())], JSON_THROW_ON_ERROR);
        break;
    case 'prime-notice-cache':
        table_common_member::t()->fetch(1, true);
        table_common_member_newprompt::t()->fetch(1, true);
        // Observe the same shared keys through the stock table API.
    case 'notice-cache':
        $member = table_common_member::t()->fetch_cache(1);
        $prompt = table_common_member_newprompt::t()->fetch_cache(1);
        echo json_encode(['backend' => memory('check'), 'notice' => $member ? (int)$member['newprompt'] : null,
            'pm' => $member ? (int)$member['newpm'] : null,
            'category' => $prompt ? dunserialize($prompt['data']) : null], JSON_THROW_ON_ERROR);
        break;
    case 'hold-stale-prompt-read':
        if (memory('check') !== 'Redis') exit(1);
        // Match the stock fetch order: get the row from SQL, then store it in
        // the cache. An IPC barrier pauses the fixture between those steps.
        $member = DB::fetch_first('SELECT * FROM %t WHERE uid = 1', ['common_member']);
        $prompt = DB::fetch_first('SELECT * FROM %t WHERE uid = 1', ['common_member_newprompt']);
        $expectedTotal = (int)($_SERVER['argv'][2] ?? -1);
        if (!$member || (int)$member['newprompt'] !== $expectedTotal || (bool)$prompt !== ($expectedTotal > 0)) exit(1);
        fwrite(STDOUT, "snapshot-held\n");
        fflush(STDOUT);
        if (trim((string)fgets(STDIN)) !== 'refill') exit(1);
        if (!table_common_member::t()->store_cache(1, $member)
            || ($prompt && !table_common_member_newprompt::t()->store_cache(1, $prompt))) exit(1);
        break;
    case 'inject-ack-failure':
        $table = DB::table('common_member_newprompt');
        DB::query("CREATE TRIGGER fixture_fail_notice_ack BEFORE DELETE ON `$table` FOR EACH ROW
            SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Fixture rollback after row update'");
        echo '{}';
        break;
    case 'remove-ack-failure':
        DB::query('DROP TRIGGER fixture_fail_notice_ack');
        echo '{}';
        break;
    case 'follow-cleanup-settings':
        table_common_setting::t()->update_batch(['followstatus' => 1, 'followerstatus' => 1, 'followaddnotice' => 1, 'pmstatus' => 1, 'homepagestyle' => 0]);
        foreach (DB::fetch_all('SELECT DISTINCT groupid FROM %t WHERE uid IN (1, 2)', ['common_member']) as $row) {
            DB::update('common_usergroup', ['allowfollow' => 1], ['groupid' => $row['groupid']]);
        }
        require_once libfile('function/cache');
        updatecache(['setting', 'usergroups']);
        echo '{}';
        break;
    case 'seed-follow-cleanup':
        $shape = $_SERVER['argv'][2] ?? '';
        [$total, $map] = match ($shape) {
            'mixed', 'unlisted-newest' => [9, ['follow' => 1, 'follower' => 1, 'system' => 2]],
            'no-key' => [1, ['system' => 1]],
            'hidden-map' => [0, ['follow' => 1, 'follower' => 1]],
            'follow', 'follower' => [1, [$shape => 1]],
            default => throw new RuntimeException('Unknown follow cleanup fixture'),
        };
        DB::query('DELETE FROM %t WHERE uid IN (1, 2)', ['home_notification']);
        $old = TIMESTAMP - 60;
        foreach ([['follow', 5, 0, 3, 2], ['follow', 5, 1, 4, 2],
                  ['follower', 6, 1, 5, 3], ['follower', 6, 0, 0, 2], ['system', 3, 1, 9, 0]] as
                 [$type, $category, $unread, $grouped, $from]) {
            DB::insert('home_notification', ['uid' => 1, 'type' => $type, 'category' => $category, 'new' => $unread,
                'from_num' => $grouped, 'from_id' => $from, 'dateline' => ++$old + ($shape === 'unlisted-newest' && $from === 3 ? 10 : 0),
                'note' => "Follow cleanup fixture $type"]);
        }
        foreach ([['follower', 6, 1], ['system', 3, 0]] as [$type, $category, $from]) {
            DB::insert('home_notification', ['uid' => 2, 'type' => $type, 'category' => $category, 'new' => 1,
                'from_num' => 1, 'from_id' => $from, 'dateline' => $old, 'note' => "Remote follow cleanup fixture $type"]);
        }
        foreach ([1 => [$total, 7, $map], 2 => [2, 3, ['follower' => 1, 'system' => 1]]] as $uid => [$count, $pm, $counts]) {
            DB::update('common_member', ['newprompt' => $count, 'newpm' => $pm], ['uid' => $uid]);
            DB::insert('common_member_newprompt', ['uid' => $uid, 'data' => serialize($counts)], false, true);
            table_common_member::t()->clear_cache($uid);
            table_common_member_newprompt::t()->clear_cache($uid);
        }
        echo '{}';
        break;
    case 'place-follow-cleanup-cutoff':
        $type = $_SERVER['argv'][2] ?? '';
        $time = $_SERVER['argv'][3] ?? '';
        $cutoff = $time === 'older' ? null : (int)$time;
        if (!in_array($type, ['follow', 'follower'], true) || ($cutoff !== null && ($cutoff <= 0 || $cutoff > TIMESTAMP))) {
            throw new RuntimeException('Invalid follow cleanup cutoff fixture');
        }
        $ids = DB::fetch_all('SELECT id FROM %t WHERE uid = 1 AND `new` = 1 AND `type` = %s', ['home_notification', $type]);
        if (count($ids) !== 1) throw new RuntimeException('Expected one unread row of the cleanup type');
        $id = (string)reset($ids)['id'];
        if ($cutoff !== null) {
            DB::query('UPDATE %t SET dateline = %d WHERE id = %s', ['home_notification', $cutoff, $id]);
            // The read follower must still be the newest match. This fixture
            // changes only its display order. The cutoff scans unread rows.
            if ($type === 'follower') {
                DB::query('UPDATE %t SET dateline = %d WHERE uid = 1 AND `type` = %s AND `new` = 0',
                    ['home_notification', $cutoff + 1, $type]);
            }
        }
        echo json_encode(['id' => $id], JSON_THROW_ON_ERROR);
        break;
    case 'seed-notice-page':
        $shape = $_SERVER['argv'][2] ?? '';
        $spec = match ($shape) {
            'paged' => [['post', 1, 0, 1], ['post', 1, 1, 31], ['rate', 1, 1, 1], ['system', 3, 1, 1]],
            'implicit-paged' => [['post', 1, 0, 1], ['rate', 1, 1, 31], ['system', 3, 1, 1]],
            'read-first-page' => [['post', 1, 1, 1], ['post', 1, 0, 30], ['system', 3, 1, 1]],
            'category' => [['post', 1, 1, 1], ['system', 3, 1, 1], ['magic', 3, 1, 1]],
            'follow-only' => [['follow', 5, 1, 1]],
            'overlap' => [['post', 1, 1, 1], ['system', 3, 1, 1]],
            default => throw new RuntimeException('Unknown notice page fixture'),
        };
        DB::delete('home_notification', ['uid' => 1]);
        $time = TIMESTAMP - 120;
        $counts = [];
        foreach ($spec as [$type, $category, $unread, $quantity]) {
            for ($i = 1; $i <= $quantity; $i++) {
                DB::insert('home_notification', ['uid' => 1, 'type' => $type, 'new' => $unread, 'category' => $category,
                    'from_num' => $unread ? 2 : 0, 'dateline' => ++$time, 'note' => "Native notice page fixture $type $i"], true);
            }
            if ($unread) $counts[$type] = ($counts[$type] ?? 0) + $quantity;
        }
        DB::update('common_member', ['newprompt' => array_sum($counts), 'newpm' => 7], ['uid' => 1]);
        DB::insert('common_member_newprompt', ['uid' => 1, 'data' => serialize($counts)], false, true);
        if (!DB::result_first('SELECT id FROM %t WHERE uid = 2 LIMIT 1', ['home_notification'])) {
            DB::insert('home_notification', ['uid' => 2, 'type' => 'system', 'new' => 1, 'category' => 3,
                'from_num' => 1, 'dateline' => TIMESTAMP - 60, 'note' => 'Independent member notice'], true);
            DB::update('common_member', ['newprompt' => 1, 'newpm' => 3], ['uid' => 2]);
            DB::insert('common_member_newprompt', ['uid' => 2, 'data' => serialize(['system' => 1])], false, true);
        }
        foreach ([1, 2] as $uid) {
            table_common_member::t()->clear_cache($uid);
            table_common_member_newprompt::t()->clear_cache($uid);
        }
        echo '{}';
        break;
    case 'seed-delete-history':
        $history = DB::insert('home_notification', ['uid' => 1, 'type' => 'magic', 'new' => 0, 'category' => 3,
            'authorid' => 2, 'author' => 'labmember', 'from_id' => 41, 'from_idtype' => 'fixture', 'from_num' => 4,
            'dateline' => TIMESTAMP - 180, 'note' => 'Disposable read notice'], true);
        echo json_encode(['id' => (string)$history], JSON_THROW_ON_ERROR);
        break;
    case 'seed-delete-bigint':
        $ids = ['9007199254740992', '9007199254740993'];
        foreach ($ids as $id) {
            DB::insert('home_notification', ['id' => $id, 'uid' => 1, 'type' => 'magic', 'new' => 0,
                'category' => 3, 'dateline' => TIMESTAMP - 180, 'note' => 'Disposable adjacent ID control']);
        }
        echo json_encode(['ids' => $ids], JSON_THROW_ON_ERROR);
        break;
    case 'delete-observe':
        $snapshot = static function (int $uid): array {
            $rows = DB::fetch_all('SELECT * FROM %t WHERE uid = %d ORDER BY id', ['home_notification', $uid]);
            foreach ($rows as &$row) {
                $row['id'] = (string)$row['id'];
                foreach (['uid', 'new', 'authorid', 'dateline', 'from_id', 'from_num', 'category'] as $name) {
                    $row[$name] = (int)$row[$name];
                }
            }
            unset($row);
            $prompts = DB::fetch_first('SELECT newprompt, newpm FROM %t WHERE uid = %d', ['common_member', $uid]);
            $map = DB::fetch_first('SELECT data FROM %t WHERE uid = %d', ['common_member_newprompt', $uid]);
            return ['rows' => $rows, 'prompts' => array_map('intval', $prompts), 'rawMap' => $map ? $map['data'] : null];
        };
        echo json_encode(['owner' => $snapshot(1), 'other' => $snapshot(2)], JSON_THROW_ON_ERROR);
        break;
    case 'place-notice-page-cutoff':
        $cutoff = (int)($_SERVER['argv'][2] ?? 0);
        if ($cutoff <= 0 || $cutoff > TIMESTAMP) throw new RuntimeException('Invalid fixture cutoff');
        $ids = DB::fetch_all('SELECT id FROM %t WHERE uid = 1 AND `type` = %s AND `new` = 1', ['home_notification', 'system']);
        if (count($ids) !== 1) throw new RuntimeException('Expected one fixture notice at the cutoff');
        $id = (string)$ids[0]['id'];
        DB::update('home_notification', ['dateline' => $cutoff], ['id' => $id, 'uid' => 1]);
        echo json_encode(['id' => $id], JSON_THROW_ON_ERROR);
        break;
    case 'seed-ack-backlog':
        DB::insert('home_notification', ['uid' => 1, 'new' => 1, 'type' => 'system', 'note' => 'Older independent notice',
            'dateline' => TIMESTAMP - 60, 'category' => 3, 'from_num' => 1], true);
        DB::insert('home_notification', ['uid' => 2, 'new' => 1, 'type' => 'system', 'note' => 'Unrelated member notice',
            'dateline' => TIMESTAMP - 60, 'category' => 3, 'from_num' => 1], true);
        DB::update('common_member', ['newprompt' => 2], ['uid' => 1]);
        DB::insert('common_member_newprompt', ['uid' => 1, 'data' => serialize(['post' => 1, 'system' => 1])], false, true);
        DB::update('common_member', ['newprompt' => 1, 'newpm' => 3], ['uid' => 2]);
        DB::insert('common_member_newprompt', ['uid' => 2, 'data' => serialize(['system' => 1])], false, true);
        foreach ([1, 2] as $uid) {
            table_common_member::t()->clear_cache($uid);
            table_common_member_newprompt::t()->clear_cache($uid);
        }
        echo '{}';
        break;
    case 'reopen-ack-backlog':
        $changed = DB::query('UPDATE %t SET `new` = 1, from_num = 1 WHERE uid = 1 AND `type` = %s AND `new` = 0',
            ['home_notification', 'system']);
        if ($changed !== 1) throw new RuntimeException('Expected one cleared fixture backlog row');
        DB::update('common_member', ['newprompt' => 2], ['uid' => 1]);
        DB::insert('common_member_newprompt', ['uid' => 1, 'data' => serialize(['post' => 1, 'system' => 1])], false, true);
        table_common_member::t()->clear_cache(1);
        table_common_member_newprompt::t()->clear_cache(1);
        echo '{}';
        break;
    case 'refresh-at-cutoff':
        $cutoff = (int)($_SERVER['argv'][2] ?? 0);
        $threadId = (int)($_SERVER['argv'][3] ?? 0);
        if ($threadId <= 0 || $cutoff <= 0 || $cutoff > TIMESTAMP) throw new RuntimeException('Invalid fixture time or thread');
        $sender = table_common_member::t()->fetch(2);
        $_G['member'] = $sender;
        $_G['uid'] = 2;
        $_G['username'] = $sender['username'];
        $_G['timestamp'] = $cutoff;
        helper_notification::notification_add(1, 'post', 'reppost_noticeauthor', ['tid' => $threadId,
            'subject' => 'Stock native notice producer fixture', 'fid' => 2, 'pid' => 3, 'from_id' => $threadId,
            'from_uid' => 2, 'from_idtype' => 'post', 'from_num' => 1], 0, 1);
        echo '{}';
        break;
    case 'producer-settings':
        require_once libfile('function/cache');
        $settings = table_common_setting::t();
        $settings->update_setting('editormodetype', '0');
        $settings->update_setting('floodctrl', '0');
        $settings->update_setting('pmstatus', '1');
        updatecache('setting');
        DB::update('common_member', ['newpm' => 7], ['uid' => 1]);
        table_common_member::t()->clear_cache(1);
        DB::update('common_member', ['regdate' => TIMESTAMP - 86400], ['uid' => 2]);
        $fid = DB::result_first('SELECT fid FROM %t WHERE `type` = %s AND status = 1 ORDER BY fid LIMIT 1', ['forum_forum', 'forum']);
        if (!$fid) throw new RuntimeException('No installed forum');
        echo json_encode(['fid' => (int)$fid], JSON_THROW_ON_ERROR);
        break;
    case 'producer-observe':
    case 'ack-observe':
    case 'follow-cleanup-observe':
        $rows = DB::fetch_all('SELECT id, dateline, `new`, `type`, from_id, from_idtype, from_num, category, authorid FROM %t WHERE uid = 1 ORDER BY id', ['home_notification']);
        $prompts = DB::fetch_first('SELECT newprompt, newpm FROM %t WHERE uid = 1', ['common_member']);
        $category = DB::result_first('SELECT data FROM %t WHERE uid = 1', ['common_member_newprompt']);
        $result = ['rows' => $rows, 'prompts' => $prompts, 'category' => $category ? dunserialize($category) : []];
        if (NOTICE_FIXTURE_OPERATION === 'follow-cleanup-observe') {
            $result['storedMap'] = $category ?: null;
        }
        if (NOTICE_FIXTURE_OPERATION !== 'producer-observe') {
            $result['other'] = [DB::fetch_all('SELECT * FROM %t WHERE uid = 2', ['home_notification']),
                DB::fetch_first('SELECT newprompt, newpm FROM %t WHERE uid = 2', ['common_member']),
                DB::result_first('SELECT data FROM %t WHERE uid = 2', ['common_member_newprompt'])];
        }
        echo json_encode($result, JSON_THROW_ON_ERROR);
        break;
    case 'seed':
        $old = TIMESTAMP - 7200;
        DB::query('UPDATE %t SET lastactivity = %d, lastolupdate = %d WHERE uid IN (1, 2)', ['common_session', $old, $old]);
        DB::query('UPDATE %t SET lastactivity = %d, lastvisit = %d WHERE uid IN (1, 2)', ['common_member_status', $old, $old]);
        DB::update('common_member', ['newprompt' => 2, 'newpm' => 7], ['uid' => 1]);
        DB::insert('common_member_newprompt', ['uid' => 1, 'data' => serialize(['system' => 2])], false, true);
        DB::query('ALTER TABLE %t AUTO_INCREMENT = 9007199254740992', ['home_notification']);
        $firstId = $lastId = null;
        for ($i = 1; $i <= 204; $i++) {
            $id = (string)DB::insert('home_notification', ['uid' => 1, 'new' => (int)($i <= 203), 'type' => 'system',
                'note' => "<b>quiet-fixture notice $i</b>", 'dateline' => TIMESTAMP - 15, 'category' => 3, 'from_num' => 1], true);
            if ($i === 1) $lastId = $id;
            if ($i === 203) $firstId = $id;
        }
        echo json_encode(['unread' => 203, 'firstId' => $firstId, 'lastId' => $lastId], JSON_THROW_ON_ERROR);
        break;
    case 'observe':
        $presence = [
            DB::fetch_all('SELECT * FROM %t WHERE uid IN (1, 2) ORDER BY sid', ['common_session']),
            DB::fetch_all('SELECT uid, lastactivity, lastvisit, lastip FROM %t WHERE uid IN (1, 2) ORDER BY uid', ['common_member_status']),
            DB::fetch_all('SELECT * FROM %t WHERE uid IN (1, 2) ORDER BY uid', ['common_onlinetime']),
        ];
        if (!$presence[0] || count($presence[1]) !== 2) {
            throw new RuntimeException('The ordinary sign-ins did not establish the presence fixture');
        }
        $notices = [
            DB::fetch_all('SELECT uid, newprompt, newpm FROM %t WHERE uid IN (1, 2) ORDER BY uid', ['common_member']),
            DB::fetch_all('SELECT uid, data FROM %t WHERE uid IN (1, 2) ORDER BY uid', ['common_member_newprompt']),
            DB::fetch_all('SELECT id, uid, `new`, from_num, dateline FROM %t WHERE uid IN (1, 2) ORDER BY id', ['home_notification']),
        ];
        echo json_encode(['presence' => hash('sha256', serialize($presence)), 'notices' => hash('sha256', serialize($notices))], JSON_THROW_ON_ERROR);
        break;
    case 'close-sessions':
        require_once libfile('function/cache');
        table_common_setting::t()->update_setting('sessionclose', '1');
        updatecache('setting');
        DB::query('UPDATE %t SET lastactivity = %d, lastvisit = %d WHERE uid = 1',
            ['common_member_status', TIMESTAMP - 7200, TIMESTAMP - 7200]);
        echo '{}';
        break;
    case 'ban-session':
    case 'restore-session':
        DB::update('common_session', ['groupid' => NOTICE_FIXTURE_OPERATION === 'ban-session' ? 6 : 1], ['uid' => 1]);
        echo '{}';
        break;
    case 'ban-ip':
        $address = DB::result_first('SELECT ip FROM %t WHERE uid = 1 LIMIT 1', ['common_session']);
        if (!is_string($address) || !$address) {
            throw new RuntimeException('Missing stock session IP');
        }
        $hex = ip::ip_to_hex_str($address);
        table_common_banned::t()->insert(['ip' => $address, 'lowerip' => $hex, 'upperip' => $hex,
            'admin' => 'quiet-fixture', 'dateline' => TIMESTAMP, 'expiration' => TIMESTAMP + 600]);
        echo '{}';
        break;
    case 'restore-ip':
        DB::delete('common_banned', ['admin' => 'quiet-fixture']);
        echo '{}';
        break;
    default:
        exit(1);
}
