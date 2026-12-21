#!/usr/bin/env node

import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const APP = path.join(ROOT, "app-v2");
const viteUrl = pathToFileURL(path.join(APP, "node_modules/vite/dist/node/index.js")).href;
const { createServer } = await import(viteUrl);
const vite = await createServer({
  root: APP,
  configFile: false,
  appType: "custom",
  logLevel: "error",
  optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true },
});

try {
  const inline = await vite.ssrLoadModule("/src/lib/resume-inline.ts");
  const fields = await vite.ssrLoadModule("/src/lib/resume-fields.ts");
  const serializer = await vite.ssrLoadModule("/src/lib/resume-serialize.ts");
  const { normalizeResumeCharacters } = await vite.ssrLoadModule("/src/lib/resume-text.ts");
  const { parseResume, visibleDoc } = await vite.ssrLoadModule("/src/lib/resume-doc.ts");
  const { parseResumeWithSkeleton, prepareResumeImport, createResumeSkeleton } = await vite.ssrLoadModule("/src/lib/resume-skeletons.ts");
  const { readResumeFile } = await vite.ssrLoadModule("/src/lib/resume-file.ts");
  for (const language of ["zh", "en"]) {
    const source = language === "zh"
      ? "林一帆\n\n工作经历\n星澜科技｜2023–2024\n- 完成产品设计。\n"
      : "Alex Lin\n\nWork Experience\nExample Company｜2023–2024\n- Designed a product.\n";
    const title = language === "zh" ? "项目经历" : "Project Experience";
    const prepared = prepareResumeImport(source, language);
    assert.ok(prepared.startsWith(source), "import defaults preserve the original content");
    assert.equal(prepareResumeImport(prepared, language), prepared, "import adds projects only once");
    for (const parse of [parseResume, parseResumeWithSkeleton]) {
      const doc = parse(prepared);
      assert.equal(doc.sections.length, 2, "only projects are added by default");
      assert.equal(doc.sections[1].title, title);
      assert.equal(doc.sections[1].entries.length, 0);
      assert.equal(visibleDoc(doc).sections.length, 1, "blank module is absent from the paper");
      assert.equal(parse(serializer.serializeResume(doc)).sections[1].title, title, "empty projects survive reopening");
      const removed = { ...doc, sections: doc.sections.slice(0, 1) };
      assert.equal(parse(serializer.serializeResume(removed)).sections.length, 1, "deleted projects stay deleted");
    }
    const research = createResumeSkeleton("research", language);
    assert.ok(research.sections.some(section => section.title === title), "research resumes include projects");
    const oldResearch = { ...research, sections: research.sections.filter(section => section.title !== title) };
    assert.deepEqual(parseResumeWithSkeleton(serializer.serializeResume(oldResearch)), oldResearch, "older skeletons and deleted project modules retain their structure");
  }
  const emptyCustom = { name: "林一帆", contacts: [], sections: [{ title: "个人作品", richText: true, entries: [], loose: [] }] };
  assert.equal(parseResume(serializer.serializeResume(emptyCustom)).sections[0]?.title, "个人作品", "optional modules also survive when explicitly added");
  assert.equal(prepareResumeImport("", "zh"), "", "empty input stays empty");
  // A project may be saved before dates (or even its name) are filled in.
  for (const parse of [parseResume, parseResumeWithSkeleton]) {
    for (const title of ["项目经历", "Projects", "工作经历", "教育经历", "校园经历", "实习经历"]) {
      for (const partial of [
        { head: "星图项目", meta: "" },
        { head: "", role: "产品负责人", meta: "" },
        { head: "", dept: "平台组", city: "杭州", meta: "" },
        { head: "", meta: "2024" },
        { head: "星图项目", meta: "筹备中" },
        { head: "", meta: "" },
      ]) {
        const entries = [
          { head: "上一段经历", role: "负责人", meta: "2022 - 2023", bullets: ["完成初版。"] },
          { ...partial, bullets: ["保留 **关键描述** 与 [作品](https://example.test/project)。"] },
          { head: "下一段经历", meta: "2025 - 至今", bullets: ["继续迭代。"] },
        ];
        const source = { name: "林一帆", contacts: [], sections: [{ title, entries, loose: [] }] };
        let text = serializer.serializeResume(source);
        for (let round = 0; round < 3; round++) {
          const parsed = parse(text);
          assert.equal(parsed.sections.length, 1, `${title}: no extra sections after save`);
          const restored = parsed.sections[0].entries;
          assert.equal(restored.length, 3, `${title}: partial entry survives save/reopen`);
          for (let i = 0; i < entries.length; i++) {
            for (const key of ["head", "role", "dept", "city", "meta"])
              assert.equal(restored[i][key] ?? "", entries[i][key] ?? "", `${title}: ${key} stays in its field`);
            assert.deepEqual(restored[i].bullets, entries[i].bullets);
          }
          text = serializer.serializeResume(parsed);
        }
      }
    }
    for (const title of ["项目经历", ""]) {
      const blank = { name: "", contacts: [], sections: [{ title, loose: [], entries: [{ head: "", meta: "", bullets: [] }] }] };
      const restoredBlank = parse(serializer.serializeResume(blank));
      assert.equal(restoredBlank.name, "");
      assert.equal(restoredBlank.sections[0]?.title, title);
      assert.equal(restoredBlank.sections[0]?.entries.length, 1, "even an empty new entry keeps its fields");
    }
    const skeleton = parse("林一帆\n\n个人总结\n研发协作\n- 保留总结内容。\n教育经历\n项目经历\n星图工具\n- 保留项目内容。\n校园经历\n技能及其他\n工具使用\n- 保留技能内容。\n");
    assert.equal(skeleton.sections.find(s => s.title === "项目经历")?.entries[0]?.head, "星图工具");
    assert.equal(skeleton.sections.find(s => s.title === "个人总结")?.entries.length, 0);
    if (parse === parseResumeWithSkeleton) assert.equal(skeleton.sections.find(s => s.title === "技能及其他")?.entries.length, 0);
    const list = parse("林一帆\n\n项目经历\n- 名称｜角色｜团队｜城市｜日期\n- 仅正文列表，不创建项目。\n");
    assert.equal(list.sections[0].entries.length, 0, "list rows with pipes remain body text");
    const recovered = parse("林一帆\n\n项目经历\n**星图工具**\n- 个人项目：[星图工具](https://example.test/project)，持续维护。\n");
    assert.equal(recovered.sections[0].entries[0]?.head, "星图工具", "legacy undated project regains fields");
    assert.deepEqual(recovered.sections[0].entries[0].bullets, ["个人项目：[星图工具](https://example.test/project)，持续维护。"]);
    for (const title of ["专业技能", "我的项目记录"]) {
      const prose = parse(`林一帆\n\n## ${title}\n**研发协作**\n- 描述仍然是富文本。\n`);
      assert.equal(prose.sections[0].entries.length, 0, "ordinary rich-text modules keep their shape");
    }
  }
  const legacyText = "# 林一帆\n\n## ⼯作经历\n星澜科技｜产品经理｜2023–2024\n- 全球增⻓战略，2024⻰年；跨部⻔协作、⻛险评估与目标对⻬。\n";
  const cleanText = "# 林一帆\n\n## 工作经历\n星澜科技｜产品经理｜2023–2024\n- 全球增长战略，2024龙年；跨部门协作、风险评估与目标对齐。\n";
  assert.equal(normalizeResumeCharacters(legacyText), cleanText);
  assert.equal(normalizeResumeCharacters("ＡＢＣ（全角） ① ㎏ ℝ **格式** [c]"), "ＡＢＣ（全角） ① ㎏ ℝ **格式** [c]", "do not broadly normalize punctuation, symbols or formatting");
  for (const parse of [parseResume, parseResumeWithSkeleton]) {
    assert.deepEqual(parse(legacyText), parse(cleanText), "stored documents and pasted text must use ordinary CJK glyphs");
    const saved = serializer.serializeResume(parse(legacyText));
    assert.ok(saved.includes("增长战略") && saved.includes("龙年"));
    assert.doesNotMatch(saved, /[\u2e80-\u2fdf]/u);
    assert.deepEqual(parse(saved), parse(serializer.serializeResume(parse(cleanText))));
  }
  const imported = await readResumeFile(new File([legacyText], "resume.txt", { type: "text/plain" }));
  assert.equal(imported.ok, true);
  assert.equal(imported.text, cleanText);
  const tokens = inline.inlineTokens(
    "普通 **粗体** *斜体* ***粗斜体*** [**作品集**](https://example.com/work)"
  );
  assert.deepEqual(
    tokens.map(({ t, s, bold, italic }) => ({ t, s, bold: !!bold, italic: !!italic })),
    [
      { t: "text", s: "普通 ", bold: false, italic: false },
      { t: "text", s: "粗体", bold: true, italic: false },
      { t: "text", s: " ", bold: false, italic: false },
      { t: "text", s: "斜体", bold: false, italic: true },
      { t: "text", s: " ", bold: false, italic: false },
      { t: "text", s: "粗斜体", bold: true, italic: true },
      { t: "text", s: " ", bold: false, italic: false },
      { t: "link", s: "作品集", bold: true, italic: false },
    ]
  );

  const nested = inline.inlineTokens("**外层粗体与 *内层粗斜体***");
  assert.equal(nested.map((token) => token.s).join(""), "外层粗体与 内层粗斜体");
  assert.equal(nested.at(-1)?.bold, true);
  assert.equal(nested.at(-1)?.italic, true);

  const malformed = "未闭合 *斜体";
  assert.equal(inline.inlineTokens(malformed).map((token) => token.s).join(""), malformed);
  assert.equal(inline.inlineTokens("字面 \\* 星号").map((token) => token.s).join(""), "字面 * 星号");
  assert.equal(inline.normalizeInlineSource("*******"), "");
  assert.equal(inline.normalizeInlineSource("\\*\\*\\*"), "");
  assert.equal(inline.normalizeInlineSource("  **  **  "), "");
  assert.equal(inline.normalizeInlineSource("*"), "*");
  assert.equal(inline.normalizeInlineSource("满意度 *****"), "满意度 *****");
  assert.equal(
    inline.normalizeInlineSource("个人博客： ****http://ungetsu.net/"),
    "个人博客： http://ungetsu.net/"
  );
  assert.equal(
    inline.normalizeInlineSource("个人博客： \\*\\*\\*\\*http://ungetsu.net/"),
    "个人博客： http://ungetsu.net/"
  );
  assert.equal(
    inline.inlineTokens("个人博客： ****http://ungetsu.net/").map((token) => token.s).join(""),
    "个人博客： http://ungetsu.net/"
  );
  assert.equal(
    inline.normalizeInlineSource("满意度 ****，作品见 http://ungetsu.net/"),
    "满意度 ****，作品见 http://ungetsu.net/"
  );
  assert.equal(
    inline.normalizeInlineSource("Awards: AI Produ****ct Practice Award, 2024"),
    "Awards: AI Product Practice Award, 2024"
  );
  assert.equal(
    inline.normalizeInlineSource("Languages: Mandarin; Eng****lish"),
    "Languages: Mandarin; English"
  );
  assert.equal(
    inline.normalizeInlineSource("用户真实输入 Produ\\*\\*\\*\\*ct"),
    "用户真实输入 Produ\\*\\*\\*\\*ct"
  );
  assert.equal(inline.normalizeInlineSource("合法 **粗体** 与 *斜体*"), "合法 **粗体** 与 *斜体*");
  const cleanedOnSave = serializer.serializeResume({
    name: "",
    contacts: [],
    sections: [{
      title: "作品集",
      entries: [],
      loose: ["个人博客： ****http://ungetsu.net/", "满意度 *****"],
    }],
  });
  assert.match(cleanedOnSave, /个人博客： http:\/\/ungetsu\.net\//u);
  assert.doesNotMatch(cleanedOnSave, /\*{4}http/u);
  assert.match(cleanedOnSave, /满意度 \*{5}/u);

  let edit = inline.toggleInlineMark("正文", 0, 2, "bold");
  assert.deepEqual(edit, { text: "**正文**", start: 2, end: 4 });
  assert.equal(inline.selectionHasInlineMark(edit.text, edit.start, edit.end, "bold"), true);
  edit = inline.toggleInlineMark(edit.text, edit.start, edit.end, "bold");
  assert.deepEqual(edit, { text: "正文", start: 0, end: 2 });

  const acrossLink = inline.setInlineMarkRange(
    "主导[数据看板](https://example.com/case)重构",
    0,
    5,
    "bold",
    true
  );
  assert.equal(acrossLink, "**主导**[**数据**看板](https://example.com/case)重构");
  assert.equal(inline.inlineTokens(acrossLink).map((token) => token.s).join(""), "主导数据看板重构");

  const caret = inline.toggleInlineMark("正文", 2, 2, "italic");
  assert.deepEqual(caret, { text: "正文", start: 2, end: 2 });
  assert.equal(inline.setInlineMarkRange("正文", 1, 1, "bold", true), "正文");
  assert.equal(inline.setInlineMarkRange("**正文**", 3, 3, "bold", false), "**正文**");

  const linked = inline.upsertInlineLink("作品集", 0, 3, "作品集", "example.com/work");
  assert.ok(linked);
  assert.equal(linked.text, "[作品集](https://example.com/work)");
  assert.deepEqual(inline.editableLinkAt(linked.text, linked.start, linked.end), {
    from: 0,
    to: linked.text.length,
    label: "作品集",
    href: "https://example.com/work",
    markdown: true,
  });
  assert.deepEqual(inline.removeInlineLink(linked.text, linked.start, linked.end), {
    text: "作品集",
    start: 0,
    end: 3,
  });

  assert.equal(inline.normalizeResumeHref("hr@example.com"), "mailto:hr@example.com");
  assert.deepEqual(
    inline.inlineTokens("[联系我](mailto:hr@example.com)").map(({ t, s, href }) => ({ t, s, href })),
    [{ t: "link", s: "联系我", href: "mailto:hr@example.com" }]
  );
  assert.equal(inline.normalizeResumeHref("javascript:alert(1)"), null);
  assert.equal(inline.upsertInlineLink("危险", 0, 2, "危险", "data:text/html,x"), null);
  assert.equal(inline.stripInlineFormatting("**粗体**、*斜体*、[作品](https://example.com)"), "粗体、斜体、作品");

  assert.deepEqual(
    fields.displayContacts([
      "现居城市：上海",
      "邮箱：caspian@example.com",
      "电话：186 0000 0000",
      "个人网站：https://example.com",
      "微信公众号：Caspian",
    ]),
    ["电话：186 0000 0000", "邮箱：caspian@example.com", "现居城市：上海", "个人网站：https://example.com", "微信公众号：Caspian"]
  );
  assert.deepEqual(
    fields.displayContactGroups([
      "现居城市：上海",
      "邮箱：caspian@example.com",
      "电话：186 0000 0000",
      "个人网站：https://example.com",
      "微信公众号：Caspian",
    ]),
    {
      primary: ["电话：186 0000 0000", "邮箱：caspian@example.com", "现居城市：上海"],
      secondary: ["个人网站：https://example.com", "微信公众号：Caspian"],
    }
  );
  for (const website of ["个人网站：https://portfolio.example.com", "Website: https://portfolio.example.com", "作品集：https://portfolio.example.com", "https://portfolio.example.com"]) {
    const source = ["186 0000 0000", website, "Github: https://github.com/example"];
    const editable = fields.readContactFields(source);
    assert.equal(editable.site, website, "网站标签在输入框中可见、可编辑");
    assert.deepEqual(fields.writeContactFields(source, editable), source, "未改的标签和网址逐字保留");
    const bare = fields.writeContactFields(source, { ...editable, site: "https://portfolio.example.com" });
    assert.equal(fields.displayContactGroups(bare).secondary[0], "https://portfolio.example.com", "用户删除标签后不从旧稿补回");
    const relabelled = fields.writeContactFields(bare, { ...fields.readContactFields(bare), site: "Portfolio: https://portfolio.example.com" });
    assert.equal(fields.displayContactGroups(relabelled).secondary[0], "Portfolio: https://portfolio.example.com", "用户添加或修改标签后按原文显示");
    const reopened = parseResume(serializer.serializeResume({ name: "林一帆", contacts: relabelled, sections: [] }));
    assert.equal(fields.readContactFields(reopened.contacts).site, "Portfolio: https://portfolio.example.com", "保存往返后保留用户选择的标签");
  }
  const legacyMarkdownContacts = [
    "电话：186 0000 0000",
    "[caspian@example.com](mailto:caspian@example.com)",
    "现居城市：上海",
  ];
  const legacyMarkdownFields = fields.readContactFields(legacyMarkdownContacts);
  assert.equal(legacyMarkdownFields.email, "caspian@example.com");
  assert.deepEqual(fields.writeContactFields(legacyMarkdownContacts, legacyMarkdownFields), legacyMarkdownContacts);
  assert.deepEqual(fields.displayContacts(legacyMarkdownContacts), legacyMarkdownContacts);

  console.log("check-resume-richtext: PASS（解析、选区、快捷格式、链接安全、清除格式与成品联系方式）");
} finally {
  await vite.close();
}
