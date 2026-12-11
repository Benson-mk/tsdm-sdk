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
if (($_SERVER['argv'][1] ?? '') !== 'setup') exit(2);
require_once libfile('function/cache');
table_common_setting::t()->update_setting('security_verify', serialize(['pass'.'word']));
updatecache('setting');
echo '{}';
