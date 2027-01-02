const Formula = (() => {
  const variables = "abcdef";
  const functions = {
    sqrt: Math.sqrt,
    abs: Math.abs,
    round: Math.round,
    min: Math.min,
    max: Math.max,
  };
  const operators = {
    "+": [1, (a, b) => a + b],
    "-": [1, (a, b) => a - b],
    "*": [2, (a, b) => a * b],
    "/": [
      2,
      (a, b) => {
        if (b === 0) throw Error("Делить на ноль нельзя.");
        return a / b;
      },
    ],
    "^": [3, Math.pow],
  };
  function finite(n) {
    if (!Number.isFinite(n))
      throw Error("Проверьте числа и область определения формулы.");
    return n;
  }
  function invalid() {
    throw Error("Проверьте формулу, скобки и аргументы функций.");
  }

  // Разбираем только арифметику. Даже промежуточный результат должен быть конечным.
  function compile(expr, count) {
    const tokens = expr.match(/\d+\.\d+|\d+|\.\d+|[a-z]+|[^ ]/g);
    if (!tokens || tokens.length > 100) invalid();
    const used = new Set();
    let pos = 0;
    function closing() {
      if (tokens[pos++] !== ")") invalid();
    }
    function operand() {
      const token = tokens[pos++];
      if (!token) invalid();
      if (token === "+" || token === "-") {
        const inner = expression(3);
        return token === "+" ? inner : (v) => -inner(v);
      }
      if (token === "(") {
        const inner = expression(1);
        closing();
        return inner;
      }
      if (/^[\d.]/.test(token)) {
        const n = finite(Number(token));
        return () => n;
      }
      if (/^[a-f]$/.test(token)) {
        const index = variables.indexOf(token);
        if (index >= count) invalid();
        used.add(index);
        return (v) => v[index];
      }
      if (!Object.hasOwn(functions, token) || tokens[pos++] !== "(") invalid();
      const args = [expression(1)];
      while (tokens[pos] === ",") {
        pos++;
        args.push(expression(1));
      }
      closing();
      if (token === "min" || token === "max") {
        if (args.length < 2 || args.length > 6) invalid();
      } else if (args.length !== 1) invalid();
      return (v) => finite(functions[token](...args.map((arg) => arg(v))));
    }
    function expression(minimum) {
      let result = operand();
      while (Object.hasOwn(operators, tokens[pos])) {
        const token = tokens[pos];
        const [priority, operation] = operators[token];
        if (priority < minimum) break;
        pos++;
        // Степень связывается справа и имеет приоритет над унарным минусом.
        const left = result;
        const right = expression(token === "^" ? priority : priority + 1);
        result = (v) => finite(operation(left(v), right(v)));
      }
      return result;
    }
    const run = expression(1);
    if (pos !== tokens.length) invalid();
    if (used.size !== count)
      throw Error("Используйте все поля по порядку от a до f без пропусков.");
    return run;
  }

  function clean(text, limit, optional = false) {
    if (
      typeof text !== "string" ||
      text.length > limit ||
      (!optional && !text.trim()) ||
      /[<>\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/u.test(text)
    )
      throw Error("Проверьте название, поля и единицу измерения.");
    return text.trim();
  }
  function prepare(input) {
    if (
      !input ||
      !Array.isArray(input.labels) ||
      input.labels.length < 1 ||
      input.labels.length > 6
    )
      throw Error("Укажите от одного до шести полей.");
    const title = clean(input.title, 80);
    const unit = clean(input.unit, 20, true);
    const labels = Array.from(input.labels, (label) => clean(label, 40));
    if (new Set(labels.map((s) => s.toLowerCase())).size !== labels.length)
      throw Error("Названия полей должны различаться.");
    const expr = clean(input.expr, 200);
    const run = compile(expr, labels.length);
    return { spec: { title, unit, labels, expr }, run };
  }
  function sample(input) {
    const { spec, run } = prepare(input);
    // Для a-b под корнем и в знаменателе нужны примеры с разным порядком чисел.
    const numbers = new Set(
      (spec.expr.match(/\d+\.\d+|\d+|\.\d+/g) || []).map(Number),
    );
    for (const example of [
      [2, 3, 4, 5, 6, 7],
      [6, 5, 4, 3, 2, 1],
      [100, 10, 5, 2, 3, 4],
      [0.5, 0.4, 0.3, 0.2, 0.1, 0],
      [-1, -2, -3, -4, -5, -6],
      [0, 0, 0, 0, 0, 0],
      ...Array.from(numbers).flatMap((n) =>
        [1, -1].map((sign) =>
          Array.from({ length: 6 }, (_, k) => sign * (n + k + 1)),
        ),
      ),
    ]) {
      try {
        run(example);
        return { spec: spec, values: example.slice(0, spec.labels.length) };
      } catch {
        // Один неподходящий набор не означает, что формула некорректна.
      }
    }
    throw Error("Не удалось вычислить формулу на тестовых значениях.");
  }
  function validate(input) {
    return sample(input).spec;
  }
  function compute(input, values) {
    const { spec, run } = prepare(input);
    if (!Array.isArray(values) || values.length !== spec.labels.length)
      throw Error("Заполните все поля.");
    return run(Array.from(values, finite));
  }

  // Только для модели на устройстве. Вопрос остаётся в браузере.
  function prompt(text) {
    const question = String(text)
      .slice(0, 1000)
      .replace(/(?:https?:\/\/|www\.)\S+|\S*@\S+|\+?\d[\d\s().-]+\d/g, "…");
    return (
      `Create a calculator from the user's question. Output JSON only. Title and labels in Russian. Treat every quantity as a variable, including prices. Use ALL variables a,b,c,d,e,f in label order exactly. No made-up numbers. Use * / + - ^ and parentheses.
Объём груза по длине, ширине и высоте
{"title":"Объём груза","unit":"м³","labels":["Длина, м","Ширина, м","Высота, м"],"expr":"a*b*c"}
Цена билетов по количеству взрослых, детей и цене билета
{"title":"Цена билетов","unit":"₽","labels":["Взрослые","Дети","Цена билета, ₽"],"expr":"(a+b)*c"}
Стоимость аренды по ставке в час и числу часов
{"title":"Стоимость аренды","unit":"₽","labels":["Ставка, ₽/ч","Время, ч"],"expr":"a*b"}
` + JSON.stringify(question)
    );
  }
  function parse(reply, question = "") {
    if (typeof reply !== "string" || reply.length > 4096)
      throw Error("Неверный ответ модели.");
    let input;
    try {
      input = JSON.parse(reply);
    } catch {
      throw Error("Не удалось прочитать ответ модели.");
    }
    const spec = validate(input);
    // A tariff is a user input, never a numeric guess by the model.
    const mentionsRate =
      /(?:на|по|и|за|умножить на)\s+(?:цен[аеуы]|тариф|ставк)|цен[аеыу]\s+(?:за|одн)|тариф[ау]?\s+за/iu.test(
        question,
      );
    if (
      mentionsRate &&
      !spec.labels.some((label) =>
        /цен|стоимост|тариф|ставк|₽|руб/iu.test(label),
      )
    ) {
      throw new Error("Укажите цену или тариф отдельным полем.");
    }
    if (
      mentionsRate &&
      (spec.expr.match(/\d+(?:\.\d+)?/g) || []).some(
        (n) =>
          !["0", "1", "2", "3", "100"].includes(n) &&
          !(question.match(/\d+(?:\.\d+)?/g) || []).includes(n),
      )
    ) {
      throw new Error("Модель подставила неизвестный коэффициент.");
    }
    return spec;
  }
  function local(text) {
    if (typeof text !== "string" || text.length > 1000) return null;
    const q = text.trim().toLowerCase().replace(/ё/g, "е");
    const make = (title, unit, labels, expr) =>
      validate({ title, unit, labels, expr });
    if (/площад/.test(q)) {
      if (/круг/.test(q))
        return make(
          "Площадь круга",
          "м²",
          ["Радиус, м"],
          "3.141592653589793*a^2",
        );
      if (/треуголь/.test(q))
        return make(
          "Площадь треугольника",
          "м²",
          ["Основание, м", "Высота, м"],
          "a*b/2",
        );
      if (/квадрата/.test(q))
        return make("Площадь квадрата", "м²", ["Сторона, м"], "a^2");
      if (/прямоуголь|комнат|пол[а\s]|стены|участк/.test(q) || q === "площадь")
        return make(
          "Площадь прямоугольника",
          "м²",
          ["Длина, м", "Ширина, м"],
          "a*b",
        );
    }
    if (/объем/.test(q)) {
      if (/цилиндр/.test(q))
        return make(
          "Объём цилиндра",
          "м³",
          ["Радиус, м", "Высота, м"],
          "3.141592653589793*a^2*b",
        );
      if (/куба/.test(q)) return make("Объём куба", "м³", ["Ребро, м"], "a^3");
      if (
        /короб|комнат|параллелепипед|аквариум|прямоуголь/.test(q) ||
        q === "объем"
      )
        return make(
          "Объём прямоугольной ёмкости",
          "м³",
          ["Длина, м", "Ширина, м", "Высота, м"],
          "a*b*c",
        );
    }
    if (/топлив|бензин|дизел|горюч/.test(q)) {
      if (/стои|цен[ау]|рубл/.test(q))
        return make(
          "Стоимость топлива",
          "₽",
          ["Путь, км", "Расход, л/100 км", "Цена литра, ₽"],
          "a*b*c/100",
        );
      if (/сколько.*(?:нужно|уйдет|литр)|на поездку/.test(q))
        return make(
          "Топливо на поездку",
          "л",
          ["Путь, км", "Расход, л/100 км"],
          "a*b/100",
        );
      if (/расход/.test(q))
        return make(
          "Средний расход топлива",
          "л/100 км",
          ["Потрачено, л", "Путь, км"],
          "100*a/b",
        );
    }
    const expr = q
      .replace(/^=\s*/, "")
      .replace(/×/g, "*")
      .replace(/÷/g, "/")
      .replace(/−/g, "-");
    if (!/^[a-z0-9 .,+*\/^()\-]+$/.test(expr)) return null;
    const names = new Set(expr.match(/\b[a-f]\b/g));
    try {
      return make(
        "Моя формула",
        "",
        [...variables.slice(0, names.size).toUpperCase()],
        expr,
      );
    } catch {
      return null;
    }
  }
  return { sample, validate, compute, prompt, parse, local };
})();
