<?php

if (PHP_SAPI !== 'cli' || getcwd() !== '/forum' || !is_file('/forum/data/install.lock')) exit(1);
const CURSCRIPT = 'fixture';
const APPTYPEID = 127;
define('SPACE_ALBUM_OPERATION', $_SERVER['argv'][1] ?? '');
$_SERVER['REQUEST_METHOD'] = 'GET';
$_SERVER['REQUEST_URI'] = '/';
$_SERVER['HTTP_HOST'] = '127.0.0.1';
$_SERVER['REMOTE_ADDR'] = '127.0.0.1';
require '/forum/source/class/class_core.php';
set_exception_handler(static function (Throwable $failure): never {
    fwrite(STDERR, get_class($failure).' '.$failure->getCode().' '.$failure->getMessage().PHP_EOL);
    exit(1);
});
$app = C::app();
$app->init_user = $app->init_session = $app->init_cron = false;
$app->init();

if (SPACE_ALBUM_OPERATION === 'setup') {
    require_once libfile('function/cache');
    table_common_setting::t()->update_batch(['albumstatus' => 1, 'homepagestyle' => 0]);
    updatecache('setting');
    $album = static function (string $name, int $count, int $privacy, int $age): string {
        return (string)DB::insert('home_album', ['uid' => 1, 'username' => 'labfounder', 'albumname' => $name,
            'picnum' => $count, 'friend' => $privacy, 'updatetime' => TIMESTAMP - $age,
            'dateline' => TIMESTAMP - $age, 'target_ids' => '', 'depict' => '', 'favtimes' => 0, 'sharetimes' => 0], true);
    };
    $picture = static function (string $albumId, string $title): string {
        return (string)DB::insert('home_pic', ['uid' => 1, 'username' => 'labfounder', 'albumid' => $albumId,
            'title' => $title, 'filename' => 'stock-album.png', 'filepath' => 'stock-album.png',
            'type' => 'image/png', 'size' => 68, 'dateline' => TIMESTAMP - 10], true);
    };
    $publicAlbum = $album('Visible stock album', 1, 0, 3);
    $emptyAlbum = $album('Empty stock album', 0, 0, 2);
    $privateAlbum = $album('Private stock album', 1, 3, 1);
    $publicPicture = $picture($publicAlbum, 'Disposable public picture');
    $privatePicture = $picture($privateAlbum, 'Disposable private picture');
    echo json_encode(compact('publicAlbum', 'emptyAlbum', 'privateAlbum', 'publicPicture', 'privatePicture'), JSON_THROW_ON_ERROR);
} elseif (SPACE_ALBUM_OPERATION === 'state') {
    $ids = static function (array $rows, string $key): array {
        return array_map(static fn ($row) => (string)$row[$key], $rows);
    };
    echo json_encode([
        'albums' => $ids(DB::fetch_all('SELECT albumid FROM %t ORDER BY albumid', ['home_album']), 'albumid'),
        'pictures' => $ids(DB::fetch_all('SELECT picid FROM %t ORDER BY picid', ['home_pic']), 'picid'),
    ], JSON_THROW_ON_ERROR);
} else {
    exit(1);
}
