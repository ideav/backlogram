import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

test('CRM 5947 — переход передаёт только имя базы и исключает доступ к окну демо', () => {
  const js = readFileSync(new URL('../public/bitrix24-demo/app.js', import.meta.url), 'utf8');
  const urls = [];
  let submit;
  const form = {
    addEventListener(event, cb) { if (event === 'submit') submit = cb; },
    querySelector() { return { value: this.db }; }
  };
  const element = { addEventListener() {}, classList: { add() {}, remove() {} } };
  const document = {
    querySelector: () => element, querySelectorAll: () => [],
    getElementById: id => id === 'migration-start' ? form : element
  };
  const window = { addEventListener() {}, open(...args) { urls.push(args); } };
  vm.runInNewContext(js, { document, window });
  for (form.db of ['//evil.test', 'my/path', 'example?hook=secret', 'mycrm24']) {
    submit.call(form, { preventDefault() {} });
  }
  assert.deepEqual(urls, [['/mycrm24/b24crm','_blank','noopener,noreferrer']]);
});
