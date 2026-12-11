<?php

if (PHP_SAPI !== 'cli' || getcwd() !== '/forum' || !is_file('/forum/data/install.lock')) {
    exit(1);
}
const CURSCRIPT = 'fixture';
const APPTYPEID = 127;
define('SPACE_WALL_OPERATION', $_SERVER['argv'][1] ?? '');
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

if (SPACE_WALL_OPERATION === 'setup') {
    table_common_setting::t()->update_batch(['wallstatus' => 1, 'homepagestyle' => 0, 'floodctrl' => 0]);
    foreach (DB::fetch_all('SELECT DISTINCT groupid FROM %t WHERE uid IN (1, 2)', ['common_member']) as $row) {
        DB::update('common_usergroup_field', ['allowcomment' => 1, 'allowcommentmod' => 0], ['groupid' => $row['groupid']]);
    }
    DB::query('UPDATE %t SET regdate = %d WHERE uid IN (1, 2)', ['common_member', TIMESTAMP - 86400]);
    require_once libfile('function/cache');
    updatecache(['setting', 'usergroups']);
    echo '{}';
} elseif (SPACE_WALL_OPERATION === 'observe') {
    $rows = DB::fetch_all('SELECT cid, uid, id, idtype, authorid, author, message, `status` FROM %t ORDER BY cid', ['home_comment']);
    echo json_encode(array_values(array_map(static fn(array $row): array => array_map('strval', $row), $rows)), JSON_THROW_ON_ERROR);
} else {
    exit(1);
}
