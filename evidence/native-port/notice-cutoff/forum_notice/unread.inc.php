<?php

namespace ForumNotice;

if (!defined('IN_DISCUZ') || !defined('CURMODULE') || CURMODULE !== 'forum_notice'
    || !\C::app()->quiet_notice_read) {
    http_response_code(404);
    exit;
}

require_once __DIR__.'/authority.php';

$uid = (int)\getglobal('uid');
if ($uid <= 0) {
    reply(401, ['ok' => 0, 'uid' => 0, 'error' => 'login']);
}
$since = $_GET['since'] ?? null;
$before = $_GET['before'] ?? null;
$limit = $_GET['limit'] ?? null;
if (array_diff(array_keys($_GET), ['app', 'id', 'limit', 'before', 'since'])
    || !is_string($limit) || !preg_match('/\A[1-9][0-9]{0,2}\z/', $limit) || (int)$limit > 200
    || ($before === null && (!is_string($since) || !preg_match('/\A(?:0|[1-9][0-9]{0,15})\z/', $since)))
    || ($before !== null && ($since !== null || !is_string($before)
       || !preg_match('/\A([1-9][0-9]{0,9})_([1-9][0-9]{0,19})\z/', $before, $cursor)
       || (strlen($cursor[2]) === 20 && strcmp($cursor[2], '18446744073709551615') > 0)))) {
    reply(400, ['ok' => 0, 'uid' => $uid, 'error' => 'input']);
}

// A window count preserves the count/page snapshot while keeping Discuz query safety on.
// Continuations rank eligible rows first and retain the count when none are eligible.
$bindings = [];
$inPage = '1 AS in_page';
$order = '';
if ($before !== null) {
    $date = (int)$cursor[1];
    $inPage = 'CASE WHEN dateline < %d OR (dateline = %d AND id < CAST(%s AS UNSIGNED)) THEN 1 ELSE 0 END AS in_page';
    $bindings = [$date, $date, $cursor[2]];
    $order = 'in_page DESC, ';
}
array_push($bindings, 'home_notification', $uid, (int)$limit + 1);
try {
    $rows = \DB::fetch_all('SELECT id, `new`, dateline, `type`, authorid, note, COUNT(*) OVER () AS unread, '.$inPage.'
        FROM %t WHERE uid = %d AND `new` = 1 ORDER BY '.$order.'dateline DESC, id DESC LIMIT %d', $bindings);
    $count = (int)($rows[0]['unread'] ?? 0);
    $eligible = array_filter($rows, static fn(array $row): bool => (int)$row['in_page'] === 1);
    $more = count($eligible) > (int)$limit;
    $notices = [];
    foreach (array_slice($eligible, 0, (int)$limit) as $row) {
        $note = \CHARSET === 'utf-8' ? $row['note'] : \diconv($row['note'], \CHARSET, 'UTF-8');
        $notices[] = ['id' => (string)$row['id'], 'new' => (int)$row['new'], 'dateline' => (int)$row['dateline'],
            'type' => $row['type'], 'authorid' => (string)$row['authorid'], 'note' => $note];
    }
    $last = end($notices);
    $key = $before === null ? signingKey() : null;
    $ticket = $key !== null ? acknowledgementTicket($key, $uid, \TIMESTAMP) : null;
    $authority = $ticket === null ? [] : ['ack' => ['ticket' => $ticket, 'formhash' => \formhash()]];
    reply(200, ['ok' => 1, 'type' => 'forum-notice-unread', 'schema' => 1, 'uid' => $uid, 'time' => \TIMESTAMP,
        'counts' => ['notice' => $count], 'notices' => $notices, 'has_more' => (int)$more,
        'next' => $more ? $last['dateline'].'_'.$last['id'] : null] + $authority);
} catch (\Throwable) {
    reply(503, ['ok' => 0, 'uid' => $uid, 'error' => 'storage']);
}
