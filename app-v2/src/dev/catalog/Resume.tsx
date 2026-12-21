import { useMemo, useState } from "react";
import { useLang } from "../../i18n";
import { Button } from "../../components/ui/Button";
import { Select } from "../../components/ui/Select";
import { ResumeDateField } from "../../components/ResumeDateField";
import { ResumeSheet, SHEET_DEFAULT, type PaperSize } from "../../components/ResumeSheet";
import { ResumeDiagnosis } from "../../components/ResumeDiagnosis";
import { parseResume } from "../../lib/resume-doc";
import type { DiagItem } from "../../lib/resume-check";
import { FitSummary } from "../../components/FitSummary";
import type { FitResult } from "../../lib/resume-fit";
import { ComponentDoc, Section } from "./Frame";
import { exampleResumes } from "./fixtures";

export function ResumeExamples() {
  const { lang } = useLang();
  const text = (zh: string, en: string) => (lang === "zh" ? zh : en);
  const [period, setPeriod] = useState("2023.04 — 2026.06");
  const [month, setMonth] = useState("");
  const [language, setLanguage] = useState<"zh" | "en">("zh");
  const [paper, setPaper] = useState<PaperSize>("a4");
  const [watermark, setWatermark] = useState(false);
  const [diagOpen, setDiagOpen] = useState(false);
  const [clear, setClear] = useState(false);
  const [jump, setJump] = useState("");
  const [assessed, setAssessed] = useState(true);
  const [pages, setPages] = useState(1);
  const doc = useMemo(() => parseResume(exampleResumes[language]), [language]);
  const findings: DiagItem[] = clear
    ? []
    : [
        {
          id: "example-hard",
          group: "hard",
          sev: "red",
          title: text("示例缺少联系邮箱", "Example contact email is missing"),
          detail: text(
            "这是一条用于展示诊断状态的虚构结论。",
            "A fictional finding used to demonstrate diagnosis states.",
          ),
          target: "__basic",
        },
        {
          id: "example-express",
          group: "express",
          sev: "amber",
          title: text("项目结果需要说明验证方式", "Project outcomes need verification details"),
          detail: text(
            "在项目描述中补充衡量方法和你负责的部分。",
            "Add the measurement method and your role to the project description.",
          ),
          target: "项目经历",
        },
      ];
  const fit: FitResult = {
    score: assessed ? 80 : null,
    band: assessed ? "fair" : "unknown",
    lines: [],
    hits: [],
    gaps: [
      {
        requirement: text("补充跨团队交付依据", "Add cross-team delivery evidence"),
        status: "partial",
        weight: "strong",
        evidence: text("只有项目概述", "Only a project overview is present"),
      },
    ],
    gates: [
      {
        kind: "location",
        need: text("上海", "Shanghai"),
        have: text("上海", "Shanghai"),
        state: "pass",
      },
      {
        kind: "years",
        need: text("三年经验", "Three years of experience"),
        have: "",
        state: "unknown",
      },
    ],
    basis: { covered: 8, total: 10, n: 5, nStrong: 3, nPartial: 2, nGap: 0 },
    from: "reuse",
  };
  return (
    <Section
      id="resume"
      title={text("简历与日期", "Resume and dates")}
      description={text(
        "真实日期编辑、简历纸面与诊断组件。简历内容和检查结论均为虚构示例，编辑不会写入账号。",
        "Actual date editing, resume-sheet and diagnosis components. Resume content and findings are fictional; edits do not enter the account.",
      )}
    >
      <ComponentDoc names={["resume-date"]}>
        <div className="ui-fields">
          <div className="ui-stack">
            <label>{text("项目时间区间", "Project period")}</label>
            <ResumeDateField
              value={period}
              onChange={setPeriod}
              mode="range"
              family="2023.04"
              resumeLang={lang}
              label={text("项目时间区间", "Project period")}
              dataCell="catalog-period"
            />
            <output id="catalog-period-value">{period || text("未填写", "Not set")}</output>
          </div>
          <div className="ui-stack">
            <label>{text("获奖月份", "Award month")}</label>
            <ResumeDateField
              value={month}
              onChange={setMonth}
              mode="single"
              family="2023.04"
              resumeLang={lang}
              label={text("获奖月份", "Award month")}
              dataCell="catalog-month"
            />
            <output>{month || text("未填写", "Not set")}</output>
          </div>
        </div>
      </ComponentDoc>
      <ComponentDoc names={["resume-sheet"]}>
        <div className="catalog-example-toolbar">
          <div className="ui-actions">
            <Button
              id="catalog-resume-zh"
              aria-pressed={language === "zh"}
              variant={language === "zh" ? "subtle" : "ghost"}
              onClick={() => setLanguage("zh")}
            >
              中文简历
            </Button>
            <Button
              id="catalog-resume-en"
              aria-pressed={language === "en"}
              variant={language === "en" ? "subtle" : "ghost"}
              onClick={() => setLanguage("en")}
            >
              English resume
            </Button>
            <Select
              id="catalog-paper-size"
              ariaLabel={text("简历纸张", "Resume paper size")}
              value={paper}
              onChange={(value) => setPaper(value as PaperSize)}
              options={[
                { value: "a4", label: "A4" },
                { value: "letter", label: "Letter" },
              ]}
            />
            <Button
              id="catalog-watermark"
              aria-pressed={watermark}
              variant={watermark ? "subtle" : "ghost"}
              onClick={() => setWatermark(!watermark)}
            >
              {text("水印示例", "Watermark example")}
            </Button>
          </div>
          <span className="ui-muted">{text(`${pages} 页`, `${pages} page${pages === 1 ? "" : "s"}`)}</span>
        </div>
        <div id="catalog-resume-sheet" className="catalog-resume-sheet">
          <ResumeSheet
            doc={doc}
            style={{ ...SHEET_DEFAULT, paperSize: paper }}
            scale={0.8}
            language={language}
            watermark={watermark}
            interactiveLinks={false}
            onPages={setPages}
          />
        </div>
      </ComponentDoc>
      <ComponentDoc names={["fit-summary"]}>
        <p className="ui-muted">
          {text(
            "以下为人工编写的虚构匹配结果，仅用于查看组件状态。",
            "The following fit result is authored fictional data for inspecting component states.",
          )}
        </p>
        <FitSummary fit={fit} />
        <Button variant="ghost" aria-pressed={!assessed} onClick={() => setAssessed(!assessed)}>
          {text("切换未评估状态", "Toggle unassessed state")}
        </Button>
      </ComponentDoc>
      <ComponentDoc names={["diagnosis"]}>
        <div className="ui-actions">
          <Button id="catalog-diagnosis-open" onClick={() => setDiagOpen(true)}>
            {text("查看示例诊断", "View example diagnosis")}
          </Button>
          <Button aria-pressed={clear} variant={clear ? "subtle" : "ghost"} onClick={() => setClear(!clear)}>
            {text("无问题状态", "Clear state")}
          </Button>
        </div>
        <p role="status">
          {jump
            ? text(`定位结果：${jump}（仅展示定位目标）`, `Target: ${jump} (display only)`)
            : text("打开查看不同严重度，或切换无问题状态。", "Open severity examples or switch to a clear result.")}
        </p>
        <ResumeDiagnosis
          open={diagOpen}
          onOpenChange={setDiagOpen}
          items={findings}
          hasOpp={false}
          onJump={(target) => {
            setJump(target);
            setDiagOpen(false);
          }}
        />
      </ComponentDoc>
    </Section>
  );
}
