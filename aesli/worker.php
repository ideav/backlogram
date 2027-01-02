<?php
declare(strict_types=1);
if (PHP_SAPI !== 'cli') exit;
require_once __DIR__ . '/queue.php';
umask(0077);
$lock = fopen(FORMULA_QUEUE_DIR . '/worker.lock', 'c');
if (!$lock || !flock($lock, LOCK_EX | LOCK_NB)) exit(1);
$db = formulaQueue();
$cleanup = 0;
while (true) {
    if (time() >= $cleanup) {
        expireFormulas($db);
        $cleanup = time() + 30;
    }
    if (!nextFormula($db)) usleep(500000);
}
