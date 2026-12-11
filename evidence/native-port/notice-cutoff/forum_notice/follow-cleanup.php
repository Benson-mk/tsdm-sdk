<?php

namespace ForumNotice;

if (!defined('IN_DISCUZ')) {
    http_response_code(404);
    exit;
}

require_once __DIR__.'/storage.php';

function clearFollowNotices(int $uid, string $type): array {
    $followerIds = withMemberLock($uid, static function ($db, $members, $notices, $categories) use ($uid, $type): ?array {
        // Stock loads the badge map only when the member has a nonzero total.
        $raw = statement($db, "SELECT prompt.data FROM `$members` member
            INNER JOIN `$categories` prompt ON prompt.uid = member.uid
            WHERE member.uid = ? AND member.newprompt <> 0 FOR UPDATE", [$uid])->fetch_row();
        $map = $raw ? \dunserialize($raw[0]) : [];
        if (!is_array($map) || empty($map[$type])) {
            return null;
        }

        $followerIds = [];
        if ($type === 'follower') {
            // The stock highlight uses the newest matching rows of either read state.
            $limit = \DB::limit(0, $map[$type]);
            $rows = statement($db, "SELECT from_id FROM `$notices` WHERE uid = ? AND `type` = ?
                ORDER BY dateline DESC$limit FOR UPDATE", [$uid, $type]);
            $followerIds = array_column($rows->fetch_all(MYSQLI_ASSOC), 'from_id');
        }
        statement($db, "DELETE FROM `$notices` WHERE uid = ? AND `type` = ?", [$uid, $type]);
        unset($map[$type]);
        $total = array_sum($map);
        if ($total) {
            statement($db, "UPDATE `$categories` SET data = ? WHERE uid = ?", [serialize($map), $uid]);
        } else {
            statement($db, "DELETE FROM `$categories` WHERE uid = ?", [$uid]);
        }
        statement($db, "UPDATE `$members` SET newprompt = ? WHERE uid = ?", [$total, $uid]);
        return $followerIds;
    });
    if ($followerIds !== null) {
        invalidatePrompt($uid);
    }
    return $followerIds ?? [];
}
