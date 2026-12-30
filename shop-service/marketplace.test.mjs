import test from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {randomUUID} from 'node:crypto'
import {mkdtempSync, rmSync, mkdirSync, writeFileSync, readFileSync, copyFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {once} from 'node:events'
import {createShop} from './server.mjs'

const wsl = process.platform === 'win32' && process.env.SHOP_TEST_WSL_PHP === '1'
function php(...args) {
  return spawnSync(wsl ? 'wsl.exe':'php',wsl ? ['--exec','php',...args] : args,
    {cwd:import.meta.dirname,encoding:'utf8',timeout:30000,windowsHide:true})
}
const skip = !wsl && php('-v').error?.code === 'ENOENT' && 'Для проверки нужен PHP CLI'
test('PHP #1278 · жизненный цикл, изоляция и доставка снимков магазина', {skip}, async t=>{
  const base = mkdtempSync(join(tmpdir(),'php-shop-'))
  const path = wsl ? spawnSync('wsl.exe',['--exec','wslpath','-u',base],{encoding:'utf8',windowsHide:true}).stdout.trim() : base
  assert.ok(path)
  mkdirSync(join(base,'second'))
  let server
  t.after(async ()=>{
    if (server) await new Promise(resolve=>server.close(resolve))
    rmSync(base,{recursive:true,force:true})
  })
  const id = 'example.stock'
  function run(args,{mode='local',root='fixtures-php',dir=path,module=id,fail=false}={}) {
    const r = php('marketplace.php',mode,root,module,dir,...args)
    assert.ifError(r.error)
    if (fail) {
      assert.equal(r.status,1,r.stderr)
      return
    }
    assert.equal(r.status,0,r.stderr)
    return JSON.parse(r.stdout)
  }
  run(['install'],{module:'../bad',fail:true})
  run(['status'],{mode:'core',fail:true})
  run(['export','fixtures-php/adapter.php'],{fail:true})
  assert.equal(run(['install']).installed,true)
  run(['install'],{fail:true})
  assert.equal(run(['status'],{dir:path+'/second'}).installed,false)
  const exportArgs = ['export','fixtures-php/adapter.php']
  const pkg = run(exportArgs)
  assert.equal(pkg.label,'Осталось на складе')
  assert.equal(pkg.version,1)
  for (const key of Object.keys(process.env)) if (/^(SHOP_|YOOKASSA_|SMTP_)/.test(key)) delete process.env[key]
  const token = randomUUID()
  server = createShop({token,database:join(base,'shop.sqlite')})
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  async function call(route,data,method=data?'POST':'GET'){
    const res = await fetch('http://127.0.0.1:'+server.address().port+'/api/'+route,
      {method,headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},body:JSON.stringify(data)})
    const reply = await res.json()
    assert.equal(res.status,200,JSON.stringify(reply))
    return reply
  }
  await call('products',{name:'Тест',price:100,stock:5})
  const sync = ['sync',path+'/shop.sqlite']
  // Simulate a remote side effect followed by a failed acknowledgement on the first delivery.
  copyFileSync(join(base,'shop.sqlite'),join(base,'other.sqlite'))
  writeFileSync(join(base,'reject.php'),`<?php return static function($event,$params) {
    file_put_contents(__DIR__.'/events.txt',$params['EVENT_ID'].PHP_EOL,FILE_APPEND);
    return false;
  };`)
  const failedSync = [...sync,path+'/reject.php']
  run(failedSync,{fail:true})
  run(['sync',path+'/other.sqlite'],{fail:true})
  run(failedSync,{fail:true})
  const events = readFileSync(join(base,'events.txt'),'utf8').trim().split(/\r?\n/)
  assert.equal(events.length,2)
  assert.match(events[0],/^[a-f0-9]{64}$/)
  assert.equal(events[0],events[1])
  assert.equal(run(sync).sent,1)
  assert.equal(run(sync).sent,0)
  await call('orders',{requestId:randomUUID(),name:'Покупатель',phone:'70000000000',method:'pickup',
    items:[{id:1,quantity:1,price:100}]})
  run([...sync,'fixtures-php/adapter.php'],{fail:true})
  assert.equal(run(sync).sent,2)
  assert.equal(run(sync).sent,0)
  const next = run(exportArgs)
  assert.equal(next.version,4)
  assert.equal(next.limit,4)
  assert.match(next.description,/товаров — 2, заказов — 1/)
  for (const release of [pkg,next]) {
    await call('extensions',{action:'import',package:release},'PUT')
    const {revision} = (await call('extensions')).find(row=>row.id===id)
    await call('extensions',{action:release===pkg?'install':'update',version:release.version,id,revision},'PUT')
    assert.deepEqual((await call('shop')).widgets,[{kind:'stock',label:release.label,limit:release.limit}])
  }
  assert.equal(run(['uninstall']).installed,false)
  run(exportArgs,{fail:true})
  assert.equal(run(['install']).installed,true)
  assert.equal(run(exportArgs).version,1)
  // A local prolog double proves core mode selects the loader without loading the compatibility classes.
  const folder = join(base,'cms','bitrix','modules','main','include')
  mkdirSync(folder,{recursive:true})
  writeFileSync(join(folder,'prolog_before.php'), String.raw`<?php
    namespace Bitrix\Main;
    class ModuleManager { public static function isModuleInstalled($id) { return $id === 'example.stock'; } }
    class Loader { public static function includeModule($id) { define('TEST_ID',$id); return true; } }
  `)
  writeFileSync(join(base,'core.php'),"<?php return static fn()=>['id'=>TEST_ID];")
  mkdirSync(join(base,'core-state'))
  const core = {mode:'core',root:path+'/cms',dir:path+'/core-state'}
  run(['status'],{...core,dir:path+'/second',fail:true})
  run(['install'],{...core,fail:true})
  assert.deepEqual(run(['export',path+'/core.php'],core),{id})
})
