<?php
/**
 * Отписка от писем по шаблону (bl#1187): tpl-unsub.php?l=<id «Лида»>&s=<подпись>.
 *
 * GET — страница с кнопкой (сканер почты не отпишет человека сам), POST —
 * отписка. POST без кнопки — это One-Click из заголовка List-Unsubscribe-Post
 * (RFC 8058): почтовый клиент шлёт его по кнопке «Отписаться» в интерфейсе.
 */

require_once __DIR__ . '/tpl-lib.php';

$id  = (int) ($_REQUEST['l'] ?? 0);
$sig = (string) ($_REQUEST['s'] ?? '');

if ($id <= 0 || !tpl_check('u:' . $id, $sig)) {
    tpl_page(400, 'Ссылка не работает', '<p>Ссылка повреждена или неполная. Откройте её из письма целиком или ответьте на письмо словом «отписка».</p>');
}

if (($_SERVER['REQUEST_METHOD'] ?? 'GET') !== 'POST') {
    $q = htmlspecialchars('l=' . $id . '&s=' . $sig);
    tpl_page(200, 'Отписаться от писем', '<p>Больше не присылать писем по шаблону?</p>'
        . '<form method="post" action="tpl-unsub.php?' . $q . '"><button class="btn" type="submit">Отписаться</button></form>');
}

$status = tpl_lead_unsubscribe($id);
if ($status === 'unavailable') {
    tpl_page(503, 'Не получилось', '<p>Сервис на минуту недоступен. Повторите чуть позже или ответьте на письмо словом «отписка».</p>');
}
// not_found — строки нет, писать некому: для человека это тоже «отписан».
tpl_page(200, 'Вы отписаны', '<p>Писем по шаблону больше не будет.</p>');
