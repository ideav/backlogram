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
