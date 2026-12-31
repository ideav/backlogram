import {due,percent} from './stats.mjs'

export const palettes = ['Сакура','Индиго','Матча','Закат','Тушь и бумага','Ночь']
export const views = {grid:'Мандала',flower:'Цветок',today:'Фокус дня',board:'Доска направлений'}
export const colors = [
  ['#FFF7F8','#2B1F23','#A8325A','#F2A7B8'],
  ['#F5F7FC','#171C2E','#2F3E8F','#8EA2F0'],
  ['#F6F8F1','#1F261B','#3F6B2A','#A9C77D'],
  ['#FFF8F1','#2D2016','#A14A12','#F5B455'],
  ['#FAF7F0','#1C1B19','#33302B','#C0392B'],
  ['#12141A','#E9ECF3','#8AB4FF','#FFC46B']
]
export function theme(node,index) {
  const [bg,ink,primary,accent]=colors[index]
  for(const [key,value] of Object.entries({bg,ink,primary,accent,
    surface:index===5?'#1b1f28':'white','on-primary':index===5?bg:'white'}))
    node.style.setProperty('--'+key,value)
  node.style.colorScheme=index===5?'dark':'light'
}
export function day(d=new Date()){
  return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-')
}
export function h(tag,attrs={},...children){
  const node=document.createElement(tag)
  node.append(...children.flat(Infinity).filter(c=>c!=null && typeof c!=='boolean'))
  for(const [k,v] of Object.entries(attrs||{})){
    if(v==null)continue
    if(/^on/i.test(k))node.addEventListener(k.slice(2).toLowerCase(),v)
    else if(k==='style' && typeof v==='object')Object.assign(node.style,v)
    else if(['value','checked','selected','disabled','required','readOnly','hidden','multiple','open'].includes(k))node[k]=v
    else node.setAttribute(k==='className'?'class':k,v)
  }
  return node
}
export function map(s,{view=s.view,mini=false,onOpen=()=>{},date=day()}={}){
  const root=h('div',{class:'hmap '+view+(mini?' mini':'')})
  const center=()=>h('strong',{class:'core'},s.goal.title||'Моя цель')
  const dirs=Array.from({length:8},(_,i)=>s.dirs[i]||{actions:[]})
  const around=(middle,items)=>[...items.slice(0,4),middle,...items.slice(4)]
  const cell=(i,label,cls='',style='')=>h(mini?'span':'button',{
    class:cls,style:'--tone:'+(12+i*6)+'%;'+style,onClick:()=>onOpen(i),
    title:typeof label==='string'?label:undefined
  },label)
  const name=i=>dirs[i].name||'Направление '+(i+1)
  if(view==='grid'){
    const group=(i)=>h('div',{class:'nine'+(i===-1?' middle':'')},
      around(i===-1?center():cell(i,name(i),'direction'),dirs.map((_,j)=>{
        if(i===-1)return cell(j,name(j),'direction')
        const a=dirs[i].actions[j]
        return cell(i,a?.text||'·',a?.focus?'focused':'')
      })))
    root.append(...around(group(-1),dirs.map((_,i)=>group(i))))
  }else if(view==='today'){
    for(const [i,d] of dirs.entries())for(const a of d.actions)
      if(a.text && due(s,a,date))root.append(cell(i,(s.marks[a.id+':'+date]?.done?'✓ ':'○ ')+a.text))
    if(!root.childElementCount)root.append('На сегодня нет действий в фокусе')
  }else{
    if(view==='flower')root.append(center())
    dirs.forEach((d,i)=>{
      const p=d.actions.length?percent(s,d,date):0
      const angle=i*Math.PI/4
      root.append(cell(i,[h('b',{},name(i)),h('small',{},p+'%'),
        view==='board'?d.actions.map(a=>h('span',{},(a.focus?'● ':'')+(a.text||'—'))):null],
        'petal','--fill:'+p+'%;left:'+(50+35*Math.sin(angle))+'%;top:'+(50-39*Math.cos(angle))+'%'))
    })
  }
  return root
}
