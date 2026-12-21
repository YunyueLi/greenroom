#!/usr/bin/env node

/* 新增模块的编辑形态卡口：经历类继续使用结构化条目，其他新增模块统一复用
   LineEditor；旧版“其他”标签/描述行按原文迁移，不再出现专用卡片。 */
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const req = createRequire(join(ROOT, "app-v2", "package.json"));
const puppeteer = (await import(pathToFileURL(req.resolve("puppeteer-core")).href)).default;
const argv = process.argv.slice(2);
const valueOf = (name, fallback) => {
  const at = argv.indexOf(name);
  return at >= 0 ? argv[at + 1] : fallback;
};
const BASE = valueOf("--base", process.env.GR_BASE ?? "http://localhost:5347");
const CDP = valueOf("--browser", process.env.GR_CDP ?? "http://127.0.0.1:9222");
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const browser = await puppeteer.connect({ browserURL: CDP, defaultViewport: null });
const context = (await browser.createBrowserContext?.()) ?? null;
const page = await (context ?? browser).newPage();
await page.setViewport({ width: 1500, height: 980 });

const fixtures = {
  zh: [
    "林一帆",
    "上海　linyifan@example.test　13800000000",
    "",
    "工作经历",
    "星澜科技｜产品经理｜平台组｜上海｜2023.04 - 至今",
    "- 负责平台规划。",
  ].join("\n"),
  en: [
    "Alex Lin",
    "Shanghai　alex.lin@example.test　+86 138 0000 0000",
    "",
    "Work experience",
    "Lattice Works｜Product Manager｜Platform｜Shanghai｜Apr 2023 - Present",
    "- Led platform planning.",
  ].join("\n"),
};

async function boot(text, lang) {
  await page.goto(BASE + "/icon.svg", { waitUntil: "load" });
  await page.evaluate(({ text, lang }) => {
    for (const key of Object.keys(localStorage)) if (key.startsWith("gr_")) localStorage.removeItem(key);
    const uid = `generic-modules-${lang}`;
    const exp = Math.floor(Date.now() / 1000) + 3600;
    const payload = btoa(JSON.stringify({ sub: uid, email: `${uid}@example.test`, exp, aal: "aal2" }))
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/g, "");
    const at = new Date().toISOString();
    localStorage.setItem("gr_lang", lang);
    localStorage.setItem("gr_studio_view", "edit");
    localStorage.setItem(
      "gr_session",
      JSON.stringify({ access_token: `e30.${payload}.test`, user_id: uid, email: `${uid}@example.test`, expires_at: exp })
    );
    localStorage.setItem("gr_owner", JSON.stringify({ uid, hydrated: true }));
    localStorage.setItem(
      "gr_workspace",
      JSON.stringify({ v: 2, savedAt: at, opportunities: [], stories: [], bullets: {}, resumeText: text })
    );
    localStorage.setItem("gr_resume_studio_draft_v1", JSON.stringify({ text, at, blank: false }));
  }, { text, lang });
  await page.goto(BASE + "/app/studio", { waitUntil: "networkidle2" });
  await page.waitForSelector(".studio-home, .red .red-sec", { timeout: 15000 });
  if (await page.$(".studio-home")) {
    const open = await page.$(".rshome-card.is-base .rshome-card-open");
    assert.ok(open, "基础版入口存在");
    await open.click();
  }
  await page.waitForSelector(".red .red-sec", { timeout: 15000 });
  await sleep(150);
}

async function openAddMenu() {
  await page.evaluate(() => document.querySelector(".red-modadd button")?.click());
  await page.waitForSelector(".red-modmenu", { visible: true, timeout: 5000 });
}

async function addPreset(title) {
  await openAddMenu();
  const found = await page.evaluate((wanted) => {
    const item = [...document.querySelectorAll(".red-modmenu .menu-item")]
      .find((node) => node.textContent?.trim() === wanted);
    item?.click();
    return !!item;
  }, title);
  assert.ok(found, `新增菜单包含「${title}」`);
  if (title !== "求职意向" && title !== "Job target") {
    await page.waitForFunction(
      (wanted) => [...document.querySelectorAll("[data-mod-title]")]
        .some((node) => node.getAttribute("data-mod-title") === wanted),
      { timeout: 5000 },
      title
    );
  }
  await sleep(60);
}

async function addCustom(title) {
  await openAddMenu();
  await page.type(".red-modcustom input", title);
  await page.evaluate(() => document.querySelector(".red-modcustom button")?.click());
  await page.waitForFunction(
    (wanted) => [...document.querySelectorAll("[data-mod-title]")]
      .some((node) => node.getAttribute("data-mod-title") === wanted),
    { timeout: 5000 },
    title
  );
  await sleep(60);
}

async function shapeOf(title) {
  return page.evaluate((wanted) => {
    const section = [...document.querySelectorAll("[data-mod-title]")]
      .find((node) => node.getAttribute("data-mod-title") === wanted);
    if (!section) return null;
    return {
      mode: section.getAttribute("data-editor-mode"),
      entries: section.querySelectorAll(".red-entry").length,
      add: section.querySelectorAll("[data-add]").length,
      toolbar: section.querySelectorAll(".red-lt .red-ltb").length,
      rich: section.querySelectorAll("[data-rich-document]").length,
      bespokeExtras: section.querySelectorAll(".red-extra, .red-extra-preset, [data-extra-item]").length,
    };
  }, title);
}

async function writeRichText(title, text) {
  const changed = await page.evaluate(({ title, text }) => {
    const section = [...document.querySelectorAll("[data-mod-title]")]
      .find((node) => node.getAttribute("data-mod-title") === title);
    const line = section?.querySelector("[data-line-input]");
    const editor = section?.querySelector("[data-rich-document]");
    if (!line || !editor) return false;
    line.replaceChildren(document.createTextNode(text));
    editor.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: text }));
    return true;
  }, { title, text });
  assert.ok(changed, `「${title}」可以输入富文本正文`);
  await sleep(80);
  const previewed = await page.evaluate(({ title, text }) =>
    [...document.querySelectorAll(".sheet-sec")].some((section) =>
      section.querySelector(".sheet-sec-title-text")?.textContent?.trim() === title
      && section.textContent?.includes(text)
    ), { title, text });
  assert.ok(previewed, `「${title}」正文实时出现在预览`);
}

async function verifyLocale(locale) {
  await boot(fixtures[locale], locale);
  const labels = locale === "zh"
    ? {
        intent: "求职意向",
        structured: ["教育经历", "实习经历", "项目经历", "校园经历"],
        rich: ["荣誉奖项", "专业技能", "个人总结", "语言", "作品集"],
        custom: "我的产品项目",
      }
    : {
        intent: "Job target",
        structured: ["Education", "Internships", "Projects", "Campus experience"],
        rich: ["Awards", "Skills", "Summary", "Languages", "Portfolio"],
        custom: "My product projects",
      };

  await addPreset(labels.intent);
  assert.ok(await page.$("[data-mod-intent]"), `${labels.intent}保留定制字段表单`);

  for (const title of labels.structured) {
    await addPreset(title);
    const shape = await shapeOf(title);
    assert.equal(shape?.mode, "structured", `「${title}」使用结构化经历编辑器`);
    assert.equal(shape?.rich, 0, `空的「${title}」不会误显示普通富文本框`);
    assert.ok((shape?.add ?? 0) >= 1, `「${title}」可以新增结构化条目`);
  }
  const structuredCopy = locale === "zh"
    ? {
        "项目经历": ["项目名称", "所属团队", "项目时间"],
        "校园经历": ["组织或活动名称", "起止时间"],
      }
    : {
        Projects: ["Project", "Team", "Dates"],
        "Campus experience": ["Organization or activity", "Dates"],
      };
  for (const [title, wantedLabels] of Object.entries(structuredCopy)) {
    await page.evaluate((wanted) => {
      const section = [...document.querySelectorAll("[data-mod-title]")]
        .find((node) => node.getAttribute("data-mod-title") === wanted);
      section?.querySelector("[data-add]")?.click();
    }, title);
    await page.waitForFunction((wanted) => {
      const section = [...document.querySelectorAll("[data-mod-title]")]
        .find((node) => node.getAttribute("data-mod-title") === wanted);
      return !!section?.querySelector(".red-entry.is-open");
    }, { timeout: 5000 }, title);
    const fields = await page.evaluate((wanted) => {
      const section = [...document.querySelectorAll("[data-mod-title]")]
        .find((node) => node.getAttribute("data-mod-title") === wanted);
      return {
        labels: [...(section?.querySelectorAll(".red-cl") ?? [])].map((node) => node.textContent?.trim()),
        toolbar: section?.querySelectorAll(".red-entry-b .red-lt .red-ltb").length ?? 0,
      };
    }, title);
    for (const label of wantedLabels) assert.ok(fields.labels.includes(label), `「${title}」使用场景字段「${label}」`);
    assert.equal(fields.toolbar, 11, `「${title}」条目正文复用完整 LineEditor`);
  }

  for (const [index, title] of labels.rich.entries()) {
    await addPreset(title);
    const shape = await shapeOf(title);
    assert.deepEqual(
      shape,
      { mode: "rich-text", entries: 0, add: 0, toolbar: 11, rich: 1, bespokeExtras: 0 },
      `「${title}」只复用完整 LineEditor`
    );
    await writeRichText(title, `${locale === "zh" ? "内容" : "Content"} ${index + 1}`);
  }

  await addCustom(labels.custom);
  const customShape = await shapeOf(labels.custom);
  assert.deepEqual(
    customShape,
    { mode: "rich-text", entries: 0, add: 0, toolbar: 11, rich: 1, bespokeExtras: 0 },
    "自定义标题即使包含 project/项目，也不会被标题包含匹配劫持成条目表单"
  );
  await writeRichText(labels.custom, locale === "zh" ? "自定义模块正文" : "Custom module body");

  /* 浏览器草稿保存走的就是产品序列化通路；等节流写入后，从真实草稿做一次
     parse → serialize → parse，确保新增模块仍是 loose 富文本且中英文标题不串。 */
  const customBody = locale === "zh" ? "自定义模块正文" : "Custom module body";
  const richBodies = labels.rich.map((_, index) => `${locale === "zh" ? "内容" : "Content"} ${index + 1}`);
  const wantedTitles = [...labels.rich, labels.custom];
  const wantedBodies = [...richBodies, customBody];
  await page.waitForFunction(({ titles, bodies }) => {
    const prefix = "gr_resume_studio_draft_v1:";
    const drafts = Object.keys(localStorage)
      /* 真正的分域 key 同时含账号与文档 scope；排除旧全局 key 和仅账号 key。 */
      .filter((key) => key.startsWith(prefix) && key.slice(prefix.length).includes(":"))
      .map((key) => {
        try {
          const value = JSON.parse(localStorage.getItem(key) || "{}");
          return { key, text: typeof value.text === "string" ? value.text : "", at: Date.parse(value.at) || 0 };
        } catch {
          return { key, text: "", at: 0 };
        }
      })
      .sort((a, b) => b.at - a.at);
    const latest = drafts[0];
    return !!latest
      && titles.every((title) => latest.text.includes(`## ${title}`))
      && bodies.every((body) => latest.text.includes(body));
  }, { timeout: 5000 }, { titles: wantedTitles, bodies: wantedBodies });
  const roundTrip = await page.evaluate(async ({ rich, custom, bodies }) => {
    const prefix = "gr_resume_studio_draft_v1:";
    const drafts = Object.keys(localStorage)
      .filter((key) => key.startsWith(prefix) && key.slice(prefix.length).includes(":"))
      .map((key) => {
        try {
          const value = JSON.parse(localStorage.getItem(key) || "{}");
          return { key, text: typeof value.text === "string" ? value.text : "", at: Date.parse(value.at) || 0 };
        } catch {
          return { key, text: "", at: 0 };
        }
      })
      .sort((a, b) => b.at - a.at);
    const latest = drafts[0] ?? { key: "", text: "", at: 0 };
    const text = latest.text;
    const doc = await import("/src/lib/resume-doc.ts");
    const serializer = await import("/src/lib/resume-serialize.ts");
    const first = doc.parseResume(text);
    const serialized = serializer.serializeResume(first);
    const second = doc.parseResume(serialized);
    const wanted = [...rich, custom];
    return {
      draftKey: latest.key,
      draftAt: latest.at,
      text,
      serialized,
      stable: JSON.stringify(first) === JSON.stringify(second),
      modules: wanted.map((title, index) => {
        const matches = second.sections.filter((item) => item.title === title);
        const section = matches[0];
        return {
          title,
          expectedBody: bodies[index],
          matches: matches.length,
          richText: section?.richText === true,
          entries: section?.entries.length ?? -1,
          loose: section?.loose.join("\n") ?? "",
        };
      }),
    };
  }, { rich: labels.rich, custom: labels.custom, bodies: wantedBodies });
  assert.match(roundTrip.draftKey, /^gr_resume_studio_draft_v1:[^:]+:.+$/, `${locale} 读取的是账号+文档分域草稿`);
  assert.ok(roundTrip.draftAt > 0, `${locale} 分域草稿具有有效保存时间`);
  assert.ok(roundTrip.text, `${locale} 草稿已通过真实保存通路写入`);
  assert.ok(
    roundTrip.stable,
    `${locale} 新增模块 parse/serialize 往返稳定\n原稿：\n${roundTrip.text}\n重写：\n${roundTrip.serialized}`,
  );
  for (const module of roundTrip.modules) {
    assert.equal(module.matches, 1, `「${module.title}」往返后仍是独立且唯一的模块`);
    assert.ok(module.richText, `「${module.title}」往返后保留显式富文本身份`);
    assert.equal(module.entries, 0, `「${module.title}」往返后仍是富文本模块`);
    assert.equal(module.loose, module.expectedBody, `「${module.title}」往返后正文逐字保留`);
    assert.ok(roundTrip.serialized.includes(`## ${module.title}\n${module.expectedBody}`), `「${module.title}」序列化边界明确`);
  }
}

async function verifyUndatedProject() {
  await boot([fixtures.zh, "", "项目经历", "星图工具", "- 个人项目：持续维护开源工具。"].join("\n"), "zh");
  const section = '[data-mod-title="项目经历"]';
  const head = section + ' input[data-cell$=":head"]';
  const role = section + ' input[data-cell$=":role"]';
  await page.waitForSelector(section + " .red-entry");
  if (await page.$(section + " .red-entry:not(.is-open) [data-enttoggle]"))
    await (await page.$(section + " .red-entry:not(.is-open) [data-enttoggle]")).click();
  await page.waitForSelector(head, { visible: true });
  assert.equal(await page.$eval(head, el => el.value), "星图工具", "旧项目恢复名称字段");
  assert.equal(await page.$$eval(section + ' [data-line-input]', nodes => nodes.map(el => el.textContent).join("\n")), "个人项目：持续维护开源工具。", "描述不丢字，也不重复名称");
  await page.click(role);
  await page.type(role, "产品负责人");
  await page.waitForFunction(() => Object.keys(localStorage)
    .filter(key => key.startsWith("gr_resume_studio_draft_v1:"))
    .some(key => JSON.parse(localStorage.getItem(key) || "{}").text?.includes("星图工具｜产品负责人")), { timeout: 5000 });
  await page.reload({ waitUntil: "networkidle2" });
  await page.waitForSelector(".studio-home, .red .red-sec", { timeout: 15000 });
  if (await page.$(".studio-home")) await (await page.$(".rshome-card.is-base .rshome-card-open")).click();
  await page.waitForSelector(section + " .red-entry");
  if (await page.$(section + " .red-entry:not(.is-open) [data-enttoggle]"))
    await (await page.$(section + " .red-entry:not(.is-open) [data-enttoggle]")).click();
  await page.waitForSelector(head, { visible: true });
  assert.equal(await page.$eval(role, el => el.value), "产品负责人", "未填日期也能保存、刷新并恢复角色字段");
  assert.equal((await shapeOf("项目经历")).entries, 1, "刷新后仍只有一个完整项目条目");
  await page.setViewport({ width: 390, height: 844 });
  await page.waitForFunction(selector => {
    const el = document.querySelector(selector);
    return el && el.getBoundingClientRect().width > 0;
  }, {}, head);
  const geometry = await page.$eval(head, el => {
    const rect = el.getBoundingClientRect();
    return { width: rect.width, right: rect.right, viewport: innerWidth };
  });
  assert.ok(geometry.width > 150 && geometry.right <= geometry.viewport, "窄屏项目字段可编辑且未横向溢出");
  await page.setViewport({ width: 1500, height: 980 });
}

try {
  await verifyLocale("zh");
  await verifyLocale("en");
  await verifyUndatedProject();

  const legacy = [
    fixtures.zh,
    "",
    "其他",
    "语言能力：英语（专业工作水平）",
    "证书/执照：PMP",
    "活动项目：校友导师",
    "兴趣爱好：长跑",
    "技能：SQL、Python",
  ].join("\n");
  await boot(legacy, "zh");
  const legacyShape = await shapeOf("其他");
  assert.deepEqual(
    legacyShape,
    { mode: "rich-text", entries: 0, add: 0, toolbar: 11, rich: 1, bespokeExtras: 0 },
    "旧版“其他”不再显示预设按钮或标签/描述卡"
  );
  const legacyLines = await page.$$eval('[data-mod-title="其他"] [data-line-input]', (nodes) =>
    nodes.map((node) => node.getAttribute("data-markdown-source"))
  );
  assert.deepEqual(legacyLines, [
    "语言能力：英语（专业工作水平）",
    "证书/执照：PMP",
    "活动项目：校友导师",
    "兴趣爱好：长跑",
    "技能：SQL、Python",
  ], "旧标签/描述数据逐字展平进入 LineEditor");

  /* 标题白名单与解析器必须认识菜单真实提供的中英文实习/校园标题。 */
  const headingRoundTrip = await page.evaluate(async () => {
    const headings = await import("/src/lib/resume-headings.ts");
    const doc = await import("/src/lib/resume-doc.ts");
    const serializer = await import("/src/lib/resume-serialize.ts");
    const text = [
      "Alex Lin",
      "alex@example.test",
      "",
      "Internships",
      "Lattice Works｜Intern｜Apr 2023 - Jun 2023",
      "- Built a launch plan.",
      "",
      "Campus experience",
      "Student Union｜Chair｜Sep 2021 - Jun 2022",
      "- Led a student programme.",
    ].join("\n");
    const first = doc.parseResume(text);
    const second = doc.parseResume(serializer.serializeResume(first));
    return {
      known: ["校园经历", "Campus experience", "Internships"].map(headings.isKnownResumeHeading),
      titles: second.sections.map((section) => section.title),
      stable: JSON.stringify(first) === JSON.stringify(second),
    };
  });
  assert.deepEqual(headingRoundTrip.known, [true, true, true]);
  assert.deepEqual(headingRoundTrip.titles, ["Internships", "Campus experience"]);
  assert.ok(headingRoundTrip.stable, "实习/校园中英文标题解析往返稳定");

  console.log("check-editor-generic-modules: PASS（新增模块分流、完整富文本、旧数据展平及中英文往返）");
} finally {
  await page.close();
  if (context) await context.close();
  browser.disconnect();
}
