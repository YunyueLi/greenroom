#!/usr/bin/env node
/* ============================================================================
   主档纯文本的往返验收
   ----------------------------------------------------------------------------
   基本信息那批格子（性别、政治面貌、民族、籍贯、期望薪资……）不另开一份结构化
   存储，它们本来就是简历正文，写在主档里，读的时候再拆成一格一格。
   这份验收守的就是那条契约：

   一、每一格填任意值，走一遍「表单 → 主档文本 → 解析 → 表单」，值一字不差回来。
   二、序列化幂等：写出来的文本再解析再写一遍，与第一遍完全相同。
   三、不吃字：原文里每一行非空内容，在往返之后仍然找得到。
   四、老简历回归：现有的解析行为不能被这次改动碰坏。其中单独一条——
       **小节标题末尾带冒号时仍要被认出来**。判「句中有冒号的行不是小节标题」
       这条新规则是为了「性别：男」，但「创业与项目：」这种带冒号的标题写法在
       中文简历里是常见的，摘掉行尾的冒号再判才对。这一条不能只靠推理，要跑。

   跑法：先起开发服务器（localhost:5347），再 node scripts/check-resume-roundtrip.mjs
   模块从页内 import，走的就是 Vite 现编的那份源码，不另做一套编译。
   ============================================================================ */

import { createRequire } from "node:module";
import { pathToFileURL, fileURLToPath } from "node:url";
import { join, dirname } from "node:path";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const req = createRequire(join(ROOT, "app-v2", "package.json"));
const puppeteer = (await import(pathToFileURL(req.resolve("puppeteer-core")).href)).default;
const BASE = process.env.GR_BASE || "http://localhost:5347";

const sleepMs = (ms) => new Promise((r) => setTimeout(r, ms));
const fails = [];
const ok = (cond, msg, extra = "") => {
  console.log((cond ? "  ✓ " : "  ✗ ") + msg + (extra ? `　${extra}` : ""));
  if (!cond) fails.push(msg);
};

let browser, own = false;
try {
  browser = await puppeteer.connect({ browserURL: process.env.GR_CDP ?? "http://127.0.0.1:9222", defaultViewport: null });
} catch {
  browser = await puppeteer.launch({
    executablePath: process.env.CHROME_PATH || req.resolve("puppeteer-core") /* 占位，下面会报错提示 */,
    headless: "new",
  });
  own = true;
}
/* 自己开一个隔离的浏览上下文，不共用常驻浏览器的默认存储。
   这个仓库同时有好几个会话在跑卡口脚本，全都连同一个无头浏览器、全都往
   localStorage 里塞夹具——共用默认上下文时，别人的一次写入或清空会把这边刚铺好的
   工作区抹掉，于是这份验收变成看运气。隔离之后每一轮自己一份存储，互不打扰。 */
const ctx = (await browser.createBrowserContext?.()) ?? null;
const page = await (ctx ?? browser).newPage();
/* 设备像素对齐必须在确定的可见视口里验。连接常驻 Chrome 时，新页可能继承被最小化
   窗口的 0 高度；那种页面仍能读到 computed style，却没有可测的真实线段。 */
await page.setViewport({ width: 1600, height: 1000, deviceScaleFactor: 2 });
page.on("pageerror", (e) => fails.push("页面报错：" + e.message));
await page.goto(BASE + "/icon.svg", { waitUntil: "load" });
await page.evaluate(() => {
  const uid = "resume-roundtrip-check-user";
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const payload = btoa(JSON.stringify({ sub: uid, email: "resume-roundtrip@example.test", exp, aal: "aal2" }))
    .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
  localStorage.setItem("gr_session", JSON.stringify({ access_token: `e30.${payload}.test`, user_id: uid, email: "resume-roundtrip@example.test", expires_at: exp }));
  localStorage.setItem("gr_owner", JSON.stringify({ uid, hydrated: true }));
  localStorage.setItem("gr_ai", "0");
  localStorage.setItem("gr_studio_view", "edit");
});
await page.goto(BASE + "/app/studio", { waitUntil: "networkidle2" });

async function enterResumeFromHome() {
  await page.waitForSelector(".studio-home, .rs-modebar", { timeout: 15000 });
  if (await page.$(".studio-home")) {
    const open = await page.$(".rshome-card.is-base .rshome-card-open");
    if (!open) throw new Error("简历首页没有可进入的基础版");
    await open.click();
  }
  await page.waitForSelector(".rs-modebar", { timeout: 15000 });
}

/** 在页内跑一段，模块由 Vite 现编 */
const run = (fn, arg) =>
  page.evaluate(async (a) => {
    const doc = await import("/src/lib/resume-doc.ts");
    const ser = await import("/src/lib/resume-serialize.ts");
    const fld = await import("/src/lib/resume-fields.ts");
    // eslint-disable-next-line no-eval
    return (0, eval)("(" + a.src + ")")({ doc, ser, fld }, a.arg);
  }, { src: fn.toString(), arg });

/* ---- 一、每一格都要能原样回来 ------------------------------------------------ */
console.log("\n一、每一格填上值，往返之后一字不差");

const SAMPLE = {
  gender: "男",
  age: "28",
  birth: "1998.03",
  political: "中共党员",
  ethnicity: "汉族",
  origin: "浙江杭州",
  marital: "未婚",
  height: "178cm",
  weight: "70kg",
  zodiac: "双鱼座",
  mbti: "INTJ",
  role: "产品经理",
  city: "杭州",
  salary: "25-35K",
  status: "在职，看机会",
};

const r1 = await run(({ doc, ser, fld }, sample) => {
  const base = doc.parseResume("林一帆\n产品经理　hangzhou@example.com　138-0000-0000\n\n工作经历\n星澜科技｜2023.04 至今\n- 带过一条推荐策略线\n");
  const fields = {};
  for (const [k, v] of Object.entries(sample)) fields[k] = { value: v };
  const withFields = fld.writeFields(base, fields, "zh");
  const text = ser.serializeResume(withFields);
  const back = fld.readFields(doc.parseResume(text));
  const got = {};
  for (const k of Object.keys(sample)) got[k] = back[k]?.value ?? "";
  return { text, got };
}, SAMPLE);

for (const [k, v] of Object.entries(SAMPLE)) {
  ok(r1.got[k] === v, `${k} 原样回来`, r1.got[k] === v ? "" : `写进去「${v}」，读回来「${r1.got[k]}」`);
}
ok(/基本信息/.test(r1.text) && /求职意向/.test(r1.text), "两个小节都写进了主档");
ok(/政治面貌：中共党员/.test(r1.text), "主档里就是印在纸上的那句写法");

/* ---- 一点五、旧联系方式无损映射 -------------------------------------------- */
console.log("\n一点五、旧的自由联系方式映到固定格，认不出的内容原样保留");

const CONTACTS = [
  "产品经理",
  "城市：杭州",
  "邮箱：linyifan@example.com",
  "+86 138 0000 0000",
  "https://linyifan.example.com",
  "微信：lin-yifan",
];
const CONTACTS_WITH_DUPLICATE = [...CONTACTS, "备用电话：010-0000-0000"];

const r1b = await run(({ doc, ser, fld }, { source, withDuplicate }) => {
  const text = `林一帆\n${source.join("　")}\n\n工作经历\n星澜科技｜2023.04 至今\n- 上线过一套校验工具\n`;
  const parsed = doc.parseResume(text);
  const fields = fld.readContactFields(parsed.contacts);
  const untouched = fld.writeContactFields(parsed.contacts, fields);
  const roundtrip = doc.parseResume(ser.serializeResume({ ...parsed, contacts: untouched })).contacts;
  /* 旧解析器的抬头契约最多六项；重复类型的无损迁移直接对已经存在的 contacts 数组验。 */
  const duplicateFields = fld.readContactFields(withDuplicate);
  const duplicateUntouched = fld.writeContactFields(withDuplicate, duplicateFields);
  const duplicateChanged = fld.writeContactFields(withDuplicate, { ...duplicateFields, email: "yifan.lin@example.com" });
  const customCityContacts = fld.writeContactFields(parsed.contacts, { ...fields, city: "上市啊是" });
  const customCityRoundtrip = fld.readContactFields(customCityContacts);
  return { fields, untouched, roundtrip, duplicateFields, duplicateUntouched, duplicateChanged, customCityContacts, customCityRoundtrip };
}, { source: CONTACTS, withDuplicate: CONTACTS_WITH_DUPLICATE });

ok(r1b.fields.phone === "+86 138 0000 0000", "电话进入固定格", r1b.fields.phone);
ok(r1b.fields.email === "linyifan@example.com", "邮箱进入固定格", r1b.fields.email);
ok(r1b.fields.city === "杭州", "城市进入固定格", r1b.fields.city);
ok(r1b.fields.site === "https://linyifan.example.com", "网站进入固定格", r1b.fields.site);
ok(
  r1b.fields.other.join("｜") === "产品经理｜微信：lin-yifan",
  "无法归类的旧内容都进兜底",
  r1b.fields.other.join("｜")
);
ok(JSON.stringify(r1b.untouched) === JSON.stringify(CONTACTS), "只做一次结构化读取，原数组逐字逐项不变");
ok(JSON.stringify(r1b.roundtrip) === JSON.stringify(CONTACTS), "导入再导出一次，旧联系方式逐字逐项回来");
ok(
  r1b.duplicateFields.other.includes("备用电话：010-0000-0000"),
  "同类重复项进入兜底",
  r1b.duplicateFields.other.join("｜")
);
ok(JSON.stringify(r1b.duplicateUntouched) === JSON.stringify(CONTACTS_WITH_DUPLICATE), "已有联系方式数组超过六项也逐字逐项不变");
ok(
  ["产品经理", "微信：lin-yifan", "备用电话：010-0000-0000"].every((x) => r1b.duplicateChanged.includes(x)),
  "只改邮箱时，兜底里的旧内容一个字不动"
);
ok(
  r1b.customCityContacts.some((item) => /^(?:现居城市|城市)：上市啊是$/.test(item)),
  "无法从裸值识别的新城市会带规范标签写回",
  r1b.customCityContacts.join("｜")
);
ok(r1b.customCityRoundtrip.city === "上市啊是", "自定义城市再次解析仍回到城市字段");

const r1bMailto = await run(({ fld }) => {
  const plain = fld.readContactFields(["[工作邮箱](mailto:linyifan@example.test?subject=Resume%20follow-up)"]);
  const labelled = fld.readContactFields(["邮箱：[工作邮箱](mailto:linyifan@example.test?subject=Resume%20follow-up)"]);
  const conservative = fld.readContactFields(["[工作邮箱](mailto:linyifan@example.test)（仅工作日）"]);
  const preserved = fld.writeContactFields(
    ["[工作邮箱](mailto:linyifan@example.test?subject=Resume%20follow-up)"],
    plain
  );
  return { plain, labelled, conservative, preserved };
});
ok(r1bMailto.plain.email === "linyifan@example.test", "带参数 Markdown mailto 回填邮箱字段");
ok(r1bMailto.labelled.email === "linyifan@example.test", "带标签的参数化 mailto 也回填邮箱字段");
ok(
  r1bMailto.conservative.email === "" && r1bMailto.conservative.other.length === 1,
  "mailto 后带说明文字时保守留在其他联系方式，不吞字"
);
ok(
  r1bMailto.preserved[0] === "[工作邮箱](mailto:linyifan@example.test?subject=Resume%20follow-up)",
  "只读取参数化 mailto 不改写原联系方式"
);

const r1bEmptyName = await run(({ doc, ser, fld }) => {
  const cases = [
    { contacts: ["上海市"], city: "上海市" },
    { contacts: ["现居城市：同步验收"], city: "同步验收" },
    { contacts: ["Remote"], city: "Remote" },
  ];
  return cases.map((sample) => {
    const text = ser.serializeResume({ name: "", contacts: sample.contacts, sections: [] });
    const parsed = doc.parseResume(text);
    return { expected: sample.city, name: parsed.name, city: fld.readContactFields(parsed.contacts).city };
  });
});
for (const sample of r1bEmptyName) {
  ok(sample.name === "", `无姓名稿不会把「${sample.expected}」晋升成姓名`, sample.name);
  ok(sample.city === sample.expected, `城市「${sample.expected}」保存后仍在城市格`, sample.city);
}

console.log("\n一点六、性别不再落进联系方式，抬头超过六项也不丢字");
const r1c = await run(({ doc, fld }) => {
  const parsed = doc.parseResume(
    "汤骜\n算法工程师　男　北京　tangao@example.com　138-0000-0000　https://tangao.dev　微信：tangao\n\n工作经历\n星海科技｜2024.01 至今\n- 搭建评测系统\n"
  );
  const fields = fld.readFields(parsed);
  const contacts = fld.readContactFields(parsed.contacts);
  return {
    contacts: parsed.contacts,
    gender: fields.gender?.value ?? "",
    other: contacts.other,
  };
});
ok(r1c.gender === "男", "抬头里的性别进入基本信息", r1c.gender);
ok(!r1c.other.includes("男"), "性别不再出现在“其他联系方式”", r1c.other.join("｜"));
ok(r1c.contacts.includes("tangao@example.com") && r1c.contacts.includes("微信：tangao"), "第七项之后的抬头内容仍完整保留");

console.log("\n一点七、常见英文多词标题能切出独立小节");
const r1d = await run(({ doc }) => {
  const parsed = doc.parseResume(
    "Tang Ao\nBeijing　tangao@example.com\n\nProfessional Summary\nAgent systems engineer\n\nWork Experience\nStellar AI | Jan 2024 - Present\n- Built an evaluation harness\n\nProject Experience\nGreenroom | Mar 2025 - Present\n- Shipped the interview copilot\n\nSelf-Assessment\nCalm under pressure\n"
  );
  return parsed.sections.map((s) => ({ title: s.title, content: JSON.stringify(s) }));
});
ok(r1d.some((s) => s.title === "Professional Summary"), "Professional Summary 独立成节");
ok(r1d.some((s) => s.title === "Project Experience" && /Greenroom/.test(s.content)), "Project Experience 不再挂进上一段工作");
ok(r1d.some((s) => s.title === "Self-Assessment"), "Self-Assessment 独立成节");

console.log("\n一点八、全大写英文姓名与全大写模块标题不串位");
const r1e = await run(({ doc }) => {
  const named = doc.parseResume(
    "NICHOLAS CHANG\n(+86) 138 0000 0000 | nicholas@example.com\n\nPROFESSIONAL EXPERIENCE\nStellar Games | Aug 2022 - Present\n- Built a global publishing workflow\n"
  );
  const labelled = doc.parseResume(
    "RESUME\nnicholas@example.com\n\nPROFESSIONAL EXPERIENCE\nStellar Games | Aug 2022 - Present\n- Built a global publishing workflow\n"
  );
  return {
    name: named.name,
    titles: named.sections.map((section) => section.title),
    labelledName: labelled.name,
  };
});
ok(r1e.name === "NICHOLAS CHANG", "全大写英文姓名在联系方式前仍被识别", r1e.name);
ok(r1e.titles.includes("PROFESSIONAL EXPERIENCE"), "全大写模块标题仍独立成节", r1e.titles.join(" / "));
ok(r1e.labelledName === "", "RESUME 文档标签不会冒充姓名", r1e.labelledName);

console.log("\n一点九、PDF 装饰点与真实业务标题不串进联系方式");
const r1f = await run(({ doc, ser }) => {
  const parsed = doc.parseResume(
    "NICHOLAS CHANG\nnicholas@example.com\n.\n\n过往经验\n星澜科技 | Aug 2022 - Present\n- Built a publishing workflow\n\n项目总览\nGlobal Launch | Jan 2024 - Present\n1. Shipped the launch plan\n"
  );
  const reparsed = doc.parseResume(ser.serializeResume(parsed));
  return {
    contacts: parsed.contacts.length,
    titles: parsed.sections.map((section) => section.title),
    stable: ser.serializeResume(parsed) === ser.serializeResume(reparsed),
  };
});
ok(r1f.contacts === 1, "单独装饰点不会进入联系方式", String(r1f.contacts));
ok(r1f.titles.includes("过往经验") && r1f.titles.includes("项目总览"), "过往经验与项目总览独立成节", r1f.titles.join(" / "));
ok(r1f.stable, "带装饰点的英文抬头保存后结构稳定");

console.log("\n一点十、抬头与无标题正文之间的空行边界不会漂移");
const r1g = await run(({ doc, ser }) => {
  const source = [
    "Lin Yifan",
    "Product Manager　lin@example.com　+86 138 0000 0000",
    "",
    "Globalization Operation",
    "Built cross-market launch playbooks",
    "",
    "Work Experience",
    "Stellar Games | Aug 2022 - Present",
    "- Shipped a global publishing workflow",
  ].join("\n");
  const once = doc.parseResume(source);
  const twice = doc.parseResume(ser.serializeResume(once));
  const firstLoose = twice.sections.find((section) => !section.title)?.loose ?? [];
  return {
    contactsOnce: once.contacts,
    contactsTwice: twice.contacts,
    firstLoose,
    stable: ser.serializeResume(once) === ser.serializeResume(twice),
  };
});
ok(
  JSON.stringify(r1g.contactsOnce) === JSON.stringify(r1g.contactsTwice),
  "联系方式保存后不吸入正文第一行",
  r1g.contactsTwice.join("｜")
);
ok(r1g.firstLoose[0] === "Globalization Operation", "无标题正文第一行仍留在正文", r1g.firstLoose.join(" / "));
ok(r1g.stable, "抬头后接无标题正文时序列化仍幂等");

/* ---- 二、幂等 --------------------------------------------------------------- */
console.log("\n二、序列化幂等：再跑一遍不该有任何变化");

const CASES = [
  ["带全部格子", r1.text],
  ["示例简历", "林一帆\n产品经理　hangzhou@example.com\n\n工作经历\n星澜科技｜产品经理｜2023.04 至今\n- 带过一条推荐策略线，点击率做上去了 12%\n\n教育经历\n远屿大学｜2016—2020\n"],
  ["只有一格", "林一帆\n\n基本信息\n政治面貌：中共党员\n\n工作经历\n星澜科技｜2023.04 至今\n- 上线过两个系统\n"],
  ["格子里混着认不出的行", "林一帆\n\n基本信息\n性别：男　民族：汉族\n五年产品经验，主导过三条业务线\n\n工作经历\n星澜科技｜2023.04 至今\n- 上线过两个系统\n"],
  ["值里带全角空格", "林一帆\n\n基本信息\n籍贯：浙江　杭州\n\n工作经历\n星澜科技｜2023.04 至今\n- 上线过两个系统\n"],
  ["四格细分字段", "林一帆\n\n工作经历\n星澜科技｜产品经理｜增长组｜杭州｜2023.04 至今\n- 上线过两个系统\n"],
  ["跳格（只有名称和城市）", "林一帆\n\n工作经历\n星澜科技｜｜｜杭州｜2023.04 至今\n- 上线过两个系统\n"],
  ["子条目", "林一帆\n\n工作经历\n星澜科技｜2021.03 至今\n  产品经理｜2023.04 至今\n- 带过推荐策略线\n  产品专员｜2021.03—2023.03\n- 做过用户调研\n"],
  ["英文简历", "Lin Yifan\nProduct Manager　lin@example.com\n\nJob target\nTarget role：Product Manager　Expected salary：25-35K\n\nExperience\nStellar Tech｜Apr 2023 - Present\n- Shipped two systems\n"],
  /* 行格式：编号、缩进、对齐、不带记号，各一条，外加一条四样叠在一起的 */
  ["编号列表", "林一帆\n\n工作经历\n星澜科技｜2023.04 至今\n1. 拉通了投放口径\n2. 上线过两个系统\n3. 带过一条推荐策略线\n"],
  ["缩进的要点", "林一帆\n\n工作经历\n星澜科技｜2023.04 至今\n- 上线过两个系统\n  - 其中一个覆盖三千万日活\n    - 排队峰值扛住了八千\n"],
  ["对齐", "林一帆\n\n个人总结\n[c] 五年产品经验\n[r] 主导过三条业务线\n"],
  ["不带记号的续行", "林一帆\n\n工作经历\n星澜科技｜2023.04 至今\n- 带过一条推荐策略线\n  [+] Ran the recommendation strategy line\n"],
  ["四样叠在一起", "林一帆\n\n工作经历\n星澜科技｜2023.04 至今\n  1. [c] 第一条\n  2. [r] 第二条\n- 平的那一条\n"],
];

const r2 = await run(({ doc, ser }, cases) =>
  cases.map(([name, text]) => {
    const once = ser.serializeResume(doc.parseResume(text));
    const twice = ser.serializeResume(doc.parseResume(once));
    return { name, same: once === twice, once, twice };
  }), CASES);

for (const c of r2) ok(c.same, `幂等：${c.name}`, c.same ? "" : "第二遍变了");

/* ---- 三、不吃字 -------------------------------------------------------------- */
console.log("\n三、不吃字：原文每一行非空内容往返之后仍在");

const r3 = await run(({ doc, ser }, cases) =>
  cases.map(([name, text]) => {
    const out = ser.serializeResume(doc.parseResume(text));
    const flat = out.replace(/[\s　｜|:：-]/g, "");
    const lost = text
      .split("\n")
      .map((l) => l.replace(/^\s*[-•·*]\s*/, "").trim())
      .filter(Boolean)
      .filter((l) => !flat.includes(l.replace(/[\s　｜|:：-]/g, "")));
    return { name, lost };
  }), CASES);

for (const c of r3) ok(c.lost.length === 0, `不吃字：${c.name}`, c.lost.length ? "丢了 " + c.lost.join(" / ") : "");

/* ---- 四、老简历回归 ---------------------------------------------------------- */
console.log("\n四、解析器回归");

const r4 = await run(({ doc }) => {
  const titles = (t) => doc.parseResume(t).sections.map((s) => s.title);
  return {
    /* 这一条是这次改动单独要验的：小节标题末尾带冒号仍要认得出来。
       词表里的标题（工作经历：）走 isHead，词表外的（创业与项目：）走兜底那条。 */
    colonHeadInList: titles("林一帆\n\n工作经历：\n星澜科技｜2023.04 至今\n- 上线过两个系统\n"),
    colonHeadCustom: titles("林一帆\n\n创业与项目：\n星澜科技｜2023.04 至今\n- 上线过两个系统\n"),
    colonHeadEn: titles("Lin Yifan\n\nEXPERIENCE:\nStellar｜Apr 2023 - Present\n- Shipped two systems\n"),
    /* 反过来：句中带冒号的一格不该被当成小节标题 */
    fieldNotHead: titles("林一帆\n\n基本信息\n性别：男\n星澜科技｜2023.04 至今\n- 上线过两个系统\n"),
    /* 词表外的模块名（不带冒号）照旧要认出来 */
    plainCustom: titles("林一帆\n\n创业与项目\n星澜科技｜2023.04 至今\n- 上线过两个系统\n"),
    /* 要点不该被当成小节标题 */
    bulletNotHead: titles("林一帆\n\n工作经历\n星澜科技｜2023.04 至今\n- 上线过两个系统\n远屿资本｜2020—2023\n- 做过一轮尽调\n"),
  };
});

ok(r4.colonHeadInList.includes("工作经历"), "标题带冒号：词表内「工作经历：」仍是小节", r4.colonHeadInList.join(" / "));
ok(r4.colonHeadCustom.includes("创业与项目"), "标题带冒号：词表外「创业与项目：」仍是小节", r4.colonHeadCustom.join(" / "));
ok(r4.colonHeadEn.includes("EXPERIENCE"), "标题带冒号：英文「EXPERIENCE:」仍是小节", r4.colonHeadEn.join(" / "));
ok(!r4.fieldNotHead.includes("性别：男"), "「性别：男」没有被当成小节标题", r4.fieldNotHead.join(" / "));
ok(r4.plainCustom.includes("创业与项目"), "词表外的模块名照旧认得出", r4.plainCustom.join(" / "));
ok(r4.bulletNotHead.length === 1, "要点没有被切成小节", r4.bulletNotHead.join(" / "));

/* ---- 五、空值不落盘 ---------------------------------------------------------- */
console.log("\n五、没填的格子不进主档，也不在纸上占位");

const r5 = await run(({ doc, ser, fld }) => {
  const base = doc.parseResume("林一帆\n\n工作经历\n星澜科技｜2023.04 至今\n- 上线过两个系统\n");
  const empties = {};
  for (const d of fld.FIELD_DEFS) empties[d.key] = { value: "" };
  const a = ser.serializeResume(fld.writeFields(base, empties, "zh"));
  /* 填一格再清掉，小节应当整个消失 */
  const one = fld.writeFields(base, { gender: { value: "男" } }, "zh");
  const cleared = fld.writeFields(one, { gender: { value: "" } }, "zh");
  return { allEmpty: a, clearedTitles: cleared.sections.map((s) => s.title), base: ser.serializeResume(base) };
});

ok(r5.allEmpty === r5.base, "十五格全空，主档与原文完全相同");
ok(!r5.clearedTitles.includes("基本信息"), "填一格再清空，那个小节整个撤掉", r5.clearedTitles.join(" / "));

/* ---- 六、条目显隐 -------------------------------------------------------------
   「这一版不投这一段」的底线是：藏的是纸上那一段，不是这个人做过的事。
   主档正文必须一个字不动——找岗位、判匹配、抽经历、模拟面试读的还是完整那一份。 */
console.log("\n六、条目显隐");

const r6 = await run(({ doc, ser }) => {
  const text = "林一帆\n\n工作经历\n星澜科技｜2023.04 至今\n- 上线过两个系统\n远屿资本｜2020—2023\n- 做过一轮尽调\n\n社团经历\n登山社｜2018—2020\n- 组织过十次活动\n";
  const d = doc.parseResume(text);
  const all = d.sections.flatMap((s) => s.entries.map((e) => doc.entryKey(e)));
  const one = new Set([all[0]]);
  const club = new Set(d.sections[1].entries.map((e) => doc.entryKey(e)));
  const v1 = doc.visibleDoc(d, one);
  const v2 = doc.visibleDoc(d, club);
  return {
    keys: all,
    unique: new Set(all).size === all.length,
    textUnchanged: ser.serializeResume(doc.visibleDoc(d, one)) !== ser.serializeResume(d),
    masterIntact: ser.serializeResume(d) === ser.serializeResume(doc.parseResume(text)),
    afterHideOne: v1.sections.map((s) => s.title + ":" + s.entries.length),
    afterHideSection: v2.sections.map((s) => s.title),
    /* 拖动排序不该让指纹变：换个顺序再算一遍 */
    stableAcrossReorder: (() => {
      const swapped = { ...d, sections: d.sections.map((s) => ({ ...s, entries: [...s.entries].reverse() })) };
      const k2 = swapped.sections.flatMap((s) => s.entries.map((e) => doc.entryKey(e)));
      return [...k2].sort().join() === [...all].sort().join();
    })(),
    /* 改要点不该让指纹变 */
    stableAcrossBulletEdit: (() => {
      const e = d.sections[0].entries[0];
      return doc.entryKey(e) === doc.entryKey({ ...e, bullets: ["改过的要点"] });
    })(),
  };
});

ok(r6.unique, "同一份简历里每条经历的指纹互不相同", r6.keys.join(" "));
ok(r6.stableAcrossReorder, "拖动排序之后指纹不变");
ok(r6.masterIntact, "主档正文不因为算指纹而改变");
ok(r6.afterHideOne.join() === "工作经历:1,社团经历:1", "藏一条只少一条", r6.afterHideOne.join(" "));
ok(!r6.afterHideSection.includes("社团经历"), "整块都藏了，模块标题也不出现", r6.afterHideSection.join(" "));

/* 纸上真的少了那一段，而工作区里的主档文本没动 */
const r6b = await page.evaluate(async () => {
  const text = "林一帆\n\n工作经历\n星澜科技｜2023.04 至今\n- 上线过两个系统\n远屿资本｜2020—2023\n- 做过一轮尽调\n";
  localStorage.setItem("gr_workspace", JSON.stringify({
    v: 2, savedAt: new Date().toISOString(), opportunities: [], stories: [], bullets: {},
    resumeText: text, touched: true,
  }));
  /* 工作室现在先落简历资产首页；种同文草稿才会进入真实编辑纸面。若只清草稿，
     `.sheet-entry-n` 量到的是首页 14 张模板缩略图，不是用户正在编辑的简历。 */
  localStorage.setItem(
    "gr_resume_studio_draft_v1:resume-roundtrip-check-user",
    JSON.stringify({ text, at: new Date().toISOString(), blank: false })
  );
  return true;
});
await page.goto(BASE + "/app/studio", { waitUntil: "networkidle2" });
await enterResumeFromHome();
/* 从用户真实可见的“这一版不收录”按钮操作。页内动态 import 在 Vite 测试环境下
   可能形成另一份 HMR 模块实例：localStorage 会变，但 React 订阅不到它，测到的是
   测试注入方式而非产品行为。 */
const r6click = await page.evaluate(() => {
  const entry = [...document.querySelectorAll(".red-entry")].find(
    (node) => node.querySelector(".red-sum-n")?.textContent?.trim() === "星澜科技"
  );
  const button = entry?.querySelector('button[aria-label="这一版不收录"]');
  if (!(button instanceof HTMLButtonElement)) return false;
  button.click();
  return true;
});
ok(r6click, "用户可以从编辑器隐藏这一段");
await sleepMs(1200);
const r6c = await page.evaluate(async () => {
  /* ResumeSheet 同时画自然高度量稿与分页稿；只量用户看到的分页稿，避免同一条经历
     因测量副本被重复计数。 */
  const names = [...document.querySelectorAll(".studio-edit-prev .sheet-stack .sheet-entry-n")].map((e) => e.textContent);
  const doc = await import("/src/lib/resume-doc.ts");
  const store = await import("/src/data/store.ts");
  const ws = JSON.parse(localStorage.getItem("gr_workspace") || "{}");
  const master = store.currentResumeText(ws);
  const active = store.activeResumeSet(ws);
  const styleKey = store.resumeDocumentSheetKey(active?.id);
  const entries = doc.parseResume(master).sections.flatMap((section) => section.entries);
  return {
    names,
    master,
    hiddenEntries: ws.hiddenEntries?.[styleKey] ?? [],
    keys: entries.map((entry) => [entry.head, doc.entryKey(entry)]),
  };
});
ok(
  !r6c.names.includes("星澜科技"),
  "藏起来的那一段没有出现在纸上",
  `${r6c.names.join(" ")} ｜ ${JSON.stringify(r6c.hiddenEntries)} ｜ ${JSON.stringify(r6c.keys)}`
);
ok(r6c.names.includes("远屿资本"), "没藏的那一段照常在纸上");
ok(/星澜科技/.test(r6c.master || ""), "主档正文里那一段仍然一字未动");

/* ---- 七、存成图片 ------------------------------------------------------------
   中文 webfont 是 101 个按字符区间切开的 woff2 分片，toPng 要把它们内联进 SVG，
   这一步真有可能出洞——出洞的表现是汉字缺一半或整片空白。这里量墨迹像素：
   一份有内容的简历画出来必须有足够多的深色像素。

   尺寸不写死 794×1123：纸张现在有 A4 和 Letter 两种（PAPERS 表），写死数字的断言
   在换纸之后只会告诉你「不是 794」，不会告诉你「是不是那张纸」。所以期望值从
   paperPx() 现算，另外换成 Letter 再量一遍——那一档改的是屏幕裁剪、外层高度、
   打印 @page 三处，任何一处没跟上，导出的图就不是他选的那张纸。

   墨迹那条门槛按红通道 < 160 数，五档纸色最深的一档是 #f5f6f6（红 245），
   九档纹理是近白的正片叠底，都落不进这个区间，所以换纸色换纹理不会把这条门槛
   算虚——这一点下面单独验一次，不靠推理。 */
console.log("\n七、存成图片");

/* 先铺一份内容完整的简历：墨迹太少时下面那条门槛就没有意义了 */
await page.evaluate(() => {
  const text = "林一帆\n产品经理　杭州　yifan@example.com　138-0000-0000\n\n基本信息\n性别：男　民族：汉族　籍贯：浙江杭州\n\n工作经历\n星澜科技｜2023.04 至今\n- 带过一条推荐策略线，点击率做上去了 12%\n- 上线过两个系统，覆盖三千万日活\n\n教育经历\n远屿大学｜2016—2020\n- 计算机科学与技术\n";
  localStorage.setItem("gr_workspace", JSON.stringify({
    v: 2, savedAt: new Date().toISOString(), opportunities: [], stories: [], bullets: {}, touched: true,
    resumeText: text,
  }));
  localStorage.setItem(
    "gr_resume_studio_draft_v1:resume-roundtrip-check-user",
    JSON.stringify({ text, at: new Date().toISOString(), blank: false })
  );
});
await page.goto(BASE + "/app/studio", { waitUntil: "networkidle2" });
await enterResumeFromHome();
await page.click(".rs-modebar button:nth-child(3)");
await sleepMs(1200);

const r7 = await page.evaluate(async () => {
  const el = document.querySelector(".studio-doc-mine > .sheet-wrap .sheet.is-page");
  if (!el) return { err: "没找到 .sheet.is-page" };
  await document.fonts.ready;
  const m = await import("/src/lib/sheet-png.ts");
  const t0 = performance.now();
  const blob = await m.renderPageBlob(el, 1);
  const ms = Math.round(performance.now() - t0);
  const bmp = await createImageBitmap(blob);
  const c = document.createElement("canvas");
  c.width = bmp.width; c.height = bmp.height;
  c.getContext("2d").drawImage(bmp, 0, 0);
  const d = c.getContext("2d").getImageData(0, 0, bmp.width, bmp.height).data;
  let ink = 0;
  for (let i = 0; i < d.length; i += 4) if (d[i] < 160) ink++;
  /* 字体到底有没有被内联进去——这是这一条的要害，直接查 SVG，不靠像素反推。
     我们的思源宋体是 101 个按字符区间切开的 woff2 分片，每一片都该带着自己的
     数据进到 @font-face 里；少了那一步，画出来会退回系统字体或者干脆缺字。 */
  const svg = await m.renderPageSvg(el);
  const faces = (svg.match(/@font-face/g) || []).length;
  const inlined = (svg.match(/src:\s*url\(["']?data:/g) || []).length;
  const sh = await import("/src/components/ResumeSheet.tsx");
  const want = sh.paperPx();
  return { ms, kb: Math.round(blob.size / 1024), w: bmp.width, h: bmp.height, ink,
    want: { w: Math.round(want.w), h: Math.round(want.h) },
    faces, inlined, mentionsNoto: /Noto Serif SC/.test(svg),
    hasApi: typeof m.downloadSheetPng === "function" };
});

ok(!r7.err, "抓得到那一页", r7.err || `${r7.w}×${r7.h}`);
ok(r7.hasApi, "downloadSheetPng 是可调的");
ok(
  r7.w === r7.want.w && r7.h === r7.want.h,
  "画出来就是一张未缩放的 A4（尺寸从 PAPERS 表现算，不写死）",
  `${r7.w}×${r7.h}，期望 ${r7.want.w}×${r7.want.h}`
);
ok(r7.ink > 3000, "画出来的不是一片空白", `墨迹 ${r7.ink} 像素，${r7.kb} KB，${r7.ms} 毫秒`);
ok(r7.faces >= 100, "思源宋体的分片全都进了 @font-face", `${r7.faces} 片`);
ok(r7.inlined === r7.faces, "每一片都带着字体数据，没有一片是空引用", `${r7.inlined}/${r7.faces} 片内联`);
ok(r7.mentionsNoto, "画出来的用的就是思源宋体，不是回退字体");

/* 换成 Letter：屏幕上那张纸的尺寸、导出的图、外层容器高度三处都要跟着换。
   这一条挡的是「只改了一个 CSS 数」——那种改法的表现是屏幕上三页、打印出来两页。 */
const r7b = await (async () => {
  await page.evaluate(async () => {
    const store = await import("/src/data/store.ts");
    const ws = JSON.parse(localStorage.getItem("gr_workspace") || "{}");
    const active = store.activeResumeSet(ws);
    const styleKey = store.resumeDocumentSheetKey(active?.id);
    ws.sheetStyles = { ...(ws.sheetStyles ?? {}), [styleKey]: { font: "serif", size: 10, lh: 1.38, pad: 16, paperSize: "letter" } };
    localStorage.setItem("gr_workspace", JSON.stringify(ws));
  });
  await page.goto(BASE + "/app/studio", { waitUntil: "networkidle2" });
  await enterResumeFromHome();
  await page.click(".rs-modebar button:nth-child(3)");
  await page.waitForSelector(".studio-doc-mine > .sheet-wrap .sheet.is-page", { timeout: 15000 }).catch(() => {});
  await sleepMs(500);
  return page.evaluate(async () => {
    const el = document.querySelector(".studio-doc-mine > .sheet-wrap .sheet.is-page");
    if (!el) return { err: "没找到那一页" };
    await document.fonts.ready;
    const sh = await import("/src/components/ResumeSheet.tsx");
    const m = await import("/src/lib/sheet-png.ts");
    const bmp = await createImageBitmap(await m.renderPageBlob(el, 1));
    const want = sh.paperPx("letter");
    const a4 = sh.paperPx("a4");
    return {
      png: { w: bmp.width, h: bmp.height },
      want: { w: Math.round(want.w), h: Math.round(want.h) },
      a4: { w: Math.round(a4.w), h: Math.round(a4.h) },
      /* 屏幕上那张纸的排版宽度（未缩放）由 --sh-w 定 */
      cssW: getComputedStyle(el).getPropertyValue("--sh-w").trim(),
      cssH: getComputedStyle(el).getPropertyValue("--sh-h").trim(),
    };
  });
})();

ok(!r7b.err, "换成 Letter 之后还抓得到那一页", r7b.err || "");
ok(!r7b.err && r7b.want.w !== r7b.a4.w && r7b.want.h !== r7b.a4.h, "Letter 和 A4 的尺寸真的不同", r7b.err ?? `${r7b.want?.w}×${r7b.want?.h} vs ${r7b.a4?.w}×${r7b.a4?.h}`);
ok(!r7b.err && r7b.png.w === r7b.want.w && r7b.png.h === r7b.want.h, "导出的图跟着换成了 Letter", r7b.err ?? `${r7b.png?.w}×${r7b.png?.h}`);
ok(
  !r7b.err && Math.abs(parseFloat(r7b.cssW) - r7b.want.w) < 2 && Math.abs(parseFloat(r7b.cssH) - r7b.want.h) < 2,
  "屏幕上那张纸的排版尺寸也跟着换了",
  `${r7b.cssW} × ${r7b.cssH}`
);

/* 纸色和纹理：这两档只该改纸面，不该改字，也不该把「画出来不是一片空白」那条
   门槛算虚。选最深的一档纸色加一张纹理，再量一次墨迹。 */
const r7c = await (async () => {
  await page.evaluate(async () => {
    const store = await import("/src/data/store.ts");
    const ws = JSON.parse(localStorage.getItem("gr_workspace") || "{}");
    const active = store.activeResumeSet(ws);
    const styleKey = store.resumeDocumentSheetKey(active?.id);
    ws.sheetStyles = {
      ...(ws.sheetStyles ?? {}),
      [styleKey]: { font: "serif", size: 10, lh: 1.38, pad: 16, paperTint: "gray", texture: "linen", printPaper: true },
    };
    localStorage.setItem("gr_workspace", JSON.stringify(ws));
  });
  await page.goto(BASE + "/app/studio", { waitUntil: "networkidle2" });
  await enterResumeFromHome();
  await page.click(".rs-modebar button:nth-child(3)");
  await page.waitForSelector(".studio-doc-mine > .sheet-wrap .sheet.is-page", { timeout: 15000 }).catch(() => {});
  await sleepMs(600);
  return page.evaluate(async () => {
    const el = document.querySelector(".studio-doc-mine > .sheet-wrap .sheet.is-page");
    if (!el) return { err: "没找到那一页" };
    await document.fonts.ready;
    const cs = getComputedStyle(el);
    const m = await import("/src/lib/sheet-png.ts");
    const bmp = await createImageBitmap(await m.renderPageBlob(el, 1));
    const c = document.createElement("canvas");
    c.width = bmp.width;
    c.height = bmp.height;
    const ctx = c.getContext("2d");
    ctx.drawImage(bmp, 0, 0);
    const d = ctx.getImageData(0, 0, bmp.width, bmp.height).data;
    let ink = 0;
    let light = 0;
    for (let i = 0; i < d.length; i += 4) {
      if (d[i] < 160) ink++;
      else if (d[i] >= 230) light++;
    }
    return {
      bg: cs.backgroundColor,
      img: cs.backgroundImage,
      blend: cs.backgroundBlendMode,
      ink,
      light,
      px: bmp.width * bmp.height,
    };
  });
})();

ok(!r7c.err, "换纸色加纹理之后还抓得到那一页", r7c.err || "");
ok(!r7c.err && r7c.bg === "rgb(245, 246, 246)", "纸色落到纸上了", r7c.bg);
ok(!r7c.err && /url\(/.test(r7c.img) && r7c.blend === "multiply", "纹理压在纸色上，用的是正片叠底", `${r7c.blend}`);
ok(!r7c.err && r7c.ink > 3000, "换了纸色纹理，墨迹门槛照旧站得住（纸色都是近白，落不进 < 160）", `墨迹 ${r7c.ink} 像素`);
ok(!r7c.err && r7c.light / r7c.px > 0.5, "纸面仍然是浅色，正文不会被底色压住", `浅色像素占 ${Math.round((r7c.light / r7c.px) * 100)}%`);

/* ---- 八、细分字段与子条目 ------------------------------------------------------
   这一段动的是解析器主路径，出错的代价是别人导入的简历排版塌掉。所以除了往返，
   还要盯住旧稿的字段、描述和往返稳定性。 */
console.log("\n八、细分字段与子条目");

const r8 = await run(({ doc, ser }) => {
  const P = (t) => doc.parseResume(t).sections[0].entries;
  const four = P("林一帆\n\n工作经历\n星澜科技｜产品经理｜增长组｜杭州｜2023.04 至今\n- x\n")[0];
  const gap = P("林一帆\n\n工作经历\n星澜科技｜｜｜杭州｜2023.04 至今\n- x\n")[0];
  const old = P("林一帆\n\n工作经历\n星澜科技｜2023.04 至今\n- x\n")[0];
  const many = P("林一帆\n\n工作经历\nA｜B｜C｜D｜E｜2023.04 至今\n- x\n")[0];
  const subs = P("林一帆\n\n工作经历\n星澜科技｜2021.03 至今\n  产品经理｜2023.04 至今\n- x\n");
  const orphan = P("林一帆\n\n工作经历\n  星澜科技｜2021.03 至今\n- x\n");
  const cell = (e) => [e.head, e.role ?? "", e.dept ?? "", e.city ?? "", e.meta].join("/");
  /* 父藏了子跟着藏 */
  const d2 = doc.parseResume("林一帆\n\n工作经历\n星澜科技｜2021.03 至今\n  产品经理｜2023.04 至今\n- x\n远屿资本｜2018—2021\n- y\n");
  const kill = new Set([doc.entryKey(d2.sections[0].entries[0])]);
  const left = doc.visibleDoc(d2, kill).sections[0].entries.map((e) => e.head);
  const oldDoc = doc.parseResume("林一帆\n\n工作经历\n星澜科技｜2023.04 至今\n- x\n");
  const oldText = ser.serializeResume(oldDoc);
  return {
    four: cell(four), gap: cell(gap), old: cell(old), many: cell(many),
    subFlags: subs.map((e) => !!e.sub), orphanSub: !!orphan[0].sub, left,
    oldContentStable: JSON.stringify(doc.parseResume(oldText)) === JSON.stringify(oldDoc),
    oldTextStable: ser.serializeResume(doc.parseResume(oldText)) === oldText,
  };
});

ok(r8.four === "星澜科技/产品经理/增长组/杭州/2023.04 至今", "四格按位序认出来", r8.four);
ok(r8.gap === "星澜科技///杭州/2023.04 至今", "中间跳格，城市仍然落在城市那一格", r8.gap);
ok(r8.old === "星澜科技////2023.04 至今", "只有名称的老写法不变，三格都是空的", r8.old);
ok(r8.many.startsWith("A｜B｜C｜D｜E/"), "超过四段不硬拆，整条留在名称里", r8.many);
ok(r8.subFlags.join() === "false,true", "缩进的那一条认成子条目", r8.subFlags.join());
ok(!r8.orphanSub, "前面没有父条目时，缩进不算子条目");
ok(r8.left.join() === "远屿资本", "父条目藏了，它的子条目跟着不见", r8.left.join());
ok(r8.oldContentStable && r8.oldTextStable, "旧稿补齐空字段位后，内容不变且再次保存稳定");

/* ---- 九、版式取值表 ------------------------------------------------------------
   一套模板就是这张表的一组取值。这一节守三条：
   一、默认那一组必须和加这些档位之前的纸面一模一样——加能力不许顺手改默认。
   二、每一档切过去都要真的改变纸面，不许有空档（有开关没行为是骗人）。
   三、模块标题 2026.08.12 从五档扩成「族 × 收边」相乘（族管这几个字长什么样，
       收边管字周围画什么），旧的 titleStyle 五档降成只读换算路径。所以这里既要
       验新的两轴，也要验那条换算路径——已经存下来的稿子还在读它，它坏了的表现是
       老用户一刷新模块标题全变样，而且没有任何报错。 */
console.log("\n九、版式取值表");

const styleAt = async (patch) => {
  await page.evaluate(async (p) => {
    const store = await import("/src/data/store.ts");
    const ws = JSON.parse(localStorage.getItem("gr_workspace") || "{}");
    const active = store.activeResumeSet(ws);
    const styleKey = store.resumeDocumentSheetKey(active?.id);
    ws.sheetStyles = { ...(ws.sheetStyles ?? {}), [styleKey]: { font: "serif", size: 10, lh: 1.38, pad: 16, ...p } };
    localStorage.setItem("gr_workspace", JSON.stringify(ws));
  }, patch);
  await page.goto(BASE + "/app/studio", { waitUntil: "networkidle2" });
  await enterResumeFromHome();
  await page.waitForSelector(".sheet.is-page .sheet-sec-t", { timeout: 15000 }).catch(() => {});
  await sleepMs(350);
  return page.evaluate(() => {
    const sheet = document.querySelector(".sheet.is-page");
    const name = document.querySelector(".sheet-name");
    const sect = document.querySelector(".sheet-sec-t");
    const li = document.querySelector(".sheet-bullets li");
    const head = document.querySelector(".sheet-head-id");
    const cs = (el) => (el ? getComputedStyle(el) : null);
    const pseudo = (el, which) => (el ? getComputedStyle(el, which) : null);
    return {
      cls: sheet ? sheet.className : "",
      nameColor: cs(name)?.color ?? "",
      secBorder: cs(sect)?.borderBottomWidth ?? "",
      secBg: cs(sect)?.backgroundColor ?? "",
      secLeft: cs(sect)?.borderLeftWidth ?? "",
      secTop: cs(sect)?.borderTopWidth ?? "",
      secColor: cs(sect)?.color ?? "",
      secWeight: cs(sect)?.fontWeight ?? "",
      secSpacing: cs(sect)?.letterSpacing ?? "",
      secTransform: cs(sect)?.textTransform ?? "",
      secAlign: cs(sect)?.textAlign ?? "",
      /* 收边里有两档是独立绘制的：短线（::after）与像素对齐 SVG 通栏线 + 标题遮罩 */
      afterW: pseudo(sect, "::after")?.width ?? "",
      afterContent: pseudo(sect, "::after")?.content ?? "",
      beforeContent: pseudo(sect, "::before")?.content ?? "",
      ruleDisplay: cs(sect?.querySelector(".sheet-sec-rule"))?.display ?? "",
      ruleColor: cs(sect?.querySelector(".sheet-sec-rule"))?.color ?? "",
      ruleStroke: cs(sect?.querySelector(".sheet-sec-rule line"))?.strokeWidth ?? "",
      ruleVector: cs(sect?.querySelector(".sheet-sec-rule line"))?.vectorEffect ?? "",
      ruleRendering: cs(sect?.querySelector(".sheet-sec-rule line"))?.shapeRendering ?? "",
      ruleCount: sect?.querySelectorAll(".sheet-sec-rule").length ?? 0,
      ruleEdgeResiduals: [...document.querySelectorAll(".sheet-stack .sheet-sec-rule")]
        .map((rule) => ({ rect: rule.getBoundingClientRect(), stroke: parseFloat(getComputedStyle(rule.querySelector("line")).strokeWidth) || 1 }))
        .filter(({ rect }) => rect.height > 0)
        .map(({ rect, stroke }) => {
          const edgeDevicePx = (rect.top + rect.height / 2 - stroke / 2) * (window.devicePixelRatio || 1);
          return Math.abs(edgeDevicePx - Math.round(edgeDevicePx));
        }),
      bodyColor: cs(li)?.color ?? "",
      headAlign: cs(head)?.textAlign ?? "",
      entryWrap: cs(document.querySelector(".sheet-entry-h"))?.flexWrap ?? "",
      chips: document.querySelectorAll(".sheet-attrs.is-tag .sheet-attr").length,
      /* 纸面：纸色和纹理。默认是白纸无纹理 */
      paperBg: cs(sheet)?.backgroundColor ?? "",
      paperImg: cs(sheet)?.backgroundImage ?? "",
      paperW: sheet ? Math.round(sheet.getBoundingClientRect().width / (parseFloat(getComputedStyle(sheet).getPropertyValue("--sheet-scale")) || 1)) : 0,
    };
  });
};

const base = await styleAt({});
ok(
  /tf-plain/.test(base.cls) && /te-under/.test(base.cls) && /h-left/.test(base.cls) && /e-one/.test(base.cls),
  "默认落在原来那一档（纯字 + 通栏线）",
  base.cls.replace("sheet ", "")
);
ok(base.nameColor === "rgb(22, 24, 26)", "默认姓名还是墨黑", base.nameColor);
ok(parseFloat(base.secBorder) > 0, "默认模块标题还是那条细线", base.secBorder);
ok(base.paperBg === "rgb(255, 255, 255)" && base.paperImg === "none", "默认还是白纸、没有纹理", `${base.paperBg} / ${base.paperImg}`);

const accent = await styleAt({ accent: "pine" });
ok(accent.nameColor === "rgb(36, 92, 70)", "强调色作用到姓名上", accent.nameColor);
ok(accent.bodyColor === base.bodyColor, "强调色不碰正文——只染姓名和标题线，不是给每个部件各配一个颜色", `正文 ${accent.bodyColor}`);

/* 族：七档各自要真的改变那几个字 */
const tfBold = await styleAt({ titleFace: "bold", titleEdge: "none" });
ok(Number(tfBold.secWeight) > Number(base.secWeight), "加粗族：标题真的更重", `${base.secWeight} → ${tfBold.secWeight}`);
const tfWide = await styleAt({ titleFace: "wide", titleEdge: "none" });
ok(parseFloat(tfWide.secSpacing) > parseFloat(base.secSpacing), "疏排族：字距真的拉开", `${base.secSpacing} → ${tfWide.secSpacing}`);
const tfCaps = await styleAt({ titleFace: "caps", titleEdge: "none" });
ok(tfCaps.secTransform === "uppercase", "大写族：真的转大写", tfCaps.secTransform);
const tfCenter = await styleAt({ titleFace: "center", titleEdge: "none" });
ok(tfCenter.secAlign === "center", "居中族：标题真的居中", tfCenter.secAlign);
const tfFill = await styleAt({ titleFace: "fill", titleEdge: "none", accent: "indigo" });
ok(
  tfFill.secBg === "rgb(47, 63, 122)" && tfFill.secColor === "rgb(255, 255, 255)",
  "反白族：整条底色是强调色，字反白",
  `${tfFill.secBg} / ${tfFill.secColor}`
);
const tfTint = await styleAt({ titleFace: "tint", titleEdge: "none", accent: "indigo" });
ok(
  tfTint.secBg !== base.secBg && tfTint.secBg !== tfFill.secBg && tfTint.secColor === base.secColor,
  "淡底族：同一个强调色兑淡，字不反白",
  `${tfTint.secBg}`
);

/* 收边：六档各自要真的在字周围画出东西来 */
const teNone = await styleAt({ titleFace: "plain", titleEdge: "none" });
ok(
  parseFloat(teNone.secBorder) === 0 && teNone.afterContent === "none",
  "无收边档：线和伪元素都没有",
  `${teNone.secBorder} / ${teNone.afterContent}`
);
const teShort = await styleAt({ titleFace: "plain", titleEdge: "short" });
ok(
  parseFloat(teShort.afterW) > 20 && parseFloat(teShort.secBorder) === 0,
  "短线档：线只画到标题那几个字下面，通栏线撤掉",
  `${teShort.afterW} / 通栏 ${teShort.secBorder}`
);
const teLeft = await styleAt({ titleFace: "plain", titleEdge: "left" });
ok(parseFloat(teLeft.secLeft) > 0, "竖条档：标题左边一根竖条", teLeft.secLeft);
const teFrame = await styleAt({ titleFace: "plain", titleEdge: "frame" });
ok(
  parseFloat(teFrame.secTop) > 0 && parseFloat(teFrame.secLeft) > 0,
  "边框档：四边都有线",
  `上 ${teFrame.secTop} 左 ${teFrame.secLeft}`
);
const teSides = await styleAt({ titleFace: "center", titleEdge: "sides" });
ok(
  teSides.beforeContent === "none" && teSides.afterContent === "none" && teSides.ruleDisplay === "block" &&
    parseFloat(teSides.ruleStroke) > 0 && teSides.ruleVector === "non-scaling-stroke" &&
    teSides.ruleRendering === "crispedges" && teSides.ruleCount === 2,
  "两侧线档：标题左右各用一段相同的像素对齐矢量线",
  `${teSides.ruleCount} 段 / ${teSides.ruleStroke} / ${teSides.ruleVector} / ${teSides.ruleRendering}`
);
ok(
  teSides.ruleEdgeResiduals.length > 2 && Math.max(...teSides.ruleEdgeResiduals) < 0.001,
  "两侧线档：每个模块的真实描边边缘都对齐到设备像素，纵向位置不同也不再忽粗忽细",
  `最大像素偏差 ${Math.max(...teSides.ruleEdgeResiduals).toFixed(6)}`
);

/* 换算路径：已经存下来的旧五档还要读得出原来的样子 */
const legacy = {
  rule: ["tf-plain", "te-under"],
  plain: ["tf-plain", "te-none"],
  block: ["tf-fill", "te-none"],
  side: ["tf-plain", "te-left"],
  center: ["tf-center", "te-sides"],
};
for (const [old, [face, edge]] of Object.entries(legacy)) {
  const got = await styleAt({ titleStyle: old });
  ok(
    got.cls.includes(face) && got.cls.includes(edge),
    `旧值换算：titleStyle ${old} 读成 ${face} + ${edge}`,
    got.cls.replace("sheet ", "")
  );
}
/* 新键在场时旧值一律不看——否则「旧值和新值同时在、谁说了算」就得靠猜 */
const bothKeys = await styleAt({ titleStyle: "block", titleFace: "bold", titleEdge: "short" });
ok(
  bothKeys.cls.includes("tf-bold") && !bothKeys.cls.includes("tf-fill"),
  "新键在场时旧值不参与，不靠猜",
  bothKeys.cls.replace("sheet ", "")
);

const center = await styleAt({ headAlign: "center" });
ok(center.headAlign === "center", "抬头居中真的居中了", center.headAlign);
const two = await styleAt({ entryLayout: "two" });
ok(two.entryWrap === "wrap", "经历标题两行档：标题行允许换行", two.entryWrap);

/* ---- 十、行格式 ---------------------------------------------------------------
   编号列表、缩进、对齐、清除格式这四样加进来之后，主档纯文本多了几种记号。
   这一节守四条：
   一、记号写得出也读得回，四样各自一条，外加叠在一起的一条。
   二、**记号不进正文**。bullets 里的字符串必须是干净的句子——诊断、按岗位改写、
       抽经历、模拟面试读的都是它，混进一个「1.」就是给所有下游添噪音。
   三、**老简历一个字段都不多**。没用过格式的稿子解析出来不许长出 fmt / looseFmt。
   四、缩进的要点不许被当成一段子经历——这是加缩进最容易踩塌的地方。 */
console.log("\n十、行格式（编号 / 缩进 / 对齐 / 清除）");

const r10 = await run(({ doc, ser }) => {
  const P = (t) => doc.parseResume(t);
  const E = (t) => P(t).sections[0].entries[0];
  const ol = E("林一帆\n\n工作经历\n星澜科技｜2023.04 至今\n1. 甲\n2. 乙\n3. 丙\n");
  const ind = E("林一帆\n\n工作经历\n星澜科技｜2023.04 至今\n- 甲\n  - 乙\n    - 丙\n");
  const al = P("林一帆\n\n个人总结\n[c] 居中这一行\n[r] 右对齐这一行\n普通这一行\n").sections[0];
  const none = E("林一帆\n\n工作经历\n星澜科技｜2023.04 至今\n- 甲\n  [+] Jia\n");
  const mix = E("林一帆\n\n工作经历\n星澜科技｜2023.04 至今\n  1. [c] 甲\n  2. [r] 乙\n");
  const plain = P("林一帆\n\n工作经历\n星澜科技｜2023.04 至今\n- 上线过两个系统\n\n专业技能\nPython　SQL\n");
  /* 序号是算出来的：中间插一条别的形态，后面重新从 1 数起 */
  const runs = ser.serializeResume(
    P("林一帆\n\n工作经历\n星澜科技｜2023.04 至今\n1. 甲\n2. 乙\n- 断一下\n1. 丙\n")
  );
  /* 删掉中间一条，序号自己接上，不留 1、3 */
  const cut = (() => {
    const d = P("林一帆\n\n工作经历\n星澜科技｜2023.04 至今\n1. 甲\n2. 乙\n3. 丙\n");
    const e = d.sections[0].entries[0];
    e.bullets = [e.bullets[0], e.bullets[2]];
    e.fmt = [e.fmt[0], e.fmt[2]];
    return ser.serializeResume(d);
  })();
  /* 缩进的要点带着年份，也不该被认成一段子经历 */
  const trap = P("林一帆\n\n工作经历\n星澜科技｜2021.03 至今\n- 甲\n  - 2023.04 至今接手了乙\n");
  return {
    olList: ol.fmt.map((f) => f.list ?? "").join(),
    olText: ol.bullets.join("/"),
    indLevels: ind.fmt.map((f) => f.ind ?? 0).join(),
    indText: ind.bullets.join("/"),
    alAligns: (al.looseFmt ?? []).map((f) => f.align ?? "").join(),
    alText: al.loose.join("/"),
    noneList: none.fmt.map((f) => f.list ?? "").join(),
    noneText: none.bullets.join("/"),
    mixOne: JSON.stringify(mix.fmt[0]),
    mixTwo: JSON.stringify(mix.fmt[1]),
    plainNoFmt:
      plain.sections.every((s) => s.looseFmt === undefined) &&
      plain.sections.every((s) => s.entries.every((e) => e.fmt === undefined)),
    runs,
    cut,
    trapEntries: trap.sections[0].entries.length,
    trapBullets: trap.sections[0].entries[0].bullets.length,
    /* 清除格式 = 那几行的 fmt 变回空对象，写出来就是原来的样子 */
    cleared: (() => {
      const d = P("林一帆\n\n工作经历\n星澜科技｜2023.04 至今\n  1. [c] 甲\n");
      d.sections[0].entries[0].fmt = [{}];
      return ser.serializeResume(d);
    })(),
    /* 在正文框里回车、删行、整段粘贴之后，格式要跟着对得上的那一行走。
       这是「格式存在一个平行数组里」唯一会出错的地方，必须钉住。 */
    remap: (() => {
      const F = [{ list: "ol" }, { list: "ol" }, { list: "ol" }];
      const enter = doc.remapFmt(["甲", "乙", "丙"], ["甲", "乙", "", "丙"], F);
      const del = doc.remapFmt(["甲", "乙", "丙"], ["甲", "丙"], F);
      const edit = doc.remapFmt(["甲", "乙", "丙"], ["甲改了", "乙", "丙"], F);
      const paste = doc.remapFmt(["甲", "丙"], ["甲", "新一", "新二", "丙"], [{ ind: 2 }, { list: "ol" }]);
      return [enter, del, edit, paste].map((x) => JSON.stringify(x)).join(" ｜ ");
    })(),
    /* 纸上那一行要挂的类名 */
    cls: [
      doc.lineProps([{ list: "ol" }], 0, "bullet", 2).className,
      doc.lineProps([{ list: "ol" }], 0, "bullet", 2)["data-no"],
      doc.lineProps([{ ind: 2 }], 0, "bullet").className,
      doc.lineProps([{ align: "center" }], 0, "loose").className,
      doc.lineProps(undefined, 0, "bullet").className,
      doc.lineProps(undefined, 0, "loose").className,
    ].join(" | "),
  };
});

ok(r10.olList === "ol,ol,ol", "编号列表：三条都认成有序", r10.olList);
ok(r10.olText === "甲/乙/丙", "编号列表：正文里没有「1.」这种记号", r10.olText);
ok(r10.indLevels === "0,1,2", "缩进：两个空格一级，认得出三级", r10.indLevels);
ok(r10.indText === "甲/乙/丙", "缩进：正文里没有前导空格", r10.indText);
ok(r10.alAligns === "center,right", "对齐：居中、右对齐各自认出来，第三行没记号所以数组到此为止", r10.alAligns);
ok(r10.alText === "居中这一行/右对齐这一行/普通这一行", "对齐：正文里没有 [c] [r] 这种标签", r10.alText);
ok(r10.noneList === ",none", "不带记号：[+] 那一行认成 none", r10.noneList);
ok(r10.noneText === "甲/Jia", "不带记号：正文里没有 [+]", r10.noneText);
ok(r10.mixOne === '{"list":"ol","ind":1,"align":"center"}', "缩进 + 编号 + 居中三样能叠", r10.mixOne);
ok(r10.mixTwo === '{"list":"ol","ind":1,"align":"right"}', "叠在一起的第二行也对", r10.mixTwo);
ok(r10.plainNoFmt, "没用过格式的老简历，解析出来一个 fmt 字段都不多");
ok(/1\. 甲\n2\. 乙\n- 断一下\n1\. 丙/.test(r10.runs), "序号按串数：中间断一下，后面从 1 重来", JSON.stringify(r10.runs));
ok(/1\. 甲\n2\. 丙/.test(r10.cut), "删掉中间一条，序号自己接上", JSON.stringify(r10.cut));
ok(r10.trapEntries === 1 && r10.trapBullets === 2, "缩进的要点里带年份，也不会被切成一段子经历", `${r10.trapEntries} 段 / ${r10.trapBullets} 条`);
ok(/- 甲\n$/.test(r10.cleared), "清除格式：记号全撤，写回去就是一条普通要点", JSON.stringify(r10.cleared));
ok(
  r10.remap ===
    '[{"list":"ol"},{"list":"ol"},{"list":"ol"},{"list":"ol"}] ｜ [{"list":"ol"},{"list":"ol"}] ｜ ' +
      '[{"list":"ol"},{"list":"ol"},{"list":"ol"}] ｜ [{"ind":2},{"ind":2},{"ind":2},{"list":"ol"}]',
  "回车、删行、改字、粘贴之后，格式跟着对得上的那一行走",
  r10.remap
);
ok(
  r10.cls === "rl-ol | 2. | rl-ul rl-in2 | rl-none rl-mid | rl-ul | rl-none",
  "lineProps 出的类名和序号对得上",
  r10.cls
);

/* 纸上真的印出来了：把类名铺到那一页的行上，量计算样式。
   先铺一份自己的稿子再进页面——上一节调完版式档位之后工作区里是什么状态不好说，
   这一节不该依赖它。 */
await page.evaluate(async () => {
  const store = await import("/src/data/store.ts");
  const ws = JSON.parse(localStorage.getItem("gr_workspace") || "{}");
  const text = "林一帆\n产品经理　杭州　yifan@example.com\n\n工作经历\n星澜科技｜2023.04 至今\n- 带过一条推荐策略线，点击率做上去了 12%\n- 上线过两个系统，覆盖三千万日活\n";
  const active = store.activeResumeSet(ws);
  if (active) ws.resumeSets = (ws.resumeSets ?? []).map((item) => item.id === active.id ? { ...item, text } : item);
  delete ws.sheetStyles;
  localStorage.setItem("gr_workspace", JSON.stringify(ws));
  localStorage.setItem(
    "gr_resume_studio_draft_v1:resume-roundtrip-check-user",
    JSON.stringify({ text, at: new Date().toISOString(), blank: false })
  );
});
await page.goto(BASE + "/app/studio", { waitUntil: "networkidle2" });
await enterResumeFromHome();
await page.click(".rs-modebar button:nth-child(3)");
await page.waitForSelector(".studio-doc-mine > .sheet-wrap .sheet-bullets li", { timeout: 15000 }).catch(() => {});
await sleepMs(400);
/*
   为什么这么验——排版稿组件（components/ResumeSheet.tsx）这一轮由另一个会话在改，
   本轮不碰它，所以这里验的是「类名给到位之后纸上是对的」，也就是 styles/editor.css
   那一半。接线的那一行改动写在交付说明里。 */
const r10b = await page.evaluate(async () => {
  const el = document.querySelector(".studio-doc-mine > .sheet-wrap .sheet-bullets");
  if (!el) return { err: "这一页上没有要点列表" };
  const li = [...el.querySelectorAll("li")];
  if (li.length < 2) return { err: "要点不够两条，量不出缩进差" };
  const base = li[0].getBoundingClientRect().left;
  const wrap = el.closest(".sheet-wrap");
  const visualScale = wrap
    ? Number.parseFloat(getComputedStyle(wrap).getPropertyValue("--sheet-scale")) || 1
    : 1;
  const dot = (n) => getComputedStyle(n, "::before");
  /* 没挂类名时那颗圆点长什么样，作为对照 */
  const dotWidth = dot(li[0]).width;
  li[0].className = "rl-ol";
  li[0].setAttribute("data-no", "7.");
  li[1].className = "rl-in2";
  const olContent = dot(li[0]).content;
  const olWidth = dot(li[0]).width;
  const olBg = dot(li[0]).backgroundColor;
  /* 屏幕纸张会按容器 transform 缩放；把视觉像素除回纸面像素，
     断言才不会随手机/桌面视口改变。打印路径下面仍直接量真实毫米。 */
  const shifted = (li[1].getBoundingClientRect().left - base) / visualScale;
  li[1].className = "rl-mid";
  const midAlign = getComputedStyle(li[1]).textAlign;
  const midDot = dot(li[1]).content;
  li[1].className = "rl-none";
  const noneDot = dot(li[1]).content;
  const noneShift = Math.round((li[1].getBoundingClientRect().left - base) / visualScale);
  return { dotWidth, olContent, olWidth, olBg, shifted: Math.round(shifted), midAlign, midDot, noneDot, noneShift };
});

ok(!r10b.err, "抓得到纸上的要点列表", r10b.err || "");
/* content 里的 attr() 各浏览器报法不一（有的报解析后的字，有的原样报 attr(...)），
   所以序号这一条同时量宽度和底色：圆点是 1.1mm 的实心块，序号是 4mm 宽、无底色。 */
ok(
  /7\.|attr\(data-no\)/.test(r10b.olContent || ""),
  "编号档：那一行的记号取自 data-no",
  r10b.olContent
);
ok(
  parseFloat(r10b.olWidth) > parseFloat(r10b.dotWidth) * 2 && /rgba\(0, 0, 0, 0\)|transparent/.test(r10b.olBg),
  "编号档：圆点让位给序号（更宽、没有底色）",
  `${r10b.dotWidth} → ${r10b.olWidth}，底色 ${r10b.olBg}`
);
ok(r10b.shifted >= 30 && r10b.shifted <= 40, "缩进两级在纸上真的往右挪了", `${r10b.shifted}px`);
ok(r10b.midAlign === "center", "居中档：纸上真的居中", r10b.midAlign);
ok(r10b.midDot === "none", "居中的要点不带圆点", r10b.midDot);
ok(r10b.noneDot === "none", "不带记号那一档，圆点真的没有了", r10b.noneDot);
ok(r10b.noneShift <= -14 && r10b.noneShift >= -20, "不带记号的正文回到段落起线", `${r10b.noneShift}px`);

/* 打印那一路也要跟上。屏幕上对、印出来不对是这类样式最常见的坑：
   规则若挂在只在屏幕生效的地方（容器查询、深色主题变量、transform 里的度量），
   切到 print 介质就没了。这里把介质切成 print 再量一遍同样三样。 */
await page.emulateMediaType("print");
const r10c = await page.evaluate(() => {
  const li = [...document.querySelectorAll(".studio-doc-mine > .sheet-wrap .sheet-bullets li")];
  if (li.length < 2) return { err: "要点不够两条" };
  li[0].className = "rl-ol";
  li[0].setAttribute("data-no", "3.");
  li[1].className = "rl-in2 rl-mid";
  return {
    olW: getComputedStyle(li[0], "::before").width,
    dot: getComputedStyle(li[1], "::before").content,
    align: getComputedStyle(li[1]).textAlign,
    ml: getComputedStyle(li[1]).marginLeft,
  };
});
await page.emulateMediaType(null);

ok(!r10c.err, "打印介质下抓得到要点", r10c.err || "");
ok(parseFloat(r10c.olW) > 10, "打印时编号那一格还在", r10c.olW);
ok(r10c.align === "center", "打印时居中还是居中", r10c.align);
ok(parseFloat(r10c.ml) > 30, "打印时缩进还在", r10c.ml);
ok(r10c.dot === "none", "打印时居中那一行仍不带圆点", r10c.dot);

/* ---- 十一、硬换行接回去 --------------------------------------------------------
   2026.08.12 用户报的：排版稿上一个词被劈成两条要点（「政策草案」成了「政」和
   「策草案」，「碎片行为」成了「碎片行」和「为压缩」）。导出的 PDF／Word 在句子
   中间留了硬换行，解析器把每一个物理行都当成一条新要点。

   这一节两头都要钉住，因为两种误判的代价都高：
     · 该接的必须接上——接不上就是纸上把一个词劈成两半，用户拿去投；
     · 不该接的一个都不许接——把他本来分开的两条粘成一条同样是改他的内容。
   所以下面前六条验「接上了」，后五条验「没乱接」。 */
console.log("\n十一、硬换行接回去");

const WRAP = [
  /* 病灶一：括号开了没关，下一行续上后半个词 */
  ["括号未闭合", "林一帆\n\n项目经历\n引擎｜2024.01—2025.06\n- 通过提取现实世界的种子信息（如突发新闻、政\n策草案、金融信号），自动构建出平行数字世界。\n- 上线三万日活。\n", 2, "政策草案"],
  /* 病灶三、四：**已经被存坏的稿子**。早期解析把一条劈成两条，编辑器一存，两半各自
     被写上「- 」，从此长得就像两条要点。用户手上那份就是这个状态，所以只修解析层对他
     没有任何作用。带记号的行也给一次机会，但只认两种不可能是真结尾的证据：括号没闭合、
     结尾是收不住的虚词。 */
  ["存坏了·两半各带记号·括号没闭合", "林一帆\n\n项目经历\n引擎｜2024.01—2025.06\n- 通过提取现实世界的种子信息（如突发新闻、政\n- 策草案、金融信号），自动构建出平行数字世界。\n- 上线三万日活。\n", 2, "政策草案"],
  ["存坏了·两半各带记号·结尾是虚词", "林一帆\n\n项目经历\n引擎｜2024.01—2025.06\n- 针对传统货架式电商与规则算法的局限，以\n- 模型能力将玩家碎片行为压缩为意图标签。\n- 点击率提升 12%。\n", 2, "局限，以模型能力"],
  ["存坏了·两半各带记号·双字词中断", "林一帆\n\n项目经历\n引擎｜2024.01—2025.06\n- 设计了一套玩家画像流水线，以 LLM 能力将玩家碎片行\n- 为压缩为意图标签，供推荐侧消费。\n- 点击率提升 12%。\n", 2, "碎片行为"],
  ["存坏了·两半各带记号·标签中断", "林一帆\n\n项目经历\n引擎｜2024.01—2025.06\n- 用 retrieval-augmented generation 把碎片信息压缩成意图标\n- 签，交给推荐侧消费。\n- 上线三万日活。\n", 2, "意图标签"],
  ["存坏了·两半各带记号·调研中断", "林一帆\n\n工作经历\n星澜科技｜2024.01—2025.06\n- 迭代业务结构并完善新人培训体系，建立敏捷调\n- 研流程；每个版本节省有效人力。\n- 上线两个系统。\n", 2, "敏捷调研流程"],
  ["存坏了·两半各带记号·复购中断", "林一帆\n\n工作经历\n星澜科技｜2024.01—2025.06\n- 搭建资源评估标准，论证美术焕新对存量内容复\n- 购与用户活跃度的拉动效应。\n- 输出年度规划。\n", 2, "存量内容复购"],
  ["存坏了·两半各带记号·环节中断", "林一帆\n\n工作经历\n星澜科技｜2024.01—2025.06\n- 绘制产业链图谱，识别并测算高价值环\n- 节，输出战略切入点建议。\n- 推动业务立项。\n", 2, "高价值环节"],
  ["存坏了·两半各带记号·团队边界", "林一帆\n\n项目经历\n星澜引擎｜2024.01—2025.06\n- 端到端负责产品全周期，在四条核心研发线上管理产品\n- 与设计团队，与工程团队共同决策并交付；\n- 牵头负责品牌建设。\n", 2, "管理产品与设计团队"],
  ["存坏了·两半各带记号·版本区域边界", "林一帆\n\n工作经历\n星澜科技｜2024.01—2025.06\n- 建立跨部门监修流程，完成V5.2至V5.4版本\n- 日本区域的台本、通稿和宣发审核。\n- 完成风险复盘。\n", 2, "V5.2至V5.4版本日本区域"],
  ["存坏了·两半各带记号·符号边界", "林一帆\n\n工作经历\n星澜咨询｜2024.01—2025.06\n- 对标多家数字平台，分析流量\n- +金融闭环模式，核心方案被纳入新业务提案。\n- 推动试点落地。\n", 2, "流量+金融闭环"],
  /* 病灶二：没有任何标点线索，靠「排满了 + 这一段里有收尾的行」认出来 */
  ["词被劈开", "林一帆\n\n项目经历\n引擎｜2024.01—2025.06\n- 设计了一套玩家画像流水线，以 LLM 能力将玩家碎片行\n为压缩为意图标签，供推荐侧消费。\n- 点击率提升 12%。\n", 2, "碎片行为"],
  /* 三行劈成一条也要接回一条 */
  ["三行劈成一条", "林一帆\n\n项目经历\n引擎｜2024.01—2025.06\n- 通过提取现实世界的种子信息（如突发新闻、政\n策草案、金融信号），自动构建出高保真的平行\n数字世界，供策略团队做压力测试。\n- 上线三万日活。\n", 2, "平行数字世界"],
  /* 英文：接的时候要插一个空格，不能把两个词粘成一个 */
  ["英文硬换行", "Lin Yifan\n\nExperience\nStellar｜Apr 2023 - Present\n- Built a simulator that extracts seed signals from the real\nworld and assembles a parallel environment.\n- Shipped to thirty thousand users.\n", 2, "the real world and"],
  /* 中英混：中文接中文不插空格，中文接拉丁插一个 */
  ["中英混", "林一帆\n\n项目经历\n引擎｜2024.01—2025.06\n- 用 retrieval-augmented generation 把碎片信息压缩成意图标\n签，交给推荐侧。\n- 上线三万日活。\n", 2, "意图标签"],
  /* 掉了记号的续行：同一段里别的行带记号，这一行没有 */
  ["掉了记号的续行", "林一帆\n\n工作经历\n星澜科技｜2023.04 至今\n- 带过一条推荐策略线，把点击率做上去了\n12%，并沉淀成一套复盘模板。\n- 上线过两个系统。\n", 2, "做上去了 12%"],
];

const NOJOIN = [
  /* 整段都不收尾时「不收尾」不携带信息，一条都不许接 */
  ["全都不收尾的散行", "林一帆\n\n专业技能\n熟悉推荐系统的召回与排序，做过三轮迭代\n主导过增长实验平台的需求梳理与排期\n带过五个人的小组，做过两次招聘\n", 3],
  /* 带记号又没有硬证据时一律不接：这两条是他自己写的，只是都没写句号。
     不加这一条，上面为「存坏了」开的口子就会把正常稿子粘起来。 */
  ["各自带记号·都不写句号", "林一帆\n\n工作经历\n星澜科技｜2023.04—至今\n- 负责用户增长方向的产品规划，把次日留存从三成一做到四成二\n- 主导数据看板重构，覆盖八条业务线，排查时间从两天缩到半天\n", 2],
  ["各自带记号·多字词边界·数据分析", "林一帆\n\n工作经历\n星澜科技｜2023.04—至今\n- 搭建覆盖八条业务线的数据\n- 分析用户增长方向的关键指标\n", 2],
  ["各自带记号·多字词边界·工作经验", "林一帆\n\n个人总结\n- 拥有五年平台产品与增长工作\n- 经验覆盖用户研究和商业化落地\n", 2],
  ["各自带记号·同样调研字样但不在字中断开", "林一帆\n\n工作经历\n星澜科技｜2024.01—2025.06\n- 搭建完整的用户调研\n- 研究三个新市场的增长机会。\n", 2],
  ["各自带记号·相似团队字样但尾部不同", "林一帆\n\n工作经历\n星澜科技｜2024.01—2025.06\n- 主导产品组合的年度规划\n- 与设计团队协作上线新版本。\n", 2],
  /* 以「等」收尾是完整的中文收尾，不许算成截断 */
  ["各自带记号·以「等」收尾", "林一帆\n\n工作经历\n星澜科技｜2023.04—至今\n- 覆盖企业服务与消费两个方向，完成行业研究报告等\n- 参与四个项目的尽调与交割，其中两个已完成下一轮融资\n", 2],
  /* 每条都带记号，各自一条 */
  ["各自带记号的要点", "林一帆\n\n工作经历\n星澜科技｜2023.04 至今\n- 负责推荐策略线的日常迭代与效果复盘和数据看板\n- 主导增长实验平台的需求梳理与排期\n- 带过五个人的小组\n", 3],
  /* 空行是他自己划的段落边界 */
  ["隔过空行", "林一帆\n\n个人总结\n五年产品经验，做过推荐与增长\n\n主导过三条业务线\n", 2],
  /* 「性别：男」这类一格一格的内容不是散文 */
  ["基本信息那几格", "林一帆\n\n基本信息\n性别：男　民族：汉族\n五年产品经验，主导过三条业务线\n", 2],
  /* 英文新句子是大写开头 */
  ["英文两句各一条", "Lin Yifan\n\nExperience\nStellar｜Apr 2023 - Present\n- Owned the recommendation strategy line end to end\n- Shipped two systems to thirty million users\n", 2],
];

const r11 = await run(({ doc, ser }, { join, nojoin }) => {
  const body = (t) => {
    const d = doc.parseResume(t);
    const out = [];
    for (const s of d.sections) {
      out.push(...s.loose);
      for (const e of s.entries) out.push(...e.bullets);
    }
    return out;
  };
  return {
    join: join.map(([name, text, want, needle]) => {
      const b = body(text);
      return { name, n: b.length, want, hit: b.some((x) => x.includes(needle)), needle, lines: b };
    }),
    nojoin: nojoin.map(([name, text, want]) => ({ name, n: body(text).length, want, lines: body(text) })),
    /* 接回去之后再存再读，仍然是同一份——接续发生在解析里，写出来就是一整行了 */
    stable: join.every(([, text]) => {
      const once = ser.serializeResume(doc.parseResume(text));
      return once === ser.serializeResume(doc.parseResume(once));
    }),
    /* 一个字都不许丢：接回去的那一条要同时含有两边的内容 */
    nothingLost: join.every(([, text]) => {
      const flat = body(text).join("").replace(/[\s　]/g, "");
      return text
        .split("\n")
        .map((l) => l.replace(/^\s*[-•·*]\s*/, "").trim())
        .filter(Boolean)
        .every((l) => flat.includes(l.replace(/[\s　]/g, "")) || l.includes("｜") || /经历|Experience|林一帆|Lin Yifan/.test(l));
    }),
  };
}, { join: WRAP, nojoin: NOJOIN });

for (const c of r11.join) {
  ok(c.n === c.want && c.hit, `接上了：${c.name}`, c.n === c.want && c.hit ? `「${c.needle}」是完整的` : `${c.n} 条（应为 ${c.want}）：${c.lines.join(" ⏎ ")}`);
}
for (const c of r11.nojoin) {
  ok(c.n === c.want, `没乱接：${c.name}`, c.n === c.want ? `${c.n} 条各自独立` : `粘成了 ${c.n} 条（应为 ${c.want}）：${c.lines.join(" ⏎ ")}`);
}
ok(r11.stable, "接回去之后再存再读还是它");
ok(r11.nothingLost, "接的过程里一个字都没丢");

/* ---- 十二、Markdown 标题与通用富文本边界 ---------------------------------- */
console.log("\n十二、标准模块与通用富文本标题不碰撞");
const r12 = await run(({ doc, ser }) => {
  const known = doc.parseResume(
    "Lin Yifan\nlin@example.com\n\n## Work Experience\nAcme | Product Manager | Jan 2024 - Present\n- Shipped a product\n\n## Education\nEdinburgh | 2020 - 2021\n- Design Informatics\n"
  );
  const generic = {
    name: "Lin Yifan",
    contacts: [],
    sections: [{ title: "C#", richText: true, entries: [], loose: ["## literal body", "Built tooling"] }],
  };
  const text = ser.serializeResume(generic);
  const back = doc.parseResume(text);
  return {
    known: known.sections.map((section) => ({ title: section.title, richText: !!section.richText, entries: section.entries.length })),
    text,
    generic: back.sections.map((section) => ({ title: section.title, richText: !!section.richText, loose: section.loose })),
    stable: ser.serializeResume(back) === text,
  };
});
ok(r12.known.some((s) => s.title === "Work Experience" && !s.richText && s.entries > 0), "显式 Work Experience 仍是结构化模块");
ok(r12.known.some((s) => s.title === "Education" && !s.richText && s.entries > 0), "显式 Education 仍是结构化模块");
ok(r12.generic[0]?.title === "C#", "C# 标题末尾井号不被吃掉", r12.generic[0]?.title ?? "");
ok(r12.generic[0]?.loose[0] === "## literal body", "正文里的 ## 只作为正文，不新建模块");
ok(r12.stable, "带井号正文再次保存仍稳定");

/* ---- 收尾 -------------------------------------------------------------------- */
await page.close();
if (ctx) await ctx.close();
if (own) await browser.close();
else await browser.disconnect();

console.log("");
if (fails.length) {
  console.log(`不过：${fails.length} 条`);
  for (const f of fails) console.log("  · " + f);
  process.exit(1);
}
console.log("主档往返验收全过。");
