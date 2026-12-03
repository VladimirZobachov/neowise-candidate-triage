import { createServer as createHttpServer } from "node:http";
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { classify } from "./mock-ai.mjs";

const MODEL_TIMEOUT_MS = 300;
const MAX_BODY_BYTES = 100 * 1024;
const ALLOWED_TOPICS = new Set(["delivery", "pricing", "other"]);

const MANUAL_REVIEW = { status: "manual_review", topic: null, draft: null };

function sendJson(response, status, body) {
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  response.end(JSON.stringify(body));
}

async function readBody(request) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) throw new Error("body_too_large");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

function parseInput(raw) {
  let payload;
  try {
    payload = JSON.parse(raw);
  } catch {
    return null;
  }
  if (payload === null || typeof payload !== "object" || Array.isArray(payload)) return null;
  if (typeof payload.text !== "string") return null;
  const text = payload.text.trim();
  return text.length > 0 ? text : null;
}

async function callModel(text) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), MODEL_TIMEOUT_MS);
  try {
    return await Promise.race([
      classify(text, { signal: controller.signal }),
      new Promise((_, reject) => {
        controller.signal.addEventListener("abort", () => reject(new Error("model_timeout")), {
          once: true,
        });
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

function normalizeModelOutput(raw) {
  if (typeof raw !== "string") return null;
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) return null;
  if (typeof parsed.topic !== "string" || !ALLOWED_TOPICS.has(parsed.topic)) return null;
  if (typeof parsed.draft !== "string") return null;
  const draft = parsed.draft.trim();
  if (draft.length === 0) return null;
  return { topic: parsed.topic, draft };
}

async function handleTriage(request, response) {
  let raw;
  try {
    raw = await readBody(request);
  } catch {
    return sendJson(response, 400, { status: "invalid_input" });
  }

  const text = parseInput(raw);
  if (text === null) return sendJson(response, 400, { status: "invalid_input" });

  let modelRaw;
  try {
    modelRaw = await callModel(text);
  } catch {
    return sendJson(response, 200, MANUAL_REVIEW);
  }

  const result = normalizeModelOutput(modelRaw);
  if (result === null) return sendJson(response, 200, MANUAL_REVIEW);

  return sendJson(response, 200, { status: "ready", topic: result.topic, draft: result.draft });
}

export function createApp() {
  const htmlUrl = new URL("./index.html", import.meta.url);
  const renderUrl = new URL("./render.mjs", import.meta.url);

  return createHttpServer(async (request, response) => {
    const { method, url } = request;

    if (method === "GET" && url === "/") {
      response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      response.end(await readFile(htmlUrl));
      return;
    }

    if (method === "GET" && url === "/render.mjs") {
      response.writeHead(200, { "Content-Type": "text/javascript; charset=utf-8" });
      response.end(await readFile(renderUrl));
      return;
    }

    if (method === "POST" && url === "/api/triage") {
      try {
        await handleTriage(request, response);
      } catch {
        if (!response.headersSent) sendJson(response, 500, { status: "server_error" });
      }
      return;
    }

    sendJson(response, 404, { status: "not_found" });
  });
}

const isMain =
  process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isMain) {
  const port = Number(process.env.PORT || 3000);
  createApp().listen(port, "127.0.0.1", () => {
    console.log(`Triage UI: http://127.0.0.1:${port}`);
  });
}
