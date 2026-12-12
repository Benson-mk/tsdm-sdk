<?php
if (PHP_SAPI !== 'cli') exit(1);
$request = json_decode(stream_get_contents(STDIN), true, 512, JSON_THROW_ON_ERROR);
if (!str_starts_with($request['path'], '/') || str_starts_with($request['path'], '//')) exit(2);
$headers = ['X-Forwarded-Proto: https'];
foreach ($request['headers'] as $name => $value) {
    if (strpbrk($name.$value, "\r\n") !== false) exit(3);
    $headers[] = "$name: $value";
}
$context = stream_context_create(['http' => ['method' => $request['method'], 'header' => $headers,
    'content' => $request['body'] ?? '', 'timeout' => 28, 'follow_location' => 0, 'ignore_errors' => true]]);
$body = file_get_contents('http://127.0.0.1:8080'.$request['path'], false, $context);
if ($body === false) exit(4);
$reply = $http_response_header;
echo json_encode(['status' => (int)explode(' ', array_shift($reply))[1], 'headers' => $reply, 'body' => $body], JSON_THROW_ON_ERROR | JSON_INVALID_UTF8_SUBSTITUTE);
