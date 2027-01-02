// Browser contract test. Session, built-in routes and the model response are fixtures.
import { chromium } from "playwright";
import { execFileSync } from "node:child_process";
import { readFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import test from "node:test";

test("Формула → история → модерация → рекомендации → статистика автора", async () => {
  const cwd = fileURLToPath(new URL(".", import.meta.url));
  const html = readFileSync(join(cwd, "info.html"), "utf8");
  const browser = await chromium.launch(
    process.env.CHROME_CHANNEL ? { channel: process.env.CHROME_CHANNEL } : {},
  );
  const dir = mkdtempSync(join(tmpdir(), "aesli-test-"));
  const errors = [];
  const db = join(dir, "test.sqlite");
  try {
    async function start(role, id) {
      const context = await browser.newContext({
        viewport: { width: 412, height: 840 },
      });
      const page = await context.newPage();
      page.setDefaultTimeout(5000);
      page.on("pageerror", (err) => errors.push(err.message));
      let submitted = null,
        releasePoll,
        holdPoll = true;
      await page.route("**/*", async (route) => {
        const path = new URL(route.request().url()).pathname;
        if (path === "/aesli/")
          return route.fulfill({
            contentType: "text/html; charset=utf-8",
            body:
              "<!doctype html><body>" +
              html
                .replace("{_global_.role}", role)
                .replace("{_global_.user_id}", String(id)) +
              "</body>",
          });
        if (path === "/aesli-formula-v3.js")
          return route.fulfill({
            contentType: "text/javascript",
            path: join(cwd, "formula.js"),
          });
        if (path === "/aesli/xsrf")
          return route.fulfill({ json: { role, id, _xsrf: "test" } });
        if (path.startsWith("/aesli/object/"))
          return route.fulfill({
            json: { type: { id: path.split("/")[3] }, object: [] },
          });
        if (path === "/aesli-api.php") {
          assert.equal(route.request().headers()["x-aesli-token"], "test");
          const data = route.request().postDataJSON();
          if (data.action === "generate") {
            assert.deepEqual(Object.keys(data).sort(), [
              "action",
              "question",
              "ticket",
            ]);
            assert.ok(data.question.includes("забора"));
            assert.equal(submitted, null);
            submitted = {
              ticket: data.ticket,
              secret: route.request().headers()["x-aesli-tab"],
            };
            assert.equal(submitted.secret.length, 64);
            return route.fulfill({
              json: { state: "waiting", position: 2, etaSeconds: 18 },
            });
          }
          if (data.action === "cancelGeneration") {
            assert.equal(
              route.request().headers()["x-aesli-tab"],
              submitted.secret,
            );
            assert.deepEqual(data, {
              action: "cancelGeneration",
              ticket: submitted.ticket,
            });
            releasePoll?.();
            submitted = null;
            return route.fulfill({ json: { state: "cancelled" } });
          }
          if (data.action === "generationStatus") {
            if (holdPoll) {
              holdPoll = false;
              await new Promise((resolve) => {
                releasePoll = resolve;
              });
              return route.fulfill({ json: { state: "running", position: 1 } });
            }
            if (!submitted.polled) {
              submitted.polled = true;
              return route.fulfill({ json: { state: "running", position: 1 } });
            }
            assert.equal(
              route.request().headers()["x-aesli-tab"],
              submitted.secret,
            );
            assert.equal(data.ticket, submitted.ticket);
            assert.equal(data.question, undefined);
            return route.fulfill({
              json: {
                state: "done",
                spec: {
                  title: "Покраска забора",
                  labels: ["Длина", "Высота", "Цена"],
                  unit: "₽",
                  expr: "a*b*c",
                },
              },
            });
          }
          const flags = process.env.SQLITE_EXTENSION
            ? ["-d", "extension=sqlite3"]
            : [];
          const result = execFileSync(
            "php",
            [
              ...flags,
              "-r",
              'require "creators.php";echo json_encode(creators(new SQLite3($argv[1]),(int)$argv[2],$argv[3],json_decode(stream_get_contents(STDIN),true)));',
              db,
              String(id),
              role,
            ],
            { input: route.request().postData(), cwd },
          );
          return route.fulfill({ json: JSON.parse(String(result)) });
        }
        return route.fulfill({ json: { id: 1 } });
      });
      await page.goto("https://ideav.ru/aesli/");
      const root = page.locator("#whatif"),
        click = (a) =>
          root
            .locator('[data-a="' + a + '"]')
            .first()
            .click();
      return { root, click, page, context };
    }
    const author = await start("user", 41);

    await author.page.evaluate(() => {
      Object.defineProperty(AbortSignal, "timeout", { value: undefined });
      Object.defineProperty(window, "LanguageModel", { value: undefined });
      Object.defineProperty(navigator, "gpu", { value: undefined });
    });
    const downloads = [];
    author.page.on("request", (r) => {
      if (/web-llm|aesli-ai-|qwen|\.wasm|\.bin/.test(r.url()))
        downloads.push(r.url());
    });
    await author.click("ask");
    await author.root
      .locator("dialog input")
      .fill("Цена покраски забора по длине, высоте и ставке");
    await author.click("generateAI");
    await author.root
      .locator("#ask")
      .getByText(/Место в очереди: 2/)
      .waitFor();
    await author.root
      .locator("#ask")
      .getByText(/До результата ≈ 18 с/)
      .waitFor();
    await author.page.waitForRequest(
      (r) =>
        r.url().endsWith("/aesli-api.php") &&
        r.postDataJSON().action === "generationStatus",
    );
    await author.root.locator("dialog input").fill("Расчёт для другого забора");
    await author.root.locator("#ask [data-a=cancelGeneration]").click();
    await author.root
      .locator("#ask")
      .getByText(/Предыдущий вопрос.*Запрос отменён/)
      .waitFor();
    assert.equal(
      await author.root.locator("#ask [data-a=cancelGeneration]").isVisible(),
      false,
    );
    assert.equal(
      await author.root.locator("dialog input").inputValue(),
      "Расчёт для другого забора",
    );
    await author.click("generateAI");
    await author.root.locator("#ask [data-a=cancelGeneration]").waitFor();
    await author.page.reload();
    await author.root
      .locator("#formulaStatus")
      .getByText(/Место в очереди: 1/)
      .waitFor();
    const resultButton = author.root.locator("#formulaStatus [data-a=result]");
    assert.equal(
      await resultButton.isVisible(),
      false,
      "Результат ещё не готов",
    );
    await resultButton.click();
    const field = author.root.locator('[data-field="0"]');
    await field.fill("17");
    assert.deepEqual(downloads, []);
    assert.match(await author.root.locator("output").innerText(), /204/);
    await author.click("save");
    await author.root.getByText("Сохранено в «Мои»").waitFor();
    await author.page.reload();
    await author.click("mine");
    await author.click("saved0");
    assert.equal(await field.inputValue(), "17");
    await author.click("share");
    assert.ok(!(await author.root.locator("#body").innerText()).includes("17"));
    await author.click("publish");
    await author.root.getByText("Передано на проверку").waitFor();
    const admin = await start("admin", 42);
    await admin.click("mine");
    await admin.click("creatorQueue");
    await admin.click("inspect1");
    assert.equal(
      await admin.root.locator('[data-field="0"]').inputValue(),
      "2",
    );
    await admin.click("approve1");
    await admin.root.getByText("Очередь пуста.").waitFor();
    await admin.context.close();
    const reader = await start("user", 43);
    const viewed = reader.page.waitForResponse(
      (r) =>
        r.url().endsWith("aesli-api.php") &&
        r.request().postDataJSON().kind === "view",
    );
    await reader.root.locator("[data-a=pick1]").scrollIntoViewIfNeeded();
    await viewed;
    await reader.click("pick1");
    await reader.root.locator('[data-field="0"]').fill("20");
    await reader.click("save");
    await reader.root.getByText("Сохранено в «Мои»").waitFor();
    await reader.click("close");
    await reader.click("mine");
    await reader.click("author");
    await reader.root.getByText(/Пока нет публикаций/).waitFor();
    await author.click("author");
    await author.root.locator("article").waitFor();
    assert.deepEqual(await author.root.locator(".funnel b").allTextContents(), [
      "1",
      "1",
      "1",
      "1",
    ]);
    const guest = await start("guest", 44);
    await guest.click("all");
    await guest.click("tool5");
    await guest.page.reload();
    assert.match(
      await guest.root
        .locator("#personal button")
        .first()
        .getAttribute("data-a"),
      /^pick-4[124]$/,
    );
    await guest.click("resetLikes");
    assert.equal(
      await guest.root
        .locator("#personal button")
        .first()
        .getAttribute("data-a"),
      "pick-1",
    );
    await guest.click("ask");
    await guest.click("editFormula");
    await guest.root.locator("[name=expr]").fill("a+b*2");
    await guest.root.locator("#designer button").click();
    await guest.root.locator('input[data-field="1"]').fill("42");
    await guest.page.reload();
    assert.equal(
      await guest.root.locator('input[data-field="1"]').inputValue(),
      "42",
    );
    assert.equal(await guest.root.locator("output").innerText(), "86");
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
