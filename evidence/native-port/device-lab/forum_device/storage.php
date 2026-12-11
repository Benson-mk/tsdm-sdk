<?php

namespace ForumDevice;

if (!defined('IN_DISCUZ')) {
    exit('Access denied');
}

const DEVICE_LIMIT = 16;
const PENDING_LIMIT = 4;

final class Registry {
    public readonly \mysqli $db;
    public readonly string $policy;
    public readonly string $credentials;

    public function __construct() {
        $settings = \getglobal('config/db');
        $primary = $settings[1] ?? [];
        $prefix = $primary['tablepre'] ?? '';
        if (PHP_VERSION_ID < 80200 || PHP_INT_SIZE !== 8 || !extension_loaded('mysqli')
            || !isset($primary['dbhost'], $primary['dbuser'], $primary['dbpw'], $primary['dbname'])
            || !preg_match('/\A[a-zA-Z0-9_]{1,39}\z/', $prefix) || str_starts_with($primary['dbhost'], 'p:')
            || !empty($settings['map']['forum_device_policy']) || !empty($settings['map']['forum_device_credential'])) {
            throw new \RuntimeException('Unsupported device database configuration');
        }
        $db = \mysqli_init();
        if (!$db || !$db->options(MYSQLI_OPT_CONNECT_TIMEOUT, 5)
            || !$db->real_connect($primary['dbhost'], $primary['dbuser'], $primary['dbpw'], $primary['dbname'], $primary['dbport'] ?? 3306)
            || !$db->set_charset('utf8mb4')) {
            throw new \RuntimeException('Device authority unavailable');
        }
        $this->db = $db;
        $this->policy = '`'.$prefix.'forum_device_policy`';
        $this->credentials = '`'.$prefix.'forum_device_credential`';
    }

    public function query(string $sql, array $params = []): \mysqli_result|bool {
        $result = $this->db->execute_query($sql, $params);
        if ($result === false) {
            throw new \RuntimeException('Device query failed');
        }
        return $result;
    }

    public function managed(int $uid): bool {
        return (bool)$this->query("SELECT 1 FROM {$this->policy} WHERE uid = ?", [$uid])->fetch_row();
    }

    // Writes for a UID take the policy row first. This also serializes attachment, retirement and issuance.
    public function locked(int $uid, callable $work): mixed {
        if (!$this->db->begin_transaction()) {
            throw new \RuntimeException('Could not start device transaction');
        }
        try {
            if (!$this->query("SELECT 1 FROM {$this->policy} WHERE uid = ? FOR UPDATE", [$uid])->fetch_row()) {
                throw new \RuntimeException('Managed policy is missing');
            }
            $result = $work();
            if (!$this->db->commit()) {
                throw new \RuntimeException('Could not commit device transaction');
            }
            return $result;
        } catch (\Throwable $error) {
            try {
                $this->db->rollback();
            } catch (\Throwable) {
                // The original failure determines the result when storage is unavailable.
            }
            throw $error;
        }
    }

    public function credential(int $uid, string $token, string $auth): ?array {
        if ($auth === '' || !preg_match('/\A[a-f0-9]{64}\z/', $token)) {
            return null;
        }
        return $this->query("SELECT * FROM {$this->credentials} WHERE uid = ? AND token_hash = ? AND auth_hash = ?",
            [$uid, hash('sha256', $token, true), hash('sha256', $auth, true)])->fetch_assoc();
    }

    public function create(int $uid, string $token, string $auth, int $time, int $expiry): bool {
        return $this->locked($uid, function () use ($uid, $token, $auth, $time, $expiry): bool {
            $counts = $this->query("SELECT COUNT(*) AS open_count, COUNT(CASE WHEN device IS NULL THEN 1 END) AS pending_count
                FROM {$this->credentials} WHERE uid = ? AND ended_at IS NULL AND expires_at > ?", [$uid, $time])->fetch_assoc();
            if ($counts['open_count'] >= DEVICE_LIMIT || $counts['pending_count'] >= PENDING_LIMIT) {
                return false;
            }
            $this->query("INSERT INTO {$this->credentials} (uid, token_hash, auth_hash, created_at, last_seen, expires_at)
                VALUES (?, ?, ?, ?, ?, ?)", [$uid, hash('sha256', $token, true), hash('sha256', $auth, true), $time, $time, $expiry]);
            return true;
        });
    }

    public function visible(int $uid, int $now): array {
        return $this->query("SELECT * FROM {$this->credentials}
            WHERE uid = ? AND removed_at IS NULL AND (device IS NOT NULL OR (ended_at IS NULL AND expires_at > ?))
            ORDER BY generation", [$uid, $now])->fetch_all(MYSQLI_ASSOC);
    }

    public function target(int $uid, string $generation): ?array {
        return $this->query("SELECT * FROM {$this->credentials} WHERE uid = ? AND generation = ? AND removed_at IS NULL",
            [$uid, $generation])->fetch_assoc();
    }
}

function state(?array $credential, int $now): string {
    if ($credential === null) {
        return 'unbound';
    }
    if ($credential['revoked_at'] !== null) {
        return 'revoked';
    }
    return $credential['ended_at'] === null && $credential['expires_at'] > $now ? 'active' : 'ended';
}
