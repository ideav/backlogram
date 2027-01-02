import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const html = readFileSync(new URL("./info.html", import.meta.url), "utf8");
const script = html.split("<script>")[1].split("</script>")[0];
new vm.Script(script);
const source = script.slice(
  script.indexOf("const fields ="),
  script.indexOf("let i = 0,"),
);
const { calc, keys, defaults, tools, fields } = vm.runInNewContext(
  source + ";({calc,keys,defaults,tools,fields})",
);
const v = defaults();
test("Восемь исходных ответов и первая цепочка", () => {
  assert.deepEqual(
    Array.from(tools, (_, i) => Math.round(calc(i, 0, v) * 10) / 10),
    [601.5, 105, 31.5, 35, 8, 10000, 6000, 28440],
  );
  assert.equal(Math.round(calc(0, 0, v)), 602);
  assert.equal(Math.round(calc(0, 1, v)), 575);
  assert.equal(Math.round(calc(0, 3, v)), 714);
  assert.equal(calc(1, 0, { ...v, price: 60000 }), 84);
  assert.equal(calc(0, 7, v), 120000 / (17 * 8));
});
test("Нехватка дохода и крайние значения", () => {
  assert.equal(calc(4, 0, { ...v, spend: v.pay }), Infinity);
  assert.equal(calc(1, 2, { ...v, pay: 1000 }), Infinity);
  assert.equal(calc(7, 1, { ...v, count: 1 }), 0);
  assert.equal(calc(5, 2, { ...v, batch: 1 }), Infinity);
  assert.equal(calc(2, 4, v), 378);
  assert.equal(calc(3, 3, v), (47000 / 2 / 120000) * 100);
  assert.equal(calc(6, 7, v), 7470);
});
test("Все 64 варианта используют известные поля и определены на границах", () => {
  for (let i = 0; i < 8; i++)
    for (let m = 0; m < 8; m++) {
      const params = keys(i, m);
      assert.equal(new Set(params).size, params.length);
      for (const k of params) assert.ok(fields[k]);
      for (const col of [1, 2, 3]) {
        const d = Object.fromEntries(
          Object.entries(fields).map(([k, f]) => [k, f[col]]),
        );
        const result = calc(i, m, d);
        assert.ok(
          Number.isFinite(result) ||
            ([1, 4, 5].includes(i) && result === Infinity),
        );
      }
    }
});
test("Шаблон не содержит случайных подстановок Integram", () => {
  assert.doesNotMatch(html, /\{[A-ZА-Я0-9_ -]+?[^ ;\r\n]\}/iu);
  const slots = Array.from(
    html.matchAll(/\{([A-ZА-Я0-9.&_ -]+?)\}/giu),
    (m) => m[1],
  );
  assert.deepEqual(slots, ["_global_.role", "_global_.user_id"]);
});

const block = (a, b) =>
  script.slice(script.indexOf(a), script.indexOf(b, script.indexOf(a)));
const { encode, decode, totals } = vm.runInNewContext(
  [
    source,
    block("const safe =", "const signed ="),
    block("const steps =", "const labels ="),
    block("function encode(", "async function recent("),
    block("function totals(", "async function analytics("),
    "({encode,decode,totals})",
  ].join("\n"),
);
test("Версия снимка и значения сохраняются без потерь", () => {
  for (let i = 0; i < 8; i++)
    for (let m = 0; m < 8; m++) {
      const s = {
        i,
        m,
        date: 1798782000000,
        parent: m || null,
        v: { ...v, hours: 7.5 },
      };
      const text = encode(s);
      assert.ok(text.length < 255);
      assert.equal(encode(decode(text)), text);
      assert.equal(decode(text + "|extra"), null);
      assert.equal(decode(encode({ ...s, i: 10 })), null);
      assert.equal(decode(encode({ ...s, v: { ...v, pay: 0 } })), null);
    }
});
test("Статистика различает сеансы, отбрасывает повторы и чужой формат", () => {
  const a = "2027-01-01|1234567890abcdef|",
    b = "2027-01-02|bbbbbbbbbbbbbbbb|";
  const r = totals(
    [
      a + "0|1",
      a + "0|1",
      a + "1|1",
      a + "5|2",
      b + "0|3",
      b + "12|0",
      b + "0|8",
      "not an event",
      "2026-12-01|aaaaaaaaaaaaaaaa|0|0",
    ],
    "2027-01-01",
    "2027-01-31",
  );
  assert.equal(r.count, 2);
  assert.equal(r.steps[0], 2);
  assert.equal(r.steps[5], 1);
  assert.equal(r.tools[1], 1);
  assert.equal(r.tools[3], 1);
  assert.equal(r.tools[0], 0);
});

test("Единый вход возвращает в приложение без передачи данных расчёта", () => {
  const url = new URL(
    script.match(/const cabinetUrl\s*=\s*"([^"]+)"/)[1],
    "https://ideav.ru",
  );
  assert.equal(url.pathname, "/start.html");
  assert.deepEqual(Object.fromEntries(url.searchParams), {
    db: "my",
    r: "InvalidToken",
    uri: "/aesli/",
  });
  assert.match(
    script,
    /sso_back=aesli; Max-Age=86400; Path=\/; SameSite=Lax; Secure/,
  );
  assert.doesNotMatch(
    script,
    /object\/613|append\(613|append\(18,|auth\?JSON|case "signup"/,
  );
});
test("Отмена очищает только свой маршрут возврата", () => {
  for (const target of ["courses", "aesli"]) {
    const document = { cookie: "sso_back=" + target };
    const removed = [];
    vm.runInNewContext(
      block("function clearReturn()", "let waiting") + ";clearReturn()",
      {
        document,
        pendingKey: "draft",
        sessionStorage: { removeItem: (k) => removed.push(k) },
      },
    );
    assert.deepEqual(removed, ["draft"]);
    if (target === "courses") assert.equal(document.cookie, "sso_back=courses");
    else assert.match(document.cookie, /Max-Age=0/);
  }
});

const { transfer, transferredDraft } = vm.runInNewContext(
  [
    source,
    block("const safe =", "const signed ="),
    block("function encode(", "async function recent("),
    block("function hasDraft(", "function loginButtons("),
    "({transfer,transferredDraft})",
  ].join("\n"),
);
test("Вход с примером открывает историю или карточку без предложения сохранить", () => {
  for (let i = 0; i < tools.length; i++) {
    const item = { i, m: 0, parent: null, date: 1000, v: defaults() };
    assert.equal(transfer(item, true), "mine");
    assert.equal(transfer(item, false), "card:" + i);
    assert.equal(transferredDraft(encode(item), 1001), null);
    item.v.pay++;
    assert.ok(transferredDraft(transfer(item, true), 1001));
    item.v.pay--;
    assert.equal(transfer(item, true), "mine");
  }
});
test("После входа сохраняются числа, сценарий и результат своего вопроса", () => {
  const base = { i: 0, m: 0, date: 1000, parent: 0, v: defaults() };
  for (const item of [
    { ...base, v: { ...v, pay: 119700 } },
    { ...base, m: 1 },
    { ...base, custom: true },
  ]) {
    const raw = transfer(item, true);
    const restored = transferredDraft(raw, 1001);
    assert.equal(encode(restored), encode(item));
    assert.equal(restored.custom, !!item.custom);
    assert.equal(transferredDraft(raw, 3601000), null);
    assert.equal(transferredDraft(raw, 999), null);
  }
  assert.equal(transferredDraft("question:broken", 1001), null);
});
