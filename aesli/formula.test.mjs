import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const source = readFileSync(new URL("./formula.js", import.meta.url), "utf8");
const { sample, validate, compute, cleanQuestion, parse, local } =
  vm.runInNewContext(source + "\nFormula");
const spec = (expr, labels = ["A"]) => ({
  title: "Пример",
  unit: "",
  expr,
  labels,
});

test("Формулу можно встроить в шаблон Integram", () => {
  assert.doesNotMatch(source, /\{[A-ZА-Я0-9_ -]+?[^ ;\r\n]\}/iu);
  assert.doesNotMatch(source, /\{[A-ZА-Я0-9.&_ -]+?\}/iu);
  assert.doesNotMatch(source, /<\/script|\beval\s*\(|\bFunction\s*\(/i);
});

test("Приоритет, ассоциативность, знаки, десятичные числа и функции", () => {
  for (const [expr, expected] of [
    ["1+2*a-3", 2],
    ["a^3^2", 512],
    ["-a^2", -4],
    ["(-a)^2", 4],
    ["a^-2", 0.25],
    ["a--3", 5],
    ["8/a/2", 2],
    ["2.5*a+.5", 5.5],
    ["max(round(1.9),min(6,abs(-4),sqrt(a^4)))", 4],
  ])
    assert.equal(compute(validate(spec(expr)), [2]), expected, expr);
  assert.equal(
    compute(local("= (A + B) × C ÷ D − E + F"), [1, 2, 3, 3, 4, 5]),
    4,
  );
  assert.equal(compute(local("min(a,b,c,d,e,f)"), [4, 3, 1, 2, 9, -1]), -1);
});

test("Образец модели очищается, порядок полей сохраняется", () => {
  const input = {
    ...spec("a * b", [" Длина ", "Ширина"]),
    title: " Площадь ",
    unit: "м²",
    extra: "лишнее",
  };
  const clean = parse(JSON.stringify(input));
  assert.equal(clean.title, "Площадь");
  assert.deepEqual([...clean.labels], ["Длина", "Ширина"]);
  assert.equal(clean.extra, undefined);
  assert.equal(compute(clean, [3, 4]), 12);
  assert.equal(compute(clean, [0, 2]), 0);
  assert.ok(
    !/mail|example|999|777|50000/.test(
      cleanQuestion("Цена 50000, mail@example.org +7 (999) 777-11-22"),
    ),
  );
  assert.match(cleanQuestion("Сколько кирпичей?"), /кирпичей/);
});

test("Отклоняем посторонний текст, неверные поля, код и чрезмерную сложность", () => {
  for (const reply of [
    "null",
    "[]",
    "x".repeat(4097),
    "Вот " + JSON.stringify(spec("a")),
  ])
    assert.throws(() => parse(reply));
  for (const input of [
    spec("1", []),
    spec("a", [""]),
    spec("a", ["A", "B"]),
    spec("a+b", ["А", "а"]),
    spec("a", Array(7).fill("X")),
    spec("a", ["X".repeat(41)]),
    { ...spec("a"), unit: null },
    { ...spec("a"), unit: "X".repeat(21) },
    { ...spec("a"), title: "<img>" },
    { ...spec("a"), title: "X".repeat(81) },
    { ...spec("a"), title: "перенос\nстроки" },
  ])
    assert.throws(() => validate(input));
  for (const expr of [
    "b",
    "a+",
    "a b",
    "(a",
    "a)",
    "2a",
    "1..2+a",
    "a % 2",
    "a**2",
    "sqrt()",
    "round(a,1)",
    "min(a)",
    "max(a,1,2,3,4,5,6)",
    "a.constructor",
    "constructor(a)",
    "a;alert(1)",
    "a[0]",
    "Math.sqrt(a)",
    "a=0",
    "a/0",
    "a/(a-a)",
    "sqrt(-1)+a",
    "a+".repeat(50) + "a",
    " ".repeat(200) + "a",
    "min(a,10^999)",
  ])
    assert.throws(() => validate(spec(expr)), expr);
});

test("Проверяем фактические входы, в том числе недопустимые промежуточные результаты", () => {
  const ratio = validate(spec("1/(a-2)"));
  assert.equal(compute(ratio, [3]), 1);
  assert.throws(() => compute(ratio, [2]), /ноль/);
  for (const values of [
    null,
    [],
    [2, 3],
    ["1"],
    [null],
    [NaN],
    [Infinity],
    Array(1),
  ])
    assert.throws(() => compute(ratio, values));
  assert.throws(() => compute(validate(spec("sqrt(a)")), [-1]));
  assert.throws(() => compute(validate(spec("min(3,a^2)")), [1e200]));
});

test("Локальные вопросы дают воспроизводимые расчёты", () => {
  for (const [text, values, expected] of [
    ["площадь прямоугольника", [2, 3], 6],
    ["Площадь круга", [2], 4 * Math.PI],
    ["площадь треугольника", [3, 4], 6],
    ["площадь квадрата", [3], 9],
    ["объём коробки", [2, 3, 4], 24],
    ["объём куба", [3], 27],
    ["объем цилиндра", [2, 3], 12 * Math.PI],
    ["расход топлива", [12, 150], 8],
    ["сколько бензина нужно на поездку?", [150, 8], 12],
    ["сколько стоит топливо на поездку?", [150, 8, 50], 600],
  ])
    assert.equal(compute(local(text), values), expected, text);
  for (const text of [
    "",
    "прогноз погоды",
    "площадь трапеции",
    "a+c",
    "x+y",
    "a/0",
    "42",
  ])
    assert.equal(local(text), null, text);
});

test("Карточка использует тот же допустимый пример, что и проверка", () => {
  for (const expr of ["sqrt(a-500)", "sqrt(1-a^2)", "1/(a-2)"]) {
    const card = sample(spec(expr));
    assert.ok(Number.isFinite(compute(card.spec, card.values)));
  }
});

test("Цена не заменяется выдуманным множителем и не теряется", () => {
  const q = "Умножить длину на высоту и на цену одного квадратного метра";
  const reply = (expr, labels) =>
    JSON.stringify({ title: "Работа", unit: "₽", expr, labels });
  assert.throws(() => parse(reply("a*b*10", ["Длина", "Высота"]), q));
  assert.throws(() => parse(reply("a*b*c*10", ["Длина", "Высота", "Цена"]), q));
  const item = parse(reply("a*b*c", ["Длина", "Высота", "Цена"]), q);
  assert.equal(compute(item, [12, 2, 350]), 8400);
});

test("Доставка не является ставкой, ссылки скрываются независимо от регистра", () => {
  assert.equal(cleanQuestion("Объём HTTP://example.org/s"), "Объём …");
  assert.throws(() =>
    parse(JSON.stringify(spec("a*b", ["Доставка", "Вес"])), "по тарифу за кг"),
  );
});
