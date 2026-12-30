async function socialLogin(container) {
  const form = container.querySelector('#buyer')
  if (!form) return
  try {
    const response = await fetch('/oidc/info', { redirect: 'error' })
    if (!response.ok) return
    const { provider } = await response.json()
    if (!provider) return
    const link = document.createElement('a')
    link.href = '/oidc/start'
    link.textContent = 'Войти через ' + provider
    const hint = document.createElement('small')
    hint.textContent = 'Для этого способа входа используется отдельный кабинет с собственной историей заказов.'
    form.append(link, hint)
  } catch { /* Local password login remains available. */ }
}

if (location.pathname === '/oidc/callback') {
  const meta = document.querySelector('meta[name="buyer-session"]')
  if (meta) {
    try {
      history.replaceState(null, '', '/oidc/callback')
      for (const key of ['buyer', 'lastReceipt', 'pendingOrder', 'catalogView']) sessionStorage.removeItem(key)
      sessionStorage.setItem('buyer', meta.content)
      location.replace('/#account')
    } catch {
      document.body.textContent = 'Разрешите хранение данных в этой вкладке и повторите вход.'
    } finally {
      meta.remove()
    }
  }
}
