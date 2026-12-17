<?php
/**
 * Приём заявок лендинга «Excel → приложение» на отдельном домене.
 *
 * Самостоятельный файл: с эндпоинтами основного сайта кода не делит, потому что
 * те завязаны на движок и капчу, которых на этом хосте нет. Защита от спама
 * низкотехнологичная и без внешних сервисов — проверка источника, honeypot и
 * лимит по IP; страница не делает ни одного запроса наружу.
 *
 * Доставка: телеграм первым, почта вторым — дублем, если задан ORDER_EMAIL_TO.
 * Дубль идёт от welcome@ideav.ru (SPF, DKIM и DMARC у ideav.ru есть), но
 * телеграм читают сразу, а письмо оператору легко пропустить.
 *
 * Конфигурация — из окружения или из order-config.php рядом (в git не входит),
 * который define()-ит те же имена. Окружение всегда важнее. Секретов в
 * репозитории нет.
 *
 *   TELEGRAM_BOT_TOKEN  токен бота для уведомления
 *   TELEGRAM_CHAT_ID    чат, куда падают заявки
 *   ORDER_EMAIL_TO      почта для дубля уведомления
 *   ORDER_EMAIL_FROM    отправитель           (по умолчанию welcome@ideav.ru)
 */

header('Content-Type: application/json');

$config_file = __DIR__ . '/order-config.php';
if (file_exists($config_file)) {
    require_once $config_file;
}

function order_config(string $name, ?string $default = null): ?string {
    $env = getenv($name);
    if ($env !== false && $env !== '') {
        return $env;
    }
    if (defined($name)) {
        $value = (string) constant($name);
        if ($value !== '') {
            return $value;
        }
    }
    return $default;
}

function order_respond(int $status, array $payload): void {
    http_response_code($status);
    echo json_encode($payload, JSON_UNESCAPED_UNICODE);
    exit;
}

/**
 * Журнал срабатываний honeypot: строка JSON на заявку, рядом с tg-spool, вне
 * webroot. Путь — ORDER_TRAP_LOG из конфига или `<родитель webroot>/order-trap.log`.
 * Сбой записи заявку не роняет: ответ посетителю тот же.
 */
function order_trap_log(array $fields): void {
    $path = order_config('ORDER_TRAP_LOG');
    if ($path === null || $path === '') {
        $root = (string) ($_SERVER['DOCUMENT_ROOT'] ?? '');
        $path = rtrim(dirname($root !== '' ? $root : __DIR__), '/') . '/order-trap.log';
    }
    $line = json_encode([
        'time' => date('c'),
        'ip'   => (string) ($_SERVER['REMOTE_ADDR'] ?? ''),
        'ua'   => mb_substr((string) ($_SERVER['HTTP_USER_AGENT'] ?? ''), 0, 300),
        'ref'  => mb_substr((string) ($_SERVER['HTTP_REFERER'] ?? ''), 0, 500),
    ] + $fields, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    $fresh = !is_file($path);
    if (@file_put_contents($path, $line . "\n", FILE_APPEND | LOCK_EX) !== false && $fresh) {
        @chmod($path, 0600);
    }
}

// ── Метод и источник ─────────────────────────────────────────────────────────
if (($_SERVER['REQUEST_METHOD'] ?? 'GET') !== 'POST') {
    order_respond(405, ['ok' => false, 'error' => 'Метод не поддерживается.']);
}

$referer_host = strtolower(preg_replace('/:\d+$/', '', (string) parse_url($_SERVER['HTTP_REFERER'] ?? '', PHP_URL_HOST)));
$server_host  = strtolower(preg_replace('/:\d+$/', '', $_SERVER['HTTP_HOST'] ?? $_SERVER['SERVER_NAME'] ?? ''));
if ($referer_host === '' || $referer_host !== $server_host) {
    order_respond(403, ['ok' => false, 'error' => 'Запрос должен приходить с этого сайта.']);
}

// ── Данные ───────────────────────────────────────────────────────────────────
$raw  = file_get_contents('php://input');
$data = json_decode($raw, true);
if (!is_array($data)) {
    $data = $_POST;
}

$name    = trim((string) ($data['name'] ?? ''));
$contact = trim((string) ($data['contact'] ?? ''));
$task    = trim((string) ($data['task'] ?? ''));
$consent = (string) ($data['consent'] ?? '');
// Honeypot. Поле называлось `website` — встроенный браузер приложения Яндекса
// на Android подставлял в него адрес сам, и живая заявка молча пропадала
// (08.12.2026, табель, запрос «бланк»). Новое имя автозаполнению ни о чём не
// говорит; старое проверяем, пока в кэшах живут прежние страницы.
$trap    = trim((string) ($data['hp_extra'] ?? '') . (string) ($data['website'] ?? ''));
// Вид заявки (issue #596): demo — «пришлите Excel, соберём приложение»,
// razbor — запись на платный разбор заготовки, express — модальная заявка на
// экспресс-разработку из карточек цен (issue #619), copy — «сделайте копию
// шаблона под нас» со страниц «нужна табличка» (issue #790), buy — заявка на
// пакет из карточек «Сколько стоит» главной (issue #1180), tpl — почта за
// шаблон со страниц «нужна табличка» (bl#1187, tpl-lib.php).
$kind    = in_array($data['kind'] ?? '', ['demo', 'express', 'copy', 'buy', 'tpl'], true) ? $data['kind'] : 'razbor';
// Посадочная, с которой пришла заявка (issue #657): `page` — адрес страницы
// (`?from=<slug>`), `utm` — метки рекламы. Только для учёта.
$page    = preg_replace('/[^a-z0-9-]/', '', mb_substr((string) ($data['page'] ?? ''), 0, 80));
$utm     = mb_substr(trim(preg_replace('/[\x00-\x1F]+/', ' ', (string) ($data['utm'] ?? ''))), 0, 500);
// Шаблон и роль заявившегося (issue #790): копию делают по образцу демо-базы,
// роль подсказывает, кем человек работает — оператору и будущей аналитике.
$tpl     = preg_replace('/[^a-z0-9-]/', '', mb_substr((string) ($data['tpl'] ?? ''), 0, 80));
$who     = mb_substr(trim(preg_replace('/[\x00-\x1F]+/', ' ', (string) ($data['who'] ?? ''))), 0, 100);
// Отметка формы демонстрации (issue #659): человек хочет не только ссылку на
// приложение, но и практикум — час разбора с ведущим. Для сборки это та же
// заявка demo; меняются только тема и строка в тексте для оператора.
$praktikum = $kind === 'demo' && ($data['format'] ?? '') === 'praktikum';
// Карточка цен, с которой открыта модальная заявка; только для учёта.
$plan    = mb_substr(trim(preg_replace('/[\x00-\x1F]+/', ' ', (string) ($data['plan'] ?? ''))), 0, 200);

// Honeypot: живой посетитель этого поля не видит, значит заполнить его мог
// автомат — или автозаполнение браузера. Отвечаем успехом, чтобы боту нечего
// было узнать из ответа, но заявку не выбрасываем: пишем в журнал ловушки,
// его можно просмотреть руками. В ответе нет `saved` — по нему страница не
// шлёт цель `lead`, и Директ не платит за заявку, которой никто не увидел.
if ($trap !== '') {
    order_trap_log([
        'kind'    => $kind,
        'name'    => mb_substr($name, 0, 200),
        'contact' => mb_substr($contact, 0, 200),
        'task'    => mb_substr($task, 0, 2000),
        'page'    => $page,
        'utm'     => $utm,
        'tpl'     => $tpl,
        'who'     => $who,
        'trap'    => mb_substr($trap, 0, 200),
    ]);
    order_respond(200, ['ok' => true]);
}

// Обязателен только контакт (issue #596): имя и описание не должны мешать
// человеку просто прислать файл. Пустое описание допустимо, если есть файлы
// (проверка ниже, после разбора вложений).
if ($contact === '') {
    order_respond(400, ['ok' => false, 'error' => 'Укажите контакт — почту, телефон или телеграм, куда ответить.']);
}
// Битый адрес почты («mail.кг» вместо «mail.ru», python2node#1545) не
// принимаем: он не проходит как email, заявка уходит мимо подтверждения,
// и прислать результат некуда. Человек исправит адрес, пока он на странице.
require_once __DIR__ . '/order-intake.php';
$contact_typo = intake_email_typo($contact);
if ($contact_typo !== null) {
    order_respond(400, ['ok' => false, 'error' => $contact_typo]);
}
if ($consent === '') {
    order_respond(400, ['ok' => false, 'error' => 'Без согласия на обработку данных отправить нельзя.']);
}
if (mb_strlen($task) > 5000 || mb_strlen($name) > 200 || mb_strlen($contact) > 200) {
    order_respond(400, ['ok' => false, 'error' => 'Слишком длинно — сократите, пожалуйста.']);
}

// ── Вложения (issue #596): Excel и ТЗ из формы демонстрации ─────────────────
// До 5 файлов по 10 МБ; после текста заявки уходят тем же ботом (sendDocument).
$ORDER_MAX_FILES  = 5;
$ORDER_MAX_BYTES  = 10 * 1024 * 1024;
$ORDER_ALLOWED    = ['xlsx', 'xls', 'csv', 'ods', 'doc', 'docx', 'pdf', 'txt'];

$attachments = []; // [{tmp, name, size}]
if (!empty($_FILES['files'])) {
    $f     = $_FILES['files'];
    $names = is_array($f['name'])     ? $f['name']     : [$f['name']];
    $tmps  = is_array($f['tmp_name']) ? $f['tmp_name'] : [$f['tmp_name']];
    $sizes = is_array($f['size'])     ? $f['size']     : [$f['size']];
    $errs  = is_array($f['error'])    ? $f['error']    : [$f['error']];

    if (count($names) > $ORDER_MAX_FILES) {
        order_respond(400, ['ok' => false, 'error' => "Не больше $ORDER_MAX_FILES файлов — остальное дошлите в телеграм."]);
    }
    foreach ($names as $i => $origName) {
        $err = $errs[$i] ?? UPLOAD_ERR_NO_FILE;
        if ($err === UPLOAD_ERR_NO_FILE) continue;
        $size = (int) ($sizes[$i] ?? 0);
        $ext  = strtolower(pathinfo((string) $origName, PATHINFO_EXTENSION));
        if ($err !== UPLOAD_ERR_OK
            || !is_uploaded_file((string) ($tmps[$i] ?? ''))
            || $size <= 0 || $size > $ORDER_MAX_BYTES
            || !in_array($ext, $ORDER_ALLOWED, true)) {
            order_respond(400, [
                'ok'    => false,
                'error' => 'Файл «' . $origName . '» не принят: до 10 МБ, форматы ' . implode(', ', $ORDER_ALLOWED) . '.',
            ]);
        }
        $safe = trim(preg_replace('/[\x00-\x1F]+/', ' ', basename(str_replace('\\', '/', (string) $origName))));
        $attachments[] = ['tmp' => (string) $tmps[$i], 'name' => $safe !== '' ? $safe : 'file', 'size' => $size];
    }
}

// ── Лимит: 3 заявки с одного IP за 10 минут ─────────────────────────────────
$ip    = (string) ($_SERVER['REMOTE_ADDR'] ?? 'unknown');
$stamp = sys_get_temp_dir() . '/excel-order-' . sha1($ip);
$now   = time();
$hits  = [];
if (is_readable($stamp)) {
    $hits = array_filter(
        (array) json_decode((string) file_get_contents($stamp), true),
        static fn($t) => is_int($t) && $t > $now - 600
    );
}
if (count($hits) >= 3) {
    order_respond(429, ['ok' => false, 'error' => 'Слишком много заявок подряд. Попробуйте через несколько минут.']);
}
$hits[] = $now;
@file_put_contents($stamp, json_encode(array_values($hits)), LOCK_EX);

// Почта за шаблон (bl#1187): не заявка оператору, а контакт в «Лид» и письмо
// со ссылкой на файл. Оператор узнаёт о контакте, когда адрес подтверждён.
if ($kind === 'tpl') {
    require_once __DIR__ . '/tpl-lib.php';
    $started = tpl_lead_start(
        $tpl,
        $contact,
        (string) ($data['ab'] ?? ''),
        $utm,
        (string) ($data['marketing'] ?? '') !== ''
    );
    order_respond($started['status'], $started['payload']);
}

// Демонстрации и экспресс-разработке нужен материал: файл или хотя бы пара слов о задаче.
// Заявке на копию шаблона (issue #790) материал не нужен: у неё есть шаблон,
// заявке на пакет (issue #1180) — тоже: приложение человек уже видел.
if (!in_array($kind, ['razbor', 'copy', 'buy'], true) && $task === '' && !$attachments) {
    order_respond(400, ['ok' => false, 'error' => 'Приложите файл или напишите пару слов о задаче.']);
}
// Без файлов два слова о задаче — не заявка (issue #763, «работа иксель»);
// порог зеркалит MIN_TASK_CHARS в content.ts.
if (!in_array($kind, ['razbor', 'copy', 'buy'], true) && !$attachments && mb_strlen($task) < 40) {
    order_respond(400, ['ok' => false, 'error' => 'Опишите задачу чуть подробнее — что ведёте в Excel и что должно получиться. Или приложите файл.']);
}

// ── Уведомление ──────────────────────────────────────────────────────────────
$subject = [
    'demo'    => 'Заявка на демонстрацию (Excel → приложение)',
    'express' => 'Заявка на экспресс-разработку приложений',
    'razbor'  => 'Заявка на разбор',
    'copy'    => 'Заявка на копию шаблона (Excel → приложение)',
    'buy'     => 'Заявка на покупку (Excel → приложение)',
][$kind];
if ($praktikum) {
    $subject = 'Заявка на практикум «Свой первый ИИ-проект за час»';
}
$lines = [
    $subject . ' с ' . $server_host,
    '',
    'Имя:     ' . ($name !== '' ? $name : '(не указано)'),
    'Контакт: ' . $contact,
];
if ($plan !== '') {
    $lines[] = 'Карточка: ' . $plan;
}
if ($page !== '') {
    $lines[] = 'Страница: /' . $page . '/';
}
if ($utm !== '') {
    $lines[] = 'UTM: ' . $utm;
}
if ($praktikum) {
    $lines[] = 'Формат: практикум — собрать приложение и согласовать час разбора';
}
if ($kind === 'copy' && $tpl !== '') {
    $lines[] = 'Шаблон: /' . $tpl . '/';
}
if ($kind === 'copy' && $who !== '') {
    $lines[] = 'Кто: ' . $who;
}
array_push($lines,
    '',
    'Задача:',
    $task !== '' ? $task : '(без описания — смотри файлы)'
);
if ($attachments) {
    $lines[] = '';
    $lines[] = 'Файлы: ' . count($attachments) . ' шт — придут следом.';
}
$body = implode("\n", $lines);

// ── Подтверждение адреса (issue #624) ───────────────────────────────────────
// Заявка на демонстрацию с email-контактом уходит оператору и сборщику не
// сразу: сначала на этот адрес идёт письмо со ссылкой. Причина — сборку делает
// ИИ-агент, и заявка с опечаткой в адресе означает оплаченную сборку, о
// которой никто не узнает. Остальные виды заявок (razbor, express) и
// телеграм-контакты идут как раньше: за ними нет автоматической сборки, а
// лишний шаг там только теряет лид.
//
// Контур, конфигурация и раскладка по серверу — docs/issue-624-double-optin-loop.md.
require_once __DIR__ . '/order-intake.php';

if (order_confirm_needed($kind, $contact)) {
    $pending = order_confirm_start($subject, $body, $contact, $attachments, $server_host);
    // null — контур не сработал (очередь недоступна): заявку не теряем и
    // доставляем обычным путём ниже.
    if ($pending !== null) {
        order_respond($pending['status'], $pending['payload']);
    }
}
// Телефон или телеграм (#1180): письмом не подтвердить — оператору сразу уходит
// заявка со ссылкой; он проверяет контакт и переходом по ссылке отдаёт её в сборку.
if (order_operator_confirm_needed($kind, $contact)) {
    $pending = order_operator_confirm_start($subject, $body, $contact, $attachments, $server_host);
    if ($pending !== null) {
        order_respond($pending['status'], $pending['payload']);
    }
}

// ── Очередь + доставка ──────────────────────────────────────────────────────
// Канал до Telegram-прокси нестабилен (маршрут между дата-центрами теряет
// большинство TCP-соединений), поэтому заявка СНАЧАЛА сохраняется на диск,
// и только потом делается попытка доставить. Не доставилось — доберёт cron
// (order-deliver.php). Посетителю в обоих случаях отвечаем успехом: заявка
// уже не потеряется.
require_once __DIR__ . '/order-lib.php';

$spool = order_spool_dir();
$saved = order_spool_save($spool, [
    'subject' => $subject,
    'body'    => $body,
    'contact' => $contact,
], $attachments);

if ($saved === null) {
    // Спул не записался (нет прав/места) — доставляем в лоб, как раньше;
    // при неудаче честно признаёмся.
    $ok = order_deliver_message($body) && order_deliver_files($attachments, $contact);
    order_mail_copy($subject, $name, $body, $server_host);
    if (!$ok) {
        error_log('order.php: spool недоступен и доставка не удалась');
        order_respond(500, ['ok' => false, 'error' => 'Не смогли доставить заявку. Напишите, пожалуйста, в телеграм @Integrammbot.']);
    }
    order_respond(200, ['ok' => true, 'saved' => true]);
}

// Попытка доставить сразу (2 захода) — в большинстве случаев дойдёт, и cron
// ничего добирать не придётся.
if (order_spool_deliver($saved)) {
    order_spool_cleanup($saved);
}
order_mail_copy($subject, $name, $body, $server_host);

// `saved` — заявка лежит в очереди: только по нему страница шлёт цель `lead`.
order_respond(200, ['ok' => true, 'saved' => true]);
