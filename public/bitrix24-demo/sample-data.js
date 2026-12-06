/* Генератор демо-данных «компании на Битрикс24». Детерминированный: один seed -> одни и те же сделки.
   Даты отсчитываются от переданного now (по умолчанию — начало сегодняшнего дня). Ничего не отправляет и не сохраняет. */
(function (root) {
  'use strict';
  var DAY = 86400000;

  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  var MALE = ['Алексей', 'Дмитрий', 'Сергей', 'Иван', 'Андрей', 'Михаил', 'Николай', 'Павел', 'Роман', 'Евгений', 'Артём', 'Владимир', 'Максим', 'Кирилл'];
  var FEMALE = ['Анна', 'Мария', 'Елена', 'Ольга', 'Наталья', 'Татьяна', 'Екатерина', 'Ирина', 'Юлия', 'Светлана', 'Дарья', 'Виктория'];
  var SURN = ['Иванов', 'Петров', 'Смирнов', 'Кузнецов', 'Соколов', 'Попов', 'Лебедев', 'Козлов', 'Новиков', 'Морозов', 'Волков', 'Зайцев', 'Павлов', 'Семёнов', 'Голубев', 'Виноградов', 'Фёдоров', 'Михайлов', 'Беляев', 'Тарасов', 'Орлов', 'Киселёв', 'Макаров', 'Андреев', 'Ковалёв', 'Ильин', 'Гусев', 'Титов', 'Кузьмин', 'Кудрявцев'];
  var WORDS = ['Вектор', 'Альфа', 'Стройтех', 'Меридиан', 'Практика', 'ТехноЛайн', 'Север', 'Прогресс', 'Горизонт', 'Атлант', 'Кронос', 'Орбита', 'Сигма', 'Энергия', 'Фаворит', 'Регион', 'Новатор', 'Магистраль', 'Мастер', 'Профи', 'Вымпел', 'Эталон', 'Базис', 'Колорит', 'Лидер', 'Тандем', 'Ладога', 'Урал', 'Волга', 'Сибирь', 'Заря', 'Полюс', 'Ресурс', 'Кедр'];
  var SUFFIX = ['Плюс', 'Групп', 'Трейд', 'Сервис', 'Строй', 'Снаб', 'Логистика', 'Консалт', 'Софт', 'Мед', 'Агро', 'Про', 'Пром', 'Торг', 'Инвест', 'Дистрибуция'];
  var FORMS = ['ООО', 'ООО', 'ООО', 'АО', 'ООО', 'ЗАО'];
  var SOURCES = [
    ['Сайт', 28, 1.0], ['Рекомендация', 18, 1.45], ['Яндекс Директ', 17, 0.85], ['Холодный звонок', 12, 0.6],
    ['Выставка', 8, 1.2], ['Email-рассылка', 9, 0.75], ['Соцсети', 8, 0.7]
  ];
  var PRODUCTS = ['Поставка оборудования', 'Внедрение CRM', 'Годовое обслуживание', 'Лицензии ПО', 'Консалтинг', 'Монтаж и наладка', 'Обучение персонала', 'Автоматизация склада', 'Сайт и интеграции', 'Аудит процессов'];
  var PARTNER = ['Партнёрское соглашение', 'Дистрибуция', 'Совместный проект', 'Реселлинг', 'Региональное представительство'];
  var RETAIL = ['Подписка «Старт»', 'Подписка «Бизнес»', 'Разовая услуга', 'Пакет консультаций', 'Годовая подписка'];

  var PIPELINES = [
    { id: 0, name: 'Продажи B2B', pre: '', share: 0.6, median: 180000, sigma: 0.8, cycle: 38, titles: PRODUCTS, stages: [
      ['NEW', 'Новая заявка'], ['PREPARATION', 'Квалификация'], ['PROPOSAL', 'Коммерческое предложение'], ['NEGOTIATION', 'Переговоры'],
      ['INVOICE', 'Счёт и договор'], ['WON', 'Успешно', 'S'], ['LOSE', 'Провал', 'F']] },
    { id: 1, name: 'Партнёрский канал', pre: 'C1:', share: 0.25, median: 350000, sigma: 0.7, cycle: 55, titles: PARTNER, stages: [
      ['NEW', 'Первый контакт'], ['MEETING', 'Встреча'], ['PILOT', 'Пилот'], ['CONTRACT', 'Договор'], ['WON', 'Партнёр подключён', 'S'], ['LOSE', 'Отказ', 'F']] },
    { id: 2, name: 'Розница и подписки', pre: 'C2:', share: 0.15, median: 18000, sigma: 0.6, cycle: 9, titles: RETAIL, stages: [
      ['NEW', 'Заявка'], ['DEMO', 'Демо'], ['INVOICE', 'Счёт выставлен'], ['WON', 'Оплачено', 'S'], ['LOSE', 'Отказ', 'F']] }
  ];

  function generate(opts) {
    opts = opts || {};
    var rnd = mulberry32(opts.seed == null ? 21 : opts.seed);
    var nDeals = opts.deals || 400;
    var today = opts.now ? new Date(opts.now) : new Date();
    today.setHours(0, 0, 0, 0);
    var now = new Date(today.getTime() + 12 * 3600000);

    function int(a, b) { return a + Math.floor(rnd() * (b - a + 1)); }
    function pick(arr) { return arr[Math.floor(rnd() * arr.length)]; }
    function normal() { var u = 1 - rnd(), v = rnd(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }
    function logn(median, sigma) { return median * Math.exp(sigma * normal()); }
    function weighted(items, wi) {
      var sum = 0, i; for (i = 0; i < items.length; i++) sum += items[i][wi];
      var r = rnd() * sum;
      for (i = 0; i < items.length; i++) { r -= items[i][wi]; if (r <= 0) return items[i]; }
      return items[items.length - 1];
    }
    function person(female) {
      var s = pick(SURN);
      return (female ? pick(FEMALE) : pick(MALE)) + ' ' + (female ? s + 'а' : s);
    }

    // Менеджеры: 7 человек с разной «силой»
    var managers = [], used = {};
    var factors = [1.25, 1.1, 1.0, 0.95, 0.85, 0.75, 0.6];
    for (var m = 0; m < 7; m++) {
      var nm; do { nm = person(m % 3 === 1); } while (used[nm]); used[nm] = 1;
      managers.push({ id: 11 + m, name: nm, skill: factors[m] });
    }

    // Воронки
    var pipelines = PIPELINES.map(function (p) {
      return { id: p.id, name: p.name, stages: p.stages.map(function (s) {
        return { id: p.pre + s[0], name: s[1], type: s[2] || 'P' };
      }) };
    });

    // Компании и контакты
    var companies = {}, compIds = [], nameSet = {};
    for (var c = 0; c < 90; c++) {
      var cn; do { cn = pick(FORMS) + ' «' + pick(WORDS) + (rnd() < 0.7 ? ' ' + pick(SUFFIX) : '') + '»'; } while (nameSet[cn]);
      nameSet[cn] = 1; companies[200 + c] = cn; compIds.push(200 + c);
    }
    var contacts = {}, contactByCompany = {};
    for (var k = 0; k < 170; k++) {
      var cid = 500 + k, comp = compIds[k % compIds.length];
      contacts[cid] = person(rnd() < 0.5);
      (contactByCompany[comp] = contactByCompany[comp] || []).push(cid);
    }

    // Сделки
    var deals = [];
    for (var i = 0; i < nDeals; i++) {
      var pr = weighted(PIPELINES.map(function (p) { return [p, p.share]; }), 1)[0];
      var pl = pipelines[pr.id];
      var mg = weighted(managers.map(function (x) { return [x, x.skill * x.skill + 0.2]; }), 1)[0];
      var src = weighted(SOURCES, 1);
      var ageDays = Math.min(400, Math.floor(410 * (1 - Math.pow(rnd(), 0.75))));
      var created = new Date(now.getTime() - ageDays * DAY - int(0, 9) * 3600000);
      var pWin = 0.3 * src[2] * (0.6 + 0.5 * mg.skill);
      var roll = rnd(), fate = roll < pWin ? 'won' : (roll < pWin + 0.4 ? 'lost' : 'open');
      var cycle = Math.max(1, Math.round(logn(pr.cycle, 0.5)));
      var closed = null, moved, stageId, state = 'open';
      var final = fate !== 'open' && created.getTime() + cycle * DAY <= now.getTime();
      if (final) {
        closed = new Date(created.getTime() + cycle * DAY);
        moved = closed; state = fate;
        var stP = pl.stages;
        stageId = fate === 'won' ? stP[stP.length - 2].id : stP[stP.length - 1].id;
      } else {
        var np = pl.stages.length - 2, w = [], ix;
        for (ix = 0; ix < np; ix++) w.push([ix, Math.max(0.6, 3.2 - ix * 0.5)]);
        ix = weighted(w, 1)[0];
        stageId = pl.stages[ix].id;
        var mean = rnd() < 0.22 ? 45 : 9;
        var idle = -Math.log(1 - rnd()) * mean;
        moved = new Date(Math.max(created.getTime(), now.getTime() - idle * DAY));
        if (created.getTime() > now.getTime() - 2 * DAY) moved = created;
      }
      var comp2 = rnd() < 0.86 ? pick(compIds) : null;
      var cons = comp2 && contactByCompany[comp2];
      var amount = logn(pr.median, pr.sigma) * (0.8 + 0.3 * mg.skill);
      var step = pr.median < 50000 ? 500 : 1000;
      amount = Math.max(step, Math.round(amount / step) * step);
      var short = comp2 ? companies[comp2].replace(/^[А-ЯЗ]+ /, '').replace(/[«»]/g, '') : 'Частный клиент';
      deals.push({
        id: 1000 + i, title: pick(pr.titles) + ' — ' + short, amount: amount,
        stageId: stageId, pipelineId: pr.id, managerId: mg.id, companyId: comp2,
        contactId: cons ? pick(cons) : null, source: src[0],
        created: created, closed: closed, moved: moved, state: state
      });
    }

    // Лиды
    var leads = [];
    for (var l = 0; l < 540; l++) {
      var ls = weighted(SOURCES, 1);
      var lr = rnd();
      leads.push({
        id: 3000 + l, source: ls[0],
        created: new Date(now.getTime() - Math.floor(365 * (1 - Math.pow(rnd(), 0.8))) * DAY),
        status: lr < 0.3 * ls[2] ? 'converted' : (lr < 0.62 ? 'junk' : 'work')
      });
    }

    // Задачи
    var TASKS = ['Позвонить клиенту', 'Отправить коммерческое предложение', 'Подготовить договор', 'Согласовать скидку', 'Назначить встречу', 'Выставить счёт', 'Проверить оплату', 'Подготовить демо'];
    var tasks = [];
    for (var t = 0; t < 140; t++) {
      var dl = new Date(now.getTime() + int(-40, 21) * DAY);
      tasks.push({
        id: 7000 + t, title: pick(TASKS), responsibleId: pick(managers).id, deadline: dl,
        done: dl.getTime() < now.getTime() ? rnd() < 0.8 : rnd() < 0.1
      });
    }

    return {
      source: 'demo', now: now, currency: '₽', portal: 'Демо-компания',
      pipelines: pipelines,
      deals: deals, leads: leads, tasks: tasks,
      managers: managers.map(function (x) { return { id: x.id, name: x.name }; }),
      companies: companies, contacts: contacts,
      truncated: {}
    };
  }

  var api = { generate: generate, mulberry32: mulberry32 };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.B24Sample = api;
})(typeof window !== 'undefined' ? window : globalThis);
