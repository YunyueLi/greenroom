import { useRef, useState } from "react";
import * as Switch from "@radix-ui/react-switch";
import { HelpCircle, Search, FileText, Columns3, Palette } from "lucide-react";
import { LangToggle } from "../../components/Brand";
import { useLang } from "../../i18n";
import { Button } from "../../components/ui/Button";
import {
  Pill,
  Tag,
  SampleTag,
  StageBadge,
  RiskTag,
  FitScore,
  FitRing,
  Meter,
  ScoreRow,
  SourceChip,
  AiMark,
  AiWorking,
  GenStatus,
  Hint,
  Kbd,
  Divider,
  Eyebrow,
  STAGES,
} from "../../components/primitives";
import { ConfirmDialog } from "../../components/ConfirmDialog";
import { CommandPaletteView, type CommandItem } from "../../components/shell/CommandPaletteView";
import { ComponentDoc, Section } from "./Frame";

export function SelectionPatterns() {
  const { lang } = useLang();
  const [checked, setChecked] = useState(true);
  const [on, setOn] = useState(false);
  const [density, setDensity] = useState(50);
  return (
    <ComponentDoc names={["check-switch-slider"]}>
      <div className="catalog-selection-patterns">
        <label>
          <input
            id="catalog-checkbox"
            className="ptbl-check"
            type="checkbox"
            checked={checked}
            onChange={(e) => setChecked(e.target.checked)}
          />
          <span>{lang === "zh" ? "选中这份示例材料" : "Select this example material"}</span>
        </label>
        <label>
          <input className="ptbl-check" type="checkbox" disabled />
          <span>{lang === "zh" ? "暂不可选" : "Unavailable"}</span>
        </label>
        <label>
          <Switch.Root
            id="catalog-switch"
            className="sw"
            checked={on}
            onCheckedChange={setOn}
            aria-label={lang === "zh" ? "显示补充说明" : "Show additional notes"}
          >
            <Switch.Thumb className="sw-thumb" />
          </Switch.Root>
          <span>{lang === "zh" ? "显示补充说明" : "Show additional notes"}</span>
        </label>
        {on && (
          <p role="status">
            {lang === "zh"
              ? "补充说明现在可见。开关只改变这一份示例。"
              : "Additional notes are visible. The switch only changes this example."}
          </p>
        )}
        <label htmlFor="catalog-range">
          {lang === "zh" ? "预览数值" : "Example value"}
          <output>{density}%</output>
        </label>
        <input
          id="catalog-range"
          type="range"
          min="0"
          max="100"
          step="10"
          value={density}
          onChange={(e) => setDensity(Number(e.target.value))}
        />
      </div>
    </ComponentDoc>
  );
}

export function StatusExamples() {
  const { lang } = useLang();
  const text = (zh: string, en: string) => (lang === "zh" ? zh : en);
  const [sourceOpen, setSourceOpen] = useState(false);
  return (
    <Section
      id="status"
      title={text("标记与分数", "Badges and scores")}
      description={text(
        "用文案解释状态，用颜色帮助扫读。所有分数和来源都是预览用虚构数据。",
        "Text explains state; color helps scanning. Scores and sources here are fictional preview data.",
      )}
    >
      <ComponentDoc names={["pill", "tag", "sample-tag"]}>
        <div className="ui-actions">
          {(["neutral", "signal", "blue", "amber", "red", "violet"] as const).map((tone, index) => (
            <Pill key={tone} tone={tone} dot>
              {
                [
                  text("待开始", "Not started"),
                  text("已就绪", "Ready"),
                  text("处理中", "In progress"),
                  text("待核对", "Needs review"),
                  text("有问题", "Needs attention"),
                  text("AI 建议", "AI suggestion"),
                ][index]
              }
            </Pill>
          ))}
        </div>
        <div className="ui-actions">
          <Tag>{text("产品管理", "Product management")}</Tag>
          <Tag>{text("跨地区与多语言协作", "Cross-region and multilingual collaboration")}</Tag>
          <SampleTag />
        </div>
      </ComponentDoc>
      <ComponentDoc names={["stage-badge", "risk"]}>
        <div className="ui-actions">
          {STAGES.map((stage) => (
            <StageBadge key={stage} stage={stage} />
          ))}
        </div>
        <div className="ui-stack">
          <RiskTag level="low" label={text("现有材料已支持这条要求", "Existing material supports this requirement")} />
          <RiskTag level="medium" label={text("需要补充项目依据", "Additional project evidence needed")} />
          <RiskTag level="high" label={text("尚无对应工作经历", "No corresponding work experience")} />
          <p className="ui-muted">
            {text(
              "未判断时不渲染风险标签，不自动视为低风险。",
              "An unassessed risk renders no tag; it is not treated as low risk.",
            )}
          </p>
        </div>
      </ComponentDoc>
      <ComponentDoc names={["fit-score", "fit-ring", "meter", "score-row"]}>
        <div className="catalog-score-bands">
          {[92, 81, 70, 54].map((value) => (
            <div key={value}>
              <FitRing value={value} size={48} />
              <FitScore value={value} />
            </div>
          ))}
          <div>
            <span>{text("未评估", "Unassessed")}</span>
            <FitScore value={0} unknown />
          </div>
        </div>
        <div className="ui-stack">
          <ScoreRow label={text("用户研究", "User research")} value={92} />
          <ScoreRow label={text("项目证据", "Project evidence")} value={78} />
          <ScoreRow label={text("行业经验", "Industry experience")} value={54} />
          <div className="catalog-meter-row">
            <span>{text("材料完整度", "Material completeness")}</span>
            <Meter value={70} />
            <span className="num">70%</span>
          </div>
        </div>
      </ComponentDoc>
      <ComponentDoc names={["source", "ai-mark"]}>
        <div className="ui-actions">
          <SourceChip label={text("职位描述", "Job description")} kind="jd" confidence="high" date="2026-09-08" />
          <SourceChip label={text("项目复盘", "Project review")} kind="story" included />
          <SourceChip
            label={text("核对示例来源", "Inspect example source")}
            kind="web"
            confidence="low"
            onClick={() => setSourceOpen(!sourceOpen)}
          />
          <AiMark label={text("AI 建议", "AI suggestion")} />
        </div>
        {sourceOpen && (
          <p role="status">
            {text(
              "虚构来源：山岚实验室产品设计项目复盘。尚未核对的内容需要回到原材料确认。",
              "Fictional source: Shanlan Lab product-design review. Unverified content must be checked against the original material.",
            )}
          </p>
        )}
      </ComponentDoc>
    </Section>
  );
}

export function AdditionalFeedback() {
  const { lang } = useLang();
  const [state, setState] = useState<"running" | "failed" | "done">("failed");
  return (
    <ComponentDoc names={["gen-status", "ai-working"]}>
      <div className="ui-stack">
        <AiWorking label={lang === "zh" ? "正在整理示例材料" : "Organizing example material"} />
        <GenStatus
          o={{
            generating: state === "running",
            genError: state === "failed" ? "example failure" : undefined,
          }}
          onRetry={() => setState("running")}
        />
        <div className="ui-actions">
          <Button id="catalog-gen-fail" onClick={() => setState("failed")}>
            {lang === "zh" ? "展示失败" : "Show failure"}
          </Button>
          <Button id="catalog-gen-done" disabled={state === "done"} onClick={() => setState("done")}>
            {lang === "zh" ? "完成示例" : "Complete example"}
          </Button>
        </div>
        <p role="status">
          {state === "done"
            ? lang === "zh"
              ? "示例完成，生成状态已移除。"
              : "Example complete; generation status removed."
            : lang === "zh"
              ? "使用重试、完成和失败按钮检查状态变化。"
              : "Use retry, complete and failure actions to inspect transitions."}
        </p>
      </div>
    </ComponentDoc>
  );
}

export function AdditionalOverlays() {
  const { lang } = useLang();
  const [open, setOpen] = useState(false);
  const [present, setPresent] = useState(true);
  const trigger = useRef<HTMLElement | null>(null);
  return (
    <>
      <ComponentDoc names={["confirm"]}>
        <div className="ui-actions">
          <Button
            id="catalog-confirm-open"
            variant="danger"
            disabled={!present}
            onClick={(e) => {
              trigger.current = e.currentTarget;
              setOpen(true);
            }}
          >
            {lang === "zh" ? "移除一份示例" : "Remove an example"}
          </Button>
          <Button variant="ghost" disabled={present} onClick={() => setPresent(true)}>
            {lang === "zh" ? "重置示例" : "Reset example"}
          </Button>
        </div>
        <p role="status">
          {present
            ? lang === "zh"
              ? "当前有 1 份内存示例材料。"
              : "One in-memory example is present."
            : lang === "zh"
              ? "示例已移除，可用重置恢复。"
              : "Example removed. Reset to restore it."}
        </p>
        <ConfirmDialog
          open={open}
          onOpenChange={setOpen}
          returnFocusRef={trigger}
          title={lang === "zh" ? "移除这份示例？" : "Remove this example?"}
          body={
            lang === "zh"
              ? "只移除当前页面里的虚构材料，可通过“重置示例”恢复。"
              : "Only remove fictional material from this page. Use Reset example to restore it."
          }
          confirmLabel={lang === "zh" ? "移除示例" : "Remove example"}
          onConfirm={() => setPresent(false)}
        />
      </ComponentDoc>
      <ComponentDoc names={["hint"]}>
        <div className="ui-actions">
          {(["top", "right", "bottom", "left"] as const).map((side, i) => (
            <Hint
              key={side}
              side={side}
              label={lang === "zh" ? "这个动作只更新当前页面的示例。" : "This action only updates this page’s example."}
            >
              <Button id={`catalog-hint-${side}`} variant="ghost" icon={<HelpCircle size={16} />}>
                {lang === "zh" ? ["上方提示", "右侧提示", "下方提示", "左侧提示"][i] : `${side} tooltip`}
              </Button>
            </Hint>
          ))}
        </div>
      </ComponentDoc>
    </>
  );
}

export function NavigationExamples() {
  const { lang } = useLang();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [result, setResult] = useState("");
  const trigger = useRef<HTMLElement | null>(null);
  const text = (zh: string, en: string) => (lang === "zh" ? zh : en);
  const options = [
    {
      id: "colors",
      title: text("查看视觉基础", "View foundations"),
      target: "foundations",
      icon: <Palette size={16} />,
    },
    {
      id: "table",
      title: text("打开机会表格示例", "Open opportunity table example"),
      target: "pipeline",
      icon: <Columns3 size={16} />,
    },
    {
      id: "sheet",
      title: text("查看简历纸面", "View resume sheet"),
      target: "resume",
      icon: <FileText size={16} />,
    },
  ];
  const items: CommandItem[] = options
    .filter((option) => option.title.toLowerCase().includes(query.trim().toLowerCase()))
    .map((option) => ({
      id: option.id,
      label: option.title,
      icon: option.icon,
      group: text("本页示例", "Examples on this page"),
      run: () => {
        setResult(option.title);
        setOpen(false);
        window.location.hash = option.target;
      },
    }));
  const rows = query
    ? [
        ...items,
        {
          id: "ask",
          label: text("问 Greenroom", "Ask Greenroom"),
          group: "ask",
          icon: <Search size={15} />,
          run: () => {
            setResult(text(`已在本地记录问题：${query}（未发送）`, `Question recorded locally: ${query} (not sent)`));
            setOpen(false);
          },
        },
      ]
    : items;
  return (
    <Section
      id="navigation"
      title={text("导航与命令", "Navigation and commands")}
      description={text(
        "从明确的入口进入任务。命令面板内支持搜索、方向键、回车和 Esc，示例动作只定位本页。",
        "Enter tasks through clear controls. The palette supports search, arrow keys, Enter and Escape; example actions stay on this page.",
      )}
    >
      <ComponentDoc names={["command"]}>
        <Button
          id="catalog-command-open"
          icon={<Search size={16} />}
          onClick={(event) => {
            trigger.current = event.currentTarget;
            setQuery("");
            setOpen(true);
          }}
        >
          {text("搜索示例或执行命令", "Search examples or run a command")}
        </Button>
        <p role="status" id="catalog-command-result">
          {result || text("试试搜索“简历”，或输入没有匹配的文字。", "Try “resume”, or enter a query with no matches.")}
        </p>
        <CommandPaletteView
          open={open}
          onOpenChange={setOpen}
          query={query}
          onQueryChange={setQuery}
          items={items}
          rows={rows}
          returnFocusRef={trigger}
        />
      </ComponentDoc>
      <ComponentDoc names={["lang-toggle"]}>
        <LangToggle />
      </ComponentDoc>
      <ComponentDoc names={["kbd", "divider", "eyebrow"]}>
        <div className="catalog-keyboard">
          <span>
            <Kbd>↑</Kbd>
            <Kbd>↓</Kbd>
            {text("移动选项", "Move selection")}
          </span>
          <span>
            <Kbd>Enter</Kbd>
            {text("确认", "Confirm")}
          </span>
          <span>
            <Kbd>Esc</Kbd>
            {text("关闭", "Close")}
          </span>
          <span>
            <Kbd>Tab</Kbd>
            {text("下一个控件", "Next control")}
          </span>
        </div>
        <Divider />
        <div className="ui-actions">
          <Eyebrow>{text("菜单分组", "Menu group")}</Eyebrow>
          <span>{text("现有紧凑菜单中的辅助组名示例", "A supplementary label in existing compact menus")}</span>
        </div>
        <Divider label={text("已归档材料", "Archived material")} />
      </ComponentDoc>
    </Section>
  );
}
