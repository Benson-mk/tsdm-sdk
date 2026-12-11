<?php

if (PHP_SAPI !== 'cli' || getcwd() !== '/forum' || !is_file('/forum/data/install.lock')) exit(1);
const CURSCRIPT = 'fixture';
const APPTYPEID = 127;
define('SPACE_STATUS_OPERATION', $_SERVER['argv'][1] ?? '');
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

if (SPACE_STATUS_OPERATION === 'setup') {
    require_once libfile('function/cache');
    table_common_setting::t()->update_batch(['doingstatus' => 1, 'floodctrl' => 0, 'homepagestyle' => 0]);
    $groups = DB::fetch_all('SELECT DISTINCT groupid FROM %t WHERE uid IN (1, 2)', ['common_member']);
    foreach ($groups as $group) DB::update('common_usergroup_field', ['allowdoing' => 1], ['groupid' => $group['groupid']]);
    DB::update('common_member', ['regdate' => TIMESTAMP - 86400], ['uid' => 2]);
    updatecache(['setting', 'usergroups']);
    echo '{"setup":true}';
} elseif (SPACE_STATUS_OPERATION === 'reply-defaults') {
    // The pinned handler omits these four NOT NULL columns in its reply insert.
    // Exercise explicit schema defaults in the disposable compatibility control.
    DB::query("ALTER TABLE %t ALTER COLUMN replynum SET DEFAULT 0, ALTER COLUMN recomends SET DEFAULT 0,
        ALTER COLUMN status SET DEFAULT 0, ALTER COLUMN fields SET DEFAULT ('{}')", ['home_docomment']);
    echo '{"defaults":true}';
} elseif (SPACE_STATUS_OPERATION === 'state') {
    $stringRows = static fn (array $rows): array => array_map(static fn ($row) => array_map('strval', $row), $rows);
    echo json_encode([
        'statuses' => $stringRows(DB::fetch_all('SELECT doid, uid, message FROM %t ORDER BY doid', ['home_doing'])),
        'replies' => $stringRows(DB::fetch_all('SELECT id, doid, upid, uid, message FROM %t ORDER BY id', ['home_docomment'])),
    ], JSON_THROW_ON_ERROR);
} else {
    exit(1);
}
