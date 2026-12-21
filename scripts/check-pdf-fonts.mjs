#!/usr/bin/env node
// Inspect actual PDFs for every menu font and style, against Chromium's rendered faces.
import { createRequire } from 'node:module';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
const req = createRequire(new URL('../app-v2/package.json', import.meta.url));
const {default: puppeteer} = await import(req.resolve('puppeteer-core'));
const pdfjs = await import(req.resolve('pdfjs-dist/legacy/build/pdf.mjs'));
const {create:readFont} = req('fontkit');
const base = process.argv.includes('--base') ? process.argv[process.argv.indexOf('--base') + 1] : 'http://127.0.0.1:5368';
const out = process.argv.includes('--out') ? process.argv[process.argv.indexOf('--out') + 1] : '/tmp/greenroom-pdf-fonts';
const chrome = process.env.CHROME_PATH || ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium'].find(existsSync);
const browser = await puppeteer.launch({ executablePath:chrome, headless:true, pipe:true, args:process.env.CI ? ['--no-sandbox'] : [] });
const errors = [];
const csp = (await readFile(new URL('../config/pages/_headers', import.meta.url), 'utf8')).match(/^\s*Content-Security-Policy:\s*(.+)$/m)[1];
await mkdir(out, {recursive:true});
try {
 const session = await browser.target().createCDPSession();
 await session.send('Browser.setPermission', {permission:{name:'local-fonts'}, setting:'granted', origin:new URL(base).origin});
 const page = await browser.newPage();
 if (process.env.DEBUG_FONT) page.on('request', request => { if (request.resourceType() === 'fetch' && /woff2|ttf|otf/.test(request.url())) console.log('Reading font', request.url()); });
 page.on('console', m => { if(m.type()==='error') console.error(m.args().map(a=>a.remoteObject().description || m.text()).join('\n')); });
 await page.setViewport({width:900,height:1200,deviceScaleFactor:1});
 await page.goto(base, {waitUntil:'networkidle2'});
 // Apply the actual release policy before loading the export engine and fonts.
 // Vite's development-only refresh preamble has already run at this point.
 await page.evaluate(policy => {
  const meta = document.createElement('meta'); meta.httpEquiv = 'Content-Security-Policy'; meta.content = policy; document.head.append(meta);
 }, csp);
 const cdp = await page.createCDPSession();
 await cdp.send("DOM.enable"); await cdp.send("CSS.enable");
 const definitions = await page.evaluate(async () => {
  const { RESUME_FONTS } = await import('/src/lib/resume-fonts.ts');
  await import('/src/styles/sheet.css');
  return [...RESUME_FONTS,
   {id:"generic-serif-zh",css:"serif",language:"zh"}, {id:"generic-serif-en",css:"serif",language:"en"},
   ...["Noto Serif SC Variable", "Noto Sans SC Variable", "LXGW WenKai", "Zhuque Fangsong"].map((css,i)=>({id:`fallback-zh-${i}`,css:JSON.stringify(css),language:"zh"})),
  ];
 });
 const reports=[];
 for(const definition of definitions.filter(f => !process.argv.includes("--font") || f.id === process.argv[process.argv.indexOf("--font") + 1])) {
  const fixture = await page.evaluate(async font => {
   const {createPdfFromPages} = await import('/src/lib/resume-pdf.ts');
   document.querySelector('#root')?.remove(); document.querySelector('#font-fixture')?.remove();
   const host=document.createElement('div'); host.id='font-fixture'; host.lang=font.language==='en'?'en-US':'zh-CN';
   host.style.cssText=`width:793.7008px;height:1122.5197px;--sh-w:793.7008;--sh-h:1122.5197;box-sizing:border-box;padding:40px;background:white;color:black;font-family:${font.css};font-size:16px;line-height:2;position:relative`;
   for(const [i,style] of ['normal','bold','italic','bold italic','tabular','caps'].entries()) {
    const row=document.createElement('div'); row.style.cssText='white-space:nowrap;height:64px';
    const span=document.createElement('span');span.id=`font-line-${i}`;span.style.cssText=`font-weight:${style.includes('bold')?700:400};font-style:${style.includes('italic')?'italic':'normal'};font-synthesis:weight style`;
    if(style==='tabular')span.style.fontVariantNumeric='tabular-nums';
    if(style==='caps')span.style.textTransform='uppercase';
    span.textContent=`FONT${i} 字体龙长测试（中），。；：『』 Resume office minimum AVATAR 0123456789`;
    const marker=document.createElement('span');marker.style.cssText='display:inline-block;width:0;height:0;vertical-align:baseline';
    row.append(span,marker);host.append(row);
   }
   document.body.style.cssText='margin:0;background:white';document.body.append(host);
   await document.fonts.ready;
   const bounds=host.getBoundingClientRect();
   const lines=[...host.querySelectorAll('[id^=font-line]')].map(el=>{const r=el.getBoundingClientRect();const cs=getComputedStyle(el);return {text:cs.textTransform==="uppercase"?el.textContent.toUpperCase():el.textContent,weight:Number(cs.fontWeight),x:r.left-bounds.left,width:r.width,baseline:el.nextSibling.getBoundingClientRect().top-bounds.top,top:r.top-bounds.top,bottom:r.bottom-bounds.top};});
   let blob;
   try { blob=await createPdfFromPages([host],font.id,font.language); }
   catch(error) { return {lines,error:String(error),localFonts:(await window.queryLocalFonts()).map(({family,postscriptName,style})=>({family,postscriptName,style}))}; }
   const bytes=new Uint8Array(await blob.arrayBuffer());let binary='';for(let i=0;i<bytes.length;i+=32768)binary+=String.fromCharCode(...bytes.subarray(i,i+32768));
   return {lines,b64:btoa(binary)};
  }, definition);
  const dom=await cdp.send('DOM.getDocument');
  const actualFonts=[];
  for(let i=0;i<fixture.lines.length;i++) {
   const {nodeId}=await cdp.send('DOM.querySelector',{nodeId:dom.root.nodeId,selector:`#font-line-${i}`});
   actualFonts.push((await cdp.send('CSS.getPlatformFontsForNode',{nodeId})).fonts);
  }
  if(fixture.error) {
   await writeFile(`${out}/${definition.id}-failure.json`,JSON.stringify({fixture,actualFonts},null,2));
   console.error(JSON.stringify({font:definition.id,error:fixture.error,actualFonts,localFonts:fixture.localFonts}));
   throw new Error(fixture.error);
  }
  const bytes=Buffer.from(fixture.b64,'base64');
  await writeFile(`${out}/${definition.id}.pdf`,bytes);
  const loading=pdfjs.getDocument({data:new Uint8Array(bytes),verbosity:0,fontExtraProperties:true});
  const pdf=await loading.promise;
  const pdfPage=await pdf.getPage(1);
  const {items}=await pdfPage.getTextContent();
  const operators=await pdfPage.getOperatorList();
  const punctuation=[];
  const embeddedFonts=new Map();
  let activeFont;
  for(let i=0;i<operators.fnArray.length;i++) {
   if(operators.fnArray[i]===pdfjs.OPS.setFont) activeFont=operators.argsArray[i][0];
   if(operators.fnArray[i]===pdfjs.OPS.showText) for(const glyph of operators.argsArray[i][0]) {
    if(!["（","）","："].includes(glyph.unicode)) continue;
    let parsed=embeddedFonts.get(activeFont);
    if(!parsed) { parsed=readFont(pdfPage.commonObjs.get(activeFont).data); embeddedFonts.set(activeFont,parsed); }
    const bbox=parsed.glyphForCodePoint(glyph.fontChar.codePointAt(0)).bbox;
    const width=bbox.maxX-bbox.minX, height=bbox.maxY-bbox.minY;
    punctuation.push({character:glyph.unicode,width,height});
    if(!(height>width)) errors.push(`${definition.id}: ${glyph.unicode} uses a vertical-writing glyph (${width} × ${height})`);
   }
   if(operators.fnArray[i]===pdfjs.OPS.transform || operators.fnArray[i]===pdfjs.OPS.setTextMatrix) {
    const args=operators.argsArray[i]; const m=ArrayBuffer.isView(args[0]) ? [...args[0]] : args;
    if(Math.abs(Math.abs(m[0])-Math.abs(m[3]))>.0001) errors.push(`${definition.id}: unequal text/page axis scales ${JSON.stringify(m)}`);
   }
   if(operators.fnArray[i]===pdfjs.OPS.setHScale && Math.abs(operators.argsArray[i][0]-100)>0.0001) errors.push(`${definition.id}: glyph horizontal scaling ${operators.argsArray[i][0]}`);
  }
  if(punctuation.length!==18) errors.push(`${definition.id}: missing full-width parentheses or colon (${punctuation.length}/18)`);
  const raw=bytes.toString('latin1');
  const names=[...raw.matchAll(/\/BaseFont\s+\/([^\s]+)/g)].map(m=>m[1].replace(/^[A-Z]{6}\+/,'').replace(/#([0-9a-f]{2})/gi,(_,c)=>String.fromCharCode(parseInt(c,16))));
  for(const [line, fonts] of actualFonts.entries()) for(const font of fonts) {
   // Chromium names a variable instance (e.g. EBGaramond-Bold); PDFKit keeps
   // the source face name plus the explicitly instantiated weight axis.
   const weight = fixture.lines[line].weight;
   const stem = name => name.replace(/-w[0-9]+$/, "").replace(/(?:[-_](?:Regular|Italic|BoldItalic|Bold|SemiBold|Medium|Light|ExtraLight|Thin|ExtraBold|Black))+$/, "");
   const matches = name => name === font.postScriptName
     || (name.endsWith(`-w${weight}`) && stem(name) === stem(font.postScriptName) && /Italic/.test(name) === /Italic/.test(font.postScriptName))
     || (font.postScriptName === "OTS-derived-font" && name === font.familyName.replace(/[^A-Za-z0-9.-]/g, ""));
   if(!names.some(matches)) errors.push(`${definition.id}/${line}: preview ${font.postScriptName} is absent from PDF (${[...new Set(names)].join(', ')})`);
  }
  const actualLines=fixture.lines.map((line,i)=>{
   const matching=items.filter(item=>item.str && Math.abs((pdfPage.view[3]-item.transform[5])-line.baseline*.75)<10);
   const value=matching.map(x=>x.str).join('').replace(/\s/g,'');
   if(value!==line.text.replace(/\s/g,'')) errors.push(`${definition.id}/${i}: text differs: ${value}`);
   for(const item of matching) if(Math.abs(Math.abs(item.transform[0])-12)>.01 || Math.abs(Math.abs(item.transform[3])-12)>.01) errors.push(`${definition.id}/${i}: font size changed in PDF`);
   const right=Math.max(...matching.map(x=>x.transform[4]+x.width));
   const baseline=matching[0] ? pdfPage.view[3]-matching[0].transform[5] : NaN;
   const widthError=right-(line.x+line.width)*.75;
   const baselineError=baseline-line.baseline*.75;
   if(Math.abs(widthError)>1) errors.push(`${definition.id}/${i}: width differs by ${widthError.toFixed(3)}pt`);
   if(Math.abs(baselineError)>.5) errors.push(`${definition.id}/${i}: baseline differs by ${baselineError.toFixed(3)}pt`);
   return {widthError,baselineError};
  });
  reports.push({id:definition.id,actualFonts,punctuation,names:[...new Set(names)],lines:actualLines,size:bytes.length});
  await writeFile(`${out}/report.json`,JSON.stringify({reports,errors},null,2));
  await page.screenshot({path:`${out}/${definition.id}-preview.png`});
  if (process.argv.includes("--reference")) await page.pdf({path:`${out}/${definition.id}-browser.pdf`,width:"210mm",height:"297mm",printBackground:true,margin:{top:0,right:0,bottom:0,left:0}});
  console.log(`${definition.id}: ${bytes.length} bytes; ${[...new Set(names)].join(', ')}`);
  await loading.destroy();
 }
 // Generated markers can use a face absent from every text node (all-bold content).
 const markerBytes = await page.evaluate(async () => {
  document.querySelector('#font-fixture')?.remove();
  const {createPdfFromPages} = await import('/src/lib/resume-pdf.ts');
  const host = document.createElement('div'); host.className = 'sheet-loose';
  host.style.cssText = 'width:793.7008px;height:1122.5197px;--sh-w:793.7008;--sh-h:1122.5197;box-sizing:border-box;padding:40px;font:16px Arial;color:black;background:white';
  host.innerHTML = '<p class="rl-ol" data-no="12."><b>Only bold text</b></p><div class="sheet-attrs is-dot"><span class="sheet-attr"><b>Only bold attribute</b></span></div>';
  document.body.append(host); await document.fonts.ready;
  const blob = await createPdfFromPages([host]); host.remove();
  return [...new Uint8Array(await blob.arrayBuffer())];
 });
 await writeFile(`${out}/generated-markers.pdf`, Buffer.from(markerBytes));
 const markerLoading = pdfjs.getDocument({data:new Uint8Array(markerBytes),verbosity:0});
 const markerPdf = await markerLoading.promise;
 const markerText = (await (await markerPdf.getPage(1)).getTextContent()).items;
 if (markerText.map(item=>item.str || '').join('').replace(/\s/g,'') !== '12.Onlyboldtext·Onlyboldattribute') errors.push('Generated markers or all-bold content are missing');
 for (const [symbol, text] of [['12.', 'Only bold text'], ['·', 'Only bold attribute']]) {
  const marker = markerText.find(item=>item.str===symbol), body = markerText.find(item=>item.str===text);
  if (!marker || !body || marker.transform[4] >= body.transform[4] || Math.abs(marker.transform[5] - body.transform[5]) > .05) errors.push(`Generated marker ${symbol} has the wrong position or baseline`);
 }
 await markerLoading.destroy();
 // A failed permission must reject the export instead of creating a substituted-font PDF.
 for(const mode of ["denied", "unsupported"]) {
  await session.send('Browser.setPermission', {permission:{name:'local-fonts'},setting:mode==='denied'?'denied':'granted',origin:new URL(base).origin});
  const probe=await browser.newPage(); await probe.goto(base,{waitUntil:'networkidle2'});
  const result=await probe.evaluate(async mode=>{
   if(mode==='unsupported') Object.defineProperty(window,'queryLocalFonts',{value:undefined,configurable:true});
   const {createPdfFromPages}=await import('/src/lib/resume-pdf.ts');
   const host=document.createElement('div');host.style.cssText='width:794px;height:1123px;font:16px Arial';host.textContent='Unchanged 字体';document.body.append(host);
   try { await createPdfFromPages([host]); return {exported:true,text:host.textContent}; }
   catch(error) { return {exported:false,kind:error.kind,text:host.textContent}; }
  },mode);
  if(result.exported || result.kind!=='font-access' || result.text!=='Unchanged 字体') errors.push(`${mode}: font-access failure did not preserve the document and reject export`);
  await probe.close();
 }
 await writeFile(`${out}/report.json`,JSON.stringify({reports,errors},null,2));
 if(errors.length) throw new Error(errors.join('\n'));
 console.log('All selected resume fonts and web fallbacks passed: same embedded faces, original glyph proportions, styles, geometry and complete bilingual text.');
} finally { await browser.close(); }
