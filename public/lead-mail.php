<?php
/**
 * Копия заявки с сайта на почту (issue #1045).
 *
 * telegram-notify.php по умолчанию шлёт заявку только в Telegram. Для
 * источников из lead_mail_sources() (форма «Корпоративным клиентам и
 * партнёрам») заявка дублируется письмом — чтобы корпоративный запрос не
 * зависел от одного канала.
 *
 * Адрес получателя — LEAD_MAIL_TO (telegram-config.php или окружение),
 * по умолчанию abc@integram.io — контакт оператора из реквизитов сайта.
 * Отправка — через intake_mail_send() (MIME-тема, фолд строк под лимит exim).
 */

if (!function_exists('lead_mail_send')) {
    require_once __DIR__ . '/intake-shared.php';
    require_once __DIR__ . '/intake-mail.php';

    /** Источники, заявки которых дублируются письмом. */
    function lead_mail_sources(): array {
        return ['corporate'];
    }

    function lead_mail_to(): string {
        return trim((string) intake_config('LEAD_MAIL_TO', 'abc@integram.io'));
    }

    /**
     * Тема и тело письма. $fields — [подпись => значение], пустые пропускаются.
     * @return array{subject:string, body:string}
     */
    function lead_mail_build(string $sourceLabel, array $fields): array {
        $lines = ['Новая заявка с сайта', ''];
        if ($sourceLabel !== '') $lines[] = 'Источник: ' . $sourceLabel;
        foreach ($fields as $label => $value) {
            $value = trim((string) $value);
            if ($value === '') continue;
            $lines[] = strpos($value, "\n") !== false
                ? $label . ":\n" . $value
                : $label . ': ' . $value;
        }
        $lines[] = '';
        $lines[] = 'Отправлено: ' . date('d.m.Y H:i');
        $subject = 'Заявка: ' . ($sourceLabel !== '' ? $sourceLabel : 'сайт');
        return ['subject' => $subject, 'body' => implode("\n", $lines)];
    }

    /**
     * Отправить копию заявки. Reply-To — контакт посетителя, если это email:
     * «Ответить» в почте сразу пишет клиенту.
     */
    function lead_mail_send(string $sourceLabel, array $fields, string $contact = '', ?callable $mailer = null): bool {
        $to = lead_mail_to();
        if (!intake_is_email($to)) {
            error_log('lead-mail: LEAD_MAIL_TO is not an email, mail skipped');
            return false;
        }
        $mail = lead_mail_build($sourceLabel, $fields);
        $opts = [];
        // Bcc-копия контура (INTAKE_MAIL_BCC) на тот же адрес — второе письмо в тот же ящик.
        if (strcasecmp(trim((string) intake_config('INTAKE_MAIL_BCC', '')), $to) === 0) {
            $opts['bcc'] = '';
        }
        $contact = trim($contact);
        if ($contact !== '' && intake_is_email($contact)) {
            $opts['reply_to'] = $contact;
        }
        $ok = intake_mail_send($to, $mail['subject'], $mail['body'], $opts, $mailer);
        if (!$ok) {
            error_log('lead-mail: not sent (' . $sourceLabel . ')');
        }
        return $ok;
    }
}
