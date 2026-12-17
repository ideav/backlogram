<?php
/**
 * Контакты скачавших шаблон (bl#1187): запись в «Лид», подтверждение почты,
 * цепочка писем и отписка.
 *
 * Хранилище одно — таблица «Лид» 241823 в базе ideav.ru/my. Тот же список
 * читает и пишет бот @Integrammbot (python2node), поэтому своих файлов-очередей
 * здесь нет: строка «Лида» и есть состояние контакта. Пишем под учёткой
 * leads-bot (роль leads: WRITE только на «Лид»), ключ — LEADS_TOKEN в
 * order-config.php или окружении, в git его нет.
 *
 * Поток почты:
 *   order.php kind=tpl → строка «Лида» (Канал=email, без «Подтверждён») и
 *   письмо со ссылкой tpl-confirm.php → человек жмёт «Скачать шаблон» (POST,
 *   чтобы ссылку не «подтвердил» сканер почты) → «Подтверждён», согласие на
 *   рассылку — только если галочка стояла, уведомление оператору → крон
 *   tpl-drip.php шлёт письма на +2 и +5 дней → tpl-unsub.php ставит «Отписан».
 *
 * Конфигурация (order_config: окружение важнее order-config.php):
 *   LEADS_TOKEN     ключ leads-bot (обязателен)
 *   LEADS_API_BASE  база API, по умолчанию https://ideav.ru/my
 *   LEADS_SECRET    ключ подписи ссылок; по умолчанию выводится из LEADS_TOKEN
 *   INTAKE_SITE_URL адрес сайта для ссылок из крона (https://excel-to-app.ru)
 */

if (!defined('TPL_LIB_LOADED')) {
    define('TPL_LIB_LOADED', true);

    require_once __DIR__ . '/order-intake.php';

    /** Таблица «Лид» и id её реквизитов (комментарий bl#1187 от 16.12). */
    define('TPL_LEAD_TABLE', 241823);
    define('TPL_LEAD_FIELDS', [
        'channel'   => 241826, // Канал: email | telegram
        'tg'        => 241828, // Telegram ID (пишет бот)
        'source'    => 241830, // Источник: tpl:<slug>
        'ab'        => 241832, // Ветка: A | B
        'utm'       => 241834,
        'created'   => 241836, // даты — unix-время
        'confirmed' => 241838,
        'consent'   => 241840, // Согласие на рассылку (38-ФЗ, ст. 18)
        'step'      => 241842, // сколько писем цепочки ушло
        'next'      => 241844, // Следующее касание
        'unsub'     => 241846, // Отписан
        'note'      => 241848,
    ]);
    /** Письма цепочки: через сколько секунд после подтверждения. */
    define('TPL_DRIP_OFFSETS', [1 => 2 * 86400, 2 => 5 * 86400]);

    /**
     * Шаблоны, за которыми можно оставить контакт. Зеркало site-excel/tpl/*.json
     * (crumb, xlsx, demo, nextStep без «Файл скачан.»): страницы собираются
     * пререндером, а PHP читает свою копию — расхождение ловит
     * tests/issue-1187-tpl-contact.test.mjs.
     *
     * @return array<string, array{name:string, xlsx:string, demo:string, offer:string}>
     */
    function tpl_catalog(): array {
        return [
            'tabel-ucheta-rabochego-vremeni' => [
                'name'  => 'Табель Т-13',
                'xlsx'  => '/files/tabel-t13-2026.xlsx',
                'demo'  => 'https://ideav.ru/tabelt13/table/471',
                'offer' => 'Хотите, чтобы табель считался сам и был доступен с телефона? Сделаем приложение из вашего файла: демонстрация на ваших данных — бесплатно, дальше пилот за 2 недели — от 93 750 ₽.',
            ],
            'uchet-prihoda-rashoda-materialov' => [
                'name'  => 'Приход и расход материалов',
                'xlsx'  => '/files/prihod-rashod-ostatok.xlsx',
                'demo'  => 'https://ideav.ru/skladprirash/table/471',
                'offer' => 'Хотите, чтобы остатки считались сами, а учёт был доступен с телефона? Сделаем приложение из вашего файла: демонстрация на ваших данных — бесплатно, дальше пилот за 2 недели — от 93 750 ₽.',
            ],
            'zhurnal-vydachi-materialov' => [
                'name'  => 'Журнал выдачи материалов',
                'xlsx'  => '/files/zhurnal-vydachi-materialov.xlsx',
                'demo'  => 'https://ideav.ru/zhurnalvydachi/table/466',
                'offer' => 'Хотите, чтобы журнал вёлся с телефона и сам показывал невозвраты? Сделаем приложение из вашего файла: демонстрация на ваших данных — бесплатно, дальше пилот за 2 недели — от 93 750 ₽.',
            ],
            'kartochka-ucheta-vydachi-siz' => [
                'name'  => 'Карточка учёта выдачи СИЗ',
                'xlsx'  => '/files/kartochka-ucheta-vydachi-siz.xlsx',
                'demo'  => 'https://ideav.ru/kartochkasiz/table/487',
                'offer' => 'Хотите, чтобы карточки СИЗ вёлись сами и были доступны с телефона? Сделаем приложение из вашего файла: демонстрация на ваших данных — бесплатно, дальше пилот за 2 недели — от 93 750 ₽.',
            ],
        ];
    }

    function tpl_site_url(): string {
        return rtrim((string) intake_config('INTAKE_SITE_URL', 'https://excel-to-app.ru'), '/');
    }

    // ── API «Лида» ───────────────────────────────────────────────────────────

    function tpl_leads_ready(): bool {
        return (string) order_config('LEADS_TOKEN', '') !== '' && function_exists('curl_init');
    }

    /**
     * Запрос к API базы my. $path — «object/241823», «_m_new/241823» и т. п.;
     * к адресу добавляется JSON (для чтения — JSON_KV). POST несёт _xsrf.
     * null — сеть, код не 200 или ответ не JSON.
     */
    function tpl_leads_call(string $path, array $query = [], ?array $post = null): ?array {
        if (!tpl_leads_ready()) {
            return null;
        }
        $base = rtrim((string) order_config('LEADS_API_BASE', 'https://ideav.ru/my'), '/');
        if ($post !== null) {
            $xsrf = tpl_leads_xsrf();
            if ($xsrf === null) {
                return null;
            }
            $post['_xsrf'] = $xsrf;
        }
        $url = $base . '/' . ltrim($path, '/') . '?' . ($post === null ? 'JSON_KV' : 'JSON')
            . ($query ? '&' . http_build_query($query) : '');
        $ch = curl_init($url);
        curl_setopt_array($ch, [
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_TIMEOUT        => 10,
            CURLOPT_CONNECTTIMEOUT => 5,
            CURLOPT_HTTPHEADER     => ['X-Authorization: ' . order_config('LEADS_TOKEN', '')],
        ]);
        if ($post !== null) {
            curl_setopt($ch, CURLOPT_POST, true);
            curl_setopt($ch, CURLOPT_POSTFIELDS, http_build_query($post));
        }
        $raw  = curl_exec($ch);
        $code = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
        curl_close($ch);
        $data = $raw === false ? null : json_decode((string) $raw, true);
        if ($code !== 200 || !is_array($data)) {
            error_log('tpl-lib: API «Лида» ' . $path . ' → ' . $code . ' ' . substr((string) $raw, 0, 200));
            return null;
        }
        return $data;
    }

    function tpl_leads_xsrf(): ?string {
        static $xsrf = null;
        if ($xsrf === null) {
            $data = tpl_leads_call('xsrf');
            $xsrf = is_array($data) && is_string($data['_xsrf'] ?? null) ? $data['_xsrf'] : null;
        }
        return $xsrf;
    }

    /**
     * Строки ответа object/241823?JSON_KV → [{id, contact, channel, …}].
     * Значения реквизитов лежат в «&object_reqs» по порядку колонок из
     * «&uni_obj_head».typ; пустая выборка приходит без «&object_reqs».
     *
     * @return array<int, array<string, string>>
     */
    function tpl_leads_parse(array $data): array {
        $order = $data['&main.a.&uni_obj.&uni_obj_head']['typ'] ?? [];
        $names = array_flip(TPL_LEAD_FIELDS);
        $reqs  = (array) ($data['&object_reqs'] ?? []);
        $out   = [];
        foreach ((array) ($data['object'] ?? []) as $obj) {
            $id = (string) ($obj['id'] ?? '');
            if ($id === '') {
                continue;
            }
            $row = ['id' => $id, 'contact' => (string) ($obj['val'] ?? '')];
            foreach ($names as $name) {
                $row[$name] = '';
            }
            foreach ((array) ($reqs[$id] ?? []) as $i => $value) {
                $typ = (int) ($order[$i] ?? 0);
                if (isset($names[$typ])) {
                    $row[$names[$typ]] = (string) $value;
                }
            }
            $out[] = $row;
        }
        return $out;
    }

    /** Выборка «Лида» по фильтрам API (F_<id>, FR_/TO_, F_I). null — API недоступен. */
    function tpl_leads_list(array $filters, int $limit = 200): ?array {
        $data = tpl_leads_call('object/' . TPL_LEAD_TABLE, $filters + ['LIMIT' => '0,' . $limit]);
        return $data === null ? null : tpl_leads_parse($data);
    }

    /** Строка по id; null — нет такой, false — API недоступен. */
    function tpl_lead_get(int $id) {
        $rows = tpl_leads_list(['F_I' => (string) $id], 1);
        if ($rows === null) {
            return false;
        }
        foreach ($rows as $row) {
            if ((int) $row['id'] === $id) {
                return $row;
            }
        }
        return null;
    }

    /** Строка почтового контакта по этому шаблону; false — API недоступен. */
    function tpl_lead_find(string $email, string $slug) {
        $rows = tpl_leads_list([
            'F_' . TPL_LEAD_TABLE           => $email,
            'F_' . TPL_LEAD_FIELDS['channel'] => 'email',
            'F_' . TPL_LEAD_FIELDS['source']  => 'tpl:' . $slug,
        ], 5);
        if ($rows === null) {
            return false;
        }
        foreach ($rows as $row) {
            if (strcasecmp($row['contact'], $email) === 0) {
                return $row;
            }
        }
        return null;
    }

    /** @param array<string, string|int> $fields имена из TPL_LEAD_FIELDS */
    function tpl_lead_post_fields(array $fields): array {
        $post = [];
        foreach ($fields as $name => $value) {
            if (isset(TPL_LEAD_FIELDS[$name])) {
                $post['t' . TPL_LEAD_FIELDS[$name]] = (string) $value;
            }
        }
        return $post;
    }

    function tpl_lead_create(string $contact, array $fields): ?int {
        $post = ['t' . TPL_LEAD_TABLE => $contact] + tpl_lead_post_fields($fields);
        $data = tpl_leads_call('_m_new/' . TPL_LEAD_TABLE, ['up' => '1'], $post);
        $id   = (int) ($data['id'] ?? 0);
        return $id > 0 ? $id : null;
    }

    /** Пустая строка очищает реквизит (так снимается «Следующее касание»). */
    function tpl_lead_update(int $id, array $fields): bool {
        return tpl_leads_call('_m_set/' . $id, [], tpl_lead_post_fields($fields)) !== null;
    }

    // ── Ссылки из писем ──────────────────────────────────────────────────────

    function tpl_sign(string $payload): string {
        $secret = (string) order_config('LEADS_SECRET', '');
        if ($secret === '') {
            $secret = hash_hmac('sha256', 'tpl-links', (string) order_config('LEADS_TOKEN', ''));
        }
        return substr(hash_hmac('sha256', $payload, $secret), 0, 32);
    }

    /** Ссылка подтверждения; m=1 — человек отметил согласие на рассылку. */
    function tpl_confirm_link(int $id, bool $marketing): string {
        $m = $marketing ? '1' : '0';
        return tpl_site_url() . '/tpl-confirm.php?l=' . $id . '&m=' . $m . '&s=' . tpl_sign("c:$id:$m");
    }

    function tpl_unsub_link(int $id): string {
        return tpl_site_url() . '/tpl-unsub.php?l=' . $id . '&s=' . tpl_sign("u:$id");
    }

    /** Проверить подпись ссылки; true — параметры не подделаны. */
    function tpl_check(string $payload, string $sig): bool {
        return $sig !== '' && hash_equals(tpl_sign($payload), $sig);
    }

    // ── Заявка «шаблон» из order.php ─────────────────────────────────────────

    /**
     * Почтовый контакт за шаблон: строка «Лида» + письмо со ссылкой.
     * Согласие на рассылку в «Лид» здесь не пишется — только при переходе по
     * ссылке (m=1), когда ясно, что ящик принадлежит тому, кто ставил галочку.
     *
     * @return array{status:int, payload:array}
     */
    function tpl_lead_start(string $slug, string $email, string $ab, string $utm, bool $marketing): array {
        $tpl = tpl_catalog()[$slug] ?? null;
        if ($tpl === null) {
            return ['status' => 400, 'payload' => ['ok' => false, 'error' => 'Неизвестный шаблон.']];
        }
        if (!intake_is_email($email)) {
            return ['status' => 400, 'payload' => ['ok' => false, 'error' => 'Укажите почту — на неё придёт ссылка на шаблон. Или получите его в Telegram.']];
        }
        if (!order_email_limit($email, (int) order_config('ORDER_CONFIRM_MAX_PER_EMAIL', '3'))) {
            return ['status' => 429, 'payload' => ['ok' => false, 'error' => 'На этот адрес письмо уже уходило несколько раз. Проверьте папку «Спам» или получите шаблон в Telegram.']];
        }
        $unavailable = ['status' => 503, 'payload' => ['ok' => false, 'error' => 'Не получилось отправить письмо. Скачайте шаблон по ссылке ниже.']];
        $lead = tpl_lead_find($email, $slug);
        if ($lead === false) {
            return $unavailable;
        }
        $id = $lead !== null ? (int) $lead['id'] : tpl_lead_create($email, [
            'channel' => 'email',
            'source'  => 'tpl:' . $slug,
            'ab'      => in_array($ab, ['A', 'B'], true) ? $ab : '',
            'utm'     => $utm,
            'created' => time(),
            'step'    => 0,
        ]);
        if (!$id) {
            return $unavailable;
        }
        $sent = intake_mail_send($email, tpl_mail_confirm_subject($tpl), tpl_mail_confirm_body($tpl, tpl_confirm_link($id, $marketing)));
        if (!$sent) {
            return $unavailable;
        }
        return ['status' => 200, 'payload' => [
            'ok'      => true,
            'status'  => 'pending_confirmation',
            'message' => 'Отправили письмо на ' . $email . '. Откройте его и нажмите ссылку — шаблон скачается. Письма нет — загляните в «Спам».',
        ]];
    }

    /**
     * Переход по ссылке письма (POST-кнопка tpl-confirm.php). Повторный клик
     * безопасен: «Подтверждён» ставится один раз, оператору уходит одно
     * уведомление. Цепочка назначается, только если есть согласие и человек
     * не отписан.
     *
     * @return array{status:string, lead?:array, tpl?:array}
     *   status: ok | not_found | unavailable
     */
    function tpl_lead_confirm(int $id, bool $marketing, ?int $now = null): array {
        $now  = $now ?? time();
        $lead = tpl_lead_get($id);
        if (!is_array($lead)) {
            return ['status' => $lead === null ? 'not_found' : 'unavailable'];
        }
        $slug = substr($lead['source'], 0, 4) === 'tpl:' ? substr($lead['source'], 4) : '';
        $tpl  = tpl_catalog()[$slug] ?? null;
        if ($tpl === null) {
            return ['status' => 'not_found'];
        }
        $set   = [];
        $fresh = $lead['confirmed'] === '';
        if ($fresh) {
            $set['confirmed'] = $now;
            $lead['confirmed'] = (string) $now;
        }
        // Новое согласие из подтверждённого ящика снимает прежнюю отписку.
        if ($marketing && ($lead['consent'] === '' || $lead['unsub'] !== '')) {
            $set['consent'] = $now;
            $set['unsub']   = '';
            $lead['consent'] = (string) $now;
            $lead['unsub']   = '';
        }
        $step = (int) $lead['step'];
        if ($lead['consent'] !== '' && $lead['unsub'] === '' && $lead['next'] === '' && isset(TPL_DRIP_OFFSETS[$step + 1])) {
            $set['next'] = max($now, (int) $lead['confirmed'] + TPL_DRIP_OFFSETS[$step + 1]);
        }
        if ($set && !tpl_lead_update($id, $set)) {
            return ['status' => 'unavailable'];
        }
        if ($fresh) {
            order_deliver_message(implode("\n", array_filter([
                'Контакт за шаблон с ' . parse_url(tpl_site_url(), PHP_URL_HOST),
                '',
                'Почта:   ' . $lead['contact'] . ' (подтверждена)',
                'Шаблон:  /' . $slug . '/',
                'Ветка:   ' . ($lead['ab'] !== '' ? $lead['ab'] : '—'),
                'Рассылка: ' . ($lead['consent'] !== '' ? 'согласие есть, письма на +2 и +5 дней' : 'без согласия'),
                $lead['utm'] !== '' ? 'UTM: ' . $lead['utm'] : null,
                'Лид: https://ideav.ru/my/edit_obj/' . $id,
            ], static fn($l) => $l !== null)));
        }
        return ['status' => 'ok', 'lead' => $lead, 'tpl' => $tpl];
    }

    /** @return string ok | not_found | unavailable */
    function tpl_lead_unsubscribe(int $id, ?int $now = null): string {
        $lead = tpl_lead_get($id);
        if (!is_array($lead)) {
            return $lead === null ? 'not_found' : 'unavailable';
        }
        if ($lead['unsub'] !== '') {
            return 'ok';
        }
        return tpl_lead_update($id, ['unsub' => $now ?? time(), 'next' => '']) ? 'ok' : 'unavailable';
    }

    // ── Цепочка (крон tpl-drip.php) ──────────────────────────────────────────

    /**
     * Отправить созревшие письма цепочки. Шаг и следующее касание пишутся в
     * «Лид» ДО отправки: при сбое письмо скорее не уйдёт, чем уйдёт дважды.
     *
     * @return array{sent:int, failed:int, done:int}|null null — API недоступен
     */
    function tpl_drip_run(?int $now = null, int $limit = 100): ?array {
        $now  = $now ?? time();
        $f    = TPL_LEAD_FIELDS;
        $rows = tpl_leads_list([
            'F_' . $f['channel']   => 'email',
            'F_' . $f['confirmed'] => '%',
            'F_' . $f['consent']   => '%',
            'F_' . $f['unsub']     => '!%',
            'FR_' . $f['next']     => '1',
            'TO_' . $f['next']     => (string) $now,
        ], $limit);
        if ($rows === null) {
            return null;
        }
        $stats = ['sent' => 0, 'failed' => 0, 'done' => 0];
        foreach ($rows as $lead) {
            // Фильтр API — первая линия; решение принимается по самой строке.
            if ($lead['confirmed'] === '' || $lead['consent'] === '' || $lead['unsub'] !== ''
                || $lead['next'] === '' || (int) $lead['next'] > $now) {
                continue;
            }
            $id   = (int) $lead['id'];
            $step = (int) $lead['step'] + 1;
            $slug = substr($lead['source'], 0, 4) === 'tpl:' ? substr($lead['source'], 4) : '';
            $tpl  = tpl_catalog()[$slug] ?? null;
            if ($tpl === null || !isset(TPL_DRIP_OFFSETS[$step])) {
                tpl_lead_update($id, ['next' => '']);
                $stats['done']++;
                continue;
            }
            $next = isset(TPL_DRIP_OFFSETS[$step + 1])
                ? max($now + 3600, (int) $lead['confirmed'] + TPL_DRIP_OFFSETS[$step + 1])
                : '';
            if (!tpl_lead_update($id, ['step' => $step, 'next' => $next])) {
                $stats['failed']++;
                continue;
            }
            $unsub = tpl_unsub_link($id);
            $ok = intake_mail_send(
                $lead['contact'],
                tpl_mail_drip_subject($tpl, $step),
                tpl_mail_drip_body($tpl, $slug, $step, $unsub),
                ['headers' => [
                    'List-Unsubscribe'      => '<' . $unsub . '>',
                    'List-Unsubscribe-Post' => 'List-Unsubscribe=One-Click',
                ]]
            );
            $stats[$ok ? 'sent' : 'failed']++;
        }
        return $stats;
    }

    // ── Тексты писем ─────────────────────────────────────────────────────────

    function tpl_mail_confirm_subject(array $tpl): string {
        return 'Шаблон «' . $tpl['name'] . '»: подтвердите почту';
    }

    function tpl_mail_confirm_body(array $tpl, string $link): string {
        return "Здравствуйте!\n\n"
            . 'Вы запросили шаблон «' . $tpl['name'] . "» на excel-to-app.ru.\n"
            . "Откройте ссылку и нажмите «Скачать шаблон» — так мы убедимся, что адрес ваш:\n\n"
            . $link . "\n\n"
            . "Если вы ничего не запрашивали, просто удалите письмо: без подтверждения мы больше ничего не пришлём.\n\n"
            . "—\nИнтеграм · excel-to-app.ru\n";
    }

    function tpl_mail_drip_subject(array $tpl, int $step): string {
        return $step === 1
            ? '«' . $tpl['name'] . '»: как вести таблицу без путаницы'
            : '«' . $tpl['name'] . '» — приложение из вашего файла';
    }

    function tpl_mail_drip_body(array $tpl, string $slug, int $step, string $unsub): string {
        $utm = 'utm_source=email&utm_medium=drip&utm_campaign=tpl_' . $slug . '&utm_content=step' . $step;
        if ($step === 1) {
            $text = 'Пару дней назад вы скачали шаблон «' . $tpl['name'] . "». Три правила, чтобы таблица не разваливалась через месяц:\n\n"
                . "• одна запись — одна строка, без объединённых ячеек;\n"
                . "• справочники (сотрудники, материалы, объекты) — на отдельном листе, в журнале выбирать из списка;\n"
                . "• итоги считать формулой по всему столбцу, а не по диапазону — новые строки не выпадут из суммы.\n\n"
                . "Если таблицу ведут несколько человек, посмотрите онлайн-версию того же шаблона: без пересылки файлов и с телефона.\n"
                . $tpl['demo'] . "\n";
        } else {
            $text = $tpl['offer'] . "\n\n"
                . "Пришлите свой файл — покажем приложение на ваших данных:\n"
                . tpl_site_url() . '/?from=' . $slug . '&' . $utm . "\n\n"
                . "Или просто ответьте на это письмо — ответ придёт нам.\n";
        }
        return "Здравствуйте!\n\n" . $text
            . "\n—\nИнтеграм · excel-to-app.ru\n"
            . 'Письмо ' . $step . ' из ' . count(TPL_DRIP_OFFSETS) . ". Вы получили его, потому что скачали шаблон и согласились получать письма.\n"
            . 'Отписаться: ' . $unsub . "\n";
    }

    /** Простая страница ответа для tpl-confirm.php и tpl-unsub.php. */
    function tpl_page(int $status, string $title, string $html): void {
        http_response_code($status);
        header('Content-Type: text/html; charset=utf-8');
        header('X-Robots-Tag: noindex');
        echo '<!DOCTYPE html><html lang="ru"><head><meta charset="utf-8">'
            . '<meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex">'
            . '<title>' . htmlspecialchars($title) . '</title><style>'
            . 'body{font:16px/1.5 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:#0f172a;background:#f8fafc;margin:0}'
            . 'main{max-width:560px;margin:10vh auto;padding:28px;background:#fff;border:1px solid #e2e8f0;border-radius:16px}'
            . 'h1{font-size:22px;margin:0 0 12px}a{color:#1d4ed8}'
            . '.btn{display:inline-block;margin-top:12px;padding:12px 22px;border:0;border-radius:12px;background:#2563eb;color:#fff;font:600 16px system-ui,sans-serif;text-decoration:none;cursor:pointer}'
            . '</style></head><body><main><h1>' . htmlspecialchars($title) . '</h1>' . $html . '</main></body></html>';
        exit;
    }
}
