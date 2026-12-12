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
$png = '/forum/data/attachment/forum/fixture/activity.png';
if ($operation === 'setup') {
    if (!$fid || $owner['username'] !== 'labmember' || (int)$owner['adminid'] !== 0) throw new RuntimeException('Unexpected fixture identity');
    DB::update('common_member', ['regdate' => TIMESTAMP - 86400, 'timeoffset' => 0], ['uid' => 2]);
    DB::update('common_usergroup_field', ['allowpostactivity' => 1, 'allowpost' => 1, 'edittimelimit' => 0, 'allowpostimage' => 1, 'allowpostattach' => 1], ['groupid' => $owner['groupid']]);
    DB::update('forum_forum', ['alloweditpost' => 1, 'allowpostspecial' => 8], ['fid' => $fid]);
    $credits = table_common_setting::t()->fetch_setting('extcredits', true);
    $credits[1]['title'] = 'Fixture Credits';
    table_common_setting::t()->update_batch(['timeoffset' => '0', 'dateformat' => 'Y-m-d', 'editedby' => '0', 'editormodetype' => '0', 'floodctrl' => '0',
        'activitycredit' => '1', 'activitytype' => "Games\nOutdoors", 'activityfield' => ['mobile' => 'Mobile','qq' => 'QQ','realname' => 'Name'], 'activityextnum' => '0', 'extcredits' => $credits]);
    if (!is_dir(dirname($png))) mkdir(dirname($png), 0777, true);
    file_put_contents($png, base64_decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aJ3sAAAAASUVORK5CYII='));
    $start = (int)floor((TIMESTAMP + 7 * 86400) / 60) * 60;
    foreach ([$tid, $bystander] as $threadId) {
        $subject = "Disposable activity $threadId";
        $image = $threadId === $tid;
        DB::insert('forum_thread', ['tid' => $threadId, 'fid' => $fid, 'posttableid' => 0,
            'authorid' => 2, 'author' => 'labmember', 'subject' => $subject, 'special' => 4, 'attachment' => $image ? 2 : 0,
            'dateline' => TIMESTAMP - 30, 'lastpost' => TIMESTAMP - 30, 'lastposter' => 'labmember', 'displayorder' => 0,
            'replies' => 0, 'maxposition' => 1]);
        DB::insert('forum_post', ['pid' => $threadId + 100, 'fid' => $fid, 'tid' => $threadId, 'position' => 1,
            'first' => 1, 'authorid' => 2, 'author' => 'labmember', 'subject' => $subject, 'message' => "Original opening $threadId",
            'premsg' => '', 'bestanswer' => 0, 'dateline' => TIMESTAMP - 30, 'invisible' => 0, 'usesig' => 0, 'parseurloff' => 1, 'attachment' => $image ? 2 : 0]);
        DB::insert('forum_activity', ['tid' => $threadId, 'uid' => 2, 'aid' => $image ? 9 : 0, 'starttimefrom' => $start, 'starttimeto' => $image ? $start + 3600 : 0,
            'class' => 'Games', 'place' => 'Original room', 'cost' => 0, 'number' => 6, 'credit' => 7,
            'ufield' => serialize(['userfield' => ['mobile','realname'], 'extfield' => []])]);
    }
    DB::insert('forum_attachment', ['aid' => 9, 'tid' => $tid, 'pid' => $pid, 'uid' => 2, 'tableid' => 5]);
    DB::insert('forum_attachment_5', ['aid' => 9, 'tid' => $tid, 'pid' => $pid, 'uid' => 2, 'dateline' => TIMESTAMP - 30,
        'filename' => 'activity.png', 'attachment' => 'fixture/activity.png', 'filesize' => filesize($png),
        'description' => '', 'isimage' => 1, 'width' => 1, 'height' => 1]);
    updatecache(['setting', 'forums', 'usergroups']);
}
if (!in_array($operation, ['setup', 'inspect'], true)) exit(2);
$thread = 'SELECT tid, fid, authorid, subject, special, closed, displayorder, replies, posttableid FROM %t WHERE tid = %d';
$post = 'SELECT pid, fid, tid, first, authorid, subject, message, invisible, usesig, parseurloff FROM %t WHERE tid = %d ORDER BY pid';
$observe = static function (int $id) use ($thread, $post): array {
    return [
        'thread' => DB::fetch_first($thread, ['forum_thread', $id]),
        'posts' => array_values(DB::fetch_all($post, ['forum_post', $id])),
        'activity' => DB::fetch_first('SELECT * FROM %t WHERE tid = %d', ['forum_activity', $id]),
    ];
};
echo json_encode([
    'fid' => $fid, 'tid' => $tid, 'pid' => $pid, 'blankTid' => $bystander, 'owner' => $owner,
    'sql' => [
        'version' => DB::fetch_first("SHOW VARIABLES LIKE 'version'")['Value'],
        'global_mode' => DB::fetch_first("SHOW GLOBAL VARIABLES LIKE 'sql_mode'")['Value'],
        'session_mode' => DB::fetch_first("SHOW SESSION VARIABLES LIKE 'sql_mode'")['Value'],
    ],
    'php' => PHP_VERSION, 'timezone' => date_default_timezone_get(),
    'redis' => (bool)getglobal('config/memory/redis/server'),
    'attachment' => [DB::fetch_first('SELECT * FROM %t WHERE aid = 9', ['forum_attachment']), DB::fetch_first('SELECT * FROM %t WHERE aid = 9', ['forum_attachment_5'])],
    'fileSHA256' => is_file($png) ? hash_file('sha256', $png) : null,
    'target' => $observe($tid), 'bystander' => $observe($bystander),
], JSON_THROW_ON_ERROR | JSON_PRETTY_PRINT), PHP_EOL;
