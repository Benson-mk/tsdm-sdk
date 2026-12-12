<?php

if (PHP_SAPI !== 'cli' || getcwd() !== '/forum' || !is_file('/forum/data/install.lock')) exit(1);
const CURSCRIPT = 'fixture';
const APPTYPEID = 127;
$_SERVER['REQUEST_METHOD'] = 'GET';
$_SERVER['REQUEST_URI'] = '/';
$_SERVER['HTTP_HOST'] = '127.0.0.1';
$_SERVER['REMOTE_ADDR'] = '127.0.0.1';
require '/forum/source/class/class_core.php';
set_exception_handler(static function (Throwable $failure): never {
    fwrite(STDERR, get_class($failure).' '.$failure->getCode().' '.$failure->getMessage().PHP_EOL.$failure->getTraceAsString().PHP_EOL);
    exit(1);
});
$app = C::app();
$app->init_user = $app->init_session = $app->init_cron = false;
$app->init();
require_once libfile('function/cache');

$fid = (int)DB::result_first('SELECT fid FROM %t WHERE type = %s AND status = 1 ORDER BY fid LIMIT 1', ['forum_forum', 'forum']);
$tid = 18005;
$pid = 18105;
$bystander = 18006;
$owner = DB::fetch_first('SELECT uid, adminid, groupid, username FROM %t WHERE uid = 2', ['common_member']);
$operation = $_SERVER['argv'][1] ?? '';
if ($operation === 'setup') {
    if (!$fid || $owner['username'] !== 'labmember' || (int)$owner['adminid'] !== 0) throw new RuntimeException('Unexpected fixture identities');
    DB::update('common_member', ['regdate' => TIMESTAMP - 86400, 'timeoffset' => 0], ['uid' => 2]);
    DB::update('common_member_count', ['extcredits2' => 835], ['uid' => 2]);
    // The seeded balance and first login can promote the fixture owner.
    foreach (DB::fetch_all('SELECT groupid FROM %t WHERE type = %s', ['common_usergroup', 'member']) as $rank) {
        DB::update('common_usergroup_field', ['allowpostreward' => 1, 'allowpost' => 1, 'edittimelimit' => 0,
            'minrewardprice' => 1, 'maxrewardprice' => 1000], ['groupid' => $rank['groupid']]);
    }
    DB::update('forum_forum', ['alloweditpost' => 1, 'allowpostspecial' => 4], ['fid' => $fid]);
    $credits = table_common_setting::t()->fetch_setting('extcredits', true);
    $credits[2]['title'] = 'Fixture Credits';
    $credits[2]['unit'] = 'pts';
    table_common_setting::t()->update_batch(['timeoffset' => '0', 'dateformat' => 'Y-m-d', 'editedby' => '0', 'editormodetype' => '0', 'floodctrl' => '0',
        'creditstax' => '0.2', 'rewardexpiration' => '30', 'extcredits' => $credits, 'creditstrans' => '2,2,2']);
    $start = TIMESTAMP - 30;
    foreach ([$tid, $bystander] as $threadId) {
        $subject = "Disposable bounty $threadId";
        DB::insert('forum_thread', ['tid' => $threadId, 'fid' => $fid, 'posttableid' => 0,
            'authorid' => 2, 'author' => 'labmember', 'subject' => $subject, 'special' => 3, 'price' => $threadId === $tid ? 3 : -1,
            'dateline' => $start, 'lastpost' => $start, 'lastposter' => 'labmember', 'displayorder' => 0,
            'replies' => 0, 'maxposition' => 1]);
        DB::insert('forum_post', ['pid' => $threadId + 100, 'fid' => $fid, 'tid' => $threadId, 'position' => 1,
            'first' => 1, 'authorid' => 2, 'author' => 'labmember', 'subject' => $subject, 'message' => "Original opening $threadId",
            'premsg' => '', 'bestanswer' => 0, 'dateline' => $start, 'invisible' => 0, 'usesig' => 0, 'parseurloff' => 1]);
    }
    // Model the existing credit log from creating the bounty at 3 plus tax.
    DB::insert('common_credit_log', ['uid' => 2, 'operation' => 'RTC', 'relatedid' => $tid, 'dateline' => $start,
        'extcredits1' => 0, 'extcredits2' => -4, 'extcredits3' => 0, 'extcredits4' => 0,
        'extcredits5' => 0, 'extcredits6' => 0, 'extcredits7' => 0, 'extcredits8' => 0]);
    updatecache(['setting', 'forums', 'usergroups']);
}
if (!in_array($operation, ['setup', 'inspect'], true)) exit(2);
$thread = 'SELECT tid, fid, authorid, subject, special, price, closed, displayorder, replies, posttableid FROM %t WHERE tid = %d';
$post = 'SELECT pid, fid, tid, first, authorid, subject, message, invisible, usesig, parseurloff FROM %t WHERE tid = %d ORDER BY pid';
$observe = static function (int $id) use ($thread, $post): array {
    return [
        'thread' => DB::fetch_first($thread, ['forum_thread', $id]),
        'posts' => array_values(DB::fetch_all($post, ['forum_post', $id])),
    ];
};
echo json_encode([
    'fid' => $fid, 'tid' => $tid, 'pid' => $pid, 'resolvedTid' => $bystander, 'owner' => $owner,
    'sql' => [
        'version' => DB::fetch_first("SHOW VARIABLES LIKE 'version'")['Value'],
        'global_mode' => DB::fetch_first("SHOW GLOBAL VARIABLES LIKE 'sql_mode'")['Value'],
        'session_mode' => DB::fetch_first("SHOW SESSION VARIABLES LIKE 'sql_mode'")['Value'],
    ],
    'php' => PHP_VERSION, 'timezone' => date_default_timezone_get(),
    'redis' => (bool)getglobal('config/memory/redis/server'),
    'ledger' => array_values(DB::fetch_all('SELECT * FROM %t WHERE uid = 2 ORDER BY logid', ['common_credit_log'])),
    'credits' => DB::result_first('SELECT extcredits2 FROM %t WHERE uid = 2', ['common_member_count']),
    'target' => $observe($tid), 'bystander' => $observe($bystander),
], JSON_THROW_ON_ERROR | JSON_PRETTY_PRINT), PHP_EOL;
