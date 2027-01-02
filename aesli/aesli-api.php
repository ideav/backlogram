<?php
// Separate from the public document root, including SQLite journal files.
declare(strict_types=1);
ini_set('display_errors', '0');
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');

function aesliSession(): array {
    $token = $_COOKIE['idb_aesli'] ?? '';
    if (!is_string($token) || !preg_match('/^[a-zA-Z0-9._-]{1,512}$/D', $token)) {
        throw new DomainException();
    }
    $ch = curl_init('https://ideav.ru/aesli/xsrf?JSON');
    curl_setopt_array($ch, [
        CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 6,
        CURLOPT_CONNECTTIMEOUT => 3, CURLOPT_FOLLOWLOCATION => false,
        CURLOPT_COOKIE => 'idb_aesli=' . $token,
    ]);
    $raw = curl_exec($ch);
    if (!$raw || curl_getinfo($ch, CURLINFO_RESPONSE_CODE) !== 200) {
        throw new RuntimeException();
    }
    return json_decode($raw, true, 16, JSON_THROW_ON_ERROR);
}

try {
    if ($_SERVER['REQUEST_METHOD'] !== 'POST' ||
        ($_SERVER['HTTP_ORIGIN'] ?? '') !== 'https://ideav.ru' ||
        ($_SERVER['CONTENT_TYPE'] ?? '') !== 'application/json') {
        throw new DomainException();
    }
    $input = json_decode(file_get_contents('php://input', false, null, 0, 8193), true, 10, JSON_THROW_ON_ERROR);
    if (!is_array($input) || ($_SERVER['CONTENT_LENGTH'] ?? 0) > 8192) {
        throw new InvalidArgumentException();
    }
    $auth = aesliSession();
    $uid = (int)($auth['id'] ?? 0);
    $role = $auth['role'] ?? '';
    if (!$uid || !in_array($role, ['guest','user','admin'], true) ||
        empty($auth['_xsrf']) || !hash_equals($auth['_xsrf'], $_SERVER['HTTP_X_AESLI_TOKEN'] ?? '')) {
        throw new DomainException();
    }
    $dir = dirname(__DIR__, 2) . '/aesli-private';
    require_once $dir . '/creators.php';
    umask(0077);
    if (in_array($input['action'] ?? null, ['generate', 'generationStatus', 'cancelGeneration'], true)) {
        require_once $dir . '/queue.php';
        $client = $role === 'guest' ? 'ip:' . $_SERVER['REMOTE_ADDR'] : 'user:' . $uid;
        $result = processTicket(formulaQueue(), $input, $role . ':' . $uid,
            $_SERVER['HTTP_X_AESLI_TAB'] ?? '', $client);
        echo json_encode($result, JSON_THROW_ON_ERROR);
        exit;
    }
    $db = new SQLite3($dir . '/authors.sqlite');
    $db->enableExceptions(true);
    $db->busyTimeout(2500);
    echo json_encode(creators($db, $uid, $role, $input), JSON_THROW_ON_ERROR);
} catch (FormulaBusy $e) {
    http_response_code(429);
    header('Retry-After: 10');
    echo '{"error":true}';
} catch (FormulaUnclear $e) {
    http_response_code(422);
    echo '{"error":true}';
} catch (Throwable $e) {
    $status = $e instanceof DomainException ? 403 :
        (($e instanceof InvalidArgumentException || $e instanceof JsonException) ? 400 : 503);
    http_response_code($status);
    echo '{"error":true}';
}
