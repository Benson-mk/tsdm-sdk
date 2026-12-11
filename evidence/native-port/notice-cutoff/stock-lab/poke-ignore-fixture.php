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

function rows(string $sql, string $table, array $fields): array {
    $data = DB::fetch_all($sql, [$table]);
    foreach ($data as &$row) {
        foreach ($fields as $field) $row[$field] = (int)$row[$field];
        if (isset($row['id'])) $row['id'] = (string)$row['id'];
    }
    return $data;
}

$arguments = $_SERVER['argv'];
if ($arguments[1] === 'enable-pm') {
    require_once libfile('function/cache');
    table_common_setting::t()->update_setting('pmstatus', '1');
    updatecache('setting');
    echo '{}';
} elseif (in_array($arguments[1], ['seed', 'seed-reply'], true)) {
    $reply = $arguments[1] === 'seed-reply';
    $outbound = $reply ? ($arguments[2] ?? '') : 'unread';
    if (!in_array($outbound, ['missing', 'read', 'unread'], true)) throw new RuntimeException('Invalid prior outbound state');
    foreach (['home_poke', 'home_pokearchive', 'home_notification', 'common_member_newprompt'] as $table) {
        DB::query('DELETE FROM %t WHERE uid IN (1, 2, 3)', [$table]);
    }
    $older = TIMESTAMP - 60;
    foreach ([[1, 2, 'labmember'], [1, 3, 'labthird'], [2, 1, 'labfounder'], [2, 3, 'labthird']] as [$uid, $sender, $name]) {
        DB::insert('home_poke', ['uid' => $uid, 'fromuid' => $sender, 'fromusername' => $name, 'iconid' => 3,
            'note' => "Greeting from $name", 'dateline' => $older]);
        DB::insert('home_pokearchive', ['uid' => $uid, 'fromuid' => $sender, 'pokeuid' => $uid + $sender, 'iconid' => 3,
            'note' => "Greeting from $name", 'dateline' => $older]);
    }
    $exact = null;
    foreach ([[1, 2, 'poke', 1], [1, 3, 'poke', 1], [1, 2, 'poke', 0], [1, 0, 'poke', 0],
        [1, 2, 'comment', 1], [2, 1, 'poke', 1], [2, 3, 'poke', 1], [3, 0, 'system', 1]] as [$uid, $author, $type, $unread]) {
        if ($reply && $type === 'poke' && !$unread) continue;
        if ($uid === 2 && $author === 1 && $outbound === 'missing') continue;
        if ($uid === 2 && $author === 1 && $outbound === 'read') $unread = 0;
        $data = ['uid' => $uid, 'authorid' => $author, 'type' => $type,
            'new' => $unread, 'note' => "Seed notice $uid $author $type $unread", 'dateline' => $older,
            'category' => $type === 'system' ? 3 : 2, 'from_num' => $unread ? 2 : 0];
        if ($reply && $type === 'poke' && $author) {
            $name = [1 => 'labfounder', 2 => 'labmember', 3 => 'labthird'][$author];
            $data['author'] = $name;
            $data['from_id'] = $author;
            $data['from_idtype'] = 'pokequery';
            $data['note'] = lang('notification', 'poke_request', ['fromurl' => "home.php?mod=space&uid=$author",
                'fromusername' => $name, 'fromuid' => $author, 'pokemsg' => 'Seed greeting']);
        }
        $id = DB::insert('home_notification', $data, true);
        if ($exact === null) $exact = (string)$id;
    }
    $otherTotal = $outbound === 'unread' ? 2 : 1;
    foreach ([1 => [3, 7, ['poke' => 2, 'comment' => 1]], 2 => [$otherTotal, 3, ['poke' => $otherTotal]], 3 => [1, 5, ['system' => 1]]] as $uid => [$total, $pm, $map]) {
        DB::update('common_member', ['newprompt' => $total, 'newpm' => $pm], ['uid' => $uid]);
        DB::insert('common_member_newprompt', ['uid' => $uid, 'data' => serialize($map)]);
        table_common_member::t()->clear_cache($uid);
        table_common_member_newprompt::t()->clear_cache($uid);
    }
    echo json_encode(['target' => $exact], JSON_THROW_ON_ERROR);
} elseif ($arguments[1] === 'at-cutoff') {
    [$id, $cutoff] = array_slice($arguments, 2);
    if (!ctype_digit($id) || !ctype_digit($cutoff) || (int)$cutoff > TIMESTAMP) throw new RuntimeException('Invalid fixture boundary');
    DB::update('home_notification', ['dateline' => (int)$cutoff], ['id' => $id, 'uid' => 1]);
    echo '{}';
} elseif ($arguments[1] === 'fail-notice-delete') {
    $table = DB::table('home_notification');
    DB::query("CREATE TRIGGER fixture_fail_poke_ignore BEFORE DELETE ON `$table` FOR EACH ROW
        BEGIN IF OLD.uid = 1 AND OLD.type = 'poke' THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Fixture Poke Ignore notice delete failure'; END IF; END");
    echo '{}';
} elseif ($arguments[1] === 'restore-notice-delete') {
    DB::query('DROP TRIGGER fixture_fail_poke_ignore');
    echo '{}';
} elseif ($arguments[1] === 'fail-reply-badge') {
    $table = DB::table('common_member');
    DB::query("CREATE TRIGGER fixture_fail_poke_reply BEFORE UPDATE ON `$table` FOR EACH ROW
        BEGIN IF NEW.uid = 1 AND NEW.newprompt < OLD.newprompt THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Fixture Poke Reply badge failure'; END IF; END");
    echo '{}';
} elseif ($arguments[1] === 'restore-reply-badge') {
    DB::query('DROP TRIGGER fixture_fail_poke_reply');
    echo '{}';
} elseif ($arguments[1] === 'observe') {
    $data = [
        'pending' => rows('SELECT * FROM %t ORDER BY uid, fromuid', 'home_poke', ['uid', 'fromuid', 'dateline', 'iconid']),
        'archive' => rows('SELECT * FROM %t ORDER BY pid', 'home_pokearchive', ['pid', 'pokeuid', 'uid', 'fromuid', 'dateline', 'iconid']),
        'notices' => rows('SELECT * FROM %t ORDER BY id', 'home_notification', ['uid', 'new', 'authorid', 'dateline', 'from_id', 'from_num', 'category']),
        'prompts' => rows('SELECT uid,newprompt,newpm FROM %t WHERE uid IN (1,2,3) ORDER BY uid', 'common_member', ['uid', 'newprompt', 'newpm']),
        'maps' => rows('SELECT uid,data FROM %t WHERE uid IN (1,2,3) ORDER BY uid', 'common_member_newprompt', ['uid']),
    ];
    echo json_encode($data, JSON_THROW_ON_ERROR);
} else {
    throw new RuntimeException('Unknown Poke Ignore fixture operation');
}
