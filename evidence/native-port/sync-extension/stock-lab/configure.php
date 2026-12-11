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
require_once libfile('function/cache');
require_once libfile('function/admincp');
require_once libfile('function/plugin');

// Keep the isolated fixture deterministic through its ordinary login form.
$settings = table_common_setting::t();
$challenge = $settings->fetch_setting('secqaa', true);
$challenge['allowcode'] = 0;
$challenge['statuses'] = [];
$settings->update_setting('secqaa', $challenge);

$dir = DISCUZ_PLUGIN('forum_sync');
$importtxt = file_get_contents($dir.'/discuz_plugin_forum_sync.json');
$definition = getimportdata('Discuz! Plugin', 0, 1);
if (($definition['plugin']['identifier'] ?? null) !== 'forum_sync') {
    throw new RuntimeException('Discuz did not parse the sync plugin definition');
}
$existing = table_common_plugin::t()->fetch_by_identifier('forum_sync');
$pluginId = $existing ? $existing['pluginid'] : plugininstall($definition);
if (!$pluginId) {
    throw new RuntimeException('Discuz did not install the sync plugin definition');
}
$finish = false;
require $dir.'/install.php';
if (!$finish) {
    throw new RuntimeException('Sync storage initialization did not finish');
}
table_common_plugin::t()->update($pluginId, ['available' => 1]);

loaducenter();
$name = 'labmember';
$email = 'member@example.invalid';
$loginKey = getenv('TSDM_STOCK_MEMBER_KEY');
if (!$loginKey) {
    throw new RuntimeException('Set the disposable member key');
}
$account = uc_get_user($name);
$uid = $account ? (int)$account[0] : uc_user_register($name, $loginKey, $email);
if ($uid <= 1) {
    throw new RuntimeException('UCenter fixture registration returned '.json_encode($uid));
}
if (!table_common_member::t()->fetch($uid)) {
    table_common_member::t()->insert_user($uid, $name, md5(random_bytes(24)), $email, '127.0.0.1', 10, ['credits' => array_fill(0, 9, 0), 'emailstatus' => 1, 'profile' => ['fields' => '{}']]);
}
updatecache(['plugin', 'setting', 'styles']);
echo json_encode(['enabled' => 'forum_sync', 'secondMemberId' => (int)$uid], JSON_THROW_ON_ERROR), PHP_EOL;
