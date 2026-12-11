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

$uids = [];
foreach (['visitauthor', 'visitalice', 'visitbobby', 'visitlonely'] as $name) {
    $uids[] = (int)DB::result_first('SELECT uid FROM %t WHERE username = %s', ['common_member', $name]);
}
if (min($uids) <= 1) throw new RuntimeException('Missing disposable Visit members');
[$actor, $alice, $bob, $other] = $uids;
$arguments = $_SERVER['argv'];
if ($arguments[1] === 'enable-pm') {
    require_once libfile('function/cache');
    table_common_setting::t()->update_setting('pmstatus', '1');
    updatecache('setting');
    echo '{}';
} elseif ($arguments[1] === 'reset' && in_array($arguments[2], ['single', 'pair'], true)) {
    $single = $arguments[2] === 'single';
    $recipients = [$alice, $bob, $other];
    $magicid = (int)DB::result_first('SELECT magicid FROM %t WHERE identifier = %s', ['common_magic', 'visit']);
    DB::delete('home_friend', ['uid' => $actor, 'fuid' => $bob]);
    if (!$single) DB::insert('home_friend', ['uid' => $actor, 'fuid' => $bob, 'fusername' => 'visitbobby', 'dateline' => TIMESTAMP]);
    DB::update('common_member_count', ['friends' => $single ? 1 : 2], ['uid' => $actor]);
    DB::update('common_member_magic', ['num' => $single ? 1 : 2], ['uid' => $actor, 'magicid' => $magicid]);
    if (!DB::result_first('SELECT num FROM %t WHERE uid = %d AND magicid = %d', ['common_member_magic', $actor, $magicid])) {
        DB::insert('common_member_magic', ['uid' => $actor, 'magicid' => $magicid, 'num' => $single ? 1 : 2]);
    }
    DB::delete('common_magiclog', ['uid' => $actor]);
    foreach (['home_notification', 'home_comment', 'common_member_newprompt', 'home_poke'] as $table) {
        DB::query('DELETE FROM %t WHERE uid IN (%n)', [$table, $recipients]);
    }
    $older = TIMESTAMP - 60;
    $ids = [];
    foreach ($recipients as $index => $uid) {
        $ids[] = (string)DB::insert('home_notification', ['uid' => $uid, 'type' => 'system', 'new' => 1,
            'note' => 'Older notice before the Visit submission', 'dateline' => $older, 'from_num' => 3, 'category' => 3], true);
        DB::update('common_member', ['newprompt' => $uid === $alice ? 2 : 1, 'newpm' => 7 - $index], ['uid' => $uid]);
        if ($uid !== $bob) DB::insert('common_member_newprompt', ['uid' => $uid, 'data' => serialize(['system' => 1])]);
        table_common_member::t()->clear_cache($uid);
        table_common_member_newprompt::t()->clear_cache($uid);
    }
    $author = '<a href="home.php?mod=space&uid='.$actor.'">visitauthor</a>';
    $note = lang('spacecp', 'magic_note_wall', ['actor' => $author, 'url' => "home.php?mod=space&uid=$alice&do=wall"]);
    DB::insert('home_notification', ['uid' => $alice, 'type' => 'comment', 'new' => 1, 'authorid' => $actor,
        'author' => 'visitauthor', 'note' => $note, 'dateline' => $older]);
    echo json_encode(['oldId' => $ids[0]], JSON_THROW_ON_ERROR);
} elseif ($arguments[1] === 'fail-second-badge') {
    $table = DB::table('common_member');
    DB::query("CREATE TRIGGER fixture_fail_visit_counter BEFORE UPDATE ON `$table` FOR EACH ROW
        BEGIN IF NEW.uid = $bob AND NEW.newprompt > OLD.newprompt THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Fixture second-Visit counter failure'; END IF; END");
    echo '{}';
} elseif ($arguments[1] === 'restore-badges') {
    DB::query('DROP TRIGGER fixture_fail_visit_counter');
    echo '{}';
} else {
    throw new RuntimeException('Unknown Visit cutoff fixture operation');
}
