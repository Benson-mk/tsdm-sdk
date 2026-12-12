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

// Keep the isolated fixture deterministic through its ordinary login form.
$settings = table_common_setting::t();
$challenge = $settings->fetch_setting('secqaa', true);
$challenge['allowcode'] = 0;
$challenge['statuses'] = [];
$settings->update_setting('secqaa', $challenge);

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
$operation = $_SERVER['argv'][1] ?? '';
if ($operation === 'follow') {
    $settings->update_batch([
        'editormodetype' => 0, 'floodctrl' => 0, 'pmstatus' => 1, 'homepagestyle' => 0,
        'followstatus' => 1, 'followerstatus' => 1, 'followaddnotice' => 1,
    ]);
    foreach (DB::fetch_all('SELECT DISTINCT groupid FROM %t WHERE uid IN (1, 2)', ['common_member']) as $row) {
        DB::update('common_usergroup', ['allowfollow' => 1], ['groupid' => $row['groupid']]);
    }
    DB::update('common_member', ['regdate' => TIMESTAMP - 86400], ['uid' => 2]);
    $fid = (int)DB::result_first('SELECT fid FROM %t WHERE `type` = %s AND status = 1 ORDER BY fid LIMIT 1', ['forum_forum', 'forum']);
    if (!$fid) throw new RuntimeException('No installed forum');
}
updatecache(['setting', 'styles', 'usergroups']);
echo json_encode(['secondMemberId' => (int)$uid, 'fid' => $fid ?? null], JSON_THROW_ON_ERROR), PHP_EOL;
