<?php

namespace ForumDevice;

if (!defined('IN_DISCUZ')) {
    exit('Access denied');
}
require_once __DIR__.'/storage.php';

const COOKIE = '__Host-forum-device';

function reply(int $status, array $body): never {
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: private, no-store');
    header('X-Content-Type-Options: nosniff');
    echo json_encode(['type' => 'forum-device', 'schema' => 1] + $body, JSON_THROW_ON_ERROR);
    exit;
}

function refuse(int $status, string $error): never {
    reply($status, ['ok' => 0, 'error' => $error]);
}

function registry(): Registry {
    static $authority;
    return $authority ??= new Registry();
}

function credential(int $uid, string $auth): ?array {
    $token = $_COOKIE[COOKIE] ?? null;
    return is_string($token) ? registry()->credential($uid, $token, $auth) : null;
}

function setCookie(string $secret, int $expires): void {
    if (!\setcookie(COOKIE, $secret, [
        'expires' => $expires, 'path' => '/', 'secure' => true, 'httponly' => true, 'samesite' => 'Lax',
    ])) {
        throw new \RuntimeException('Could not set managed cookie');
    }
}

function isExactRoute(string $script, array $query): bool {
    if (!defined('CURSCRIPT') || CURSCRIPT !== $script || $_SERVER['REQUEST_METHOD'] !== 'GET') {
        return false;
    }
    $pairs = explode('&', $_SERVER['QUERY_STRING'] ?? '');
    if (count($pairs) !== count($query)) {
        return false;
    }
    foreach ($pairs as $pair) {
        [$key, $value] = array_pad(explode('=', $pair, 2), 2, '');
        if (!isset($query[$key]) || $query[$key] !== rawurldecode($value)) {
            return false;
        }
        unset($query[$key]);
    }
    return true;
}

// Called only after stock authentication verifies the effective auth cookie against the member record.
function admit(array $member, string $stockAuth): bool {
    try {
        $uid = (int)$member['uid'];
        if (!registry()->managed($uid)) {
            return true;
        }
        if (!\getglobal('isHTTPS') || defined('IN_ADMINCP') || defined('IN_RESTFUL')) {
            refuse(403, 'login');
        }
        $presented = credential($uid, $stockAuth);
        $state = state($presented, TIMESTAMP);
        if ($state === 'active') {
            return true;
        }
        if ($state === 'revoked' && $presented['device'] !== null && isExactRoute('plugin', ['id' => 'forum_device:probe'])) {
            reply(403, ['ok' => 0, 'error' => 'device_revoked', 'uid' => (string)$uid,
                'device' => $presented['device'], 'generation' => (string)$presented['generation']]);
        }
        if (isExactRoute('member', ['mod' => 'logging', 'action' => 'login'])) {
            \dsetcookie('auth');
            setCookie('', TIMESTAMP - 3600);
            return false;
        }
        refuse(403, 'login');
    } catch (\Throwable) {
        refuse(503, 'storage');
    }
}

function checkIssuance(int $uid, bool $interactive): void {
    try {
        if (registry()->managed($uid) && (!$interactive || !\getglobal('isHTTPS') || defined('IN_MOBILE'))) {
            refuse(403, 'login');
        }
    } catch (\Throwable) {
        refuse(503, 'storage');
    }
}

function issue(int $uid, bool $remember): void {
    try {
        if (!registry()->managed($uid)) {
            return;
        }
        $auth = \getcookie('auth');
        if (!is_string($auth) || $auth === '') {
            refuse(403, 'login');
        }
        $secret = bin2hex(random_bytes(32));
        $expiry = TIMESTAMP + ($remember ? 2592000 : 86400);
        if (!registry()->create($uid, $secret, $auth, TIMESTAMP, $expiry)) {
            \dsetcookie('auth');
            refuse(409, 'device_limit');
        }
        setCookie($secret, $remember ? $expiry : 0);
    } catch (\Throwable) {
        \dsetcookie('auth');
        refuse(503, 'storage');
    }
}

function end(int $uid): void {
    if ($uid === 0) {
        return;
    }
    try {
        $store = registry();
        if (!$store->managed($uid)) {
            return;
        }
        $store->locked($uid, function () use ($store, $uid): void {
            $row = credential($uid, \getcookie('auth'));
            if (state($row, TIMESTAMP) === 'active') {
                $store->query("UPDATE {$store->credentials} SET ended_at = ? WHERE uid = ? AND generation = ?",
                    [TIMESTAMP, $uid, (string)$row['generation']]);
            }
        });
        setCookie('', TIMESTAMP - 3600);
    } catch (\Throwable) {
        refuse(503, 'storage');
    }
}
