import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const read = path => readFileSync(new URL('../public/'+path,import.meta.url),'utf8')
const landing='internet-magazin.html'
const guide='migraciya-magazina.html'

test('#1278 страницы магазина связаны, адреса и иллюстрации существуют',()=>{
  for(const [page,other] of [[landing,guide],[guide,landing]]){
    const html=read(page)
    assert.ok(html.includes('href="'+other+'"'))
    assert.ok(html.includes('rel="canonical" href="https://ideav.ru/'+page+'"'))
    assert.equal(read('sitemap.xml').split('<loc>https://ideav.ru/'+page+'</loc>').length,2)
    for(const [,path] of html.matchAll(/<img[^>]+src="([^"]+)"/g)){
      assert.match(path,/^shop-guide\/(?:[a-z]+\.png|ut-[a-z]+\.webp)$/)
      const bytes=readFileSync(new URL('../public/'+path,import.meta.url))
      if(path.endsWith('.webp')) assert.equal(bytes.toString('ascii',8,12),'WEBP')
      else assert.equal(bytes.readUInt32BE(),0x89504e47)
    }
    for(const [,id] of html.matchAll(/href="#([^"]+)"/g)) assert.ok(html.includes('id="'+id+'"'))
  }
})
test('#1278 перенос охватывает настройку 1С и откат, без ключей и рабочих адресов',()=>{
  const html=read(guide)
  assert.equal(html.match(/<section id="step-/g).length,10)
  assert.equal(html.match(/<figure>/g).length,7)
  assert.match(html,/1c_exchange\.php/)
  assert.match(html,/Если нужно вернуться/)
  assert.doesNotMatch(html,/Bearer |127\.0\.0\.1|localhost|SHOP_1C_TOKEN=|\/rest\/\d+\//)
})
test('#1278 доступ к витрине и кабинету без писем',()=>{
  const html=read(landing)
  const hero=html.slice(html.indexOf('<main>'),html.indexOf('<section id="features"'))
  assert.ok(hero.includes('href="https://demo-shop.domains.ideav.ru/start">Попробовать бесплатно'))
  assert.ok(hero.includes('href="https://demo-shop.domains.ideav.ru/admin">Открыть админку'))
  assert.ok(hero.includes('href="https://ideav.ru/my/?shop=1">Купить'))
  assert.match(html,/Демо на час/)
  assert.doesNotMatch(html,/mailto:|showCart\(|type="checkbox"|Обсудить запуск/)
})

test('#1278 шесть экранов УТ открываются с сайта в шаге 4',()=>{
  const step=read(guide).split('<section id="step-4">')[1].split('</section>')[0]
  for(const name of ['enable','connect','price','catalog','orders','status']){
    const path='shop-guide/ut-'+name+'.webp'
    assert.ok(step.includes('src="'+path+'"'))
    assert.ok(step.includes('href="'+path+'"'))
  }
  assert.ok(step.indexOf('логин <code>1c</code>')>0)
  assert.ok(step.indexOf('логин <code>1c</code>')<step.indexOf('ut-connect.webp'))
  assert.match(step,/Проверить соединение/)
  assert.match(step,/Выполнить обмен/)
  assert.ok(step.includes('42Clouds'))
})
