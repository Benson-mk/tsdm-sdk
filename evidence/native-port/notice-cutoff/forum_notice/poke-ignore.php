<?php

namespace ForumNotice;

if (!defined('IN_DISCUZ')) {
    http_response_code(404);
    exit;
}

require_once __DIR__.'/poke-pending.php';

function ignorePokes(int $owner, int $sender): void {
    withMemberLock($owner, static function ($db, $members, $notices) use ($owner, $sender) {
        deletePendingPokes($db, $owner, $sender);
        // Ignore All clears the entire inbox, but stock notice scope is author zero.
        statement($db, "DELETE FROM `$notices` WHERE uid = ? AND type = 'poke' AND authorid = ?", [$owner, $sender]);
    });
}
