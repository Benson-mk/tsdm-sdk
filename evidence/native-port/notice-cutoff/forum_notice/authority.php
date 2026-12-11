<?php

namespace ForumNotice;

if (!defined('IN_DISCUZ')) {
    http_response_code(404);
    exit;
}

const ACK_LIFETIME = 300;

function reply(int $status, array $result): never {
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: private, no-store');
    header('X-Content-Type-Options: nosniff');
    echo json_encode($result, JSON_THROW_ON_ERROR | JSON_INVALID_UTF8_SUBSTITUTE);
    exit;
}

function signingKey(): ?string {
    $configured = \getglobal('config/forum_notice/atomic_ack_key');
    return is_string($configured) && preg_match('/\A[a-f0-9]{64}\z/', $configured)
        && \class_exists('helper_notification') && defined('helper_notification::FORUM_NOTICE_ATOMIC')
        ? hex2bin($configured) : null;
}

function acknowledgementTicket(string $key, int $uid, int $cutoff): ?string {
    $auth = \getglobal('cookie/auth');
    if (!is_string($auth) || $auth === '') {
        return null;
    }
    $message = implode(':', ['forum-notice-seen-v1', $uid, $cutoff, hash('sha256', $auth), \getglobal('authkey')]);
    return $cutoff.'.'.hash_hmac('sha256', $message, $key);
}

function validWriteOrigin(string $candidate, string $site): bool {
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
