<?php

namespace ForumSync;

if (!defined('IN_DISCUZ') || !defined('CURMODULE') || CURMODULE !== 'forum_sync') {
    http_response_code(404);
    exit;
}
require_once __DIR__.'/storage.php';

function answer(int $status, int $uid, array $fields): void {
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: private, no-store');
    header('X-Content-Type-Options: nosniff');
    echo json_encode(['ok' => $status === 200 ? 1 : 0, 'uid' => $uid] + $fields, JSON_THROW_ON_ERROR);
    exit;
}

function sameOrigin(string $candidate, string $site): bool {
    $parts = parse_url($candidate);
    $expected = parse_url($site);
    if (!isset($parts['scheme'], $parts['host'], $expected['scheme'], $expected['host'])
        || isset($parts['user']) || isset($parts['pass'])) {
        return false;
    }
    $scheme = strtolower($expected['scheme']);
    $port = $scheme === 'https' ? 443 : 80;
    return strtolower($parts['scheme']) === $scheme
        && strcasecmp($parts['host'], $expected['host']) === 0
        && ($parts['port'] ?? $port) === ($expected['port'] ?? $port);
}

function writeInput(int $uid): array {
    $maxEncoded = MAX_BYTES * 3 + 1024;
    if (!preg_match('/\Aapplication\/x-www-form-urlencoded(?:\s*;|\z)/i', $_SERVER['CONTENT_TYPE'] ?? '')) {
        answer(415, $uid, ['error' => 'content_type']);
    }
    $raw = file_get_contents('php://input', false, null, 0, $maxEncoded + 1);
    if ($raw === false) {
        answer(400, $uid, ['error' => 'input']);
    }
    if (strlen($raw) > $maxEncoded) {
        answer(413, $uid, ['error' => 'size', 'max_bytes' => MAX_BYTES]);
    }
    $fields = [];
    foreach (explode('&', $raw) as $pair) {
        [$name, $value] = array_pad(explode('=', $pair, 2), 2, null);
        if (!in_array($name, ['formhash', 'base_updated', 'data'], true)
            || isset($fields[$name]) || $value === null || preg_match('/%(?![0-9a-f]{2})/i', $value)) {
            answer(400, $uid, ['error' => 'input']);
        }
        $fields[$name] = urldecode($value);
    }
    if (count($fields) !== 3 || $fields !== $_POST) {
        answer(400, $uid, ['error' => 'input']);
    }
    $site = (string)\getglobal('siteurl');
    $origin = $_SERVER['HTTP_ORIGIN'] ?? '';
    $referer = $_SERVER['HTTP_REFERER'] ?? '';
    if (!hash_equals(\formhash(), $fields['formhash'])
        || ($origin !== '' && !sameOrigin($origin, $site))
        || ($referer !== '' && !sameOrigin($referer, $site))
        || !empty($_SERVER['HTTP_X_FLASH_VERSION'])
        || !\submitcheck('formhash')) {
        answer(403, $uid, ['error' => 'formhash']);
    }
    $base = revision($fields['base_updated']);
    if ($base === null || !preg_match('//u', $fields['data'])) {
        answer(400, $uid, ['error' => 'input']);
    }
    if (strlen($fields['data']) > MAX_BYTES) {
        answer(413, $uid, ['error' => 'size', 'max_bytes' => MAX_BYTES]);
    }
    return [$base, $fields['data']];
}

$uid = (int)\getglobal('uid');
if ($uid <= 0) {
    answer(401, 0, ['error' => 'login']);
}
$method = $_SERVER['REQUEST_METHOD'];
if ($method !== 'GET' && $method !== 'POST') {
    header('Allow: GET, POST');
    answer(405, $uid, ['error' => 'method']);
}
if ($method === 'POST') {
    [$base, $data] = writeInput($uid);
}
try {
    [$db, $table] = primary();
    if ($method === 'GET') {
        answer(200, $uid, ['supported' => 1, 'formhash' => \formhash(), 'max_bytes' => MAX_BYTES] + readDocument($db, $table, $uid));
    }
    $updated = replaceDocument($db, $table, $uid, $base, $data);
    if ($updated !== null) {
        answer(200, $uid, ['updated' => $updated]);
    }
    $current = readDocument($db, $table, $uid);
    if ($current['updated'] === $base) {
        answer(503, $uid, ['error' => 'revision_exhausted']);
    }
    answer(409, $uid, ['error' => 'conflict'] + $current);
} catch (\Throwable) {
    answer(503, $uid, ['error' => 'storage']);
}
