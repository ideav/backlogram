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
verifyGeneration($add(9, 'generationStatus') === ['state'=>'waiting', 'position'=>1]);
verifyGeneration(nextFormula($db, $fake));
verifyGeneration($add(9, 'generationStatus')['state']==='done');
echo "generation queue OK\n";
