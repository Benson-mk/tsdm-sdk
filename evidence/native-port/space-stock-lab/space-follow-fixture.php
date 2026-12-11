<?php

if (PHP_SAPI !== 'cli' || getcwd() !== '/forum' || !is_file('/forum/data/install.lock')) {
    exit(1);
}
const CURSCRIPT = 'fixture';
const APPTYPEID = 127;
define('SPACE_FOLLOW_OPERATION', $_SERVER['argv'][1] ?? '');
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

if (SPACE_FOLLOW_OPERATION === 'state') {
    $relationship = DB::fetch_first('SELECT bkname FROM %t WHERE uid = 1 AND followuid = 2', ['home_follow']);
    $notices = DB::result_first('SELECT COUNT(*) FROM %t WHERE uid = 2 AND type = %s', ['home_notification', 'follower']);
    echo json_encode([
        'relationship' => (bool)$relationship, 'nickname' => $relationship['bkname'] ?? null,
        'followerNotices' => (int)$notices,
    ], JSON_THROW_ON_ERROR);
} elseif (SPACE_FOLLOW_OPERATION === 'feed-state') {
    $rows = DB::fetch_all('SELECT feedid AS id, uid, tid, note FROM %t ORDER BY feedid', ['home_follow_feed']);
    echo json_encode(array_map(static function (array $row): array {
        return array_map('strval', $row);
    }, $rows), JSON_THROW_ON_ERROR);
} elseif (SPACE_FOLLOW_OPERATION === 'seed-pager') {
    $count = 21;
    for ($uid = 3; $uid < $count + 3; $uid++) {
        $name = 'pager'.$uid;
        table_common_member::t()->insert_user($uid, $name, md5(random_bytes(24)), $name.'@example.invalid', '127.0.0.1', 10,
            ['credits' => array_fill(0, 9, 0), 'emailstatus' => 1, 'profile' => ['fields' => '{}']]);
        $date = TIMESTAMP - $count + $uid - 3;
        DB::insert('home_follow', ['uid' => 1, 'username' => 'labfounder', 'followuid' => $uid, 'fusername' => $name, 'dateline' => $date, 'mutual' => 1]);
        DB::insert('home_follow', ['uid' => $uid, 'username' => $name, 'followuid' => 1, 'fusername' => 'labfounder', 'dateline' => $date, 'mutual' => 1]);
    }
    DB::update('common_member_count', ['following' => $count, 'follower' => $count], ['uid' => 1]);
    echo json_encode(['ids' => array_map('strval', range($count + 2, 3))], JSON_THROW_ON_ERROR);
} else {
    exit(1);
}
