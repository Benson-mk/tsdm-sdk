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
$dir = DISCUZ_PLUGIN('forum_device');
require_once $dir.'/storage.php';
mysqli_report(MYSQLI_REPORT_ERROR | MYSQLI_REPORT_STRICT);
$command = $_SERVER['argv'][1] ?? '';
if ($command === 'install') {
    $settings = table_common_setting::t();
    $account = $settings->fetch_setting('account', true);
    unset($account['loginAuto'], $account['loginAutoDefault']);
    $settings->update_setting('account', $account);
    $settings->update_setting('allowsynlogin', 0);
    loaducenter();
    $name = 'labunrelated';
    $email = 'unrelated@example.invalid';
    $key = getenv('TSDM_DEVICE_THIRD_KEY');
    $uid = $key ? uc_user_register($name, $key, $email) : 0;
    if ((int)$uid !== 3) {
        throw new RuntimeException('Unexpected fixture account number');
    }
    table_common_member::t()->insert_user($uid, $name, md5(random_bytes(24)), $email, '127.0.0.1', 10,
        ['credits' => array_fill(0, 9, 0), 'emailstatus' => 1, 'profile' => ['fields' => '{}']]);
    $importtxt = file_get_contents($dir.'/discuz_plugin_forum_device.json');
    $definition = getimportdata('Discuz! Plugin', 0, 1);
    if (($definition['plugin']['identifier'] ?? null) !== 'forum_device' || !$pluginId = plugininstall($definition)) {
        throw new RuntimeException('Could not register the managed device module');
    }
    $finish = false;
    require $dir.'/install.php';
    if (!$finish) {
        throw new RuntimeException('Device schema installation did not finish');
    }
    $registry->query("INSERT INTO {$registry->policy} (uid) VALUES (2), (3)");
    table_common_plugin::t()->update($pluginId, ['available' => 1]);
    updatecache(['plugin', 'setting', 'styles']);
    $result = ['managed' => [2, 3]];
} else {
    $store = new \ForumDevice\Registry();
    $table = $store->credentials;
    $offline = rtrim($table, '`').'_offline`';
    $result = match ($command) {
        'snapshot' => array_map(static function (array $row): array {
            return ['uid' => (int)$row['uid'], 'generation' => (string)$row['generation'], 'device' => $row['device'],
                'removed' => $row['removed_at'] !== null, 'state' => \ForumDevice\state($row, TIMESTAMP)];
        }, $store->query("SELECT uid, generation, device, revoked_at, ended_at, expires_at, removed_at FROM $table ORDER BY generation")
            ->fetch_all(MYSQLI_ASSOC)),
        'expire' => (static function (?string $value) use ($store, $table): array {
            if ($value === null || !preg_match('/\A[1-9][0-9]{0,18}\z/', $value)) {
                throw new RuntimeException('Invalid fixture generation');
            }
            $store->query("UPDATE $table SET expires_at = 1 WHERE generation = ? AND uid = 3", [$value]);
            return ['expired' => $store->db->affected_rows];
        })($_SERVER['argv'][2] ?? null),
        'offline' => ['offline' => $store->query("RENAME TABLE $table TO $offline")],
        'online' => ['online' => $store->query("RENAME TABLE $offline TO $table")],
        default => throw new RuntimeException('Unknown fixture command'),
    };
}
echo json_encode($result, JSON_THROW_ON_ERROR), PHP_EOL;
