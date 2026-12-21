import { useEffect, useMemo, useRef, useState } from "react";
import { Plus, RotateCcw } from "lucide-react";
import { useLang } from "../../i18n";
import type { Opportunity } from "../../data/types";
import { Button } from "../../components/ui/Button";
import { Card, FitScore, StageBadge } from "../../components/primitives";
import { OpportunityIdentity } from "../../components/OpportunityIdentity";
import { StageMenuControl } from "../../components/StageMenuControl";
import { PipelineTableView, type PipelineTableRuntime } from "../../components/PipelineTableView";
import {
  InterviewOpportunityPickerView,
  OpportunityReadinessPanel,
} from "../../components/InterviewOpportunityPickerView";
import type { OpportunityReadiness } from "../../lib/opportunity-readiness";
import { ComponentDoc, Section } from "./Frame";
import { exampleOpportunities } from "./fixtures";

export function OpportunityExamples() {
  const { lang } = useLang();
  const text = (zh: string, en: string) => (lang === "zh" ? zh : en);
  const initial = useMemo(() => exampleOpportunities(lang), [lang]);
  const [rows, setRows] = useState(initial);
  const [picked, setPicked] = useState("catalog-opportunity-1");
  const [ready, setReady] = useState(false);
  const readiness: OpportunityReadiness = {
    surface: "mock",
    canOpen: true,
    canStart: ready,
    gaps: ready ? [] : ["questions"],
    recommended: null,
    completed: ready ? 4 : 3,
    required: 4,
  };
  const [epoch, setEpoch] = useState(0);
  const [message, setMessage] = useState("");
  const [opened, setOpened] = useState<Opportunity | null>(null);
  const [stage, setStage] = useState(initial[0]);
  const preferences = useRef(new Map<string, string>());
  const sequence = useRef(3);
  useEffect(() => {
    setRows(initial);
    setStage(initial[0]);
    setOpened(null);
  }, [initial]);
  const runtime: PipelineTableRuntime = {
    currentFit: (opportunity) => (opportunity.fitFactors.length ? opportunity.fit : null),
    update: (id, patch) => setRows((current) => current.map((row) => (row.id === id ? { ...row, ...patch } : row))),
    remove: (id) => setRows((current) => current.filter((row) => row.id !== id)),
    changeStage: (opportunity, to) => {
      if (opportunity.stage === to) return false;
      setRows((current) => current.map((row) => (row.id === opportunity.id ? { ...row, stage: to } : row)));
      return true;
    },
    openOpportunity: (id) => setOpened(rows.find((row) => row.id === id) ?? null),
    prepareInterview: (opportunity) =>
      setMessage(
        text(
          `已选择示例面试对象：${opportunity.company}。此处不启动面试。`,
          `Example interview target: ${opportunity.company}. No interview starts here.`,
        ),
      ),
    warmOpportunity: () => {},
    toast: (value) => setMessage(value),
    preferences: {
      getItem: (key) => preferences.current.get(key) ?? null,
      setItem: (key, value) => {
        preferences.current.set(key, value);
      },
    },
  };
  const add = () => {
    sequence.current += 1;
    setRows((current) => [
      ...current,
      {
        ...initial[2],
        id: `catalog-opportunity-${sequence.current}`,
        role: text(`示例岗位 ${sequence.current}`, `Example role ${sequence.current}`),
      },
    ]);
  };
  const reset = () => {
    preferences.current.clear();
    setRows(initial);
    setOpened(null);
    setMessage("");
    setEpoch((value) => value + 1);
  };
  return (
    <Section
      id="pipeline"
      title={text("机会与表格", "Opportunities and tables")}
      description={text(
        "实际生产组件，使用三条虚构机会。试试排序、筛选、分组、调整列宽、行内编辑和保存视图；刷新或重置后恢复。",
        "Production components with three fictional opportunities. Try sorting, filters, grouping, column sizing, inline editing and saved views; reload or reset to restore.",
      )}
      wide
    >
      <ComponentDoc names={["card", "identity", "stage-menu"]}>
        <div className="catalog-identity-examples">
          <Card className="catalog-opportunity">
            <div className="catalog-identity">
              <OpportunityIdentity {...initial[0]} sample trailing={<FitScore value={88} bar={false} />} />
            </div>
            <p>{text("下一步：整理产品决策案例。", "Next: prepare a product decision case.")}</p>
            <StageMenuControl
              o={stage}
              onChange={(to) => {
                if (stage.stage === to) return false;
                setStage({ ...stage, stage: to });
                return true;
              }}
            />
          </Card>
          <Card className="catalog-opportunity">
            <div className="catalog-identity">
              <OpportunityIdentity {...initial[1]} primary="role" sample trailing={<StageBadge stage="matched" />} />
            </div>
            <p>{text("岗位优先排列，用于搜索结果中的机会身份。", "Role-first identity for job search results.")}</p>
          </Card>
        </div>
      </ComponentDoc>
      <ComponentDoc names={["opportunity-picker"]}>
        <InterviewOpportunityPickerView
          opportunities={initial}
          value={picked}
          onChange={setPicked}
          ariaLabel={text("示例面试岗位", "Example interview opportunity")}
          currentFit={(opportunity) => (opportunity.fitFactors.length ? opportunity.fit : null)}
          readiness={() => readiness}
        />
        <OpportunityReadinessPanel readiness={readiness} actions={{ questions: () => setReady(true) }} />
        <Button variant="ghost" onClick={() => setReady(!ready)}>
          {text("切换材料就绪状态", "Toggle material readiness")}
        </Button>
      </ComponentDoc>
      <ComponentDoc names={["pipeline-table"]}>
        <div className="catalog-example-toolbar">
          <p>{text(`${rows.length} 条本地示例`, `${rows.length} local examples`)}</p>
          <div className="ui-actions">
            <Button id="catalog-add-opportunity" icon={<Plus size={15} />} onClick={add}>
              {text("添加示例机会", "Add example opportunity")}
            </Button>
            <Button id="catalog-empty-table" variant="ghost" onClick={() => setRows([])}>
              {text("查看空表格", "Show empty table")}
            </Button>
            <Button id="catalog-reset-table" variant="ghost" icon={<RotateCcw size={15} />} onClick={reset}>
              {text("重置表格", "Reset table")}
            </Button>
          </div>
        </div>
        <div id="catalog-pipeline" className="catalog-table">
          <PipelineTableView
            key={epoch}
            rows={rows}
            runtime={runtime}
            onAdd={add}
            renderNarrow={(narrowRows) => (
              <div className="catalog-narrow-opportunities">
                {narrowRows.map((opportunity) => (
                  <div className="catalog-narrow-row" key={opportunity.id}>
                    <button
                      type="button"
                      className="catalog-identity catalog-identity-button"
                      onClick={() => setOpened(opportunity)}
                    >
                      <OpportunityIdentity
                        {...opportunity}
                        sample
                        trailing={
                          <FitScore value={opportunity.fit} unknown={!opportunity.fitFactors.length} bar={false} />
                        }
                      />
                    </button>
                    <div className="catalog-narrow-meta">
                      <StageMenuControl o={opportunity} onChange={(to) => runtime.changeStage(opportunity, to)} />
                      <span>{opportunity.nextAction.label}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          />
        </div>
        <p id="catalog-table-result" className="ui-status" role="status">
          {message || text("所有编辑和视图只保留在本页内存。", "All edits and saved views stay in this page’s memory.")}
        </p>
        {opened && (
          <div
            className="catalog-opened-opportunity"
            role="region"
            aria-label={text("示例机会详情", "Example opportunity details")}
          >
            <h3>
              {opened.company} — {opened.role}
            </h3>
            <p>{opened.jd}</p>
            <Button variant="ghost" onClick={() => setOpened(null)}>
              {text("收起详情", "Close details")}
            </Button>
          </div>
        )}
      </ComponentDoc>
    </Section>
  );
}
