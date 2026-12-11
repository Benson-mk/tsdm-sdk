<?php

if (!defined('IN_DISCUZ')) {
    exit('Access denied');
}
require_once __DIR__.'/storage.php';

[$db, $table] = \ForumSync\primary();
if (!$db->query("CREATE TABLE IF NOT EXISTS $table (
    uid MEDIUMINT UNSIGNED NOT NULL,
    revision BIGINT UNSIGNED NOT NULL,
    document MEDIUMBLOB NULL,
    PRIMARY KEY (uid),
    CHECK (revision BETWEEN 1 AND 9007199254740991)
) ENGINE=InnoDB")) {
    throw new RuntimeException('Could not install the forum sync table');
}
$schema = $db->query("SHOW CREATE TABLE $table");
$ddl = $schema ? $schema->fetch_row()[1] : '';
$indices = $db->query("SHOW INDEX FROM $table");
$index = $indices ? $indices->fetch_assoc() : null;
if (!str_contains($ddl, 'ENGINE=InnoDB')
    || !preg_match('/`uid` mediumint(?:\([0-9]+\))? unsigned NOT NULL/i', $ddl)
    || !preg_match('/`revision` bigint(?:\([0-9]+\))? unsigned NOT NULL/i', $ddl)
    || !preg_match('/`document` mediumblob(?: DEFAULT NULL)?[,\n]/i', $ddl)
    || !$index || $index['Key_name'] !== 'PRIMARY' || $index['Column_name'] !== 'uid'
    || $indices->num_rows !== 1) {
    throw new RuntimeException('Incompatible forum sync table');
}
$finish = true;
