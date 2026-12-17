<?php
/**
 * Подтверждение почты за шаблон (bl#1187). Ссылка из письма tpl-lib.php:
 * tpl-confirm.php?l=<id «Лида»>&m=<0|1 согласие на рассылку>&s=<подпись>.
 *
 * GET только показывает кнопку «Скачать шаблон»; подтверждает POST. Почтовые
 * сканеры открывают ссылки сами, и «подтверждение» по GET означало бы
 * согласие на рассылку, которого человек не давал.
 */

require_once __DIR__ . '/tpl-lib.php';

$id  = (int) ($_REQUEST['l'] ?? 0);
$m   = ($_REQUEST['m'] ?? '0') === '1';
$sig = (string) ($_REQUEST['s'] ?? '');

if ($id <= 0 || !tpl_check('c:' . $id . ':' . ($m ? '1' : '0'), $sig)) {
    tpl_page(400, 'Ссылка не работает', '<p>Ссылка повреждена или неполная. Откройте её из письма целиком или запросите шаблон ещё раз на <a href="https://excel-to-app.ru/">excel-to-app.ru</a>.</p>');
}

if (($_SERVER['REQUEST_METHOD'] ?? 'GET') !== 'POST') {
    $q = htmlspecialchars('l=' . $id . '&m=' . ($m ? '1' : '0') . '&s=' . $sig);
    tpl_page(200, 'Подтвердите почту', '<p>Нажмите кнопку — адрес подтвердится, и шаблон скачается.</p>'
        . '<form method="post" action="tpl-confirm.php?' . $q . '"><button class="btn" type="submit">Скачать шаблон</button></form>');
}

$result = tpl_lead_confirm($id, $m);
if ($result['status'] === 'not_found') {
    tpl_page(404, 'Заявка не найдена', '<p>Запросите шаблон ещё раз на <a href="https://excel-to-app.ru/">excel-to-app.ru</a>.</p>');
}
if ($result['status'] !== 'ok') {
    tpl_page(503, 'Не получилось', '<p>Сервис на минуту недоступен. Обновите страницу чуть позже — ссылка из письма продолжит работать.</p>');
}

$tpl  = $result['tpl'];
$file = htmlspecialchars(tpl_site_url() . $tpl['xlsx']);
$more = $result['lead']['consent'] !== '' && $result['lead']['unsub'] === ''
    ? '<p>Через пару дней пришлём письмо с советами по шаблону, ещё через три — как сделать из него приложение. Отписаться можно по ссылке в любом письме.</p>'
    : '';
tpl_page(200, 'Почта подтверждена', '<p>Шаблон «' . htmlspecialchars($tpl['name']) . '» скачивается. Не началось — <a href="' . $file . '" download>скачайте по ссылке</a>.</p>'
    . '<p><a class="btn" href="' . htmlspecialchars($tpl['demo']) . '" target="_blank" rel="noopener">Открыть онлайн-версию</a></p>'
    . $more
    . '<script>setTimeout(function(){location.href=' . json_encode(tpl_site_url() . $tpl['xlsx']) . '},600)</script>');
