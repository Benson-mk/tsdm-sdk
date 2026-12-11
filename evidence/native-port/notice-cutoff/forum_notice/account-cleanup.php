<?php

namespace ForumNotice;

if (!defined('IN_DISCUZ')) {
    http_response_code(404);
    exit;
}

require_once __DIR__.'/storage.php';

final class NoticeCleanupScopeChanged extends \RuntimeException {}

function deleteMemberNotices(array $subjects): void {
    $storage = primaryNoticeStorage();
    if ($storage === null) {
        throw new \RuntimeException('Unsupported forum notice storage layout');
    }
    [$db, , $notices] = $storage;
    requireNoticeAutocommit($db);
    $subjects = array_values(array_unique(array_map('intval', $subjects ?: [0])));
    $subjectSlots = implode(',', array_fill(0, count($subjects), '?'));
    $affected = "(uid IN ($subjectSlots) OR authorid IN ($subjectSlots))";
    $values = [...$subjects, ...$subjects];

    for ($attempt = 0; $attempt < 3; $attempt++) {
        $found = statement($db, "SELECT DISTINCT uid FROM `$notices` WHERE $affected", $values)->fetch_all(MYSQLI_NUM);
        $owners = array_values(array_unique([...$subjects, ...array_map('intval', array_column($found, 0))]));
        try {
            withMemberLocks($owners, static function ($db, $members, $notices) use ($owners, $affected, $values) {
                // Revalidate against current rows. REPEATABLE READ next-key locks
                // retain the predicate through the delete, including new rows.
                $ownerSlots = implode(',', array_fill(0, count($owners), '?'));
                $uncovered = statement($db, "SELECT uid FROM `$notices` FORCE INDEX (PRIMARY)
                    WHERE $affected AND uid NOT IN ($ownerSlots) LIMIT 1 FOR UPDATE", [...$values, ...$owners]);
                if ($uncovered->fetch_row()) {
                    throw new NoticeCleanupScopeChanged();
                }
                statement($db, "DELETE FROM `$notices` WHERE $affected", $values);
            }, requireMember: false);
            return;
        } catch (NoticeCleanupScopeChanged) {
            // Rediscover only after the unlocked recipient check rolls back.
        }
    }
    throw new \RuntimeException('Notice cleanup recipient set changed repeatedly');
}
