/** CSS border areas must survive export, including fractional positions and scaled previews. */
export async function checkPdfBorders(page, pdfjs, bad, dump) {
  const samples = await page.evaluate(async () => {
    const { createPdfFromPages } = await import("/src/lib/resume-pdf.ts");
    const host = document.createElement("div");
    host.style.cssText = "position:fixed;left:0;top:0;width:600px;height:800px;--sh-w:600;--sh-h:800;transform-origin:0 0;background:white";
    const sides = ["top", "right", "bottom", "left"];
    for (let i = 0; i < 16; i++) {
      const el = document.createElement("div");
      el.dataset.side = sides[i % 4];
      el.style.cssText = `position:absolute;left:${40 + i / 16}px;top:${30 + i * 43.23}px;width:500px;height:20px;box-sizing:border-box;border-${el.dataset.side}:.6pt solid #16181a`;
      host.append(el);
    }
    document.body.append(host);
    try {
      const results = [];
      for (const scale of [0.75, 0.9, 1, 1.25]) {
        host.style.transform = `scale(${scale})`;
        const origin = host.getBoundingClientRect();
        const expected = [...host.children].map(el => {
          const r = el.getBoundingClientRect(), side = el.dataset.side;
          const cs = getComputedStyle(el);
          const thickness = parseFloat(cs.getPropertyValue(`border-${side}-width`));
          let left = (r.left - origin.left) / scale, top = (r.top - origin.top) / scale;
          let right = (r.right - origin.left) / scale, bottom = (r.bottom - origin.top) / scale;
          if (side === "top") bottom = top + thickness;
          if (side === "right") left = right - thickness;
          if (side === "bottom") top = bottom - thickness;
          if (side === "left") right = left + thickness;
          return [left, top, right, bottom].map(value => value * 72 / 96);
        });
        const blob = await createPdfFromPages([host], "Border regression", "en");
        results.push({ scale, expected, bytes: [...new Uint8Array(await blob.arrayBuffer())] });
      }
      return results;
    } finally { host.remove(); }
  });
  for (const { scale, expected, bytes } of samples) {
    await dump(`resume-borders-${scale}.pdf`, Buffer.from(bytes));
    const task = pdfjs.getDocument({ data: new Uint8Array(bytes), verbosity: 0 });
    try {
      const pdfPage = await (await task.promise).getPage(1);
      const operators = await pdfPage.getOperatorList();
      let color;
      const borders = [];
      for (let i = 0; i < operators.fnArray.length; i++) {
        const op = operators.fnArray[i], args = operators.argsArray[i];
        if (op === pdfjs.OPS.setFillRGBColor) color = args[0];
        if (op !== pdfjs.OPS.constructPath || color !== "#16181a") continue;
        if (args[0] !== pdfjs.OPS.fill) bad(`Border ${scale}: thin CSS borders must retain their filled area without stroke enhancement`);
        borders.push([...args[2]]);
      }
      if (borders.length !== expected.length) bad(`Border ${scale}: ${borders.length}/${expected.length} border areas exported`);
      for (const [index, bounds] of borders.entries()) {
        if (!expected[index] || bounds.some((value, axis) => Math.abs(value - expected[index][axis]) > 0.01)) {
          bad(`Border ${scale}/${index}: PDF border lies outside its CSS area (${bounds} vs ${expected[index]})`);
        }
      }
    } finally { await task.destroy(); }
  }
}
