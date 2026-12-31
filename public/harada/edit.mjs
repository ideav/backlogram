import {h,day,palettes,views} from './ui.mjs'
import {revise,validate} from './model.mjs'

export const button=(text,click,cls='')=>h('button',{class:cls,onClick:click},text)
export function modal(title,...children){
  const dialog=h('dialog',{'aria-label':title},h('div',{class:'stack'},
    h('div',{class:'row'},h('h2',{},title),button('Закрыть',()=>dialog.close())),children))
  dialog.addEventListener('close',()=>dialog.remove())
  document.body.append(dialog)
  dialog.showModal()
  return dialog
}
export function edit(s,commit,i,readonly=false){
  const copy=structuredClone(s)
  const d=structuredClone(s.dirs[i])
  const field=(obj,key,label,maxLength,type='text')=>h('label',{},label,h('input',{
    value:obj[key],type,maxLength,disabled:readonly,onInput:e=>obj[key]=e.target.value
  }))
  const content=d?[field(d,'name','Направление',30),d.actions.map((a,j)=>{
    const days=h('div',{class:'row'},['Пн','Вт','Ср','Чт','Пт','Сб','Вс'].map((v,k)=>
      h('label',{},v,h('input',{type:'checkbox',checked:a.days?.includes(k+1),disabled:readonly,
        onChange:e=>a.days=e.target.checked?[...(a.days||[]),k+1]:a.days.filter(n=>n!==k+1)}))))
    const single=field(a,'date','Первая дата',10,'date')
    function show(){
      days.hidden=['once','monthly'].includes(a.period)
      single.hidden=!days.hidden
    }
    show()
    return h('section',{class:'stack edit-action'},field(a,'text','Действие '+(j+1),60),
      h('div',{class:'row'},h('label',{class:'row'},h('input',{type:'checkbox',disabled:readonly,checked:a.focus,
        onChange:e=>a.focus=e.target.checked}),'В фокусе'),
      h('select',{'aria-label':'Повтор действия '+(j+1),disabled:readonly,value:days.hidden?a.period:'weekly',
        onChange:e=>{a.period=e.target.value;show()}},
        ['По дням недели','Разово','Каждый месяц'].map((v,k)=>h('option',{value:['weekly','once','monthly'][k]},v)))),
      days,single)
  })]:Object.entries({title:'Цель',metric:'Показатель',start:'Сейчас',target:'План',unit:'Единица',date:'Срок'})
    .map(([k,v])=>field(copy.goal,k,v,k==='unit'?80:255,k==='date'?'date':['start','target'].includes(k)?'number':'text'))
  const dialog=modal(d?'Направление '+(i+1):'Цель',content,readonly?null:button('Сохранить',()=>{
    const next=structuredClone(copy)
    if(d)revise(next,i,structuredClone(d),day())
    try{validate(next);commit(next);dialog.close()}catch(err){alert(err.message)}
  },'primary'))
}

// Parse a small, explicit set of edits. Never execute text as code.
export function proposal(s,input){
  const next=structuredClone(s)
  const text=input.trim().replace(/[«»“”"]/g,'')
  const palette=palettes.findIndex(p=>text.toLowerCase().endsWith(p.toLowerCase()))
  const view=Object.keys(views).find(k=>text.toLowerCase().endsWith(views[k].toLowerCase()))
  let m
  if(/^(сделай|включи) т[её]мную тему$/i.test(text))next.palette=5
  else if(/^(палитра|тема) /i.test(text)&&palette>=0)next.palette=palette
  else if(/^вид /i.test(text)&&view)next.view=view
  else if((m=text.match(/^измени цель на (.+)$/i)))next.goal.title=m[1]
  else if((m=text.match(/^(замени|переименуй) направление (.+) на (.+)$/i))){
    const i=s.dirs.findIndex(d=>d.name.toLowerCase()===m[2].toLowerCase())
    if(i<0)throw Error('Направление не найдено')
    const d=structuredClone(s.dirs[i])
    d.name=m[3]
    const replace=m[1].toLowerCase()==='замени'
    if(replace)d.actions.forEach(a=>{a.text='';a.focus=false})
    revise(next,i,d,day(),replace)
    if(replace)return {next,description:text+' · прежние действия уйдут в архив, восемь новых клеток останутся пустыми'}
  }else if((m=text.match(/^(действие|фокус|расписание) ([1-8])\.([1-8]) (.+)$/i))){
    const i=m[2]-1,d=structuredClone(s.dirs[i]),a=d.actions[m[3]-1]
    switch(m[1].toLowerCase()){
      case 'действие':a.text=m[4];break
      case 'фокус':
        if(!['да','нет'].includes(m[4]))throw Error('Укажите да или нет')
        a.focus=m[4]==='да';break
      case 'расписание':a.days=m[4].split(',').map(Number);a.period='weekly';break
    }
    revise(next,i,d,day())
  }else throw Error('Доступны только команды из подсказки.')
  return {next,description:next.palette!==s.palette?'Палитра «'+palettes[next.palette]+'»':text}
}
