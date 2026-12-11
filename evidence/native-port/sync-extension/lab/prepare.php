<?php

if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}
require __DIR__.'/bootstrap.php';
require '/forum_sync/install.php';
[$db, $table] = \ForumSync\primary();
$stmt = $db->prepare("INSERT INTO $table (uid, revision, document) VALUES (104, 1700000123, ?)");
$legacy = 'imported résumé 文書';
$stmt->bind_param('s', $legacy);
if (!$stmt->execute()) {
    throw new RuntimeException('Could not seed the migrated fixture');
}
