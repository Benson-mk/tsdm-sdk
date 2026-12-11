<?php

if (PHP_SAPI !== 'cli' || getcwd() !== '/forum' || !is_file('/forum/data/install.lock')) {
    exit(1);
}
const CURSCRIPT = 'fixture';
const APPTYPEID = 127;
define('SPACE_GREETING_OPERATION', $_SERVER['argv'][1] ?? '');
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

if (SPACE_GREETING_OPERATION === 'setup') {
    loaducenter();
    $name = 'labthird';
    $email = 'third@example.invalid';
    $key = getenv('TSDM_STOCK_MEMBER_KEY');
    if (!$key) throw new RuntimeException('Missing disposable member key');
    $uid = uc_user_register($name, $key, $email);
    if ((int)$uid !== 3) throw new RuntimeException('Unexpected fixture UID');
    table_common_member::t()->insert_user($uid, $name, md5(random_bytes(24)), $email, '127.0.0.1', 10,
        ['credits' => array_fill(0, 9, 0), 'emailstatus' => 1, 'profile' => ['fields' => '{}']]);
    table_common_setting::t()->update_setting('friendstatus', 1);
    foreach (DB::fetch_all('SELECT DISTINCT groupid FROM %t WHERE uid IN (1, 2, 3)', ['common_member']) as $row) {
        DB::update('common_usergroup_field', ['allowpoke' => 1], ['groupid' => $row['groupid']]);
    }
    DB::query('UPDATE %t SET regdate = %d WHERE uid IN (1, 2, 3)', ['common_member', TIMESTAMP - 86400]);
    require_once libfile('function/cache');
    updatecache(['setting', 'usergroups']);
    echo '{"thirdMemberId":"3"}';
} elseif (SPACE_GREETING_OPERATION === 'observe') {
    $pending = DB::fetch_all('SELECT uid, fromuid, note, iconid FROM %t ORDER BY uid, fromuid', ['home_poke']);
    $archive = DB::fetch_all('SELECT uid, fromuid, note, iconid FROM %t ORDER BY pid', ['home_pokearchive']);
    $normalize = static fn(array $rows): array => array_map(static fn(array $row): array => array_map('strval', array_values($row)), $rows);
    echo json_encode(['pending' => $normalize($pending), 'archive' => $normalize($archive)], JSON_THROW_ON_ERROR);
} else {
    exit(1);
}
