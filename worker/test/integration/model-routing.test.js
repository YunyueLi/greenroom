// Real hosted routes, signed test identity, isolated D1 and intercepted upstream only.
import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import worker from "../../src/index.js";
import { bearer } from "../helpers/auth.js";
import { counters, resetCounters } from "../helpers/counters.js";
import { seedCredits } from "../helpers/setup.js";

const MODEL = "deepseek-flash";
const API = "https://greenroom-api.ungetsu.net";
const USER = "11111111-2222-3333-4444-555555555555";
const IMAGE = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aRZkAAAAASUVORK5CYII=";

async function call(route, body, { country, overrides = {}, operationId = crypto.randomUUID(), onChunk } = {}) {
  const config = {
    ...env,
    MODEL_API_BASE: "https://api.deepseek.com/v1",
    MODEL_NAME: MODEL,
    MODEL_NAME_PRO: undefined,
    MODEL_NAME_VISION: undefined,
    MODEL_NAME_VISION_INTL: undefined,
    ...overrides,
  };
  const pending = [];
  const request = new Request(API + route, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "X-Greenroom-Operation-Id": operationId,
      ...(await bearer({ sub: USER })),
    },
    body: JSON.stringify(body),
    ...(country ? { cf: { country } } : {}),
  });
  const response = await worker.fetch(request, config, { waitUntil(p) { pending.push(p); } });
  let text = "";
  if (onChunk) {
    const reader = response.body.getReader(), decoder = new TextDecoder();
    while (true) { const {value,done} = await reader.read(); if (done) break; const part=decoder.decode(value,{stream:true}); text += part; onChunk(part); }
  } else text = await response.text();
  await Promise.all(pending);
  return { response, text };
}

async function prepare() {
  await seedCredits(USER, 500);
  await resetCounters();
}

function expectModel(request, model = MODEL) {
  expect(request.model).toBe(model);
  expect(request.thinking).toEqual({ type: "disabled" });
  expect(request.reasoning).toBeUndefined();
  expect(request.provider).toBeUndefined();
}

describe("DeepSeek official Flash hosted routing", () => {
  it("text calls ignore client model overrides and estimate direct DeepSeek cost", async () => {
    await prepare();
    const { response } = await call("/api/model", {
      messages: [{ role: "user", content: "Synthetic model migration check" }],
      stream: false, model: "client-cannot-pick-model",
    });
    expect(response.status).toBe(200);
    const observed = await counters();
    expect(observed.modelCalls).toBe(1);
    expectModel(observed.modelRequests[0]);
    const row = await env.DB.prepare("SELECT service,basis,currency,cny FROM upstream_cost_daily LIMIT 1").first();
    expect(row).toMatchObject({ service: "deepseek", basis: "estimated", currency: "CNY" });
    expect(row.cny).toBeCloseTo(0.0000648, 8);
  });

  it("generation-tier mock calls default to the same model", async () => {
    await prepare();
    const { response } = await call("/api/mock", { stage: "question", ws: {}, history: [] });
    expect(response.status).toBe(200);
    const request = (await counters()).modelRequests[0];
    expectModel(request);
    expect(request.messages.at(-1)).toMatchObject({ role: "user" });
    expect(request.messages.at(-1).content).toContain("第一个面试问题");
  });

  it("mock prompt scaffolding is withheld and the failed turn is not charged", async () => {
    await prepare();
    const operationId = "mock-scaffold-rejection";
    const chunks=[];
    await expect(call("/api/mock", { stage: "interview", ws: { resume: "mock-private-scaffold-fixture" }, history: [] }, { operationId, onChunk: part => chunks.push(part) })).rejects.toThrow();
    expect(chunks).toEqual([]);
    expect(await env.DB.prepare("SELECT state,result_valid FROM ai_operation WHERE user_id=? AND operation_id=?").bind(USER,operationId).first()).toMatchObject({ state: "failed", result_valid: 0 });
    expect(await env.DB.prepare("SELECT state FROM credit_reservation WHERE user_id=? AND operation_id=? ORDER BY attempt DESC LIMIT 1").bind(USER,operationId).first()).toMatchObject({ state: "released" });
  });

  it.each(["CN", "HK", "US", undefined])("image reading uses Flash for country %s", async (country) => {
    await prepare();
    const { response, text } = await call("/api/vision", { image: IMAGE }, { country });
    expect(response.status).toBe(200);
    expect(JSON.parse(text)).toEqual({ text: "好", model: MODEL });
    const [upstream] = (await counters()).modelRequests;
    expectModel(upstream);
    expect(upstream.messages[1].content).toContainEqual({ type: "image_url", image_url: { url: IMAGE } });
  });

  it.each(["CN", "US"])("scanned resumes retain page order and review requirement in %s", async (country) => {
    await prepare();
    const { response, text } = await call("/api/resume-vision", {
      pages: [{ page: 2, image: IMAGE }, { page: 1, image: IMAGE }], fileName: "synthetic-resume.pdf",
    }, { country });
    expect(response.status).toBe(200);
    expect(JSON.parse(text)).toMatchObject({ pages: 2, reviewRequired: true, text: "好" });
    const [upstream] = (await counters()).modelRequests;
    expectModel(upstream);
    expect(upstream.messages[1].content.filter(p => p.type === "text").map(p => p.text)).toEqual([
      "文件名：synthetic-resume.pdf", "第 1 页", "第 2 页",
    ]);
    expect(upstream.messages[1].content.filter(p => p.type === "image_url")).toHaveLength(2);
  });

  it.each([
    ["CN", "MODEL_NAME_VISION"], ["US", "MODEL_NAME_VISION_INTL"],
  ])("explicit server rollback remains available in %s", async (country, field) => {
    await prepare();
    const { response } = await call("/api/vision", { image: IMAGE }, {
      country, overrides: { [field]: "controlled-vision-rollback" },
    });
    expect(response.status).toBe(200);
    expectModel((await counters()).modelRequests[0], "controlled-vision-rollback");
  });

  it("retrying the same image operation returns completion metadata without another model call or charge", async () => {
    await prepare();
    const options = { country: "CN", operationId: "migration-image-replay" };
    const first = await call("/api/vision", { image: IMAGE }, options);
    const second = await call("/api/vision", { image: IMAGE }, options);
    expect(first.response.status).toBe(200);
    expect(second.response.status).toBe(409);
    expect(JSON.parse(second.text)).toMatchObject({ error: "operation-result-not-retained", state: "completed" });
    expect((await counters()).modelCalls).toBe(1);
    const row = await env.DB.prepare("SELECT COUNT(*) AS count FROM credit_reservation WHERE state='settled'").first();
    expect(row.count).toBe(1);
  });
});
