/** One rendered-document reader. No hostname, ATS, API path or job-id adapters. */
export function publicPageUrl(raw) {
  let url;
  try { url = new URL(raw); } catch { return null; }
  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password ||
      (url.port && !['80', '443'].includes(url.port)) || !host.includes('.') ||
      /^[\d.]+$/.test(host) || host.includes(':') ||
      /(?:^|\.)(?:localhost|local|internal|test|invalid|onion)$/.test(host)) return null;
  return url.href;
}

export function publicAddress(address) {
  if (address.includes(':')) return /^2[0-9a-f]{3}:/i.test(address) && !/^2001:(?:0:|db8:)/i.test(address);
  const n = address.split('.').map(Number);
  if (n.length !== 4 || n.some(v => !Number.isInteger(v) || v < 0 || v > 255)) return false;
  const [a,b] = n;
  return !(a === 0 || a === 10 || a === 127 || a >= 224 ||
    (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) || (a === 192 && (b === 0 || b === 168)) ||
    (a === 198 && (b === 18 || b === 19 || b === 51)) || (a === 203 && b === 0));
}

export function publicHostChecker(fetcher = fetch) {
  const checked = new Map();
  return async raw => {
    if (!publicPageUrl(raw)) return false;
    const host = new URL(raw).hostname;
    if (!checked.has(host)) {
      if (checked.size >= 40) return false;
      checked.set(host, (async () => {
        const replies = await Promise.all(['A','AAAA'].map(async type => {
          const response = await fetcher(`https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(host)}&type=${type}`, {
            headers: {accept: 'application/dns-json'}, signal: AbortSignal.timeout(5000),
          });
          if (!response.ok) throw new Error('dns-unavailable');
          return response.json();
        }));
        const addresses = replies.flatMap(r => r.Answer || []).filter(r => r.type === 1 || r.type === 28);
        return addresses.length > 0 && addresses.every(r => publicAddress(r.data));
      })().catch(() => false));
    }
    return checked.get(host);
  };
}

/** Locale names come from Intl, so language/region menus share one policy across sites. */
export function localeLabels(locale) {
  const full = new Intl.Locale(locale === 'en' ? 'en-US' : 'zh-CN');
  const names = new Set([full.language, full.baseName]);
  for (const display of ['en', 'zh']) {
    for (const code of [full.language, full.maximize().language + '-' + full.maximize().script]) {
      names.add(new Intl.DisplayNames([display], {type:'language'}).of(code));
    }
    names.add(new Intl.DisplayNames([display], {type:'region'}).of(full.region));
  }
  return [...names];
}

async function chooseLanguage(page, locale) {
  const targets = localeLabels(locale).map(label => label.toLowerCase());
  const triggers = ['global','language','languages','语言','語言','地区','region','english','中文','简体中文'];
  async function control(labels, menuOnly) {
    const handle = await page.waitForFunction(({labels, menuOnly}) => [...document.querySelectorAll(
      menuOnly ? '[role="menu"] *, [role="listbox"] *, [hreflang]' : 'body *'
    )].find(e => e.children.length === 0 && labels.includes(e.textContent.trim().toLowerCase()) &&
      e.getBoundingClientRect().width > 0 && e.getBoundingClientRect().height > 0
    ) || false, {timeout: 1500, polling: 100}, {labels, menuOnly}).catch(() => null);
    return handle?.asElement() || null;
  }
  let option = await control(targets, true);
  if (!option) {
    const menu = await control(triggers, false);
    if (!menu) return false;
    await menu.hover();
    // Both hover and click menus are common; read the resulting menu before another action.
    option = await control(targets, true);
    if (!option) { await menu.click(); option = await control(targets, true); }
    await menu.dispose();
  }
  if (option) { await option.click(); await option.dispose(); return true; }
  return false;
}

/** Browser lifecycle belongs to the caller; this function is also used by live evaluations. */
export async function readRenderedPage(page, url, {locale = 'zh', ready, allowRequest = async () => true, signal, timeout = 55000} = {}) {
  if (!publicPageUrl(url)) throw new Error('invalid-page-url');
  const started = Date.now();
  const remaining = () => Math.max(1, timeout - (Date.now() - started));
  let requests = 0;
  await page.setViewport({width: 1440, height: 1000});
  await page.setExtraHTTPHeaders({'Accept-Language': locale === 'en' ? 'en-US,en;q=0.9' : 'zh-CN,zh;q=0.9,en;q=0.7'});
  await page.setRequestInterception(true);
  page.on('request', async request => {
    try {
      const type = request.resourceType();
      const permitted = !signal?.aborted && !['image','media','font','websocket'].includes(type) &&
        ++requests <= 500 && await allowRequest(request.url());
      if (!request.isInterceptResolutionHandled()) await (permitted ? request.continue() : request.abort());
    } catch { if (!request.isInterceptResolutionHandled()) await request.abort().catch(() => {}); }
  });
  const response = await page.goto(url, {waitUntil: 'domcontentloaded', timeout: Math.min(20000,remaining())});
  if (response && response.status() >= 400) throw new Error('page-unavailable');
  const predicate = ready ? ready.toString() : '(text) => text.trim().length >= 200';
  let localeChosen = false;
  while (remaining() > 1) {
    signal?.throwIfAborted();
    try {
      const result = await page.waitForFunction((source) => {
        const text = document.body?.innerText || '';
        const ready = (0, eval)(`(${source})`);
        if (!ready(text)) return false;
        const state = window.__greenroomReader;
        if (!state || state.text !== text) { window.__greenroomReader = {text, changed: Date.now()}; return false; }
        if (Date.now() - state.changed < 800) return false;
        return {text: text.slice(0,30000), title: document.title, finalUrl: location.href};
      }, {timeout: Math.min(2500,remaining()), polling: 200}, predicate);
      return await result.jsonValue();
    } catch (error) {
      if (!/Timeout|context was destroyed|detached|Cannot find context/i.test(error.name + ' ' + error.message)) throw error;
    }
    // Language controls may appear after client routing. Resolve them from the current document.
    if (!localeChosen && remaining() > 5000) {
      try { localeChosen = await chooseLanguage(page, locale); }
      catch (error) {
        if (!/context was destroyed|detached|Cannot find context/i.test(error.message)) throw error;
      }
    }
  }
  throw new Error('page-content-timeout');
}
