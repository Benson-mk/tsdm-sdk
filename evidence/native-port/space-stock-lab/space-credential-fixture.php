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
$app = C::app();
$app->init_user = $app->init_session = $app->init_cron = false;
$app->init();
$operation = $_SERVER['argv'][1] ?? '';
if ($operation === 'setup') {
    require_once libfile('function/cache');
    table_common_setting::t()->update_setting('security_verify', serialize(['pass'.'word']));
    updatecache('setting');
    echo '{}';
} elseif ($operation === 'observe-email') {
    loaducenter();
    $member = DB::fetch_first('SELECT uid, email, emailstatus FROM %t WHERE uid = 2', ['common_member']);
    $other = DB::fetch_first('SELECT uid, email, emailstatus FROM %t WHERE uid = 1', ['common_member']);
    $ucenter = uc_get_user(2, 1);
    echo json_encode([
        'member' => ['uid' => (int)$member['uid'], 'email' => $member['email'], 'verified' => (bool)$member['emailstatus']],
        'ucenter' => ['uid' => (int)$ucenter[0], 'email' => $ucenter[2]],
        'other' => $other,
    ], JSON_THROW_ON_ERROR);
} else {
    exit(2);
}
