<?php
declare(strict_types=1);
if (PHP_SAPI !== 'cli') exit;
require __DIR__.'/creators.php';
require __DIR__.'/queue.php';

function verifyGeneration($condition): void {
    if (!$condition) throw new RuntimeException('Unexpected generation result');
}
function rejectedBy(string $type, callable $test): void {
    try { $test(); } catch (Throwable $ex) {
        if ($ex instanceof $type) return;
        throw $ex;
    }
    throw new RuntimeException("Expected $type");
}
$q = 'Площадь участка example@example.org, +7 999 111 22 33';
$ok = '{"title":"Площадь участка","unit":"м²","labels":["Длина","Ширина"],"expr":"a*b"}';
$tries = 0;
$fake = static function ($data) use (&$tries, $ok) {
    verifyGeneration(strpos($data['messages'][0]['content'], 'example') === false);
    verifyGeneration(strpos($data['messages'][0]['content'], '999') === false);
    return ++$tries === 1 ? str_replace('a*b', 'a/0', $ok) : $ok;
};
foreach (['', [], 'a'.str_repeat('1',180), 'a@b.ru'] as $bad) {
    rejectedBy(InvalidArgumentException::class, static fn()=>formulaQuestion($bad));
}
verifyGeneration(generateFormula($q,$fake)['spec']['expr']==='a*b' && $tries===2);
rejectedBy(FormulaUnclear::class, static fn()=>generateFormula($q,static fn()=>'{'));
rejectedBy(FormulaUnclear::class, static fn()=>checkedFormula($ok, 'Умножить на тариф за час'));
rejectedBy(FormulaUnclear::class, static fn()=>checkedFormula(str_replace('Длина','Доставка',$ok), 'по тарифу за кг'));

// Upgrade a populated legacy queue twice, retaining the pending row.
$legacy = tempnam(sys_get_temp_dir(), 'aesli-test-');
try {
    $old = new SQLite3($legacy);
    $old->exec("CREATE TABLE jobs (id INTEGER PRIMARY KEY AUTOINCREMENT, ticket TEXT UNIQUE NOT NULL,
        owner TEXT NOT NULL, client TEXT NOT NULL, created INTEGER NOT NULL, question TEXT NOT NULL,
        state TEXT NOT NULL DEFAULT 'waiting', result TEXT, finished INTEGER,
        attempts INTEGER NOT NULL DEFAULT 0, ready INTEGER NOT NULL DEFAULT 0)");
    $old->exec("INSERT INTO jobs(ticket,owner,client,created,question) VALUES('t','o','c'," . time() . ",'example')");
    $old->close();
    for ($i = 0; $i < 2; $i++) {
        $upgraded = formulaQueue($legacy);
        verifyGeneration(formulaStatus($upgraded, 't', 'o')['etaSeconds'] === 7);
        $upgraded->close();
    }
} finally {
    unlink($legacy);
}
$db = formulaQueue(':memory:');
$add = static function (int $n, string $action = 'generate', string $user = 'guest:1', ?int $secret = null) use ($db, $q) {
    return processTicket($db, [
        'ticket' => sprintf('%032x', $n), 'action' => $action, 'question' => $q,
    ], $user, sprintf('%064x', $secret ?? $n), 'same-ip');
};
verifyGeneration($add(1)['position'] === 1);
verifyGeneration($add(2)['position'] === 2);
verifyGeneration($add(3)['position'] === 3);
verifyGeneration($add(1)['position'] === 1 && $db->querySingle('SELECT count(*) FROM jobs') === 3);
rejectedBy(DomainException::class, static fn() => $add(1, 'generationStatus', 'guest:1', 2));
rejectedBy(DomainException::class, static fn() => $add(1, 'generationStatus', 'user:2'));
rejectedBy(InvalidArgumentException::class, static fn() => formulaQuestion("Area\0width"));
$observe = static function () use ($add, $ok) {
    verifyGeneration($add(1, 'generationStatus')['state'] === 'running');
    verifyGeneration($add(3, 'generationStatus')['position'] === 3);
    return $ok;
};
verifyGeneration(nextFormula($db, $observe));
verifyGeneration($add(1, 'generationStatus')['spec']['expr'] === 'a*b');
verifyGeneration($db->querySingle('SELECT question FROM jobs WHERE id=1') === '');
verifyGeneration($add(2, 'generationStatus')['position'] === 1);
$offline = static function () { throw new RuntimeException(); };
foreach ([3,12] as $delay) {
    $now = time();
    verifyGeneration(!nextFormula($db, $offline));
    verifyGeneration($db->querySingle('SELECT ready FROM jobs WHERE id=2') >= $now + $delay);
    verifyGeneration(!nextFormula($db, $fake) && $add(3, 'generationStatus')['position'] === 2);
    $db->exec('UPDATE jobs SET ready=0 WHERE id=2');
}
verifyGeneration(nextFormula($db, $fake) && $add(2, 'generationStatus')['state'] === 'done');
$db->exec("UPDATE jobs SET state='running' WHERE id=3");
verifyGeneration(nextFormula($db, static fn() => '{}'));
verifyGeneration($add(3, 'generationStatus')['state'] === 'unclear');
$add(4);
$add(5);
$add(6);
rejectedBy(FormulaBusy::class, static fn() => $add(7));
verifyGeneration($add(6)['position'] === 3);
$db->exec('UPDATE jobs SET created=1,finished=CASE WHEN finished IS NOT NULL THEN 1 END');
expireFormulas($db);
verifyGeneration($db->querySingle('SELECT count(*) FROM jobs') === 0);
rejectedBy(DomainException::class, static fn() => $add(1, 'generationStatus'));
// Expiry during inference must never deliver the old answer to a new owner.
$add(8);
nextFormula($db, static function () use ($db, $add, $ok) {
    $db->exec('UPDATE jobs SET created=1');
    $add(9);
    return $ok;
});
verifyGeneration($add(9, 'generationStatus')['position'] === 1);
verifyGeneration(nextFormula($db, $fake));
verifyGeneration($add(9, 'generationStatus')['state']==='done');
$db->exec('UPDATE jobs SET started=finished-9 WHERE finished IS NOT NULL');
verifyGeneration($add(10)['etaSeconds'] === 9);
verifyGeneration($add(11)['etaSeconds'] === 18);
rejectedBy(DomainException::class, static fn() => $add(10, 'cancelGeneration', 'guest:1', 11));
rejectedBy(DomainException::class, static fn() => $add(10, 'cancelGeneration', 'user:2'));
verifyGeneration($add(10, 'cancelGeneration')['state'] === 'cancelled');
verifyGeneration($add(10, 'cancelGeneration')['state'] === 'cancelled' && $add(10)['state'] === 'cancelled');
verifyGeneration($db->querySingle("SELECT question FROM jobs WHERE state='cancelled'") === '');
verifyGeneration($add(11)['etaSeconds'] === 9);
verifyGeneration(nextFormula($db, static function () use ($ok, $add) {
    verifyGeneration($add(11, 'cancelGeneration')['state'] === 'running');
    return $ok;
}));
verifyGeneration($add(11, 'cancelGeneration')['state'] === 'done');
$add(12);
verifyGeneration(!nextFormula($db, $offline));
verifyGeneration($add(12, 'cancelGeneration')['state'] === 'cancelled');
verifyGeneration(!nextFormula($db, $fake));
echo "generation queue OK\n";
