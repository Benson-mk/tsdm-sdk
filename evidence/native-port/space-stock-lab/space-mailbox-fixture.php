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
    fwrite(STDERR, get_class($failure).' '.$failure->getMessage().PHP_EOL);
    exit(1);
});
$app = C::app();
$app->init_user = $app->init_session = $app->init_cron = false;
$app->init();

$operation = $_SERVER['argv'][1] ?? '';
$spool = '/forum/data/registration-fixture-mail/message.*';
if ($operation === 'setup') {
    require_once libfile('function/cache');
    table_common_setting::t()->update_batch([
        'security_email' => 1,
        'mailinterval' => 2,
        'mail' => serialize(['mailsend' => 1, 'mailusername' => 0]),
    ]);
    updatecache('setting');
    echo '{}';
} elseif ($operation === 'observe') {
    if ($_G['setting']['securesiteurl'] !== 'https://forum.test/') {
        throw new RuntimeException('Unexpected cached HTTPS activation origin');
    }
    $member = DB::fetch_first('SELECT uid, email, emailstatus FROM %t WHERE uid = 2', ['common_member']);
    $bystander = DB::fetch_first('SELECT uid, email, emailstatus FROM %t WHERE uid = 1', ['common_member']);
    $marker = DB::result_first('SELECT authstr FROM %t WHERE uid = 2', ['common_member_field_forum']);
    $parts = $marker ? explode("\t", $marker) : [];
    loaducenter();
    $ucenter = uc_get_user(2, 1);
    echo json_encode([
        'member' => ['uid' => (int)$member['uid'], 'email' => $member['email'], 'verified' => (bool)$member['emailstatus']],
        'ucenter' => ['uid' => (int)$ucenter[0], 'email' => $ucenter[2]], 'other' => $bystander,
        'operation' => $parts ? (int)$parts[1] : null,
        'messages' => count(glob($spool)),
    ], JSON_THROW_ON_ERROR);
} elseif ($operation === 'read-email') {
    $messages = glob($spool);
    if (count($messages) !== 1) throw new RuntimeException('Expected one captured verification email');
    $email = str_replace("\r\n", "\n", file_get_contents($messages[0]));
    [$headers, $encoded] = explode("\n\n", $email, 2);
    if (!preg_match('/^To:\s*updated\+native@example\.test\s*$/m', $headers) ||
        !str_contains($headers, 'Content-Transfer-Encoding: base64')) {
        throw new RuntimeException('Verification email was not addressed to the replacement mailbox');
    }
    $body = base64_decode($encoded, true);
    if (!$body || !preg_match('/href="(https:\/\/forum\.test\/home\.php\?mod=misc(?:&amp;|&)ac=emailcheck(?:&amp;|&)hash=[^"]+)"/', $body, $parts)) {
        throw new RuntimeException('Captured email did not contain the stock activation link');
    }
    echo json_encode(['link' => html_entity_decode($parts[1], ENT_QUOTES)], JSON_THROW_ON_ERROR);
} else {
    exit(2);
}
