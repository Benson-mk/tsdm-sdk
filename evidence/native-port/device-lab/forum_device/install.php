<?php

if (!defined('IN_DISCUZ')) {
    exit('Access denied');
}
require_once __DIR__.'/storage.php';
$registry = new \ForumDevice\Registry();
// Deliberately refuse to adopt tables from an unknown installation.
$registry->query("CREATE TABLE {$registry->policy} (
    uid MEDIUMINT UNSIGNED NOT NULL PRIMARY KEY
) ENGINE=InnoDB");
$registry->query("CREATE TABLE {$registry->credentials} (
    generation BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    uid MEDIUMINT UNSIGNED NOT NULL,
    token_hash BINARY(32) NOT NULL,
    auth_hash BINARY(32) NOT NULL,
    device VARBINARY(36) NULL,
    name VARCHAR(64) CHARACTER SET utf8mb4 NOT NULL DEFAULT '',
    platform VARCHAR(24) CHARACTER SET utf8mb4 NOT NULL DEFAULT '',
    app_version VARCHAR(32) CHARACTER SET utf8mb4 NOT NULL DEFAULT '',
    created_at INT UNSIGNED NOT NULL,
    last_seen INT UNSIGNED NOT NULL,
    expires_at INT UNSIGNED NOT NULL,
    ended_at INT UNSIGNED NULL,
    revoked_at INT UNSIGNED NULL,
    removed_at INT UNSIGNED NULL,
    visible_device VARBINARY(36) AS (IF(removed_at IS NULL, device, NULL)) STORED,
    UNIQUE KEY (token_hash),
    UNIQUE KEY (uid, visible_device),
    KEY (uid, generation)
) ENGINE=InnoDB");
$finish = true;
