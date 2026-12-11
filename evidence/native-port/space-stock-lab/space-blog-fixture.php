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

switch ($_SERVER['argv'][1] ?? '') {
    case 'setup':
        table_common_setting::t()->update_batch([
            'blogstatus' => 1, 'homepagestyle' => 0, 'floodctrl' => 0, 'blogcategorystat' => 0,
        ]);
        foreach (DB::fetch_all('SELECT DISTINCT groupid FROM %t WHERE uid IN (1, 2)', ['common_member']) as $row) {
            DB::update('common_usergroup_field', ['allowblog' => 1, 'allowblogmod' => 0], ['groupid' => $row['groupid']]);
        }
        DB::query('UPDATE %t SET regdate = %d WHERE uid IN (1, 2)', ['common_member', TIMESTAMP - 86400]);
        require_once libfile('function/cache');
        updatecache(['setting', 'usergroups']);
        $visitor = DB::fetch_first('SELECT adminid FROM %t WHERE uid = 2', ['common_member']);
        echo json_encode(['visitorAdminId' => (int) $visitor['adminid']], JSON_THROW_ON_ERROR);
        break;
    case 'observe':
        $rows = DB::fetch_all('SELECT b.blogid, b.uid, b.username, b.subject, b.friend, b.status, b.classid, f.uid AS body_uid, f.message, f.target_ids FROM %t b LEFT JOIN %t f ON f.blogid = b.blogid ORDER BY b.blogid', ['home_blog', 'home_blogfield']);
        echo json_encode(array_values(array_map(static fn(array $row): array => array_map('strval', $row), $rows)), JSON_THROW_ON_ERROR);
        break;
    default:
        exit(1);
}
