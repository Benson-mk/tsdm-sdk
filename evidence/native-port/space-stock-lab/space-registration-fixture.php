<?php

if (PHP_SAPI !== 'cli' || getcwd() !== '/forum' || !is_file('/forum/data/install.lock')) {
    exit(1);
}
const CURSCRIPT = 'fixture';
const APPTYPEID = 127;
$_SERVER['REQUEST_METHOD'] = 'GET';
$_SERVER['REQUEST_URI'] = '/';
$_SERVER['HTTP_HOST'] = 'forum.test';
$_SERVER['HTTPS'] = 'on';
$_SERVER['SCRIPT_NAME'] = $_SERVER['PHP_SELF'] = '/index.php';
$_SERVER['SCRIPT_FILENAME'] = '/forum/index.php';
$_SERVER['DOCUMENT_ROOT'] = '/forum';
$_SERVER['REMOTE_ADDR'] = '127.0.0.1';
require '/forum/source/class/class_core.php';
set_exception_handler(static function (Throwable $failure): never {
    fwrite(STDERR, get_class($failure).' '.$failure->getCode().' '.$failure->getMessage().PHP_EOL);
    exit(1);
});
$app = C::app();
$app->init_user = $app->init_session = $app->init_cron = false;
$app->init();

$mode = $_SERVER['argv'][1] ?? '';
$directory = '/forum/data/registration-fixture-mail';
$address = 'native+signup@example.test';
$name = 'nativefixture';
if (in_array($mode, ['setup-default', 'setup-stock'], true)) {
    if ($mode === 'setup-default') {
        DB::query("ALTER TABLE %t ALTER COLUMN fields SET DEFAULT '{}'", ['common_member_profile']);
    }
    require_once libfile('function/cache');
    $settings = table_common_setting::t();
    $settings->update_batch([
        'regstatus' => 1, 'regverify' => 0, 'sendregisterurl' => 1, 'regctrl' => 0,
        'bbrules' => 0, 'mail' => serialize(['mailsend' => 1, 'mailusername' => 0]),
    ]);
    updatecache('setting');
    echo '{}';
} elseif ($mode === 'observe') {
    loaducenter();
    $forum = DB::fetch_first('SELECT uid, username, email, emailstatus FROM %t WHERE username = %s', ['common_member', $name]);
    $uc = uc_get_user($name);
    $profile = $forum ? DB::fetch_first('SELECT uid, fields FROM %t WHERE uid = %d', ['common_member_profile', $forum['uid']]) : null;
    $settings = $forum ? [
        'home' => (bool)DB::result_first('SELECT uid FROM %t WHERE uid = %d', ['common_member_field_home', $forum['uid']]),
        'forum' => (bool)DB::result_first('SELECT uid FROM %t WHERE uid = %d', ['common_member_field_forum', $forum['uid']]),
    ] : null;
    echo json_encode(['sent' => count(glob($directory.'/message.*')), 'forum' => $forum ?: null,
        'profile' => $profile ?: null, 'extensions' => $settings, 'ucenter'  => $uc ? ['uid' => (int)$uc[0], 'username' => $uc[1], 'email' => $uc[2]] : null], JSON_THROW_ON_ERROR);
} elseif ($mode === 'read-email') {
    $messages = glob($directory.'/message.*');
    if (count($messages) !== 1) throw new RuntimeException('Expected one captured registration email');
    $email = str_replace("\r\n", "\n", file_get_contents($messages[0]));
    [$headers, $encoded] = explode("\n\n", $email, 2);
    if (!preg_match('/^To:\s*'.preg_quote($address, '/').'\s*$/m', $headers) || !str_contains($headers, 'Content-Transfer-Encoding: base64')) {
        throw new RuntimeException('Registration email was not addressed to the disposable recipient');
    }
    $body = base64_decode($encoded, true);
    if (!$body || !preg_match('/href="(https:\/\/forum\.test\/member\.php\?mod=register(?:&amp;|&)hash=[^"]+)"/', $body, $parts)) {
        throw new RuntimeException('Captured email did not contain the stock registration link');
    }
    echo json_encode(['link' => html_entity_decode($parts[1], ENT_QUOTES)], JSON_THROW_ON_ERROR);
} else {
    exit(2);
}
