export function validate(s){
  const check=(condition,msg)=>{if(!condition)throw Error(msg)}
  const date=x=>typeof x==='string' && /^\d{4}-\d\d-\d\d$/.test(x) &&
    Number.isFinite(Date.parse(x)) && new Date(x).toISOString().startsWith(x)
  const text=(x,max)=>typeof x==='string' && x.length<=max
  const number=x=>String(x??'').trim()!=='' && Number.isFinite(Number(x))
  const g=s.goal
  check(text(g.title,255)&&g.title.trim()&&text(g.metric,255)&&text(g.unit,80)&&g.unit.trim()&&
    number(g.start)&&number(g.target)&&date(g.date)&&date(s.created),'Проверьте цель, показатель и срок')
  check(['grid','flower','today','board'].includes(s.view)&&Number.isInteger(s.palette)&&s.palette>=0&&s.palette<6,'Выберите оформление')
  const ids=new Set()
  function unique(x){
    check(typeof x==='string'&&/^[\w-]{1,80}$/.test(x)&&!ids.has(x),'Повторяется идентификатор')
    ids.add(x)
  }
  check(s.dirs.length===8,'Нужно восемь направлений')
  let focused=0
  const names=new Set()
  for(const d of s.dirs){
    unique(d.id)
    check(text(d.name,30)&&d.actions.length===8,'Проверьте название и восемь действий')
    const name=d.name.trim().toLowerCase()
    check(!name||!names.has(name),'Названия направлений должны различаться')
    names.add(name)
    for(const a of d.actions){
      unique(a.id)
      check(text(a.text,60)&&typeof a.focus==='boolean','Проверьте текст действия')
      if(a.focus){
        check(a.text.trim()&&name,'Укажите действие и направление в фокусе')
        focused++
      }
      if(!a.text)continue
      check(['monthly','once'].includes(a.period)?date(a.date):
        Array.isArray(a.days)&&a.days.length&&a.days.every(n=>Number.isInteger(n)&&n>=1&&n<=7),'Задайте расписание действия')
    }
  }
  check(focused,'Выберите хотя бы одно действие в фокус')
  const object=v=>v && typeof v==='object' && !Array.isArray(v)
  check(Array.isArray(s.archive)&&object(s.marks)&&object(s.reviews)&&object(s.measurements),'Нужны архив, отметки, замеры и обзоры')
  for(const d of s.archive){
    check(date(d.until)&&text(d.name,30)&&/^[\w-]{1,80}$/.test(d.id)&&Array.isArray(d.actions),'Некорректный архив')
    for(const a of d.actions)unique(a.id)
  }
  const actions=new Set()
  for(const d of [...s.dirs,...s.archive])for(const a of d.actions){
    actions.add(a.id)
    check(text(a.text,60)&&Array.isArray(a.history??[]),'Некорректное действие')
    for(const r of a.history??[]){
      check(date(r.from)&&typeof r.focus==='boolean'&&(['once','monthly'].includes(r.period)?date(r.date):
        Array.isArray(r.days)&&r.days.every(n=>Number.isInteger(n)&&n>=1&&n<=7)),'Некорректная история')
    }
  }
  for(const [key,m] of Object.entries(s.marks)){
    const [id,iso,...rest]=key.split(':')
    check(!rest.length&&actions.has(id)&&date(iso)&&typeof m.done==='boolean'&&text(m.comment??'',20000),'Некорректная отметка')
  }
  for(const [iso,m] of Object.entries(s.measurements))check(date(iso)&&Number.isFinite(m),'Некорректный замер')
  for(const [iso,r] of Object.entries(s.reviews))check(date(iso)&&Array.isArray(r)&&r.length===3&&r.every(v=>text(v,20000)),'Некорректный обзор')
}
const rule=({days,period,date,focus})=>({days,period,date,focus})
export function revise(s,i,d,today,replace=false){
  const old=s.dirs[i]
  const removed=[]
  if(replace)d.id=crypto.randomUUID()
  d.actions.forEach((a,j)=>{
    const prev=old.actions[j]
    if(replace||a.text!==prev.text){
      removed.push({...prev,position:j+1})
      a.id=crypto.randomUUID()
      a.history=[]
    }else if(JSON.stringify(rule(a))===JSON.stringify(rule(prev)))return
    a.history=(a.history??[{from:s.created,...rule(prev)}]).filter(r=>r.from<today)
    a.history.push({from:today,...rule(a)})
  })
  if(removed.length)s.archive.push({...old,position:i+1,actions:removed,until:today})
  s.dirs[i]=d
}
