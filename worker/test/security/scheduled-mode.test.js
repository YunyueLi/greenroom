// Worker 的维护入口也属于托管产品边界：APP_MODE 不合法时，HTTP 模型路由失败关闭
// 还不够；cron 和匿名 keepalive 同样不得外呼或修改用户分享数据。
import worker from "../../src/index.js";
import { SELF, env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { counters, resetCounters } from "../helpers/counters.js";

const API = "https://greenroom-api.ungetsu.net";
const INVALID_MODES = [undefined, "selfhost", "test", "development", "future-mode"];
let savedMode;

beforeEach(() => { savedMode = env.APP_MODE; });
afterEach(() => {
  if (savedMode === undefined) delete env.APP_MODE;
  else env.APP_MODE = savedMode;
});

async function seedExpired(code) {
  await env.SHARE.prepare(
    "INSERT INTO gr_shares (code,user_id,html,title,lang,bytes,created_at,expires_at) VALUES (?,?,?,?,?,?,?,?)"
  ).bind(
    code,
    "u1",
    "<p>private resume</p>",
    "resume",
    "en",
    20,
    new Date().toISOString(),
    new Date(Date.now() - 86400000).toISOString(),
  ).run();
}

async function runScheduled() {
  return worker.scheduled({ cron: "23 */6 * * *" }, env, { waitUntil() {} });
}

describe("非法运行模式下维护入口零副作用", () => {
  it("五种非法或缺失模式下 scheduled 不外呼、不清空分享", async () => {
    await seedExpired("modeCron");
    for (const mode of INVALID_MODES) {
      if (mode === undefined) delete env.APP_MODE;
      else env.APP_MODE = mode;
      await resetCounters();
      await runScheduled();
      const row = await env.SHARE.prepare("SELECT html FROM gr_shares WHERE code=?").bind("modeCron").first();
      expect(row.html, String(mode)).toBe("<p>private resume</p>");
      const count = await counters();
      expect(count.supabaseCalls, String(mode)).toBe(0);
    }
  });

  it("五种非法或缺失模式下 /keepalive 返回 404 且不触发外呼", async () => {
    for (const mode of INVALID_MODES) {
      if (mode === undefined) delete env.APP_MODE;
      else env.APP_MODE = mode;
      await resetCounters();
      const res = await SELF.fetch(`${API}/keepalive`);
      expect(res.status, String(mode)).toBe(404);
      expect((await counters()).supabaseCalls, String(mode)).toBe(0);
    }
  });
});

describe("正式模式下维护任务仍正常运行", () => {
  for (const mode of ["production", "staging"]) {
    it(`${mode} 会清空到期分享正文且不再外呼 Supabase`, async () => {
      env.APP_MODE = mode;
      await seedExpired(`valid${mode}`);
      await resetCounters();
      await runScheduled();
      const row = await env.SHARE.prepare("SELECT html FROM gr_shares WHERE code=?")
        .bind(`valid${mode}`).first();
      expect(row.html).toBe("");
      expect((await counters()).supabaseCalls).toBe(0);
    });
  }
});
