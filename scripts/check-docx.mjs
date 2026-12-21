#!/usr/bin/env node

import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { fileURLToPath, pathToFileURL } from "node:url";

const execFileAsync = promisify(execFile);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const APP = path.join(ROOT, "app-v2");

function outputArgument() {
  const at = process.argv.indexOf("--out");
  if (at < 0) return null;
  // 防止 --out 没带路径时把后续步骤写到意外位置。
  assert.ok(process.argv[at + 1], "--out 后面要有 .docx 路径");
  return path.resolve(process.cwd(), process.argv[at + 1]);
}

async function unzipText(docxPath, member) {
  const { stdout } = await execFileAsync("unzip", ["-p", docxPath, member], {
    encoding: "utf8",
    maxBuffer: 32 * 1024 * 1024,
  });
  return stdout;
}

async function unzipMembers(docxPath) {
  const { stdout } = await execFileAsync("unzip", ["-Z1", docxPath], {
    encoding: "utf8",
    maxBuffer: 4 * 1024 * 1024,
  });
  return stdout.split(/\r?\n/).filter(Boolean);
}

function assertInOrder(xml, pieces) {
  let cursor = -1;
  for (const piece of pieces) {
    const next = xml.indexOf(piece, cursor + 1);
    // 防止正文漏段或章节、经历、要点在打包时被重排。
    assert.ok(next > cursor, `正文缺少或顺序错误：${piece}`);
    cursor = next;
  }
}

function marginValue(pgMar, side) {
  const match = new RegExp(`w:${side}="(\\d+)"`).exec(pgMar);
  // 防止某一侧页边距完全没写，随后被 Word 模板默认值接管。
  assert.ok(match, `w:pgMar 缺少 w:${side}`);
  return Number(match[1]);
}

async function main() {
  const requestedOut = outputArgument();
  const scratch = requestedOut ? null : await mkdtemp(path.join(tmpdir(), "greenroom-docx-"));
  const output = requestedOut ?? path.join(scratch, "林一帆-示例简历.docx");
  await mkdir(path.dirname(output), { recursive: true });

  /* Node 26 的实验性 localStorage 没配文件就会报警；Vite 只会探测它，内存桩足够。 */
  const storage = new Map();
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      get length() {
        return storage.size;
      },
      clear: () => storage.clear(),
      getItem: (key) => storage.get(String(key)) ?? null,
      key: (index) => [...storage.keys()][index] ?? null,
      removeItem: (key) => storage.delete(String(key)),
      setItem: (key, value) => storage.set(String(key), String(value)),
    },
  });

  const viteUrl = pathToFileURL(path.join(APP, "node_modules/vite/dist/node/index.js")).href;
  const { createServer } = await import(viteUrl);
  const vite = await createServer({
    root: APP,
    configFile: false,
    appType: "custom",
    logLevel: "error",
    /* 这里只加载一个 TS 模块。关掉整站依赖扫描，避免检查结束关服务器时后台扫描还在跑。 */
    optimizeDeps: { noDiscovery: true, include: [] },
    server: { middlewareMode: true },
  });

  let passed = false;
  try {
    const { createResumeDocxBlob } = await vite.ssrLoadModule("/src/lib/docx-export.ts");
    const style = {
      font: "zh-song",
      size: 10.5,
      lh: 1.42,
      pad: 17.5,
      justify: true,
      accent: "indigo",
      titleStyle: "rule",
      headAlign: "left",
      entryLayout: "one",
      entryRolePosition: "center",
      skillStyle: "tag",
    };
    const doc = {
      name: "林一帆",
      contacts: [
        "AI 产品经理",
        "杭州",
        "[lin.yifan@example.com](mailto:lin.yifan@example.com)",
        "backup@example.com",
        "个人网站：https://homepage.example.com/lin",
        "138-0000-0000",
      ],
      sections: [
        {
          title: "个人总结",
          loose: [
            "专注 AI 产品与数据协作，擅长把复杂问题拆成可交付方案。",
            /* 三种链接写法各一条：裸地址、markdown 写法、以及 contacts 里的旧 Markdown mailto。
               裸地址后面紧跟中文逗号，顺带钉住「中文标点不进地址」这一条。 */
            "代码在 https://github.com/linyifan/greenroom-demo，另有 [**作品集**](https://portfolio.example.com/linyifan) 可看。",
            "格式证明：**关键成果**与*补充说明*。",
          ],
          entries: [],
        },
        {
          title: "教育背景",
          loose: [],
          entries: [
            {
              head: "山东大学",
              role: "计算机科学与技术",
              city: "济南",
              meta: "2018.09 – 2022.06",
              bullets: [],
            },
          ],
        },
        {
          title: "工作经历",
          loose: [],
          entries: [
            {
              head: "星澜科技",
              role: "AI 产品经理",
              dept: "智能产品部",
              city: "杭州",
              meta: "2023.04 至今",
              bullets: [
                "负责面向企业客户的智能助手，推动需求梳理、评测与发布。",
                "建立 1,200 条虚构测试样本，按周复盘质量与风险。",
              ],
            },
          ],
        },
        {
          title: "项目经历",
          loose: [],
          entries: [
            {
              head: "远屿资本投研工作台",
              role: "产品顾问",
              meta: "2022.01 – 2022.06",
              bullets: ["整理投研工作流并交付可编辑模板，所有示例数据均为虚构。"],
            },
          ],
        },
        {
          title: "专业技能",
          loose: ["需求分析、产品设计、数据分析、跨团队协作"],
          entries: [],
        },
      ],
    };

    const blob = await createResumeDocxBlob({ doc, style, language: "zh" });
    // 防止浏览器下载时把文件标成普通二进制，招聘系统据此拒收。
    assert.equal(blob.type, "application/vnd.openxmlformats-officedocument.wordprocessingml.document");
    await writeFile(output, new Uint8Array(await blob.arrayBuffer()));

    const bytes = await readFile(output);
    // 防止产物只是改了后缀的文本或 HTML；真正的 .docx 必须是 PK ZIP。
    assert.equal(bytes.subarray(0, 4).toString("hex"), "504b0304");

    const documentXml = await unzipText(output, "word/document.xml");
    assert.match(documentXml, /个人网站：/, "Word 导出保留用户填写的网站标签");
    const numberingXml = await unzipText(output, "word/numbering.xml");
    const cleanMembers = await unzipMembers(output);
    // 付费成品不能残留空 header 关系或品牌文案，避免“去水印”只在页面上隐藏。
    assert.equal(cleanMembers.some((member) => /^word\/header\d+\.xml$/.test(member)), false);
    assert.doesNotMatch(documentXml, /GREENROOM (?:免费预览|FREE PREVIEW)/);

    const watermarkOutput = output.replace(/\.docx$/i, "-watermarked.docx");
    const watermarkBlob = await createResumeDocxBlob({ doc, style, language: "zh", watermark: true });
    await writeFile(watermarkOutput, new Uint8Array(await watermarkBlob.arrayBuffer()));
    const watermarkMembers = await unzipMembers(watermarkOutput);
    const headerMember = watermarkMembers.find((member) => /^word\/header\d+\.xml$/.test(member));
    assert.ok(headerMember, "免费 Word 成品缺少每页品牌页眉");
    const headerXml = await unzipText(watermarkOutput, headerMember);
    assert.match(headerXml, /GREENROOM 免费预览/);
    const watermarkMedia = watermarkMembers.filter((member) => /^word\/media\/.+\.png$/.test(member));
    assert.ok(watermarkMedia.length >= 1, "免费 Word 成品缺少 ImageGen 图形水印");
    assert.match(headerXml, /<wp:anchor\b/, "图形水印没有作为浮动页眉对象写入");
    assert.match(headerXml, /behindDoc="(?:1|true)"/, "图形水印没有放到可编辑正文后方");
    // 品牌层属于页眉，不混进候选人正文或 ATS 可抽取的内容。
    const watermarkDocumentXml = await unzipText(watermarkOutput, "word/document.xml");
    assert.doesNotMatch(watermarkDocumentXml, /GREENROOM (?:免费预览|FREE PREVIEW)/);
    await rm(watermarkOutput, { force: true });

    assertInOrder(documentXml, [
      "林一帆",
      "个人总结",
      "专注 AI 产品与数据协作",
      "作品集",
      "教育背景",
      "山东大学",
      "985",
      "工作经历",
      "星澜科技",
      "负责面向企业客户的智能助手",
      "建立 1,200 条虚构测试样本",
      "项目经历",
      "远屿资本投研工作台",
      "整理投研工作流并交付可编辑模板",
      "专业技能",
      "需求分析",
    ]);
    assertInOrder(documentXml, ["138-0000-0000", "lin.yifan@example.com", "杭州", "AI 产品经理"]);
    assert.doesNotMatch(documentXml, /(?:电话|邮箱|现居城市)[：:]/u);

    const hiddenTagsOutput = output.replace(/\.docx$/i, "-hidden-school-tags.docx");
    const hiddenTagsBlob = await createResumeDocxBlob({
      doc,
      style,
      language: "zh",
      hiddenSchoolTags: new Set(["school:山东大学"]),
    });
    await writeFile(hiddenTagsOutput, new Uint8Array(await hiddenTagsBlob.arrayBuffer()));
    const hiddenTagsXml = await unzipText(hiddenTagsOutput, "word/document.xml");
    assert.match(hiddenTagsXml, /山东大学/);
    assert.doesNotMatch(hiddenTagsXml, />985</);
    await rm(hiddenTagsOutput, { force: true });

    const chineseRuns = (documentXml.match(/<w:r(?:\s[^>]*)?>[\s\S]*?<\/w:r>/g) ?? []).filter((run) =>
      /[\u3400-\u9fff]/u.test(run.replace(/<[^>]+>/g, ""))
    );
    // 防止测试样例没真正覆盖中文 run，导致 eastAsia 检查形同虚设。
    assert.ok(chineseRuns.length >= 12, `中文 run 数量异常：${chineseRuns.length}`);
    for (const run of chineseRuns) {
      // 防止任一中文 run 只写 ascii/hAnsi，Word 或 WPS 随机换成默认西文字体。
      assert.match(run, /<w:rFonts\b[^>]*\bw:eastAsia="SimSun"/);
    }

    const relsXml = await unzipText(output, "word/_rels/document.xml.rels");
    const hyperRels = relsXml.split("<Relationship").filter((r) => r.includes("/relationships/hyperlink"));
    const targets = hyperRels.map((r) => /Target="([^"]+)"/.exec(r)?.[1] ?? "").sort();
    // 防止链接退化成一串看着像网址的普通文字：Word 里点不开，HR 只能自己复制粘贴。
    assert.deepEqual(targets, [
      "https://github.com/linyifan/greenroom-demo",
      "https://homepage.example.com/lin",
      "https://portfolio.example.com/linyifan",
      "mailto:backup@example.com",
      "mailto:lin.yifan@example.com",
    ]);
    // 防止漏了 TargetMode，Word 会把地址当成本机文件路径。
    for (const rel of hyperRels) assert.match(rel, /TargetMode="External"/);
    // 防止关系条目写了、正文里没有 w:hyperlink 去引它，打开只剩纯文字。
    const anchored = new Set(
      [...documentXml.matchAll(/<w:hyperlink\b[^>]*r:id="([^"]+)"/g)].map((m) => m[1])
    );
    assert.deepEqual(
      [...anchored].sort(),
      hyperRels.map(rel => /Id="([^"]+)"/.exec(rel)?.[1] ?? "").sort(),
      "正文必须引用每个已验证的超链接关系",
    );
    // 防止中文标点被吃进地址（「…demo，另有」按空白削尾会停在「另」字上）。
    for (const t of targets) assert.doesNotMatch(t, /[，。、；：？！「」（）]/u);
    // 防止行内格式只在纸面 DOM 生效，DOCX 把粗体、斜体或加粗链接退回普通文字。
    assert.match(documentXml, /<w:b\/>[^<]*(?:<[^>]+>)*关键成果/);
    assert.match(documentXml, /<w:i\/>[^<]*(?:<[^>]+>)*补充说明/);
    assert.match(documentXml, /<w:hyperlink\b[^>]*>[\s\S]*?<w:b\/>[\s\S]*?作品集[\s\S]*?<\/w:hyperlink>/);
    assert.match(documentXml, /<w:hyperlink\b[^>]*>[\s\S]*?<w:color w:val="315E73"\/>[\s\S]*?<w:u w:val="single" w:color="7F9BA8"\/>[\s\S]*?作品集[\s\S]*?<\/w:hyperlink>/);

    // 防止项目符号被写成正文里的普通字符，HR 增删条目后就无法自动续排。
    assert.match(documentXml, /<w:numPr>[\s\S]*?<w:numId\b[^>]*w:val="\d+"/);
    // 防止 document.xml 虽挂了 numId，numbering.xml 却没有真正的项目符号定义。
    assert.match(numberingXml, /<w:numFmt\b[^>]*w:val="bullet"/);
    // 防止导出器同时写编号结构和可见圆点，打开后每条前面出现两个符号。
    assert.doesNotMatch(documentXml, /<w:t[^>]*>[•●▪]\s*负责面向企业客户/);

    // 防止经历头退化成靠空格撑开的普通段落，日期在 Word 与 WPS 里会散开。
    assert.match(documentXml, /<w:tbl>/);
    // 防止经历表格使用自动列宽，长公司名一出现就把日期列挤窄。
    assert.match(documentXml, /<w:tblLayout\b[^>]*w:type="fixed"/);
    // 同行模式的「岗位居中」必须在 Word 里保留独立的公司、岗位、日期三列。
    assert.match(documentXml, /<w:tblGrid>(?:<w:gridCol\b[^>]*\/>){3}<\/w:tblGrid>/);
    // 防止导出器虽然拆了三列，岗位文字仍贴着公司或日期一侧。
    assert.match(documentXml, /<w:jc\b[^>]*w:val="center"\/>[\s\S]{0,800}AI 产品经理/);

    const pgMar = /<w:pgMar\b[^>]*\/>/.exec(documentXml)?.[0];
    // 防止节属性里完全没有页边距，Word 套用本机 Normal 模板。
    assert.ok(pgMar, "word/document.xml 缺少 w:pgMar");
    const expectedVerticalMargin = Math.floor((style.pad / 25.4) * 1440);
    const expectedHorizontalMargin = Math.floor(((style.pad - 2) / 25.4) * 1440);
    // 防止上边距写死，调 SheetStyle.pad 后 Word 仍沿用旧值。
    assert.equal(marginValue(pgMar, "top"), expectedVerticalMargin);
    // 防止右边距漏跟 pad，正文栏宽和纸面预览不一致。
    assert.equal(marginValue(pgMar, "right"), expectedHorizontalMargin);
    // 防止下边距漏跟 pad，分页位置会比纸面预览更晚。
    assert.equal(marginValue(pgMar, "bottom"), expectedVerticalMargin);
    // 防止左边距写死，标题线与正文左沿会一起偏移。
    assert.equal(marginValue(pgMar, "left"), expectedHorizontalMargin);

    const expectedSize = Math.round(style.size * 2);
    // 防止正文字号写死；Word 的 w:sz 使用半磅值，应随 SheetStyle.size 改变。
    assert.match(documentXml, new RegExp(`<w:sz\\b[^>]*w:val="${expectedSize}"`));
    const expectedLine = Math.round(style.lh * 240);
    // 防止行距写死；auto 行距用 240 分之一行表示 SheetStyle.lh。
    assert.match(documentXml, new RegExp(`<w:spacing\\b[^>]*w:line="${expectedLine}"[^>]*w:lineRule="auto"`));

    /* 两行版式另出一份：第一行公司/日期，第二行岗位部门/Base 地点。屏幕和 DOCX
       不能各自理解一套，尤其不能再把城市拼进左侧岗位字符串。 */
    const twoLineOutput = output.replace(/\.docx$/i, "-two-line.docx");
    const twoLineBlob = await createResumeDocxBlob({ doc, style: { ...style, entryLayout: "two" }, language: "zh" });
    await writeFile(twoLineOutput, new Uint8Array(await twoLineBlob.arrayBuffer()));
    const twoLineXml = await unzipText(twoLineOutput, "word/document.xml");
    const cells = twoLineXml.match(/<w:tc>[\s\S]*?<\/w:tc>/g) ?? [];
    const companyCell = cells.find((cell) => cell.includes("星澜科技"));
    const metaCityCell = cells.find((cell) => cell.includes("2023.04 至今") && cell.includes("杭州"));
    assert.ok(companyCell, "两行 DOCX 缺少公司/岗位单元格");
    assert.ok(metaCityCell, "两行 DOCX 缺少日期/Base 地点单元格");
    assert.match(companyCell, /AI 产品经理/);
    assert.doesNotMatch(companyCell, /杭州/);
    assert.match(metaCityCell, /<w:jc\b[^>]*w:val="right"\/>[\s\S]*?杭州/);
    if (!requestedOut) await rm(twoLineOutput, { force: true });

    /* 英文版不是中文导出器“顺便也能跑”。用真实 Letter 稿钉纸张、语言、模块、
       日期、链接与可编辑文字；任何一项退回 A4 或纯文本链接都直接失败。 */
    const englishOutput = output.replace(/\.docx$/i, "-english-letter.docx");
    const englishDoc = {
      name: "Yifan Lin",
      contacts: ["Shanghai", "yifan.lin@example.com", "+86 138 0000 0000", "[Portfolio](https://example.com/yifan)"],
      sections: [
        { title: "Summary", loose: ["AI product leader focused on reliable workflows and measurable user outcomes."], entries: [] },
        {
          title: "Professional Experience",
          loose: [],
          entries: [{
            head: "Lattice Works",
            role: "Product Lead",
            city: "Shanghai",
            meta: "Jan 2024 – Present",
            bullets: ["Built a structured resume workflow spanning editing, diagnostics, tailoring, and vector delivery."],
          }],
        },
        { title: "Education", loose: [], entries: [{ head: "Starlight University", role: "International Business", dept: "B.A.", meta: "Sep 2022 – Jun 2026", bullets: [] }] },
        { title: "Skills", loose: ["Product strategy, AI evaluation, interaction design, TypeScript"], entries: [] },
      ],
    };
    const englishStyle = {
      font: "en-charter",
      size: 9.5,
      lh: 1.35,
      pad: 14.8,
      layoutProfile: "en-business",
      paperSize: "letter",
      titleFace: "center",
      titleEdge: "sides",
      headAlign: "center",
      entryLayout: "one",
      entryRolePosition: "after-company",
      educationLayout: "degree-first",
      attrLabel: "plain",
      skillStyle: "text",
    };
    const englishBlob = await createResumeDocxBlob({ doc: englishDoc, style: englishStyle, language: "en" });
    await writeFile(englishOutput, new Uint8Array(await englishBlob.arrayBuffer()));
    const englishXml = await unzipText(englishOutput, "word/document.xml");
    assertInOrder(englishXml, ["Yifan Lin", "Summary", "Professional Experience", "Lattice Works", "Jan 2024", "Present", "Education", "Skills"]);
    assert.match(englishXml, /<w:pgSz\b[^>]*w:w="12240"[^>]*w:h="15840"/);
    assert.match(englishXml, /w:val="en-US"/);
    assert.match(englishXml, /w:ascii="Times New Roman"/);
    assertInOrder(englishXml, ["Education", "B.A.", "Starlight University", "B.A. in International Business", "Sep 2022", "Jun 2026"]);
    const englishBulletRow = englishXml.match(/<w:tr>.*?<\/w:tr>/g)?.find(row => row.includes("Built a structured resume"));
    assert.ok(englishBulletRow, "English experience bullet row must exist");
    assert.match(englishBulletRow, /<w:cantSplit w:val="false"\/>/, "English experience must continue across pages");
    assert.match(englishBulletRow, /<w:keepNext w:val="false"\/>/, "English bullets must not be chained into one indivisible entry");
    const englishRels = await unzipText(englishOutput, "word/_rels/document.xml.rels");
    assert.match(englishRels, /Target="https:\/\/example\.com\/yifan"[^>]*TargetMode="External"/);
    assert.doesNotMatch(englishXml, /GREENROOM (?:免费预览|FREE PREVIEW)/);
    if (!requestedOut) await rm(englishOutput, { force: true });

    const educationDoc = { name: "Alex Chen", contacts: ["alex@example.com"], sections: [{
      title: "Education", loose: [], entries: [
        { head: "Northbridge University", role: "Economics", dept: "M.A.", city: "Asterfield", meta: "Jul 2023 – Aug 2024", bullets: ["GPA Alpha: 3.8/4.0"] },
        { head: "Harbor University", role: "Japanese / Finance", dept: "Bachelor's", city: "Brookfield", meta: "Sep 2019 – Jun 2023", bullets: ["GPA Beta: 91/100"] },
      ],
    }] };
    const educationOutput = output.replace(/\.docx$/, "-education-matrix.docx");
    for (const layoutProfile of [undefined, "en-business"])
    for (const entryLayout of ["one", "two"])
    for (const entryRolePosition of ["after-company", "center", "before-date"]) {
      const style = { ...englishStyle, font: "en-xcharter", layoutProfile, entryLayout, entryRolePosition };
      const blob = await createResumeDocxBlob({ doc: educationDoc, style, language: "en" });
      await writeFile(educationOutput, new Uint8Array(await blob.arrayBuffer()));
      const xml = await unzipText(educationOutput, "word/document.xml");
      const label = `${layoutProfile ?? "custom"}/${entryLayout}/${entryRolePosition}`;
      const tables = xml.match(/<w:tbl>.*?<\/w:tbl>/g) ?? [];
      const widths = [];
      for (const [school, major, marker] of [["Northbridge University", "M.A. in Economics / Asterfield", "GPA Alpha"], ["Harbor University", "Bachelor's in Japanese / Finance / Brookfield", "GPA Beta"]]) {
        const table = tables.find(item => item.includes(school));
        assert.ok(table, `${label}: missing education table`);
        const rows = table.match(/<w:tr>.*?<\/w:tr>/g) ?? [];
        assert.ok(rows[0]?.replaceAll("&apos;", "'").includes(major), `${label}/${school}: program must remain in the same header row as the school`);
        const bulletRow = rows.find(row => row.includes(marker));
        assert.match(bulletRow ?? "", /<w:gridSpan w:val="2"\/>/, `${label}: GPA must begin after the degree column`);
        widths.push(table.match(/<w:tblGrid><w:gridCol w:w="(\d+)"/)?.[1]);
      }
      assert.ok(widths[0] && widths[0] === widths[1], `${label}: different degrees must share the same school column`);
      for (const city of ["Asterfield", "Brookfield"]) assert.equal(xml.split(city).length - 1, 1, `${label}: education city must occur once`);
    }
    if (!requestedOut) await rm(educationOutput, { force: true });

    passed = true;
    console.log(`check-docx: PASS（${path.relative(ROOT, output) || output}）`);
    if (requestedOut) console.log(`check-docx: 已保留样例：${output}`);
  } finally {
    await vite.close();
    if (scratch && passed) await rm(scratch, { recursive: true, force: true });
    if (scratch && !passed) console.error(`check-docx: 失败样例保留在 ${output}`);
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
