/* ============================================================================
   账号身份只算一次
   ----------------------------------------------------------------------------
   工作区里的 profile.name 是「候选人姓名」：它可能由简历识别后经用户确认，也会进入
   简历、材料生成和面试上下文。它不是登录账号的显示名，不能出现在全局账号入口里。

   账号昵称来自认证资料，和候选人姓名互不覆盖。老账号还没设置昵称时，用邮箱前缀作
   可辨认的回退；只有连邮箱也拿不到的异常态才显示中性的「账号 / Account」。头像种子
   只来自账号邮箱或用户主动更换后的种子，不再来自简历姓名或示例人物。这样退出、切换
   账号、导入另一份简历时，全局身份都不会跟着候选人资料漂移。
   ============================================================================ */

/** 从名字取缩写：中文取头两个字，拉丁取前两个词的首字母。 */
export function initialsOf(name: string): string {
  const s = (name || "").trim();
  if (!s) return "?";
  /* 中日韩文字没有词边界，取首字母只会得到一个字，两个字才认得出是谁 */
  if (/^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(s)) {
    return s.slice(0, 2);
  }
  const words = s.split(/[\s._-]+/).filter(Boolean);
  if (words.length >= 2) return (words[0][0] + words[1][0]).toUpperCase();
  return s.slice(0, 2).toUpperCase();
}

export interface Identity {
  /** 界面上显示的名字 */
  name: string;
  /** 头像兜底用的缩写 */
  initials: string;
  /** 缩写底色（沿用工作区那份，保持同一个人同一个颜色） */
  hue: string;
  /** 登录邮箱；没登录是空串 */
  email: string;
  /** 生成式头像的种子：他摇过就用摇出来的，没摇过就用名字 */
  seed: string;
}

export const ACCOUNT_DISPLAY_NAME_MAX = 50;

/**
 * 账号昵称进入界面和认证资料前只保留可见的单行文本。Unicode、中文和空格都允许；
 * 控制字符与连续空白收拢，避免昵称把侧栏、菜单或设置页撑坏。
 */
export function normalizeAccountDisplayName(value: unknown): string {
  if (typeof value !== "string") return "";
  const normalized = value
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return Array.from(normalized).slice(0, ACCOUNT_DISPLAY_NAME_MAX).join("");
}

export function resolveAccountIdentity(input: {
  email?: string | null;
  displayName?: string | null;
  signedInLabel: string;
  signedOutLabel: string;
  hue: string;
  seed?: string | null;
}): Identity {
  const email = (input.email || "").trim();
  const fromEmail = email ? email.split("@")[0] : "";
  const displayName = normalizeAccountDisplayName(input.displayName);
  const name = email ? displayName || fromEmail || input.signedInLabel : input.signedOutLabel;
  const initials = initialsOf(displayName || fromEmail || name);
  const seed = (input.seed || "").trim() || email || "greenroom-account";
  return { name, initials, hue: input.hue, email, seed };
}
