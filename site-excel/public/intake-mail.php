<?php
/**
 * СГЕНЕРИРОВАННАЯ КОПИЯ public/intake-mail.php — править здесь нельзя.
 *
 * Лендинг excel-to-app.ru живёт в отдельном вебруте, файлов основного сайта
 * в нём нет, а контур подтверждения адреса нужен тот же самый (issue #624).
 * Обновить: `node scripts/sync-excel-intake.mjs`. Расхождение с источником
 * ловит tests/excel-landing-confirm.test.mjs.
 */
/**
 * Почтовый транспорт для эндпоинтов приёма заявок (issue #624).
 *
 * Одна точка отправки на два письма замкнутого контура:
 *   1. письмо-подтверждение (double opt-in) — из excel-to-app.php;
 *   2. письмо «приложение готово» — из excel-to-app-build.php (action=deliver),
 *      по шаблону docs/marketing/email-template-app-ready.md (форма #622:
 *      одна ссылка и доступ администратора, пароли ролей — на info.html).
 *
 * Почему именно так:
 *   - тема MIME-кодируется (=?UTF-8?B?…?=) — иначе кириллица в теме бьётся;
 *   - конверт подписывается `-f welcome@ideav.ru`: у домена ideav.ru настроены
 *     SPF, DKIM и DMARC (проверено 03.10.2026, все три pass), у excel-to-app.ru
 *     и прочих доменов записей нет — от их имени письмо ушло бы в спам;
 *   - тело — text/plain; charset=UTF-8, 8bit: письмо читаемое и без вложений,
 *     HTML-версия тут только добавила бы поводов попасть в спам;
 *   - адрес получателя проверяется до сборки заголовков, а сами заголовки
 *     собираются из значений без CR/LF — заявка приходит из формы, и подставить
 *     через неё «Bcc:» посторонним не должно получиться.
 *
 * Транспорт переключается конфигом INTAKE_MAIL_TRANSPORT:
 *   mail (по умолчанию) — mail() хоста; file — дописать письмо строкой JSON в
 *   INTAKE_MAIL_FILE и ничего не отправлять (сухой прогон и тесты).
 */

if (!defined('INTAKE_MAIL_LOADED')) {
    define('INTAKE_MAIL_LOADED', true);

    // Из всего intake-shared.php здесь нужен только intake_config(). Хост, где
    // остального нет (лендинг excel-to-app.ru: свой вебрут, свой order-config),
    // объявляет intake_config() сам — тогда подгружать нечего.
    if (!function_exists('intake_config')) {
        require_once __DIR__ . '/intake-shared.php';
    }

    /**
     * Контакт из формы — это email?
     *
     * Строго: целиком адрес и ничего кроме. «ivan@mail.ru или @ivan» — не email;
     * такие заявки идут прежним ручным путём, а не в double opt-in, потому что
     * письмо-подтверждение туда всё равно не уйдёт.
     */
    function intake_is_email(string $contact): bool {
        $contact = trim($contact);
        if ($contact === '' || strpbrk($contact, "\r\n") !== false) {
            return false;
        }
        return filter_var($contact, FILTER_VALIDATE_EMAIL) !== false;
    }

    /**
     * Страж битого адреса почты (python2node#1545).
     *
     * «anna@mail.кг» — это «mail.ru», набранный в русской раскладке. filter_var
     * такой адрес не принимает, intake_is_email() отвечает «не email», и заявка
     * молча уходит ручным путём мимо подтверждения, а ответить человеку некуда.
     *
     * Возвращает текст ошибки для формы или null, если контакт не похож на
     * испорченную почту: телефон, «@телеграм», рабочий адрес, «почта или
     * телеграм» через пробел (такие идут ручным путём, как раньше) и адрес на
     * кириллическом домене вроде почта.рф.
     */
    function intake_email_typo(string $contact): ?string {
        $contact = trim($contact);
        $at = strrpos($contact, '@');
        if ($at === false || $at === 0 || preg_match('/\s/u', $contact)
            || intake_is_email($contact)) {
            return null;
        }
        $local  = substr($contact, 0, $at);
        $domain = substr($contact, $at + 1);
        // Настоящий кириллический домен (почта.рф, сайт.рус): filter_var его
        // не знает, а ошибкой это не считаем.
        if (preg_match('/^[\p{Cyrillic}0-9-]+(\.[\p{Cyrillic}0-9-]+)*\.(рф|рус|москва|онлайн|сайт|орг|бел|укр|қаз|срб)$/u',
                mb_strtolower($domain, 'UTF-8'))) {
            return null;
        }
        if (preg_match('/\p{Cyrillic}/u', $domain)) {
            // Буквы русской раскладки → клавиши той же позиции в латинской.
            $map = [
                'й' => 'q', 'ц' => 'w', 'у' => 'e', 'к' => 'r', 'е' => 't', 'н' => 'y',
                'г' => 'u', 'ш' => 'i', 'щ' => 'o', 'з' => 'p', 'ф' => 'a', 'ы' => 's',
                'в' => 'd', 'а' => 'f', 'п' => 'g', 'р' => 'h', 'о' => 'j', 'л' => 'k',
                'д' => 'l', 'я' => 'z', 'ч' => 'x', 'с' => 'c', 'м' => 'v', 'и' => 'b',
                'т' => 'n', 'ь' => 'm', 'ю' => '.',
            ];
            $fixed = strtr(mb_strtolower($domain, 'UTF-8'), $map);
            // Подсказываем только известный почтовый домен: «яндекс.кг» в
            // раскладке даёт бессмыслицу, и предлагать её человеку незачем.
            $known = ['mail.ru', 'bk.ru', 'inbox.ru', 'list.ru', 'internet.ru', 'yandex.ru',
                'ya.ru', 'yandex.com', 'rambler.ru', 'gmail.com', 'icloud.com', 'outlook.com',
                'hotmail.com', 'yahoo.com', 'proton.me'];
            if (in_array($fixed, $known, true) && intake_is_email($local . '@' . $fixed)) {
                return 'Похоже, адрес почты набран в русской раскладке. Может быть, '
                    . $local . '@' . $fixed . '? Исправьте адрес и отправьте ещё раз.';
            }
        }
        return 'Проверьте адрес почты: в «' . $contact
            . '» ошибка, письмо с результатом до вас не дойдёт.';
    }

    /**
     * Кому слать письмо оператору (issue #1050): адреса из $list через запятую
     * плюс дубль INTAKE_MAIL_DUPLICATE_TO (по умолчанию drynny@mail.ru) —
     * второй ящик оператора (#1050). Дубль добавляется поверх живых конфигов,
     * где LEAD_MAIL_TO/ORDER_EMAIL_TO заданы одним адресом. Значение «off»
     * (любой не-адрес) дубль выключает. Не-адреса отбрасываются, повторы схлопываются.
     *
     * @return string[]
     */
    function intake_mail_recipients(string $list): array {
        $parts = explode(',', $list . ',' . (string) intake_config('INTAKE_MAIL_DUPLICATE_TO', 'drynny@mail.ru'));
        $out = [];
        foreach ($parts as $addr) {
            $addr = trim($addr);
            if (intake_is_email($addr)) {
                $out[strtolower($addr)] = $addr;
            }
        }
        return array_values($out);
    }

    /**
     * Отправить письмо оператору на все адреса intake_mail_recipients() —
     * отдельным письмом каждому, чтобы отказ одного ящика не ронял второй.
     * true — ушло хотя бы на один адрес.
     */
    function intake_mail_send_operators(string $list, string $subject, string $body, array $opts = [], ?callable $mailer = null): bool {
        $recipients = intake_mail_recipients($list);
        // Bcc-копия контура на адрес, который и так в получателях, — второе письмо в тот же ящик.
        $bcc = strtolower(trim((string) ($opts['bcc'] ?? intake_config('INTAKE_MAIL_BCC', ''))));
        if ($bcc !== '' && in_array($bcc, array_map('strtolower', $recipients), true)) {
            $opts['bcc'] = '';
        }
        $ok = false;
        foreach ($recipients as $to) {
            $ok = intake_mail_send($to, $subject, $body, $opts, $mailer) || $ok;
        }
        return $ok;
    }

    /**
     * MIME-кодировать значение заголовка (RFC 2047), если в нём есть не-ASCII.
     *
     * Кодированное слово не должно превышать 75 символов, поэтому текст режется
     * по символам (не по байтам — иначе рвётся UTF-8) кусками до 45 байт: 45
     * байт дают 60 символов base64, плюс обвязка `=?UTF-8?B?…?=` — умещается.
     */
    function intake_mime_encode_header(string $text): string {
        if (preg_match('/^[\x20-\x7E]*$/', $text) === 1) {
            return $text;
        }
        $chunks  = [];
        $current = '';
        foreach (preg_split('//u', $text, -1, PREG_SPLIT_NO_EMPTY) ?: [] as $char) {
            if (strlen($current) + strlen($char) > 45) {
                $chunks[] = $current;
                $current  = '';
            }
            $current .= $char;
        }
        if ($current !== '') {
            $chunks[] = $current;
        }
        $encoded = array_map(static fn(string $c): string => '=?UTF-8?B?' . base64_encode($c) . '?=', $chunks);
        // Складка длинного заголовка: CRLF + пробел (продолжение строки).
        return implode("\r\n ", $encoded);
    }

    /** Убрать из значения заголовка всё, чем можно вклинить свой заголовок. */
    function intake_mail_header_value(string $value): string {
        return trim((string) preg_replace('/[\r\n\0]+/', ' ', $value));
    }

    /**
     * Собрать письмо: MIME-тема и заголовки.
     *
     * @param array{from?:string, from_name?:string, reply_to?:string, bcc?:string, headers?:array<string,string>} $opts
     * @return array{subject:string, headers:string, from:string, bcc:string}
     */
    function intake_mail_build(string $subject, array $opts = []): array {
        $from     = intake_mail_header_value((string) ($opts['from']      ?? intake_config('INTAKE_MAIL_FROM', 'welcome@ideav.ru')));
        $fromName = intake_mail_header_value((string) ($opts['from_name'] ?? intake_config('INTAKE_MAIL_FROM_NAME', 'Интеграм')));
        // Ответ клиента — на оба ящика оператора (issue #1050), адреса с #1171.
        $replyTo  = intake_mail_header_value((string) ($opts['reply_to']  ?? intake_config('INTAKE_MAIL_REPLY_TO', 'welcome@ideav.ru, drynny@mail.ru')));
        $bcc      = intake_mail_header_value((string) ($opts['bcc']       ?? intake_config('INTAKE_MAIL_BCC', '')));

        $headers = [];
        $headers[] = $fromName !== ''
            ? 'From: ' . intake_mime_encode_header($fromName) . ' <' . $from . '>'
            : 'From: ' . $from;
        if ($replyTo !== '') {
            $headers[] = 'Reply-To: ' . $replyTo;
        }
        // Копия себе — контроль того, что письмо вообще ушло.
        if ($bcc !== '' && intake_is_email($bcc)) {
            $headers[] = 'Bcc: ' . $bcc;
        }
        $headers[] = 'MIME-Version: 1.0';
        $headers[] = 'Content-Type: text/plain; charset=UTF-8';
        $headers[] = 'Content-Transfer-Encoding: 8bit';
        $headers[] = 'Auto-Submitted: auto-generated';
        // Дополнительные заголовки (bl#1187: List-Unsubscribe у писем цепочки).
        // Имя — только из букв, цифр и дефиса; значение чистится от переводов строк.
        foreach ((array) ($opts['headers'] ?? []) as $hName => $hValue) {
            if (is_string($hName) && preg_match('/^[A-Za-z0-9-]+$/', $hName) === 1) {
                $headers[] = $hName . ': ' . intake_mail_header_value((string) $hValue);
            }
        }

        return [
            'subject' => intake_mime_encode_header(intake_mail_header_value($subject)),
            'headers' => implode("\r\n", $headers),
            'from'    => $from,
            'bcc'     => $bcc,
        ];
    }

    /**
     * Разбить строки тела длиннее лимита — В БАЙТАХ.
     *
     * Exim отказывается отправлять сообщение, в котором есть строка длиннее
     * ~998 БАЙТ («message has lines too long for transport»), — а mail()
     * при этом возвращает успех: заявка помечается доставленной, письмо в
     * никуда. Случилось 13.10.2026: блок «что внутри» пришёл от агента одной
     * строкой на ~1900 байт. Фолд по символам не спасает: кириллица удваивает
     * длину, и «900 символов» остаются >998 байт. Поэтому режем по байтам с
     * откатом к границе символа UTF-8 и, если есть, по последнему пробелу;
     * продолжение — с новой строки.
     */
    function intake_mail_fold_lines(string $text, int $limit = 900): string {
        $out = [];
        foreach (preg_split("/\r\n|\r|\n/", $text) ?: [] as $line) {
            while (strlen($line) > $limit) {
                // Откат от лимита к границе символа UTF-8 (0b10xxxxxx — байт продолжения).
                $cut = $limit;
                while ($cut > 0 && (ord($line[$cut]) & 0xC0) === 0x80) {
                    $cut--;
                }
                if ($cut === 0) { // аномалия: нет границы символа — просто рвём по байту
                    $cut = $limit;
                }
                // Если есть пробел до реза — рвём по нему, не посреди слова.
                $space = strrpos(substr($line, 0, $cut), ' ');
                if ($space !== false && $space > 0) {
                    $cut = $space + 1;
                }
                $out[] = substr($line, 0, $cut);
                $line  = ltrim(substr($line, $cut));
            }
            $out[] = $line;
        }
        return implode("\n", $out);
    }

    /**
     * Отправить письмо. false — не отправлено (звонящий решает, что делать).
     *
     * @param array{from?:string, from_name?:string, reply_to?:string, bcc?:string, headers?:array<string,string>} $opts
     * @param callable|null $mailer function(string $to, string $subject, string $body, string $headers, string $params): bool
     */
    function intake_mail_send(string $to, string $subject, string $body, array $opts = [], ?callable $mailer = null): bool {
        if (!intake_is_email($to)) {
            return false;
        }
        $mail = intake_mail_build($subject, $opts);
        // Нормализуем переводы строк: в письме — CRLF, иначе часть клиентов
        // показывает тело одной строкой. Попутно фолдим длинные строки —
        // иначе exim отказывается вести такое письмо (см. intake_mail_fold_lines).
        $body = str_replace(["\r\n", "\r"], "\n", $body);
        $body = intake_mail_fold_lines($body);
        $body = str_replace("\n", "\r\n", $body);

        $transport = strtolower((string) intake_config('INTAKE_MAIL_TRANSPORT', 'mail'));
        if ($mailer === null && $transport === 'file') {
            return intake_mail_write_to_file($to, $mail, $body);
        }

        $mailer = $mailer ?? static function (string $to, string $subject, string $body, string $headers, string $params): bool {
            return @mail($to, $subject, $body, $headers, $params);
        };
        return (bool) $mailer($to, $mail['subject'], $body, $mail['headers'], '-f' . $mail['from']);
    }

    /** Сухой прогон: письмо строкой JSON в файл (INTAKE_MAIL_FILE). */
    function intake_mail_write_to_file(string $to, array $mail, string $body): bool {
        $file = (string) intake_config('INTAKE_MAIL_FILE', '');
        if ($file === '') {
            return false;
        }
        $line = json_encode([
            'to'      => $to,
            'subject' => $mail['subject'],
            'headers' => $mail['headers'],
            'body'    => $body,
            'sent_at' => time(),
        ], JSON_UNESCAPED_UNICODE);
        return @file_put_contents($file, $line . "\n", FILE_APPEND | LOCK_EX) !== false;
    }

    /**
     * Подставить значения в шаблон: {{ключ}} → значение.
     * Неизвестные плейсхолдеры остаются как есть — в письме они заметны,
     * и лучше увидеть «{{app_url}}», чем отправить пустое место.
     *
     * @param array<string, string> $vars
     */
    function intake_render_template(string $template, array $vars): string {
        $replacements = [];
        foreach ($vars as $key => $value) {
            $replacements['{{' . $key . '}}'] = (string) $value;
        }
        return strtr($template, $replacements);
    }

    /**
     * Имя базы для письма «приложение готово» — то, что стоит в поле «База
     * данных» на странице входа (python2node#1235). Берём первый сегмент пути
     * app_url (https://ideav.ru/<база>/…); не вышло — логин администратора:
     * сборщик заводит администратора под именем базы.
     */
    function intake_mail_db_name(string $appUrl, string $login): string {
        $path  = (string) parse_url($appUrl, PHP_URL_PATH);
        $first = explode('/', trim($path, '/'))[0];
        return preg_match('/^[A-Za-z0-9_]{1,64}$/', $first) ? $first : $login;
    }

    /** Тема письма-подтверждения. */
    function intake_mail_confirm_subject(): string {
        return 'Подтвердите заявку — и мы начнём собирать приложение';
    }

    /**
     * Письмо-подтверждение (double opt-in).
     * Плейсхолдеры: {{confirm_url}}, {{ttl_hours}}, {{тематика}}, {{файлы}},
     * {{сайт}}, {{сервис}} — форма живёт на двух доменах (ideav.ru и
     * excel-to-app.ru) и в двух сервисах (лендинг «Из Excel — приложение» и
     * каталог решений), и человек должен узнать в письме то место, где он её
     * заполнял.
     */
    function intake_mail_confirm_template(): string {
        return <<<'TEXT'
Здравствуйте!

Вы оставили заявку на сервисе «{{сервис}}» на {{сайт}}.
{{тематика}}{{файлы}}
Остался один шаг: подтвердите, что это ваш адрес, — и мы начнём собирать
приложение по вашим данным.

Подтвердить заявку:
{{confirm_url}}

Ссылка действует {{ttl_hours}} ч. Пока вы по ней не перешли, мы ничего не
запускаем: сборку делает ИИ-агент, и мы не хотим тратить её на адреса, которые
вписали по ошибке.

Как только подтвердите — приложение собирается примерно за 45 минут, и мы
пришлём на этот же адрес ссылку и доступ администратора.

Если заявку оставляли не вы — просто не переходите по ссылке, через {{ttl_hours}} ч
она сама перестанет работать, а файлы мы удалим.

Вопросы — ответьте на это письмо или напишите в Telegram: @qdmadept.

С уважением,
команда Интеграм
https://ideav.ru
TEXT;
    }

    /** Тема письма «приложение готово». */
    function intake_mail_app_ready_subject(string $topicShort): string {
        $topicShort = trim($topicShort);
        return $topicShort !== ''
            ? "Ваше приложение для $topicShort готово — Интеграм"
            : 'Ваше приложение готово — Интеграм';
    }

    /**
     * Письмо «приложение готово» — текст из
     * docs/marketing/email-template-app-ready.md (форма #622).
     * Плейсхолдеры: {{тематика}}, {{app_url}}, {{база}}, {{admin_login}},
     * {{admin_password}}, {{что_внутри}}, {{цена_разбора}}, {{вилка_разработки}}.
     * Доступ — теми же полями, что на странице входа (python2node#1235).
     */
    function intake_mail_app_ready_template(): string {
        return <<<'TEXT'
Здравствуйте!

Вы оставляли заявку на сервисе «Из Excel — приложение» (тематика: {{тематика}}).
Приложение готово — мы собрали его из вашего файла, и его уже можно посмотреть
и потрогать.

Ссылка на приложение:
{{app_url}}

Доступ администратора — на странице входа заполните поля так:
    База данных: {{база}}
    Email / имя пользователя: {{admin_login}}
    Пароль: {{admin_password}}

В поле «Email / имя пользователя» введите именно {{admin_login}}, а не свой
адрес почты: администратор приложения заведён под этим именем.

На главной странице приложения — описание: что в нём есть, какие роли
(например, продавец) и под какими логинами войти, чтобы посмотреть приложение
глазами сотрудника.

Что внутри:
{{что_внутри}}

Когда закончите тестировать, нажмите внизу главной страницы кнопку «Удалить
тестовые пароли» и смените пароли пользователей — дальше доступы знаете только вы.

Это бесплатная демонстрация — заготовка на ваших данных, чтобы убедиться, что
идея рабочая. Дальше, если захотите довести её до полноценного рабочего решения,
следующий шаг — разбор процесса за {{цена_разбора}}: по нему мы с помощью ИИ
пишем техническое задание и называем стоимость разработки (обычно
{{вилка_разработки}}, включая эти деньги за разбор).

Если что-то поправить в демо или обсудить разбор — ответьте на это письмо или
напишите нам в Telegram: @qdmadept, либо на почту welcome@ideav.ru.

С уважением,
команда Интеграм
https://ideav.ru
TEXT;
    }

    // ─────────────────────────────────────────────────────────────────────────
    //  Сторож зависшего спула
    //
    //  Спул существует потому, что канал до Telegram ненадёжен: заявка сначала
    //  ложится на диск, доставку доделывает cron. Пока это работает, ничего
    //  знать не нужно. Но если ломается сам cron, заявки просто копятся, и
    //  узнать об этом неоткуда: ошибка уходит в лог, которого никто не читает.
    //  Так и вышло — спул лендинга не разбирался с 16.09 по 03.10.2026, и
    //  заметили это случайно.
    //
    //  Поэтому сторож: заявка пролежала дольше порога — письмо оператору, один
    //  раз на заявку. Канал именно почтовый, а не Telegram: сообщать о том, что
    //  доставка в Telegram не работает, по тому же Telegram бессмысленно.
    //  В письме лежит текст заявки целиком — даже если доставку не починят
    //  сегодня, заявка уже не потеряна.
    // ─────────────────────────────────────────────────────────────────────────

    /** Сколько заявка может лежать в спуле, прежде чем это считается поломкой. */
    function intake_spool_stuck_after(): int {
        $seconds = (int) intake_config('INTAKE_SPOOL_STUCK_AFTER', '3600');
        return $seconds > 0 ? $seconds : 3600;
    }

    /** Кому писать о поломке доставки. */
    function intake_alert_recipient(): string {
        return (string) intake_config(
            'INTAKE_ALERT_TO',
            (string) intake_config('INTAKE_MAIL_REPLY_TO', 'welcome@ideav.ru')
        );
    }

    /**
     * Сообщить оператору о зависшей заявке — один раз на заявку.
     *
     * Признак «уже сообщили» лежит файлом в каталоге самой заявки: заявку
     * удалят вместе с ним, отдельного состояния вести не надо.
     *
     * @param string               $dir   Каталог заявки в спуле.
     * @param array<string, mixed> $meta  Его meta.json.
     * @param string               $where Какой спул — попадёт в тему письма.
     * @return bool Письмо отправлено прямо сейчас.
     */
    function intake_spool_alert(string $dir, array $meta, string $where, ?int $now = null): bool
    {
        $now     = $now ?? time();
        $created = (int) ($meta['created'] ?? 0);
        if ($created <= 0 || $now - $created < intake_spool_stuck_after()) {
            return false;
        }
        $marker = $dir . '/alerted';
        if (file_exists($marker)) {
            return false;
        }
        // Метку ставим ДО отправки: если письмо не уйдёт, следующий запуск
        // крона не завалит оператора повторами. Поломку доставки видно и так —
        // по тому, что заявка всё ещё в спуле.
        @file_put_contents($marker, (string) $now);

        $hours = max(1, (int) round(($now - $created) / 3600));
        $body  = "Заявка лежит в спуле $where уже $hours ч и не доставлена оператору.\n\n"
            . "Это значит, что сломана доставка, а не одна заявка: разберите причину\n"
            . "(крон, канал до Telegram, права на каталог). Текст заявки — ниже,\n"
            . "так что ответить клиенту можно прямо сейчас.\n\n"
            . "Каталог: $dir\n"
            . str_repeat('—', 60) . "\n\n"
            . (string) ($meta['body'] ?? '(тело заявки не прочиталось)');

        return intake_mail_send_operators(
            intake_alert_recipient(),
            "Заявка не доставлена: спул $where",
            $body
        );
    }
}
