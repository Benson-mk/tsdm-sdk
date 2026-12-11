<?php

if (parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH) !== '/plugin.php'
    || ($_GET['id'] ?? null) !== 'forum_sync:document') {
    http_response_code(404);
    exit;
}

require __DIR__.'/bootstrap.php';
$sessions = ['first' => 101, 'second' => 101, 'other' => 102, 'migrated' => 104];
$_G['uid'] = $sessions[$_COOKIE['lab_session'] ?? ''] ?? 0;
$_G['username'] = 'fixture'.$_G['uid'];
$_G['authkey'] .= ':'.($_COOKIE['lab_session'] ?? 'guest');
$_G['siteurl'] = 'https://'.$_SERVER['HTTP_HOST'].'/';
if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    $_GET = array_replace($_GET, $_POST);
}
require '/forum_sync/document.inc.php';
