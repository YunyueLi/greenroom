import { mockStream, type MockInput } from "./api";
import type { Opportunity } from "../data/types";
import { currentResumeArtifact, currentResumeText, getWorkspace } from "../data/store";

/* ============================================================================
   模拟面试的真实会话
   ----------------------------------------------------------------------------
   之前这一屏是「固定几道题 + 用正则数候选人答案里有没有数字/STAR 词来打分」，
   没有后端参与。后端其实一直都在：/api/mock 的 stage=interview 让模型扮面试官
   出题追问，stage=report 出面后报告。

   报告的格式是后端提示词里定死的：
     ## 总评      两三句话，过不过、卡在哪
     ## 评分      Markdown 表格，四个维度各给 1–5 分并引用原话作依据
     ## 最该修的三个点
   四个维度正好对上这一屏原有的四条分数——所以报告能直接喂进现成的界面，
   不用为了接后端重画复盘页。
   ============================================================================ */

export type Turn = { role: "assistant" | "user"; content: string };

export interface MockResumeSnapshot {
  text: string;
  candidateName: string;
  artifact: {
    documentId: string;
    resumeFileId: string;
    revision: number;
    versionId?: string;
    contentHash: string;
    language: "zh" | "en";
  } | null;
}

/** 开始面试时只捕获一次；后面的追问与报告都读这份不可变快照。 */
export function captureMockResume(): MockResumeSnapshot {
  const workspace = getWorkspace();
  const artifact = currentResumeArtifact(workspace);
  return {
    text: currentResumeText(workspace),
    candidateName: workspace.profile?.name ?? "",
    artifact: artifact ? {
      documentId: artifact.documentId,
      resumeFileId: artifact.resumeFileId,
      revision: artifact.revision,
      ...(artifact.versionId ? { versionId: artifact.versionId } : {}),
      contentHash: artifact.textHash,
      language: artifact.language,
    } : null,
  };
}

function ctxOf(cfg: SessionCfg): NonNullable<MockInput["ws"]> {
  return {
    candidateName: cfg.candidateName || cfg.resume.candidateName,
    personaName: `${cfg.opp.company} — ${cfg.opp.role}`,
    resume: cfg.resume.text,
    jd: cfg.opp.jd,
    // 公司研究拼成一段喂进去：面试官问得准不准，全看它知道多少
    intel: cfg.opp.research.map((r) => `## ${r.title}\n${r.body}`).join("\n\n"),
  };
}

export interface SessionCfg {
  opp: Opportunity;
  candidateName: string;
  persona: string;
  focus: string[];
  lang: "zh" | "en";
  minutes: number;
  resume: MockResumeSnapshot;
}


/* 这两段提示词原来在这个文件里各存了一份，理由是「后端那条要登录、而对话是浏览器
   直连他自己的密钥」。现在两个前提都不成立了：面试官和教练的提示词属于产品层话术，
   写在前端等于随公开的页面发出去；而后端这条路已经能同时认登录态和自带密钥
   （见 api.ts 的 authHeaders）。所以只留后端那一份，这边不再存第二份。 */

/** 面试官的下一轮（开场第一问也走这里，history 空着即可）。逐块回调，界面边收边显示。 */
export async function nextQuestion(
  cfg: SessionCfg,
  history: Turn[],
  onDelta: (s: string) => void,
  signal?: AbortSignal
): Promise<string> {
  let full = "";
  const ws = ctxOf(cfg);
  for await (const chunk of mockStream(
    {
      stage: "interview",
      history,
      persona: cfg.persona,
      focus: cfg.focus,
      lang: cfg.lang,
      minutes: cfg.minutes,
      ws,
    },
    signal
  )) {
    full += chunk;
    onDelta(chunk);
  }
  return full.trim();
}

/** 面后报告。 */
export async function finalReport(
  cfg: SessionCfg,
  history: Turn[],
  onDelta: (s: string) => void,
  signal?: AbortSignal
): Promise<string> {
  let full = "";
  const ws = ctxOf(cfg);
  for await (const chunk of mockStream(
    {
      stage: "report",
      history,
      persona: cfg.persona,
      focus: cfg.focus,
      lang: cfg.lang,
      minutes: cfg.minutes,
      ws,
    },
    signal
  )) {
    full += chunk;
    onDelta(chunk);
  }
  return full.trim();
}

/* ---- 解析报告 --------------------------------------------------------------- */

export interface ReportDims {
  structure: number;
  specifics: number;
  relevance: number;
  delivery: number;
}
export interface ParsedReport {
  verdict: string;
  dims: ReportDims | null;
  /** 「最该修的三个点」原样保留，模型给的就是可直接背的改法，不再二次加工 */
  fixes: string[];
  /** 解析不出结构时的兜底：整篇原文照给，总比什么都不显示强 */
  raw: string;
}

/* 维度名按关键词认，不按完整字符串——模型可能写「结构化表达」也可能写「表达结构」 */
const DIM_KEYS: [RegExp, keyof ReportDims][] = [
  [/结构|structure/i, "structure"],
  [/事实|细节|证据|数字|出处|evidence|specific/i, "specifics"],
  [/匹配|岗位|relevan|fit/i, "relevance"],
  [/临场|追问|抗压|压力|follow-up|probe|pressure|deliver/i, "delivery"],
];

function sections(md: string): Record<string, string> {
  const out: Record<string, string> = {};
  // 按 ## 切段；标题行本身不进正文
  const parts = md.split(/^##\s+/m);
  for (const p of parts.slice(1)) {
    const nl = p.indexOf("\n");
    const title = (nl < 0 ? p : p.slice(0, nl)).trim();
    out[title] = (nl < 0 ? "" : p.slice(nl + 1)).trim();
  }
  return out;
}

export function parseReport(md: string): ParsedReport {
  const raw = md.trim();
  const sec = sections(raw);
  const verdictKey = Object.keys(sec).find((k) => /总评|verdict|overall/i.test(k));
  const scoreKey = Object.keys(sec).find((k) => /评分|score|rating/i.test(k));
  const fixKey = Object.keys(sec).find((k) => /最该修|修的|fix|improve/i.test(k));

  let dims: ReportDims | null = null;
  if (scoreKey) {
    const got: Partial<ReportDims> = {};
    for (const line of sec[scoreKey].split("\n")) {
      if (!line.trim().startsWith("|")) continue;
      const cells = line.split("|").map((c) => c.trim()).filter((_, i, a) => i > 0 && i < a.length - 1);
      if (cells.length < 2) continue;
      // 表头行与 |---| 分隔行都没有分数，自然被下面这步过掉
      const num = cells[1].match(/(\d+(?:\.\d+)?)/);
      if (!num) continue;
      const hit = DIM_KEYS.find(([re]) => re.test(cells[0]));
      if (!hit) continue;
      const v = parseFloat(num[1]);
      // 提示词要 1–5 分；万一模型给了百分制就照原样收
      got[hit[1]] = Math.max(0, Math.min(100, v <= 5 ? Math.round((v / 5) * 100) : Math.round(v)));
    }
    if (Object.keys(got).length === 4) dims = got as ReportDims;
  }

  const fixes = fixKey
    ? sec[fixKey]
        .split(/\n(?=\s*(?:[-*]|\d+[.、)]))/)
        .map((s) => s.replace(/^\s*(?:[-*]|\d+[.、)])\s*/, "").trim())
        .filter(Boolean)
    : [];

  return {
    verdict: verdictKey ? sec[verdictKey] : "",
    dims,
    fixes,
    raw,
  };
}
