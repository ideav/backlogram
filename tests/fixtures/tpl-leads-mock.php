<?php
/**
 * Мок API таблицы «Лид» базы my (bl#1187) для tests/issue-1187-tpl-contact.test.mjs.
 *
 *   php -S 127.0.0.1:PORT tests/fixtures/tpl-leads-mock.php
 *
 * Состояние — JSON-файл MOCK_STATE: {"next": id, "rows": {id: {"val": контакт, "reqs": {реквизит: значение}}}}.
 * Повторяет то, на что опирается tpl-lib.php (проверено на живом API 16.12):
 * X-Authorization, xsrf, _m_new/_m_set с t<id>=значение и _xsrf, чтение
 * object/241823?JSON_KV с F_<id> (точно, «%» — непусто, «!%» — пусто), F_I,
 * FR_/TO_ (диапазон, оба нужны), LIMIT; пустая выборка — без «&object_reqs».
 */

const TABLE = 241823;
const REQS  = [241826, 241828, 241830, 241832, 241834, 241836, 241838, 241840, 241842, 241844, 241846, 241848];

header('Content-Type: application/json');
$path  = (string) parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH);
$file  = (string) getenv('MOCK_STATE');
$state = is_file($file) ? json_decode((string) file_get_contents($file), true) : null;
$state = is_array($state) ? $state : ['next' => 300000, 'rows' => []];
$save  = static function () use (&$state, $file): void {
    file_put_contents($file, json_encode($state, JSON_UNESCAPED_UNICODE), LOCK_EX);
};

if (($_SERVER['HTTP_X_AUTHORIZATION'] ?? '') !== 'leads-test-key') {
    http_response_code(401);
    echo json_encode(['error' => 'auth']);
    exit;
}
if ($path === '/my/xsrf') {
    echo json_encode(['_xsrf' => 'x1', 'user' => 'leads-bot', 'role' => 'leads']);
    exit;
}
$isPost = ($_SERVER['REQUEST_METHOD'] ?? 'GET') === 'POST';
if ($isPost && ($_POST['_xsrf'] ?? '') !== 'x1') {
    http_response_code(403);
    echo json_encode(['error' => 'xsrf']);
    exit;
}

if ($isPost && $path === '/my/_m_new/' . TABLE) {
    $id = ++$state['next'];
    $row = ['val' => (string) ($_POST['t' . TABLE] ?? ''), 'reqs' => []];
    foreach (REQS as $r) {
        $row['reqs'][$r] = (string) ($_POST['t' . $r] ?? '');
    }
    $state['rows'][$id] = $row;
    $save();
    echo json_encode(['id' => $id, 'obj' => $id, 'val' => $row['val']]);
    exit;
}
if ($isPost && preg_match('#^/my/_m_set/(\d+)$#', $path, $m)) {
    if (!isset($state['rows'][$m[1]])) {
        http_response_code(404);
        echo json_encode(['error' => 'no object']);
        exit;
    }
    foreach (REQS as $r) {
        if (array_key_exists('t' . $r, $_POST)) {
            $state['rows'][$m[1]]['reqs'][$r] = (string) $_POST['t' . $r];
        }
    }
    $save();
    echo json_encode(['id' => 1, 'obj' => (int) $m[1]]);
    exit;
}
if (!$isPost && $path === '/my/object/' . TABLE) {
    $match = static function (string $value, string $filter): bool {
        if ($filter === '%') return $value !== '';
        if ($filter === '!%') return $value === '';
        return $value === $filter;
    };
    $objects = [];
    $reqs    = [];
    foreach ($state['rows'] as $id => $row) {
        if (isset($_GET['F_I']) && (string) $id !== $_GET['F_I']) continue;
        if (isset($_GET['F_' . TABLE]) && !$match($row['val'], $_GET['F_' . TABLE])) continue;
        $ok = true;
        foreach (REQS as $r) {
            $v = (string) ($row['reqs'][$r] ?? '');
            if (isset($_GET['F_' . $r]) && !$match($v, $_GET['F_' . $r])) $ok = false;
            if (isset($_GET['FR_' . $r], $_GET['TO_' . $r])
                && ($v === '' || (int) $v < (int) $_GET['FR_' . $r] || (int) $v > (int) $_GET['TO_' . $r])) $ok = false;
        }
        if (!$ok) continue;
        $objects[] = ['id' => (string) $id, 'up' => '1', 'val' => $row['val'], 'base' => (string) TABLE];
        $reqs[(string) $id] = array_map(static fn($r) => (string) ($row['reqs'][$r] ?? ''), REQS);
    }
    $out = [
        'type' => ['id' => TABLE, 'val' => 'Лид'],
        '&main.a.&uni_obj.&uni_obj_head' => ['typ' => array_map('strval', REQS)],
    ];
    if ($objects) {
        $out['object'] = $objects;
        $out['&object_reqs'] = $reqs;
    }
    echo json_encode($out, JSON_UNESCAPED_UNICODE);
    exit;
}
http_response_code(404);
echo json_encode(['error' => 'not mocked: ' . $path]);
