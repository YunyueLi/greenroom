/** Rendered content snapshot. See docs/research/browser-use-content-reading.md.
 * Serialized by chrome.scripting: deliberately has no module dependencies.
 * Reading content does not decide whether a user may interact with a login form.
 */
export async function readPageContent({ timeoutMs = 8000, quietMs = 300, maxChars = 80000 } = {}) {
  const started = Date.now();
  const skip = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'SVG', 'CANVAS', 'IFRAME', 'HEAD', 'INPUT', 'TEXTAREA', 'SELECT']);
  const blocks = new Set(['P', 'DIV', 'SECTION', 'ARTICLE', 'MAIN', 'HEADER', 'FOOTER', 'NAV', 'ASIDE', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'LI', 'TR', 'PRE', 'BLOCKQUOTE', 'DL', 'DT', 'DD']);
  const visible = el => {
    const style = getComputedStyle(el);
    return !el.hidden && el.getAttribute('aria-hidden') !== 'true' && (style.display === 'contents' || el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) && style.display !== 'none'
      && style.visibility !== 'hidden' && style.visibility !== 'collapse' && style.opacity !== '0';
  };
  const snapshot = () => {
    let text = '', visited = 0, truncated = false, busy = false;
    const roots = [];
    const append = value => {
      if (text.length + value.length > maxChars) truncated = true;
      text += value.slice(0, Math.max(0, maxChars - text.length));
    };
    const walk = (node, depth = 0) => {
      if (!node || truncated) return;
      if (++visited > 50000 || depth > 100) { truncated = true; return; }
      if (node.nodeType === Node.TEXT_NODE) { append((node.textContent || '').replace(/\s+/g, ' ')); return; }
      if (node.nodeType !== Node.ELEMENT_NODE) return;
      const el = node;
      if (skip.has(el.tagName) || !visible(el)) return;
      if (el.getAttribute('aria-busy') === 'true') busy = true;
      if (el.tagName === 'BR') { append('\n'); return; }
      const block = blocks.has(el.tagName);
      if (block) append('\n');
      if (el.tagName === 'LI') append('- ');
      if (/^H[1-6]$/.test(el.tagName)) append('#'.repeat(Number(el.tagName[1])) + ' ');
      if (el.shadowRoot) {
        roots.push(el.shadowRoot);
        for (const child of el.shadowRoot.childNodes) walk(child, depth + 1);
      } else if (el.tagName === 'SLOT' && el.assignedNodes().length) {
        for (const child of el.assignedNodes()) walk(child, depth + 1);
      } else {
        for (const child of el.childNodes) walk(child, depth + 1);
      }
      if (block) append('\n');
      if (el.tagName === 'TD' || el.tagName === 'TH') append('\t');
    };
    // A visible modal is the active document surface. Do not import hidden content
    // behind a login/consent modal or infer a wall from a normal sign-in link.
    const modal = [...document.querySelectorAll('dialog:modal, dialog[open][aria-modal="true"], [role="dialog"][aria-modal="true"]')].filter(visible).at(-1);
    walk(modal || document.body);
    return { text: text.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim(), truncated, busy, roots, scope: modal ? "modal" : "document" };
  };
  // Wait for an observable content state, then a quiet DOM interval. This same
  // bounded observation is used for existing tabs and newly opened tabs.
  return await new Promise(resolve => {
    let quiet, deadline, previous;
    const observed = new Set();
    const observer = new MutationObserver(observe);
    function finish(settled = false) {
      clearTimeout(quiet); clearTimeout(deadline); observer.disconnect();
      document.removeEventListener('readystatechange', observe);
      const { roots, busy, ...content } = snapshot();
      resolve({ url: location.href, title: document.title || '', ...content,
        contentVersion: 1, settled,
        elapsedMs: Date.now() - started });
    }
    function observe() {
      const state = snapshot();
      for (const root of [document, ...state.roots]) {
        if (root && !observed.has(root)) {
          observed.add(root);
          observer.observe(root, { subtree: true, childList: true, characterData: true, attributes: true,
            attributeFilter: ['hidden', 'aria-hidden', 'aria-busy', 'aria-modal', 'open', 'style', 'class'] });
        }
      }
      const current = JSON.stringify([state.text, state.busy, state.truncated, state.scope, document.readyState]);
      if (current !== previous) {
        clearTimeout(quiet);
        previous = current;
        if (!state.busy && document.readyState === 'complete' && state.text.length > 0) quiet = setTimeout(() => finish(true), quietMs);
      }
    }
    document.addEventListener('readystatechange', observe);
    deadline = setTimeout(finish, timeoutMs);
    observe();
  });
}
