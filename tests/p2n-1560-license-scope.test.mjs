// Объём локальной лицензии (ideav/python2node#1560): пункт карточки on-premise
// несёт фразу-ссылку, окно расписывает оба варианта — сервер и проект.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { SERVICES, LICENSE_SCOPE as L } from '../src/data/services.mjs'

test('пункт карточки лицензии содержит фразу-ссылку на окно', () => {
  const lic = SERVICES.find((s) => s.id === L.serviceId)
  assert.ok(lic, 'нет услуги license')
  assert.ok(lic.features.some((f) => f.includes(L.phrase)), 'фраза-ссылка пропала из пунктов карточки')
})

test('окно описывает оба варианта: сервер и проект', () => {
  assert.deepEqual(L.variants.map((v) => v.name), ['Один сервер', 'Один проект'])
  const [server, project] = L.variants.map((v) => v.points.join(' '))
  assert.match(server, /второго сервера нужна вторая лицензия/)
  assert.match(server, /Серверы сред/)
  assert.match(project, /любое число серверов/)
  assert.match(project, /отпуск/)
  assert.ok(L.faq.length >= 3)
})

test('обе страницы с карточками услуг рендерят пункты через ServiceFeatureText', () => {
  for (const p of ['src/pages/Services.tsx', 'src/pages/SiteSection.tsx']) {
    assert.match(readFileSync(new URL(`../${p}`, import.meta.url), 'utf8'), /<ServiceFeatureText serviceId=\{s\.id\}/, p)
  }
})
