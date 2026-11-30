<?php
// Сценарий для tests/issue-1045-corporate.test.mjs: письмо-копия заявки через подменённый mailer.
require __DIR__ . '/../../public/lead-mail.php';
$sent = [];
$mailer = function ($to, $subject, $body, $headers, $params) use (&$sent) {
    $sent[] = compact('to', 'subject', 'body', 'headers');
    return true;
};
$ok1 = lead_mail_send('Корпоративным клиентам и партнёрам: вечные лицензии', [
    'Имя' => 'Анна', 'Компания' => 'ООО Ромашка', 'Контакт' => 'anna@example.com',
    'Телефон' => '', 'Задача' => "10 серверов\nзакрытый контур",
], 'anna@example.com', $mailer);
$ok2 = lead_mail_send('Корпоративным клиентам и партнёрам: вечные лицензии', [
    'Контакт' => '@anna_tg',
], '@anna_tg', $mailer);
// Bcc на тот же адрес, что и получатель, — копии нет; на другой — есть.
putenv('INTAKE_MAIL_BCC=SALES@example.org');
$ok3 = lead_mail_send('x', ['Контакт' => 'a@b.cd'], '', $mailer);
putenv('INTAKE_MAIL_BCC=boss@example.org');
$ok4 = lead_mail_send('x', ['Контакт' => 'a@b.cd'], '', $mailer);
putenv('INTAKE_MAIL_BCC');
echo json_encode(['ok' => [$ok1, $ok2], 'sent' => $sent, 'sources' => lead_mail_sources()], JSON_UNESCAPED_UNICODE);
