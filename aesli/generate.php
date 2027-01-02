<?php
declare(strict_types=1);

final class FormulaBusy extends RuntimeException {}
final class FormulaUnclear extends RuntimeException {}

function formulaQuestion($text): string
{
    if (!is_string($text) || mb_strlen($text, 'UTF-8') > 180 || !preg_match('/\p{L}/u', $text)) {
        throw new InvalidArgumentException('Question required');
    }
    $text = preg_replace('~(?:https?://|www\.)\S+|\S*@\S+|\+?\d[\d\s().-]+\d~iu', '…', $text);
    if (!preg_match('/\p{L}/u', $text)) {
        throw new InvalidArgumentException('Question required');
    }
    return trim($text);
}

function formulaRequest(string $question, bool $retry): array
{
    $prompt = $retry ? 'Ты составляешь формулу для калькулятора. Составь JSON на русском. title — название расчёта, unit — единица результата, labels — названия входных величин с единицами. Каждой входной величине соответствует переменная a, b, c, d, e, f по порядку. В expr используй все эти переменные, знаки + - * / и скобки. Не подставляй числа вместо величин. Запрос пользователя: ' : 'Создай калькулятор. Для каждой исходной величины из вопроса сделай отдельное поле на русском языке. В expr буквы по порядку соответствуют полям labels. Пример для стоимости доставки по цене за км и расстоянию с доплатой:
{"title":"Стоимость доставки","unit":"₽","labels":["Цена за км","Расстояние","Доплата"],"expr":"a*b+c"}
Теперь верни JSON для следующего вопроса:
';
    $schema = [
        'type' => 'object', 'additionalProperties' => false,
        'properties' => [
            'title' => ['type' => 'string'],
            'unit' => ['type' => 'string'],
            'labels' => ['type' => 'array', 'items' => ['type' => 'string']],
            'expr' => ['type' => 'string', 'pattern' => '^[a-f()+*/ ^0-9.-]{1,100}$'],
        ],
        'required' => ['title', 'unit', 'labels', 'expr'],
    ];
    return [
        'messages' => [['role' => 'user', 'content' => $prompt . json_encode($question,
            JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR)]],
        'temperature' => 0, 'max_tokens' => 170,
        'response_format' => ['type' => 'json_object', 'schema' => $schema],
    ];
}

function formulaInference(array $request): string
{
    // Fixed local socket. No model settings, URLs, account data or tools from the browser.
    $ch = curl_init('http://localhost/v1/chat/completions');
    curl_setopt_array($ch, [
        CURLOPT_UNIX_SOCKET_PATH => '/run/aesli-model/llama.sock',
        CURLOPT_PROXY => '', CURLOPT_FOLLOWLOCATION => false,
        CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 16, CURLOPT_CONNECTTIMEOUT => 2,
        CURLOPT_HTTPHEADER => ['Content-Type: application/json'],
        CURLOPT_POSTFIELDS => json_encode($request, JSON_THROW_ON_ERROR),
    ]);
    $body = curl_exec($ch);
    if (!$body || curl_getinfo($ch, CURLINFO_RESPONSE_CODE) !== 200) {
        throw new RuntimeException('Model unavailable');
    }
    $choice = json_decode($body, true, 16)['choices'][0] ?? [];
    if (($choice['finish_reason'] ?? '') !== 'stop') {
        throw new FormulaUnclear();
    }
    return $choice['message']['content'] ?? '';
}

function checkedFormula(string $raw, string $question): array
{
    $spec = creatorSpec(json_decode($raw, true, 8, JSON_THROW_ON_ERROR));
    foreach ($spec['labels'] as $key => $label) {
        $label = preg_replace('/^' . chr(97 + $key) . '\s*[:–-]\s*/iu', '', $label);
        $spec['labels'][$key] = $label;
        if (preg_match('/^[a-f]$/iD', $label) || preg_match('/^сумма .* и /iu', $label)) {
            throw new FormulaUnclear();
        }
    }
    if (preg_match('/(?:на|по|и|за|умножить на)\s+(?:цен[аеуы]|тариф|ставк)|цен[аеыу]\s+(?:за|одн)|тариф[ау]?\s+за/iu', $question)) {
        if (!preg_match('/(?:^|[^\p{L}])(?:цен|стоимост|тариф|ставк|руб)|₽/iu', implode(' ', $spec['labels']))) {
            throw new FormulaUnclear();
        }
        preg_match_all('/\d+(?:\.\d+)?/', $spec['expr'], $numbers);
        preg_match_all('/\d+(?:\.\d+)?/', $question, $given);
        if (array_diff($numbers[0], ['0', '1', '2', '3', '100'], $given[0])) {
            throw new FormulaUnclear();
        }
    }
    if (preg_match('/^руб(?:ль|ля|лей)?\.?(?: \(.*\))?$/iuD', $spec['unit'])) {
        $spec['unit'] = '₽';
    }
    return creatorSpec($spec);
}

function generateFormula($text, string $dir, string $client, ?callable $infer = null): array
{
    $infer = $infer ?? 'formulaInference';
    $question = formulaQuestion($text);
    // Only one inference at a time. Store minute counters, never questions.
    $lock = fopen($dir . '/generation.lock', 'c+');
    if (!$lock) {
        throw new RuntimeException();
    }
    try {
        if (!flock($lock, LOCK_EX | LOCK_NB)) {
            throw new FormulaBusy();
        }
        $minute = intdiv(time(), 60);
        $limits = json_decode(stream_get_contents($lock), true);
        if (($limits['minute'] ?? null) !== $minute) {
            $limits = ['minute' => $minute, 'salt' => bin2hex(random_bytes(16)), 'hits' => []];
        }
        $key = hash_hmac('sha256', $client, $limits['salt']);
        $count = $limits['hits'][$key] ?? 0;
        if ($count >= 6 || array_sum($limits['hits']) >= 16) {
            throw new FormulaBusy();
        }
        $limits['hits'][$key] = $count + 1;
        rewind($lock);
        ftruncate($lock, 0);
        fwrite($lock, json_encode($limits, JSON_THROW_ON_ERROR));
        fflush($lock);

        foreach ([false, true] as $retry) {
            try {
                $raw = $infer(formulaRequest($question, $retry));
                return ['spec' => checkedFormula($raw, $question)];
            } catch (JsonException | InvalidArgumentException | FormulaUnclear $e) {
                if ($retry) {
                    throw new FormulaUnclear();
                }
            }
        }
    } finally {
        fclose($lock);
    }
}
