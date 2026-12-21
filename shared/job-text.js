/* 招聘信息正文的确定性识别。聊天粘贴与浏览器页面回退共用，避免两个入口口径漂移。 */
export function looksLikeJd(text) {
  const s = text.trim();
  if (s.length < 120) return false;
  const signals = [
    /岗位职责|工作职责|职位描述|岗位描述/,
    /任职要求|任职资格|职位要求|岗位要求|我们希望你/,
    /招聘|职位名称|工作地点/,
    /薪资|薪酬|待遇|\d+\s*[-–~]\s*\d+\s*[kK]/,
    /五险一金|双休|年终奖|期权/,
    /本科及以上|硕士及以上|学历/,
    /\d+\s*年(以上)?(相关)?(工作)?经验/,
    /responsibilit/i,
    /requirements?|qualifications?/i,
    /about (the )?(role|job|position|team)/i,
    /we('| a)re (looking for|hiring|seeking)/i,
    /\byears? of experience\b/i,
  ];
  const hits = signals.filter((re) => re.test(s)).length;
  return hits >= 3 || (hits >= 2 && s.length >= 400);
}

/** 整页文字够像招聘原文才收下，并清理浏览器可见文本里常见的空白噪声。 */
export function jobPostingText(text) {
  const clean = text.replace(/\u00a0/g, " ").replace(/[ \t]+\n/g, "\n").trim();
  if (!looksLikeJd(clean)) return null;
  return clean;
}
