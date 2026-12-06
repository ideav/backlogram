/* Расчёты по загруженным данным + «ответы ИИ-консультанта» (на самом деле — готовые расчёты).
   Всё считается локально, в браузере. */
(function (root) {
  'use strict';
  var DAY = 86400000;
  var MONTHS = ['янв', 'фев', 'мар', 'апр', 'май', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];
  var MONTHS_FULL = ['январь', 'февраль', 'март', 'апрель', 'май', 'июнь', 'июль', 'август', 'сентябрь', 'октябрь', 'ноябрь', 'декабрь'];

  function plural(n, f) {
    var a = Math.abs(n) % 100, b = a % 10;
    if (a > 10 && a < 20) return f[2];
    if (b > 1 && b < 5) return f[1];
    return b === 1 ? f[0] : f[2];
  }
  function nf(n, d) {
    return Number(n).toLocaleString('ru-RU', { maximumFractionDigits: d == null ? 0 : d, minimumFractionDigits: 0 });
  }
  function money(ds, n) {
    var cur = ds && ds.currency ? ds.currency : '₽', a = Math.abs(n), s;
    if (a >= 1e9) s = nf(n / 1e9, 1) + ' млрд';
    else if (a >= 1e6) s = nf(n / 1e6, 1) + ' млн';
    else if (a >= 1e4) s = nf(n / 1e3, 0) + ' тыс.';
    else s = nf(n, 0);
    return s + '\u00a0' + cur;
  }
  function moneyFull(ds, n) { return nf(n, 0) + '\u00a0' + (ds && ds.currency ? ds.currency : '₽'); }
  function pct(x, d) { return isFinite(x) ? nf(x * 100, d == null ? 0 : d) + '%' : '—'; }
  function monthKey(d) { return d.getFullYear() * 12 + d.getMonth(); }
  function monthLabel(key) { return MONTHS[key % 12]; }
  function daysBetween(a, b) { return Math.floor((b.getTime() - a.getTime()) / DAY); }

  function prep(ds) {
    var info = {}, byPipe = {};
    ds.pipelines.forEach(function (p) {
      byPipe[p.id] = p;
      p.stages.forEach(function (s, i) { info[s.id] = { pipeline: p, index: i, stage: s, type: s.type }; });
    });
    ds.stageInfo = info; ds.pipeById = byPipe;
    ds.mgrById = {}; ds.managers.forEach(function (m) { ds.mgrById[m.id] = m.name; });
    return ds;
  }
  function mgrName(ds, id) { return ds.mgrById[id] || (id ? 'Сотрудник №' + id : 'Не назначен'); }
  function stageName(ds, id) { var i = ds.stageInfo[id]; return i ? i.stage.name : String(id); }
  function pipeName(ds, id) { var p = ds.pipeById[id]; return p ? p.name : 'Воронка ' + id; }
  function stateOf(ds, stageId) {
    var i = ds.stageInfo[stageId];
    return i ? (i.type === 'S' ? 'won' : i.type === 'F' ? 'lost' : 'open') : 'open';
  }
  function idleDays(ds, d) { return Math.max(0, daysBetween(d.moved, ds.now)); }
  function closedOf(d) { return d.closed || d.moved; }
  function sum(arr, f) { var s = 0; for (var i = 0; i < arr.length; i++) s += f(arr[i]); return s; }
  function by(ds, st) { return ds.deals.filter(function (d) { return d.state === st; }); }

  // Ключи последних n месяцев (включая текущий)
  function lastMonths(ds, n) {
    var k = monthKey(ds.now), r = [];
    for (var i = n - 1; i >= 0; i--) r.push(k - i);
    return r;
  }

  function cycleDays(d) { return Math.max(0, daysBetween(d.created, closedOf(d))); }

  function kpis(ds) {
    var open = by(ds, 'open'), won = by(ds, 'won'), lost = by(ds, 'lost');
    var from = ds.now.getTime() - 365 * DAY;
    var won12 = won.filter(function (d) { return closedOf(d).getTime() >= from; });
    var closedN = won.length + lost.length;
    return {
      openCount: open.length, openSum: sum(open, function (d) { return d.amount; }),
      wonCount: won12.length, wonSum: sum(won12, function (d) { return d.amount; }),
      winRate: closedN ? won.length / closedN : NaN,
      avgCheck: won.length ? sum(won, function (d) { return d.amount; }) / won.length : 0,
      avgCycle: won.length ? sum(won, cycleDays) / won.length : 0,
      stale: open.filter(function (d) { return idleDays(ds, d) > 14; }).length
    };
  }

  function revenueByMonth(ds, n) {
    var keys = lastMonths(ds, n || 12), map = {};
    keys.forEach(function (k) { map[k] = { key: k, label: monthLabel(k), sum: 0, count: 0, cyc: 0 }; });
    by(ds, 'won').forEach(function (d) {
      var m = map[monthKey(closedOf(d))];
      if (m) { m.sum += d.amount; m.count++; m.cyc += cycleDays(d); }
    });
    return keys.map(function (k) {
      var m = map[k]; m.avg = m.count ? m.sum / m.count : null; m.cycle = m.count ? m.cyc / m.count : null; return m;
    });
  }

  // Оценка: истории стадий нет, провалы считаем равномерно «умершими» на технологических стадиях.
  function funnel(ds, pid) {
    var p = ds.pipeById[pid]; if (!p) return null;
    var proc = p.stages.filter(function (s) { return s.type === 'P'; });
    var n = proc.length;
    var deals = ds.deals.filter(function (d) { return d.pipelineId === pid; });
    var W = deals.filter(function (d) { return d.state === 'won'; }).length;
    var L = deals.filter(function (d) { return d.state === 'lost'; }).length;
    var open = deals.filter(function (d) { return d.state === 'open'; });
    var rows = proc.map(function (s, i) {
      var A = open.filter(function (d) { var x = ds.stageInfo[d.stageId]; return x && x.index >= i; }).length + W;
      var Li = n ? L * (n - i) / n : 0;
      return { stage: s, count: Math.round(A + Li), prob: (W + Li) ? W / (W + Li) : 0, open: open.filter(function (d) { return d.stageId === s.id; }).length };
    });
    rows.push({ stage: { name: 'Успешно' }, count: W, prob: 1, open: 0 });
    rows.forEach(function (r, i) { r.conv = i && rows[i - 1].count ? r.count / rows[i - 1].count : null; });
    return { pipeline: p, rows: rows, won: W, lost: L, openCount: open.length };
  }

  function byManager(ds) {
    var map = {};
    ds.managers.forEach(function (m) { map[m.id] = { id: m.id, name: m.name, wonSum: 0, wonCount: 0, lostCount: 0, openSum: 0, openCount: 0 }; });
    ds.deals.forEach(function (d) {
      var r = map[d.managerId] || (map[d.managerId] = { id: d.managerId, name: mgrName(ds, d.managerId), wonSum: 0, wonCount: 0, lostCount: 0, openSum: 0, openCount: 0 });
      if (d.state === 'won') { r.wonSum += d.amount; r.wonCount++; }
      else if (d.state === 'lost') r.lostCount++;
      else { r.openSum += d.amount; r.openCount++; }
    });
    return Object.keys(map).map(function (k) {
      var r = map[k], c = r.wonCount + r.lostCount;
      r.winRate = c ? r.wonCount / c : NaN; r.avg = r.wonCount ? r.wonSum / r.wonCount : 0; return r;
    }).filter(function (r) { return r.wonCount + r.lostCount + r.openCount > 0; })
      .sort(function (a, b) { return b.wonSum - a.wonSum; });
  }

  function bySource(ds) {
    var map = {};
    function get(s) { s = s || 'Не указан'; return map[s] || (map[s] = { name: s, deals: 0, wonCount: 0, lostCount: 0, wonSum: 0, leads: 0, leadsConv: 0 }); }
    ds.deals.forEach(function (d) {
      var r = get(d.source); r.deals++;
      if (d.state === 'won') { r.wonCount++; r.wonSum += d.amount; } else if (d.state === 'lost') r.lostCount++;
    });
    (ds.leads || []).forEach(function (l) { var r = get(l.source); r.leads++; if (l.status === 'converted') r.leadsConv++; });
    return Object.keys(map).map(function (k) {
      var r = map[k], c = r.wonCount + r.lostCount; r.winRate = c ? r.wonCount / c : NaN; return r;
    }).sort(function (a, b) { return b.wonSum - a.wonSum || b.deals - a.deals; });
  }

  function staleDeals(ds, days) {
    return by(ds, 'open').filter(function (d) { return idleDays(ds, d) > days; })
      .sort(function (a, b) { return idleDays(ds, b) - idleDays(ds, a); });
  }

  function stuckStages(ds) {
    var res = [];
    ds.pipelines.forEach(function (p) {
      p.stages.forEach(function (s) {
        if (s.type !== 'P') return;
        var arr = ds.deals.filter(function (d) { return d.stageId === s.id && d.state === 'open'; });
        if (!arr.length) return;
        var idle = sum(arr, function (d) { return idleDays(ds, d); }) / arr.length;
        res.push({ pipeline: p.name, stage: s.name, count: arr.length, amount: sum(arr, function (d) { return d.amount; }), idle: idle,
          stale: arr.filter(function (d) { return idleDays(ds, d) > 14; }).length });
      });
    });
    return res.sort(function (a, b) { return b.idle - a.idle; });
  }

  function forecast(ds) {
    var k = kpis(ds), total = 0, weighted = 0, perPipe = {};
    ds.pipelines.forEach(function (p) { perPipe[p.id] = funnel(ds, p.id); });
    var t = Math.min(1, 30 / Math.max(30, k.avgCycle || 30));
    var items = by(ds, 'open').map(function (d) {
      var f = perPipe[d.pipelineId], i = ds.stageInfo[d.stageId];
      var row = f && i ? f.rows[i.index] : null, pr = row ? row.prob : 0;
      total += d.amount; weighted += d.amount * pr;
      return { deal: d, prob: pr, exp: d.amount * pr };
    });
    return { openSum: total, weighted: weighted, timeFactor: t, month: weighted * t, items: items, avgCycle: k.avgCycle };
  }

  function periodStats(ds, from, to) {
    var r = { created: 0, won: 0, wonSum: 0, lost: 0 };
    ds.deals.forEach(function (d) {
      var c = d.created.getTime();
      if (c >= from && c < to) r.created++;
      if (d.state !== 'open') {
        var x = closedOf(d).getTime();
        if (x >= from && x < to) { if (d.state === 'won') { r.won++; r.wonSum += d.amount; } else r.lost++; }
      }
    });
    return r;
  }
  function monthDynamics(ds) {
    var n = ds.now, y = n.getFullYear(), m = n.getMonth();
    var cs = new Date(y, m, 1).getTime(), ps = new Date(y, m - 1, 1).getTime();
    var elapsed = n.getTime() - cs + DAY;
    var curEnd = n.getTime() + DAY;
    var cur = periodStats(ds, cs, curEnd);
    var prevSame = periodStats(ds, ps, Math.min(ps + elapsed, cs));
    var prevFull = periodStats(ds, ps, cs);
    return { cur: cur, prevSame: prevSame, prevFull: prevFull, curLabel: MONTHS_FULL[m], prevLabel: MONTHS_FULL[(m + 11) % 12], day: n.getDate() };
  }

  /* ---- Сводная таблица ---- */
  var DIMS = {
    manager: { label: 'Менеджер', key: function (ds, d) { return d.managerId; }, name: function (ds, k) { return mgrName(ds, k); } },
    stage: { label: 'Стадия', key: function (ds, d) { return d.stageId; }, name: function (ds, k) {
      var i = ds.stageInfo[k]; return i ? (ds.pipelines.length > 1 ? i.pipeline.name + ' / ' : '') + i.stage.name : String(k); } },
    pipeline: { label: 'Воронка', key: function (ds, d) { return d.pipelineId; }, name: function (ds, k) { return pipeName(ds, k); } },
    source: { label: 'Источник', key: function (ds, d) { return d.source || 'Не указан'; }, name: function (ds, k) { return k; } },
    month: { label: 'Месяц создания', key: function (ds, d) { return monthKey(d.created); }, name: function (ds, k) { return MONTHS[k % 12] + ' ' + String(Math.floor(k / 12)).slice(2); } }
  };
  function pivot(ds, rowDim, colDim, valKind) {
    var R = DIMS[rowDim], C = DIMS[colDim];
    var cells = {}, rowT = {}, colT = {}, all = { n: 0, s: 0 };
    function add(o, d) { o.n++; o.s += d.amount; }
    ds.deals.forEach(function (d) {
      var rk = R.key(ds, d), ck = C.key(ds, d), id = rk + '\u0001' + ck;
      add(cells[id] || (cells[id] = { n: 0, s: 0 }), d);
      add(rowT[rk] || (rowT[rk] = { n: 0, s: 0 }), d);
      add(colT[ck] || (colT[ck] = { n: 0, s: 0 }), d);
      add(all, d);
    });
    function order(dim, keys) {
      if (dim === 'month') return keys.sort(function (a, b) { return a - b; });
      if (dim === 'stage') {
        var pos = {}, c = 0;
        ds.pipelines.forEach(function (p) { p.stages.forEach(function (s) { pos[s.id] = c++; }); });
        return keys.sort(function (a, b) { return (pos[a] == null ? 1e9 : pos[a]) - (pos[b] == null ? 1e9 : pos[b]); });
      }
      if (dim === 'pipeline') return keys.sort(function (a, b) { return a - b; });
      return keys;
    }
    function val(o) {
      if (!o) return null;
      return valKind === 'count' ? o.n : valKind === 'sum' ? o.s : (o.n ? o.s / o.n : null);
    }
    var rkeys = Object.keys(rowT), ckeys = Object.keys(colT);
    function norm(dim, keys) {
      return keys.map(function (k) { return (dim === 'month' || dim === 'pipeline' || (dim === 'manager')) ? Number(k) : k; });
    }
    rkeys = norm(rowDim, rkeys); ckeys = norm(colDim, ckeys);
    if (rowDim === 'source' || rowDim === 'manager') rkeys.sort(function (a, b) { return rowT[b].s - rowT[a].s; });
    if (colDim === 'source' || colDim === 'manager') ckeys.sort(function (a, b) { return colT[b].s - colT[a].s; });
    rkeys = order(rowDim, rkeys); ckeys = order(colDim, ckeys);
    return {
      rows: rkeys.map(function (k) { return { key: k, name: R.name(ds, k), total: val(rowT[k]) }; }),
      cols: ckeys.map(function (k) { return { key: k, name: C.name(ds, k), total: val(colT[k]) }; }),
      value: function (rk, ck) { return val(cells[rk + '\u0001' + ck]); },
      grand: val(all)
    };
  }

  /* ---- ИИ-консультант: готовые вопросы ---- */
  function qConversion(ds) {
    var rows = ds.pipelines.map(function (p) {
      var f = funnel(ds, p.id), c = f.won + f.lost;
      return [p.name, f.won + f.lost + f.openCount, f.won, f.lost, c ? pct(f.won / c) : '—'];
    });
    var best = ds.pipelines.map(function (p, i) { return { n: p.name, v: (rows[i][2] + rows[i][3]) ? rows[i][2] / (rows[i][2] + rows[i][3]) : -1 }; }).sort(function (a, b) { return b.v - a.v; })[0];
    return { text: 'Конверсия считается как доля выигранных среди закрытых сделок. Сильнее всех воронка «' + best.n + '» (' + pct(best.v) + ').',
      table: { head: ['Воронка', 'Всего', 'Выиграно', 'Провалено', 'Конверсия'], rows: rows } };
  }
  function qBestManager(ds) {
    var m = byManager(ds), top = m[0];
    if (!top) return { text: 'Выигранных сделок пока нет.' };
    return { text: 'Лидер по выручке — ' + top.name + ': ' + moneyFull(ds, top.wonSum) + ' по ' + top.wonCount + ' ' + plural(top.wonCount, ['сделке', 'сделкам', 'сделкам']) + ', средний чек ' + money(ds, top.avg) + '.',
      table: { head: ['Менеджер', 'Выручка', 'Сделок', 'Конверсия'], rows: m.slice(0, 5).map(function (r) { return [r.name, money(ds, r.wonSum), r.wonCount, pct(r.winRate)]; }) } };
  }
  function qStuck(ds) {
    var s = stuckStages(ds).slice(0, 5);
    if (!s.length) return { text: 'Открытых сделок нет.' };
    return { text: 'Дольше всего сделки «стоят» на стадии «' + s[0].stage + '» (воронка «' + s[0].pipeline + '»): в среднем ' + nf(s[0].idle) + ' дн. без движения, ' + s[0].count + ' ' + plural(s[0].count, ['сделка', 'сделки', 'сделок']) + '.',
      table: { head: ['Воронка', 'Стадия', 'Сделок', 'Сумма', 'Дней без движения'], rows: s.map(function (r) { return [r.pipeline, r.stage, r.count, money(ds, r.amount), nf(r.idle)]; }) } };
  }
  function qStale(ds) {
    var st = staleDeals(ds, 14), open = by(ds, 'open').length, s = sum(st, function (d) { return d.amount; });
    if (!st.length) return { text: 'Нет открытых сделок без движения дольше 14 дней.' };
    return { text: st.length + ' из ' + open + ' открытых сделок без движения больше 14 дней — на ' + moneyFull(ds, s) + '. Это первые кандидаты на дожим или закрытие.',
      table: { head: ['Сделка', 'Менеджер', 'Сумма', 'Дней'], rows: st.slice(0, 7).map(function (d) { return [d.title, mgrName(ds, d.managerId), money(ds, d.amount), idleDays(ds, d)]; }) } };
  }
  function qForecast(ds) {
    var f = forecast(ds);
    var rows = f.items.slice().sort(function (a, b) { return b.exp - a.exp; }).slice(0, 5).map(function (r) {
      return [r.deal.title, stageName(ds, r.deal.stageId), money(ds, r.deal.amount), pct(r.prob), money(ds, r.exp)]; });
    return { text: 'Открытых сделок на ' + moneyFull(ds, f.openSum) + '. С учётом вероятности закрытия по стадиям это ' + moneyFull(ds, f.weighted) + ', а в ближайшие 30 дней (при среднем цикле ' + nf(f.avgCycle) + ' дн.) ожидается около ' + moneyFull(ds, f.month) + '. Вероятность стадии — доля выигранных среди закрытых сделок, дошедших до неё (провалы распределены по стадиям равномерно: истории стадий в выборке нет).',
      table: { head: ['Сделка', 'Стадия', 'Сумма', 'Вероятность', 'Ожидание'], rows: rows } };
  }
  function qSources(ds) {
    var s = bySource(ds).filter(function (r) { return r.name !== 'Не указан' || r.wonSum; });
    if (!s.length) return { text: 'Источники в сделках не заполнены.' };
    var conv = s.filter(function (r) { return r.wonCount + r.lostCount >= 5; }).sort(function (a, b) { return b.winRate - a.winRate; })[0];
    return { text: 'Больше всего выручки принёс источник «' + s[0].name + '» (' + moneyFull(ds, s[0].wonSum) + ').' + (conv ? ' Лучшая конверсия в оплату — у «' + conv.name + '» (' + pct(conv.winRate) + ').' : ''),
      table: { head: ['Источник', 'Сделок', 'Выручка', 'Конверсия'], rows: s.slice(0, 6).map(function (r) { return [r.name, r.deals, money(ds, r.wonSum), pct(r.winRate)]; }) } };
  }
  function qCycle(ds) {
    var rows = ds.pipelines.map(function (p) {
      var w = ds.deals.filter(function (d) { return d.pipelineId === p.id && d.state === 'won'; });
      return [p.name, w.length, w.length ? nf(sum(w, cycleDays) / w.length) + ' дн.' : '—'];
    });
    var k = kpis(ds);
    return { text: 'Средний цикл выигранной сделки — ' + nf(k.avgCycle) + ' дн. (от создания до закрытия).', table: { head: ['Воронка', 'Выиграно', 'Средний цикл'], rows: rows } };
  }
  function qBiggest(ds) {
    var o = by(ds, 'open').sort(function (a, b) { return b.amount - a.amount; }).slice(0, 5);
    if (!o.length) return { text: 'Открытых сделок нет.' };
    var t = sum(by(ds, 'open'), function (d) { return d.amount; }), top = sum(o, function (d) { return d.amount; });
    return { text: 'Пять крупнейших открытых сделок — ' + pct(top / t) + ' всего пайплайна (' + moneyFull(ds, top) + ' из ' + moneyFull(ds, t) + ').',
      table: { head: ['Сделка', 'Стадия', 'Менеджер', 'Сумма'], rows: o.map(function (d) { return [d.title, stageName(ds, d.stageId), mgrName(ds, d.managerId), money(ds, d.amount)]; }) } };
  }
  function qDynamics(ds) {
    var m = monthDynamics(ds);
    function dl(a, b) { return b ? (a >= b ? '+' : '−') + nf(Math.abs(a - b) / b * 100) + '%' : (a ? 'новое' : '—'); }
    var rows = [
      ['Новые сделки', m.cur.created, m.prevSame.created, dl(m.cur.created, m.prevSame.created)],
      ['Выиграно, шт.', m.cur.won, m.prevSame.won, dl(m.cur.won, m.prevSame.won)],
      ['Выручка', money(ds, m.cur.wonSum), money(ds, m.prevSame.wonSum), dl(m.cur.wonSum, m.prevSame.wonSum)],
      ['Провалено, шт.', m.cur.lost, m.prevSame.lost, dl(m.cur.lost, m.prevSame.lost)]
    ];
    return { text: 'Сравнение: ' + m.curLabel + ' (1–' + m.day + '-е число) и тот же период месяца ранее. Весь прошлый месяц (' + m.prevLabel + '): выручка ' + moneyFull(ds, m.prevFull.wonSum) + ', выиграно ' + m.prevFull.won + '.',
      table: { head: ['Показатель', 'Этот месяц', 'Прошлый (те же дни)', 'Динамика'], rows: rows } };
  }

  var QUESTIONS = [
    { id: 'conv', label: 'Какая конверсия по воронкам?', answer: qConversion },
    { id: 'best_manager', label: 'Кто лучший менеджер по выручке?', answer: qBestManager },
    { id: 'stuck', label: 'Где застревают сделки?', answer: qStuck },
    { id: 'stale14', label: 'Какие сделки без движения больше 14 дней?', answer: qStale },
    { id: 'forecast', label: 'Какой прогноз выручки на месяц?', answer: qForecast },
    { id: 'sources', label: 'Какие источники лидов лучшие?', answer: qSources },
    { id: 'cycle', label: 'Какой средний цикл сделки?', answer: qCycle },
    { id: 'biggest', label: 'Какие самые крупные открытые сделки?', answer: qBiggest },
    { id: 'dynamics', label: 'Как динамика к прошлому месяцу?', answer: qDynamics }
  ];

  var api = {
    plural: plural, nf: nf, money: money, moneyFull: moneyFull, pct: pct, MONTHS: MONTHS,
    prep: prep, kpis: kpis, revenueByMonth: revenueByMonth, funnel: funnel, byManager: byManager, bySource: bySource,
    staleDeals: staleDeals, stuckStages: stuckStages, forecast: forecast, monthDynamics: monthDynamics,
    pivot: pivot, DIMS: DIMS, QUESTIONS: QUESTIONS, idleDays: idleDays, mgrName: mgrName, stageName: stageName,
    pipeName: pipeName, stateOf: stateOf, cycleDays: cycleDays
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.B24Calc = api;
})(typeof window !== 'undefined' ? window : globalThis);
