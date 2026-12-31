import {build} from 'esbuild'
import {readFile,writeFile} from 'node:fs/promises'
const dir='public/harada/'
const {outputFiles}=await build({entryPoints:[dir+'app.mjs'],bundle:true,format:'iife',write:false})
let html=await readFile(dir+'index.html','utf8')
for(const name of ['style','wizard','tracker']){
  const css=await readFile(dir+name+'.css','utf8')
  html=html.replace('<link rel="stylesheet" href="./'+name+'.css">',()=>'<style>'+css+'</style>')
}
await writeFile(process.argv[2],html.replace('<script type="module" src="./app.mjs"></script>',()=>'<script>'+outputFiles[0].text+'</script>'))
