import { MIB, jsonResp } from "../http.js";
import { UA, cleanJobText, cnJobQuality, jobDesc, cnJson } from "./cn-shared.js";

/* ---------------- /api/job-link：读取一条用户明确给出的公开岗位链接 ----------------
   Moka 的职位页正文是动态加载的，但不是登录后数据：页面自己带站点配置，再调用公开
   的单岗位接口。浏览器直接抓 HTML 当然看不到正文；这里按页面实际协议取回并解密。

   这条路刻意不是任意 URL 读取器：只认 app.mokahr.com、/apply/... 路径和 UUID 岗位号，
   所有上游地址都在服务端写死。这样用户能保存自己贴来的单条岗位，又不会把 Worker
   变成 SSRF 代理或批量职位爬虫。 */
const MOKA_HOST = "app.mokahr.com";
const MOKA_JOB_API = `https://${MOKA_HOST}/api/outer/ats-apply/website/job`;
const MOKA_MAX_PAGE_BYTES = 2 * MIB;

function parseMokaJobUrl(raw) {
  let u;
  try { u = new URL(String(raw || "")); } catch { return null; }
  if (u.protocol !== "https:" || u.hostname !== MOKA_HOST || u.username || u.password || u.port) return null;
  const path = /^\/apply\/([A-Za-z0-9_-]+)\/(\d+)\/?$/.exec(u.pathname);
  const fragment = /^#\/job\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i.exec(u.hash);
  if (!path || !fragment) return null;
  return { url: u, orgSlug: path[1], siteId: path[2], jobId: fragment[1] };
}

function htmlAttr(tag, name) {
  const safe = name.replace(/[^A-Za-z0-9_-]/g, "");
  const m = new RegExp(`\\b${safe}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, "i").exec(tag);
  return m ? (m[1] ?? m[2] ?? "") : "";
}

function decodeHtmlAttr(v) {
  return String(v || "")
    .replace(/&quot;|&#34;|&#x22;/gi, '"')
    .replace(/&#39;|&#x27;|&apos;/gi, "'")
    .replace(/&lt;|&#60;|&#x3c;/gi, "<")
    .replace(/&gt;|&#62;|&#x3e;/gi, ">")
    .replace(/&amp;|&#38;|&#x26;/gi, "&");
}

function mokaInitData(html) {
  const tags = String(html || "").match(/<input\b[^>]*>/gi) || [];
  const tag = tags.find((x) => htmlAttr(x, "id") === "init-data");
  if (!tag) return null;
  try { return JSON.parse(decodeHtmlAttr(htmlAttr(tag, "value"))); } catch { return null; }
}

function setCookieHeader(headers) {
  const all = typeof headers.getSetCookie === "function"
    ? headers.getSetCookie()
    : [headers.get("set-cookie")].filter(Boolean);
  return all
    .flatMap((line) => String(line).split(/,(?=\s*[^;,=\s]+=[^;,]+)/))
    .map((line) => line.split(";", 1)[0].trim())
    .filter(Boolean)
    .join("; ");
}

async function boundedResponseText(response, maxBytes) {
  const declared = Number(response.headers.get("content-length") || 0);
  if (declared > maxBytes) throw new Error("moka-response-size");
  if (!response.body) return "";
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let bytes = 0;
  let text = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    bytes += value.byteLength;
    if (bytes > maxBytes) {
      await reader.cancel();
      throw new Error("moka-response-size");
    }
    text += decoder.decode(value, { stream: true });
  }
  return text + decoder.decode();
}

async function mokaPageHtml(parsed) {
  const pageUrl = new URL(parsed.url.origin + parsed.url.pathname);
  let cookie = "";
  for (let redirect = 0; redirect < 2; redirect += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15_000);
    let r;
    try {
      r = await fetch(pageUrl.href, {
        redirect: "manual",
        signal: controller.signal,
        headers: {
          Accept: "text/html,application/xhtml+xml",
          "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.7",
          "User-Agent": UA,
          ...(cookie ? { Cookie: cookie } : {}),
        },
      });
    } finally {
      clearTimeout(timer);
    }
    const nextCookie = setCookieHeader(r.headers);
    if (nextCookie) cookie = nextCookie;
    if (r.status >= 300 && r.status < 400) {
      const next = new URL(r.headers.get("location") || "", pageUrl);
      if (next.origin !== pageUrl.origin || next.pathname !== pageUrl.pathname) throw new Error("moka-redirect");
      continue;
    }
    if (!r.ok) throw new Error("moka-page");
    return await boundedResponseText(r, MOKA_MAX_PAGE_BYTES);
  }
  throw new Error("moka-redirect");
}

function base64Bytes(v) {
  const raw = atob(String(v || ""));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

async function decryptMokaPayload(data, key, iv) {
  const enc = new TextEncoder();
  const keyBytes = enc.encode(String(key || ""));
  const ivBytes = enc.encode(String(iv || ""));
  if (keyBytes.byteLength !== 16 || ivBytes.byteLength !== 16) throw new Error("moka-crypto-shape");
  const imported = await crypto.subtle.importKey("raw", keyBytes, { name: "AES-CBC" }, false, ["decrypt"]);
  const plain = await crypto.subtle.decrypt({ name: "AES-CBC", iv: ivBytes }, imported, base64Bytes(data));
  return JSON.parse(new TextDecoder().decode(plain));
}

function mokaLocation(rows) {
  if (!Array.isArray(rows)) return "";
  return rows.map((row) => {
    const r = row && typeof row === "object" ? row : {};
    return [...new Set([r.provinceName, r.cityName, r.districtName, r.locationName]
      .map((x) => String(x || "").trim()).filter(Boolean))].join(" · ");
  }).filter(Boolean).join("；");
}

async function mokaJobLink(url) {
  const parsed = parseMokaJobUrl(url.searchParams.get("url"));
  if (!parsed) return jsonResp({ error: "bad-job-url" }, 400);
  try {
    const init = mokaInitData(await mokaPageHtml(parsed));
    const orgId = String(init?.org?.id || "");
    const siteId = String(init?.siteId || "");
    const aesIv = String(init?.aesIv || "");
    if (!orgId || orgId !== parsed.orgSlug || siteId !== parsed.siteId || aesIv.length !== 16) {
      return jsonResp({ error: "job-not-readable" }, 404);
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15_000);
    let r;
    try {
      r = await fetch(MOKA_JOB_API, {
        method: "POST",
        signal: controller.signal,
        headers: { Accept: "application/json", "Content-Type": "application/json", "User-Agent": UA },
        body: JSON.stringify({ orgId, siteId, jobId: parsed.jobId, locale: "zh-CN" }),
      });
    } finally {
      clearTimeout(timer);
    }
    if (!r.ok) return jsonResp({ error: "job-not-readable" }, 404);
    const encrypted = JSON.parse(await boundedResponseText(r, MOKA_MAX_PAGE_BYTES));
    const payload = await decryptMokaPayload(encrypted?.data, encrypted?.necromancer, aesIv);
    const job = payload?.data;
    const role = String(job?.title || "").trim();
    const jd = cleanJobText(job?.jobDescription);
    if (!role || jd.length < 40) return jsonResp({ error: "job-not-readable" }, 404);
    return jsonResp({
      company: String(init?.org?.name || parsed.orgSlug).trim(),
      role,
      location: mokaLocation(job?.locations),
      jd,
      url: parsed.url.href,
    }, 200, { "Cache-Control": "public, max-age=300" });
  } catch (e) {
    console.log(JSON.stringify({ event: "job_link_error", source: "moka", reason: String(e?.message || e) }));
    return jsonResp({ error: "job-upstream" }, 502);
  }
}

function parseWorkdayJobUrl(raw) {
  let url;
  try { url = new URL(String(raw || "")); } catch { return null; }
  if (url.protocol !== "https:" || url.username || url.password || url.port) return null;
  if (!/^[a-z0-9-]+(?:\.wd\d+)?\.myworkdayjobs\.com$/i.test(url.hostname)) return null;
  const segments = url.pathname.split("/").filter(Boolean);
  const jobIndex = segments.indexOf("job");
  if (jobIndex < 1 || jobIndex >= segments.length - 1) return null;
  const tenant = url.hostname.split(".")[0];
  const site = segments[jobIndex - 1];
  if (!/^[A-Za-z0-9_-]{1,100}$/.test(tenant) || !/^[A-Za-z0-9_-]{1,120}$/.test(site)) return null;
  const externalPath = segments.slice(jobIndex).map(encodeURIComponent).join("/");
  return {
    url,
    api: `https://${url.hostname}/wday/cxs/${encodeURIComponent(tenant)}/${encodeURIComponent(site)}/${externalPath}`,
    tenant,
  };
}

async function workdayJobLink(parsed) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);
  try {
    const response = await fetch(parsed.api, {
      signal: controller.signal,
      redirect: "manual",
      headers: { Accept: "application/json", "User-Agent": UA },
    });
    if (response.status >= 300 && response.status < 400) return jsonResp({ error: "job-not-readable" }, 404);
    if (!response.ok) return jsonResp({ error: "job-not-readable" }, 404);
    const data = JSON.parse(await boundedResponseText(response, MOKA_MAX_PAGE_BYTES));
    const info = data?.jobPostingInfo || {};
    const role = String(info.title || "").trim();
    const jd = cleanJobText(info.jobDescription);
    if (!role || jd.length < 40) return jsonResp({ error: "job-not-readable" }, 404);
    return jsonResp({
      company: String(data?.hiringOrganization?.name || parsed.tenant).trim(),
      role,
      location: String(info.location || info.locationName || "").trim(),
      jd,
      url: parsed.url.href,
    }, 200, { "Cache-Control": "public, max-age=300" });
  } catch (error) {
    console.log(JSON.stringify({ event: "job_link_error", source: "workday", reason: String(error?.message || error).slice(0, 120) }));
    return jsonResp({ error: "job-upstream" }, 502);
  } finally {
    clearTimeout(timer);
  }
}

function parseTencentJobUrl(raw) {
  let url;
  try { url = new URL(String(raw || "")); } catch { return null; }
  if (url.protocol !== "https:" || url.hostname !== "careers.tencent.com" || url.username || url.password || url.port) return null;
  if (url.pathname !== "/jobdesc.html") return null;
  const postId = url.searchParams.get("postId") || "";
  if (!/^\d{6,24}$/.test(postId)) return null;
  return { url, postId };
}

async function tencentJobLink(parsed) {
  try {
    const data = await cnJson(
      `https://careers.tencent.com/tencentcareer/api/post/ByPostId?postId=${encodeURIComponent(parsed.postId)}&language=zh-cn`,
      { headers: { "User-Agent": UA, Accept: "application/json" } },
    );
    const job = data?.Data || {};
    const role = String(job.RecruitPostName || "").trim();
    const jd = jobDesc(job.Responsibility, job.Requirement);
    if (String(job.PostId || "") !== parsed.postId || !role || jd.length < 40) {
      return jsonResp({ error: "job-not-readable" }, 404);
    }
    return jsonResp({
      company: "腾讯",
      role,
      location: [job.CountryName, job.LocationName].filter(Boolean).join(" · "),
      jd,
      url: parsed.url.href,
    }, 200, { "Cache-Control": "public, max-age=300" });
  } catch (error) {
    console.log(JSON.stringify({ event: "job_link_error", source: "tencent", reason: String(error?.message || error).slice(0, 120) }));
    return jsonResp({ error: "job-upstream" }, 502);
  }
}

async function jobLink(url) {
  if (parseMokaJobUrl(url.searchParams.get("url"))) return await mokaJobLink(url);
  const workday = parseWorkdayJobUrl(url.searchParams.get("url"));
  if (workday) return await workdayJobLink(workday);
  const tencent = parseTencentJobUrl(url.searchParams.get("url"));
  if (tencent) return await tencentJobLink(tencent);
  return jsonResp({ error: "bad-job-url" }, 400);
}


export { jobLink };
