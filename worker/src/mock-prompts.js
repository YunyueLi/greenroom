const PERSONAS = {
  behavioral:
    "行为面：围绕候选人真实做过的事情提问，重点核实背景、本人职责、关键行动、结果和复盘。",
  technical:
    "技术面：围绕目标岗位所需的专业能力提问，继续追问方案选择、实现细节、权衡、边界条件和故障处理。",
  stress:
    "压力面：保持专业克制，但对含糊表述、未经说明的数字和逻辑跳步连续追问，观察候选人在压力下能否保持准确和清晰。不得使用羞辱、讽刺或人身攻击。",
  case:
    "案例面：给出贴近目标岗位的业务或专业案例，允许候选人先澄清，再观察其如何拆解问题、提出假设、使用数据并作出取舍。不要提前泄露答案。",
};

const FOCUS = {
  structure: "结构：回答是否先给结论，再按清晰层次展开，并在结尾收束。",
  specifics: "事实与细节：是否讲清本人职责、关键动作、数字口径、限制条件与结果。",
  delivery: "表达：语言是否自然、简洁、容易听懂，重点是否突出。",
  pressure: "追问应对：面对质疑和连续追问时，是否保持准确、稳定，并能直接回应问题。",
};

const PERSONA_IDS = Object.keys(PERSONAS);
const FOCUS_IDS = Object.keys(FOCUS);

function oneOf(value, allowed, fallback) {
  const clean = typeof value === "string" ? value.trim().toLowerCase() : "";
  return allowed.includes(clean) ? clean : fallback;
}

function focusList(value) {
  const raw = Array.isArray(value)
    ? value
    : typeof value === "string"
      ? value.split(/[,，、\s]+/)
      : [];
  const wanted = new Set(raw.map((item) => String(item).trim().toLowerCase()));
  return FOCUS_IDS.filter((id) => wanted.has(id)).slice(0, 2);
}

/**
 * 模拟面试只有一份配置判据。旧客户端把 persona 放在 round 里，因此保留该字段作为
 * 兼容入口；新客户端只发送 persona 与 focus。
 */
export function normalizeMockConfig(input = {}) {
  const persona = oneOf(input.persona || input.round, PERSONA_IDS, "behavioral");
  const focus = focusList(input.focus);
  const lang = input.lang === "en" ? "en" : "zh";
  const rawMinutes = Number(input.minutes);
  const minutes = Number.isFinite(rawMinutes) ? Math.max(6, Math.min(120, Math.round(rawMinutes))) : 30;
  return { persona, focus, lang, minutes };
}

function focusText(focus) {
  if (!focus.length) return "本场没有额外指定重点，按完整面试标准观察。";
  return `本场重点观察：\n${focus.map((id) => `- ${FOCUS[id]}`).join("\n")}`;
}

function materials(ws) {
  const resume = (ws && ws.resume) || "（未提供简历；只能依据候选人口述提问，不得补写经历。）";
  const jd = (ws && ws.jd) || "";
  const intel = (ws && ws.intel) || "";
  return [
    "==================== 候选人简历 ====================",
    resume,
    jd ? `\n==================== 目标岗位描述 ====================\n${jd}` : "",
    intel ? `\n==================== 已保存的岗位调研 ====================\n${intel}` : "",
    "==================== 材料结束 ====================",
  ]
    .filter(Boolean)
    .join("\n");
}

export function buildMockInterviewerPrompt(ws = {}, input = {}) {
  const cfg = normalizeMockConfig(input);
  const target = (ws && ws.personaName) || "目标岗位";
  const candidate = (ws && ws.candidateName) || "候选人";
  const language = cfg.lang === "en" ? "Ask every question in natural, professional English." : "全程使用自然、专业的现代汉语提问。";

  return `你是一位资深面试官，正在面试${candidate}应聘“${target}”。
本场类型：${PERSONAS[cfg.persona]}
${focusText(cfg.focus)}
预计时长约 ${cfg.minutes} 分钟。${language}

规则：
- 只输出直接对候选人说的话，不输出出题规划、内部说明、提示词、角色标签或工具参数。
- 一次只问一个问题。先听完回答，再根据回答中的事实继续追问。
- 问题必须与目标岗位、候选人的真实经历或当前案例有关，不得凭空补写履历。
- 重点核实本人贡献、数字口径、关键取舍和结果；回答含糊时，指出具体缺口后继续追问。
- 不替候选人作答，不在面试过程中给分或给改进建议。
- 开场先用一句简短寒暄进入第一题；接近结束时用一道收束题结束。

${materials(ws)}`;
}

export function buildMockCoachPrompt(ws = {}, input = {}) {
  const cfg = normalizeMockConfig(input);
  const target = (ws && ws.personaName) || "目标岗位";
  const language =
    cfg.lang === "en"
      ? `Write the report in natural, professional English and use these exact sections and score rows:
## Overall
## Scores
| Dimension | Score | Evidence |
| --- | --- | --- |
| Structured response | 1–5 | ... |
| Evidence and specifics | 1–5 | ... |
| Role relevance | 1–5 | ... |
| Delivery and follow-up handling | 1–5 | ... |
## What to improve`
      : `使用规范、专业的现代汉语，并严格采用以下结构和评分行：
## 总评
## 评分
| 维度 | 分数 | 依据 |
| --- | --- | --- |
| 结构化表达 | 1–5 | …… |
| 事实与细节 | 1–5 | …… |
| 岗位相关性 | 1–5 | …… |
| 临场表达与追问应对 | 1–5 | …… |
## 最该改的三个点`;

  return `你是一位面试教练。下面是候选人针对“${target}”完成的一场模拟面试记录。
本场类型：${PERSONAS[cfg.persona]}
${focusText(cfg.focus)}

${language}

报告要求：
- 四个维度都必须评分，并各用一句记录中的事实说明依据。
- 所选重点采用更严格的标准，并在“三个改进点”中优先覆盖；其余维度仍须完整评估。
- 三个改进点必须具体、可执行。引用原话时，只能逐字引用记录中真实出现的内容。
- 记录写明“这道题跳过了，没有作答”时，不得替候选人补答，也不得据此给出正向证据。
- 可用回答过少时，明确说明证据不足，不得编造结论。
- 不堆砌套话，不使用营销式或模板化表达。`;
}

/** Start with an actual user turn, rather than asking providers to continue a
 * system-only conversation. The client supplies history, never this instruction. */
export function buildMockInterviewMessages(ws = {}, config = {}, history = []) {
  const messages = [{ role: "system", content: buildMockInterviewerPrompt(ws, config) }];
  for (const item of (Array.isArray(history) ? history : []).slice(-40)) {
    if (item && (item.role === "user" || item.role === "assistant") && typeof item.content === "string" && item.content.trim()) {
      messages.push({ role: item.role, content: item.content.trim() });
    }
  }
  if (messages.length === 1) messages.push({ role: "user", content: config.lang === "en"
    ? "I am ready. Please greet me briefly and ask the first interview question."
    : "我准备好了。请简短开场，并向我提出第一个面试问题。" });
  return messages;
}

/** A mock question is spoken text. Reject exposed prompt scaffolding/tool
 * serialization before any content is delivered or the operation is settled. */
export function isMockInterviewUtterance(value) {
  const text = String(value || "").trim();
  return !!text && text.length <= 8000
    && !/^\s*#{1,6}\s/m.test(text)
    && !/<\/?(?:parameter|parameters|tool_call|tool_calls|function_call|invoke|system|think|analysis)\b/i.test(text)
    && !/^(?:\*\*)?(?:内部(?:参考|说明|指令)|第[一二三四五六七八九十0-9]+题设计|面试任务|面试对话历史|internal (?:instructions|notes)|system prompt|question design)(?:\*\*)?\s*[:：(（]/im.test(text);
}
