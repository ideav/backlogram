import { fork } from 'node:child_process'
import { setTimeout as wait } from 'node:timers/promises'
import { hostingOptions, startHosting } from './hosting.mjs'

// A single local block volume is authoritative. Ownership is the SQLite
// exclusive lock, never a heartbeat timestamp or an operator-supplied PID.
async function candidate() {
  const options = hostingOptions()
  let service, stopping = false
  async function stop() {
    if (stopping) return
    stopping = true
    if (service) await service.close()
    process.exit(0)
  }
  process.once('disconnect',stop)
  process.once('SIGTERM',stop)
  process.once('SIGINT',stop)
  setInterval(()=>process.send?.({heartbeat:true}),1000).unref()
  while (!stopping) {
    try {
      service = await startHosting(options)
      process.send?.({role:'active',shopPort:service.shopPort,panelPort:service.panelPort})
      return
    } catch (error) {
      if (error.errcode !== 5 && error.code !== 'EADDRINUSE') throw error
      process.send?.({role:'waiting'})
      await wait(500)
    }
  }
}

export function supervise({env=process.env, report=()=>{}, launch=fork}={}) {
  const slots = [{},{}]
  let stopping = false
  function start(slot) {
    if (stopping) return
    const child = launch(import.meta.filename,['candidate'],{
      env,windowsHide:true,stdio:['ignore','inherit','inherit','ipc'],execArgv:[]
    })
    slot.child = child
    slot.last = Date.now()
    slot.role = null
    child.on('message', message=>{
      slot.last = Date.now()
      if (message.role && slot.role !== message.role) {
        slot.role = message.role
        report({...message,pid:child.pid})
      }
    })
    slot.done = new Promise(resolve=>{
      function finish() {
        if (slot.child !== child) return
        slot.child = null
        if (!stopping) slot.retry = setTimeout(()=>start(slot),1500)
        resolve()
      }
      // Failed spawns have no PID or exit event. After IPC disconnect on
      // Windows the exit event can arrive without a subsequent close.
      child.on('error',()=>{ if (child.pid && !child.killed) child.kill() })
      child.once('exit',finish)
      child.once('close',finish)
    })
  }
  slots.forEach(start)
  const watch = setInterval(()=>{
    for (const slot of slots) {
      if (slot.child?.pid && Date.now()-slot.last>30000) slot.child.kill('SIGKILL')
    }
  },1000)
  return async () => {
    stopping = true
    clearInterval(watch)
    await Promise.all(slots.map(async slot=>{
      clearTimeout(slot.retry)
      const child = slot.child
      if (!child) return
      const done = slot.done
      if (!child.pid) return done
      const deadline = setTimeout(()=>child.kill('SIGKILL'),15000)
      if (child.connected) child.disconnect()
      try { await done } finally { clearTimeout(deadline) }
    }))
  }
}

if (import.meta.main) {
  if (process.argv[2] === 'candidate') await candidate()
  else {
    const options = hostingOptions()
    if (!options.panelPort || !options.shopPort || options.panelPort===options.shopPort ||
        !/^[!-~]{24,256}$/.test(options.token ?? '')) throw new Error('Проверьте HOSTING_TOKEN и порты.')
    const stop = supervise({report:({role,pid})=>console.log('Hosting',pid,role)})
    process.once('SIGINT',stop)
    process.once('SIGTERM',stop)
  }
}
