/** Long synthetic English fields use the production sheet and PDF exporter. */
export async function checkEnglishHeaderLayout({ page, readPdf, dump, bad, out }) {
  const doc = { name: 'Alex Chen', contacts: ['Shanghai', 'alex@example.com'], sections: [
      { title: 'Experience', loose: [], entries: [
          { head: 'miHoYo', role: 'Senior Product Manager for AI Research and Enterprise Collaboration', dept: 'Intelligent Platforms and Global Product Strategy', city: 'Shanghai', meta: 'Jun 2023 – Present', bullets: ['Led product discovery, evaluation and delivery across multiple teams.'] },
          { head: 'Harbor Systems', role: 'Senior Product Manager', dept: 'Workflow Products', city: 'Shenzhen', meta: 'Sep 2020 – May 2023', bullets: ['Turned research into measurable product improvements.'] },
          ...Array.from({ length: 6 }, (_, i) => ({ head: `Lattice Research ${i + 1}`, role: 'Product Lead', city: 'Singapore', meta: 'Jan 2018 – Aug 2020', bullets: Array.from({ length: 4 }, (_, j) => `Flow${i}${j}: Designed dependable collaboration workflows, validated customer needs and coordinated delivery with research, engineering and operations teams.`) }))
        ] },
      { title: 'Education', loose: [], entries: [
          { head: 'Nanyang Technological University', role: 'Applied Economics and International Business', dept: "Master's", city: 'Singapore', meta: 'Sep 2022 – Jun 2024', bullets: ['GPA: 3.9/4.0; completed a research project in product analytics.'] },
          { head: 'Starlight International University', role: 'International Business', dept: "Bachelor's", city: 'Shanghai Metropolitan Area and International Research Collaboration Campus', meta: 'Sep 2018 – Jun 2022', bullets: [] },
          { head: 'Harbor Institute', role: 'Applied Systems', dept: 'Postgraduate Diploma in Technology and Public Policy', city: '', meta: 'Sep 2017 – Jun 2018', bullets: [] }
        ] },
      { title: 'Skills', loose: ['Product strategy, user research, AI evaluation, SQL, TypeScript'], entries: [] }
    ] };
  await page.evaluate(async () => {
    const { default: React } = await import('/node_modules/.vite/deps/react.js');
    const { default: { createRoot } } = await import('/node_modules/.vite/deps/react-dom_client.js');
    const { ResumeSheet } = await import('/src/components/ResumeSheet.tsx');
    await import('/src/styles/sheet.css');
    const host = document.createElement('div');
    host.id = 'english-layout-regression';
    document.body.replaceChildren(host);
    document.body.style.cssText = 'margin:0;background:#e8e8e8;';
    const root = createRoot(host);
    window.layoutRender = (doc, style, language = 'en') => root.render(React.createElement(ResumeSheet, { doc, style, language }));
    window.layoutUnmount = () => root.unmount();
  });
  const inspect = () => {
    const sheet = document.querySelector('#english-layout-regression .sheet-measure');
    const errors = [];
    const glyphs = node => {
      if (!node)
        return [];
      const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
      const boxes = [];
      while (walker.nextNode()) {
        if (!walker.currentNode.textContent.trim())
          continue;
        const range = document.createRange();
        range.selectNodeContents(walker.currentNode);
        boxes.push(...[...range.getClientRects()].filter(r => r.width > 0 && r.height > 0));
      }
      return boxes;
    };
    if (!sheet)
      return { errors: ['missing measure sheet'] };
    const bound = sheet.getBoundingClientRect();
    if (getComputedStyle(sheet).fontFamily.startsWith('Charter') && ![...document.fonts].some(f => f.family.replaceAll('"', '') === 'Charter' && f.status === 'loaded'))
      errors.push('Charter font not loaded');
    for (const entry of sheet.querySelectorAll('.sheet-entry')) {
      const name = entry.querySelector('.sheet-entry-n');
      const city = entry.querySelector('.sheet-entry-loc');
      if (entry.classList.contains('is-degree-first')) {
        const bullets = entry.querySelector('.sheet-bullets');
        const main = entry.querySelector('.sheet-entry-main');
        if (bullets && Math.abs(bullets.getBoundingClientRect().left - main.getBoundingClientRect().left) > 1)
          errors.push('Education bullet indentation does not follow the school column');
      }
      if (city && city.getBoundingClientRect().width > 46 * 96 / 25.4 + 1) errors.push('City exceeds its original 46mm width cap');
      if (sheet.classList.contains('e-one') && sheet.classList.contains('rp-center') && !entry.classList.contains('is-degree-first')) {
        const header = entry.querySelector('.sheet-entry-h')?.getBoundingClientRect();
        const role = entry.querySelector('.sheet-entry-w')?.getBoundingClientRect();
        if (header && role && Math.abs((role.left + role.right - header.left - header.right) / 2) > 1)
          errors.push(`${name.textContent}: role is not centered on the full header`);
      }
      const groups = ['.sheet-entry-identity', '.sheet-entry-w', '.sheet-entry-m', '.sheet-entry-degree', '.sheet-entry-loc'].map(sel => glyphs(entry.querySelector(sel)));
      for (let a = 0; a < groups.length; a++)
        for (let b = a + 1; b < groups.length; b++)
          if (groups[a].some(x => groups[b].some(y => Math.min(x.right, y.right) - Math.max(x.left, y.left) > 1 && Math.min(x.bottom, y.bottom) - Math.max(x.top, y.top) > 1)))
            errors.push(`${name.textContent}: overlapping text ${a}/${b}`);
      if (groups.flat().some(r => r.left < bound.left - 1 || r.right > bound.right + 1))
        errors.push(`${name.textContent}: text outside paper`);
      if (name.textContent === 'miHoYo' && new Set(glyphs(name).map(r => Math.round(r.top))).size !== 1)
        errors.push('miHoYo split into multiple lines');
    }
    for (const section of sheet.querySelectorAll('.sheet-sec')) {
      const schoolStarts = [...section.querySelectorAll('.sheet-entry.is-degree-first .sheet-entry-main')].map(el => el.getBoundingClientRect().left);
      if (schoolStarts.length && Math.max(...schoolStarts) - Math.min(...schoolStarts) > 1)
        errors.push('Different degree labels shift the shared school column');
    }
    return { errors, pages: document.querySelectorAll('#english-layout-regression .sheet.is-page').length };
  };
  for (const entryLayout of ['one', 'two'])
  for (const font of ['en-charter', 'en-times'])
    for (const paperSize of ['a4', 'letter'])
      for (const entryRolePosition of ['center', 'after-company', 'before-date']) {
        const label = `${entryLayout}-${font}-${paperSize}-${entryRolePosition}`;
        const style = { font, ...(font === 'en-charter' || paperSize === 'letter' && entryRolePosition === 'after-company' ? { layoutProfile: 'en-business' } : {}), size: 10, lh: 1.38, pad: 14, paperSize, entryLayout, entryRolePosition, educationLayout: 'degree-first', titleFace: 'center', titleEdge: 'sides', headAlign: 'center' };
        await page.setViewport({ width: 1440, height: 1000, deviceScaleFactor: 1 });
        await page.evaluate((doc, style) => window.layoutRender(doc, style), doc, style);
        await page.waitForSelector('#english-layout-regression .sheet.is-page');
        await page.evaluate(async () => { await document.fonts.ready; await new Promise(requestAnimationFrame); await new Promise(requestAnimationFrame); });
        for (const width of [1440, 375]) {
          await page.setViewport({ width, height: 1000, deviceScaleFactor: 1 });
          await page.evaluate(async () => { await new Promise(requestAnimationFrame); await new Promise(requestAnimationFrame); });
          const result = await page.evaluate(inspect);
          for (const error of result.errors)
            bad(`${label}/${width}: ${error}`);
          if (out && entryRolePosition === 'center' && paperSize === 'a4')
            await page.screenshot({ path: `${out}/english-layout-${entryLayout}-${font}-${width}.png`, fullPage: true });
          if (out && entryLayout === 'one' && entryRolePosition === 'after-company' && paperSize === 'letter')
            await page.screenshot({ path: `${out}/english-reference-${font}-${width}.png`, fullPage: true });
        }
        const b64 = await page.evaluate(async (doc, style) => {
          const { createResumePdfBlob } = await import('/src/lib/resume-pdf.ts');
          const blob = await createResumePdfBlob({ doc, style, language: 'en', watermark: false });
          const bytes = new Uint8Array(await blob.arrayBuffer());
          let s = '';
          for (let i = 0; i < bytes.length; i += 0x8000)
            s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
          return btoa(s);
        }, doc, style);
        const bytes = Buffer.from(b64, 'base64');
        await dump(`english-layout-${label}.pdf`, bytes);
        const pages = await readPdf(bytes);
        const previewPages = await page.evaluate(() => document.querySelectorAll('#english-layout-regression .sheet.is-page').length);
        if (pages.length !== previewPages) bad(`${label}: PDF/preview page count differs ${pages.length}/${previewPages}`);
        if (pages.length < 2)
          bad(`${label}: long fixture did not exercise pagination`);
        const text = pages.flatMap(p => p.items.map(i => i.str)).join(' ');
        const pageTexts = pages.map(p => p.items.map(i => i.str).join(' '));
        let continuedEntries = 0;
        for (let i = 0; i < 6; i++) {
          const entryPages = new Set();
          for (let j = 0; j < 4; j++) {
            const marker = `Flow${i}${j}`;
            if (text.split(marker).length - 1 !== 1) bad(`${label}: lost or duplicated bullet ${marker}`);
            entryPages.add(pageTexts.findIndex(t => t.includes(marker)));
          }
          if (entryPages.size > 1) continuedEntries++;
          if (pageTexts.findIndex(t => t.includes(`Lattice Research ${i + 1}`)) !== pageTexts.findIndex(t => t.includes(`Flow${i}0`)))
            bad(`${label}: isolated entry heading ${i + 1}`);
        }
        // This fixed layout places the page boundary inside an entry. Other matrix
        // cases can legitimately land exactly between entries with different fonts.
        if (label === 'one-en-charter-letter-after-company' && !continuedEntries)
          bad(`${label}: whole entries still move to the next page instead of continuing between bullets`);
        for (const required of ['miHoYo', "Master's", "Bachelor's", 'Education', 'Skills'])
          if (!text.includes(required))
            bad(`${label}: missing PDF text ${required}`);
        for (const [index, p] of pages.entries()) {
          if (p.items.some(t => t.x < -1 || t.x + t.w > p.size.width + 1))
            bad(`${label}: PDF page ${index + 1} text outside paper`);
          for (let a = 0; a < p.items.length; a++)
            for (let b = a + 1; b < p.items.length; b++) {
              const x = p.items[a], y = p.items[b];
              if (Math.abs(x.y - y.y) < 1 && Math.min(x.x + x.w, y.x + y.w) - Math.max(x.x, y.x) > 1)
                bad(`${label}: PDF overlapping text ${x.str} / ${y.str}`);
            }
        }
      }
  // Short reference geometry must hold independently of font, template and work layout.
  // In particular: XCharter + no business profile is the real regression boundary.
  const educationDoc = { name: 'Alex Chen', contacts: ['alex@example.com'], sections: [{
    title: 'Education', loose: [], entries: [
      { head: 'Northbridge University', dept: 'M.A.', role: 'Economics', city: 'Asterfield', meta: 'Jul 2023 – Aug 2024', bullets: ['GPA: 3.8/4.0'] },
      { head: 'Harbor University', dept: 'B.A.', role: 'Japanese / Finance', city: 'Brookfield', meta: 'Sep 2019 – Jun 2023', bullets: ['GPA: 91/100; ranked 2/125'] },
    ],
  }] };
  for (const font of ['en-xcharter', 'en-charter'])
  for (const layoutProfile of [undefined, 'en-business'])
  for (const entryLayout of ['one', 'two'])
  for (const entryRolePosition of ['after-company', 'center', 'before-date']) {
    const label = `education-${font}-${layoutProfile ?? 'custom'}-${entryLayout}-${entryRolePosition}`;
    const style = { font, layoutProfile, size: 10, lh: 1.38, pad: 16, paperSize: 'a4', educationLayout: 'degree-first', entryLayout, entryRolePosition, titleFace: 'center', titleEdge: 'sides', headAlign: 'center' };
    await page.evaluate((doc, style) => window.layoutRender(doc, style), educationDoc, style);
    await page.evaluate(async () => { await document.fonts.ready; await new Promise(requestAnimationFrame); await new Promise(requestAnimationFrame); });
    for (const width of [1440, 375]) {
      await page.setViewport({ width, height: 1000, deviceScaleFactor: 1 });
      const geometry = await page.evaluate(() => {
        const sheet = document.querySelector('#english-layout-regression .sheet-measure');
        return [...sheet.querySelectorAll('.sheet-entry')].map(entry => {
          const firstGlyph = selector => {
            const el = entry.querySelector(selector);
            const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
            while (walker.nextNode()) if (walker.currentNode.textContent.trim()) {
              const range = document.createRange(); range.selectNodeContents(walker.currentNode);
              const r = range.getClientRects()[0]; return { left: r.left, top: r.top, bottom: r.bottom };
            }
          };
          const school = firstGlyph('.sheet-entry-n'), major = firstGlyph('.sheet-entry-w');
          return { school, major, duplicateCity: entry.querySelector('.sheet-entry-loc') !== null, aligned: Math.abs(entry.querySelector('.sheet-bullets').getBoundingClientRect().left - entry.querySelector('.sheet-entry-main').getBoundingClientRect().left) < 1 };
        });
      });
      for (const row of geometry) {
        if (Math.abs(row.school.bottom - row.major.bottom) > 1) bad(`${label}/${width}: school and program should share the first line`);
        if (!row.aligned) bad(`${label}/${width}: GPA indentation is not aligned to the school column`);
        if (row.duplicateCity) bad(`${label}/${width}: work two-line mode duplicates the education city`);
      }
      const result = await page.evaluate(inspect);
      for (const error of result.errors) bad(`${label}/${width}: ${error}`);
      if (out && font === 'en-xcharter' && !layoutProfile && entryRolePosition === 'after-company')
        await page.screenshot({ path: `${out}/${label}-${width}.png`, fullPage: true });
    }
    const data = await page.evaluate(async (doc, style) => {
      const { createResumePdfBlob } = await import('/src/lib/resume-pdf.ts');
      const bytes = new Uint8Array(await (await createResumePdfBlob({ doc, style, language: 'en', watermark: false })).arrayBuffer());
      let text = ''; for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      return btoa(text);
    }, educationDoc, style);
    const bytes = Buffer.from(data, 'base64');
    await dump(`${label}.pdf`, bytes);
    const pages = await readPdf(bytes);
    const text = pages.flatMap(page => page.items.map(item => item.str)).join(' ');
    for (const city of ['Asterfield', 'Brookfield']) if (text.split(city).length - 1 !== 1) bad(`${label}: city must occur once in PDF`);
    for (const [school, major] of [['Northbridge University', 'M.A. in Economics'], ['Harbor University', 'B.A. in Japanese / Finance']]) {
      const items = pages[0].items;
      const schoolRun = items.find(item => item.str.includes(school)), majorRun = items.find(item => item.str.includes(major));
      if (!schoolRun || !majorRun || Math.abs(schoolRun.y - majorRun.y) > 1) bad(`${label}: PDF school and program must share a baseline`);
    }
  }
  const chineseText = '林一帆\n\n创业经历\n星澜科技（Pre-A 轮，头部机构投资，估值 1 亿美金）｜CPO｜2026.04 – 至今\n- 全球增⻓战略，2024⻰年；跨部⻔协作与⻛险评估。\n\n工作经历\n海岸科技｜高级游戏商业化策划｜全球产品工作室（Research Studio）｜2024.08 – 2026.04\n- 与跨职能团队共同推进交付。\n';
  const chineseDoc = await page.evaluate(async text => (await import('/src/lib/resume-skeletons.ts')).parseResumeWithSkeleton(text), chineseText);
  if (chineseDoc.sections[0]?.entries[0]?.role !== 'CPO') throw new Error('Chinese heading fixture must exercise real entry columns');
  for (const font of ['zh-song', 'zh-hei', 'en-times']) {
    const language = font === 'en-times' ? 'en' : 'zh';
    const style = { font, size: font === 'en-times' ? 8.5 : 10, lh: 1.38, pad: 10, paperSize: 'a4', entryLayout: 'one', entryRolePosition: 'center' };
    await page.evaluate((doc, style, language) => window.layoutRender(doc, style, language), chineseDoc, style, language);
    await page.evaluate(async () => { await document.fonts.ready; await new Promise(requestAnimationFrame); await new Promise(requestAnimationFrame); });
    for (const width of [1440, 390]) {
      await page.setViewport({ width, height: 1000, deviceScaleFactor: 1 });
      const result = await page.evaluate(inspect);
      for (const error of result.errors) bad(`chinese-${font}/${width}: ${error}`);
      const heading = await page.evaluate(() => {
        const sheet = document.querySelector('#english-layout-regression .sheet-measure');
        const name = sheet.querySelector('.sheet-entry-n');
        const range = document.createRange(); range.selectNodeContents(name);
        const lines = new Set([...range.getClientRects()].map(r => Math.round(r.top))).size;
        const available = name.parentElement.getBoundingClientRect().width;
        const probe = name.cloneNode(true);
        probe.style.cssText = 'position:fixed;white-space:nowrap;width:max-content';
        name.parentElement.append(probe);
        const required = probe.getBoundingClientRect().width;
        probe.remove();
        return { lines, fits: required <= available + 1, text: sheet.textContent };
      });
      if (heading.fits && heading.lines !== 1) bad(`chinese-${font}/${width}: company that fits beside CPO is unnecessarily wrapped`);
      if (!heading.fits && heading.lines < 2) bad(`chinese-${font}/${width}: oversized company must wrap within its column`);
      if (/[\u2e80-\u2fdf]/u.test(heading.text)) bad(`chinese-${font}/${width}: radical codepoints reach the paper`);
      if (out) await page.screenshot({ path: `${out}/chinese-centered-${font}-${width}.png`, fullPage: true });
    }
    const data = await page.evaluate(async (doc, style, language) => {
      const { createResumePdfBlob } = await import('/src/lib/resume-pdf.ts');
      const bytes = new Uint8Array(await (await createResumePdfBlob({ doc, style, language, watermark: false })).arrayBuffer());
      let text = ''; for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      return btoa(text);
    }, chineseDoc, style, language);
    const bytes = Buffer.from(data, 'base64');
    await dump(`chinese-centered-${font}.pdf`, bytes);
    const pages = await readPdf(bytes);
    const text = pages.flatMap(p => p.items.map(item => item.str)).join('');
    for (const value of ['增长', '龙年', '部门', '风险']) if (!text.includes(value)) bad(`chinese-${font}: missing normalized PDF text ${value}`);
    if (/[\u2e80-\u2fdf]/u.test(text)) bad(`chinese-${font}: PDF retains radical codepoints`);
    const role = pages[0].items.find(item => item.str === 'CPO');
    if (!role || Math.abs(role.x + role.w / 2 - pages[0].size.width / 2) > 1) bad(`chinese-${font}: PDF role is not centered on paper`);
  }
  await page.evaluate(() => { window.layoutUnmount(); document.querySelector('#english-layout-regression').remove(); });
}
