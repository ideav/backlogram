import {h,day,map,theme,views,palettes} from './ui.mjs'
import {wizard,example,newDraft} from './wizard.mjs'
import {tracker} from './tracker.mjs'
import {edit,modal,button,proposal} from './edit.mjs'
import {validate} from './model.mjs'

const main=document.querySelector('main'), status=document.querySelector('#status')
const key='harada.v1'
const cabinet=location.pathname==='/harada.php'
let signedIn=false,pendingSync=false,binding
function accountLinks(){
  return row(h('a',{class:'primary link',href:'/start.html#reg',target:'_blank',rel:'noopener'},'Зарегистрироваться'),
    h('a',{class:'link',href:'/start.html',target:'_blank',rel:'noopener'},'Войти'),
    button('Я вошёл · обновить',()=>location.reload()))
}
const mentor=location.hash.startsWith('#mentor=')?location.hash.slice(8):''
const readonly=!!mentor
let state=newDraft(),resumeDraft=false
let page='Сегодня',undo,service=false,connected=false,owner=false,revision=0,queue=Promise.resolve()
const row=(...children)=>h('div',{class:'row'},children)
const card=(...children)=>h('section',{class:'card stack'},children)
const message=text=>status.textContent=text
async function api(path,body){
  const res=await fetch(cabinet?'?op='+path:'./api/'+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...body,binding})})
  const data=await res.json()
  if(!res.ok)throw Error(data.error||'Не удалось сохранить изменения')
  return data
}
function save(){
  if(readonly)return
  if(!owner){
    try{localStorage.setItem(key,JSON.stringify(state));message('Сохранено в браузере')}
    catch{message('Нет места для сохранения. Выгрузите данные.')}
    return
  }
  const snapshot=structuredClone(state)
  message('Сохраняем…')
  queue=queue.then(async()=>{
    const result=await api('save',{state:snapshot,revision})
    revision=result.revision
    pendingSync=result.pending
    message(pendingSync?'Карта сохранена · синхронизация не завершена':'Сохранено')
  }).catch(error=>message('Не сохранено · '+error.message))
}
function refresh(){save();render()}
function commit(next){
  validate(next)
  undo=state
  state=next
  refresh()
}
function navigate(name){page=name;render();window.scrollTo(0,0)}
function build(){
  if(state.step!==9)state.created=day()
  try{validate(state)}catch(e){alert(e.message);return}
  const stages=h('div',{class:'stack',role:'status'},'✓ Цель и срок проверены','✓ 8 направлений и 64 действия')
  const email=h('input',{type:'email',autocomplete:'username'})
  const password=h('input',{type:'password',autocomplete:'current-password'})
  let pending=false
  const start=async(remote)=>{
    if(pending)return
    let result
    if(remote){
      pending=true
      stages.append('Создаём личную копию…')
      try{
        result=await api('create',{state:{...state,step:9},...(!cabinet&&connected?{login:email.value,pwd:password.value}:{})})
        pendingSync=result.pending
        owner=true;revision=result.revision
        stages.append('✓ Копия создана')
        localStorage.removeItem(key)
      }catch(e){pending=false;stages.append(h('p',{},e.message));return}
    }
    state.step=9
    if(!owner)save()
    dialog.close()
    render()
    modal('Карта создана',h('p',{},remote?cabinet?'Чтобы вернуться, откройте эту страницу после входа в Интеграм.':'Сохраните адрес приложения и секретный ключ для повторного входа. Ключ показывается один раз.':'Карта хранится в этом браузере.'),
      pendingSync&&h('p',{},result.stage,' Карта доступна в конструкторе. Повторить синхронизацию можно в настройках.'),
      result?.recovery&&h('input',{readOnly:true,value:result.recovery,'aria-label':'Ключ владельца',onClick:e=>e.target.select()}),
      result?.url&&h('a',{href:result.url,target:'_blank',rel:'noopener'},'База Интеграма'),
      h('a',{class:'link',href:location.href},'Моя карта · '+state.goal.title),
      button('Перейти к первой отметке',()=>{document.querySelector('dialog').close();navigate('Сегодня')},'primary'))
  }
  const dialog=modal('Сборка',stages,cabinet?(signedIn?'В вашем кабинете будет создана отдельная база Интеграма.':
    ['Войдите или зарегистрируйтесь в новой вкладке. После подтверждения почты вернитесь сюда и обновите страницу. Черновик сохранён.',accountLinks()]):connected?[
    h('a',{href:'https://ideav.ru/start.html#reg',target:'_blank',rel:'noopener'},'Зарегистрироваться в Интеграме'),
    h('label',{},'Почта кабинета Интеграма',email),h('label',{},'Пароль кабинета',password),
    'В вашем кабинете будет создана отдельная база. Пароль нужен только для сборки.'
  ]:null,service&&(!cabinet||signedIn)?button('Создать личную копию',()=>start(true),'primary'):null,
    button('Сохранить на этом устройстве',()=>start(false),service?'':'primary'))
}
function printMap(){
  const sheet=h('div',{class:'print-map'},map(state,{view:'grid'}))
  document.body.append(sheet)
  window.print()
  sheet.remove()
}
function mapPage(){
  const onOpen=i=>edit(state,commit,i,readonly)
  return h('div',{class:'stack'},state.topic&&h('small',{},state.topic),row(h('h1',{},state.goal.title),
    !readonly&&button('Изменить цель',()=>edit(state,commit)),button('Печать А4 / А3',printMap)),
    row(Object.entries(views).map(([v,t])=>button(t,()=>{
      if(readonly){state.view=v;render()}else commit({...state,view:v})
    },state.view===v?'active':''))),
    map(state,{onOpen}),row(state.dirs.map((d,i)=>button(d.name||'Направление '+(i+1),()=>onOpen(i)))))
}
function download(){
  const url=URL.createObjectURL(new Blob([JSON.stringify(state,null,2)],{type:'application/json'}))
  h('a',{href:url,download:'harada-'+day()+'.json'}).click()
  setTimeout(()=>URL.revokeObjectURL(url),1000)
}
async function share(revoke=false){
  if(!owner)return alert('Для приглашения нужна серверная копия.')
  try{
    const {token}=await api(revoke?'revoke':'invite')
    if(revoke)return message('Доступ отозван')
    modal('Наставник','Любой с этой ссылкой сможет читать карту, прогресс и обзоры до отзыва доступа.',
      h('input',{readOnly:true,'aria-label':'Ссылка наставника',value:location.href.split('#')[0]+'#mentor='+token,onClick:e=>e.target.select()}))
  }catch(e){alert(e.message)}
}
function settings(){
  const query=h('input',{placeholder:'Сделай тёмную тему','aria-label':'Изменение'})
  const output=h('div',{class:'stack',role:'status'})
  function propose(){
    try{
      if(/^пригласи наставника$/i.test(query.value.trim())){
        output.replaceChildren(button('Создать ссылку для чтения',()=>share()));return
      }
      const {next,description}=proposal(state,query.value)
      validate(next)
      output.replaceChildren(description,button('Подтвердить',()=>commit(next),'primary'))
    }catch(e){output.textContent=e.message}
  }
  return h('div',{class:'stack'},card(h('h2',{},'Оформление'),
    row(palettes.map((p,i)=>button(p,()=>commit({...state,palette:i}),i===state.palette?'active':''))),
    row(Object.entries(views).map(([v,t])=>button(t,()=>commit({...state,view:v}),v===state.view?'active':'')))),
    card(h('h2',{},'Изменить карту'),query,button('Показать изменение',propose),output,
      h('details',{},h('summary',{},'Примеры команд без ИИ'),
        ['Измени цель на …','Переименуй направление X на Y','Замени направление X на Y','Действие 2.3 Позвонить клиенту',
          'Расписание 2.3 1,3,5','Фокус 2.3 да','Вид Цветок','Палитра Ночь','Пригласи наставника'].map(t=>h('p',{},t)))),
    card(h('h2',{},'Данные и доступ'),owner?row(button('Пригласить наставника',()=>share()),button('Отозвать доступ',()=>share(true))):
      h('p',{},'Локальная карта хранится только в этом браузере. Для наставника нужна серверная копия.'),
      cabinet&&owner&&button('Синхронизировать с базой',async()=>{
        await queue
        try{
          const result=await api('sync',{revision})
          revision=result.revision
          pendingSync=result.pending
          message(result.stage||'Синхронизировано')
        }catch(e){message(e.message)}
      }),
      service&&!owner&&button('Создать личную копию',build),
      owner&&connected&&'Удаление копии здесь не затрагивает отдельную базу. Её можно удалить в кабинете Интеграма.',
      row(button('Выгрузить JSON',download),button('Удалить карту',async()=>{
        if(!confirm('Удалить карту и всю историю без возможности восстановления?'))return
        try{
          if(owner){await queue;await api('delete',{revision})}
          else localStorage.removeItem(key)
          location.reload()
        }catch(e){alert(e.message)}
      }))),
    state.archive.length>0&&card(h('h2',{},'Архив'),state.archive.map(d=>h('details',{},
      h('summary',{},d.name+' · до '+d.until),d.actions.map(a=>h('p',{},a.text,
        Object.entries(state.marks).filter(([k])=>k.startsWith(a.id+':')).map(([k,m])=>h('span',{},' · '+k.split(':')[1]+(m.done?' ✓ ':' × ')+m.comment))))))))
}
function render(){
  theme(document.documentElement,state.palette)
  if(state.step<9){
    if(resumeDraft){
      main.replaceChildren(card(h('h1',{},'Личная карта цели'),
        'На этом устройстве есть черновик. Можно продолжить его или выбрать новую цель.',
        row(button('Продолжить черновик',()=>{resumeDraft=false;render()},'primary'),
          button('Начать с чистого листа',()=>{
            if(!confirm('Заменить сохранённый черновик пустой картой?'))return
            state=newDraft()
            resumeDraft=false
            refresh()
          }))))
      return
    }
    main.replaceChildren(wizard(state,{save,refresh,build,suggest:null}))
    if(state.step===1){
      main.append(button('Посмотреть заполненный пример',()=>{
        const demo=newDraft()
        example(demo)
        demo.palette=state.palette
        modal('Пример карты', 'Пример не меняет ваш черновик. Откройте направление, чтобы увидеть действия.',
          map(demo,{onOpen:i=>{
            const dir=demo.dirs[i]
            modal(dir.name,h('ol',{},dir.actions.map(a=>h('li',{},a.text))))
          }}))
      }))
    }
    if(cabinet&&!signedIn)main.append(card(h('h2',{},'Сохранение в Интеграме'),
      'Можно составить карту без входа. Для сохранения в кабинете войдите и вернитесь на эту вкладку.',accountLinks()))
    if(service&&!cabinet)main.prepend(button('Войти по ключу',()=>{
      const input=h('input',{type:'password','aria-label':'Ключ владельца'})
      modal('Ключ владельца',input,button('Войти',async()=>{
        try{await api('login',{token:input.value.trim()});location.reload()}catch(e){alert(e.message)}
      }))
    }))
    return
  }
  const tabs=readonly?['Карта','Прогресс','Обзор']:['Сегодня','Карта','Прогресс','Цель','Обзор','Настройки']
  main.replaceChildren(h('nav',{class:'row'},tabs.map(t=>button(t,()=>navigate(t),t===page?'active':'')),
    undo&&button('↶ Отменить изменение',()=>{
      state={...undo,marks:state.marks,measurements:state.measurements,reviews:state.reviews}
      undo=null;refresh()
    })),
    page==='Карта'?mapPage():page==='Настройки'?settings():tracker(state,{page,save,refresh,readonly}))
}
async function init(){
  theme(document.documentElement,1)
  if(location.protocol!=='file:'){
    try{
      const res=cabinet?null:await fetch('./api/status',{cache:'no-store'})
      if(cabinet||res.headers.get('content-type')?.includes('application/json')){
        const info=cabinet?await api('status'):await res.json()
        signedIn=info.signedIn
        binding=info.binding
        pendingSync=info.pending
        service=info.harada===true
        connected=service&&info.connected
        if(service&&info.owner&&!readonly){
          owner=true;state=info.state;revision=info.revision;message(pendingSync?'Карта сохранена · синхронизация не завершена':'Личная копия')
        }
      }
    }catch{message('Сервис недоступен')}
  }
  if(readonly){
    try{state=(await api('read',{token:mentor})).state;message('Наставник · только чтение')}
    catch{return main.replaceChildren('Ссылка недействительна или доступ отозван.')}
  }else if(!owner){
    try{
      const saved=JSON.parse(localStorage.getItem(key))
      if(saved){
        state=saved
        resumeDraft=state.step<9 && (state.step>1 || !!state.topic || Object.values(state.goal).some(v=>v!==''))
      }
    }catch{message('Хранилище недоступно')}
    message(signedIn?'Вы вошли в Интеграм':'На этом устройстве')
  }
  if(state.view!=='today'||readonly)page='Карта'
  render()
}
init()
