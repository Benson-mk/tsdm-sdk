<?php

namespace ForumNotice;

if (!defined('IN_DISCUZ')) {
    http_response_code(404);
    exit;
}

require_once __DIR__.'/storage.php';

function openNoticePage(int $uid, int $adminId, array $structure, array $input, int $start, int $limit): array {
    $page = withMemberLock($uid, static function ($db, $members, $notices, $categories) use ($uid, $adminId, $structure, $input, $start, $limit) {
        $member = statement($db, "SELECT newprompt FROM `$members` WHERE uid = ? FOR UPDATE", [$uid])->fetch_assoc();
        $total = (int)$member['newprompt'];
        $map = [];
        if ($total) {
            $raw = statement($db, "SELECT data FROM `$categories` WHERE uid = ? FOR UPDATE", [$uid])->fetch_row();
            $decoded = $raw ? \dunserialize($raw[0]) : [];
            $map = is_array($decoded) ? $decoded : [];
        }
        $rollup = \helper_notification::get_categorynum($map);
        if (empty($rollup['manage']) && !in_array($adminId, [1, 2, 3], true)) {
            unset($structure['manage']);
        }
        $wantedView = $input['view'] ?? '';
        $view = is_string($wantedView) && $wantedView && isset($structure[$wantedView]) ? $wantedView : 'all';
        $type = $category = '';
        if (isset($structure[$view])) {
            if (in_array($view, ['mypost', 'interactive'], true)) {
                $offered = $structure[$view];
                $wantedType = $input['type'] ?? '';
                $type = $offered[0];
                foreach ($offered as $offeredType) {
                    if (!empty($map[$offeredType])) {
                        $type = $offeredType;
                        break;
                    }
                }
                if (in_array($wantedType, $offered, true)) {
                    $type = trim($wantedType);
                }
            } else {
                $category = $view;
            }
        }

        // The stock Ignore All control clears rows before preparing the page,
        // even when a category is present in the request.
        $mark = "UPDATE `$notices` SET `new` = 0, from_num = 0 WHERE `new` = 1 AND ";
        if (!empty($input['ignore'])) {
            statement($db, $mark.'uid = ?', [$uid]);
        }
        $where = 'uid = ?';
        $params = [$uid];
        if ($type) {
            $where .= ' AND `type` = ?';
            $params[] = $type;
        } elseif ($category !== '') {
            $where .= ' AND category = ?';
            $params[] = match ($category) {
                'mypost' => 1, 'interactive' => 2, 'system' => 3, 'manage' => 4, default => 0,
            };
        }
        $count = (int)statement($db, "SELECT COUNT(*) FROM `$notices` WHERE $where FOR UPDATE", $params)->fetch_row()[0];
        $pageParams = $params;
        // X5 counts custom follow categories with the default category code,
        // while its page fetch uses the respective follow code.
        if (in_array($category, ['follow', 'follower'], true)) {
            $pageParams[1] = $category === 'follow' ? 5 : 6;
        }
        $rows = $count ? statement($db, "SELECT * FROM `$notices` WHERE $where ORDER BY dateline DESC LIMIT ? OFFSET ? FOR UPDATE",
            [...$pageParams, $limit, $start])->fetch_all(MYSQLI_ASSOC) : [];
        foreach ($rows as $row) {
            if ($row['new']) {
                statement($db, $mark.$where, $params);
                break;
            }
        }

        $bucket = $type ?: $category;
        $newTotal = null;
        if ($map) {
            $remaining = $bucket ? $map : [];
            $hadBucket = !empty($remaining[$bucket]);
            if ($hadBucket) {
                unset($remaining[$bucket]);
            }
            $sum = array_sum($remaining);
            if (!$sum) {
                statement($db, "DELETE FROM `$categories` WHERE uid = ?", [$uid]);
                $newTotal = 0;
            } elseif ($hadBucket) {
                statement($db, "UPDATE `$categories` SET data = ? WHERE uid = ?", [serialize($remaining), $uid]);
                $newTotal = $sum;
            }
        }
        // Preserve the stock fallback for an empty pre-clear display rollup.
        if ($total && array_sum($rollup) == 0) {
            $newTotal = 0;
        }
        if ($newTotal !== null) {
            statement($db, "UPDATE `$members` SET newprompt = ? WHERE uid = ?", [$newTotal, $uid]);
        }
        // The native page renders the observed rows and badges from before its
        // read effect. A subsequent request sees the committed projections.
        return compact('view', 'type', 'category', 'structure', 'total', 'map', 'rollup', 'count', 'rows', 'newTotal');
    });
    if ($page['newTotal'] !== null) {
        invalidatePrompt($uid);
    }
    return $page;
}
