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
$spool = '/forum/data/registration-fixture-mail/message.*';

function seed_fixture_mailbox(string $address, int $verified, int $uid = 2): void {
    table_common_member::t()->update($uid, ['email' => $address, 'emailstatus' => $verified]);
    loaducenter();
    DB::query('UPDATE '.UC_DBTABLEPRE."members SET email = %s WHERE uid = %d", [$address, $uid]);
}

switch ($_SERVER['argv'][1] ?? '') {
    case 'setup':
    case 'setup-first-mailbox':
    case 'setup-first-mailbox-challenge':
    case 'setup-first-mailbox-duplicate':
    case 'setup-long-code':
    case 'setup-challenge':
        require_once libfile('function/cache');
        $settings = table_common_setting::t();
        $length = $_SERVER['argv'][1] === 'setup-long-code' ? 40 : 6;
        $settings->update_batch([
            'security_email' => 1,
            'security_verify' => serialize(['email']),
            'mailinterval' => 2,
            'mail' => serialize(['mailsend' => 1, 'mailusername' => 0, 'emailcodestatus' => 1, 'emailcodedefaultlength' => $length]),
        ]);
        if (str_ends_with($_SERVER['argv'][1], 'challenge')) {
            $challenge = $settings->fetch_setting('secqaa', true);
            $challenge['allowcode'] = 1;
            $challenge['statuses'] = ['card'];
            $challenge['minposts'] = 0;
            $settings->update_setting('secqaa', $challenge);
        }
        if (str_starts_with($_SERVER['argv'][1], 'setup-first-mailbox')) {
            seed_fixture_mailbox('', 0);
        }
        if ($_SERVER['argv'][1] === 'setup-first-mailbox-duplicate') {
            seed_fixture_mailbox('firstmail@example.test', 1, 1);
        }
        updatecache('setting');
        echo '{}';
        break;
    case 'seed-intervening-mailbox':
        seed_fixture_mailbox('firstother@example.test', 1);
        echo '{}';
        break;
    case 'observe-bystander':
        loaducenter();
        $bystander = uc_get_user(1, 1);
        echo json_encode(['uid' => (int)$bystander[0], 'email' => $bystander[2]], JSON_THROW_ON_ERROR);
        break;
    case 'observe':
        $members = DB::fetch_all('SELECT uid, email, emailstatus FROM %t WHERE uid IN (1, 2) ORDER BY uid', ['common_member']);
        $logs = DB::fetch_all('SELECT logid, uid, email, emailtype, svctype, status, verify FROM %t ORDER BY logid', ['common_emaillog']);
        loaducenter();
        $uc = uc_get_user(2, 1);
        echo json_encode(['members' => $members, 'ucenter' => ['uid' => (int)$uc[0], 'email' => $uc[2]],
            'logs' => $logs, 'messages' => count(glob($spool))], JSON_THROW_ON_ERROR);
        break;
    case 'read-code':
    case 'read-first-mailbox-code':
        $messages = glob($spool);
        if (count($messages) !== 1) throw new RuntimeException('Expected one captured verification message');
        $email = str_replace("\r\n", "\n", file_get_contents($messages[0]));
        [$headers, $encoded] = explode("\n\n", $email, 2);
        $address = ($_SERVER['argv'][1] === 'read-first-mailbox-code') ? 'firstmail@example.test' : 'member@example.invalid';
        if (!preg_match('/^To:\s*'.preg_quote($address, '/').'\s*$/m', $headers) ||
            !str_contains($headers, 'Content-Transfer-Encoding: base64') ||
            !preg_match('/<strong>([0-9]+)<\/strong>/', base64_decode($encoded, true), $match)) {
            throw new RuntimeException('Expected the stock code template for the existing mailbox');
        }
        echo json_encode(['code' => $match[1]], JSON_THROW_ON_ERROR);
        break;
    case 'read-activation':
        $links = [];
        foreach (glob($spool) as $path) {
            [$headers, $encoded] = explode("\n\n", str_replace("\r\n", "\n", file_get_contents($path)), 2);
            if (preg_match('/^To:\s*updated\+code@example\.test\s*$/m', $headers) &&
                str_contains($headers, 'Content-Transfer-Encoding: base64') &&
                preg_match('/href="(https:\/\/forum\.test\/home\.php\?mod=misc(?:&amp;|&)ac=emailcheck(?:&amp;|&)hash=[^"]+)"/', base64_decode($encoded, true), $match)) {
                $links[] = html_entity_decode($match[1], ENT_QUOTES);
            }
        }
        if (count($links) !== 1) throw new RuntimeException('Expected one activation email to the replacement mailbox');
        echo json_encode(['link' => $links[0]], JSON_THROW_ON_ERROR);
        break;
    default:
        exit(2);
}
