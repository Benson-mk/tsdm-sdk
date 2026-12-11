<?php

namespace ForumNotice;

if (!defined('IN_DISCUZ')) {
    http_response_code(404);
    exit;
}

function statement(\mysqli $db, string $sql, array $params = []): \mysqli_result|true {
    $result = $db->execute_query($sql, $params);
    if ($result === false) {
        throw new \RuntimeException('Forum notice storage statement failed');
    }
    return $result;
}

function primaryNoticeStorage(): ?array {
    // Use this one connection directly so a transaction cannot cross database
    // mappings or retry individual statements on a replacement connection.
    $driver = \DB::object();
    if (get_class($driver) !== 'db_driver_mysqli' || $driver->map
        || !preg_match('/\A[[:alnum:]_]*\z/', $driver->tablepre)
        || !(($driver->link[1] ?? null) instanceof \mysqli) || !method_exists(\mysqli::class, 'execute_query')) {
        return null;
    }
    $prefix = $driver->tablepre;
    return [$driver->link[1], $prefix.'common_member', $prefix.'home_notification', $prefix.'common_member_newprompt'];
}

function readPromptProjection(int $uid): ?array {
    $storage = primaryNoticeStorage();
    if ($storage === null) {
        return null;
    }
    [$db, $members, , $promptTable] = $storage;
    $row = statement($db, "SELECT member.newprompt, prompt.data FROM `$members` member
        LEFT JOIN `$promptTable` prompt ON prompt.uid = member.uid WHERE member.uid = ?", [$uid])->fetch_assoc();
    if (!$row) {
        throw new \RuntimeException('Forum notice member disappeared');
    }
    $total = (int)$row['newprompt'];
    $counts = $total > 0 && !empty($row['data']) ? \dunserialize($row['data']) : [];
    return [$total, is_array($counts) ? $counts : []];
}

function requireNoticeAutocommit(\mysqli $db): void {
    $state = statement($db, 'SELECT @@autocommit AS autocommit, @@in_transaction AS in_tx')->fetch_assoc();
    if ((int)$state['autocommit'] !== 1 || (int)$state['in_tx'] !== 0) {
        throw new \RuntimeException('Notice storage needs ownership of its transaction');
    }
}

function withMemberLock(int $uid, callable $work): mixed {
    return withMemberLocks([$uid], $work);
}

function withMemberLocks(array $uids, callable $work, bool $requireMember = true): mixed {
    sort($uids, SORT_NUMERIC);
    $storage = primaryNoticeStorage();
    if ($storage === null) {
        throw new \RuntimeException('Unsupported forum notice storage layout');
    }
    [$db, $members, $notices, $categories] = $storage;
    requireNoticeAutocommit($db);
    statement($db, 'SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
    if (!$db->begin_transaction()) {
        throw new \RuntimeException('Forum notice transaction could not start');
    }
    try {
        // Hold table metadata through the engine qualification and the writes.
        foreach ([$members, $notices, $categories] as $table) {
            statement($db, "SELECT uid FROM `$table` LIMIT 0");
        }
        $engines = statement($db, 'SELECT ENGINE FROM information_schema.TABLES
            WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME IN (?, ?, ?)', [$members, $notices, $categories])->fetch_all(MYSQLI_NUM);
        if ($engines !== [['InnoDB'], ['InnoDB'], ['InnoDB']]) {
            throw new \RuntimeException('Forum notice tables must all use InnoDB');
        }
        // Acquire every recipient in UID order before touching notice rows.
        foreach ($uids as $uid) {
            $owner = statement($db, "SELECT uid FROM `$members` WHERE uid = ? FOR UPDATE", [$uid])->fetch_row();
            if (!$owner && $requireMember) {
                throw new \RuntimeException('Forum notice member disappeared');
            }
        }
        $result = $work($db, $members, $notices, $categories);
        if (!$db->commit()) {
            throw new \RuntimeException('Forum notice commit could not be confirmed');
        }
        return $result;
    } catch (\Throwable $failure) {
        $db->rollback();
        throw $failure;
    }
}

function invalidatePrompt(int $uid): void {
    \table_common_member::t()->clear_cache($uid);
    \table_common_member_newprompt::t()->clear_cache($uid);
}

function clearUnreadAtCutoff(int $uid, int $cutoff): string {
    $cleared = withMemberLock($uid, static function ($db, $members, $notices, $categories) use ($uid, $cutoff) {
        $unread = statement($db, "SELECT dateline FROM `$notices` FORCE INDEX (`uid`)
            WHERE uid = ? AND `new` = 1 FOR UPDATE", [$uid]);
        while ($row = $unread->fetch_row()) {
            if ((int)$row[0] >= $cutoff) {
                return false;
            }
        }
        statement($db, "UPDATE `$notices` SET `new` = 0, from_num = 0 WHERE uid = ? AND `new` = 1", [$uid]);
        statement($db, "DELETE FROM `$categories` WHERE uid = ?", [$uid]);
        statement($db, "UPDATE `$members` SET newprompt = 0 WHERE uid = ?", [$uid]);
        return true;
    });
    if (!$cleared) {
        return 'newer-unread';
    }
    invalidatePrompt($uid);
    return 'cleared';
}

function publishNotice(int $uid, array $notice, string $bucket, int $increment): bool {
    $newUnread = withMemberLock($uid, static function ($db, $members, $notices, $categories) use ($uid, $notice, $bucket, $increment) {
        $previous = null;
        if ($notice['from_id'] && $notice['from_idtype']) {
            $previous = statement($db, "SELECT id, `new`, from_num FROM `$notices`
                WHERE from_id = ? AND from_idtype = ? AND uid = ? LIMIT 1 FOR UPDATE",
                [$notice['from_id'], $notice['from_idtype'], $uid])->fetch_assoc();
        }
        $count = (int)($previous['from_num'] ?? 0) + $increment;
        $values = [$uid, $notice['type'], $notice['authorid'], $notice['author'], $notice['note'], $notice['dateline'],
            $notice['from_id'], $notice['from_idtype'], $count, $notice['category']];
        $fields = 'uid=?, `type`=?, `new`=1, authorid=?, author=?, note=?, dateline=?, from_id=?, from_idtype=?, from_num=?, category=?';
        if ($previous) {
            statement($db, "UPDATE `$notices` SET $fields WHERE id = CAST(? AS UNSIGNED) AND uid = ?", [...$values, (string)$previous['id'], $uid]);
        } else {
            statement($db, "INSERT INTO `$notices` SET $fields", $values);
        }
        if (!empty($previous['new'])) {
            return false;
        }
        $raw = statement($db, "SELECT data FROM `$categories` WHERE uid = ? FOR UPDATE", [$uid])->fetch_row();
        $counts = $raw ? unserialize($raw[0], ['allowed_classes' => false]) : [];
        if (!is_array($counts)) {
            throw new \RuntimeException('Forum notice projection is malformed');
        }
        $counts[$bucket] = (int)($counts[$bucket] ?? 0) + 1;
        statement($db, "UPDATE `$members` SET newprompt = newprompt + 1 WHERE uid = ?", [$uid]);
        $data = serialize($counts);
        statement($db, "INSERT INTO `$categories` (uid, data) VALUES (?, ?) ON DUPLICATE KEY UPDATE data = ?", [$uid, $data, $data]);
        return true;
    });
    if ($newUnread) {
        invalidatePrompt($uid);
    }
    return $newUnread;
}

function publishDirectNotices(array $notices): void {
    if (!$notices) {
        return;
    }
    $uids = array_values(array_unique(array_map('intval', array_column($notices, 'uid'))));
    withMemberLocks($uids, static function ($db, $members, $table) use ($uids, $notices) {
        foreach ($notices as $notice) {
            statement($db, "INSERT INTO `$table` (uid, `type`, `new`, authorid, author, note, category, dateline)
                VALUES (?, ?, 1, ?, ?, ?, ?, ?)", [$notice['uid'], $notice['type'], $notice['authorid'],
                $notice['author'], $notice['note'], $notice['category'], $notice['dateline']]);
        }
        // Stock direct inserts increment the total and omit the category map.
        foreach ($uids as $uid) {
            statement($db, "UPDATE `$members` SET newprompt = newprompt + 1 WHERE uid = ?", [$uid]);
        }
    });
    foreach ($uids as $uid) {
        invalidatePrompt($uid);
    }
}
