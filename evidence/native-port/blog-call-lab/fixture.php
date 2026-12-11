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

function member(string $name, string $key): array {
    $email = $name.'@example.invalid';
    $uid = (int)uc_user_register($name, $key, $email);
    if ($uid < 2) throw new RuntimeException('Mock member registration failed');
    table_common_member::t()->insert_user($uid, $name, md5(random_bytes(24)), $email, '127.0.0.1', 10,
        ['credits' => array_fill(0, 9, 0), 'emailstatus' => 1, 'profile' => ['fields' => '{}']]);
    return ['uid' => $uid, 'username' => $name];
}

function seed(): array {
    $key = getenv('TSDM_CALL_MEMBER_KEY');
    if (!$key) throw new RuntimeException('Missing disposable member key');
    loaducenter();
    $actor = member('callauthor', $key);
    $friends = [member('callalice', $key), member('callbobby', $key), member('callcarol', $key)];
    foreach ($friends as $friend) {
        foreach ([[$actor, $friend], [$friend, $actor]] as [$owner, $other]) {
            DB::insert('home_friend', ['uid' => $owner['uid'], 'fuid' => $other['uid'], 'fusername' => $other['username'], 'dateline' => TIMESTAMP]);
        }
        DB::update('common_member_count', ['friends' => 1], ['uid' => $friend['uid']]);
    }
    DB::update('common_member_count', ['friends' => count($friends), 'blogs' => 1], ['uid' => $actor['uid']]);
    $settings = table_common_setting::t();
    $settings->update_batch(['blogstatus' => 1, 'friendstatus' => 1, 'homepagestyle' => 0, 'magicstatus' => 1]);
    $challenge = $settings->fetch_setting('secqaa', true);
    $challenge['statuses'] = array_values(array_diff($challenge['statuses'], ['login']));
    $settings->update_setting('secqaa', $challenge);
    DB::update('common_usergroup_field', ['allowmagics' => 1, 'maxmagicsweight' => 100], ['groupid' => 10]);
    $blogid = (int)DB::insert('home_blog', [
        'uid' => $actor['uid'], 'username' => $actor['username'], 'subject' => 'Stock Call fixture article',
        'friend' => 0, 'status' => 0, 'dateline' => TIMESTAMP,
    ], true);
    DB::insert('home_blogfield', ['blogid' => $blogid, 'uid' => $actor['uid'], 'message' => 'A local article for the stock Call action.', 'related' => '', 'target_ids' => '', 'hotuser' => '']);
    require_once DISCUZ_ROOT.'./source/class/magic/magic_call.php';
    $stock = new magic_call();
    $name = lang('magic/call', $stock->name);
    $magicid = (int)DB::insert('common_magic', [
        'identifier' => 'call', 'name' => $name, 'description' => lang('magic/call', $stock->description),
        'available' => 1, 'credit' => 2, 'price' => (int)$stock->price, 'num' => 8,
        'weight' => (int)$stock->weight, 'useevent' => $stock->useevent, 'magicperm' => serialize([]),
    ], true);
    DB::insert('common_member_magic', ['uid' => $actor['uid'], 'magicid' => $magicid, 'num' => 3]);
    require_once libfile('function/cache');
    updatecache(['setting', 'usergroups', 'magics']);
    return ['actor' => $actor, 'friends' => $friends, 'blogid' => $blogid, 'magicid' => $magicid, 'magicName' => $name];
}

function rows(string $sql, array $tables, array $strings = []): array {
    $data = DB::fetch_all($sql, $tables);
    foreach ($data as &$row) {
        foreach ($row as $column => &$value) {
            if ($value !== null) $value = in_array($column, $strings, true) ? (string)$value : (int)$value;
        }
        unset($value);
    }
    unset($row);
    return array_values($data);
}

function observe(): array {
    return [
        'notifications' => rows('SELECT id, uid, `type`, `new`, authorid, author, note, dateline, from_id, from_idtype, from_num, category FROM %t ORDER BY uid, id',
            ['home_notification'], ['type', 'author', 'note', 'from_idtype']),
        'members' => rows('SELECT m.uid, m.adminid, m.credits, m.newprompt, c.extcredits1, c.extcredits2, c.extcredits3, c.extcredits4, c.extcredits5, c.extcredits6, c.extcredits7, c.extcredits8, c.friends, c.blogs FROM %t m JOIN %t c ON m.uid = c.uid WHERE m.uid > 1 ORDER BY m.uid',
            ['common_member', 'common_member_count']),
        'promptCategories' => rows('SELECT uid, `data` FROM %t ORDER BY uid', ['common_member_newprompt'], ['data']),
        'friends' => rows('SELECT uid, fuid, fusername, num FROM %t ORDER BY uid, fuid', ['home_friend'], ['fusername']),
        'blogs' => rows('SELECT b.blogid, b.uid, b.subject, b.friend, b.status, b.viewnum, f.uid AS body_uid, f.message FROM %t b JOIN %t f ON f.blogid = b.blogid ORDER BY b.blogid',
            ['home_blog', 'home_blogfield'], ['subject', 'message']),
        'catalog' => rows('SELECT magicid, identifier, available, credit, price, num, salevolume FROM %t ORDER BY magicid', ['common_magic'], ['identifier']),
        'inventory' => rows('SELECT uid, magicid, num FROM %t ORDER BY uid, magicid', ['common_member_magic']),
        'logs' => rows('SELECT uid, magicid, `action`, dateline, amount, credit, price, targetid, idtype, targetuid FROM %t ORDER BY uid, dateline', ['common_magiclog'], ['idtype']),
    ];
}

$result = match ($_SERVER['argv'][1] ?? '') {
    'setup' => seed(),
    'observe' => observe(),
    default => throw new RuntimeException('Unknown fixture operation'),
};
echo json_encode($result, JSON_THROW_ON_ERROR), PHP_EOL;
