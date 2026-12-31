<?php
declare(strict_types=1);
header('Cache-Control: private, no-store');
header('Referrer-Policy: no-referrer');
header('X-Content-Type-Options: nosniff');
header("Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
if ($_SERVER['REQUEST_METHOD'] === 'GET') {
    header('Content-Type: text/html; charset=utf-8');
    readfile(__DIR__.'/harada.html');
    exit;
}
header('Content-Type: application/json; charset=utf-8');
function reply(array $data, int $code=200): never {
    http_response_code($code);
    echo json_encode($data, JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR);
    exit;
}
function denied(): never { reply(['error'=>'Требуется вход в личный кабинет'],403); }
if ($_SERVER['REQUEST_METHOD'] !== 'POST' || ($_SERVER['HTTP_ORIGIN'] ?? '') !== 'https://ideav.ru'
    || ($_SERVER['CONTENT_TYPE'] ?? '') !== 'application/json') denied();
$op = $_GET['op'] ?? '';
if (!in_array($op,['status','create','save','sync','invite','revoke','read','delete'],true)) denied();
umask(0077);
$base=dirname(__DIR__,2).'/users';
$raw=file_get_contents('php://input',false,null,0,2000001);
if (strlen($raw)>2000000) reply(['error'=>'Превышен размер карты'],413);
$body=json_decode($raw);
if (!is_object($body)) denied();
$session=$_COOKIE['idb_my'] ?? '';
$info=['harada'=>true,'cabinet'=>true,'connected'=>true,'owner'=>false,'signedIn'=>false];
if ($op==='read') {
    if (!is_string($body->token??null) || !preg_match('/^([1-9][0-9]{0,15})\.[a-f0-9]{64}$/D',$body->token,$parts)) denied();
    $id=$parts[1];
} else {
    if (!is_string($session) || !preg_match('/^[a-zA-Z0-9._-]{20,256}$/D',$session)) {
        if ($op==='status') reply($info);
        denied();
    }
    $ch=curl_init('https://ideav.ru/my/xsrf?JSON=1');
    curl_setopt_array($ch,[CURLOPT_RETURNTRANSFER=>true,CURLOPT_TIMEOUT=>8,
        CURLOPT_COOKIE=>'idb_my='.$session,CURLOPT_FOLLOWLOCATION=>false]);
    $who=json_decode((string)curl_exec($ch));
    if (curl_getinfo($ch,CURLINFO_HTTP_CODE)!==200 || empty($who->_xsrf) || empty($who->user)
        || strtolower($who->user)==='guest' || !preg_match('/^[1-9][0-9]{0,15}$/D',(string)($who->id??''))) {
        if ($op==='status') reply($info);
        denied();
    }
    $id=(string)$who->id;
    $info['binding']=hash('sha256','harada:'.$id.':'.$session);
    if ($op!=='status' && (!is_string($body->binding??null) || !hash_equals($info['binding'],$body->binding)))
        reply(['error'=>'Кабинет изменился. Обновите страницу'],409);
    $info['signedIn']=true;
}
$dir=$base.'/'.$id;
if (!is_dir($dir)) {
    if ($op==='status') reply($info);
    if ($op!=='create') denied();
    if (!mkdir($dir,0700) && !is_dir($dir)) reply(['error'=>'Нет доступа к хранилищу'],503);
}
$lock=fopen($dir.'/lock','c');
if (!$lock || !flock($lock,LOCK_EX)) reply(['error'=>'Хранилище занято'],503);
$file=$dir.'/map.json';
$row=is_file($file)?json_decode(file_get_contents($file),false,512,JSON_THROW_ON_ERROR):null;
function persist(object $row): void {
    global $file;
    $data=json_encode($row,JSON_UNESCAPED_UNICODE|JSON_THROW_ON_ERROR);
    if (file_put_contents($file.'.new',$data)!==strlen($data) || !rename($file.'.new',$file))
        reply(['error'=>'Не удалось сохранить карту'],503);
}
if ($op==='read') {
    if (empty($row->mentor) || !hash_equals($row->mentor,hash('sha256',$body->token))) denied();
    $s=$row->state;
    unset($s->context,$s->template,$s->cursor,$s->confirmed);
    foreach ($s->marks as $m) unset($m->comment);
    reply(['state'=>$s]);
}
if ($op==='status') {
    if ($row) $info=array_merge($info,['owner'=>true,'state'=>$row->state,'revision'=>$row->revision,'pending'=>$row->pending]);
    reply($info);
}
if (!$row && $op!=='create') denied();
if ($op==='invite' || $op==='revoke') {
    $token=$op==='invite'?$id.'.'.bin2hex(random_bytes(32)):null;
    $row->mentor=$token?hash('sha256',$token):null;
    persist($row);
    reply(['token'=>$token]);
}
if ($op==='create' ? !!$row : ($body->revision??null)!==$row->revision)
    reply(['error'=>'Карта изменилась. Обновите страницу'],409);
if ($op==='delete') {
    foreach (['map.json','map.json.new','checkpoint.json','checkpoint.json.new'] as $name)
        if (is_file($dir.'/'.$name) && !unlink($dir.'/'.$name)) reply(['error'=>'Не удалось удалить копию'],503);
    reply(['deleted'=>true]);
}
$state=$op==='sync'?$row->state:($body->state??null);
if (($state->step??0)!==9) denied();
// One process per write, serialized by the account lock. No secrets in argv or logs.
$proc=proc_open(['/usr/bin/node',__DIR__.'/cabinet.mjs'],[0=>['pipe','r'],1=>['pipe','w'],2=>['file','/dev/null','a']],$pipes,$dir,[]);
if (!is_resource($proc)) reply(['error'=>'Сборка недоступна'],503);
fwrite($pipes[0],json_encode(['session'=>$session,'ownerId'=>$id,'state'=>$state],JSON_THROW_ON_ERROR));
fclose($pipes[0]);
$result=json_decode(stream_get_contents($pipes[1]));
fclose($pipes[1]);
proc_close($proc);
if (empty($result->valid)) reply(['error'=>'Проверьте данные карты'],400);
$row??=(object)['revision'=>0];
$row->state=$state;
$row->revision++;
$row->pending=empty($result->url);
persist($row);
reply(['revision'=>$row->revision,'pending'=>$row->pending,'url'=>$result->url??null,'stage'=>$result->stage??null]);
