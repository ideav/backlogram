<?php
declare(strict_types=1);
if (PHP_SAPI !== 'cli') exit;
require __DIR__.'/creators.php';
require __DIR__.'/generate.php';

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
$dir = sys_get_temp_dir().'/formula-test-'.bin2hex(random_bytes(8));
mkdir($dir, 0700);
try {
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
    verifyGeneration(generateFormula($q,$dir,'one',$fake)['spec']['expr']==='a*b' && $tries===2);
    rejectedBy(FormulaUnclear::class, static fn()=>generateFormula($q,$dir,'two',static fn()=>'{'));
    rejectedBy(FormulaUnclear::class, static fn()=>checkedFormula($ok, 'Умножить на тариф за час'));
    rejectedBy(FormulaUnclear::class, static fn()=>checkedFormula(str_replace('Длина','Доставка',$ok), 'по тарифу за кг'));
    $busy = fopen($dir.'/generation.lock','r+');
    flock($busy, LOCK_EX);
    rejectedBy(FormulaBusy::class, static fn()=>generateFormula($q,$dir,'two',$fake));
    fclose($busy);
    for ($i=0;$i<6;$i++) generateFormula($q,$dir,'third',$fake);
    rejectedBy(FormulaBusy::class, static fn()=>generateFormula($q,$dir,'third',$fake));
    verifyGeneration(strpos(file_get_contents($dir.'/generation.lock'), 'third') === false);
    echo "generate OK\n";
} finally {
    if (file_exists($dir.'/generation.lock')) unlink($dir.'/generation.lock');
    rmdir($dir);
}
