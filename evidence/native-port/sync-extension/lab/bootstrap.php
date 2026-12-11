<?php

// This fixture supplies synthetic sessions and uses Discuz's formhash and submitcheck.
const IN_DISCUZ = true;
const CURMODULE = 'forum_sync';

require '/discuz/source/function/function_core.php';
require '/discuz/source/class/helper/helper_form.php';

$_G = [
    'timestamp' => time(),
    'uid' => 0,
    'username' => '',
    'authkey' => 'disposable-local-forum-sync-lab',
    'group' => ['seccode' => false],
    'config' => ['db' => [1 => [
        'dbhost' => 'database',
        'dbport' => 3306,
        'dbuser' => 'forum_sync_lab',
        'dbpw' => 'local-forum-sync-lab',
        'dbname' => 'forum_sync_lab',
        'tablepre' => 'pre_',
    ]]],
];
