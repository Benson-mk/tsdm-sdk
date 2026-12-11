<?php

namespace ForumNotice;

if (!defined('IN_DISCUZ') || !defined('CURMODULE') || CURMODULE !== 'forum_notice'
    || !preg_match('/\A\/plugin\.php\?id=forum_notice(?:%3A|:)seen\z/i', $_SERVER['REQUEST_URI'] ?? '')) {
    http_response_code(404);
    exit;
}

require_once __DIR__.'/authority.php';
require_once __DIR__.'/storage.php';

if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') {
    header('Allow: POST');
    reply(405, ['ok' => 0, 'error' => 'method']);
}
$uid = (int)\getglobal('uid');
if ($uid <= 0) {
    reply(401, ['ok' => 0, 'uid' => 0, 'error' => 'login']);
}
$key = signingKey();
if ($key === null) {
    reply(404, ['ok' => 0, 'uid' => $uid, 'error' => 'off']);
}
if (!preg_match('/\Aapplication\/x-www-form-urlencoded(?:\s*;|\z)/i', $_SERVER['CONTENT_TYPE'] ?? '')) {
    reply(415, ['ok' => 0, 'uid' => $uid, 'error' => 'content_type']);
}
$raw = file_get_contents('php://input', false, null, 0, 111);
if (!is_string($raw) || !preg_match('/\Aformhash=([a-f0-9]{8})&ticket=([1-9][0-9]{0,15}\.[a-f0-9]{64})\z/', $raw, $fields)
    || $_POST !== ['formhash' => $fields[1], 'ticket' => $fields[2]]) {
    reply(400, ['ok' => 0, 'uid' => $uid, 'error' => 'input']);
}
$site = (string)\getglobal('siteurl');
$origin = $_SERVER['HTTP_ORIGIN'] ?? '';
$referer = $_SERVER['HTTP_REFERER'] ?? '';
$ticket = $fields[2];
$cutoff = (int)explode('.', $ticket, 2)[0];
$expected = acknowledgementTicket($key, $uid, $cutoff);
if (!hash_equals(\formhash(), $fields[1]) || $expected === null || !hash_equals($expected, $ticket)
    || $cutoff > \TIMESTAMP || $cutoff <= \TIMESTAMP - ACK_LIFETIME
    || ($origin !== '' && !validWriteOrigin($origin, $site))
    || ($referer !== '' && !validWriteOrigin($referer, $site))
    || !empty($_SERVER['HTTP_X_FLASH_VERSION']) || !\submitcheck('formhash')) {
    reply(403, ['ok' => 0, 'uid' => $uid, 'error' => 'authority']);
}
try {
    $result = clearUnreadAtCutoff($uid, $cutoff);
    reply(200, ['ok' => 1, 'type' => 'forum-notice-seen', 'schema' => 1, 'uid' => $uid, 'cutoff' => $cutoff, 'result' => $result]);
} catch (\Throwable) {
    reply(503, ['ok' => 0, 'uid' => $uid, 'error' => 'storage']);
}
