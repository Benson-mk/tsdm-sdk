<?php

namespace ForumDevice;

if (!defined('IN_DISCUZ')) {
    exit('Access denied');
}
require_once __DIR__.'/authority.php';

if (!isExactRoute('plugin', ['id' => 'forum_device:probe'])) {
    refuse(405, 'method');
}
$uid = (int)\getglobal('uid');
if (!$uid) {
    refuse(403, 'login');
}
try {
    $row = credential($uid, \getcookie('auth'));
    if (!registry()->managed($uid) || state($row, TIMESTAMP) !== 'active' || $row['device'] === null) {
        refuse(403, 'login');
    }
    reply(200, ['ok' => 1, 'uid' => (string)$uid, 'device' => $row['device'], 'generation' => (string)$row['generation']]);
} catch (\Throwable) {
    refuse(503, 'storage');
}
