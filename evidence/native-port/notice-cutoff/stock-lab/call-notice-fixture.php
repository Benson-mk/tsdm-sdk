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
    fwrite(STDERR, get_class($failure).' '.$failure->getMessage().PHP_EOL);
    exit(1);
});
$app = C::app();
$app->init_user = $app->init_session = $app->init_cron = false;
$app->init();

$arguments = $_SERVER['argv'];
if ($arguments[1] === 'enable-pm') {
    require_once libfile('function/cache');
    table_common_setting::t()->update_setting('pmstatus', '1');
    updatecache('setting');
    echo '{}';
    exit;
}
$uids = array_map('intval', array_slice($arguments, 2));
if (!$uids || min($uids) < 2) throw new RuntimeException('Expected disposable recipient IDs');
$members = DB::table('common_member');
if ($arguments[1] === 'seed' && count($uids) === 3) {
    DB::query('DELETE FROM %t WHERE uid IN (%n)', ['home_notification', $uids]);
    $ids = [];
    foreach ($uids as $index => $uid) {
        $ids[] = (string)DB::insert('home_notification', [
            'uid' => $uid, 'type' => 'system', 'new' => 1, 'note' => 'Existing notice before Call',
            'dateline' => TIMESTAMP - 60, 'from_num' => 3, 'category' => 3,
        ], true);
        DB::update('common_member', ['newprompt' => 1, 'newpm' => 7 - $index], ['uid' => $uid]);
        DB::insert('common_member_newprompt', ['uid' => $uid, 'data' => serialize(['system' => 1])], false, true);
        table_common_member::t()->clear_cache($uid);
        table_common_member_newprompt::t()->clear_cache($uid);
    }
    echo json_encode(['ids' => $ids], JSON_THROW_ON_ERROR);
} elseif ($arguments[1] === 'pm' && count($uids) === 3) {
    $rows = DB::fetch_all('SELECT newpm FROM %t WHERE uid IN (%n) ORDER BY uid', ['common_member', $uids]);
    echo json_encode(array_map('intval', array_column($rows, 'newpm')), JSON_THROW_ON_ERROR);
} elseif ($arguments[1] === 'fail-recipient-update' && count($uids) === 1) {
    $uid = $uids[0];
    DB::query("CREATE TRIGGER fixture_fail_call_counter BEFORE UPDATE ON `$members` FOR EACH ROW
        BEGIN IF NEW.uid = $uid AND NEW.newprompt > OLD.newprompt THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Fixture second-recipient counter failure'; END IF; END");
    echo '{}';
} elseif ($arguments[1] === 'restore' && count($uids) === 1) {
    DB::query('DROP TRIGGER fixture_fail_call_counter');
    echo '{}';
} else {
    throw new RuntimeException('Unknown Call notice fixture operation');
}
