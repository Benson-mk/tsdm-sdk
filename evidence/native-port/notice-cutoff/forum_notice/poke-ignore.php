<?php

namespace ForumNotice;

if (!defined('IN_DISCUZ')) {
    http_response_code(404);
    exit;
}

require_once __DIR__.'/storage.php';

function ignorePokes(int $owner, int $sender): void {
    withMemberLock($owner, static function ($db, $members, $notices) use ($owner, $sender) {
        $pending = \DB::table('home_poke');
        if (!preg_match('/\A[[:alnum:]_]+\z/', $pending)) {
            throw new \RuntimeException('Unsupported pending Poke table name');
        }
        // Hold the pending table metadata through qualification and the writes.
        statement($db, "SELECT uid FROM `$pending` LIMIT 0");
        $engine = statement($db, 'SELECT ENGINE FROM information_schema.TABLES
            WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?', [$pending])->fetch_row();
        if (($engine[0] ?? null) !== 'InnoDB') {
            throw new \RuntimeException('Pending Pokes must use InnoDB');
        }
        if ($sender !== 0) {
            statement($db, "DELETE FROM `$pending` WHERE uid = ? AND fromuid = ?", [$owner, $sender]);
        } else {
            statement($db, "DELETE FROM `$pending` WHERE uid = ?", [$owner]);
        }
        // Ignore All clears the entire inbox, but stock notice scope is author zero.
        statement($db, "DELETE FROM `$notices` WHERE uid = ? AND type = 'poke' AND authorid = ?", [$owner, $sender]);
    });
}
