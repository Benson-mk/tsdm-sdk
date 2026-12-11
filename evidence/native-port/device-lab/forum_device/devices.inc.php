<?php

namespace ForumDevice;

if (!defined('IN_DISCUZ')) {
    exit('Access denied');
}
require_once __DIR__.'/authority.php';

function deviceRow(array $row, string $current): array {
    $state = state($row, TIMESTAMP);
    return ['device' => $row['device'], 'generation' => (string)$row['generation'], 'state' => $state,
        'name' => $row['name'], 'platform' => $row['platform'], 'app_version' => $row['app_version'],
        'first_seen' => (int)$row['created_at'], 'last_seen' => (int)$row['last_seen'],
        'revoked' => (int)($state === 'revoked'), 'revoked_at' => (int)$row['revoked_at'],
        'notified' => 0, 'current' => (int)((string)$row['generation'] === $current)];
}

function postField(string $key, int $max): ?string {
    $value = $_POST[$key] ?? null;
    return is_string($value) && strlen($value) <= $max && preg_match('//u', $value) && !preg_match('/[\x00-\x1f\x7f]/', $value)
        ? $value : null;
}

function generation(string $value): bool {
    return preg_match('/\A[1-9][0-9]{0,18}\z/', $value) === 1;
}

function uuid(string $value): bool {
    return preg_match('/\A[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}\z/', $value) === 1;
}

function operation(Registry $store, int $uid, string $op, string $target, string $generation): array {
    return $store->locked($uid, function () use ($store, $uid, $op, $target, $generation): array {
        $current = credential($uid, \getcookie('auth'));
        if (state($current, TIMESTAMP) !== 'active') {
            return [403, ['ok' => 0, 'error' => 'login']];
        }
        $active = (string)$current['generation'];
        $now = TIMESTAMP;
        $table = $store->credentials;
        $identity = ['ok' => 1, 'uid' => (string)$uid, 'op' => $op];
        if ($op === 'register') {
            $platform = postField('platform', 24);
            $version = postField('app_version', 32);
            $name = postField('name', 64);
            if (!$platform || !$version || (isset($_POST['name']) && $name === null)) {
                return [400, ['ok' => 0, 'error' => 'invalid']];
            }
            if ($generation !== $active || ($current['device'] !== null && $current['device'] !== $target)) {
                return [409, ['ok' => 0, 'error' => 'conflict']];
            }
            $created = $current['device'] === null;
            if ($created && $store->query("SELECT 1 FROM $table WHERE uid = ? AND visible_device = ?", [$uid, $target])->fetch_row()) {
                return [409, ['ok' => 0, 'error' => 'conflict']];
            }
            $store->query("UPDATE $table SET device = ?, name = ?, platform = ?, app_version = ?, last_seen = GREATEST(last_seen, ?)
                WHERE uid = ? AND generation = ?", [$target, $name ?? '', $platform, $version, $now, $uid, $active]);
            return [200, $identity + ['created' => (int)$created, 'device' => deviceRow($store->target($uid, $active), $active)]];
        }
        $selected = $store->target($uid, $generation);
        if ($selected === null || ($selected['device'] ?? '') !== $target || $generation === $active) {
            return [409, ['ok' => 0, 'error' => 'nodevice']];
        }
        $state = state($selected, $now);
        if ($op === 'remove') {
            if ($state === 'active' || $selected['device'] === null) {
                return [409, ['ok' => 0, 'error' => 'notrevoked']];
            }
            $store->query("UPDATE $table SET removed_at = ? WHERE uid = ? AND generation = ?", [$now, $uid, $generation]);
            return [200, $identity + ['removed' => $target, 'generation' => $generation]];
        }
        if ($state === 'active') {
            $store->query("UPDATE $table SET revoked_at = ?, ended_at = ? WHERE uid = ? AND generation = ?",
                [$now, $now, $uid, $generation]);
            $selected = $store->target($uid, $generation);
        } elseif ($state !== 'revoked') {
            return [409, ['ok' => 0, 'error' => 'nodevice']];
        }
        return [200, $identity + ['device' => deviceRow($selected, $active)]];
    });
}

$uid = (int)\getglobal('uid');
if (!$uid) {
    refuse(403, 'login');
}
try {
    $store = registry();
    if (!$store->managed($uid)) {
        refuse(403, 'action');
    }
    $current = credential($uid, \getcookie('auth'));
    if (state($current, TIMESTAMP) !== 'active') {
        refuse(403, 'login');
    }
    $active = (string)$current['generation'];
    if ($_SERVER['REQUEST_METHOD'] === 'GET') {
        $devices = $pending = [];
        foreach ($store->visible($uid, TIMESTAMP) as $row) {
            if ($row['device'] !== null) {
                $devices[] = deviceRow($row, $active);
            } else {
                $pending[] = ['generation' => (string)$row['generation'], 'current' => (string)$row['generation'] === $active,
                    'first_seen' => (int)$row['created_at']];
            }
        }
        reply(200, ['ok' => 1, 'uid' => (string)$uid, 'devices' => $devices, 'pending' => $pending,
            'max' => DEVICE_LIMIT, 'formhash' => \formhash(), 'current' => $current['device'] ?? '', 'current_generation' => $active]);
    }
    if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
        refuse(405, 'method');
    }
    $origin = $_SERVER['HTTP_ORIGIN'] ?? null;
    if ($origin !== null && $origin !== 'https://'.$_SERVER['HTTP_HOST']) {
        refuse(403, 'formhash');
    }
    if ((int)($_SERVER['CONTENT_LENGTH'] ?? 0) > 2048
        || !preg_match('/\Aapplication\/x-www-form-urlencoded(?:\s*;|\z)/i', $_SERVER['CONTENT_TYPE'] ?? '')) {
        refuse(415, 'content_type');
    }
    $hash = postField('formhash', 8);
    if ($hash === null || !hash_equals(\formhash(), $hash)) {
        refuse(403, 'formhash');
    }
    $op = postField('op', 8);
    $target = postField('device', 36);
    $generation = postField('generation', 19);
    if (!in_array($op, ['register', 'revoke', 'remove'], true) || $target === null || $generation === null
        || !generation($generation) || (!uuid($target) && ($target !== '' || $op !== 'revoke'))) {
        refuse(400, 'invalid');
    }
    // Discuz checks its own formhash and request provenance before running the authorized write.
    if (!\submitcheck('op')) {
        refuse(403, 'formhash');
    }
    [$status, $result] = operation($store, $uid, $op, $target, $generation);
    reply($status, $result);
} catch (\Throwable) {
    refuse(503, 'storage');
}
