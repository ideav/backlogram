/* Интерфейс демо «ваш Битрикс24 в Интеграме». Данные живут только в переменной ds (память вкладки):
   ни localStorage, ни sessionStorage, ни cookie, ни console. Запросы к вебхуку делает bitrix.js. */
(function () {
  'use strict';
  var C = window.B24Calc, S = window.B24Sample, B = window.B24Client;
  var ds = null, client = null, loadToken = 0;
  var tab = 'kanban', dirty = {};
  var st = { kPipe: null, kMsg: '', pvRow: 'manager', pvCol: 'pipeline', pvVal: 'count', fPipe: null, moveId: null };
  var PAL = ['#1f56c4', '#2e9e8f', '#e0a030', '#d2573f', '#7a5bc4', '#5a8fd9', '#8a95a5'];

  function $(s, r) { return (r || document).querySelector(s); }
  function $$(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function goal(name, params) { try { if (window.ym) window.ym(108758829, 'reachGoal', name, params || undefined); } catch (e) { /* метрика недоступна */ } }
  function fdate(d) { return d ? d.toLocaleDateString('ru-RU') : '—'; }
  function cut(s, n) { s = String(s); return s.length > n ? s.slice(0, Math.max(1, n - 1)) + '…' : s; }

  /* ---------- Экраны ---------- */
  function show(name) {
    ['start', 'connect', 'loading', 'app'].forEach(function (v) { $('#view-' + v).hidden = v !== name; });
    window.scrollTo(0, 0);
  }

  $('#pick-sample').addEventListener('click', function () {
    goal('b24demo_start_sample');
    ds = C.prep(S.generate());
    openApp();
  });
  $('#pick-webhook').addEventListener('click', function () { show('connect'); $('#webhook-url').focus(); });
  $$('[data-back]').forEach(function (b) { b.addEventListener('click', function () { show('start'); }); });
  $('#reset').addEventListener('click', function () { ds = null; client = null; $('#tab-ai').innerHTML = ''; show('start'); });

  $('#webhook-toggle').addEventListener('click', function () {
    var inp = $('#webhook-url'), vis = inp.type === 'password';
    inp.type = vis ? 'text' : 'password';
    this.textContent = vis ? 'скрыть' : 'показать'; this.setAttribute('aria-pressed', vis ? 'true' : 'false');
  });
  $('#webhook-url').addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); startWebhook(); } });
  $('#webhook-go').addEventListener('click', startWebhook);

  function webhookError(msg) { var e = $('#webhook-err'); e.textContent = msg; e.hidden = !msg; }

  function startWebhook() {
    var raw = $('#webhook-url').value.trim();
    if (!raw) return webhookError('Вставьте адрес входящего вебхука из Битрикс24.');
    if (/^http:\/\//i.test(raw)) return webhookError('Нужен адрес с https:// — Битрикс24 отдаёт вебхуки только по защищённому протоколу.');
    var base = B.parseWebhook(raw);
    if (!base) return webhookError('Адрес не похож на входящий вебхук. Он выглядит так: https://ваш-портал.bitrix24.ru/rest/1/xxxxxxxx/ — скопируйте «URL для вызова REST» целиком.');
    webhookError('');
    goal('b24demo_start_webhook');
    var token = ++loadToken;
    buildProgress(); show('loading');
    $('#load-err').hidden = true; $('#load-retry').hidden = true; $('#load-cancel').hidden = false; $('#wait-note').hidden = true;
    client = B.createClient(base, { onWait: function (ms) {
      var n = $('#wait-note'); n.hidden = false; n.textContent = 'Битрикс24 просит не торопиться (лимит запросов). Пауза ' + Math.round(ms / 1000) + ' с и продолжаем.';
    } });
    var cl = client;
    B.loadAll(cl, function (entity, p) { if (token === loadToken) setProgress(entity, p); }).then(function (data) {
      if (token !== loadToken) return;
      $('#webhook-url').value = '';
      client = null; ds = C.prep(data);
      openApp();
    }, function (e) {
      if (token !== loadToken || (e && e.kind === 'aborted')) return;
      client = null;
      var er = $('#load-err');
      er.textContent = (e && e.kind) ? e.message : 'Не удалось загрузить данные. Проверьте адрес вебхука и попробуйте ещё раз.';
      er.hidden = false; $('#load-retry').hidden = false; $('#load-cancel').hidden = true; $('#wait-note').hidden = true;
    });
  }
  $('#load-cancel').addEventListener('click', function () { loadToken++; if (client) client.abort(); client = null; show('connect'); });
  $('#load-retry').addEventListener('click', function () { show('connect'); $('#webhook-url').focus(); });

  var ENT = [['structure', 'Воронки и стадии'], ['deals', 'Сделки'], ['leads', 'Лиды'], ['contacts', 'Контакты'], ['companies', 'Компании'], ['users', 'Сотрудники'], ['tasks', 'Задачи']];
  function buildProgress() {
    $('#progress').innerHTML = ENT.map(function (e) {
      return '<li id="pg-' + e[0] + '"><span>' + e[1] + '</span><span class="st">в очереди</span><div class="bar"><i></i></div></li>';
    }).join('');
  }
  function setProgress(entity, p) {
    var li = $('#pg-' + entity); if (!li) return;
    $('#wait-note').hidden = true;
    var s = $('.st', li), bar = $('i', li);
    li.className = p.state === 'done' ? 'done' : p.state === 'skip' ? 'skip' : '';
    if (p.state === 'run') { s.textContent = p.total ? p.done + ' из ' + p.total : 'загрузка…'; bar.style.width = p.total ? Math.round(p.done / p.total * 100) + '%' : '8%'; }
    else if (p.state === 'done') { s.textContent = C.nf(p.done) + (p.note ? ' (' + p.note + ' из ' + C.nf(p.total) + ')' : ''); bar.style.width = '100%'; }
    else if (p.state === 'skip') { s.textContent = 'пропущено'; bar.style.width = '0'; li.insertAdjacentHTML('beforeend', '<div class="note" style="grid-column:1/-1;margin:0">' + esc(p.note) + '</div>'); }
  }

  /* ---------- Приложение ---------- */
  var ENT_RU = { deals: 'сделки', leads: 'лиды', contacts: 'контакты', companies: 'компании', tasks: 'задачи', users: 'сотрудники' };
  function openApp() {
    goal('b24demo_loaded', { mode: ds.source === 'demo' ? 'sample' : 'webhook' });
    var live = ds.source !== 'demo';
    var b = $('#data-badge'); b.textContent = live ? 'Ваши данные' : 'Демо-данные'; b.className = 'badge' + (live ? ' live' : '');
    var note = live ? 'Данные только в этой вкладке; изменения здесь не сохраняются и в Битрикс24 не пишутся.'
      : 'Вымышленная компания, данные сгенерированы в вашем браузере. Изменения не сохраняются.';
    var tr = Object.keys(ds.truncated || {});
    if (tr.length) note += ' В демо загружены последние по дате создания: ' + tr.map(function (k) { return ENT_RU[k] + ' ' + C.nf(ds.truncated[k].loaded) + ' из ' + C.nf(ds.truncated[k].total); }).join(', ') + '.';
    (ds.warnings || []).forEach(function (w) { note += ' ' + w.message; });
    $('#data-note').textContent = note;
    st.kPipe = ds.pipelines[0].id; st.fPipe = ds.pipelines[0].id; st.kMsg = '';
    dirty = { kanban: true, charts: true, pivot: true, ai: true };
    show('app'); activate('kanban');
  }

  function activate(name) {
    tab = name;
    $$('.tabs button').forEach(function (b) { b.setAttribute('aria-selected', b.dataset.tab === name ? 'true' : 'false'); });
    ['kanban', 'charts', 'pivot', 'ai'].forEach(function (t) { $('#tab-' + t).hidden = t !== name; });
    if (dirty[name]) { dirty[name] = false; ({ kanban: renderKanban, charts: renderCharts, pivot: renderPivot, ai: renderAI })[name](); }
  }
  $$('.tabs button').forEach(function (b) { b.addEventListener('click', function () { activate(b.dataset.tab); }); });

  $$('.calc-link').forEach(function (a) { a.addEventListener('click', function () { goal('b24demo_calc', { from: a.dataset.from || 'link' }); }); });
  $$('.btn-cta, #cta-bottom').forEach(function (a) { a.addEventListener('click', function () { goal('b24demo_lead', { from: a.dataset.from || 'cta' }); }); });

  /* ---------- Канбан ---------- */
  function companyOf(d) { return (d.companyId && ds.companies[d.companyId]) || (d.contactId && ds.contacts[d.contactId]) || ''; }

  function renderKanban() {
    var root = $('#tab-kanban'), prevBoard = $('.board', root), sl = prevBoard ? prevBoard.scrollLeft : 0;
    var pipe = ds.pipeById[st.kPipe];
    var html = '<div class="toolbar"><label>Воронка <select id="k-pipe">' + ds.pipelines.map(function (p) {
      return '<option value="' + p.id + '"' + (p.id === pipe.id ? ' selected' : '') + '>' + esc(p.name) + '</option>'; }).join('') + '</select></label></div>';
    html += '<div class="hint">Перетащите карточку в другую стадию или нажмите «Перенести», чтобы выбрать другую воронку. В демо изменения не сохраняются и в Битрикс24 не пишутся.</div>';
    if (st.kMsg) html += '<div class="hint" style="background:var(--ok-soft);color:#0f4a2d">' + esc(st.kMsg) + '</div>';
    html += '<div class="board">';
    pipe.stages.forEach(function (s) {
      var arr = ds.deals.filter(function (d) { return d.pipelineId === pipe.id && d.stageId === s.id; })
        .sort(function (a, b) { return b.moved - a.moved; });
      var total = arr.reduce(function (x, d) { return x + d.amount; }, 0);
      html += '<div class="col ' + (s.type === 'S' ? 'won' : s.type === 'F' ? 'lost' : '') + '" data-stage="' + esc(s.id) + '">' +
        '<div class="col-h"><b>' + esc(s.name) + '</b><span>' + arr.length + ' · ' + C.moneyFull(ds, total) + '</span></div>';
      arr.slice(0, 30).forEach(function (d) { html += cardHtml(d); });
      if (arr.length > 30) html += '<div class="more">и ещё ' + (arr.length - 30) + '</div>';
      html += '</div>';
    });
    root.innerHTML = html + '</div>';
    $('.board', root).scrollLeft = sl;
    $('#k-pipe').addEventListener('change', function () { st.kPipe = Number(this.value); st.kMsg = ''; renderKanban(); });
  }
  function cardHtml(d) {
    var idle = C.idleDays(ds, d), open = d.state === 'open', comp = companyOf(d);
    return '<div class="dcard" draggable="true" data-id="' + d.id + '"><b>' + esc(d.title) + '</b>' +
      '<div class="sum">' + C.moneyFull(ds, d.amount) + '</div>' +
      '<div class="meta">' + (comp ? esc(cut(comp, 40)) + '<br>' : '') + esc(C.mgrName(ds, d.managerId)) + '</div>' +
      '<div class="foot">' + (open ? '<span class="idle' + (idle > 14 ? ' stale' : '') + '">' + idle + ' дн. без движения</span>' : '<span class="idle">закрыта ' + fdate(d.closed || d.moved) + '</span>') +
      '<button type="button" class="mv" data-move="' + d.id + '">Перенести</button></div>' +
      (d._local ? '<div class="moved-tag">перенесено в демо</div>' : '') + '</div>';
  }
  function dealById(id) { for (var i = 0; i < ds.deals.length; i++) if (ds.deals[i].id === Number(id)) return ds.deals[i]; return null; }
  function moveDeal(id, pid, stageId) {
    var d = dealById(id); if (!d || (d.pipelineId === pid && d.stageId === stageId)) return;
    var pipe = ds.pipeById[pid];
    d.pipelineId = pid; d.stageId = stageId; d.state = C.stateOf(ds, stageId);
    d.moved = new Date(ds.now); d.closed = d.state === 'open' ? null : new Date(ds.now); d._local = true;
    st.kMsg = 'Сделка «' + cut(d.title, 50) + '» перенесена: ' + pipe.name + ' → ' + C.stageName(ds, stageId) + '. Только на этой странице, в Битрикс24 ничего не записано.';
    dirty.charts = dirty.pivot = true;
    renderKanban();
  }
  (function kanbanEvents() {
    var root = $('#tab-kanban'), dragId = null;
    root.addEventListener('dragstart', function (e) {
      var c = e.target.closest && e.target.closest('.dcard'); if (!c) return;
      dragId = c.dataset.id; c.classList.add('dragging');
      try { e.dataTransfer.setData('text/plain', dragId); e.dataTransfer.effectAllowed = 'move'; } catch (x) { /* ok */ }
    });
    root.addEventListener('dragend', function () { dragId = null; $$('.dragging, .over', root).forEach(function (n) { n.classList.remove('dragging', 'over'); }); });
    root.addEventListener('dragover', function (e) {
      var c = e.target.closest && e.target.closest('.col'); if (!c || !dragId) return;
      e.preventDefault(); $$('.over', root).forEach(function (n) { if (n !== c) n.classList.remove('over'); }); c.classList.add('over');
    });
    root.addEventListener('drop', function (e) {
      var c = e.target.closest && e.target.closest('.col'); if (!c || !dragId) return;
      e.preventDefault(); var id = dragId; dragId = null; moveDeal(id, st.kPipe, c.dataset.stage);
    });
    root.addEventListener('click', function (e) {
      var b = e.target.closest && e.target.closest('[data-move]'); if (b) openMove(b.dataset.move);
    });
  })();

  var dlg = $('#move-dlg');
  function fillStages() {
    var p = ds.pipeById[Number($('#move-pipe').value)];
    var d = dealById(st.moveId);
    $('#move-stage').innerHTML = p.stages.map(function (s) {
      return '<option value="' + esc(s.id) + '"' + (d && d.stageId === s.id ? ' selected' : '') + '>' + esc(s.name) + '</option>'; }).join('');
  }
  function openMove(id) {
    var d = dealById(id); if (!d) return; st.moveId = d.id;
    $('#move-title').textContent = d.title;
    $('#move-pipe').innerHTML = ds.pipelines.map(function (p) { return '<option value="' + p.id + '"' + (p.id === d.pipelineId ? ' selected' : '') + '>' + esc(p.name) + '</option>'; }).join('');
    fillStages();
    if (dlg.showModal) dlg.showModal(); else dlg.setAttribute('open', '');
  }
  $('#move-pipe').addEventListener('change', fillStages);
  $('#move-cancel').addEventListener('click', function () { dlg.close(); });
  $('#move-form').addEventListener('submit', function () {
    moveDeal(st.moveId, Number($('#move-pipe').value), $('#move-stage').value);
  });

  /* ---------- Графики (SVG) ---------- */
  function niceMax(v) {
    if (v <= 0) return 1;
    var p = Math.pow(10, Math.floor(Math.log10(v))), f = v / p;
    return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * p;
  }
  function short(v) {
    var a = Math.abs(v);
    return a >= 1e9 ? C.nf(v / 1e9, 1) + ' млрд' : a >= 1e6 ? C.nf(v / 1e6, 1) + ' млн' : a >= 1e3 ? C.nf(v / 1e3, 0) + ' тыс.' : C.nf(v, 0);
  }
  function grid(w, h, ml, mt, mb, max, fmt) {
    var s = '', n = 4;
    for (var i = 0; i <= n; i++) {
      var y = mt + (h - mt - mb) * (1 - i / n);
      s += '<line x1="' + ml + '" x2="' + (w - 6) + '" y1="' + y + '" y2="' + y + '" stroke="#e3e8ef"/><text x="' + (ml - 6) + '" y="' + (y + 4) + '" text-anchor="end">' + fmt(max * i / n) + '</text>';
    }
    return s;
  }
  function barChart(data, w, h, color, fmtAxis, fmtTip) {
    var ml = 52, mt = 10, mb = 24, max = niceMax(Math.max.apply(null, data.map(function (d) { return d.value; }).concat([1])));
    var band = (w - ml - 6) / data.length, bw = Math.min(40, band * 0.62), s = '<svg viewBox="0 0 ' + w + ' ' + h + '" role="img">' + grid(w, h, ml, mt, mb, max, fmtAxis);
    data.forEach(function (d, i) {
      var bh = (h - mt - mb) * d.value / max, x = ml + band * i + (band - bw) / 2, y = h - mb - bh;
      s += '<rect x="' + x + '" y="' + y + '" width="' + bw + '" height="' + Math.max(0, bh) + '" rx="3" fill="' + color + '"><title>' + esc(d.label + ': ' + fmtTip(d.value)) + '</title></rect>';
      s += '<text x="' + (x + bw / 2) + '" y="' + (h - 8) + '" text-anchor="middle">' + esc(d.label) + '</text>';
      if (band >= 56 && d.value > 0) s += '<text class="val" x="' + (x + bw / 2) + '" y="' + (y - 4) + '" text-anchor="middle">' + fmtAxis(d.value) + '</text>';
    });
    return s + '</svg>';
  }
  function lineChart(data, w, h, color, fmtAxis, fmtTip) {
    var ml = 52, mt = 12, mb = 24, vals = data.map(function (d) { return d.value; }).filter(function (v) { return v != null; });
    var max = niceMax(Math.max.apply(null, vals.concat([1]))), band = (w - ml - 10) / data.length;
    var s = '<svg viewBox="0 0 ' + w + ' ' + h + '" role="img">' + grid(w, h, ml, mt, mb, max, fmtAxis), pts = [];
    data.forEach(function (d, i) {
      var x = ml + band * i + band / 2;
      s += '<text x="' + x + '" y="' + (h - 8) + '" text-anchor="middle">' + esc(d.label) + '</text>';
      if (d.value != null) pts.push([x, mt + (h - mt - mb) * (1 - d.value / max), d]);
    });
    if (pts.length > 1) s += '<polyline fill="none" stroke="' + color + '" stroke-width="2.5" stroke-linejoin="round" points="' + pts.map(function (p) { return p[0] + ',' + p[1]; }).join(' ') + '"/>';
    pts.forEach(function (p) { s += '<circle cx="' + p[0] + '" cy="' + p[1] + '" r="4" fill="#fff" stroke="' + color + '" stroke-width="2.2"><title>' + esc(p[2].label + ': ' + fmtTip(p[2].value)) + '</title></circle>'; });
    return s + '</svg>';
  }
  function hBars(rows, w, labelW) { // rows: [{label, segs:[{v,color,tip}], total, text}]
    var rh = 30, h = rows.length * rh + 4, max = Math.max.apply(null, rows.map(function (r) { return r.total; }).concat([1])), tw = 84;
    var bw = Math.max(20, w - labelW - tw - 6), chars = Math.floor(labelW / 6.4), s = '<svg viewBox="0 0 ' + w + ' ' + h + '" role="img">';
    rows.forEach(function (r, i) {
      var y = i * rh + 4, x = labelW;
      s += '<text x="0" y="' + (y + 15) + '">' + esc(cut(r.label, chars)) + '<title>' + esc(r.label) + '</title></text>';
      r.segs.forEach(function (g) {
        var sw = bw * g.v / max;
        s += '<rect x="' + x + '" y="' + y + '" width="' + Math.max(0, sw) + '" height="20" rx="3" fill="' + g.color + '"><title>' + esc(g.tip) + '</title></rect>'; x += sw;
      });
      s += '<text class="val" x="' + (x + 6) + '" y="' + (y + 15) + '">' + esc(r.text) + '</text>';
    });
    return s + '</svg>';
  }
  function donut(data, size) {
    var cx = size / 2, R = size / 2 - 4, r = R * 0.6, tot = data.reduce(function (a, d) { return a + d.value; }, 0) || 1, a0 = -Math.PI / 2, s = '<svg viewBox="0 0 ' + size + ' ' + size + '" role="img">';
    data.forEach(function (d, i) {
      var a1 = a0 + Math.PI * 2 * d.value / tot;
      if (d.value / tot > 0.9995) { s += '<circle cx="' + cx + '" cy="' + cx + '" r="' + (R + r) / 2 + '" fill="none" stroke="' + PAL[i % 7] + '" stroke-width="' + (R - r) + '"/>'; }
      else {
        var lg = a1 - a0 > Math.PI ? 1 : 0;
        s += '<path d="M' + (cx + R * Math.cos(a0)) + ' ' + (cx + R * Math.sin(a0)) + 'A' + R + ' ' + R + ' 0 ' + lg + ' 1 ' + (cx + R * Math.cos(a1)) + ' ' + (cx + R * Math.sin(a1)) +
          'L' + (cx + r * Math.cos(a1)) + ' ' + (cx + r * Math.sin(a1)) + 'A' + r + ' ' + r + ' 0 ' + lg + ' 0 ' + (cx + r * Math.cos(a0)) + ' ' + (cx + r * Math.sin(a0)) + 'Z" fill="' + PAL[i % 7] + '" stroke="#fff" stroke-width="1.5"><title>' + esc(d.label + ': ' + d.tip) + '</title></path>';
      }
      a0 = a1;
    });
    return s + '<text x="' + cx + '" y="' + (cx - 2) + '" text-anchor="middle" class="val" style="font-size:16px">' + esc(short(tot)) + '</text><text x="' + cx + '" y="' + (cx + 14) + '" text-anchor="middle">' + esc(ds.currency || '₽') + '</text></svg>';
  }

  function renderCharts() {
    var k = C.kpis(ds), root = $('#tab-charts');
    function kpi(v, l, s) { return '<div class="kpi"><div class="v">' + v + '</div><div class="l">' + l + '</div>' + (s ? '<div class="s">' + s + '</div>' : '') + '</div>'; }
    var html = '<div class="kpis">' +
      kpi(C.money(ds, k.wonSum), 'Выручка за 12 месяцев', k.wonCount + ' ' + C.plural(k.wonCount, ['выигранная сделка', 'выигранные сделки', 'выигранных сделок'])) +
      kpi(C.money(ds, k.openSum), 'Открытый пайплайн', k.openCount + ' ' + C.plural(k.openCount, ['сделка', 'сделки', 'сделок']) + ' в работе') +
      kpi(C.pct(k.winRate), 'Конверсия в оплату', 'выиграно из закрытых') +
      kpi(C.money(ds, k.avgCheck), 'Средний чек', 'по выигранным сделкам') +
      kpi(C.nf(k.avgCycle) + ' дн.', 'Средний цикл сделки', 'от создания до закрытия') +
      kpi(String(k.stale), 'Без движения > 14 дн.', 'открытых сделок') + '</div><div class="charts">' +
      '<div class="chart wide"><h3>Выручка по месяцам</h3><p class="sub">Сумма выигранных сделок по месяцу закрытия</p><div id="ch-rev"></div></div>' +
      '<div class="chart"><h3>Воронка конверсии</h3><p class="sub">Сколько сделок дошло до стадии <select id="ch-pipe" style="width:auto;padding:3px 8px;margin-left:6px">' + ds.pipelines.map(function (p) {
        return '<option value="' + p.id + '"' + (p.id === st.fPipe ? ' selected' : '') + '>' + esc(p.name) + '</option>'; }).join('') + '</select></p><div id="ch-fun"></div><p class="note" id="ch-fun-note"></p></div>' +
      '<div class="chart"><h3>Сделки по менеджерам</h3><p class="sub">Выручка и открытый пайплайн</p><div id="ch-mgr"></div><div class="legend"><span><i style="background:var(--c1)"></i>выиграно</span><span><i style="background:#bcd0f4"></i>в работе</span></div></div>' +
      '<div class="chart"><h3>Источники лидов</h3><p class="sub">Доля в выручке (по выигранным сделкам)</p><div id="ch-src"></div></div>' +
      '<div class="chart"><h3>Средний чек по месяцам</h3><p class="sub">Выигранные сделки, по месяцу закрытия</p><div id="ch-avg"></div></div>' +
      '<div class="chart wide"><h3>Средний цикл сделки, дней</h3><p class="sub">От создания до выигрыша, по месяцу закрытия</p><div id="ch-cyc"></div></div></div>';
    root.innerHTML = html;
    $('#ch-pipe').addEventListener('change', function () { st.fPipe = Number(this.value); drawFunnel(); });
    drawCharts();
  }
  function drawFunnel() {
    var f = C.funnel(ds, st.fPipe), el = $('#ch-fun'), w = Math.max(240, el.clientWidth);
    var labelW = Math.min(150, Math.round(w * 0.38));
    el.innerHTML = hBars(f.rows.map(function (r, i) {
      return { label: r.stage.name, total: r.count, text: C.nf(r.count) + (r.conv != null ? ' · ' + C.pct(r.conv) : ''),
        segs: [{ v: r.count, color: i === f.rows.length - 1 ? 'var(--ok)' : PAL[0], tip: r.stage.name + ': ' + r.count }] };
    }), w, labelW);
    $('#ch-fun-note').textContent = 'Процент — переход с предыдущей стадии. Истории стадий в данных нет, поэтому провалы распределены по стадиям равномерно (оценка).';
  }
  function drawCharts() {
    if (tab !== 'charts' || !$('#ch-rev')) return;
    var rev = C.revenueByMonth(ds, 12);
    function W(id) { return Math.max(240, $(id).clientWidth); }
    var money = function (v) { return C.moneyFull(ds, v); };
    $('#ch-rev').innerHTML = barChart(rev.map(function (m) { return { label: m.label, value: m.sum }; }), W('#ch-rev'), 240, PAL[0], short, money);
    drawFunnel();
    var mg = C.byManager(ds).slice(0, 8), w = W('#ch-mgr');
    $('#ch-mgr').innerHTML = hBars(mg.map(function (r) {
      return { label: r.name, total: r.wonSum + r.openSum, text: C.money(ds, r.wonSum), segs: [
        { v: r.wonSum, color: PAL[0], tip: r.name + ' — выиграно: ' + C.moneyFull(ds, r.wonSum) + ' (' + r.wonCount + ' шт.)' },
        { v: r.openSum, color: '#bcd0f4', tip: r.name + ' — в работе: ' + C.moneyFull(ds, r.openSum) + ' (' + r.openCount + ' шт.)' }] };
    }), w, Math.min(130, Math.round(w * 0.36)));
    var src = C.bySource(ds).filter(function (s) { return s.wonSum > 0; }), top = src.slice(0, 6), rest = src.slice(6);
    if (rest.length) top.push({ name: 'Прочие', wonSum: rest.reduce(function (a, s) { return a + s.wonSum; }, 0) });
    var tot = top.reduce(function (a, s) { return a + s.wonSum; }, 0) || 1;
    var dd = top.map(function (s) { return { label: s.name, value: s.wonSum, tip: C.moneyFull(ds, s.wonSum) }; });
    $('#ch-src').innerHTML = top.length ? '<div class="donut-wrap">' + donut(dd, 180) + '<ul class="donut-list">' + dd.map(function (d, i) {
      return '<li><i style="background:' + PAL[i % 7] + '"></i><span>' + esc(d.label) + '</span><span>' + C.pct(d.value / tot) + '</span></li>'; }).join('') + '</ul></div>' : '<p class="note">Источники в сделках не заполнены.</p>';
    $('#ch-avg').innerHTML = lineChart(rev.map(function (m) { return { label: m.label, value: m.avg }; }), W('#ch-avg'), 220, PAL[1], short, money);
    $('#ch-cyc').innerHTML = lineChart(rev.map(function (m) { return { label: m.label, value: m.cycle }; }), W('#ch-cyc'), 200, PAL[2], function (v) { return C.nf(v); }, function (v) { return C.nf(v) + ' дн.'; });
  }
  var rt; window.addEventListener('resize', function () { clearTimeout(rt); rt = setTimeout(drawCharts, 150); });

  /* ---------- Сводная таблица ---------- */
  function renderPivot() {
    var root = $('#tab-pivot'), dims = Object.keys(C.DIMS);
    function sel(id, cur) { return '<select id="' + id + '">' + dims.map(function (d) { return '<option value="' + d + '"' + (d === cur ? ' selected' : '') + '>' + C.DIMS[d].label + '</option>'; }).join('') + '</select>'; }
    root.innerHTML = '<div class="toolbar"><label>Строки ' + sel('pv-row', st.pvRow) + '</label><label>Столбцы ' + sel('pv-col', st.pvCol) + '</label>' +
      '<label>Значение <select id="pv-val">' + [['count', 'Количество сделок'], ['sum', 'Сумма'], ['avg', 'Средний чек']].map(function (v) {
        return '<option value="' + v[0] + '"' + (v[0] === st.pvVal ? ' selected' : '') + '>' + v[1] + '</option>'; }).join('') + '</select></label></div>' +
      '<div class="pv-wrap" id="pv-out"></div><p class="note" id="pv-note"></p>';
    ['pv-row', 'pv-col', 'pv-val'].forEach(function (id) {
      $('#' + id).addEventListener('change', function () {
        st.pvRow = $('#pv-row').value; st.pvCol = $('#pv-col').value; st.pvVal = $('#pv-val').value;
        if (st.pvRow === st.pvCol) { var o = dims.filter(function (d) { return d !== st.pvRow; }); if (id === 'pv-row') st.pvCol = o[0]; else st.pvRow = o[0]; $('#pv-row').value = st.pvRow; $('#pv-col').value = st.pvCol; }
        drawPivot();
      });
    });
    drawPivot();
  }
  function drawPivot() {
    var p = C.pivot(ds, st.pvRow, st.pvCol, st.pvVal), kind = st.pvVal;
    var rows = p.rows.slice(0, 80), cols = p.cols.slice(0, 40), max = 0;
    function f(v) { return v == null ? '' : kind === 'count' ? C.nf(v) : C.money(ds, v); }
    rows.forEach(function (r) { cols.forEach(function (c) { var v = p.value(r.key, c.key); if (v > max) max = v; }); });
    var h = '<table class="pv"><thead><tr><th>' + esc(C.DIMS[st.pvRow].label + ' \\ ' + C.DIMS[st.pvCol].label) + '</th>' +
      cols.map(function (c) { return '<th>' + esc(c.name) + '</th>'; }).join('') + '<th class="tot">Итого</th></tr></thead><tbody>';
    rows.forEach(function (r) {
      h += '<tr><th>' + esc(r.name) + '</th>' + cols.map(function (c) {
        var v = p.value(r.key, c.key);
        return v == null ? '<td class="z">·</td>' : '<td style="background:rgba(31,86,196,' + (0.04 + 0.32 * v / (max || 1)).toFixed(3) + ')">' + f(v) + '</td>';
      }).join('') + '<td class="tot">' + f(r.total) + '</td></tr>';
    });
    h += '</tbody><tfoot><tr><th>Итого</th>' + cols.map(function (c) { return '<td>' + f(c.total) + '</td>'; }).join('') + '<td>' + f(p.grand) + '</td></tr></tfoot></table>';
    $('#pv-out').innerHTML = h;
    $('#pv-note').textContent = (p.rows.length > rows.length || p.cols.length > cols.length ? 'Показаны первые ' + rows.length + ' строк и ' + cols.length + ' столбцов. ' : '') +
      (kind === 'avg' ? 'Итоги среднего чека считаются по всем сделкам, а не как среднее средних. ' : '') + 'Считаются все сделки: открытые, выигранные и проваленные.';
  }

  /* ---------- ИИ-консультант ---------- */
  var typing = false;
  function renderAI() {
    typing = false;
    $('#tab-ai').innerHTML = '<div class="hint">ИИ-консультант в демо отвечает на готовые вопросы. Ответы считаются из загруженных данных прямо в браузере.</div>' +
      '<div class="chat"><div class="chat-head">ИИ-консультант по вашим данным</div><div class="msgs" id="msgs" aria-live="polite">' +
      '<div class="msg a">Здравствуйте! Я посчитаю по вашим сделкам то, что обычно ищут в отчётах по часу. Выберите вопрос ниже.</div></div>' +
      '<div class="quick" id="quick">' + C.QUESTIONS.map(function (q) { return '<button type="button" data-q="' + q.id + '">' + esc(q.label) + '</button>'; }).join('') + '</div>' +
      '<div class="ai-input" id="ai-input"><div class="tip" role="tooltip">Здесь можно будет задавать любые вопросы по вашим данным</div>' +
      '<input type="text" disabled placeholder="Задайте свой вопрос…" aria-label="Поле для вопроса (недоступно в демо)"><button type="button" class="btn btn-primary" disabled>Отправить</button></div></div>';
    var box = $('#ai-input'), tm;
    box.addEventListener('click', function () { box.classList.add('show'); clearTimeout(tm); tm = setTimeout(function () { box.classList.remove('show'); }, 3000); });
    $('#quick').addEventListener('click', function (e) { var b = e.target.closest('[data-q]'); if (b && !typing) ask(b.dataset.q); });
  }
  function ask(id) {
    var q = C.QUESTIONS.filter(function (x) { return x.id === id; })[0]; if (!q) return;
    goal('b24demo_ai_q', { q: id });
    var msgs = $('#msgs'), ans;
    try { ans = q.answer(ds); } catch (e) { ans = { text: 'Не удалось посчитать ответ по этим данным.' }; }
    msgs.insertAdjacentHTML('beforeend', '<div class="msg u">' + esc(q.label) + '</div><div class="msg a"><span class="t caret"></span></div>');
    var el = msgs.lastElementChild, t = $('.t', el), i = 0, text = ans.text;
    typing = true; $$('#quick button').forEach(function (b) { b.disabled = true; });
    function done() {
      t.textContent = text; t.classList.remove('caret');
      if (ans.table) {
        el.insertAdjacentHTML('beforeend', '<div class="tbl"><table><thead><tr>' + ans.table.head.map(function (x) { return '<th>' + esc(x) + '</th>'; }).join('') + '</tr></thead><tbody>' +
          ans.table.rows.map(function (r) { return '<tr>' + r.map(function (x) { return '<td>' + esc(x) + '</td>'; }).join('') + '</tr>'; }).join('') + '</tbody></table></div>');
      }
      typing = false; $$('#quick button').forEach(function (b) { b.disabled = false; });
      msgs.scrollTop = msgs.scrollHeight;
    }
    var reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce) return done();
    var iv = setInterval(function () {
      i += 3; t.textContent = text.slice(0, i); msgs.scrollTop = msgs.scrollHeight;
      if (i >= text.length) { clearInterval(iv); done(); }
    }, 16);
    msgs.scrollTop = msgs.scrollHeight;
  }
})();
// Only the database name crosses the boundary between preview and import.
document.getElementById('migration-start').addEventListener('submit', function (event) {
  event.preventDefault();
  var db = this.querySelector('input').value.trim();
  if (/^[A-Za-z][A-Za-z0-9_]*$/.test(db)) {
    window.open('/' + db + '/b24crm', '_blank', 'noopener,noreferrer');
  }
});
