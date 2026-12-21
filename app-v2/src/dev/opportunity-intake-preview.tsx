import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { AddOpportunityDialogView, type OpportunityIntakeRuntime } from "../components/AddOpportunityDialogView";
import { Button } from "../components/ui/Button";
import { LanguageScope } from "../i18n";
import type { Opportunity } from "../data/types";
import type { OpportunityDraft } from "../lib/opportunity-intake";
import "../styles/tokens.css";
import "../styles/base.css";
import "../styles/primitives.css";
import "../styles/screens.css";
import "./opportunity-intake-preview.css";

type Scenario = "success" | "missing" | "failure";
function pause(signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    signal.throwIfAborted();
    const abort = () => { clearTimeout(timer); reject(new DOMException("Canceled", "AbortError")); };
    const timer = setTimeout(() => { signal.removeEventListener("abort", abort); resolve(); }, 650);
    signal.addEventListener("abort", abort, { once: true });
  });
}
function previewOpportunity(draft: OpportunityDraft, id: string): Opportunity {
  return { id, company: draft.company, companyShort: "", markHue: "green", role: draft.role, location: draft.location,
    source: "Preview", stage: "sourced", fit: 0, fitFactors: [], comp: "", updated: "", nextAction: { label: "", verb: "" },
    risk: { level: "low", label: "" }, tags: [], jd: draft.jd, requirements: [], research: [], questions: [], rounds: [], artifacts: [], timeline: [], url: draft.url || undefined };
}
function Preview() {
  const [lang, setLang] = useState<"zh" | "en">("zh");
  const [dark, setDark] = useState(false);
  const [scenario, setScenario] = useState<Scenario>("success");
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<Opportunity[]>([]);
  const [message, setMessage] = useState("");
  const button = useRef<HTMLButtonElement>(null);
  const rowsRef = useRef(rows);
  rowsRef.current = rows;
  const zh = lang === "zh";
  const company = zh ? "腾讯" : "Cloudflare";
  const role = zh ? "产品设计师（示例）" : "Product Designer (example)";
  const source = zh
    ? `${company}\n${role}\n\n以下为交互演示用的虚构岗位信息，不代表真实招聘。\n岗位职责：负责产品体验与交互设计，结合用户研究提出改进方案，与工程团队协作完成设计验证。\n任职要求：具备产品设计经验，能够清晰表达设计依据，关注可访问性与跨设备体验。`
    : `${company}\n${role}\n\nFictional role for this interaction preview, not a real vacancy.\nResponsibilities: Design product experiences, use user research to propose improvements, and collaborate with engineering on validation.\nRequirements: Product design experience, clear communication, accessibility awareness, and cross-device interaction skills.`;
  useEffect(() => { document.documentElement.dataset.theme = dark ? "dark" : "light"; document.documentElement.lang = zh ? "zh-CN" : "en"; }, [dark, zh]);
  const respond = async (signal: AbortSignal) => {
    await pause(signal);
    if (scenario === "failure") throw new Error("Fictional source failure");
  };
  const runtime: OpportunityIntakeRuntime = {
    readLink: async (url, signal) => { await respond(signal); return { company, role, jd: source, url, location: "" }; },
    readImage: async (_data, signal) => { await respond(signal); return source; },
    identify: async (_draft, signal) => { await respond(signal); return { company: scenario === "missing" ? "" : company, role: scenario === "missing" ? "" : role }; },
    currentOpportunities: () => rowsRef.current,
    create: (draft, analyze) => {
      setRows(current => [...current, previewOpportunity(draft, `preview-${current.length + 1}`)]);
      setMessage(zh ? `已在本页预览中创建${analyze ? "，分析仅为模拟" : ""}。` : `Created in this preview only${analyze ? "; analysis is simulated" : ""}.`);
    },
    openExisting: id => setMessage(zh ? `已定位本页已有记录：${id}。` : `Existing preview record selected: ${id}.`),
    describeError: () => zh ? "模拟读取失败。原始材料已保留，可以重试或手动填写。" : "Simulated reading failure. Your source remains available for retry or manual entry.",
  };
  return <LanguageScope lang={lang} onChange={setLang}>
    <main className="intake-preview">
      <header><h1>{zh ? "岗位导入交互预览" : "Role intake preview"}</h1>
        <p>{zh ? "使用实际界面组件、虚构岗位与模拟识别结果。无需登录，所有操作仅保留在本页内存，不连接账号、不访问招聘网站或模型服务。" : "Production interface with fictional roles and simulated recognition. No sign-in is needed. Actions stay in this page's memory; no account, job site, or model service is connected."}</p>
      </header>
      <div className="intake-preview-controls">
        <label htmlFor="intake-preview-scenario">{zh ? "识别结果" : "Recognition result"}<select id="intake-preview-scenario" className="dlg-input" value={scenario} onChange={event => setScenario(event.target.value as Scenario)}>
          <option value="success">{zh ? "识别成功" : "Successful reading"}</option><option value="missing">{zh ? "身份信息缺失" : "Missing identity"}</option><option value="failure">{zh ? "读取失败" : "Reading failure"}</option>
        </select></label>
        <Button onClick={() => setLang(zh ? "en" : "zh")}>{zh ? "English" : "中文"}</Button>
        <Button onClick={() => setDark(value => !value)}>{zh ? dark ? "浅色" : "深色" : dark ? "Light" : "Dark"}</Button>
        <Button onClick={() => { setRows([]); setMessage(""); }}>{zh ? "清空预览记录" : "Clear preview records"}</Button>
      </div>
      <Button ref={button} size="lg" variant="primary" onClick={() => setOpen(true)}>{zh ? "体验添加岗位" : "Try adding a role"}</Button>
      <p className="intake-preview-hint">{zh ? "正文已预填示例。也可以切换链接或截图输入；识别会返回同一份虚构示例，确认后可再次打开测试重复检测。" : "The text example is prefilled. You can also try a link or screenshot; recognition returns the same fictional fixture. After confirming, reopen to try duplicate detection."}</p>
      {message && <p role="status">{message}</p>}
      <section className="intake-preview-records" aria-label={zh ? "本页预览记录" : "Preview records"}>
        <h2>{zh ? `本页预览记录（${rows.length}）` : `Preview records (${rows.length})`}</h2>
        {rows.length ? rows.map(row => <article key={row.id}><strong>{row.company}</strong><span>{row.role}</span><p>{row.jd}</p></article>) : <p>{zh ? "尚未确认创建。识别和编辑不会在这里新增记录。" : "No creation has been confirmed. Reading and editing do not add records here."}</p>}
      </section>
      <AddOpportunityDialogView key={lang} open={open} onOpenChange={setOpen} returnFocusRef={button} opportunities={rows} hasSession runtime={runtime} initialText={source}
        queuedImport={<p className="gen-hint">{zh ? "交互预览：以下识别结果为虚构数据，确认仅保存到本页内存。" : "Interaction preview: recognition uses fictional data; confirmation saves only to this page's memory."}</p>} />
    </main>
  </LanguageScope>;
}
if (import.meta.env.DEV) createRoot(document.getElementById("root")!).render(<Preview />);
