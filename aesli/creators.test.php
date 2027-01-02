<?php
declare(strict_types=1);

if (PHP_SAPI !== 'cli') {
    exit;
}
require __DIR__ . '/creators.php';

function checkCreator(bool $ok, string $message): void
{
    if (!$ok) {
        throw new RuntimeException($message);
    }
}

function deniedCreator(callable $call, string $exception = InvalidArgumentException::class): void
{
    try {
        $call();
    } catch (Throwable $e) {
        if ($e instanceof $exception) {
            return;
        }
        throw $e;
    }
    throw new RuntimeException("Expected $exception");
}

$db = new SQLite3(':memory:');
$as = static fn($id, $role) => static fn($action, $data = []) =>
    creators($db, $id, $role, ['action' => $action] + $data);
$guest = $as(1, 'guest');
$user = $as(2, 'user');
$other = $as(3, 'user');
$admin = $as(4, 'admin');
$spec = ['title' => 'Цена за час', 'unit' => '₽', 'labels' => ['Цена', 'Часы'], 'expr' => 'a/b'];
$draft = ['spec' => $spec, 'values' => [123.4, 4]];
foreach (['save', 'history', 'submit', 'queue', 'approve', 'reject', 'stats'] as $action) {
    deniedCreator(fn() => $guest($action, $draft + ['role' => 'admin', 'uid' => 4]), DomainException::class);
}
foreach (['queue', 'approve', 'reject'] as $action) {
    deniedCreator(fn() => $user($action, ['id' => 1, 'role' => 'admin']), DomainException::class);
}
foreach ([['title' => '<script>'], ['title' => str_repeat('я', 81)], ['unit' => "\n"],
    ['labels' => ['Цена', ' цена']], ['labels' => []], ['labels' => range('a', 'g')], ['expr' => 'alert(1);'],
    ['expr' => str_repeat('a', 201)], ['expr' => null]] as $bad) {
    deniedCreator(fn() => $user('submit', ['spec' => $bad + $spec]));
}
foreach ([[1], [1, INF], [2, '3'], [1, 2, 3]] as $values) {
    deniedCreator(fn() => $user('save', ['values' => $values] + $draft));
}
foreach (['v1.8.0', 'v1.0.8', 'v1.0.0~3', "v1.1.1\n"] as $code) {
    deniedCreator(fn() => $user('submit', ['code' => $code]));
}
deniedCreator(fn() => $user('submit', ['code' => 'v1.1.1'] + $draft));

$single = ['labels' => ['Число']] + $spec;
foreach (['a/0', 'a/(a-a)', 'a/(1-1)', 'sqrt(-1)+a', 'min(a,10^999)', 'a+', 'a b', '(a',
    'a)', '2a', '1..2+a', 'a**2', 'sqrt()', 'round(a,1)', 'min(a)', 'max(a,1,2,3,4,5,6)',
    'constructor(a)', 'a.constructor', 'a+.', 'a+1.', '1', 'b', 'a+c', str_repeat('-', 100) . 'a',
    str_repeat('(', 50) . 'a' . str_repeat(')', 50)] as $expr) {
    deniedCreator(fn() => $user('submit', ['spec' => ['expr' => $expr] + $single]));
}
deniedCreator(fn() => $admin('submit', ['spec' => ['expr' => 'a'] + $spec]));
deniedCreator(fn() => $user('save', ['spec' => ['expr' => 'a+b/0'] + $spec] + $draft));
checkCreator(!$admin('queue')['items'], 'invalid formulas never queued');
foreach (['sqrt(a-500)', '1/(a-2)', 'max(round(1.9),min(6,abs(-4),sqrt(a^4)))', 'a^-2',
    '-a^2', 'a--3', '2.5*a+.5', str_repeat('-', 99) . 'a', 'a/(2^3^2-64)', 'a/(-2^2-4)'] as $expr) {
    checkCreator(creatorSpec(['expr' => $expr] + $single)['expr'] === $expr, "valid $expr");
}
creatorSpec(['expr' => 'min(a,b,c,d,e,f)', 'labels' => range('a', 'f')] + $spec);

$user('save', $draft + ['uid' => 3]);
$saved = $user('history')['items'][0];
checkCreator($saved === $draft + ['date' => $saved['date']] && $saved['date'] >= (time() - 2) * 1000, 'snapshot');
checkCreator(!$other('history', ['uid' => 2])['items'] && !$admin('history')['items'], 'private history');
for ($i = 1; $i <= 51; ++$i) {
    $other('save', ['values' => [$i, 1]] + $draft);
}
$items = $other('history')['items'];
checkCreator(count($items) === 50 && $items[0]['values'][0] === 51 && $items[49]['values'][0] === 2, 'retention');
checkCreator($user('history')['items'] === [$saved], 'other history preserved');
$db->exec("CREATE TEMP TRIGGER abort_trim BEFORE DELETE ON creator_history
    BEGIN SELECT RAISE(ABORT, 'trim failed'); END");
deniedCreator(fn() => $other('save', $draft), Exception::class);
$db->exec('DROP TRIGGER abort_trim');
checkCreator($other('history')['items'] === $items, 'failed trim rolls back save');

$pending = $user('submit', ['spec' => $spec + ['values' => [123.4, 4]], 'status' => 'approved'] + $draft);
$id = $pending['id'];
checkCreator($pending['status'] === 'pending' && !$guest('feed')['items'], 'approval required');
checkCreator($user('submit', $draft) === $pending, 'idempotent submission');
deniedCreator(fn() => $other('submit', $draft));
checkCreator($admin('queue')['items'] === [['id' => $id, 'fresh' => false, 'spec' => $spec]], 'safe queue');
$event = ['id' => $id, 'kind' => 'view', 'visit' => 'a123456789abcdef'];
$guest('event', $event);
$admin('approve', ['id' => $id]);
deniedCreator(fn() => $admin('reject', ['id' => $id]));
$second = $other('submit', ['code' => 'v1.0.0']);
$admin('reject', ['id' => $second['id']]);
checkCreator(!$admin('queue')['items'] && $other('stats')['items'][0]['status'] === 'rejected', 'reject');
checkCreator($guest('feed')['items'] === [['id' => $id, 'fresh' => true, 'spec' => $spec]], 'public fields');
checkCreator(!$admin('stats')['items'], 'admin has no tools yet');
deniedCreator(fn() => $guest('event', ['kind' => 'unknown'] + $event));
deniedCreator(fn() => $guest('event', ['visit' => 'personal data'] + $event));
$user('event', $event);
checkCreator($user('stats')['items'][0]['view'] === 0, 'ignore pending and author');
foreach (['view', 'open', 'change', 'save'] as $step) {
    $guest('event', ['kind' => $step] + $event);
    $guest('event', ['kind' => $step, 'visit' => strtoupper($event['visit'])] + $event);
}
$stats = $user('stats')['items'];
checkCreator(count($stats) === 1 && $stats[0]['status'] === 'approved', 'own tools');
foreach (['view', 'open', 'change', 'save'] as $step) {
    checkCreator($stats[0][$step] === 1, "unique $step");
}
$db->exec("UPDATE creator_events SET day = day - 29");
$guest('event', $event);
checkCreator($user('stats')['items'][0]['view'] === 2, 'next day counts');
$db->exec("UPDATE creator_events SET day = day - 1 WHERE kind = 'open'");
checkCreator($user('stats')['items'][0]['open'] === 0, '30 days inclusive');
for ($i = 2; $i < 20; ++$i) {
    $guest('event', ['visit' => sprintf('%016x', $i)] + $event);
}
checkCreator(!$guest('feed')['items'][0]['fresh'], 'initial impressions complete');
checkCreator($db->querySingle('SELECT count(*) FROM creator_events') === 22, 'expired events removed');
$db->exec("WITH RECURSIVE seq(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM seq WHERE i < 5000)
    INSERT INTO creator_events SELECT CAST(strftime('%s','now') AS INTEGER)/86400,
        $id, 'open', printf('%016x',i) FROM seq");
$guest('event', ['kind' => 'open'] + $event);
checkCreator($user('stats')['items'][0]['open'] === 5000, 'daily limit');

// A prolific author must leave room for a newcomer and established tools.
for ($i = 0; $i < 101; ++$i) {
    $admin('submit', ['spec' => ['title' => "Расчёт $i"] + $spec]);
}
$new = $other('submit', ['code' => 'v1.7.7']);
$admin('approve', ['id' => $new['id']]);
$feed = $guest('feed')['items'];
checkCreator(count($feed) === 100 && $feed[0]['fresh'] && $feed[1]['id'] === $id, 'mixed feed');
checkCreator(in_array($new['id'], array_column(array_slice($feed, 0, 3), 'id'), true), 'new author');
echo "creators OK\n";
