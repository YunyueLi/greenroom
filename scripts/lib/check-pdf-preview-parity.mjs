/* System fonts and embedded fonts can have different metrics. Exercise a dense
   preview with a narrower installed face, including pages created after layout. */
export async function checkPdfPreviewParity(page, readPdf, bad, dump) {
  const cases = await page.evaluate(async () => {
    const { default: { createElement } } = await import("/node_modules/.vite/deps/react.js");
    const { default: { createRoot } } = await import("/node_modules/.vite/deps/react-dom_client.js");
    const { ResumeSheet, SHEET_DEFAULT } = await import("/src/components/ResumeSheet.tsx");
    await import("/src/styles/sheet.css");
    const { createResumePdfBlob, createPdfFromPages } = await import("/src/lib/resume-pdf.ts");
    const fontUrl = "/node_modules/@expo-google-fonts/noto-serif-sc/400Regular/NotoSerifSC_400Regular.ttf";
    const face = document.createElement("style");
    face.textContent = `@font-face { font-family: SimSun; src: url(${JSON.stringify(fontUrl)}); size-adjust: 85%; }`;
    document.head.append(face);
    await document.fonts.load('12px SimSun');
    const host = document.createElement("div");
    host.style.cssText = "width:794px;position:relative;background:white";
    document.body.append(host);
    const root = createRoot(host);
    const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
    const style = { ...SHEET_DEFAULT, font: "zh-song", size: 10, lh: 1.38, pad: 12 };
    const line = i => `PARITY${String(i).padStart(3, "0")}END：负责虚构产品的需求研究与跨团队交付，建立可验证的评测流程，持续核对用户反馈、质量指标和验收结果。`;
    const makeDoc = count => ({ name: "虚构分页样本", contacts: [], sections: [{ title: "工作经历", loose: [], entries: Array.from({length:Math.ceil(count / 3)}, (_, group) => ({ head: `示例公司 ${group + 1}`, role: "产品经理", meta: "2024 至今", bullets: Array.from({length:Math.min(3, count - group * 3)}, (_, i) => line(group * 3 + i)) })) }] });
    const render = async doc => {
      root.render(createElement(ResumeSheet, { doc, style, scale: 1, language: "zh" }));
      await frame();
      await document.fonts.ready;
      let previous = "";
      let same = 0;
      for (let i = 0; i < 120; i++) {
        await frame();
        const pages = [...host.querySelectorAll(".sheet.is-page")];
        const flow = pages[0]?.querySelector(".sheet-flow");
        const signature = `${pages.length}:${flow?.scrollWidth}:${host.querySelector(".sheet-measure")?.scrollHeight}`;
        same = signature === previous ? same + 1 : 0;
        previous = signature;
        if (pages.length && same >= 3) return pages;
      }
      throw new Error("Preview pagination did not settle");
    };
    const encode = async blob => {
      const bytes = new Uint8Array(await blob.arrayBuffer());
      let value = "";
      for (let i = 0; i < bytes.length; i += 32768) value += String.fromCharCode(...bytes.subarray(i, i + 32768));
      return btoa(value);
    };
    try {
      let lo = 1, hi = 60;
      while (lo < hi) {
        const n = Math.ceil((lo + hi) / 2);
        if ((await render(makeDoc(n))).length === 1) lo = n;
        else hi = n - 1;
      }
      const results = [];
      for (const count of [lo, lo * 2 + 3]) {
        const doc = makeDoc(count);
        const pages = await render(doc);
        const expectedPages = pages.length;
        for (const mode of ["workflow", "visible-pages"]) {
          const blob = mode === "workflow"
            ? await createResumePdfBlob({doc, style, language:"zh"})
            : await createPdfFromPages(pages, doc.name, "zh");
          results.push({ mode, count, expectedPages, expectedLines: Array.from({length:count}, (_, i) => line(i)), b64:await encode(blob) });
        }
      }
      return results;
    } finally {
      root.unmount();
      host.remove();
      face.remove();
    }
  });
  for (const result of cases) {
    const bytes = Buffer.from(result.b64, "base64");
    const pages = await readPdf(bytes);
    const label = `${result.mode}/${result.expectedPages}p`;
    await dump(`resume-preview-parity-${result.mode}-${result.expectedPages}p.pdf`, bytes);
    if (pages.length !== result.expectedPages) bad(`${label}: preview has ${result.expectedPages} pages but PDF has ${pages.length}`);
    const all = pages.flatMap(p => p.items.map(t => t.str)).join("").replace(/\s/g, "");
    for (let i = 0; i < result.count; i++) {
      const marker = `PARITY${String(i).padStart(3, "0")}END`;
      const occurrences = all.split(marker).length - 1;
      if (occurrences !== 1) bad(`${label}: ${marker} appears ${occurrences} times instead of once`);
      if (!all.includes(result.expectedLines[i].replace(/\s/g, ""))) bad(`${label}: ${marker} has truncated content`);
    }
    for (const [index, p] of pages.entries()) {
      if (!p.items.some(t => t.str.includes("PARITY"))) bad(`${label}: page ${index + 1} has no resume content`);
    }
  }
}
