#!/usr/bin/env node
/* 简历工作室保存与云端往返回归。
   真实点击结构化编辑器、删除头像并保存，等待超过自动同步的四秒防抖，再验证：
   当前页面、刷新后、第二个隔离浏览器上下文都得到同一份新稿，旧头像不会复活。 */

import { createRequire } from "node:module";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { chromePath } from "./lib/chrome-path.mjs";
import { mkdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const req = createRequire(join(ROOT, "app-v2", "package.json"));
const puppeteer = (await import(pathToFileURL(req.resolve("puppeteer-core")).href)).default;
const { isDeliveryBlocker } = await import(
  pathToFileURL(join(ROOT, "app-v2", "src", "lib", "resume-delivery-policy.mjs")).href
);
const BASE = process.env.GR_BASE ?? "http://127.0.0.1:5347";
const UID = "resume-persistence-user";
const CLOUDFLARE_AUTH = process.env.GR_AUTH_PROVIDER === "cloudflare";
const snapshotPath = CLOUDFLARE_AUTH ? "/api/workspace/manifest" : "/rest/v1/rpc/gr_sync_pull";
const snapshotMethod = CLOUDFLARE_AUTH ? "GET" : "POST";
const profileWritePath = CLOUDFLARE_AUTH ? "/api/workspace/save" : "/rest/v1/rpc/gr_profile_cas";
const SCREENSHOT_DIR = process.env.GR_SCREENSHOT_DIR || "";
const DRAFT_ONLY = process.env.GR_STUDIO_DRAFT_ONLY === "1";
const STYLE_ONLY = process.env.GR_STUDIO_STYLE_ONLY === "1";
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/* chromePath is imported from ./lib/chrome-path.mjs */

const failures = [];
let checks = 0;
function check(condition, message, detail = "") {
  checks++;
  console.log(`${condition ? "  ✓" : "  ✗"} ${message}${detail ? `　${detail}` : ""}`);
  if (!condition) failures.push(message);
}

async function stylePanelOpen(page) {
  return page.$eval(".sheet-menu-unified", (node) => node instanceof HTMLElement && node.getClientRects().length > 0).catch(() => false);
}

async function openStylePanel(page) {
  if (await stylePanelOpen(page)) return;
  const direct = await page.$eval(
    ".sheet-tool",
    (node) => node instanceof HTMLElement && node.getClientRects().length > 0
  ).catch(() => false);
  if (direct) {
    await page.locator(".sheet-tool").click();
  } else {
    await page.locator(".studio-document-more").click();
    await page.waitForSelector(".studio-document-menu", { visible: true, timeout: 5000 });
    const styleItem = await page.$$(".studio-document-menu .menu-item");
    let clicked = false;
    for (const item of styleItem) {
      const text = await item.evaluate((node) => node.textContent?.trim() ?? "");
      if (!/版式|Layout/i.test(text)) continue;
      await item.click();
      clicked = true;
      break;
    }
    if (!clicked) throw new Error("文档更多菜单中找不到版式入口");
  }
  await page.waitForSelector(".sheet-menu-unified", { visible: true, timeout: 5000 });
}

async function closeStylePanel(page) {
  for (let attempt = 0; attempt < 4 && await stylePanelOpen(page); attempt++) {
    const visibleKind = await page.evaluate(() => {
      const shown = (selector) => [...document.querySelectorAll(selector)]
        .some((node) => node instanceof HTMLElement && node.getClientRects().length > 0);
      return shown(".studio-style-dock") ? "dock" : shown(".sheet-menu-modal") ? "modal" : "popover";
    });
    if (visibleKind === "dock") {
      await clickVisible(page, ".studio-style-dock .dlg-x");
    } else if (visibleKind === "modal") {
      await clickVisible(page, ".sheet-menu-mobile-head .dlg-x");
    } else {
      await page.keyboard.press("Escape");
      await sleep(80);
      if (await stylePanelOpen(page)) await page.mouse.click(4, 4);
    }
    await sleep(80);
  }
  await page.waitForFunction(() => ![...document.querySelectorAll(".sheet-menu-unified")]
    .some((node) => node instanceof HTMLElement && node.getClientRects().length > 0), { timeout: 5000 });
}

async function clickVisible(page, selector) {
  const clicked = await page.$$eval(selector, (nodes) => {
    const node = nodes.find((candidate) => candidate instanceof HTMLElement && candidate.getClientRects().length > 0);
    if (!(node instanceof HTMLElement)) return false;
    node.click();
    return true;
  });
  if (!clicked) throw new Error(`找不到可见控件：${selector}`);
}

async function assertArchiveDialogLayout(page) {
  await page.locator(".rshome-archive-trigger").click();
  await page.waitForSelector(".rshome-archive-dialog", { visible: true, timeout: 5000 });
  const archiveLayout = await page.evaluate(() => {
    const dialog = document.querySelector(".rshome-archive-dialog")?.getBoundingClientRect();
    const list = document.querySelector(".rshome-archive-list")?.getBoundingClientRect();
    const row = document.querySelector(".rshome-archive-row")?.getBoundingClientRect();
    const copy = document.querySelector(".rshome-archive-row-copy")?.getBoundingClientRect();
    const restore = document.querySelector(".rshome-archive-restore")?.getBoundingClientRect();
    const rowNode = document.querySelector(".rshome-archive-row");
    const rowStyle = rowNode ? getComputedStyle(rowNode) : null;
    return {
      inset: dialog && row ? row.left - dialog.left : -1,
      listInset: dialog && list ? list.left - dialog.left : -1,
      gap: copy && restore ? restore.left - copy.right : -1,
      contained: !!(row && copy && restore && copy.left >= row.left && restore.right <= row.right),
      radius: rowStyle ? Number.parseFloat(rowStyle.borderRadius) : 0,
    };
  });
  check(
    archiveLayout.inset >= 11.5 && archiveLayout.listInset >= 0 && archiveLayout.gap >= 12 && archiveLayout.contained && archiveLayout.radius >= 8,
    "归档弹窗使用内收卡片列表，信息与恢复动作不再贴边或悬空",
    JSON.stringify(archiveLayout)
  );
  if (SCREENSHOT_DIR) await page.screenshot({ path: join(SCREENSHOT_DIR, "studio-archive-dialog.png"), fullPage: false });
  await page.locator(".rshome-archive-dialog .dlg-x").click();
  await page.waitForSelector(".rshome-archive-dialog", { hidden: true, timeout: 5000 });
}

async function assertResumeLibraryCardLayout(page, mode) {
  const layout = await page.evaluate(() => {
    const grid = document.querySelector(".rshome-grid");
    const card = document.querySelector(".rshome-card.is-base");
    const paper = card?.querySelector(".rshome-card-paper");
    const head = card?.querySelector(".rshome-card-head");
    const meta = card?.querySelector(".rshome-card-meta");
    const history = card?.querySelector(".rshome-card-top .pill");
    const state = card?.querySelector(".rshome-card-state");
    const open = card?.querySelector(".rshome-card-open");
    const manage = card?.closest(".rshome-card-frame")?.querySelector(".rshome-manage");
    const manageIcon = manage?.querySelector("svg");
    const openIcon = open?.querySelector("svg");
    const rect = (node) => {
      if (!(node instanceof Element)) return null;
      const value = node.getBoundingClientRect();
      return {
        width: value.width,
        height: value.height,
        top: value.top,
        right: value.right,
        bottom: value.bottom,
        left: value.left,
      };
    };
    return {
      columns: grid instanceof HTMLElement ? getComputedStyle(grid).gridTemplateColumns.split(" ").length : 0,
      card: rect(card),
      paper: rect(paper),
      head: rect(head),
      state: rect(state),
      open: rect(open),
      manage: rect(manage),
      manageIcon: rect(manageIcon),
      openIcon: rect(openIcon),
      usesSharedStatus: state?.querySelector(".pill") instanceof HTMLElement,
      usesSharedTextAction: open?.classList.contains("rshome-text-action") ?? false,
      usesSharedIconButton: manage?.classList.contains("iconbtn") ?? false,
      hasHistoryPill: history instanceof HTMLElement,
      metaText: meta?.textContent?.trim() ?? "",
    };
  });
  const desktop = mode === "desktop";
  check(
    layout.columns === (desktop ? 2 : 1),
    `${desktop ? "桌面" : "手机"}简历库使用完整卡片列数`,
    JSON.stringify(layout.columns)
  );
  check(
    !!layout.card && !!layout.paper && !!layout.head
      && (desktop
        ? layout.card.width >= 480 && Math.abs(layout.paper.height - layout.card.height) <= 2
        : Math.abs(layout.paper.width - layout.card.width) <= 2 && layout.paper.height >= 120),
    `${desktop ? "桌面" : "手机"}缩略图与版本信息保持清晰分区`,
    JSON.stringify({ card: layout.card, paper: layout.paper, head: layout.head })
  );
  check(
    !layout.manage || (layout.manage.width >= 44 && layout.manage.height >= 44),
    "简历管理操作保留 44px 触控区域",
    JSON.stringify(layout.manage)
  );
  check(
    !layout.manage || (!!layout.card && layout.manage.top - layout.card.top <= 8),
    "简历管理菜单固定在卡片右上角",
    JSON.stringify({ card: layout.card, manage: layout.manage })
  );
  check(
    !layout.manage || (!!layout.open && !!layout.state && !!layout.manageIcon && !!layout.openIcon
      && Math.abs(layout.manageIcon.right - layout.openIcon.right) <= 1
      && Math.abs(
        layout.state.top + layout.state.height / 2
        - (layout.open.top + layout.open.height / 2)
      ) <= 1),
    "底部状态与继续编辑垂直居中，右侧图标视觉边缘对齐",
    JSON.stringify({ manageIcon: layout.manageIcon, state: layout.state, open: layout.open, openIcon: layout.openIcon })
  );
  check(
    layout.usesSharedStatus && layout.usesSharedTextAction && layout.usesSharedIconButton,
    "交付状态、继续编辑与管理菜单均复用现有组件规范",
    JSON.stringify({
      status: layout.usesSharedStatus,
      textAction: layout.usesSharedTextAction,
      iconButton: layout.usesSharedIconButton,
    })
  );
  check(
    layout.hasHistoryPill && !layout.metaText.includes("·"),
    "历史版本使用现有计数组件，不与说明拼成点串",
    JSON.stringify({ hasHistoryPill: layout.hasHistoryPill, metaText: layout.metaText })
  );
}

async function focusVisible(page, selector) {
  const focused = await page.$$eval(selector, (nodes) => {
    const node = nodes.find((candidate) => candidate instanceof HTMLElement && candidate.getClientRects().length > 0);
    if (!(node instanceof HTMLElement)) return false;
    if (document.activeElement !== node) node.focus();
    return true;
  });
  if (!focused) throw new Error(`找不到可见控件：${selector}`);
}

const oldAt = "2026-08-20T08:00:00.000Z";
const oldResume = [
  "林一帆",
  "上海　Github: https://github.example.test/linyifan　Tele: 13800000000　Mail: [linyifan@example.test](mailto:linyifan@example.test?subject=%E7%AE%80%E5%8E%86)",
  "",
  "基本信息",
  "性别：男",
  "",
  "求职意向",
  "当前状态：在职，考虑机会",
  "期望城市：上海",
  "期望职位：产品经理",
  "",
  "工作经历",
  "星澜科技｜产品经理｜平台组｜上海｜2023.04 - 至今",
  "- 负责产品规划与交付。",
  "- 负责跨部门用户研究与上线规划政",
  "- 策行为评估流程。",
  "- 迭代业务结构并完善新人培训体系，建立敏捷调",
  "- 研流程；每个版本节省有效人力。",
  "- 搭建资源评估标准，论证美术焕新对存量内容复",
  "- 购与用户活跃度的拉动效应。",
  "- 绘制产业链图谱，识别并测算高价值环",
  "- 节，输出战略切入点建议。",
  "- 端到端负责产品全周期，在核心研发线上管理产品",
  "- 与设计团队，与工程团队共同决策并交付。",
  "- 建立跨部门监修流程，完成V5.2至V5.4版本",
  "- 日本区域的台本、通稿和宣发审核。",
  "- 对标多家数字平台，分析流量",
  "- +金融闭环模式，核心方案被纳入新业务提案。",
  "",
  "教育经历",
  "复旦大学｜产品设计｜2019.09 - 2023.06",
  "",
  "其他",
  "语言能力：普通话、英语",
].join("\n");
const oldAvatar = {
  src: "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='20' height='24'%3E%3Crect width='20' height='24' fill='%230b825e'/%3E%3C/svg%3E",
  shape: "circle",
};

let remoteProfile = {
  v: 2,
  stories: [],
  bullets: {},
  removed: {},
  resumeText: oldResume,
  resumeUpdatedAt: oldAt,
  avatar: oldAvatar,
  avatarUpdatedAt: oldAt,
};
let remoteProfileUpdatedAt = oldAt;
let profileWrites = 0;
let profilePostStarted = 0;
let holdNextProfilePost = false;
let heldProfilePostFinish = null;
let failProfilePosts = 0;
let snapshotReads = 0;
let failSnapshotReads = 0;
const otherCloudRecords = new Map();

/* PostgreSQL jsonb 保存对象时不保留输入键序。旧回归把 POST 的请求体原样返回，导致
   客户端拿 JSON.stringify 做错误的字节级比较也会通过。这里反转每层对象键，模拟
   真实数据库的语义等价回执：内容没变，但序列化顺序必然不同。 */
function jsonbRoundTrip(value) {
  if (Array.isArray(value)) return value.map(jsonbRoundTrip);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(Object.entries(value).reverse().map(([key, item]) => [key, jsonbRoundTrip(item)]));
}

const cors = {
  "Access-Control-Allow-Origin": new URL(BASE).origin,
  "Access-Control-Allow-Credentials": "true",
  "Access-Control-Allow-Headers": "apikey, authorization, content-type, prefer",
  "Access-Control-Allow-Methods": "GET, POST, PATCH, DELETE, OPTIONS",
};
function cloudHash(value) {
  const canonical = v => Array.isArray(v) ? v.map(canonical) : v && typeof v === "object"
    ? Object.fromEntries(Object.keys(v).sort().map(key => [key, canonical(v[key])])) : v;
  return createHash("sha256").update(JSON.stringify(canonical(value))).digest("hex");
}

async function wireCloud(page) {
  await page.setRequestInterception(true);
  page.on("request", (request) => {
    const url = request.url();
    const parsed = new URL(url);
    /* 认证端点已固定为构建期官方 Supabase，浏览器存储不能再覆盖。回归因此按
       Supabase 路径拦截，而不是依赖早已退役的测试域名；仍只接管 auth/rest，
       应用自身的 HTML、脚本和图片全部照常从正在验收的构建读取。 */
    if (!/^\/(?:auth|rest)\/v1\//.test(parsed.pathname) && !(CLOUDFLARE_AUTH && /^\/api\/(auth|workspace)\//.test(parsed.pathname))) {
      if (parsed.origin === new URL(BASE).origin || /^(data:|blob:)/.test(url)) void request.continue();
      else void request.abort();
      return;
    }
    const method = request.method();
    const reply = (status, body = "", contentType = "application/json") =>
      request.respond({ status, headers: cors, contentType, body });
    if (method === "OPTIONS") {
      void reply(204);
      return;
    }
    if (CLOUDFLARE_AUTH && parsed.pathname === "/api/auth/factors") {
      void reply(200, JSON.stringify({userId:UID,factors:[]})); return;
    }
    if (CLOUDFLARE_AUTH && parsed.pathname === "/api/auth/get-session") {
      const value = session();
      void request.respond({status:200,headers:{...cors,"set-auth-token":value.access_token,"Access-Control-Expose-Headers":"set-auth-token"},contentType:"application/json",body:JSON.stringify({user:{id:UID,email:value.email},session:{expiresAt:new Date(value.expires_at*1000).toISOString(),mfaVerified:true}})}); return;
    }
    if (CLOUDFLARE_AUTH && parsed.pathname === "/api/workspace/manifest") {
      snapshotReads++;
      if (failSnapshotReads > 0) { failSnapshotReads--; void reply(500, JSON.stringify({error:"temporary-snapshot-failure"})); return; }
      const profiles=remoteProfile?[{kind:"profile",key:"",revision:remoteProfileUpdatedAt,hash:cloudHash(remoteProfile),updated_at:remoteProfileUpdatedAt,size_bytes:JSON.stringify(remoteProfile).length}]:[];
      void reply(200, JSON.stringify({version:1,rows:[...profiles,...[...otherCloudRecords.values()].map(({data,...head})=>head)]})); return;
    }
    if (CLOUDFLARE_AUTH && parsed.pathname === "/api/workspace/read") {
      const payload = JSON.parse(request.postData() || "{}");
      if (payload.kind !== "profile") {
        const row=otherCloudRecords.get(JSON.stringify([payload.kind,payload.key]));
        void reply(row?.revision===payload.revision?200:409,JSON.stringify(row??{})); return;
      }
      if (!remoteProfile || payload.revision !== remoteProfileUpdatedAt) { void reply(409); return; }
      void reply(200, JSON.stringify({kind:"profile",key:"",revision:remoteProfileUpdatedAt,hash:cloudHash(remoteProfile),updated_at:remoteProfileUpdatedAt,data:remoteProfile})); return;
    }
    if (CLOUDFLARE_AUTH && parsed.pathname === "/api/workspace/delete") {
      const payload = JSON.parse(request.postData() || "{}");
      if (payload.kind !== "profile") {
        const key=JSON.stringify([payload.kind,payload.key]),row=otherCloudRecords.get(key);
        if (row?.revision !== payload.expectedRevision) { void reply(409); return; }
        otherCloudRecords.delete(key); void reply(200,JSON.stringify({changed:true})); return;
      }
      if (payload.expectedRevision !== remoteProfileUpdatedAt) { void reply(409); return; }
      remoteProfile = null; remoteProfileUpdatedAt = null; void reply(200,JSON.stringify({changed:true})); return;
    }
    if (parsed.pathname === "/auth/v1/user") {
      void reply(200, JSON.stringify({ id: UID, email: "resume-persistence@example.test", factors: [] }));
      return;
    }
    if (parsed.pathname === "/rest/v1/rpc/gr_sync_pull" && method === "POST") {
      snapshotReads++;
      if (failSnapshotReads > 0) {
        failSnapshotReads--;
        void reply(500, JSON.stringify({error: "temporary-snapshot-failure"}));
        return;
      }
      const known = JSON.parse(request.postData() || "{}").p_known ?? {};
      const hash = createHash("md5").update(JSON.stringify({ data: remoteProfile, updated_at: remoteProfileUpdatedAt })).digest("hex");
      void reply(200, JSON.stringify({version: 1, rows: remoteProfile ? [{
        kind: "profile", key: "", updated_at: remoteProfileUpdatedAt, hash,
        ...(known.profile?.[""] === hash ? {} : {data: remoteProfile}),
      }] : []}));
      return;
    }
    if (parsed.pathname === "/rest/v1/gr_jobs") {
      void reply(method === "GET" ? 200 : 201, method === "GET" ? "[]" : "");
      return;
    }
    if (parsed.pathname === "/rest/v1/gr_docs") {
      void reply(method === "GET" ? 200 : method === "DELETE" ? 204 : 201, method === "GET" ? "[]" : "");
      return;
    }
    if (parsed.pathname === "/rest/v1/gr_profile") {
      if (method === "GET") {
        void reply(200, JSON.stringify(remoteProfile
          ? [{ data: remoteProfile, updated_at: remoteProfileUpdatedAt }]
          : []));
        return;
      }
      if (method === "DELETE") {
        remoteProfile = null;
        remoteProfileUpdatedAt = null;
        void reply(204, "");
        return;
      }
    }
    if (parsed.pathname === profileWritePath && method === "POST") {
        try {
          const payload = JSON.parse(request.postData() || "{}");
          if (CLOUDFLARE_AUTH && payload.kind !== "profile") {
            const key=JSON.stringify([payload.kind,payload.key]),previous=otherCloudRecords.get(key);
            if ((previous?.revision??null) !== payload.expectedRevision) { void reply(409); return; }
            const hash=cloudHash(payload.data),changed=previous?.hash!==hash;
            const revision=changed?createHash("sha256").update(`${previous?.revision??""}:${hash}`).digest("hex"):previous.revision;
            otherCloudRecords.set(key,{kind:payload.kind,key:payload.key,data:jsonbRoundTrip(payload.data),hash,revision,updated_at:new Date().toISOString(),size_bytes:JSON.stringify(payload.data).length});
            void reply(200,JSON.stringify({changed,hash,revision})); return;
          }
          if (CLOUDFLARE_AUTH) {
            payload.p_expect_exists = payload.expectedRevision !== null;
            payload.p_expected_updated_at = payload.expectedRevision;
            payload.p_next_data = payload.data;
            payload.p_next_updated_at = new Date(Math.max(Date.now(),Date.parse(remoteProfileUpdatedAt || "")+1 || 0)).toISOString();
          }
          profilePostStarted++;
          const hold = holdNextProfilePost;
          holdNextProfilePost = false;
          const fail = failProfilePosts > 0;
          if (fail) failProfilePosts--;
          const finish = () => {
            if (fail) {
              void reply(500, JSON.stringify({ error: "internal-profile-write", table: "gr_profile" }));
              return;
            }
            const exists = !!remoteProfile;
            const matches = payload.p_expect_exists
              ? exists && payload.p_expected_updated_at === remoteProfileUpdatedAt
              : !exists;
            if (!matches) {
              void reply(CLOUDFLARE_AUTH ? 409 : 200, "[]");
              return;
            }
            if (payload.p_next_data) {
              remoteProfile = jsonbRoundTrip(payload.p_next_data);
              remoteProfileUpdatedAt = payload.p_next_updated_at ?? new Date().toISOString();
              profileWrites++;
            }
            /* 显式保存现在要求数据库返回落库后的记录；空 201 不再被当作成功。 */
            void reply(200, JSON.stringify(CLOUDFLARE_AUTH ? {changed:true,revision:remoteProfileUpdatedAt,hash:cloudHash(remoteProfile)} : [{
              data: remoteProfile,
              updated_at: remoteProfileUpdatedAt,
            }]));
          };
          if (hold) heldProfilePostFinish = finish;
          else finish();
        } catch {
          void reply(400, JSON.stringify({ error: "bad-fixture" }));
        }
        return;
    }
    void reply(404, JSON.stringify({ error: "not-found" }));
  });
}

function session() {
  const exp = Math.floor(Date.now() / 1000) + 3600;
  /* 真实账号若已完成二次验证，工作区路由读取 JWT 的 aal2 后直接放行。
     这个回归只测试保存与跨设备同步，不测试 MFA；假会话因此必须明确处于 aal2，
     否则新认证边界会正确把脚本送到验证页，测试便从未真正进入编辑器。 */
  const payload = Buffer.from(JSON.stringify({ sub: UID, email: "resume-persistence@example.test", exp, aal: "aal2" }))
    .toString("base64url");
  return {
    ...(CLOUDFLARE_AUTH ? {provider:"cloudflare",aal:"aal2"} : {}),
    access_token: `e30.${payload}.test`,
    user_id: UID,
    email: "resume-persistence@example.test",
    expires_at: exp,
  };
}

async function seed(page, { workspace }) {
  await page.goto(BASE + "/icon.svg", { waitUntil: "load" });
  await page.evaluate((fixture) => {
    for (const key of Object.keys(localStorage)) if (key.startsWith("gr_")) localStorage.removeItem(key);
    localStorage.setItem("gr_lang", "zh");
    localStorage.setItem("gr_session", JSON.stringify(fixture.session));
    localStorage.setItem("gr_owner", JSON.stringify({ uid: fixture.session.user_id, hydrated: true }));
    if (fixture.workspace) {
      localStorage.setItem("gr_workspace", JSON.stringify(fixture.workspace));
      localStorage.setItem("gr_studio_view", "edit");
      localStorage.setItem(
        "gr_resume_studio_draft_v1",
        JSON.stringify({ text: fixture.workspace.resumeText, at: fixture.workspace.resumeUpdatedAt, blank: false })
      );
    }
  }, { session: session(), workspace });
}

async function localWorkspace(page) {
  return page.evaluate(() => {
    const workspace = JSON.parse(localStorage.getItem("gr_workspace") || "null");
    if (!workspace) return null;
    /* 断言层给旧字段提供只读别名，方便继续覆盖完整 UI 链路；真实 localStorage 中
       v3 只有 ResumeSet 正文，下面专门断言不会重新写出顶层镜像。 */
    const sets = workspace.resumeSets ?? [];
    const current = sets.find((item) => item.id === workspace.activeSetId && !item.archivedAt)
      ?? sets.find((item) => item.kind === "base")
      ?? sets.find((item) => !item.archivedAt);
    return { ...workspace, resumeText: current?.text ?? "", resumeUpdatedAt: current?.at };
  });
}

async function enterEditor(page) {
  if (await page.$(".red-namefield input")) return;
  await page.waitForFunction(() =>
    !!document.querySelector(".red-namefield input") || [...document.querySelectorAll("button")].some((node) => node.textContent?.includes("继续编辑"))
  );
  await page.evaluate(() => {
    const button = [...document.querySelectorAll("button")].find((node) => node.textContent?.includes("继续编辑"));
    button?.click();
  });
  await page.waitForSelector(".red-namefield input", { timeout: 15_000 });
}

async function fillReactField(page, selector, value) {
  await page.waitForSelector(selector, { visible: true, timeout: 5000 });
  /* Locator.fill 在高负载 Chromium 中偶尔先改了 DOM 值、React 却尚未收到受控输入
     更新；此时恰逢云端回执触发重绘，测试会把测试框架的半次输入误报成产品回退。
     直接调用当前控件原型上的原生 setter 并派发 InputEvent，和搜索选择器的回归
     使用同一条确定性 React 输入边界。随后跨两个绘制周期，确认受控值已写回。 */
  await page.$eval(selector, (node, next) => {
    const prototype = node instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(prototype, "value")?.set;
    if (!(node instanceof HTMLInputElement || node instanceof HTMLTextAreaElement) || !setter) {
      throw new Error("目标节点不是可填写的表单控件");
    }
    /* 真实用户只会在焦点已进入控件后输入。联系方式组也只在这个边界保留
       `Tele: ` / `Mail: ` 这类尚未完成的本地字符；空闲时必须立即回到 doc 真值。 */
    node.focus();
    setter.call(node, next);
    node.dispatchEvent(new InputEvent("input", {
      bubbles: true,
      composed: true,
      data: next,
      inputType: "insertText",
    }));
  }, value);
  await page.waitForFunction(
    (target, expected) => document.querySelector(target)?.value === expected,
    { timeout: 5000 },
    selector,
    value
  );
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
}

function releaseHeldProfilePost() {
  if (!heldProfilePostFinish) throw new Error("没有可释放的在途云端资料写入");
  const finish = heldProfilePostFinish;
  heldProfilePostFinish = null;
  finish();
}

async function openFirstEntry(page) {
  if (await page.$('.red-entry[data-open="1"] .red-line-input')) return;
  const toggled = await page.evaluate(() => {
    const toggle = document.querySelector('.red-entry[data-open="0"] [data-sum]')
      || document.querySelector('.red-entry [data-enttoggle]');
    if (!(toggle instanceof HTMLElement)) return false;
    toggle.click();
    return true;
  });
  if (!toggled) throw new Error("当前简历没有可展开的经历条目");
  await page.waitForSelector('.red-entry[data-open="1"] .red-line-input', { timeout: 5000 });
}

async function openExtrasModule(page) {
  const editor = '[data-kind="extras"][data-editor-mode="rich-text"] [data-rich-document]';
  if (await page.$(editor)) return;
  const toggle = await page.$('[data-kind="extras"] [data-modtoggle]');
  if (!toggle) throw new Error("当前简历没有可展开的其他模块");
  await toggle.click();
  await page.waitForSelector(editor, { timeout: 5000 });
}

async function assertEditorRoundTrip(page, expectedName, expectedCity = "上市啊是") {
  await enterEditor(page);
  check((await page.$eval(".red-namefield input", (node) => node.value)) === expectedName, "重新进入编辑器后姓名正确");
  check(
    (await page.$eval('[data-contact="phone"]', (node) => node.value)) === "13900000000",
    "Tele 标签保存后归一化到电话字段"
  );
  check(
    (await page.$eval('[data-contact="email"]', (node) => node.value)) === "saved@example.test",
    "Mail 标签保存后归一化到邮箱字段"
  );
  check(
    !(await page.$eval('[data-contact="other"]', (node) => node.value)).includes("Tele:") &&
      !(await page.$eval('[data-contact="other"]', (node) => node.value)).includes("Mail:"),
    "电话和邮箱不会重新掉回其他联系方式"
  );
  check(
    (await page.$eval('[data-contact="city"]', (node) => node.value)) === expectedCity,
    "城市字段在重新进入编辑器后保持用户保存的值"
  );
  await openFirstEntry(page);
  const format = await page.evaluate(() => ({
    numbered: document.querySelector('.red-ltb[aria-label="编号列表"]')?.getAttribute("aria-pressed"),
    right: document.querySelector('.red-ltb[aria-label="右对齐"]')?.getAttribute("aria-pressed"),
    indent: document.querySelector(".red-line-row")?.className ?? "",
  }));
  check(format.numbered === "true", "编号格式在重新解析后保留");
  check(format.right === "true", "右对齐格式在重新解析后保留");
  check(format.indent.includes("rl-in1"), "缩进格式在重新解析后保留");
}

async function switchResumeVersion(page, name) {
  await page.locator(".studio-switch").click();
  await page.waitForSelector(".studio-switch-menu", { visible: true });
  const selected = await page.evaluate((wanted) => {
    const item = [...document.querySelectorAll(".studio-switch-menu [role=menuitem]")]
      .find((node) => node.textContent?.includes(wanted));
    if (!(item instanceof HTMLElement)) return false;
    item.click();
    return true;
  }, name);
  if (!selected) throw new Error(`版本菜单中没有“${name}”`);
  await page.waitForFunction((wanted) => document.querySelector(".studio-switch")?.textContent?.includes(wanted), {}, name);
  await page.waitForSelector(".studio-switch-menu", { hidden: true });
}

async function chooseProductSelect(page, triggerSelector, label) {
  await page.locator(triggerSelector).click();
  await page.waitForSelector('[role="menuitemradio"]', { visible: true });
  const picked = await page.evaluate((wanted) => {
    const item = [...document.querySelectorAll('[role="menuitemradio"]')]
      .find((node) => node.textContent?.trim().includes(wanted));
    if (!(item instanceof HTMLElement)) return false;
    item.click();
    return true;
  }, label);
  if (!picked) throw new Error(`产品选择器中没有“${label}”`);
  await page.waitForFunction(
    (selector, wanted) => document.querySelector(selector)?.textContent?.includes(wanted),
    {},
    triggerSelector,
    label
  );
}

async function chooseSearchSelect(page, triggerSelector, query, label = query, custom = false) {
  /* 相邻字段会复用同一种 Portal。等上一枚真正结束再点下一枚，避免把 Radix
     定位阶段短暂重建的节点当成稳定交互面；这也是实际键盘/触控事件的边界。 */
  await page.waitForFunction(
    () => ![...document.querySelectorAll('.search-select-popover[data-state="open"]')]
      .some((node) => node instanceof HTMLElement && node.getClientRects().length > 0),
    { timeout: 5000 }
  );
  await page.locator(triggerSelector).click();
  await page.waitForFunction(
    (selector) => document.querySelector(selector)?.getAttribute("aria-expanded") === "true",
    { timeout: 5000 },
    triggerSelector
  );
  await page.waitForSelector('.search-select-popover[data-state="open"]', { visible: true, timeout: 5000 });
  /* React 会在 input 实例上安装值追踪器；普通 `node.value = next` 或部分
     Puppeteer 文本方法可能只改变 DOM，不触发受控状态，CI 随后就看不到过滤结果。
     从原型调用原生 setter，再派发 InputEvent，等价于输入法完成上屏：React 必须
     接收 onChange，过滤列表和自定义项才会重建。CI 的 Radix Portal 可能恰在
     waitForSelector 与 `$eval` 之间替换输入节点；把“找到当前可见节点”和“写值”
     放进同一次轮询回调，节点便不会在两个协议往返之间消失。 */
  await page.waitForFunction((next) => {
    const node = [...document.querySelectorAll('.search-select-popover[data-state="open"] input')]
      .find((candidate) => candidate instanceof HTMLInputElement && candidate.getClientRects().length > 0);
    if (!(node instanceof HTMLInputElement)) return false;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    if (!setter) throw new Error("浏览器不支持输入值 setter");
    setter.call(node, next);
    node.dispatchEvent(new InputEvent("input", {
      bubbles: true,
      composed: true,
      data: next,
      inputType: "insertText",
    }));
    return true;
  }, { timeout: 5000 }, query);
  await page.waitForFunction(
    (wanted) => [...document.querySelectorAll('.search-select-popover[data-state="open"] input')]
      .some((node) => node instanceof HTMLInputElement && node.getClientRects().length > 0 && node.value === wanted),
    {},
    query
  );
  if (custom) {
    /* 真实用户可通过明确的“使用自定义值”选项提交。点击可同时验证该选项可见、
       可触达和确实写回触发器；只发 Enter 容易在输入法/活动项变化时选中旧建议。
       React 在输入后会重建过滤列表，不能持有 ElementHandle。先确认明确的自定义项
       已呈现，再点击当前可见选项；这既覆盖指针可达性，也避免持有 Radix 定位时
       可能被替换的旧 ElementHandle。键盘确认路径由后续标准候选项继续覆盖。 */
    /* `waitForSelector`、`page.click()` 和 Locator 都会在协议往返之间持有节点；
       Radix 重建 Portal 时，下一次任务拿到的可能已经是另一棵 DOM。把“等待当前
       可见选项”和 click 合并到同一次轮询回调，慢 CI 即使替换过 Portal 也会在
       新节点出现后完成点击；10 秒后仍没有才是真失败。 */
    const customPicked = await page.waitForFunction(() => {
      const item = [...document.querySelectorAll(
        '.search-select-popover[data-state="open"] .search-select-custom'
      )].find((node) => node instanceof HTMLElement && node.getClientRects().length > 0);
      if (!(item instanceof HTMLElement)) return false;
      item.click();
      return true;
    }, { timeout: 10_000 });
    await customPicked.dispose();
    await page.waitForFunction(
      (selector, wanted) => document.querySelector(selector)?.textContent?.includes(wanted),
      {},
      triggerSelector,
      query
    );
    /* Radix 关闭浮层是一次独立状态更新。只等触发器文字会在关闭动画
       完成前就去点下一个字段，慢环境下上一层遮罩会拦住点击。 */
    await page.waitForFunction(
      (selector) => document.querySelector(selector)?.getAttribute("aria-expanded") === "false",
      { timeout: 5000 },
      triggerSelector
    );
    /* 等关闭后的焦点与 Portal 清理跨过两个绘制周期；120ms 仍远快于真实用户从一格
       移到下一格，但不把同一事件循环内的测试点击误当成人类连续操作。 */
    await sleep(120);
    return;
  } else {
    await page.waitForFunction(
      (wanted) => [...document.querySelectorAll('.search-select-popover[data-state="open"]')]
        .filter((popover) => popover instanceof HTMLElement && popover.getClientRects().length > 0)
        .some((popover) => [...popover.querySelectorAll(".search-select-option")]
          .some((node) => node.textContent?.includes(wanted))),
      {},
      label
    );
  }
  /* 通过当前可见搜索框的键盘确认走完整 Combobox 语义。直接 HTMLElement.click()
     只能证明回调可执行，不能覆盖真实焦点、活动项和浮层关闭行为。精确查询时首个
     过滤结果就是目标项，这也与用户输入后按回车的高频路径一致。 */
  await page.locator('.search-select-popover[data-state="open"] input').click();
  await page.keyboard.press("Enter");
  await page.waitForFunction(
    (selector) => document.querySelector(selector)?.getAttribute("aria-expanded") === "false",
    { timeout: 5000 },
    triggerSelector
  );
  await sleep(120);
  const displayed = await page.$eval(triggerSelector, (node) => node.textContent?.trim() ?? "");
  if (!displayed.includes(query)) {
    throw new Error(`搜索选择器没有写回“${query}”，当前显示“${displayed}”`);
  }
}

async function setPreviewStyle(page) {
  await page.locator(".rs-modebar button:nth-child(3)").click();
  await page.waitForSelector('.studio[data-studio-mode="preview"]', { timeout: 10_000 });
  await openStylePanel(page);

  /* 模板不能只是缩略图上的选中态。用户点击后，当前 A4 纸必须立刻切到同一组
     版式参数；随后保存、刷新仍由下面的云端往返断言覆盖。选“紧凑”是因为它同时
     改字号、行距和页边距，能识别“只点亮卡片、真实纸面没变”的假实现。 */
  await page.locator(".tpl-grid .tpl:nth-child(4)").click();
  await page.waitForFunction(() => {
    const choice = document.querySelector(".tpl-grid .tpl:nth-child(4)");
    const sheet = document.querySelector(".studio-doc-mine > .sheet-wrap .sheet.is-page");
    if (!(choice instanceof HTMLElement) || !(sheet instanceof HTMLElement)) return false;
    const style = getComputedStyle(sheet);
    return choice.classList.contains("is-on")
      && style.getPropertyValue("--sh-size").trim() === "9.5pt"
      && style.getPropertyValue("--sh-lh").trim() === "1.3"
      && style.getPropertyValue("--sh-pad").trim() === "13mm";
  });
  check(
    await page.$eval(".tpl-grid .tpl:nth-child(4)", (node) => node.classList.contains("is-on")),
    "模板切换会立刻作用于真实简历纸面"
  );

  /* 撤销/重做属于文档，不属于版式浮层：即使浮层当前打开，入口也固定在文档名右侧。 */
  const undo = page.locator('.page-head-l .studio-history-controls button[aria-label="撤销"]');
  const redo = page.locator('.page-head-l .studio-history-controls button[aria-label="重做"]');
  await undo.click();
  await page.waitForFunction(() => {
    const sheet = document.querySelector(".studio-doc-mine > .sheet-wrap .sheet.is-page");
    if (!(sheet instanceof HTMLElement)) return false;
    const style = getComputedStyle(sheet);
    return style.getPropertyValue("--sh-size").trim() === "10pt"
      && style.getPropertyValue("--sh-lh").trim() === "1.45"
      && style.getPropertyValue("--sh-pad").trim() === "16mm";
  });
  check(
    await page.$eval(".studio-doc-mine > .sheet-wrap .sheet.is-page", (node) => {
      const style = getComputedStyle(node);
      return style.getPropertyValue("--sh-size").trim() === "10pt"
        && style.getPropertyValue("--sh-lh").trim() === "1.45"
        && style.getPropertyValue("--sh-pad").trim() === "16mm";
    }),
    "撤销模板会恢复切换前的真实纸面"
  );

  if (!(await stylePanelOpen(page))) await openStylePanel(page);
  await page.locator(".sheet-menu-tabs button:nth-child(2)").click();
  await page.locator(".sheet-choice-grid.is-two .sheet-choice:nth-child(2)").click();
  await page.locator(".sheet-choice-grid.is-three .sheet-choice:nth-child(2)").click();
  check(
    await page.$eval(".sheet-choice-grid.is-two .sheet-choice:nth-child(2)", (node) => node.getAttribute("aria-checked") === "true"),
    "经历信息的上下两行版式可选择"
  );
  check(
    await page.$eval(".sheet-choice-grid.is-three .sheet-choice:nth-child(2)", (node) => node.getAttribute("aria-checked") === "true"),
    "技能的标签块版式可选择"
  );
  check(
    !(await page.$eval('.page-head-l .studio-history-controls button[aria-label="撤销"]', (node) => node.disabled)),
    "版式修改后撤销可用"
  );
  await undo.click();
  if (!(await stylePanelOpen(page))) {
    await openStylePanel(page);
    await page.locator(".sheet-menu-tabs button:nth-child(2)").click();
  }
  check(
    await page.$eval(".sheet-choice-grid.is-three .sheet-choice:nth-child(1)", (node) => node.getAttribute("aria-checked") === "true"),
    "撤销会恢复上一档技能版式"
  );
  check(
    !(await page.$eval('.page-head-l .studio-history-controls button[aria-label="重做"]', (node) => node.disabled)),
    "撤销后重做可用"
  );
  await redo.click();
  if (!(await stylePanelOpen(page))) {
    await openStylePanel(page);
    await page.locator(".sheet-menu-tabs button:nth-child(2)").click();
  }
  check(
    await page.$eval(".sheet-choice-grid.is-three .sheet-choice:nth-child(2)", (node) => node.getAttribute("aria-checked") === "true"),
    "重做会恢复刚才选择的技能版式"
  );
  await closeStylePanel(page);
  await page.locator(".rs-modebar button:nth-child(1)").click();
  await page.waitForSelector('.studio[data-studio-mode="content"] .red-namefield input', { timeout: 10_000 });
}

async function assertPreviewControlsStayUsable(page) {
  await page.locator(".rs-modebar button:nth-child(3)").click();
  await page.waitForSelector('.studio[data-studio-mode="preview"]', { timeout: 10_000 });
  const before = await page.evaluate(() => {
    const head = document.querySelector(".studio-next .page-head");
    if (!(head instanceof HTMLElement)) return null;
    let owner = head.parentElement;
    while (owner && owner !== document.body) {
      const style = getComputedStyle(owner);
      if (/(auto|scroll)/.test(style.overflowY) && owner.scrollHeight > owner.clientHeight) break;
      owner = owner.parentElement;
    }
    const scrollOwner = owner && owner !== document.body ? owner : document.scrollingElement;
    if (!(scrollOwner instanceof HTMLElement)) return null;
    scrollOwner.scrollTop = scrollOwner.scrollHeight;
    return { ownerClass: scrollOwner.className, max: scrollOwner.scrollHeight - scrollOwner.clientHeight };
  });
  await sleep(180);
  const sticky = await page.evaluate(() => {
    const head = document.querySelector(".studio-next .page-head");
    if (!(head instanceof HTMLElement)) return null;
    const rect = head.getBoundingClientRect();
    return { top: rect.top, bottom: rect.bottom, viewport: innerHeight };
  });
  check(!!before && before.max > 120, "预览样本足以覆盖长页面滚动", before ? String(Math.round(before.max)) : "");
  check(!!sticky && sticky.top >= -1 && sticky.top < 90 && sticky.bottom <= sticky.viewport, "下滚长简历后文档工具栏仍固定并可操作");

  await openStylePanel(page);
  /* 最长的版式标签必须由面板自身滚动；模板标签内容少时无需出现滚动条。 */
  await page.locator(".sheet-menu-tabs button:nth-child(2)").click();
  await sleep(100);
  await page.evaluate(() => {
    const head = document.querySelector(".studio-next .page-head");
    if (!(head instanceof HTMLElement)) return;
    let owner = head.parentElement;
    while (owner && owner !== document.body) {
      const style = getComputedStyle(owner);
      if (/(auto|scroll)/.test(style.overflowY) && owner.scrollHeight > owner.clientHeight) break;
      owner = owner.parentElement;
    }
    const scrollOwner = owner && owner !== document.body ? owner : document.scrollingElement;
    if (scrollOwner instanceof HTMLElement) scrollOwner.scrollTop = Math.max(0, scrollOwner.scrollHeight - scrollOwner.clientHeight - 80);
  });
  await sleep(180);
  const panel = await page.evaluate(() => {
    const menu = document.querySelector(".sheet-menu-unified");
    const body = document.querySelector(".sheet-menu-unified .sheet-menu-body");
    if (!(menu instanceof HTMLElement) || !(body instanceof HTMLElement)) return null;
    const rect = menu.getBoundingClientRect();
    const bodyRect = body.getBoundingClientRect();
    const last = [...body.querySelectorAll("button, [role=radio], [role=combobox]")]
      .filter((node) => node instanceof HTMLElement && node.getClientRects().length > 0)
      .at(-1);
    return {
      top: rect.top,
      bottom: rect.bottom,
      viewport: innerHeight,
      scrollable: body.scrollHeight > body.clientHeight,
      overflowY: getComputedStyle(body).overflowY,
      contentFits: !(last instanceof HTMLElement) || last.getBoundingClientRect().bottom <= bodyRect.bottom + 1,
    };
  });
  check(!!panel && panel.top >= 8 && panel.bottom <= panel.viewport - 8, "滚动页面时版式面板始终留在视口内");
  check(
    !!panel && panel.overflowY === "auto" && (panel.scrollable || panel.contentFits),
    "版式面板可独立滚动，或全部操作已完整可见"
  );
  if (SCREENSHOT_DIR) {
    await mkdir(SCREENSHOT_DIR, { recursive: true });
    await page.screenshot({ path: join(SCREENSHOT_DIR, "studio-style-menu-desktop.png"), fullPage: false });
  }
  await closeStylePanel(page);
}

async function assertDesktopNarrowStylePopover(page) {
  /* 桌面开助手侧栏或嵌入预览时，工作区会落入 768–1023px 的紧凑档。这不是手机：
     版式入口应收进文档“更多”菜单，但打开后仍是锚定 Popover。 */
  await page.setViewport({ width: 1100, height: 900, deviceScaleFactor: 1, isMobile: false, hasTouch: false });
  await page.waitForFunction(() => {
    const pageRoot = document.querySelector(".page");
    if (!(pageRoot instanceof HTMLElement)) return false;
    const style = getComputedStyle(pageRoot);
    const width = pageRoot.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    return width >= 768 && width < 1024 && !matchMedia("(pointer: coarse)").matches;
  });
  await page.waitForSelector(".studio-document-more", { visible: true, timeout: 5000 });
  const styleBeforeKeyboard = await page.evaluate(() => {
    const sheet = document.querySelector(".studio-doc-mine > .sheet-wrap .sheet.is-page");
    if (!(sheet instanceof HTMLElement)) return null;
    const style = getComputedStyle(sheet);
    return ["--sh-size", "--sh-lh", "--sh-pad", "--sh-accent"].map((key) => style.getPropertyValue(key).trim());
  });
  await page.$eval(".studio-document-more", (node) => node.focus());
  await page.keyboard.press("Enter");
  await page.waitForSelector(".studio-document-menu", { visible: true, timeout: 5000 });
  await page.evaluate(() => {
    const item = [...document.querySelectorAll(".studio-document-menu .menu-item")]
      .find((node) => /版式|Layout/i.test(node.textContent ?? ""));
    if (!(item instanceof HTMLElement)) throw new Error("文档更多菜单中找不到版式入口");
    item.focus();
  });
  await page.keyboard.press("Enter");
  await page.waitForSelector(".sheet-menu-unified", { visible: true, timeout: 5000 });
  check(true, "紧凑桌面的文档更多菜单与版式入口均可由键盘打开");
  /* 面板会记住上次关闭时的标签。完整保存回归在这一步之前刚检查过“版式”页，
     不能假定重新打开一定落在“模板”；显式切回模板后再量缩略图，避免把状态记忆
     误报成响应式退化。 */
  await clickVisible(page, ".sheet-menu-tabs button:nth-child(1)");
  await page.waitForSelector(".sheet-menu-unified .tpl-mini", { visible: true, timeout: 5000 });
  await focusVisible(page, ".tpl-grid .tpl:nth-child(1)");
  await page.keyboard.press("Space");
  await page.waitForFunction(() => [...document.querySelectorAll(".tpl-grid .tpl:nth-child(1)")]
    .some((node) => node instanceof HTMLElement && node.getClientRects().length > 0 && node.classList.contains("is-on")));
  check(true, "模板选项可由键盘选择并立即作用于纸面");
  const panel = await page.evaluate(() => {
    const menu = [...document.querySelectorAll(".sheet-menu-unified")]
      .find((node) => node instanceof HTMLElement && node.getClientRects().length > 0);
    const firstTemplate = menu?.querySelector(".tpl-mini");
    if (!(menu instanceof HTMLElement) || !(firstTemplate instanceof HTMLElement)) return null;
    const rect = menu.getBoundingClientRect();
    const thumb = firstTemplate.getBoundingClientRect();
    return {
      modal: menu.classList.contains("sheet-menu-modal"),
      overlay: !!document.querySelector(".sheet-menu-overlay"),
      width: rect.width,
      top: rect.top,
      bottom: rect.bottom,
      viewport: innerHeight,
      thumbRatio: thumb.width / Math.max(1, thumb.height),
    };
  });
  check(!!panel && !panel.modal && !panel.overlay, "桌面窄工作区仍使用锚定 Popover，不误切全屏移动 Sheet");
  check(!!panel && panel.width <= 400, "桌面窄工作区的版式面板保持紧凑宽度", panel ? String(Math.round(panel.width)) : "");
  check(!!panel && panel.top >= 8 && panel.bottom <= panel.viewport - 8, "桌面窄工作区的版式面板完整留在视口内");
  check(!!panel && panel.thumbRatio < 5, "模板缩略图保持纸面比例，不被拉成长条", panel ? panel.thumbRatio.toFixed(2) : "");
  if (SCREENSHOT_DIR) {
    await mkdir(SCREENSHOT_DIR, { recursive: true });
    await page.screenshot({ path: join(SCREENSHOT_DIR, "studio-style-menu-desktop-narrow.png"), fullPage: false });
  }
  /* 版式里的 Select 通过 Portal 渲染。关闭内层下拉或选择一项时，父 Popover 必须
     继续保持打开；同时父面板要记住当前标签，不能每次回到模板首页。 */
  await clickVisible(page, ".sheet-menu-tabs button:nth-child(2)");
  await page.waitForSelector(".sheet-menu-unified .sheet-title-live", { visible: true, timeout: 5000 });
  const clickStyleSelect = async () => {
    const trigger = await page.$('.sheet-menu-unified .sheet-row .sel[aria-label]:not(:disabled)');
    if (!trigger) throw new Error("版式面板里找不到可用的子下拉");
    await trigger.click();
  };
  await clickStyleSelect();
  await page.waitForSelector(".resume-style-submenu", { visible: true, timeout: 5000 });
  check(await stylePanelOpen(page), "打开版式子下拉时父面板保持打开");
  await clickStyleSelect();
  await page.waitForFunction(() => ![...document.querySelectorAll(".resume-style-submenu")]
    .some((node) => node instanceof HTMLElement && node.getClientRects().length > 0));
  check(await stylePanelOpen(page), "再次点击收起子下拉时不会连带关闭版式面板");
  await clickStyleSelect();
  await page.waitForSelector(".resume-style-submenu", { visible: true, timeout: 5000 });
  const changedStyleOption = await page.$$eval(".resume-style-submenu .menu-item", (nodes) => {
    const item = nodes.find((node) =>
      node instanceof HTMLElement && node.getClientRects().length > 0 && node.getAttribute("data-state") !== "checked"
    );
    if (!(item instanceof HTMLElement)) return false;
    item.click();
    return true;
  });
  check(changedStyleOption, "版式子下拉存在可切换选项");
  await page.waitForFunction(() => ![...document.querySelectorAll(".resume-style-submenu")]
    .some((node) => node instanceof HTMLElement && node.getClientRects().length > 0));
  check(await stylePanelOpen(page), "选择子下拉选项后版式面板仍保持打开");
  await closeStylePanel(page);
  /* 把本段为了验证 Select 选择而产生的样式改动撤回；函数末尾原有的那次撤销仍专门
     验证前面的模板键盘试选，两个历史动作不能混成一次断言。 */
  await page.locator('.page-head-l .studio-history-controls button[aria-label="撤销"]').click();
  await openStylePanel(page);
  const rememberedLayoutTab = await page.$eval(
    ".sheet-menu-tabs button:nth-child(2)",
    (node) => node.getAttribute("aria-selected") === "true" || node.classList.contains("is-on")
  );
  check(rememberedLayoutTab, "重新打开版式面板后仍记住上次的版式标签");
  if (!(await stylePanelOpen(page))) await openStylePanel(page);
  await clickVisible(page, ".sheet-menu-tabs button:nth-child(3)");
  await page.waitForSelector(".sheet-menu-unified .tex", { visible: true, timeout: 5000 });
  const paper = await page.evaluate(() => {
    const tiles = [...document.querySelectorAll(".sheet-menu-unified .tex")]
      .filter((node) => node instanceof HTMLElement && node.getClientRects().length > 0);
    const first = tiles[0]?.getBoundingClientRect();
    return first ? { count: tiles.length, width: first.width, height: first.height } : null;
  });
  check(!!paper && paper.count >= 5, "纸张纹理以紧凑缩略图网格呈现", paper ? String(paper.count) : "");
  check(
    !!paper && paper.height <= 80 && paper.width / Math.max(1, paper.height) > 0.65 && paper.width / paper.height < 0.85,
    "纸张纹理保持小幅纸面比例，不再铺成巨幅空白块",
    paper ? `${Math.round(paper.width)}×${Math.round(paper.height)}` : ""
  );
  if (SCREENSHOT_DIR) {
    await page.screenshot({ path: join(SCREENSHOT_DIR, "studio-paper-menu-desktop-narrow.png"), fullPage: false });
  }
  await closeStylePanel(page);
  await page.locator('.page-head-l .studio-history-controls button[aria-label="撤销"]').click();
  await page.waitForFunction((before) => {
    const sheet = document.querySelector(".studio-doc-mine > .sheet-wrap .sheet.is-page");
    if (!(sheet instanceof HTMLElement) || !before) return false;
    const style = getComputedStyle(sheet);
    const current = ["--sh-size", "--sh-lh", "--sh-pad", "--sh-accent"].map((key) => style.getPropertyValue(key).trim());
    return current.every((value, index) => value === before[index]);
  }, {}, styleBeforeKeyboard);
  check(true, "键盘试选后可用文档级撤销恢复原版式");

  /* Codex 内嵌浏览器、桌面分屏和页面缩放都可能让工作区小于 768px；只要主输入
     仍是鼠标，就不应误用手机抽屉。 */
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1, isMobile: false, hasTouch: false });
  await page.waitForFunction(() => !matchMedia("(pointer: coarse)").matches);
  await openStylePanel(page);
  const embeddedDesktop = await page.evaluate(() => {
    const menu = document.querySelector(".sheet-menu-unified");
    if (!(menu instanceof HTMLElement)) return null;
    const rect = menu.getBoundingClientRect();
    return {
      modal: menu.classList.contains("sheet-menu-modal"),
      overlay: !!document.querySelector(".sheet-menu-overlay"),
      width: rect.width,
      top: rect.top,
      bottom: rect.bottom,
      viewport: innerHeight,
    };
  });
  check(
    !!embeddedDesktop && !embeddedDesktop.modal && !embeddedDesktop.overlay,
    "极窄桌面嵌入预览仍使用紧凑 Popover"
  );
  check(
    !!embeddedDesktop && embeddedDesktop.width <= 390 && embeddedDesktop.top >= 8 && embeddedDesktop.bottom <= embeddedDesktop.viewport - 8,
    "极窄桌面版式面板仍完整留在视口内",
    embeddedDesktop ? `${Math.round(embeddedDesktop.width)}×${Math.round(embeddedDesktop.bottom - embeddedDesktop.top)}` : ""
  );
  await closeStylePanel(page);
  await page.setViewport({ width: 1440, height: 960, deviceScaleFactor: 1 });
}

async function assertStudioToolbarContract(page) {
  await page.setViewport({ width: 1440, height: 960, deviceScaleFactor: 1, isMobile: false, hasTouch: false });
  await page.locator(".rs-modebar button:nth-child(1)").click();
  await enterEditor(page);
  await page.waitForSelector('.studio[data-studio-mode="content"] .page-head', { visible: true, timeout: 5000 });
  const content = await page.evaluate(() => {
    const head = document.querySelector(".studio-next .page-head");
    const left = head?.querySelector(".page-head-l");
    const status = left?.querySelector(".studio-autosave");
    const history = head?.querySelector(".verhist-trigger");
    const primary = [...(head?.querySelectorAll(".btn-primary") ?? [])]
      .filter((node) => node instanceof HTMLElement && node.getClientRects().length > 0);
    const rect = head instanceof HTMLElement ? head.getBoundingClientRect() : null;
    return {
      height: rect?.height ?? 0,
      statusInsideDocument: !!status,
      statusText: status?.textContent?.trim() ?? "",
      historyText: history?.textContent?.trim() ?? "",
      primaryCount: primary.length,
      primaryText: primary.map((node) => node.textContent?.trim() ?? ""),
      hasGroupedUndo: head?.querySelectorAll(".studio-history-controls").length === 1
        && left?.querySelectorAll(".studio-history-controls .studio-history-btn").length === 2,
      quickAccessOrder: (() => {
        const children = [...(left?.children ?? [])];
        const doc = children.findIndex((node) => node.classList.contains("studio-switch"));
        const controls = children.findIndex((node) => node.classList.contains("studio-history-controls"));
        const saveState = children.findIndex((node) => node.classList.contains("studio-autosave"));
        return doc >= 0 && controls === doc + 1 && saveState === controls + 1;
      })(),
      duplicateDelivery: !!head?.querySelector(".studio-delivery-shortcut"),
    };
  });
  check(!!content && content.height <= 52, "内容任务栏保持单行紧凑高度", content ? String(Math.round(content.height)) : "");
  check(!!content?.statusInsideDocument && !!content.statusText, "保存状态紧邻当前文档，而不是混在动作区");
  check(!!content?.historyText.includes("版本历史"), "版本入口明确写明版本历史，不再只显示“当前/使用中”", content?.historyText ?? "");
  check(!!content?.hasGroupedUndo && !!content?.quickAccessOrder, "文档胶囊、撤销重做、保存状态形成固定快速访问序列");
  check(content?.primaryCount <= 1 && content.primaryText.every((text) => text === "保存"), "内容页至多保留一个主操作“保存”", content?.primaryText.join("、") ?? "");
  check(!content?.duplicateDelivery, "内容页不再重复渲染已有一级入口的绿色交付按钮");
  if (SCREENSHOT_DIR) {
    await mkdir(SCREENSHOT_DIR, { recursive: true });
    await page.screenshot({ path: join(SCREENSHOT_DIR, "studio-toolbar-content-desktop.png"), fullPage: false });
  }

  await page.locator(".rs-modebar button:nth-child(3)").click();
  await page.waitForSelector('.studio[data-studio-mode="preview"] .page-head', { visible: true, timeout: 5000 });
  const preview = await page.evaluate(() => {
    const head = document.querySelector(".studio-next .page-head");
    const rect = head instanceof HTMLElement ? head.getBoundingClientRect() : null;
    const primary = [...(head?.querySelectorAll(".btn-primary") ?? [])]
      .filter((node) => node instanceof HTMLElement && node.getClientRects().length > 0);
    return {
      height: rect?.height ?? 0,
      statusInsideDocument: !!head?.querySelector(".page-head-l .studio-autosave"),
      pageStatus: head?.querySelector(".sheet-pages")?.textContent?.trim() ?? "",
      hasStyle: !!head?.querySelector(".sheet-tool"),
      primaryCount: primary.length,
      duplicateDelivery: !!head?.querySelector(".studio-delivery-shortcut"),
    };
  });
  check(!!preview && preview.height <= 52, "预览任务栏保持单行紧凑高度", preview ? String(Math.round(preview.height)) : "");
  check(!!preview?.statusInsideDocument, "预览仍在文档名旁显示真实保存状态");
  check(!!preview?.pageStatus && !!preview.hasStyle, "预览直接提供页数状态与版式入口");
  check(preview?.primaryCount === 0 && !preview?.duplicateDelivery, "预览不再重复绿色交付按钮，交付由一级任务入口负责");
  if (SCREENSHOT_DIR) {
    await page.screenshot({ path: join(SCREENSHOT_DIR, "studio-toolbar-preview-desktop.png"), fullPage: false });
  }

  /* 四个一级任务只是不同工作面，不是四份文档。快速访问操作必须保留同一 DOM 层级，
     不能像旧版一样在内容页一处、版式浮层又一处，其余页面干脆消失。 */
  for (const [nth, mode] of [[1, "content"], [2, "fit"], [3, "preview"], [4, "deliver"]]) {
    await page.locator(`.rs-modebar button:nth-child(${nth})`).click();
    await page.waitForSelector(`.studio[data-studio-mode="${mode}"] .page-head`, { visible: true, timeout: 5000 });
    const placement = await page.evaluate(() => {
      const head = document.querySelector(".studio-next .page-head");
      const left = head?.querySelector(".page-head-l");
      return {
        headGroups: head?.querySelectorAll(".studio-history-controls").length ?? 0,
        leftButtons: left?.querySelectorAll(".studio-history-controls .studio-history-btn").length ?? 0,
      };
    });
    check(placement.headGroups === 1 && placement.leftButtons === 2, `${mode} 页常驻同一组文档级撤销与重做`);
    if (SCREENSHOT_DIR && mode === "deliver") {
      await mkdir(SCREENSHOT_DIR, { recursive: true });
      await page.screenshot({ path: join(SCREENSHOT_DIR, "studio-toolbar-delivery-desktop.png"), fullPage: false });
    }
  }
  /* 后续版式验收从预览页继续；常驻性循环不能把测试夹具留在交付页。 */
  await page.locator(".rs-modebar button:nth-child(3)").click();
  await page.waitForSelector('.studio[data-studio-mode="preview"] .sheet-tool', { visible: true, timeout: 5000 });
}

async function assertDocumentHistoryChronology(page) {
  await page.setViewport({ width: 1440, height: 960, deviceScaleFactor: 1, isMobile: false, hasTouch: false });
  await page.locator(".rs-modebar button:nth-child(1)").click();
  await enterEditor(page);
  const nameInput = page.locator(".red-namefield input");
  const originalName = await page.$eval(".red-namefield input", (node) => node.value);
  const changedName = `${originalName}·历史`;
  await nameInput.fill(changedName);
  await page.waitForFunction((wanted) => document.querySelector(".red-namefield input")?.value === wanted, {}, changedName);

  await page.locator(".rs-modebar button:nth-child(3)").click();
  await page.waitForFunction((wanted) => document.querySelector(".studio-doc-mine .sheet-name")?.textContent === wanted, {}, changedName);
  await openStylePanel(page);
  await clickVisible(page, ".sheet-menu-tabs button:nth-child(1)");
  await clickVisible(page, ".tpl-grid .tpl:nth-child(4)");
  await page.waitForFunction(() => {
    const sheet = document.querySelector(".studio-doc-mine > .sheet-wrap .sheet.is-page");
    return sheet instanceof HTMLElement && getComputedStyle(sheet).getPropertyValue("--sh-size").trim() === "9.5pt";
  });
  await closeStylePanel(page);

  /* 在第三个工作面之外执行：最近动作是版式，下一步才是正文，顺序不能随页面改变。 */
  await page.locator(".rs-modebar button:nth-child(2)").click();
  await page.waitForSelector('.studio[data-studio-mode="fit"] .page-head-l .studio-history-controls', { visible: true, timeout: 5000 });
  const undo = page.locator('.page-head-l .studio-history-controls button[aria-label="撤销"]');
  const redo = page.locator('.page-head-l .studio-history-controls button[aria-label="重做"]');
  await undo.click();
  await page.waitForFunction(() => {
    const sheet = document.querySelector(".studio-doc-mine > .sheet-wrap .sheet.is-page");
    return sheet instanceof HTMLElement && getComputedStyle(sheet).getPropertyValue("--sh-size").trim() === "10pt";
  });
  check(
    await page.$eval(".studio-doc-mine .sheet-name", (node, wanted) => node.textContent === wanted, changedName),
    "跨页面第一次撤销只回退最近的版式修改"
  );
  await undo.click();
  await page.waitForFunction((wanted) => document.querySelector(".studio-doc-mine .sheet-name")?.textContent === wanted, {}, originalName);
  check(true, "跨页面第二次撤销按真实顺序回退正文修改");

  await redo.click();
  await page.waitForFunction((wanted) => document.querySelector(".studio-doc-mine .sheet-name")?.textContent === wanted, {}, changedName);
  await redo.click();
  await page.waitForFunction(() => {
    const sheet = document.querySelector(".studio-doc-mine > .sheet-wrap .sheet.is-page");
    return sheet instanceof HTMLElement && getComputedStyle(sheet).getPropertyValue("--sh-size").trim() === "9.5pt";
  });
  check(true, "跨页面重做按正文再版式的顺序完整恢复");

  await page.locator(".rs-modebar button:nth-child(3)").click();
  await page.waitForSelector('.studio[data-studio-mode="preview"] .sheet-tool', { visible: true, timeout: 5000 });
}

async function assertMobileStyleSheetUsable(page) {
  /* 390px 也可能是 Codex/桌面分屏。这个验收明确模拟真实触控手机，必须同时设置
     coarse pointer；否则产品正确地使用桌面 Popover，测试却会错误等待移动 Sheet。 */
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  await page.waitForFunction(() => matchMedia("(pointer: coarse)").matches);
  await enterEditor(page);
  await page.locator(".rs-modebar button:nth-child(3)").click();
  await page.waitForSelector('.studio[data-studio-mode="preview"]', { timeout: 10_000 });
  await page.evaluate(() => {
    const shell = document.querySelector(".studio-next");
    if (shell instanceof HTMLElement) shell.scrollTop = shell.scrollHeight;
    const scroller = document.scrollingElement;
    if (scroller) scroller.scrollTop = scroller.scrollHeight;
  });
  await page.locator(".studio-document-more").click();
  await page.waitForSelector(".studio-document-menu", { visible: true, timeout: 5000 });
  const mobileMenu = await page.evaluate(() => {
    const items = [...document.querySelectorAll(".studio-document-menu .menu-item")]
      .filter((node) => node instanceof HTMLElement && node.getClientRects().length > 0)
      .map((node) => node.textContent?.trim() ?? "");
    const directHistoryVisible = [...document.querySelectorAll(".page-head-l .studio-history-controls button")]
      .some((node) => node instanceof HTMLElement && node.getClientRects().length > 0);
    return { items, directHistoryVisible };
  });
  check(
    mobileMenu.items.length === 5
      && /撤销|Undo/i.test(mobileMenu.items[0])
      && /重做|Redo/i.test(mobileMenu.items[1])
      && /版式|Layout/i.test(mobileMenu.items[2])
      && /页|page/i.test(mobileMenu.items[3])
      && /智能一页|Smart one-page/i.test(mobileMenu.items[4]),
    "手机文档菜单按撤销、重做、版式、页数、智能一页的固定顺序呈现",
    mobileMenu.items.join(" / ")
  );
  check(!mobileMenu.directHistoryVisible, "手机页头不再额外暴露第二组撤销与重做");
  const mobileItems = await page.$$(".studio-document-menu .menu-item");
  await mobileItems[2].click();
  await page.waitForSelector(".sheet-menu-modal", { visible: true, timeout: 5000 });
  await clickVisible(page, ".sheet-menu-tabs button:nth-child(2)");
  const mobileChoice = await page.$$eval('.sheet-choice-grid.is-two [role="radio"]:nth-child(2)', (nodes) => {
    const node = nodes.find((candidate) => candidate instanceof HTMLElement && candidate.getClientRects().length > 0);
    if (!(node instanceof HTMLElement)) throw new Error("找不到移动版式选项");
    const rect = node.getBoundingClientRect();
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  });
  await page.touchscreen.tap(mobileChoice.x, mobileChoice.y);
  await page.waitForFunction(() => [...document.querySelectorAll('.sheet-choice-grid.is-two [role="radio"]:nth-child(2)')]
    .some((node) => node instanceof HTMLElement && node.getClientRects().length > 0 && node.getAttribute("aria-checked") === "true"));
  check(true, "手机端版式选项可由真实触控路径选择");
  await sleep(120);
  const panel = await page.evaluate(() => {
    const menu = document.querySelector(".sheet-menu-modal");
    const body = menu?.querySelector(".sheet-menu-body");
    if (!(menu instanceof HTMLElement) || !(body instanceof HTMLElement)) return null;
    const rect = menu.getBoundingClientRect();
    return {
      position: getComputedStyle(menu).position,
      top: rect.top,
      bottom: rect.bottom,
      viewport: innerHeight,
      scrollable: body.scrollHeight > body.clientHeight,
      overflowY: getComputedStyle(body).overflowY,
      closeSize: menu.querySelector(".sheet-menu-mobile-head .dlg-x")?.getBoundingClientRect().height ?? 0,
      duplicatePanelHistory: menu.querySelectorAll(".studio-history-controls").length,
      previewStripHeight: menu.querySelector(".sheet-menu-preview-strip")?.getBoundingClientRect().height ?? 0,
      selectCaretInset: (() => {
        const select = menu.querySelector(".sheet-row .sel");
        const caret = select?.querySelector(".sel-caret");
        if (!(select instanceof HTMLElement) || !(caret instanceof SVGElement)) return Infinity;
        return Math.round(select.getBoundingClientRect().right - caret.getBoundingClientRect().right);
      })(),
      entryRowGap: (() => {
        const title = document.querySelector(".sheet.e-two .sheet-entry-main");
        return title ? parseFloat(getComputedStyle(title).rowGap) : Infinity;
      })(),
      entryHierarchy: (() => {
        const title = document.querySelector(".sheet.e-two .sheet-entry-h");
        const companyNode = title?.querySelector(".sheet-entry-n");
        const dateNode = title?.querySelector(".sheet-entry-m");
        const company = companyNode?.getBoundingClientRect();
        const role = title?.querySelector(".sheet-entry-w")?.getBoundingClientRect();
        const date = dateNode?.getBoundingClientRect();
        if (!company || !role || !date) return null;
        // Different font sizes have different ink tops. Measure the shared
        // first-line baseline directly instead of requiring equal glyph boxes.
        const baseline = (node) => {
          const marker = document.createElement("span");
          marker.style.cssText = "display:inline-block;width:0;height:0;padding:0;margin:0;border:0;vertical-align:baseline";
          node.prepend(marker);
          const y = marker.getBoundingClientRect().top;
          marker.remove();
          return y;
        };
        return {
          companyDateBaselineDelta: Math.abs(baseline(companyNode) - baseline(dateNode)),
          roleBelowCompany: role.top >= company.bottom,
          roleLeftDelta: Math.abs(role.left - company.left),
          dateRightOfRole: date.left > role.right,
        };
      })(),
    };
  });
  check(!!panel && panel.position === "fixed", "移动端版式面板固定在视口而非跟随页面滑走");
  check(!!panel && panel.top >= 0 && panel.bottom <= panel.viewport, "移动端版式面板完整留在可操作区域");
  check(!!panel && panel.scrollable && panel.overflowY === "auto", "移动端版式面板内容可独立滚动");
  check(!!panel && panel.closeSize >= 40, "移动端版式面板提供足够大的关闭操作");
  check(!!panel && panel.duplicatePanelHistory === 0, "版式面板不再重复暴露第二组撤销与重做");
  check(!!panel && panel.previewStripHeight >= 72, "移动端版式面板保留可识别的当前纸面预览", panel ? String(Math.round(panel.previewStripHeight)) : "");
  check(!!panel && panel.selectCaretInset >= 4 && panel.selectCaretInset <= 10, "版式选择器箭头固定在右侧图标槽", panel ? String(panel.selectCaretInset) : "");
  check(!!panel && panel.entryRowGap > 0 && panel.entryRowGap <= 4, "上下两行标题保持紧密信息组", panel ? String(panel.entryRowGap) : "");
  check(
    !!panel?.entryHierarchy
      && panel.entryHierarchy.companyDateBaselineDelta <= 1
      && panel.entryHierarchy.roleBelowCompany
      && panel.entryHierarchy.roleLeftDelta <= 1
      && panel.entryHierarchy.dateRightOfRole,
    "上下两行按公司与日期、岗位信息的正确层级排版",
    panel?.entryHierarchy ? JSON.stringify(panel.entryHierarchy) : ""
  );
  await closeStylePanel(page);
  check(await page.$(".sheet-menu-modal") === null, "移动端版式面板可以关闭并归还预览操作权");
}

async function clickAddModuleItem(page, pattern) {
  await page.locator(".red-modadd button").click();
  await page.waitForSelector(".red-modmenu", { visible: true, timeout: 5000 });
  const items = await page.$$(".red-modmenu .menu-item");
  for (const item of items) {
    const label = await item.evaluate((node) => node.textContent?.trim() ?? "");
    if (!pattern.test(label)) continue;
    await item.click();
    return;
  }
  throw new Error(`添加模块菜单中找不到 ${pattern}`);
}

async function assertEditorModuleAndSelectAll(page) {
  await page.setViewport({ width: 1440, height: 960, deviceScaleFactor: 1, isMobile: false, hasTouch: false });
  await page.locator(".rs-modebar button:nth-child(1)").click();
  await enterEditor(page);

  if (!(await page.$('[data-mod-title="个人总结"]'))) {
    await clickAddModuleItem(page, /个人总结|Summary/i);
    await page.waitForSelector('[data-mod-title="个人总结"], [data-mod-title="Summary"]', { visible: true, timeout: 5000 });
  }

  if (await page.$(".red-photo-current")) {
    await page.locator(".red-photo-current .red-photo-action").click();
    await page.waitForSelector(".red-photo-add", { visible: true, timeout: 5000 });
  }
  const avatarAction = await page.$eval(".red-photo-add", (node) => {
    const rect = node.getBoundingClientRect();
    const children = [...node.children].map((child) => child.getBoundingClientRect());
    return {
      direction: getComputedStyle(node).flexDirection,
      width: Math.round(rect.width),
      height: Math.round(rect.height),
      centerDelta: children.length === 2
        ? Math.abs((children[0].left + children[0].width / 2) - (children[1].left + children[1].width / 2))
        : Infinity,
    };
  });
  check(avatarAction.direction === "column" && avatarAction.width === 88 && avatarAction.height === 88 && avatarAction.centerDelta <= 1, "头像入口使用方形画布，图标和文字垂直居中", JSON.stringify(avatarAction));
  if (SCREENSHOT_DIR) {
    await page.$eval("[data-mod-basic]", (node) => node.scrollIntoView({ block: "start" }));
    await sleep(120);
    await mkdir(SCREENSHOT_DIR, { recursive: true });
    await page.screenshot({ path: join(SCREENSHOT_DIR, "studio-editor-basic-desktop.png"), fullPage: false });
  }

  const moduleLayout = await page.evaluate(() => {
    const root = document.querySelector(".red");
    const basic = document.querySelector("[data-mod-basic]");
    const intent = document.querySelector("[data-mod-intent]");
    const summary = document.querySelector('[data-mod-title="个人总结"], [data-mod-title="Summary"]');
    const add = document.querySelector(".red-modadd button");
    const modules = [...document.querySelectorAll(".red > .red-mod")].filter((node) => node instanceof HTMLElement);
    const previous = modules.at(-1);
    const header = (node) => node?.querySelector(".red-mod-h");
    const iconClass = (node) => header(node)?.querySelector(".red-mod-i")?.getAttribute("class") ?? "";
    const titleSize = (node) => {
      const title = header(node)?.querySelector(".red-mod-t");
      return title instanceof HTMLElement ? getComputedStyle(title).fontSize : "";
    };
    const titleRect = basic?.querySelector(".red-mod-t")?.getBoundingClientRect() ?? null;
    const addRect = add instanceof HTMLElement ? add.getBoundingClientRect() : null;
    const previousRect = previous instanceof HTMLElement ? previous.getBoundingClientRect() : null;
    return {
      hasBasic: !!basic,
      hasIntent: !!intent,
      basicLocked: !!basic?.querySelector(".red-grip[disabled]"),
      intentLocked: !!intent?.querySelector(".red-grip[disabled]"),
      icons: [iconClass(basic), iconClass(intent), iconClass(summary)],
      titleSizes: [titleSize(basic), titleSize(intent), titleSize(summary)],
      addLeftDelta: titleRect && addRect ? Math.abs(titleRect.left - addRect.left) : Infinity,
      addGap: previousRect && addRect ? addRect.top - previousRect.bottom : Infinity,
    };
  });
  check(moduleLayout.hasBasic && moduleLayout.hasIntent, "基本信息与求职意向使用同一模块结构");
  check(moduleLayout.basicLocked && moduleLayout.intentLocked, "固定模块保留置灰拖动位并与其他模块对齐");
  check(new Set(moduleLayout.icons).size === 3, "基本信息、求职意向、个人总结使用各自语义图标", moduleLayout.icons.join(" / "));
  check(new Set(moduleLayout.titleSizes).size === 1, "固定模块与普通模块标题字号一致", moduleLayout.titleSizes.join(" / "));
  check(moduleLayout.addLeftDelta <= 2 && moduleLayout.addGap >= 16 && moduleLayout.addGap <= 40, "添加模块按钮与模块标题轨道、垂直节奏一致", JSON.stringify({ left: moduleLayout.addLeftDelta, gap: moduleLayout.addGap }));

  const summarySelector = ':is([data-mod-title="个人总结"], [data-mod-title="Summary"])';
  const summaryToggle = `${summarySelector} [data-modtoggle]`;
  const summaryOpen = await page.$eval(summaryToggle, (node) => node.getAttribute("aria-expanded") === "true");
  if (!summaryOpen) await page.locator(summaryToggle).click();
  const firstLine = `${summarySelector} .red-line-input`;
  await page.locator(firstLine).click();
  await page.keyboard.type("first line");
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await page.keyboard.type("second line");
  await page.waitForFunction((selector) => document.querySelectorAll(selector).length === 2, {}, firstLine);
  await page.keyboard.down("Control");
  await page.keyboard.press("KeyA");
  await page.keyboard.up("Control");
  await page.waitForFunction((selector) => {
    const box = document.querySelector(selector)?.closest(".red-linebox");
    return box?.classList.contains("is-select-all") && box.querySelectorAll(".red-line-row.is-selected").length === 2;
  }, {}, firstLine);
  check(true, "Command/Ctrl+A 会选中多行输入框内的全部内容，而不是当前一行");
  if (SCREENSHOT_DIR) {
    await mkdir(SCREENSHOT_DIR, { recursive: true });
    await page.screenshot({ path: join(SCREENSHOT_DIR, "studio-editor-select-all-desktop.png"), fullPage: false });
  }
  await page.keyboard.type("Replace all");
  await page.waitForFunction((selector) => {
    const rows = [...document.querySelectorAll(selector)];
    /* RichLine 是 contenteditable div，不是 input/textarea；`.value` 永远不存在，
       旧断言会把一次正确的整段替换稳定误报成超时。读取生产组件维护的 Markdown
       真值，同时核对浏览器可见文字，才能真正抓到重渲染丢字。 */
    return rows.length === 1
      && rows[0]?.dataset.markdownSource === "Replace all"
      && rows[0]?.textContent === "Replace all";
  }, {}, firstLine);
  check(true, "整块全选后输入会替换整个字段，不残留未选中的下一行");

  await page.locator('[data-mod-intent] button[aria-label="删除模块"], [data-mod-intent] button[aria-label="Remove module"]').click();
  await page.waitForFunction(() => !document.querySelector("[data-mod-intent]"));
  await clickAddModuleItem(page, /求职意向|Job target/i);
  await page.waitForSelector("[data-mod-intent]", { visible: true, timeout: 5000 });
  check(true, "求职意向可以删除并从添加模块菜单恢复");
  await page.locator(".rs-modebar button:nth-child(3)").click();
  await page.waitForSelector('.studio[data-studio-mode="preview"]', { visible: true, timeout: 5000 });
  const previewTitles = await page.$$eval(".studio-doc-mine .sheet-sec-t", (nodes) => nodes.map((node) => node.textContent?.trim() ?? ""));
  check(!previewTitles.some((title) => /求职意向|Job target/i.test(title)), "重新添加但未填写的求职意向不会生成空白预览模块");
}

async function assertDraftNavigation(page) {
  // 未保存的两份草稿分别保留；实际输入后立即切版本、导航、刷新。
  await fillReactField(page, ".red-namefield input", "林一帆·基础草稿");
  const immediateDraft = await page.evaluate((uid) => JSON.parse(localStorage.getItem(`gr_resume_studio_draft_v1:${uid}:master:rs-base`) || "null"), UID);
  check(immediateDraft?.pending && immediateDraft.text.includes("林一帆·基础草稿"), "输入事件已保留恢复稿，不依赖 450ms 防抖");
  await switchResumeVersion(page, "产品方向");
  await fillReactField(page, ".red-namefield input", "林一帆·产品草稿");
  await switchResumeVersion(page, "基础简历");
  await page.waitForFunction(() => document.querySelector(".red-namefield input")?.value === "林一帆·基础草稿");
  check(true, "未保存也能切换文档，基础版草稿独立恢复");
  await switchResumeVersion(page, "产品方向");
  await page.waitForFunction(() => document.querySelector(".red-namefield input")?.value === "林一帆·产品草稿");
  check(true, "往返切换后第二份未保存草稿仍在");
  await fillReactField(page, ".red-namefield input", "林一帆·立即离开");
  await page.click('a[href="/app/pipeline"]');
  await page.waitForFunction(() => location.pathname === "/app/pipeline");
  await page.click('a[href="/app/studio"]');
  await enterEditor(page);
  await page.waitForFunction(() => document.querySelector(".red-namefield input")?.value === "林一帆·立即离开");
  await page.reload({ waitUntil: "networkidle2" });
  await enterEditor(page);
  check(await page.$eval(".red-namefield input", node => node.value) === "林一帆·立即离开", "离开工作室并刷新后，最后一次未保存输入仍在");
  // 清理仅属于本段的虚构恢复稿，后续继续验证旧缓存迁移和保存失败。
  await page.evaluate((uid) => {
    localStorage.removeItem(`gr_resume_studio_draft_v1:${uid}:master:rs-base`);
    localStorage.removeItem(`gr_resume_studio_draft_v1:${uid}:master:rs-product`);
  }, UID);
  await page.reload({ waitUntil: "networkidle2" });
  await enterEditor(page);
  await switchResumeVersion(page, "基础简历");

}

async function assertIndependentLanguageDrafts(page) {
  check(!(await page.$('.studio-sync-notice')), '旧语言标记不再形成差异待办');
  await switchResumeVersion(page, "英文版");
  await fillReactField(page, ".red-namefield input", "Lin Draft");
  await switchResumeVersion(page, "基础简历");
  check(!(await page.$eval('.red-namefield input', el => el.value)).includes('Lin Draft'), '未保存英文时可以打开中文，两个语言的正文不串写');
  await fillReactField(page, ".red-namefield input", "中文独立草稿");
  await switchResumeVersion(page, "英文版");
  await page.waitForFunction(() => document.querySelector('.red-namefield input')?.value === 'Lin Draft');
  check(true, '切回英文版恢复自己的未保存输入');
  holdNextProfilePost = true;
  await page.evaluate(() => [...document.querySelectorAll('button')].find(el => el.textContent?.trim() === '保存')?.click());
  const deadline = Date.now() + 10000;
  while (!heldProfilePostFinish && Date.now() < deadline) await sleep(25);
  check(!!heldProfilePostFinish, '英文保存请求已在途，回执由测试显式控制');
  await switchResumeVersion(page, "基础简历");
  await fillReactField(page, ".red-namefield input", "中文保存中继续输入");
  releaseHeldProfilePost();
  await page.waitForFunction(() => ![...document.querySelectorAll('button')].some(el => el.textContent?.includes('正在保存')));
  check(remoteProfile?.resumeSets?.find(item => item.id === 'rs-english')?.text.includes('Lin Draft'), '英文在途保存已得到云端正式正文回执');
  check(await page.$eval('.red-namefield input', el => el.value) === '中文保存中继续输入', '英文保存回执不会清空中文新输入或把中文页面切到预览');
  await page.reload({ waitUntil: 'networkidle2' });
  await enterEditor(page);
  check(await page.$eval('.red-namefield input', el => el.value) === '中文保存中继续输入', '另一文档保存成功后，中文未保存草稿刷新仍可恢复');
  holdNextProfilePost = true;
  await page.evaluate(() => [...document.querySelectorAll('button')].find(el => el.textContent?.trim() === '保存')?.click());
  const sameDocDeadline = Date.now() + 10000;
  while (!heldProfilePostFinish && Date.now() < sameDocDeadline) await sleep(25);
  check(!!heldProfilePostFinish, '同一文档的保存请求已在途');
  await fillReactField(page, '.red-namefield input', '保存期间新增的输入');
  releaseHeldProfilePost();
  await page.waitForFunction(() => ![...document.querySelectorAll('button')].some(el => el.textContent?.includes('正在保存')));
  check(remoteProfile?.resumeSets?.find(item => item.id === 'rs-base')?.text.includes('中文保存中继续输入'), '同文档在途保存确认的是提交时的正文');
  check(await page.$eval('.red-namefield input', el => el.value) === '保存期间新增的输入', '同一文档保存回执也不清掉随后输入的正文');
  await page.reload({ waitUntil: 'networkidle2' });
  await enterEditor(page);
  check(await page.$eval('.red-namefield input', el => el.value) === '保存期间新增的输入', '保存期间新增的输入刷新后仍在');
  const englishBefore = remoteProfile?.resumeSets?.find(item => item.id === 'rs-english');
  await switchResumeVersion(page, "英文版");
  for (const width of [1440, 390]) {
    await page.setViewport({ width, height: 844, deviceScaleFactor: 1 });
    const body = await page.$eval('body', el => el.innerText);
    check(!/原文已经修改|原文已改|中文版有.*处变化|选择同步内容|确认差异|同步基础版更新/.test(body), `${width}px 中文保存后，英文版没有过期标记或同步操作`);
    check(await page.$eval('.red-namefield input', el => el.value) === 'Lin Draft', '英文版保留自己的编辑结果');
    if (SCREENSHOT_DIR) { await mkdir(SCREENSHOT_DIR, { recursive: true }); await page.screenshot({ path: join(SCREENSHOT_DIR, `studio-independent-english-${width}.png`) }); }
  }
  check(englishBefore?.text.includes('Lin Draft') && !englishBefore.text.includes('中文保存中继续输入'), '云端中英文正文互不影响');
  const secondContext = await browser.createBrowserContext();
  const second = await secondContext.newPage();
  await wireCloud(second);
  await seed(second, { workspace: null });
  await second.goto(BASE + '/app/studio', { waitUntil: 'networkidle2' });
  await enterEditor(second);
  await switchResumeVersion(second, '英文版');
  check(await second.$eval('.red-namefield input', el => el.value) === 'Lin Draft', '空工作区重新拉取云端，英文版仍是独立保存的内容');
  await secondContext.close();

}

const browser = await puppeteer.launch({
  executablePath: chromePath(),
  headless: "new",
  args: process.env.CI ? ["--no-sandbox", "--disable-dev-shm-usage"] : [],
});

try {
  console.log("\n简历工作室保存与同步");
  const context = await browser.createBrowserContext();
  const page = await context.newPage();
  await page.setViewport({ width: 1440, height: 960, deviceScaleFactor: 1 });
  await wireCloud(page);
  page.on("pageerror", (error) => failures.push(`页面报错：${error.message}`));

  const workspace = {
    v: 2,
    savedAt: oldAt,
    touched: true,
    opportunities: [],
    stories: [],
    bullets: {},
    removed: {},
    resumeText: oldResume,
    resumeUpdatedAt: oldAt,
    resumeSets: [
      { id: "rs-base", name: "基础简历", text: oldResume, at: oldAt },
      {
        id: "rs-product",
        name: "产品方向",
        text: oldResume
          .replaceAll("linyifan@example.test", "product@example.test")
          .replace("产品经理", "AI 产品经理")
          .replace("负责产品规划与交付。", "负责 AI 产品规划、评测与交付。"),
        at: "2026-08-21T08:00:00.000Z",
      },
      {
        id: "rs-archive",
        name: "研究方向",
        text: oldResume.replace("产品经理", "研究员"),
        at: "2026-08-19T08:00:00.000Z",
        archivedAt: "2026-08-19T08:00:00.000Z",
      },
    ],
    resumeVersions: [
      { id: "rv-imported", at: oldAt, kind: "import", text: oldResume, setId: "rs-base" },
    ],
    activeSetId: "rs-base",
    sheetStyles: {
      "master:rs-base": { font: "sans", size: 10, lh: 1.45, pad: 16, accent: "forest", justify: true },
    },
    avatar: oldAvatar,
    avatarUpdatedAt: oldAt,
  };
  if (DRAFT_ONLY) {
    workspace.resumeSets[0].language = "zh";
    workspace.resumeSets[0].syncConflicts = [{ id: "fixture-language", field: "language", mine: "zh", theirs: "en", at: oldAt }];
    workspace.resumeSets.push({ id: "rs-english", resumeFileId: "rs-base", kind: "translation", name: "英文版", language: "en", translationLanguage: "en", sourceSetId: "rs-base", sourceRevision: 1, revision: 1, text: "# Lin Yifan\nProduct Manager\n\n## Summary\n- Built useful products.", at: oldAt, translation: { src: "fixture", generatedAt: oldAt, pendingReview: [] } });
  }
  await seed(page, { workspace });
  /* 首次同步故意卡住旧快照；不再依赖 2400ms 与机器速度赛跑，而是在用户输入完成
     后由测试显式放行。这样本地和 CI 验证的是同一个真实并发顺序。 */
  holdNextProfilePost = !STYLE_ONLY && !DRAFT_ONLY;
  await page.goto(BASE + "/app/studio", { waitUntil: "domcontentloaded" });
  try {
    await enterEditor(page);
  } catch (error) {
    console.error("  当前地址：", page.url());
    console.error("  当前页面：", (await page.$eval("body", (body) => body.innerText)).slice(0, 1200));
    throw error;
  }
  if (DRAFT_ONLY) {
    try {
      await assertDraftNavigation(page);
      await assertIndependentLanguageDrafts(page);
    }
    catch (error) {
      console.error(await page.evaluate(() => ({ pointerEvents: document.body.style.pointerEvents, menus: [...document.querySelectorAll('[role="menu"],[role="dialog"]')].map(el => el.textContent?.slice(0,200)), button: document.querySelector('.studio-switch')?.outerHTML, active: document.activeElement?.outerHTML?.slice(0,300) })));
      await page.screenshot({ path: '/private/tmp/gr-studio-draft-failure.png' });
      throw error;
    }
    console.log(`Draft navigation: ${checks - failures.length}/${checks}`);
    await browser.close();
    process.exit(failures.length ? 1 : 0);
  }
  if (STYLE_ONLY) {
    console.log("\n工作室任务栏与版式面板响应式边界");
    await page.locator(".studio-home-back").click();
    await page.waitForSelector(".studio-home", { visible: true, timeout: 5000 });
    await assertResumeLibraryCardLayout(page, "desktop");
    if (SCREENSHOT_DIR) {
      await mkdir(SCREENSHOT_DIR, { recursive: true });
      await page.screenshot({ path: join(SCREENSHOT_DIR, "studio-home-desktop.png"), fullPage: true });
    }
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
    await page.reload({ waitUntil: "networkidle2" });
    await page.waitForSelector(".studio-home", { visible: true, timeout: 5000 });
    await assertResumeLibraryCardLayout(page, "mobile");
    if (SCREENSHOT_DIR) {
      await page.screenshot({ path: join(SCREENSHOT_DIR, "studio-home-mobile.png"), fullPage: true });
    }
    await page.setViewport({ width: 1440, height: 960, deviceScaleFactor: 1, isMobile: false, hasTouch: false });
    await page.reload({ waitUntil: "networkidle2" });
    await page.waitForSelector(".studio-home", { visible: true, timeout: 5000 });
    await enterEditor(page);
    await assertStudioToolbarContract(page);
    await assertDocumentHistoryChronology(page);
    await assertDesktopNarrowStylePopover(page);
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
    await page.evaluate(() => localStorage.setItem("gr_studio_view", "edit"));
    await page.reload({ waitUntil: "networkidle2" });
    await assertMobileStyleSheetUsable(page);
    await assertEditorModuleAndSelectAll(page);
    await page.locator(".studio-home-back").click();
    await page.waitForSelector(".studio-home", { visible: true, timeout: 5000 });
    await assertArchiveDialogLayout(page);
    if (SCREENSHOT_DIR) console.log(`  视觉样本：${SCREENSHOT_DIR}`);
    await context.close();
    await browser.close();
    if (failures.length) {
      console.error(`\n版式面板回归失败：${failures.length}/${checks}`);
      failures.forEach((failure) => console.error(`- ${failure}`));
      process.exit(1);
    }
    console.log(`\n版式面板回归通过：${checks}/${checks}`);
    process.exit(0);
  }
  for (let i = 0; i < 120 && profilePostStarted === 0; i++) await sleep(50);
  check(profilePostStarted > 0, "已制造一轮在途的旧版本同步");
  check(
    await page.$eval("#resume-field-status", (node) => node.tagName === "BUTTON" && !node.matches("input, textarea")),
    "有限枚举字段使用产品选择器而非自由文本或系统原生菜单"
  );
  check(
    await page.$$eval(".red-intent select, .red-fields-basic select", (nodes) => nodes.length === 0),
    "简历字段不调用系统原生下拉菜单"
  );
  check((await page.$eval('[data-contact="phone"]', (node) => node.value)) === "13800000000", "Tele 导入值自动进入电话字段");
  check((await page.$eval('[data-contact="email"]', (node) => node.value)) === "linyifan@example.test", "Markdown mailto 导入值自动进入邮箱字段");
  const initialMailLinks = await page.$$eval(".sheet-contacts a", (nodes) => nodes.map((node) => node.getAttribute("href") ?? ""));
  check(
    initialMailLinks.some((href) => href === "mailto:linyifan@example.test" || href.startsWith("mailto:linyifan@example.test?subject=")),
    "预览中的参数化旧 mailto 与编辑区邮箱来自同一项联系方式",
    initialMailLinks.join(" / ")
  );
  check(
    await page.evaluate(() =>
      [...document.querySelectorAll(".sheet-bullets li")].some((item) => item.textContent?.includes("负责跨部门用户研究与上线规划政策行为评估流程。"))
    ),
    "旧版本里被错误断成两条的半句话进入编辑器时只恢复成一个要点"
  );
  check(
    await page.evaluate(() => {
      const text = [...document.querySelectorAll(".sheet-bullets li")].map((item) => item.textContent ?? "");
      return ["敏捷调研流程", "存量内容复购", "高价值环节", "管理产品与设计团队", "V5.2至V5.4版本日本区域", "流量+金融闭环"]
        .every((needle) => text.some((line) => line.includes(needle)));
    }),
    "真实账号发现的六类历史断句进入编辑器时全部恢复"
  );
  check(await page.$(".red-photo-current") !== null, "旧头像在修改前可见");

  /* 生产环境的真实失败发生在点保存之前：用户刚把城市改成新值，后台那轮旧资料同步
     返回后，同一输入框立刻恢复成旧城市。这里先改字段，再专门等旧请求结束；如果编辑
     草稿没有自己的 dirty 边界，这一条会在保存按钮出现之前就失败。 */
  await fillReactField(page, '[data-contact="city"]', "上市啊是");
  check(heldProfilePostFinish !== null, "旧版本同步在用户输入时仍处于在途状态");
  const oldSyncResponse = page.waitForResponse(
    (response) => new URL(response.url()).pathname === profileWritePath
      && response.request().method() === "POST",
    { timeout: 10_000 }
  );
  const concurrentStory = {
    id: "story-concurrent-device",
    title: "另一台设备新增的经历",
    org: "并发验收",
    period: "2026",
    bestFor: ["产品"],
    facts: ["在第一台设备写回期间新增"],
    metrics: [],
    tellAs: "保留两台设备的事实",
    avoid: "",
    traps: [],
    updatedAt: "2026-08-20T08:00:01.000Z",
  };
  remoteProfile = { ...remoteProfile, stories: [...(remoteProfile?.stories ?? []), concurrentStory] };
  remoteProfileUpdatedAt = concurrentStory.updatedAt;
  releaseHeldProfilePost();
  await oldSyncResponse;
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  check(
    (await page.$eval('[data-contact="city"]', (node) => node.value)) === "上市啊是",
    "在途旧同步返回后，尚未保存的当前输入不会被旧快照抢写"
  );
  check(remoteProfile?.stories?.some((story) => story.id === concurrentStory.id), "CAS 拒绝旧快照覆盖另一台设备的新经历");

  await fillReactField(page, ".red-namefield input", "林一帆·已保存");
  /* 用户常在最后一个字刚落下就切预览。恢复稿的 450ms 定时器必须跨任务面继续，
     预览工具条也要如实告诉他这只是已保留的编辑稿，不冒充云端已同步。 */
  await page.locator(".rs-modebar button:nth-child(3)").click();
  await page.waitForSelector('.studio[data-studio-mode="preview"] .studio-autosave', { visible: true, timeout: 5000 });
  await page.waitForFunction(
    (uid) => JSON.parse(localStorage.getItem(`gr_resume_studio_draft_v1:${uid}:master:rs-base`) || "null")?.text?.includes("林一帆·已保存"),
    { timeout: 5000 },
    UID
  );
  check(
    (await page.$eval(".studio-autosave", (node) => node.textContent ?? "")).includes("已保留"),
    "刚输入就切预览，恢复稿仍会落盘并显示真实保留状态"
  );
  await page.locator(".rs-modebar button:nth-child(1)").click();
  await page.waitForSelector('.studio[data-studio-mode="content"] .red-namefield input', { timeout: 10_000 });
  check(
    (await page.$eval(".red-namefield input", (node) => node.value)) === "林一帆·已保存",
    "从预览返回内容后刚才的输入不回退"
  );
  /* 按用户现场的真实输入来测：从旧文本剪下来的值带 Tele:/Mail: 标签，不能只测
     干净的裸号码和裸邮箱，否则解析器的标签兼容退化永远不会被发现。 */
  await fillReactField(page, '[data-contact="phone"]', "Tele: 13900000000");
  await fillReactField(page, '[data-contact="email"]', "Mail: saved@example.test");
  await fillReactField(page, '[data-contact="other"]', "Github: https://github.example.test/linyifan");
  await chooseProductSelect(page, "#resume-field-status", "离职，可随时到岗");
  await chooseSearchSelect(page, "#resume-field-city", "火星远程", "火星远程", true);
  await chooseSearchSelect(page, "#resume-field-role", "产品经理", "产品经理");
  await chooseSearchSelect(page, "#resume-field-salary", "20-30K", "20-30K");
  await openFirstEntry(page);
  await openExtrasModule(page);
  check(
    await page.evaluate(() => {
      const extra = document.querySelector('[data-kind="extras"][data-editor-mode="rich-text"]');
      if (!(extra instanceof HTMLElement) || !extra.querySelector("[data-rich-document]")) return false;
      const controls = new Set(
        [...extra.querySelectorAll(".red-ltb")]
          .map((node) => node.getAttribute("aria-label"))
          .filter(Boolean),
      );
      return ["粗体", "斜体", "添加或编辑链接", "项目符号", "编号列表", "增加缩进", "右对齐", "清除格式"]
        .every((label) => controls.has(label));
    }),
    "其他模块复用完整富文本工具栏"
  );
  const formattedEntry = '.red-entry[data-open="1"]';
  await page.locator(`${formattedEntry} .red-line-input`).click();
  await page.locator(`${formattedEntry} .red-ltb[aria-label="编号列表"]`).click();
  await page.locator(`${formattedEntry} .red-ltb[aria-label="增加缩进"]`).click();
  await page.locator(`${formattedEntry} .red-ltb[aria-label="右对齐"]`).click();
  await sleep(650);
  check(
    await page.$eval(`${formattedEntry} .red-ltb[aria-label="编号列表"]`, (node) => node.getAttribute("aria-pressed") === "true"),
    "编号格式不会在保存前自行回退"
  );
  check(
    await page.$eval(`${formattedEntry} .red-ltb[aria-label="右对齐"]`, (node) => node.getAttribute("aria-pressed") === "true"),
    "对齐格式不会在保存前自行回退"
  );
  await page.locator(".red-photo-current .red-photo-action").click();
  check(await page.$(".red-photo-current") === null, "点击删除后头像立即消失");
  await setPreviewStyle(page);

  const saved = await page.evaluate(() => {
    const button = [...document.querySelectorAll("button")].find((node) => node.textContent?.trim() === "保存");
    button?.click();
    return !!button;
  });
  check(saved, "通过真实工作室保存按钮提交修改");

  /* 只有拿到云端核验回执才会出现成功提示。提示刚出现就刷新，专门覆盖用户现场的
     “点保存、两秒内刷新又回退”；随后再越过四秒自动同步窗口复核一次。 */
  await page.waitForFunction(() => document.body.innerText.includes("已保存，简历已更新"), { timeout: 15_000 });
  await page.reload({ waitUntil: "networkidle2" });
  await sleep(180);
  const immediate = await localWorkspace(page);
  check(immediate?.resumeText?.includes("林一帆·已保存"), "成功提示后立即刷新，正文不回退");
  check(!immediate?.avatar, "成功提示后立即刷新，已删除头像不复活");

  /* 自动同步防抖为四秒；多等两秒，继续复现用户看到的“几秒后回退”。 */
  await sleep(6200);
  const after = await localWorkspace(page);
  check(
    await page.evaluate(() => {
      const raw = JSON.parse(localStorage.getItem("gr_workspace") || "null");
      return raw && !("resumeText" in raw) && !("resumeUpdatedAt" in raw);
    }),
    "正式保存后本机不再写出顶层正文镜像"
  );
  check(after?.resumeText?.includes("林一帆·已保存"), "等待自动同步后正文没有回退");
  check(after?.resumeText?.includes("离职，可随时到岗"), "结构化选择在同步后仍保留");
  check(after?.resumeText?.includes("期望城市：火星远程"), "可搜索并自定义的城市在同步后仍保留");
  check(after?.resumeText?.includes("期望职位：产品经理"), "可搜索的岗位在同步后仍保留");
  check(after?.resumeText?.includes("期望薪资：20-30K"), "薪资选择在同步后仍保留");
  check(after?.resumeText?.includes("上市啊是"), "在途同步期间输入的城市已写入正式简历");
  check(after?.resumeText?.includes("Tele: 13900000000"), "带标签电话字段在同步后仍保留");
  check(after?.resumeText?.includes("Mail: saved@example.test"), "带标签邮箱字段在同步后仍保留");
  check(!after?.resumeText?.includes("Tele: 13800000000"), "旧电话不会从兜底文本复活");
  check(!after?.resumeText?.includes("linyifan@example.test"), "旧 Markdown 邮箱不会从兜底文本复活");
  check(after?.resumeText?.includes("  1. [r] 负责产品规划与交付。"), "编号、缩进与对齐已写入正式简历正文");
  check(!after?.avatar, "等待自动同步后头像没有复活");
  check(!!after?.resumeUpdatedAt && after.resumeUpdatedAt > oldAt, "正文保存带有新时间戳");
  check(!!after?.avatarUpdatedAt && after.avatarUpdatedAt > oldAt, "头像删除带有删除时间戳");
  check(profileWrites > 0, "修改已实际写入云端资料接口", String(profileWrites));
  check(remoteProfile?.resumeSets?.find((item) => item.id === "rs-base")?.text.includes("林一帆·已保存"), "云端唯一基础版正文是新版本");
  check(!("resumeText" in (remoteProfile ?? {})) && !("resumeUpdatedAt" in (remoteProfile ?? {})), "云端不再保存第二份顶层正文镜像");
  const cloudBaseFiles = remoteProfile?.resumeSets?.filter((item) => item.kind === "base") ?? [];
  check(
    cloudBaseFiles.length > 0
      && cloudBaseFiles.every((item) => item.resumeFileId === item.id)
      && new Set(cloudBaseFiles.map((item) => item.resumeFileId)).size === cloudBaseFiles.length,
    "云端每份简历档案都只有一个基础版"
  );
  check(remoteProfile?.sheetStyles?.["master:rs-base"]?.font === "sans", "云端保留当前版本的排版设置");
  check(remoteProfile?.sheetStyles?.["master:rs-base"]?.entryLayout === "two", "云端保留经历信息版式");
  check(remoteProfile?.sheetStyles?.["master:rs-base"]?.skillStyle === "tag", "云端保留技能版式");
  check(profileWrites >= 2, "在途旧同步结束后追加了最新保存", String(profileWrites));
  check(!remoteProfile?.avatar && remoteProfile?.avatarUpdatedAt > oldAt, "云端记录头像删除而非旧图");

  await page.reload({ waitUntil: "networkidle2" });
  await sleep(900);
  const reloaded = await localWorkspace(page);
  check(reloaded?.resumeText?.includes("林一帆·已保存"), "刷新页面后正文仍是新版本");
  check(!reloaded?.avatar, "刷新页面后头像仍保持删除");
  check((await page.$eval("body", (body) => body.innerText)).includes("林一帆·已保存"), "刷新后的真实页面展示新姓名");
  await assertEditorRoundTrip(page, "林一帆·已保存");
  await assertPreviewControlsStayUsable(page);
  await assertDesktopNarrowStylePopover(page);
  await page.locator(".rs-modebar button:nth-child(1)").click();
  await enterEditor(page);

  /* 保存不只要经得起刷新，还要经得起真实版本切换。旧实现若只改顶层 resumeText、
     没有同步更新 active resumeSet，切去另一版本再切回来就会把旧稿重新带回。 */
  await switchResumeVersion(page, "产品方向");
  /* store 的磁盘副本按 300ms 合并写入；等它真正落盘后再检查 localStorage，
     否则只会把内存里已经完成的切换误报成失败。 */
  await sleep(450);
  const productVersion = await localWorkspace(page);
  check(productVersion?.activeSetId === "rs-product", "可切换到另一份简历版本");
  check(productVersion?.resumeText?.includes("AI 产品经理"), "另一版本展示自己的正文");
  check(
    (await page.$eval('[data-contact="email"]', (node) => node.value)) === "product@example.test",
    "版本切换后空闲邮箱格立即跟随新简历，不残留上一份的本地副本"
  );
  await switchResumeVersion(page, "基础简历");
  await sleep(450);
  const baseAgain = await localWorkspace(page);
  check(baseAgain?.activeSetId === "rs-base", "可切回刚保存的基础版本");
  check(baseAgain?.resumeText?.includes("林一帆·已保存"), "版本往返后正文没有回退");
  check(
    baseAgain?.resumeText?.includes("- 负责跨部门用户研究与上线规划政策行为评估流程。")
      && !baseAgain?.resumeText?.includes("\n- 策行为评估流程。"),
    "版本切换并保存后历史断句只迁移一次，不会再次拆开或重复拼接"
  );
  check(
    ["敏捷调研流程", "存量内容复购", "高价值环节", "管理产品与设计团队", "V5.2至V5.4版本日本区域", "流量+金融闭环"]
      .every((needle) => baseAgain?.resumeText?.includes(needle)),
    "六类线上历史断句保存、切版本、再打开后仍是完整句子"
  );
  check(!baseAgain?.avatar, "版本往返后已删除头像不复活");
  await assertEditorRoundTrip(page, "林一帆·已保存");

  await assertDraftNavigation(page);

  /* 模拟旧版留下的过期恢复稿：它比正式版本旧，刷新后必须被丢弃，不能再覆盖云端。 */
  await page.evaluate((fixture) => {
    localStorage.setItem(
      `gr_resume_studio_draft_v1:${fixture.uid}`,
      JSON.stringify({ text: fixture.oldResume, at: fixture.oldAt, blank: false })
    );
  }, { uid: UID, oldResume, oldAt });
  await page.reload({ waitUntil: "networkidle2" });
  await sleep(700);
  await enterEditor(page);
  check(
    (await page.$eval(".red-namefield input", (node) => node.value)) === "林一帆·已保存",
    "过期恢复稿不会在刷新后覆盖正式版本"
  );
  check(
    await page.evaluate((uid) => {
      const raw = localStorage.getItem(`gr_resume_studio_draft_v1:${uid}`);
      if (!raw) return true;
      /* 编辑器停顿 450ms 会为当前正式版本建立新的容错稿；允许这份新缓存存在，
         但旧正文绝不能残留。 */
      const parsed = JSON.parse(raw);
      return parsed?.text?.includes("林一帆·已保存") && !parsed?.text?.includes("林一帆\n");
    }, UID),
    "过期恢复稿已清除或替换为当前版本"
  );

  /* 服务端拒绝或没有可核验回执时，界面必须留在编辑态、保留内容、不给成功提示，
     也不能把数据库/表名/接口正文直接展示给用户。 */
  await fillReactField(page, ".red-namefield input", "林一帆·待重试");
  /* 资料写入不是天然幂等操作，单次同步只允许提交一次；拒绝一次即可验证
     错误态和恢复稿，下一次用户重试必须重新读取最新版本后再提交。 */
  failProfilePosts = 1;
  await page.evaluate(() => {
    const button = [...document.querySelectorAll("button")].find((node) => node.textContent?.trim() === "保存");
    button?.click();
  });
  await page.waitForFunction(() => document.body.innerText.includes("暂时无法完成保存"), { timeout: 10_000 });
  const failedBody = await page.$eval("body", (body) => body.innerText);
  check(await page.$(".red-namefield input") !== null, "保存失败后仍停留在可编辑界面");
  const failedName = await page.$eval(".red-namefield input", (node) => node.value);
  check(failedName === "林一帆·待重试", "保存失败后本次编辑没有丢失", failedName);
  check(!failedBody.includes("gr_profile") && !failedBody.includes("internal-profile-write"), "保存失败不暴露接口和数据表细节");
  check(
    await page.evaluate((uid) => JSON.parse(localStorage.getItem(`gr_resume_studio_draft_v1:${uid}:master:rs-base`) || "null")?.text?.includes("林一帆·待重试"), UID),
    "保存失败后恢复稿仍可用于重试"
  );

  /* 重试成功后再刷新一次，确保失败时的恢复稿不会在成功之后卷土重来。 */
  const saveModifier = process.platform === "darwin" ? "Meta" : "Control";
  await page.keyboard.down(saveModifier);
  await page.keyboard.press("KeyS");
  await page.keyboard.up(saveModifier);
  await page.waitForFunction(() => document.body.innerText.includes("已保存，简历已更新"), { timeout: 10_000 });
  await sleep(1200);
  await page.reload({ waitUntil: "networkidle2" });
  await sleep(700);
  check((await localWorkspace(page))?.resumeText?.includes("林一帆·待重试"), "Cmd/Ctrl+S 重试成功，刷新仍保留最终版本");
  check(remoteProfile?.stories?.some((story) => story.id === concurrentStory.id), "重试重新拉取并合并后仍保留并发新增经历");

  /* 第二个隔离上下文没有第一台的工作区缓存，只能从云端取得数据。 */
  const secondContext = await browser.createBrowserContext();
  const second = await secondContext.newPage();
  await second.setViewport({ width: 390, height: 844, deviceScaleFactor: 1 });
  await wireCloud(second);
  await seed(second, { workspace: null });
  await second.goto(BASE + "/app/studio", { waitUntil: "networkidle2" });
  await sleep(1500);
  const secondWs = await localWorkspace(second);
  check(secondWs?.resumeText?.includes("林一帆·待重试"), "第二台设备从云端取得最终重试版本");
  check(secondWs?.resumeText?.includes("Tele: 13900000000"), "第二台设备取得带标签电话字段");
  check(secondWs?.resumeText?.includes("Mail: saved@example.test"), "第二台设备取得带标签邮箱字段");
  check(secondWs?.resumeText?.includes("  1. [r] 负责产品规划与交付。"), "第二台设备取得完整行格式");
  check(secondWs?.sheetStyles?.["master:rs-base"]?.font === "sans", "第二台设备取得当前版本排版设置");
  check(secondWs?.sheetStyles?.["master:rs-base"]?.entryLayout === "two", "第二台设备取得经历信息版式");
  check(secondWs?.sheetStyles?.["master:rs-base"]?.skillStyle === "tag", "第二台设备取得技能版式");
  check(!secondWs?.avatar, "第二台设备不会取得已删除的旧头像");
  check(secondWs?.avatarUpdatedAt === remoteProfile?.avatarUpdatedAt, "删除标记完成跨设备传递");
  await second.evaluate(() => localStorage.setItem("gr_studio_view", "edit"));
  await second.reload({ waitUntil: "networkidle2" });
  await assertMobileStyleSheetUsable(second);

  /* 设置页的“立即同步”是用户处理失败状态的唯一主动入口，不能只用 syncNow 单元调用
     代替。真实导航到账户页，等自动同步收尾后点击按钮，并核对新的资料写入、数据库
     回执驱动的成功状态以及按钮重新可用。回执仍由 jsonbRoundTrip 重排对象键，确保
     手动路径同样不会把语义一致的 Supabase JSONB 误报成失败。 */
  await page.goto(BASE + "/app/settings/account", { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => {
    const button = [...document.querySelectorAll("button")]
      .find((node) => node.textContent?.includes("立即同步"));
    return button instanceof HTMLButtonElement && !button.disabled;
  }, { timeout: 15_000 });
  const manualWritesBefore = profileWrites;
  const manualResponse = page.waitForResponse(
    (response) => new URL(response.url()).pathname === snapshotPath
      && response.request().method() === snapshotMethod,
    { timeout: 15_000 }
  );
  const manualClicked = await page.evaluate(() => {
    const button = [...document.querySelectorAll("button")]
      .find((node) => node.textContent?.includes("立即同步"));
    if (!(button instanceof HTMLButtonElement) || button.disabled) return false;
    button.click();
    return true;
  });
  check(manualClicked, "账户页的立即同步按钮可操作");
  await manualResponse;
  await page.waitForFunction(() => {
    const state = document.querySelector(".set-syncstate")?.textContent?.trim();
    const button = [...document.querySelectorAll("button")]
      .find((node) => node.textContent?.includes("立即同步"));
    return state === "已同步" && button instanceof HTMLButtonElement && !button.disabled;
  }, { timeout: 15_000 });
  check(profileWrites === manualWritesBefore, "没有编辑时立即同步只核对云端，不重写资料");
  check(
    (await page.$eval(".set-syncstate", (node) => node.textContent?.trim())) === "已同步",
    "手动同步接受语义一致的 JSONB 回执并显示已同步"
  );
  check(await page.$(".set-syncwhen") !== null, "手动同步完成后展示可核验的上次同步时间");

  /* 临时网络/网关失败不能在这里挂到下一次编辑或五分钟轮询。让故障持续到界面
     说明本机已保存，再恢复服务，验证退避重试会恢复；用户不再点第二次。
     不把故障窗口绑定到某个供应商在单次读取内部重试的次数。 */
  const automaticReadsBefore = snapshotReads;
  failSnapshotReads = Infinity;
  const retryTriggerClicked = await page.evaluate(() => {
    const button = [...document.querySelectorAll("button")]
      .find((node) => node.textContent?.includes("立即同步"));
    if (!(button instanceof HTMLButtonElement) || button.disabled) return false;
    button.click();
    return true;
  });
  check(retryTriggerClicked, "可制造一轮临时同步故障");
  await page.waitForFunction(() => {
    const body = document.body.innerText;
    return body.includes("等待重试") && body.includes("当前改动已保存在本机，正在自动重试云同步");
  }, { timeout: 15_000 });
  check(true, "失败态明确说明本机保存并会自动重试");
  const failedReads = snapshotReads;
  check(failedReads > automaticReadsBefore, "失败态来自实际的云端读取故障");
  failSnapshotReads = 0;
  await page.waitForFunction(() => document.querySelector(".set-syncstate")?.textContent?.trim() === "已同步", {
    timeout: 15_000,
  });
  check(snapshotReads > failedReads, "无需再次编辑或点击，退避重试已自动恢复云同步");
  const deliveryReadyWorkspace = await localWorkspace(page);
  if (!deliveryReadyWorkspace) throw new Error("手动同步后没有可用于交付回归的工作区");

  /* 生产真实验收补出的边界：姓名为空时，第一项联系方式可能就是城市。旧解析器会
     把这行晋升成姓名，保存后表现为城市消失、姓名被污染。这里走完整 UI 保存、
     云端写入、刷新和重进编辑器，防止只在字段工具函数层面自证。 */
  const emptyNameText = [
    "现居城市：同步验收",
    "",
    "个人总结",
    "希望找到合适的机会。",
  ].join("\n");
  const emptyNameAt = "2026-08-27T08:30:00.000Z";
  /* 空姓名夹具只服务自己的隔离浏览器上下文。后续还要用主上下文验证可交付简历；
     若把这个缺少邮箱的夹具继续留在模拟云端，主上下文重新进工作室时会正确触发
     交付硬门禁，导出按钮也会按产品规则禁用。 */
  const deliveryReadyProfile = remoteProfile;
  const deliveryReadyProfileUpdatedAt = remoteProfileUpdatedAt;
  const emptyNameWorkspace = {
    ...workspace,
    resumeText: emptyNameText,
    resumeUpdatedAt: emptyNameAt,
    resumeSets: workspace.resumeSets.map((item) =>
      item.id === "rs-base" ? { ...item, text: emptyNameText, at: emptyNameAt } : item
    ),
  };
  remoteProfile = {
    ...remoteProfile,
    resumeSets: emptyNameWorkspace.resumeSets,
  };
  delete remoteProfile.resumeText;
  delete remoteProfile.resumeUpdatedAt;
  remoteProfileUpdatedAt = emptyNameAt;
  const emptyNameContext = await browser.createBrowserContext();
  const emptyNamePage = await emptyNameContext.newPage();
  await emptyNamePage.setViewport({ width: 1280, height: 900, deviceScaleFactor: 1 });
  await wireCloud(emptyNamePage);
  await seed(emptyNamePage, { workspace: emptyNameWorkspace });
  await emptyNamePage.goto(BASE + "/app/studio", { waitUntil: "domcontentloaded" });
  await enterEditor(emptyNamePage);
  const emptyInitialName = await emptyNamePage.$eval(".red-namefield input", (node) => node.value);
  const emptyInitialCity = await emptyNamePage.$eval('[data-contact="city"]', (node) => node.value);
  check(
    emptyInitialName === "",
    "姓名为空时城市不会在首次解析中冒充姓名",
    JSON.stringify(emptyInitialName)
  );
  check(
    emptyInitialCity === "同步验收",
    "姓名为空时带标签城市进入城市字段",
    JSON.stringify(emptyInitialCity)
  );
  await fillReactField(emptyNamePage, '[data-contact="city"]', "上海市");
  const emptySaved = await emptyNamePage.evaluate(() => {
    const button = [...document.querySelectorAll("button")].find((node) => node.textContent?.trim() === "保存");
    button?.click();
    return !!button;
  });
  check(emptySaved, "姓名为空的简历可通过真实保存按钮提交");
  await emptyNamePage.waitForFunction(() => document.body.innerText.includes("已保存，简历已更新"), { timeout: 15_000 });
  await emptyNamePage.reload({ waitUntil: "networkidle2" });
  await enterEditor(emptyNamePage);
  const emptyReloadedName = await emptyNamePage.$eval(".red-namefield input", (node) => node.value);
  check(
    emptyReloadedName === "",
    "姓名为空的简历保存刷新后姓名仍为空",
    JSON.stringify(emptyReloadedName)
  );
  check(
    (await emptyNamePage.$eval('[data-contact="city"]', (node) => node.value)) === "上海市",
    "姓名为空的简历保存刷新后城市不回退"
  );
  await emptyNameContext.close();
  remoteProfile = deliveryReadyProfile;
  remoteProfileUpdatedAt = deliveryReadyProfileUpdatedAt;
  await seed(page, { workspace: deliveryReadyWorkspace });

  if (SCREENSHOT_DIR) {
    await mkdir(SCREENSHOT_DIR, { recursive: true });
    await page.evaluate(() => localStorage.setItem("gr_studio_view", "edit"));
    await page.goto(BASE + "/app/studio", { waitUntil: "networkidle2" });
    await enterEditor(page);
    await page.screenshot({ path: join(SCREENSHOT_DIR, "studio-editor-desktop.png"), fullPage: false });
    await page.locator(".rs-modebar button:nth-child(3)").click();
    await page.waitForSelector('.studio[data-studio-mode="preview"]', { timeout: 10_000 });
    await page.screenshot({ path: join(SCREENSHOT_DIR, "studio-preview-desktop.png"), fullPage: false });
    await page.locator(".rs-modebar button:nth-child(4)").click();
    await page.waitForSelector('.studio[data-studio-mode="deliver"]', { timeout: 10_000 });
    await page.screenshot({ path: join(SCREENSHOT_DIR, "studio-delivery-desktop.png"), fullPage: false });

    await second.evaluate(() => localStorage.setItem("gr_studio_view", "edit"));
    await second.goto(BASE + "/app/studio", { waitUntil: "networkidle2" });
    await enterEditor(second);
    await second.screenshot({ path: join(SCREENSHOT_DIR, "studio-editor-mobile.png"), fullPage: false });
    await second.locator(".rs-modebar button:nth-child(3)").click();
    await second.waitForSelector('.studio[data-studio-mode="preview"]', { timeout: 10_000 });
    await second.screenshot({ path: join(SCREENSHOT_DIR, "studio-preview-mobile.png"), fullPage: false });
    await second.locator(".rs-modebar button:nth-child(4)").click();
    await second.waitForSelector('.studio[data-studio-mode="deliver"]', { timeout: 10_000 });
    await second.screenshot({ path: join(SCREENSHOT_DIR, "studio-delivery-mobile.png"), fullPage: false });

    await page.locator(".studio-home-back").click();
    await page.waitForSelector(".studio-home", { timeout: 15_000 });
    await page.screenshot({ path: join(SCREENSHOT_DIR, "studio-desktop.png"), fullPage: true });
    await second.locator(".studio-home-back").click();
    await second.waitForSelector(".studio-home", { timeout: 15_000 });
    await second.screenshot({ path: join(SCREENSHOT_DIR, "studio-mobile.png"), fullPage: true });
    console.log(`  视觉样本：${SCREENSHOT_DIR}`);
  }

  /* 从首页“导入现有简历”是新建档案流程，不是覆盖流程。旧实现先创建空主档、再打开
     全局更新弹窗：弹窗在同一帧读到上一份正文，标题写“更新我的简历”，取消后还
     留下一份空的“简历 2”。这里锁定完整产品语义：每份档案各有一个基础版；打开
     时为空、取消零副作用，确认后才新增档案并保住已有档案。 */
  await page.goto(BASE + "/app/studio", { waitUntil: "networkidle2" });
  if (!(await page.$(".studio-home"))) {
    await page.waitForSelector(".studio-home-back", { visible: true, timeout: 5000 });
    await page.locator(".studio-home-back").click();
  }
  await page.waitForSelector(".studio-home", { visible: true, timeout: 5000 });
  const homeContract = await page.evaluate(() => ({
    sections: [...document.querySelectorAll(".studio-home > section > div:first-child h2")]
      .map((node) => node.textContent?.trim() ?? ""),
    baseCards: document.querySelectorAll(".rshome-card.is-base").length,
    customCards: document.querySelectorAll(".rshome-card.is-custom").length,
    baseKinds: [...document.querySelectorAll(".rshome-card.is-base .rshome-card-kind")]
      .map((node) => node.textContent?.trim() ?? ""),
    emptyPreviews: document.querySelectorAll(".rshome-card-empty .rs-preview").length,
    emptyLabels: [...document.querySelectorAll(".rshome-card-empty .rshome-card-placeholder small")]
      .map((node) => node.textContent?.trim() ?? ""),
    targetAction: document.querySelector(".rshome-card-empty.is-target .rshome-card-open")?.textContent?.trim() ?? "",
    translationAction: document.querySelector(".rshome-card-empty.is-translation .rshome-card-open")?.textContent?.trim() ?? "",
  }));
  check(
    homeContract.sections.join("|") === "我的简历|新建简历|从专业模板开始",
    "首页按用户任务顺序展示：我的简历、新建简历、专业模板",
    homeContract.sections.join(" → ")
  );
  check(
    homeContract.baseCards >= 2 && homeContract.baseKinds.every((label) => label === "基础版本"),
    "首页允许多份简历档案，且每份档案都以自己的基础版呈现",
    JSON.stringify(homeContract)
  );
  check(
    homeContract.customCards === 0,
    "旧账号的额外主档无损迁移为独立简历档案，不降级为同档案副本",
    JSON.stringify(homeContract)
  );
  check(
    homeContract.emptyPreviews === 0 && homeContract.emptyLabels.every((label) => label === "尚未创建"),
    "未生成的岗位版与语言版使用明确空状态，不伪装成已有文档",
    JSON.stringify({ previews: homeContract.emptyPreviews, labels: homeContract.emptyLabels })
  );
  check(
    homeContract.targetAction === "选择岗位并创建" && homeContract.translationAction === "创建并编辑",
    "派生动作准确表达下一步，不暗示跳过岗位选择或生成确认",
    `${homeContract.targetAction} / ${homeContract.translationAction}`
  );

  await page.locator(".rshome-card-empty.is-translation.is-actionable").click();
  await page.waitForSelector(".dlg-confirm", { visible: true, timeout: 5000 });
  const translationConfirmation = await page.evaluate(() => ({
    title: document.querySelector(".dlg-confirm .dlg-title")?.textContent?.trim() ?? "",
    body: document.getElementById(document.querySelector(".dlg-confirm")?.getAttribute("aria-describedby") ?? "")?.textContent?.trim() ?? "",
  }));
  check(/生成英文版/.test(translationConfirmation.title), "点击生成英文版先进入确认，不直接调用 AI", translationConfirmation.title);
  check(
    /独立英文版/.test(translationConfirmation.body)
      && /不会修改原文/.test(translationConfirmation.body)
      && /Credits/.test(translationConfirmation.body)
      && /1[–-]3 分钟/.test(translationConfirmation.body),
    "确认层明确说明独立副本、原文隔离、Credits 与预计时间",
    translationConfirmation.body
  );
  await page.locator(".dlg-confirm .dlg-x").click();
  await page.waitForSelector(".dlg-confirm", { hidden: true, timeout: 5000 });
  /* 归档列表不是确认弹窗：标题说明、归档条目和恢复动作必须各自成层，不能让条目
     贴着弹窗边缘，也不能把恢复按钮悬在一条无容器的分隔线上。 */
  await assertArchiveDialogLayout(page);
  const importBefore = await page.evaluate(() => {
    const current = JSON.parse(localStorage.getItem("gr_workspace") || "null");
    const active = current.resumeSets?.find((item) => item.id === current.activeSetId);
    return {
      count: current.resumeSets?.length ?? 0,
      activeId: current.activeSetId ?? "",
      activeText: active?.text ?? current.resumeText ?? "",
    };
  });
  const clickImport = async () => {
    const clicked = await page.evaluate(() => {
      const button = [...document.querySelectorAll("button")]
        .find((node) => node.textContent?.includes("导入现有简历"));
      button?.click();
      return !!button;
    });
    if (!clicked) throw new Error("简历首页没有导入现有简历入口");
    await page.waitForSelector(".dlg-resume-import", { visible: true, timeout: 5000 });
  };
  await clickImport();
  const freshImport = await page.evaluate(() => ({
    title: document.querySelector(".dlg-resume-import .dlg-title")?.textContent?.trim() ?? "",
    flow: document.querySelector(".dlg-resume-import")?.getAttribute("data-resume-flow") ?? "",
    selected: document.querySelector('.dlg-resume-import [role="radio"][aria-checked="true"]')?.textContent?.trim() ?? "",
    hasTextarea: !!document.querySelector(".dlg-resume-import textarea"),
    accept: document.querySelector('.dlg-resume-import input[type="file"]')?.getAttribute("accept") ?? "",
  }));
  check(freshImport.title === "导入我的简历", "已有简历时从首页导入仍使用新建语义", freshImport.title);
  check(freshImport.flow === "create", "已有简历时导入进入独立新建事务", freshImport.flow);
  check(freshImport.selected === "上传文件" && !freshImport.hasTextarea, "新导入默认从空白上传态开始");
  check(/\.pdf/.test(freshImport.accept) && /\.docx/.test(freshImport.accept) && /\.png/.test(freshImport.accept), "新导入明确接受文字文件与扫描图片");
  await page.locator(".dlg-resume-import .dlg-x").click();
  await page.waitForSelector(".dlg-resume-import", { hidden: true, timeout: 5000 });
  const countAfterCancel = (await localWorkspace(page))?.resumeSets?.length ?? 0;
  check(countAfterCancel === importBefore.count, "取消导入不会留下空简历");

  await clickImport();
  await page.evaluate(() => {
    const tab = [...document.querySelectorAll('.dlg-resume-import [role="radio"]')]
      .find((node) => node.textContent?.includes("粘贴文本"));
    tab?.click();
  });
  await page.waitForSelector(".dlg-resume-import textarea", { visible: true, timeout: 5000 });
  const importedText = [
    "周复",
    "数据产品经理｜上海",
    "",
    "工作经历",
    "澄明科技｜数据产品经理｜2024.01 至今",
    "- 建立指标体系并完成跨部门上线验收。",
  ].join("\n");
  await fillReactField(page, ".dlg-resume-import textarea", importedText);
  /* 用真实指针路径点主按钮；HTMLElement.click() 会绕过 Puppeteer 的可操作性检查，
     也不能证明遮罩层、焦点与按钮命中区域真的可用。 */
  await page.locator(".dlg-resume-import .dlg-foot .btn-primary").click();
  await page.waitForSelector(".dlg-resume-import", { hidden: true, timeout: 5000 });
  const importAfter = await page.evaluate((priorId) => {
    const current = JSON.parse(localStorage.getItem("gr_workspace") || "null");
    const activeSet = current.resumeSets?.find((item) => item.id === current.activeSetId);
    const priorSet = current.resumeSets?.find((item) => item.id === priorId);
    return {
      count: current.resumeSets?.length ?? 0,
      activeText: activeSet?.text ?? "",
      priorText: priorSet?.text ?? "",
      currentSetText: activeSet?.text ?? "",
    };
  }, importBefore.activeId);
  check(importAfter.count === importBefore.count + 1, "确认保存后才新增一份简历", JSON.stringify({ before: importBefore.count, after: importAfter.count }));
  const expectedImportedText = `${importedText}\n\n项目经历\n`;
  check(
    importAfter.activeText === expectedImportedText && importAfter.currentSetText === expectedImportedText,
    "导入原文完整保留，只追加一次空项目经历并写入当前独立档案",
    JSON.stringify({ activeText: importAfter.activeText, currentSetText: importAfter.currentSetText })
  );
  check(importAfter.priorText === importBefore.activeText, "新导入不会覆盖任何已有简历档案");

  /* 缩略图是卡片按钮里的纯预览，不得再嵌套邮箱链接；交付区则锁定一套按钮档位、
     稳定双列和 44px 触控下限。岗位缺口仍是醒目的风险，但不替用户锁死文件。 */
  const previewLinkCount = await page.$$eval(".rs-preview a", (links) => links.length);
  check(previewLinkCount === 0, "模板与简历缩略图不再嵌套可聚焦链接", String(previewLinkCount));
  const deliveryPolicy = {
    jobGap: isDeliveryBlocker({ id: "gap", group: "jd", sev: "red", title: "岗位经历缺口" }),
    missingMail: isDeliveryBlocker({ id: "mail", group: "hard", sev: "red", title: "缺少邮箱" }),
  };
  check(!deliveryPolicy.jobGap && deliveryPolicy.missingMail, "岗位风险不阻止导出，文件硬伤仍保持交付门禁");

  const baseCardOpened = await page.evaluate((setId) => {
    const card = [...document.querySelectorAll(".rshome-card.is-base")]
      .find((node) => node.getAttribute("data-resume-set-id") === setId);
    if (!(card instanceof HTMLButtonElement)) return false;
    card.click();
    return true;
  }, importBefore.activeId);
  check(baseCardOpened, "从简历首页可直接返回原主档");
  await page.waitForFunction(
    (setId) => JSON.parse(localStorage.getItem("gr_workspace") || "null")?.activeSetId === setId,
    { timeout: 5000 },
    importBefore.activeId
  );
  await page.waitForSelector(".studio-switch", { visible: true, timeout: 5000 });
  await enterEditor(page);
  const scrollBeforeModeChange = await page.evaluate(() => {
    const surface = document.querySelector(".shell-surface");
    if (!(surface instanceof HTMLElement)) return -1;
    surface.scrollTop = surface.scrollHeight;
    return surface.scrollTop;
  });
  await page.locator(".rs-modebar button:nth-child(4)").click();
  await page.waitForSelector('.studio[data-studio-mode="deliver"]', { timeout: 5000 });
  await sleep(80);
  const deliveryGateState = await page.evaluate(() => ({
    activeSetId: JSON.parse(localStorage.getItem("gr_workspace") || "null")?.activeSetId ?? "",
    disabled: document.querySelector(".studio-export-trigger")?.disabled ?? null,
    issues: [...document.querySelectorAll(".rs-delivery-issue-copy strong")]
      .map((node) => node.textContent?.trim() ?? ""),
  }));
  if (deliveryGateState.disabled) {
    throw new Error(`交付夹具仍被门禁阻止：${JSON.stringify(deliveryGateState)}`);
  }
  /* 导出按钮位于粘性任务栏。Puppeteer Locator 会持续采样边界并要求它完全静止，
     CI 中工具栏文字与字体落定时会让这一步空等 30 秒。先锁定真实的可见、未禁用
     状态，再用 Page.click 发出同样的真实指针事件；不绕过交付硬门禁。 */
  await page.waitForSelector(".studio-export-trigger:not(:disabled)", { visible: true, timeout: 5000 });
  await page.click(".studio-export-trigger");
  await page.waitForSelector(".rs-export-menu", { visible: true, timeout: 5000 });
  /* 菜单有 140ms 的 0.97→1 入场缩放。等动画结束再量触控高度，否则 40px 的
     设计值会在第一帧被几何测量成 38.8px，误报为组件尺寸退化。 */
  await sleep(180);
  const deliveryLayout = await page.evaluate(() => {
    const surface = document.querySelector(".shell-surface");
    const head = document.querySelector(".studio-next .page-head")?.getBoundingClientRect();
    const rail = document.querySelector(".rs-delivery-rail")?.getBoundingClientRect();
    const trigger = document.querySelector(".studio-export-trigger")?.getBoundingClientRect();
    const menu = document.querySelector(".rs-export-menu")?.getBoundingClientRect();
    const actions = [...document.querySelectorAll(".rs-export-item")];
    const icons = [...document.querySelectorAll(".rs-export-item svg")];
    return {
      scrollTop: surface instanceof HTMLElement ? surface.scrollTop : -1,
      railBelowHead: !!head && !!rail && rail.top >= head.bottom + 6,
      actionCount: actions.length,
      minHeight: Math.min(...actions.map((node) => node.getBoundingClientRect().height)),
      iconSizes: icons.map((node) => [node.getBoundingClientRect().width, node.getBoundingClientRect().height]),
      triggerHeight: trigger?.height ?? 0,
      menuWidth: menu?.width ?? 0,
      oldActionGridCount: document.querySelectorAll(".rs-delivery-primary, .rs-delivery-secondary").length,
    };
  });
  await page.keyboard.press("Escape");
  check(scrollBeforeModeChange > 0 && deliveryLayout.scrollTop <= 1, "切换工作模式回到新任务顶部", `${scrollBeforeModeChange}→${deliveryLayout.scrollTop}`);
  check(deliveryLayout.railBelowHead, "交付检查器始终位于粘性文档栏下方");
  check(deliveryLayout.actionCount >= 7 && deliveryLayout.minHeight >= 40, "唯一导出菜单完整收口文件、打印与发送动作", `${deliveryLayout.actionCount} / ${deliveryLayout.minHeight}`);
  check(deliveryLayout.iconSizes.every(([w, h]) => Math.abs(w - 16) <= 0.5 && Math.abs(h - 16) <= 0.5), "导出菜单图标统一为 16px 视觉尺寸");
  check(deliveryLayout.triggerHeight >= 36 && deliveryLayout.menuWidth >= 200 && deliveryLayout.menuWidth <= 240, "导出触发器与锚定浮层使用稳定的专业组件尺寸", JSON.stringify({ trigger: deliveryLayout.triggerHeight, menu: deliveryLayout.menuWidth }));
  check(deliveryLayout.oldActionGridCount === 0, "交付侧栏不再保留第二套大按钮网格");

  await secondContext.close();
  await context.close();
} finally {
  await browser.close();
}

if (failures.length) {
  console.error(`\n简历保存回归失败：${failures.length}/${checks}`);
  failures.forEach((failure) => console.error(`- ${failure}`));
  process.exit(1);
}
console.log(`\n简历保存回归通过：${checks}/${checks}`);
