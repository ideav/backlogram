<?php
/**
 * Крон цепочки писем по шаблону (bl#1187): письма на +2 и +5 дней после
 * подтверждения почты тем, кто дал согласие на рассылку и не отписался.
 * Состояние — в «Лиде» (tpl-lib.php), своих файлов у крона нет, кроме замка.
 *
 * Только CLI; строка крона (раз в 15 минут):
 *   «*&#47;15 * * * * php /path/to/excel-to-app.ru/tpl-drip.php»
 */

if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}
// Как в order-deliver.php: CLI кладёт в DOCUMENT_ROOT пустую строку.
if (empty($_SERVER['DOCUMENT_ROOT'])) {
    $_SERVER['DOCUMENT_ROOT'] = __DIR__;
}

require_once __DIR__ . '/tpl-lib.php';

// Два крона внахлёст отправили бы одно письмо дважды.
$lock = fopen(sys_get_temp_dir() . '/excel-tpl-drip.lock', 'c');
if ($lock === false || !flock($lock, LOCK_EX | LOCK_NB)) {
    exit(0);
}

if (!tpl_leads_ready()) {
    fwrite(STDERR, "tpl-drip: нет LEADS_TOKEN — цепочка не работает\n");
    exit(1);
}
$stats = tpl_drip_run();
if ($stats === null) {
    fwrite(STDERR, "tpl-drip: API «Лида» недоступен\n");
    exit(1);
}
if ($stats['sent'] || $stats['failed'] || $stats['done']) {
    echo 'tpl-drip: отправлено ' . $stats['sent'] . ', сбоев ' . $stats['failed'] . ', закрыто ' . $stats['done'] . "\n";
}
exit($stats['failed'] ? 1 : 0);
