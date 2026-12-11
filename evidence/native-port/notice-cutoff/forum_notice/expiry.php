<?php

namespace ForumNotice;

if (!defined('IN_DISCUZ')) {
    http_response_code(404);
    exit;
}

require_once __DIR__.'/storage.php';

function expireNotices(int $clock): void {
    $storage = primaryNoticeStorage();
    if ($storage === null) {
        throw new \RuntimeException('Unsupported forum notice storage layout');
    }
    [$db, , $notices] = $storage;
    requireNoticeAutocommit($db);
    $read = $clock - 2 * 86400;
    $unread = $clock - 30 * 86400;
    $due = '((`new` = 0 AND dateline < ?) OR (`new` = 1 AND dateline < ?))';

    // Discover in UID order without locking the notice rows. Under the
    // recipient lock, DELETE checks the current flag and timestamp again.
    $lastUid = -1;
    do {
        $recipients = statement($db, "SELECT DISTINCT uid FROM `$notices` FORCE INDEX (`uid`)
            WHERE uid > ? AND $due ORDER BY uid LIMIT 128", [$lastUid, $read, $unread])->fetch_all(MYSQLI_NUM);
        foreach ($recipients as [$uid]) {
            $lastUid = (int)$uid;
            // Old notices can outlive a member row. The same primary lookup
            // locks its gap when absent, leaving the stock expiry eligible.
            withMemberLocks([$lastUid], static function ($db, $members, $notices) use ($lastUid, $due, $read, $unread) {
                statement($db, "DELETE notice FROM `$notices` AS notice FORCE INDEX (`uid`) WHERE notice.uid = ? AND $due", [$lastUid, $read, $unread]);
            }, requireMember: false);
        }
    } while (count($recipients) === 128);
}
