import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { join, dirname } from 'node:path'
import { tmpdir } from 'node:os'

// Byte-for-byte allowlist of reviewed sources. Never execute a checkout,
// a vendor installer, Composer scripts or an unreviewed release.
const vendors = {
  'sprint.editor': {
    version:'5.2.1',
    files:{
      'include.php':'a32edec80e5d6364d558a0b0dcdf648ddcfcdde8ee715f278fff52b58cadb48a',
      'install/version.php':'09a55a2f9e58bc61565e7d56f0111160ad8e10768e56b364417c4adbca169396',
      'php80.php':'884839bbe955f0e5a0b285f6e6e186e82ea8ea8eebf8b08514e930941a351e45',
      'locale/ru.php':'8dad03fa79708db581efa61fa915b9bd98085a1bfd1df1627c2c4f2993d5e1be',
      'lib/locale.php':'872b7987473e0691fabbee8f72eff83e57f601ba8f282331c0312cc1a2599a75',
      'lib/admineditor.php':'bc20943a86576e906b6a576275ed46a69c232abaa9e64d928bf91fe6da3c4961',
      'events/OnBeforeShowEditorBlocks.php':'8a2a10b34e3a0359d04a05639a8491a09af2011858955b124822793cc4bcae85',
      'events/OnBeforeShowComponentBlocks.php':'403296faee207b55bc954d2b3e15b8fc645be7483106267d52d4c97dba1f82ca',
      'events/OnGetSearchIndex.php':'3e5fe9fd223d99a785629a7449fb59e4c87c98ee143fa95785458c9aa1495510'
    },
    adapter:String.raw`
      $blocks = [
        ['name'=>'htag','value'=>'Свет'],
        ['name'=>'text','value'=>'Черновик','meta'=>['hidden'=>true]],
        ['name'=>'lists','elements'=>[['text'=>'Луч'],['text'=>'Луна']]]
      ];
      $search = \Sprint\Editor\AdminEditor::getSearchIndex(json_encode([
        'version'=>2, 'blocks'=>$blocks, 'layouts'=>[]
      ]));
      foreach (GetModuleEvents('sprint.editor','OnBeforeShowComponentBlocks',true) as $event) {
        ExecuteModuleEventEx($event,[&$blocks]);
      }
      return [$version,trim($search),array_column($blocks,'name'),GetMessage('SPRINT_EDITOR_MODULE_NAME')];
    `,
    expected:['Свет Луч Луна',['htag','lists'],'Редактор для контент-менеджеров']
  },
  'uplab.tilda': {
    version:'3.3.4',
    files:{
      'include.php':'bf3efa18be521f4a964fe4b8423c4d185223a7466b364d366b13beadd6881a4b',
      'install/version.php':'deafe48a4c3c04d7bbb7fbe8b2fe823c8cab45c8308094d566b493ed7ea81187',
      'lang/ru/include.php':'6258cded88111d01c913a7cf44d84e2a66de9723a432238621e0953a1e42b238',
      'lib/helper.php':'8520c70a464b667da3498f84af29156bfb193203bb00a27ca7fc2088a649e5a3',
      'lang/ru/lib/helper.php':'886324682c97ed8a495012bef1d439cc6c77533d3540d77148f00fcb96dae3f3'
    },
    adapter:String.raw`
      $content = '<p>Лампа</p><!--UTilda-->Черновик<!--EndUTilda-->';
      \Uplab\Tilda\Helper::removeCommentedCode($content);
      AddEventHandler('uplab.tilda','onBeforeContentReplace',static function (&$html) {
        $html = str_replace('Лампа','Светильник',$html);
      },200);
      AddEventHandler('uplab.tilda','onBeforeContentReplace',static function (&$html) {
        $html = str_replace('Лампа','Лампа Луч',$html);
      },100);
      \Uplab\Tilda\Helper::checkEventBeforeContentReplace($content);
      return [$version,\Uplab\Tilda\Helper::convert2Win1251($content),GetMessage('uplab.tilda_SETTINGS_TAB_NAME')];
    `,
    expected:['<p>Светильник Луч</p><!--TILDA_COMMENT_REMOVED-->','Настройки доступа к API']
  }
}

const source = process.env.SHOP_TEST_MODULES
const windows = process.platform === 'win32'
for (const [id, vendor] of Object.entries(vendors)) {
  test('Marketplace #1278 · '+id+' '+vendor.version, {skip:!source && 'Укажите SHOP_TEST_MODULES по MARKETPLACE.md'}, t=>{
    const temp = mkdtempSync(join(tmpdir(),'shop-modules-'))
    t.after(()=>rmSync(temp,{recursive:true,force:true,maxRetries:8}))
    const dir = join(temp,'root','local','modules',id)
    for (const [name,digest] of Object.entries(vendor.files)) {
      const bytes = readFileSync(join(source,id,name))
      assert.equal(createHash('sha256').update(bytes).digest('hex'),digest,id+'/'+name)
      const file = join(dir,name)
      mkdirSync(dirname(file),{recursive:true})
      writeFileSync(file,bytes,{flag:'wx'})
    }
    for (const file of ['marketplace.php','php-compat.php']) {
      writeFileSync(join(temp,file),readFileSync(join(import.meta.dirname,file)))
    }
    const path = windows
      ? spawnSync('wsl.exe',['--exec','wslpath','-u',temp],{encoding:'utf8',windowsHide:true,timeout:30000}).stdout.trim()
      : temp
    assert.match(path,/^\/[^:\r\n]+$/)
    mkdirSync(join(temp,'state'))
    // Synthetic registration only, no installer, database or CMS credentials.
    writeFileSync(join(temp,'state',id+'.json'),JSON.stringify({
      identity:['local',path+'/root',id],runtime:{installed:true}
    }))
    writeFileSync(join(temp,'adapter.php'),`<?php
      return static function () {
        require ShopRuntime::$dir.'/install/version.php';
        $version = $arModuleVersion['VERSION'];
        ${vendor.adapter}
      };
    `)
    const args = ['/usr/bin/env','-i','/usr/bin/unshare','--user','--map-root-user','--net',
      '/usr/bin/php','-n','-d','open_basedir='+path,'-d','allow_url_fopen=0',
      '-d','disable_functions=exec,system,passthru,shell_exec,proc_open,popen,pcntl_exec,pcntl_fork',
      path+'/marketplace.php','local',path+'/root',id,path+'/state','export',path+'/adapter.php']
    const result = spawnSync(windows?'wsl.exe':args[0],windows?['--exec',...args]:args.slice(1),
      {windowsHide:true,timeout:30000,encoding:'utf8'})
    assert.ifError(result.error)
    assert.equal(result.status,0,result.stderr)
    assert.deepEqual(JSON.parse(result.stdout),[vendor.version,...vendor.expected])
  })
}
