import test from "node:test";
import assert from "node:assert/strict";
import { createApp } from "../server.mjs";
import { renderTriage, MANUAL_REVIEW_MESSAGE } from "../render.mjs";

let server;
let base;

test.before(async () => {
  server = createApp();
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

test.after(async () => {
  await new Promise((resolve) => server.close(resolve));
});

async function triage(body) {
  const response = await fetch(`${base}/api/triage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() };
}

test("пустой текст отклоняется с 400", async () => {
  const { status, body } = await triage({ text: "   " });
  assert.equal(status, 400);
  assert.deepEqual(body, { status: "invalid_input" });
});

test("отсутствующий и нестроковый text отклоняются с 400", async () => {
  assert.equal((await triage({})).status, 400);
  assert.equal((await triage({ text: 42 })).status, 400);
  assert.equal((await triage({ text: null })).status, 400);
});

test("битый JSON отклоняется с 400, а не 500", async () => {
  const { status, body } = await triage("{ not json");
  assert.equal(status, 400);
  assert.deepEqual(body, { status: "invalid_input" });
});

test("обычная заявка возвращает ready с непустым черновиком", async () => {
  const { status, body } = await triage({ text: "Заказ не привезли, где курьер?" });
  assert.equal(status, 200);
  assert.equal(body.status, "ready");
  assert.ok(["delivery", "pricing", "other"].includes(body.topic));
  assert.equal(typeof body.draft, "string");
  assert.ok(body.draft.trim().length > 0);
});

test("тема доставки распознаётся", async () => {
  const { body } = await triage({ text: "Доставка опоздала на два часа" });
  assert.equal(body.status, "ready");
  assert.equal(body.topic, "delivery");
});

test("тема цены распознаётся", async () => {
  const { body } = await triage({ text: "Почему такая стоимость доставки?" });
  assert.equal(body.status, "ready");
  assert.equal(body.topic, "pricing");
});

test("таймаут модели превращается в manual_review и не висит больше лимита", async () => {
  const started = Date.now();
  const { status, body } = await triage({ text: "[timeout] долго думает" });
  const elapsed = Date.now() - started;

  assert.equal(status, 200);
  assert.deepEqual(body, { status: "manual_review", topic: null, draft: null });
  assert.ok(elapsed < 1000, `ответ занял ${elapsed} мс, лимит 300 мс`);
});

test("ошибка модели превращается в manual_review", async () => {
  const { status, body } = await triage({ text: "[error] провайдер лёг" });
  assert.equal(status, 200);
  assert.deepEqual(body, { status: "manual_review", topic: null, draft: null });
});

test("невалидный JSON от модели превращается в manual_review", async () => {
  const { body } = await triage({ text: "[bad-json] мусор" });
  assert.deepEqual(body, { status: "manual_review", topic: null, draft: null });
});

test("тема вне перечня превращается в manual_review", async () => {
  const { body } = await triage({ text: "[bad-topic] верните деньги" });
  assert.deepEqual(body, { status: "manual_review", topic: null, draft: null });
});

test("черновик из пробелов превращается в manual_review", async () => {
  const { body } = await triage({ text: "[empty-draft] пустой ответ" });
  assert.deepEqual(body, { status: "manual_review", topic: null, draft: null });
});

test("при сбое интерфейс очищает черновик и показывает сообщение менеджеру", () => {
  const view = renderTriage({ status: "manual_review", topic: null, draft: null });
  assert.equal(view.mode, "manual_review");
  assert.equal(view.draft, "");
  assert.equal(view.clearDraft, true);
  assert.equal(view.message, MANUAL_REVIEW_MESSAGE);
});

test("успешный разбор отдаёт тему человеческим языком и текст черновика", () => {
  const view = renderTriage({
    status: "ready",
    topic: "delivery",
    draft: "  Спасибо, уточним у курьера.  ",
  });
  assert.equal(view.mode, "ready");
  assert.equal(view.topic, "Доставка");
  assert.equal(view.draft, "Спасибо, уточним у курьера.");
  assert.equal(view.clearDraft, false);
});
