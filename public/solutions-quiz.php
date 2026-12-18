<?php
/**
 * Заявка «Создать подобное приложение» из карточки решения (backlogram#1191).
 *
 * Форма-квиз на ideav.ru/solutions/<slug> шлёт сюда JSON: отметки пользователя
 * (готовые блоки / донастройка / хотелки — текстами пунктов карточки), свободный
 * комментарий и почта. Здесь из них собирается ТЗ: «образец» — карточка решения,
 * прочитанная публичным JSON-эндпоинтом базы solutions (гостю видны только
 * опубликованные), «изменения» — отметки клиента.
 *
 * Дальше — тот же контур, что у форм «Excel → приложение» (backlogram#624):
 * запись в очередь intake-queues/excel-to-app/ со статусом pending_confirmation,
 * письмо со ссылкой подтверждения; сборка стартует только после перехода по
 * ссылке (excel-to-app-confirm.php) — бот-сборщик забирает заявку через
 * intake-build.php и собирает приложение по тексту ТЗ, файлы не нужны
 * (минимум 40 символов текста задачи проверяет сам бот).
 *
 * Каждая сборка стоит денег (Opus, ~17–50 минут), поэтому без подтверждённого
 * адреса не запускается ничего, а на один адрес разрешено 3 заявки в сутки.
 *
 * Чистые функции (solutions_quiz_* ) объявлены без побочных эффектов — их можно
 * проверять `php -r` на сервере без эмуляции HTTP.
 */

header('Content-Type: application/json');

require_once __DIR__ . '/intake-shared.php';
require_once __DIR__ . '/intake-queue.php';
require_once __DIR__ . '/intake-mail.php';

// Optional config file with define()s (git-ignored). Environment still wins.
$config_file = __DIR__ . '/telegram-config.php';
if (file_exists($config_file)) {
    require_once $config_file;
}

/** Emit a JSON response and stop. */
function quiz_respond(int $status, array $payload): void {
    http_response_code($status);
    echo json_encode($payload, JSON_UNESCAPED_UNICODE);
    exit;
}

// ── Method + same-origin guard ────────────────────────────────────────────────
if (($_SERVER['REQUEST_METHOD'] ?? 'GET') !== 'POST') {
    quiz_respond(405, ['ok' => false, 'error' => 'Method not allowed.']);
}
if (!intake_config_flag('INTAKE_SKIP_HOST_CHECK')) {
    $referer    = $_SERVER['HTTP_REFERER'] ?? null;
    $serverHost = $_SERVER['HTTP_HOST'] ?? $_SERVER['SERVER_NAME'] ?? '';
    if (!intake_is_same_host($referer, $serverHost)) {
        quiz_respond(403, ['ok' => false, 'error' => 'Forbidden: request must originate from the same host.']);
    }
}

// ── Тело запроса: JSON от формы квиза ─────────────────────────────────────────
$data = json_decode((string) file_get_contents('php://input'), true);
if (!is_array($data)) {
    quiz_respond(400, ['ok' => false, 'error' => 'Ожидался JSON.']);
}

// Ловушка для ботов — тихий «успех», ничего не создаём.
if (trim((string) ($data['website'] ?? '')) !== '') {
    quiz_respond(200, ['ok' => true, 'status' => 'accepted']);
}

$clientIp = (string) ($_SERVER['REMOTE_ADDR'] ?? 'unknown');
$rateDir  = (string) intake_config('INTAKE_RATE_LIMIT_DIR', sys_get_temp_dir() . '/solutions-quiz-rl');
if (!intake_rate_limit('quiz:' . $clientIp, 5, 3600, $rateDir)) {
    quiz_respond(429, ['ok' => false, 'error' => 'Слишком много заявок. Попробуйте позже.']);
}

$slug    = mb_strtolower(trim((string) ($data['slug'] ?? '')));
$contact = trim((string) ($data['email'] ?? ''));
$name    = mb_substr(trim((string) ($data['name'] ?? '')), 0, 200);
$comment = mb_substr(trim((string) ($data['comment'] ?? '')), 0, 1000);

if (!preg_match('/^[a-z0-9][a-z0-9-]{0,60}$/', $slug)) {
    quiz_respond(400, ['ok' => false, 'error' => 'Не указано решение из каталога.']);
}
if (!intake_is_email($contact)) {
    quiz_respond(400, ['ok' => false, 'error' => 'Укажите почту — пришлём на неё подтверждение и готовое приложение.']);
}
// На один адрес — 3 заявки в сутки: IP-лимит выше не мешает нагенерить заявок
// на один и тот же чужой адрес с разных адресов сети.
if (!intake_rate_limit('quiz-email:' . mb_strtolower($contact), 3, 86400, $rateDir)) {
    quiz_respond(429, ['ok' => false, 'error' => 'На этот адрес уже отправлено несколько заявок. Проверьте почту или напишите нам в Telegram.']);
}

// ── Карточка решения — «образец» для ТЗ ───────────────────────────────────────
$card = solutions_quiz_fetch_card($slug);
if ($card === null) {
    quiz_respond(404, ['ok' => false, 'error' => 'Решение не найдено в каталоге.']);
}

// ── ТЗ + запись в очередь (double opt-in) ─────────────────────────────────────
$answers = solutions_quiz_answers($data);
$topic   = solutions_quiz_task($card, $answers, $comment);

$queueDir = intake_queue_dir();
$ttl      = intake_confirm_ttl();
$created  = intake_queue_create($queueDir, [
    'source'       => 'solutions-similar',
    'source_label' => 'Подобное приложение из каталога решений',
    'name'         => $name,
    'company'      => '',
    'contact'      => $contact,
    'topic'        => $topic,
    'ip'           => $clientIp,
], [], $ttl);

if ($created !== null) {
    $title  = trim((string) ($card['Решение'] ?? ''));
    $host   = (string) ($_SERVER['HTTP_HOST'] ?? $_SERVER['SERVER_NAME'] ?? 'ideav.ru');
    $body = intake_render_template(intake_mail_confirm_template(), [
        'confirm_url' => intake_confirm_url($created['token'], $host, ($_SERVER['HTTPS'] ?? '') !== '' || ($_SERVER['REQUEST_SCHEME'] ?? 'https') === 'https'),
        'ttl_hours'   => (string) max(1, (int) round($ttl / 3600)),
        'тематика'    => 'Тематика: приложение по образцу решения «' . $title . '» — ваш выбор из квиза на карточке.',
        'файлы'       => '',
        'сайт'        => $host,
        'сервис'      => 'Каталог решений Интеграм',
    ]);
    if (intake_mail_send($contact, intake_mail_confirm_subject(), $body)) {
        quiz_respond(200, [
            'ok'         => true,
            'status'     => 'pending_confirmation',
            'request_id' => $created['id'],
            'message'    => 'Мы отправили письмо на ' . $contact . '. Перейдите по ссылке из письма — и мы начнём собирать приложение.',
        ]);
    }
    // Письмо-подтверждение не ушло (почта хоста легла) — как на лендинге: заявку
    // публикуем оператору (issue + Telegram), сборку он запустит вручную после
    // связи с клиентом. Автосборка без подтверждённого адреса не начинается.
    error_log('solutions-quiz.php: письмо-подтверждение не отправлено, публикуем заявку оператору: ' . $created['id']);
}

require_once __DIR__ . '/intake-publish.php';
$published = intake_publish_order([
    'id'           => $created !== null ? $created['id'] : intake_queue_new_id(),
    'source_label' => 'Подобное приложение из каталога решений',
    'name'         => $name,
    'company'      => '',
    'contact'      => $contact,
    'topic'        => $topic,
], []);
if (!$published['ok']) {
    quiz_respond($published['status'], [
        'ok'    => false,
        'error' => 'Не удалось принять заявку. Попробуйте позже или напишите нам в Telegram.',
    ]);
}
quiz_respond(200, [
    'ok'      => true,
    'status'  => 'accepted',
    'message' => 'Заявка принята. Мы свяжемся с вами по адресу ' . $contact . '.',
]);

// ── Чистые функции (проверяются php -r на сервере) ────────────────────────────

/**
 * Карточка решения по slug из публичного JSON-эндпоинта базы solutions
 * (гостевая роль отдаёт только опубликованные записи — неопубликованное и
 * несуществующее неразличимы). null — не нашли или точка недоступна.
 */
function solutions_quiz_fetch_card(string $slug, ?string $apiBase = null): ?array {
    $base = $apiBase !== null && $apiBase !== '' ? $apiBase : (string) intake_config('SOLUTIONS_API_BASE', 'https://ideav.ru/solutions');
    $url  = rtrim($base, '/') . '/object/' . rawurlencode('Решение') . '/?JSON_OBJ&NAMED&LIMIT=0,500';
    $ctx  = stream_context_create(['http' => ['timeout' => 10, 'header' => "Accept: application/json\r\n"]]);
    $raw  = @file_get_contents($url, false, $ctx);
    if ($raw === false) {
        return null;
    }
    $rows = json_decode($raw, true);
    if (!is_array($rows)) {
        return null;
    }
    foreach ($rows as $row) {
        if (!is_array($row) || mb_strtolower(trim((string) ($row['Адрес'] ?? ''))) !== $slug) {
            continue;
        }
        $pub = $row['Опубликовано'] ?? null;
        if (!($pub === 1 || $pub === '1' || $pub === true)) {
            return null; // неопубликованное не собираем
        }
        return $row;
    }
    return null;
}

/**
 * Отметки клиента: массивы строк текстов пунктов карточки. Строки чистятся
 * (переводы строк → пробел), ограничены 200 символами, в списке не больше 20.
 *
 * @return array{blocks: string[], ideas: string[], wishes: string[]}
 */
function solutions_quiz_answers(array $data): array {
    $out = [];
    foreach (['blocks', 'ideas', 'wishes'] as $key) {
        $items = [];
        $raw   = $data[$key] ?? [];
        if (is_array($raw)) {
            foreach ($raw as $t) {
                if (!is_string($t)) {
                    continue;
                }
                $t = trim((string) preg_replace('/\s+/u', ' ', $t));
                if ($t === '') {
                    continue;
                }
                $items[] = mb_substr($t, 0, 200);
                if (count($items) >= 20) {
                    break;
                }
            }
        }
        $out[$key] = $items;
    }
    return $out;
}

/**
 * Значения рефа в NAMED-JSON базы solutions: одиночный ref приходит ассоц-массивом
 * {id, val} и его нельзя перебирать foreach-ем — переберутся поля, и в ТЗ уезжал
 * голый id («508»). Список — массив таких ассоц-массивов; очистка — null/скаляр.
 *
 * @return string[]
 */
function solutions_quiz_ref_vals($v): array {
    if ($v === null || $v === '') {
        return [];
    }
    if (is_array($v) && array_key_exists('val', $v)) {
        $val = trim((string) $v['val']);
        return $val !== '' ? [$val] : [];
    }
    $out = [];
    foreach (is_array($v) ? $v : [$v] as $ref) {
        if (is_array($ref) && array_key_exists('val', $ref)) {
            $val = trim((string) $ref['val']);
            if ($val !== '') {
                $out[] = $val;
            }
        } elseif (is_scalar($ref) && trim((string) $ref) !== '') {
            $out[] = trim((string) $ref);
        }
    }
    return $out;
}

/**
 * Текст ТЗ для сборщика: образец — карточка решения, изменения — отметки
 * клиента из квиза. Никаких «оценочных» формулировок: текст всегда описывает
 * сборку приложения (бот оценивает задачу и уводит её оператору, если просит
 * цену). Потолок 6000 символов — с запасом больше лимита задачи на лендинге.
 */
function solutions_quiz_task(array $card, array $answers, string $comment): string {
    $title = trim((string) ($card['Решение'] ?? ''));
    $tags  = [];
    foreach (['Категория', 'Отрасль', 'Надстройка над'] as $k) {
        $vals = solutions_quiz_ref_vals($card[$k] ?? null);
        if ($vals) {
            $tags[] = implode(', ', $vals);
        }
    }
    $head = 'Собери приложение на платформе Интеграм по образцу готового решения «' . $title . '»';
    if ($tags) {
        $head .= ' (' . implode('; ', $tags) . ')';
    }
    $lines = [$head . '.'];

    $pain = trim((string) ($card['Боль'] ?? ''));
    if ($pain !== '') {
        $lines[] = 'Боль, которую закрывает образец: ' . $pain;
    }
    $features = array_filter(array_map('trim', preg_split('/\r?\n/', (string) ($card['Что умеет'] ?? '')) ?: []));
    if ($features) {
        $lines[] = '';
        $lines[] = 'Что умеет базовое решение:';
        foreach ($features as $f) {
            $lines[] = '- ' . $f;
        }
    }
    $sections = [
        'blocks' => 'Взять из образца целиком (готовые блоки), выбранные пользователем:',
        'ideas'  => 'Донастроить под пользователя:',
        'wishes' => 'Добавить сверх образца:',
    ];
    foreach ($sections as $key => $caption) {
        $items = is_array($answers[$key] ?? null) ? $answers[$key] : [];
        if (!$items) {
            continue;
        }
        $lines[] = '';
        $lines[] = $caption;
        foreach ($items as $t) {
            $lines[] = '- ' . $t;
        }
    }
    $comment = trim($comment);
    if ($comment !== '') {
        $lines[] = '';
        $lines[] = 'Ещё от пользователя: ' . $comment;
    }
    $lines[] = '';
    $lines[] = 'Это отдельное приложение по мотивам образца: названия таблиц, ролей и экранов по-русски, данные — реалистичные демо-данные по теме.';
    return mb_substr(implode("\n", $lines), 0, 6000);
}
