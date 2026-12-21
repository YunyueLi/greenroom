import puppeteer from '@cloudflare/puppeteer';
import {looksLikeJd} from '../../shared/job-text.js';
import {publicHostChecker, publicPageUrl, readRenderedPage} from './page-reader.js';

export async function renderJobPage(binding, rawUrl, {locale, signal} = {}) {
  const url = publicPageUrl(rawUrl);
  if (!url) throw new Error('invalid-page-url');
  const allowRequest = publicHostChecker();
  if (!await allowRequest(url)) throw new Error('invalid-page-url');
  signal?.throwIfAborted();
  const browser = await puppeteer.launch(binding);
  const close = () => browser.close().catch(() => {});
  // Bound navigation/readiness; a disconnected client never leaves a paid session open.
  const deadline = setTimeout(close, 65000);
  signal?.addEventListener('abort', close, {once:true});
  try {
    signal?.throwIfAborted();
    const page = await browser.newPage();
    return await readRenderedPage(page, url, {locale, ready: looksLikeJd, allowRequest, signal});
  } finally {
    clearTimeout(deadline);
    signal?.removeEventListener('abort', close);
    await close();
  }
}
