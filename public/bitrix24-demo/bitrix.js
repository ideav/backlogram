/* Чтение данных из Битрикс24 по входящему вебхуку — прямо из браузера.
   ТОЛЬКО чтение: *.list / *.get. Адрес вебхука живёт только в переменной в памяти:
   не уходит ни на какой сервер, кроме самого портала, не пишется в хранилища и в консоль. */
(function (root) {
  'use strict';
  var PAGE = 50, BATCH = 50;
  // Демо-режим (crm#5956): из каждой таблицы — не больше 500 последних записей; полный перенос делаем при подключении.
  var DEMO_LIMIT = 500;
  // Сотрудников грузим всех: их сотни, а без полного списка у сделок вместо имён «Сотрудник №…» (действующие — с большими ID).
  var USERS_CAP = 5000;
  var CAPS = { deals: DEMO_LIMIT, leads: DEMO_LIMIT, contacts: DEMO_LIMIT, companies: DEMO_LIMIT, tasks: DEMO_LIMIT, users: USERS_CAP };

  function B24Error(kind, message, extra) {
    this.kind = kind; this.message = message; this.name = 'B24Error';
    if (extra) for (var k in extra) this[k] = extra[k];
  }
  B24Error.prototype = Object.create(Error.prototype);

  // Принимает вставленный адрес, возвращает базовый адрес вебхука с / на конце или null.
  function parseWebhook(raw) {
    var s = String(raw || '').trim();
    var m = /^(https:\/\/[^\/\s?#]+\/rest\/\d+\/[A-Za-z0-9]+\/)(?:[\w.\-]*)?(?:[?#].*)?$/.exec(s);
    return m ? m[1] : null;
  }

  function enc(v) { return encodeURIComponent(v); }
  function qs(obj, prefix, out) {
    out = out || [];
    Object.keys(obj).forEach(function (k) {
      var v = obj[k], key = prefix ? prefix + '[' + enc(k) + ']' : enc(k);
      if (v !== null && typeof v === 'object') qs(v, key, out);
      else out.push(key + '=' + enc(v));
    });
    return out;
  }

  function scopeOf(method) {
    return /^crm\./.test(method) ? 'crm' : /^tasks?\./.test(method) ? 'task' : /^user\./.test(method) ? 'user' : '';
  }
  var SCOPE_NAME = { crm: 'CRM', task: 'Задачи', user: 'Пользователи' };

  function classify(json, status, method) {
    var code = json && json.error ? String(json.error) : '';
    var up = code.toUpperCase();
    var scope = scopeOf(method || '');
    if (up === 'INSUFFICIENT_SCOPE') {
      return new B24Error('scope', 'У вебхука не хватает прав' + (scope ? ': нужно право «' + SCOPE_NAME[scope] + '» (' + scope + ')' : '') +
        '. Откройте вебхук в Битрикс24 и отметьте права crm, task, user.', { scope: scope, code: code });
    }
    if (up === 'INVALID_CREDENTIALS' || up === 'NO_AUTH_FOUND' || up === 'INVALID_TOKEN' || up === 'EXPIRED_TOKEN' || status === 401) {
      return new B24Error('auth', 'Битрикс24 не принял код вебхука (ошибка 401). Проверьте, что адрес скопирован целиком и вебхук не удалён и не истёк.', { code: code });
    }
    if (up === 'ACCESS_DENIED' || up === 'ERROR_ACCESS_DENIED') {
      return new B24Error('access', 'У сотрудника, создавшего вебхук, нет доступа к этим данным' + (scope ? ' (' + (SCOPE_NAME[scope] || scope) + ')' : '') + '. Создайте вебхук от имени администратора.', { scope: scope, code: code });
    }
    if (status === 403 || status === 404 || (!json && status >= 400)) {
      return new B24Error('portal', 'Портал по этому адресу не ответил как Битрикс24 (ошибка ' + status + '). Проверьте адрес портала и что REST не отключён.', { status: status });
    }
    if (up === 'QUERY_LIMIT_EXCEEDED' || up === 'OPERATION_TIME_LIMIT') {
      return new B24Error('limit', 'Битрикс24 ограничил частоту запросов. Попробуйте ещё раз через несколько минут.', { code: code });
    }
    return new B24Error('other', 'Битрикс24 вернул ошибку' + (code ? ' ' + code : ' (HTTP ' + status + ')') + (json && json.error_description ? ': ' + String(json.error_description).slice(0, 160) : '') + '.', { code: code });
  }

  function createClient(base, opts) {
    opts = opts || {};
    var fetchImpl = opts.fetch || (typeof fetch !== 'undefined' ? fetch.bind(root) : null);
    var sleep = opts.sleep || function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
    var minGap = opts.minGap == null ? 520 : opts.minGap;
    var onWait = opts.onWait || function () {};
    var last = 0, aborted = false, chain = Promise.resolve();

    function gap() {
      // последовательная очередь: не чаще 2 запросов в секунду
      var p = chain.then(function () {
        var wait = last + minGap - Date.now();
        return wait > 0 ? sleep(wait) : null;
      }).then(function () { last = Date.now(); });
      chain = p.catch(function () {});
      return p;
    }

    function request(method, params) {
      var attempt = 0;
      function go() {
        if (aborted) return Promise.reject(new B24Error('aborted', 'Загрузка остановлена.'));
        return gap().then(function () {
          return fetchImpl(base + method + '.json', {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(params || {}),
            credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store'
          });
        }).then(function (res) {
          return res.text().then(function (text) {
            var json = null; try { json = JSON.parse(text); } catch (e) { json = null; }
            return { status: res.status, ok: res.ok, json: json };
          });
        }, function () {
          throw new B24Error('network', 'Не удалось связаться с порталом. Скорее всего, неверный адрес портала (опечатка в домене) или нет сети. Проверьте адрес вебхука.');
        }).then(function (r) {
          var code = r.json && r.json.error ? String(r.json.error).toUpperCase() : '';
          if (r.status === 503 || r.status === 429 || code === 'QUERY_LIMIT_EXCEEDED' || code === 'OPERATION_TIME_LIMIT') {
            attempt++;
            if (attempt > 6) throw classify(r.json || { error: 'QUERY_LIMIT_EXCEEDED' }, r.status, method);
            var pause = code === 'OPERATION_TIME_LIMIT' || r.status === 429 ? 15000 : 2000 * attempt;
            onWait(pause);
            return sleep(pause).then(go);
          }
          if (r.json && r.json.error) throw classify(r.json, r.status, method);
          if (!r.ok) throw classify(r.json, r.status, method);
          if (!r.json) throw new B24Error('portal', 'Ответ не похож на ответ Битрикс24. Проверьте адрес вебхука.');
          return r.json;
        });
      }
      return go();
    }

    function batch(cmds) {
      return request('batch', { halt: 0, cmd: cmds }).then(function (json) {
        var out = json.result || {}, errs = out.result_error;
        if (errs && !Array.isArray(errs) && Object.keys(errs).length) {
          var k = Object.keys(errs)[0], e = errs[k];
          var cmd = cmds[k] || '';
          throw classify(typeof e === 'string' ? { error: e } : e, 200, String(cmd).split('?')[0]);
        }
        return out.result || {};
      });
    }
    return { call: request, batch: batch, abort: function () { aborted = true; } };
  }

  function items(x) { return Array.isArray(x) ? x : (x && (x.tasks || x.items || x.categories)) || []; }

  // Загрузка списка постранично: первая страница напрямую (узнаём total), остальные — batch по 50 команд.
  function fetchList(client, method, params, cap, onProgress) {
    var all = [];
    return client.call(method, Object.assign({}, params, { start: 0 })).then(function (first) {
      all = items(first.result).slice();
      var total = first.total != null ? Number(first.total) : all.length;
      var target = Math.min(total, cap), pages = Math.ceil(target / PAGE);
      onProgress({ done: Math.min(all.length, target), total: target });
      var p = Promise.resolve();
      for (var from = 1; from < pages; from += BATCH) (function (from) {
        p = p.then(function () {
          var cmds = {}, to = Math.min(from + BATCH, pages);
          for (var k = from; k < to; k++) cmds['p' + k] = method + '?' + qs(Object.assign({}, params, { start: k * PAGE })).join('&');
          return client.batch(cmds).then(function (res) {
            for (var k = from; k < to; k++) all = all.concat(items(res['p' + k]));
            onProgress({ done: Math.min(all.length, target), total: target });
          });
        });
      })(from);
      return p.then(function () {
        return { items: all.slice(0, target), total: total, truncated: total > target };
      });
    });
  }

  function date(s) { if (!s) return null; var d = new Date(s); return isNaN(d.getTime()) ? null : d; }
  function num(x) { var n = parseFloat(x); return isFinite(n) ? n : 0; }
  function fullName(u) { return [u.NAME, u.LAST_NAME].filter(Boolean).join(' ').trim() || ('Сотрудник №' + u.ID); }

  /* Загружает всё; onProgress(entity, {state:'wait'|'run'|'done'|'skip'|'error', done, total, note}). */
  function loadAll(client, onProgress, opts) {
    opts = opts || {};
    var caps = Object.assign({}, CAPS, opts.caps || {});
    var ds = { source: 'bitrix', now: new Date(), currency: '₽', portal: '', pipelines: [], deals: [], leads: [], tasks: [], managers: [], companies: {}, contacts: {}, truncated: {}, warnings: [] };
    function prog(entity) { return function (p) { onProgress(entity, { state: 'run', done: p.done, total: p.total }); }; }
    function optional(entity, fn) {
      onProgress(entity, { state: 'run', done: 0, total: 0 });
      return fn().then(function (r) {
        onProgress(entity, { state: 'done', done: r ? r.items.length : 0, total: r ? r.total : 0, note: r && r.truncated ? 'последние ' + r.items.length : '' });
        if (r && r.truncated) ds.truncated[entity] = { loaded: r.items.length, total: r.total };
        return r ? r.items : [];
      }, function (e) {
        if (e.kind === 'network' || e.kind === 'aborted' || e.kind === 'auth' || e.kind === 'portal') throw e;
        ds.warnings.push({ entity: entity, message: e.message });
        onProgress(entity, { state: 'skip', note: e.message });
        return [];
      });
    }
    var cats = [], stageRows = {}, srcMap = {};

    onProgress('structure', { state: 'run', done: 0, total: 0 });
    return client.call('crm.category.list', { entityTypeId: 2 }).then(function (r) {
      cats = items(r.result && r.result.categories ? r.result.categories : r.result);
    }, function (e) {
      if (e.kind !== 'other' && e.kind !== 'access') throw e; // нет прав/адрес — фатально; иначе только основная воронка
      cats = [];
    }).then(function () {
      if (!cats.some(function (c) { return Number(c.id) === 0; })) cats.unshift({ id: 0, name: 'Основная воронка', sort: 0 });
      var cmds = { src: 'crm.status.list?' + qs({ filter: { ENTITY_ID: 'SOURCE' } }).join('&') };
      cats.forEach(function (c) {
        var id = Number(c.id);
        cmds['s' + id] = 'crm.status.list?' + qs({ filter: { ENTITY_ID: id === 0 ? 'DEAL_STAGE' : 'DEAL_STAGE_' + id } }).join('&');
      });
      var keys = Object.keys(cmds), chunks = [], res = {};
      for (var i = 0; i < keys.length; i += BATCH) chunks.push(keys.slice(i, i + BATCH));
      var p = Promise.resolve();
      chunks.forEach(function (ch) {
        p = p.then(function () {
          var c = {}; ch.forEach(function (k) { c[k] = cmds[k]; });
          return client.batch(c).then(function (r) { Object.assign(res, r); });
        });
      });
      return p.then(function () { return res; });
    }).then(function (res) {
      items(res.src).forEach(function (s) { srcMap[s.STATUS_ID] = s.NAME; });
      cats.sort(function (a, b) { return (Number(a.sort) || 0) - (Number(b.sort) || 0) || Number(a.id) - Number(b.id); });
      cats.forEach(function (c) {
        var id = Number(c.id), st = items(res['s' + id]).slice().sort(function (a, b) { return (Number(a.SORT) || 0) - (Number(b.SORT) || 0); });
        if (!st.length) return;
        var proc = [], fin = [];
        st.forEach(function (s) {
          var t = s.SEMANTICS === 'S' ? 'S' : s.SEMANTICS === 'F' ? 'F' : 'P';
          var o = { id: s.STATUS_ID, name: s.NAME, type: t };
          (t === 'P' ? proc : fin).push(o);
        });
        fin.sort(function (a, b) { return a.type === b.type ? 0 : a.type === 'S' ? -1 : 1; });
        ds.pipelines.push({ id: id, name: c.name || ('Воронка ' + id), stages: proc.concat(fin) });
      });
      if (!ds.pipelines.length) throw new B24Error('other', 'В портале не найдено воронок сделок или нет прав на их чтение (нужно право crm).');
      onProgress('structure', { state: 'done', done: ds.pipelines.length, total: ds.pipelines.length });

      onProgress('deals', { state: 'run', done: 0, total: 0 });
      return fetchList(client, 'crm.deal.list', {
        order: { ID: 'DESC' },
        select: ['ID', 'TITLE', 'OPPORTUNITY', 'CURRENCY_ID', 'STAGE_ID', 'CATEGORY_ID', 'ASSIGNED_BY_ID', 'COMPANY_ID', 'CONTACT_ID', 'SOURCE_ID', 'DATE_CREATE', 'CLOSEDATE', 'DATE_MODIFY', 'MOVED_TIME', 'STAGE_SEMANTIC_ID']
      }, caps.deals, prog('deals'));
    }).then(function (r) {
      if (r.truncated) ds.truncated.deals = { loaded: r.items.length, total: r.total };
      onProgress('deals', { state: 'done', done: r.items.length, total: r.total, note: r.truncated ? 'последние ' + r.items.length : '' });
      var stageIdx = {}, curCount = {};
      ds.pipelines.forEach(function (p) { p.stages.forEach(function (s) { stageIdx[s.id] = { p: p, s: s }; }); });
      r.items.forEach(function (d) {
        var cur = d.CURRENCY_ID || ''; curCount[cur] = (curCount[cur] || 0) + 1;
        var st = stageIdx[d.STAGE_ID], pid = Number(d.CATEGORY_ID || 0);
        if (!st) { // стадия, которой нет в справочнике (удалена) — добавим как служебную
          var pipe = ds.pipelines.filter(function (p) { return p.id === pid; })[0] || ds.pipelines[0];
          var ns = { id: d.STAGE_ID, name: String(d.STAGE_ID), type: d.STAGE_SEMANTIC_ID === 'S' ? 'S' : d.STAGE_SEMANTIC_ID === 'F' ? 'F' : 'P' };
          pipe.stages.push(ns); stageIdx[d.STAGE_ID] = st = { p: pipe, s: ns };
        }
        var created = date(d.DATE_CREATE) || ds.now, type = st.s.type;
        var closed = type === 'P' ? null : (date(d.CLOSEDATE) || date(d.MOVED_TIME) || date(d.DATE_MODIFY) || created);
        ds.deals.push({
          id: Number(d.ID), title: d.TITLE || ('Сделка №' + d.ID), amount: num(d.OPPORTUNITY), stageId: d.STAGE_ID, pipelineId: st.p.id,
          managerId: Number(d.ASSIGNED_BY_ID) || 0, companyId: Number(d.COMPANY_ID) || null, contactId: Number(d.CONTACT_ID) || null,
          source: d.SOURCE_ID ? (srcMap[d.SOURCE_ID] || d.SOURCE_ID) : '', created: created, closed: closed,
          moved: date(d.MOVED_TIME) || date(d.DATE_MODIFY) || created, state: type === 'S' ? 'won' : type === 'F' ? 'lost' : 'open'
        });
      });
      var best = Object.keys(curCount).sort(function (a, b) { return curCount[b] - curCount[a]; })[0];
      var SYM = { RUB: '₽', RUR: '₽', USD: '$', EUR: '€', KZT: '₸', BYN: 'Br', UAH: '₴' };
      ds.currency = best ? (SYM[best] || best) : '₽';
      if (Object.keys(curCount).length > 1) ds.warnings.push({ entity: 'deals', message: 'В сделках несколько валют — суммы сложены как есть, без пересчёта.' });
      return optional('leads', function () {
        return fetchList(client, 'crm.lead.list', { order: { ID: 'DESC' }, select: ['ID', 'STATUS_ID', 'STATUS_SEMANTIC_ID', 'SOURCE_ID', 'DATE_CREATE'] }, caps.leads, prog('leads'));
      });
    }).then(function (leads) {
      ds.leads = leads.map(function (l) {
        return { id: Number(l.ID), source: l.SOURCE_ID ? (srcMap[l.SOURCE_ID] || l.SOURCE_ID) : '', created: date(l.DATE_CREATE) || ds.now,
          status: l.STATUS_SEMANTIC_ID === 'S' ? 'converted' : l.STATUS_SEMANTIC_ID === 'F' ? 'junk' : 'work' };
      });
      return optional('contacts', function () {
        return fetchList(client, 'crm.contact.list', { order: { ID: 'DESC' }, select: ['ID', 'NAME', 'LAST_NAME'] }, caps.contacts, prog('contacts'));
      });
    }).then(function (cs) {
      cs.forEach(function (c) { ds.contacts[c.ID] = [c.NAME, c.LAST_NAME].filter(Boolean).join(' ') || ('Контакт №' + c.ID); });
      return optional('companies', function () {
        return fetchList(client, 'crm.company.list', { order: { ID: 'DESC' }, select: ['ID', 'TITLE'] }, caps.companies, prog('companies'));
      });
    }).then(function (cs) {
      cs.forEach(function (c) { ds.companies[c.ID] = c.TITLE || ('Компания №' + c.ID); });
      return optional('users', function () {
        return fetchList(client, 'user.get', { sort: 'ID', order: 'DESC' }, caps.users, prog('users'));
      });
    }).then(function (us) {
      ds.managers = us.map(function (u) { return { id: Number(u.ID), name: fullName(u) }; });
      return optional('tasks', function () {
        return fetchList(client, 'tasks.task.list', { order: { ID: 'DESC' }, select: ['ID', 'TITLE', 'RESPONSIBLE_ID', 'STATUS', 'DEADLINE'] }, caps.tasks, prog('tasks'));
      });
    }).then(function (ts) {
      ds.tasks = ts.map(function (t) {
        return { id: Number(t.id || t.ID), title: t.title || t.TITLE || '', responsibleId: Number(t.responsibleId || t.RESPONSIBLE_ID) || 0,
          deadline: date(t.deadline || t.DEADLINE), done: String(t.status || t.STATUS) === '5' };
      });
      ds.now = new Date();
      return ds;
    });
  }

  var api = { parseWebhook: parseWebhook, createClient: createClient, loadAll: loadAll, qs: qs, classify: classify, B24Error: B24Error, CAPS: CAPS, DEMO_LIMIT: DEMO_LIMIT };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.B24Client = api;
})(typeof window !== 'undefined' ? window : globalThis);
