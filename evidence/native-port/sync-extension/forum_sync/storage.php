<?php

namespace ForumSync;

if (!defined('IN_DISCUZ')) {
    exit('Access denied');
}

const MAX_REVISION = 9007199254740991;
const MAX_BYTES = 65536;
const TABLE = 'forum_sync_document';

function primary(): array {
    if (PHP_INT_SIZE !== 8 || !extension_loaded('mysqli')) {
        throw new \RuntimeException('Sync requires 64-bit PHP with mysqli');
    }
    $settings = \getglobal('config/db');
    $config = $settings[$settings['map'][TABLE] ?? 1] ?? [];
    $table = ($settings[1]['tablepre'] ?? '').TABLE;
    if (!isset($config['dbhost'], $config['dbuser'], $config['dbpw'], $config['dbname'])
        || !preg_match('/\A\w+\z/', $table)
        || str_starts_with($config['dbhost'], 'p:')) {
        throw new \RuntimeException('Invalid sync primary configuration');
    }
    $db = \mysqli_init();
    if (!$db || !$db->options(MYSQLI_OPT_CONNECT_TIMEOUT, 5)
        || !$db->real_connect($config['dbhost'], $config['dbuser'], $config['dbpw'], $config['dbname'], $config['dbport'] ?? 3306)
        || !$db->set_charset('utf8mb4')) {
        throw new \RuntimeException('Could not connect to sync primary');
    }
    return [$db, '`'.$table.'`'];
}

function revision(string $value): ?int {
    if (!preg_match('/\A(?:0|[1-9][0-9]{0,15})\z/', $value)
        || (strlen($value) === 16 && strcmp($value, (string)MAX_REVISION) > 0)) {
        return null;
    }
    return (int)$value;
}

function readDocument(\mysqli $db, string $table, int $uid): array {
    $read = $db->prepare("SELECT revision, document FROM $table WHERE uid = ?");
    if (!$read || !$read->bind_param('i', $uid) || !$read->execute() || !$read->bind_result($stored, $data)) {
        throw new \RuntimeException('Could not read sync document');
    }
    $found = $read->fetch();
    $read->close();
    if ($found === null) {
        return ['updated' => 0, 'data' => null];
    }
    $updated = revision((string)$stored);
    if (!$found || !$updated || ($data !== null && (!preg_match('//u', $data) || strlen($data) > MAX_BYTES))) {
        throw new \RuntimeException('Stored sync document is invalid');
    }
    return ['updated' => $updated, 'data' => $data];
}

function replaceDocument(\mysqli $db, string $table, int $uid, int $base, string $data): ?int {
    if (!$db->begin_transaction()) {
        throw new \RuntimeException('Could not begin the sync write');
    }
    try {
        if ($base === 0) {
            $write = $db->prepare("INSERT INTO $table (uid, revision, document) VALUES (?, 1, ?)");
            $bound = $write && $write->bind_param('is', $uid, $data);
        } else {
            $limit = MAX_REVISION;
            $write = $db->prepare("UPDATE $table SET revision = revision + 1, document = ? WHERE uid = ? AND revision = ? AND revision < ?");
            $bound = $write && $write->bind_param('siii', $data, $uid, $base, $limit);
        }
        if (!$bound) {
            throw new \RuntimeException('Could not prepare the sync write');
        }
        try {
            $executed = $write->execute();
            $errno = $write->errno;
        } catch (\mysqli_sql_exception $error) {
            $executed = false;
            $errno = $error->getCode();
        }
        $affected = $write->affected_rows;
        $write->close();
        if (($base === 0 && !$executed && $errno === 1062) || ($executed && $affected === 0)) {
            if (!$db->rollback()) {
                throw new \RuntimeException('Could not roll back the sync write');
            }
            return null;
        }
        if (!$executed || $affected !== 1 || !$db->commit()) {
            throw new \RuntimeException('Sync write result is unknown');
        }
        return $base + 1;
    } catch (\Throwable $error) {
        try {
            $db->rollback();
        } catch (\Throwable) {
            // Preserve the original storage error when the connection is lost.
        }
        throw $error;
    }
}
