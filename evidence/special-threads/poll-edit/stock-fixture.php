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
    fwrite(STDERR, get_class($failure).' '.$failure->getMessage().PHP_EOL);
    exit(1);
});
$app = C::app();
$app->init_user = $app->init_session = $app->init_cron = false;
$app->init();
require_once libfile('function/cache');
$fid = (int)DB::result_first('SELECT fid FROM %t WHERE type = %s AND status = 1 ORDER BY fid LIMIT 1', ['forum_forum', 'forum']);
$polls = ['editable' => [18005, 18105, 1, 'labfounder'], 'readonly' => [18006, 18106, 2, 'labmember'], 'roundedZero' => [18007, 18107, 1, 'labfounder']];
$operation = $_SERVER['argv'][1] ?? '';
if ($operation === 'setup') {
    if (!$fid) throw new RuntimeException('Missing fixture board');
    foreach (DB::fetch_all('SELECT uid, groupid FROM %t WHERE uid IN (1,2)', ['common_member']) as $account) {
        DB::update('common_usergroup_field', ['allowpostpoll' => 1, 'allowpost' => 1, 'allowvote' => 1, 'allowpostattach' => 1, 'allowreplycredit' => 0, 'allowsetreadperm' => 0, 'edittimelimit' => 0], ['groupid' => $account['groupid']]);
    }
    DB::update('common_admingroup', ['alloweditpoll' => 1], ['admingid' => 1]);
    DB::update('common_member', ['regdate' => TIMESTAMP - 86400, 'timeoffset' => 0], 'uid IN (1,2)');
    DB::update('forum_forum', ['alloweditpost' => 1, 'allowpostspecial' => 1], ['fid' => $fid]);
    table_common_setting::t()->update_batch(['timeoffset' => '0', 'editedby' => '0', 'editormodetype' => '0', 'floodctrl' => '0', 'maxpolloptions' => 20]);
    $start = TIMESTAMP - 30;
    foreach ($polls as $name => [$tid, $pid, $uid, $author]) {
        $subject = "Disposable poll $tid";
        DB::insert('forum_thread', ['tid' => $tid, 'fid' => $fid, 'posttableid' => 0, 'authorid' => $uid,
            'author' => $author, 'subject' => $subject, 'special' => 1, 'dateline' => $start, 'lastpost' => $start,
            'lastposter' => $author, 'displayorder' => 0, 'maxposition' => 1]);
        DB::insert('forum_post', ['pid' => $pid, 'fid' => $fid, 'tid' => $tid, 'position' => 1, 'first' => 1,
            'authorid' => $uid, 'author' => $author, 'subject' => $subject, 'message' => "Original opening $tid",
            'premsg' => '', 'bestanswer' => 0, 'dateline' => $start, 'invisible' => 0, 'usesig' => 0, 'parseurloff' => 1]);
        DB::insert('forum_poll', ['tid' => $tid, 'multiple' => 1, 'maxchoices' => 2, 'visible' => 1, 'overt' => 0,
            'expiration' => $name === 'roundedZero' ? TIMESTAMP + 7200 : 0, 'voters' => 1]);
        $voter = $uid === 1 ? 2 : 1;
        for ($order = 0; $order < 3; $order++) {
            $id = ($tid - 18000) * 100 + $order + 1;
            $text = $order === 0 ? 'Option &amp; &quot;one&quot;' : 'Option '.($order + 1);
            DB::insert('forum_polloption', ['polloptionid' => $id, 'tid' => $tid, 'displayorder' => $order,
                'polloption' => $text, 'votes' => $order === 0 ? 1 : 0, 'voterids' => $order === 0 ? "\t$voter" : '']);
        }
        DB::insert('forum_pollvoter', ['tid' => $tid, 'uid' => $voter, 'username' => $uid === 1 ? 'labmember' : 'labfounder',
            'options' => (string)(($tid - 18000) * 100 + 1), 'dateline' => $start]);
    }
    updatecache(['setting', 'forums', 'usergroups']);
}
if (!in_array($operation, ['setup', 'inspect'], true)) exit(2);
$observed = [];
foreach ($polls as $name => [$tid, $pid, $uid]) {
    $observed[$name] = [
        'tid' => $tid, 'pid' => $pid, 'uid' => $uid,
        'poll' => DB::fetch_first('SELECT tid, multiple, maxchoices, visible, overt, expiration, voters FROM %t WHERE tid=%d', ['forum_poll', $tid]),
        'options' => array_values(DB::fetch_all('SELECT polloptionid, displayorder, polloption, votes, voterids FROM %t WHERE tid=%d ORDER BY polloptionid', ['forum_polloption', $tid])),
        'voterRows' => array_values(DB::fetch_all('SELECT uid, `options` FROM %t WHERE tid=%d ORDER BY uid', ['forum_pollvoter', $tid])),
        'post' => DB::fetch_first('SELECT pid, authorid, subject, message, invisible FROM %t WHERE pid=%d', ['forum_post', $pid]),
    ];
}
echo json_encode(['fid' => $fid, 'sqlMode' => DB::fetch_first("SHOW SESSION VARIABLES LIKE 'sql_mode'")['Value'],
    'redis' => (bool)getglobal('config/memory/redis/server'), 'php' => PHP_VERSION, 'polls' => $observed], JSON_THROW_ON_ERROR | JSON_PRETTY_PRINT), PHP_EOL;
