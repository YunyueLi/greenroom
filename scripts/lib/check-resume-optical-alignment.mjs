export async function checkResumeOpticalAlignment(page, readPdf, bad, dump, pdfjs) {
  const results = await page.evaluate(async () => {
    const { default: { createElement } } = await import("/node_modules/.vite/deps/react.js");
    const { default: { createRoot } } = await import("/node_modules/.vite/deps/react-dom_client.js");
    const { ResumeSheet, SHEET_DEFAULT } = await import("/src/components/ResumeSheet.tsx");
    const { alignResumeTypography } = await import("/src/lib/resume-typography.ts");
    const { createPdfFromPages } = await import("/src/lib/resume-pdf.ts");
    const { preparePdfFonts } = await import("/src/lib/resume-pdf-fonts.ts");
    const { snapshotPage } = await import("/src/lib/resume-pdf-dom.ts");
    await import("/src/styles/sheet.css");
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
    const doc = {
      name: "排版核对样本",
      contacts: ["电话：138-0000-0000", "邮箱：demo@example.com", "上海", "个人网站：https://example.com/", "GitHub：https://github.com/example", "X：https://x.com/example"],
      sections: [
        { title: "项目经历", loose: [], entries: [{ head: "示例产品 Demo 2026", role: "产品经理 / AI", meta: "2024.01–至今", bullets: [
          "项目 Demo 55 AI GitHub，建立可验证的产品流程。", "项目 gyp 99 H012，保留词内统一基线。",
          "链接：[**产品 Demo gyp 2026**](https://example.com/project)，正文及粗体链接一致。",
          "编号 Demo 2026", "没有记号 Demo 2026",
        ], fmt: [null, null, null, { list: "ol" }, { list: "none" }] }] },
        { title: "教育经历", loose: [], entries: [{ head: "山东大学", role: "金融 / 本科", meta: "2019.09–2023.06", bullets: ["GPA：90/100，排名 1/125。"] }] },
        { title: "其他", loose: ["散行 Demo 2026", "散行编号 Demo 2026"], looseFmt: [{ list: "ul" }, { list: "ol" }], entries: [] },
      ],
    };
    const encode = async blob => {
      const bytes = new Uint8Array(await blob.arrayBuffer());
      let str = "";
      for (let i = 0; i < bytes.length; i += 32768) str += String.fromCharCode(...bytes.subarray(i, i + 32768));
      return btoa(str);
    };
    const output = [];
    try {
      for (const variant of ["zh-song", "zh-hei", "zh-kai", "zh-fangsong", "en-charter", "en-business"]) {
        const font = variant === "en-business" ? "en-charter" : variant;
        for (const width of [960, 320]) {
          host.style.cssText = `width:${width}px;background:white;position:relative`;
          const language = font.startsWith("zh") ? "zh" : "en";
          const style = { ...SHEET_DEFAULT, font, size: 8.5, lh: 1.19, pad: 11, ...(variant === "en-business" ? {layoutProfile: "en-business"} : {}) };
          // React may commit after the next animation frame. Wait for the sheet's
          // first layout measurement so this variant has actually requested its fonts.
          await new Promise(resolve => root.render(createElement(ResumeSheet, {
            doc, style, scale: 1, language, onHeight: resolve,
          })));
          await document.fonts.ready;
          await frame();
          await frame();
          const sheet = host.querySelector(".sheet.is-page");
          alignResumeTypography(host);
          const before = { text: sheet.textContent, height: host.querySelector(".sheet-measure").scrollHeight, pages: host.querySelectorAll(".sheet.is-page").length };
          const signature = () => [...sheet.querySelectorAll(".sheet-latin, li, .sheet-school-tag")].map(e => e.getAttribute("style"));
          const original = JSON.stringify(signature());
          alignResumeTypography(host);
          const idempotent = original === JSON.stringify(signature());
          const scale = sheet.getBoundingClientRect().width / parseFloat(getComputedStyle(sheet).width);
          const canvas = document.createElement("canvas");
          canvas.lang = sheet.lang;
          const context = canvas.getContext("2d");
          const firstRange = el => {
            const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
            for (let node = walker.nextNode(); node; node = walker.nextNode()) {
              const i = node.textContent.search(/\S/);
              if (i < 0) continue;
              const range = document.createRange(); range.setStart(node, i); range.setEnd(node, i + 1);
              return { node, rect: range.getBoundingClientRect() };
            }
          };
          const inkCenter = (el, sample) => {
            const { node, rect } = firstRange(el);
            const cs = getComputedStyle(node.parentElement);
            context.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
            const m = context.measureText(sample);
            return rect.bottom / scale - m.fontBoundingBoxDescent + (m.actualBoundingBoxDescent - m.actualBoundingBoxAscent) / 2;
          };
          const li = sheet.querySelector(".sheet-bullets li");
          const latin = li.querySelector(".sheet-latin");
          const hanCenter = inkCenter(li, language === "zh" ? "国田中" : "Hx");
          const latinCenter = inkCenter(latin, "H0123456789");
          const marker = getComputedStyle(li, "::before");
          const bulletCenter = li.getBoundingClientRect().top / scale + parseFloat(marker.top) + parseFloat(marker.height) / 2;
          const tag = sheet.querySelector(".sheet-school-tag");
          const tagBox = tag?.getBoundingClientRect();
          const tagError = tagBox ? (tagBox.top + tagBox.bottom) / (2 * scale) - inkCenter(tag.parentElement.querySelector(".sheet-entry-n"), "国田中") : 0;
          const contactRows = [...sheet.querySelectorAll(".sheet-contacts")].map(row => [...row.children].map(el => {
            const marker = document.createElement("i");
            marker.style.cssText = "display:inline-block;width:0;height:0;vertical-align:baseline";
            el.append(marker); const baseline = marker.getBoundingClientRect().top / scale; marker.remove(); return baseline;
          }));
          const resolve = await preparePdfFonts([sheet]);
          const snapshot = snapshotPage(sheet, resolve);
          const underlines = snapshot.runs.filter(run => run.underline).map(run => {
            const size = run.size * run.asset.adjust * 0.75;
            return { text: run.text, thickness: Math.max(0.35, size * 0.045),
              color: `#${[run.color.r,run.color.g,run.color.b].map(c => Math.round(c * 255).toString(16).padStart(2,"0")).join("")}`,
              opacity: Math.min(0.72, run.opacity * run.color.a),
              bounds: [run.x * 0.75, run.baseline * 0.75 + size * 0.13, (run.x + run.width) * 0.75] };
          });
          const continuousLinks = [...sheet.querySelectorAll(".sheet-link")].every(el => getComputedStyle(el).textDecorationSkipInk === "none");
          const blob = await createPdfFromPages([sheet], "排版核对", language);
          const numberTops = [...sheet.querySelectorAll(".rl-ol")].map(el => ({actual: parseFloat(getComputedStyle(el, "::before").top), expected:parseFloat(getComputedStyle(el).getPropertyValue("--sh-number-shift")) || 0}));
          output.push({ font: variant, width, language, idempotent, before, numberTops,
            after: { text: sheet.textContent, height: host.querySelector(".sheet-measure").scrollHeight, pages: host.querySelectorAll(".sheet.is-page").length },
            latinError: latinCenter - hanCenter, bulletError: bulletCenter - hanCenter, tagError,
            contactRows, underlines, continuousLinks, shifts: [...sheet.querySelectorAll(".sheet-latin")].map(e => parseFloat(getComputedStyle(e).top) || 0),
            tagTextUnshifted: !tag?.querySelector(".sheet-latin"),
            dividers: sheet.querySelectorAll(".sheet-contact-divider").length,
            textDividers: [...sheet.querySelectorAll(".sheet-contact-divider")].every(el => el.textContent === "|" && getComputedStyle(el).color === "rgb(0, 0, 0)" && getComputedStyle(el).fontSize === getComputedStyle(el.parentElement).fontSize),
            snapshot: snapshot.runs.map(run => ({text:run.text,
              x: run.x + run.asset.font.layout(run.text.match(/^\s*/)[0]).advanceWidth / run.asset.font.unitsPerEm * run.size * run.asset.adjust,
              baseline:run.baseline,size:run.size})),
            b64: await encode(blob) });
        }
      }
      return output;
    } finally { root.unmount(); host.remove(); }
  });
  for (const result of results) {
    const label = `${result.font}/${result.width}`;
    if (!result.idempotent) bad(`${label}: optical adjustment is not idempotent`);
    if (JSON.stringify(result.before) !== JSON.stringify(result.after)) bad(`${label}: PDF changed text, height or pagination: ${JSON.stringify({ before: result.before, after: result.after })}`);
    if (result.language === "zh" && Math.abs(result.latinError) > 0.12) bad(`${label}: Latin ink center delta ${result.latinError}px`);
    if (Math.abs(result.bulletError) > 0.12) bad(`${label}: bullet ink center delta ${result.bulletError}px`);
    if (result.language === "zh" && Math.abs(result.tagError) > 0.12) bad(`${label}: school badge center delta ${result.tagError}px`);
    if (!result.tagTextUnshifted) bad(`${label}: school badge digits were shifted separately`);
    for (const number of result.numberTops) if (Math.abs(number.actual - number.expected) > 0.01) bad(`${label}: numbered marker position was overridden by bullet styles`);
    if (result.language === "en" && result.shifts.some(n => n !== 0)) bad(`${label}: English-only typography shifted`);
    for (const row of result.contactRows) if (Math.max(...row) - Math.min(...row) > 0.12) bad(`${label}: contact baselines differ`);
    if (result.dividers !== 4) bad(`${label}: contact divider count ${result.dividers}`);
    if (!result.textDividers) bad(`${label}: contact separators must be black text in the row font size`);
    if (!result.underlines.some(run => run.text.includes("Demo"))) bad(`${label}: nested bold link lost underline`);
    if (!result.continuousLinks) bad(`${label}: preview underlines must stay continuous beneath descenders`);
    const bytes = Buffer.from(result.b64, "base64");
    await dump(`resume-optical-${result.font}-${result.width}.pdf`, bytes);
    const pdf = await readPdf(bytes);
    if (pdf.length !== result.before.pages) bad(`${label}: exported page count differs`);
    const text = pdf.flatMap(p => p.items.map(t => t.str)).join("").replace(/\s/g, "");
    if ((text.match(/\|/g) ?? []).length !== 4) bad(`${label}: PDF contact separator glyphs missing or duplicated`);
    if (!text.includes("项目Demo55AIGitHub") || !text.includes("产品Demogyp2026")) bad(`${label}: mixed text order or copy changed`);
    if (!pdf[0].links.some(link => link.uri === "https://example.com/project")) bad(`${label}: bold link target lost`);
    const loading = pdfjs.getDocument({data: new Uint8Array(bytes), verbosity: 0});
    try {
      const p = await (await loading.promise).getPage(1);
      const ops = await p.getOperatorList();
      let color, thickness, opacity = 1;
      const stack = [];
      const paintedLines = [];
      for (let i = 0; i < ops.fnArray.length; i++) {
        const op = ops.fnArray[i], args = ops.argsArray[i];
        if (op === pdfjs.OPS.save) stack.push({color, thickness, opacity});
        if (op === pdfjs.OPS.restore) ({color, thickness, opacity} = stack.pop());
        if (op === pdfjs.OPS.setStrokeRGBColor) color = args[0];
        if (op === pdfjs.OPS.setLineWidth) thickness = args[0];
        if (op === pdfjs.OPS.setGState) for (const [key, value] of args[0]) if (key === "CA") opacity = value;
        if (op !== pdfjs.OPS.constructPath || !result.underlines.some(line => line.color === color) || args[0] !== pdfjs.OPS.stroke) continue;
        const bounds = args[2];
        if (bounds) paintedLines.push({ bounds: [...bounds], color, thickness, opacity });
      }
      if (paintedLines.length !== result.underlines.length) bad(`${label}: actual PDF underline paths are missing or fragmented`);
      for (const expected of result.underlines) {
        const actual = paintedLines.find(line => expected.bounds.every((value, index) => Math.abs(value - line.bounds[index]) < 0.02));
        if (!actual) bad(`${label}: actual PDF underline position or continuity differs from the original PDF formula`);
        else if (actual.color !== expected.color || Math.abs(actual.thickness - expected.thickness) > 0.001 || Math.abs(actual.opacity - expected.opacity) > 0.001) {
          bad(`${label}: actual PDF underline color, thickness or opacity differs from the original PDF formula`);
        }
      }
    } finally { await loading.destroy(); }
    for (const run of result.snapshot.filter(run => /Demo|GitHub|55|99/.test(run.text))) {
      const candidates = pdf[0].items.filter(t => t.str.includes(run.text.trim()) && Math.abs(t.x - run.x * 0.75) < 1);
      const error = t => Math.abs(pdf[0].size.height - t.y - run.baseline * 0.75);
      const item = candidates.sort((a, b) => error(a) - error(b))[0];
      if (item && error(item) > 0.15) bad(`${label}: PDF baseline differs for ${run.text}`);
    }
  }
  console.log(`Optical alignment: ${results.length} font/viewport cases checked.`);
}
