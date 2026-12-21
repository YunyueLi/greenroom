/* ============================================================================
   把简历发出去
   ----------------------------------------------------------------------------
   先说这个文件做不到什么，因为这决定了它能被怎么用。

   **我们没有替用户发信的能力，这一版也不假装有。** 查过三处：
     · lib/mail.ts 是反过来的——读收件箱，判断每封信把机会推到哪个阶段，只读不发。
     · 我们不持有任何能动他邮箱的令牌。曾经有一条 Google 授权取信的路，权限写死
       只读；2026-08-21 连那条也撤掉了（原因见 components/MailUpdate.tsx 开头）。
       要发信得申请 `gmail.send`，那是重新拉一整套 Google 审核的事。
     · worker 只有 /api/gen /api/agent /api/answer /api/mock /api/model /api/job-search
       /api/cn-jobs /api/credits /api/setup /api/ping，没有任何发信端点，也没有接
       任何邮件服务。

   所以这里做的是**替他把信写好、打开**：收件人、主题、正文（简历全文）都填上，
   发不发、发给谁，由他在自己的邮件客户端里按下那一下。这和「导出一张图你自己
   想办法」不是一回事——那种是把活丢回去，这里是把活干到只剩最后一下；但也不是
   「发送到邮箱」四个字听起来的那个意思，界面文案要照实说（见 i18n 的
   `send_mail_*`）。真要做到服务端发信，需要什么写在交付说明里。

   两条路，因为它们的长度上限差得远：
     · `mailto:` 交给系统默认邮件客户端。好处是不挑邮箱；坏处是长度受限——
       Windows 走 ShellExecute 的那条路 2048 字符就截断，而中文经 URL 编码
       一个字变九个字符，一份一千两百字的中文简历编码完超过一万。所以这条路
       带一个预算检查，超了如实说超了，不偷偷截掉他的简历。
     · Gmail 网页版的写信地址。浏览器地址长度宽裕得多，中文简历走得通；
       代价是只对用 Gmail 的人有意义。
   两条都给，由界面按情况选，不替用户猜。
   ============================================================================ */

export interface MailDraft {
  /** 收件人。留空就是打开一封还没填收件人的信 */
  to: string;
  subject: string;
  /** 正文。这里放简历全文纯文本——附件没法由链接带上，见文件头 */
  body: string;
}

/**
 * `mailto:` 的长度预算（整条地址的字符数）。
 * 2048 是 Windows 那条路的硬上限，留 200 余量给主题和收件人。
 */
export const MAILTO_BUDGET = 1800;
/** Gmail 网页版的长度预算。浏览器地址栏本身能到三万，这里取一个稳的数 */
export const GMAIL_BUDGET = 16000;

/** 主题的默认写法。带姓名就写姓名，没有就只写「简历」 */
function defaultSubject(name: string, lang: "zh" | "en"): string {
  const n = name.trim();
  if (lang === "en") return n ? `Resume: ${n}` : "Resume";
  return n ? `简历：${n}` : "简历";
}

/**
 * 写好一封带着简历的信。纯函数，不碰浏览器，不发任何请求。
 *
 * @param text 简历主档纯文本。原样进正文——这一份就是他要投出去的内容，
 *             不加寒暄、不加签名、不加我们的宣传，多一个字都是替他做主。
 */
export function resumeMailDraft(opts: {
  text: string;
  name?: string;
  to?: string;
  subject?: string;
  lang?: "zh" | "en";
}): MailDraft {
  const lang = opts.lang ?? "zh";
  return {
    to: (opts.to ?? "").trim(),
    subject: (opts.subject ?? "").trim() || defaultSubject(opts.name ?? "", lang),
    body: opts.text.replace(/\r?\n/g, "\r\n").trim(),
  };
}

/** 系统默认邮件客户端的地址 */
export function mailtoUrl(d: MailDraft): string {
  const q = `subject=${encodeURIComponent(d.subject)}&body=${encodeURIComponent(d.body)}`;
  return `mailto:${encodeURIComponent(d.to)}?${q}`;
}

/** Gmail 网页版的写信地址 */
export function gmailComposeUrl(d: MailDraft): string {
  const q = new URLSearchParams({ view: "cm", fs: "1", to: d.to, su: d.subject, body: d.body });
  return `https://mail.google.com/mail/?${q.toString()}`;
}

export type MailVia = "client" | "gmail";

/** 这条路装得下这封信吗。装不下要在点之前就说，别等邮件客户端把简历截一半 */
export function fitsMail(d: MailDraft, via: MailVia): boolean {
  return via === "gmail" ? gmailComposeUrl(d).length <= GMAIL_BUDGET : mailtoUrl(d).length <= MAILTO_BUDGET;
}

/**
 * 打开写好的这封信。`client` 走系统邮件客户端（当前标签页跳转，
 * 浏览器会把它交给系统，页面本身不动）；`gmail` 另开一个标签页。
 *
 * 返回是否真的打开了：装不下的那条路不打开，交给界面去说为什么。
 */
export function openMailDraft(d: MailDraft, via: MailVia): boolean {
  if (!fitsMail(d, via)) return false;
  if (via === "gmail") {
    window.open(gmailComposeUrl(d), "_blank", "noopener,noreferrer");
    return true;
  }
  window.location.href = mailtoUrl(d);
  return true;
}
