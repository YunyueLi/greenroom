import { ComponentDoc } from "./catalog/Frame";
import { SelectionPatterns } from "./catalog/Primitives";
import { useRef, useState } from "react";
import { Field, Input, Textarea } from "../components/ui/Field";
import { Button } from "../components/ui/Button";
import { Segmented } from "../components/ui/Segmented";
import { SearchSelect } from "../components/ui/SearchSelect";

export function Patterns({ english }: { english: boolean }) {
  const text = (zh: string, en: string) => (english ? en : zh);
  const [view, setView] = useState("list");
  const [name, setName] = useState("");
  const [attempted, setAttempted] = useState(false);
  const [saved, setSaved] = useState(false);
  const [custom, setCustom] = useState("");
  const [actions, setActions] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  return (
    <section id="patterns" className="ui-section" aria-labelledby="patterns-title">
      <div className="ui-section-heading">
        <h2 id="patterns-title">{text("组合与表单", "Patterns and forms")}</h2>
        <p>
          {text(
            "方向键切换分段选项；提交空表单检查错误关联与焦点；中文输入法确认候选字不会选中搜索结果。",
            "Use arrow keys for segments. Submit an empty form to inspect error association and focus. Committing IME text does not select a search result.",
          )}
        </p>
      </div>
      <div className="ui-stack">
        <ComponentDoc names={["segmented"]}>
          <Segmented
            id="sample-segmented"
            ariaLabel={text("显示方式", "Display mode")}
            value={view}
            onChange={setView}
            options={[
              { value: "list", label: text("列表", "List") },
              {
                value: "unavailable",
                label: text("暂不可用", "Unavailable"),
                disabled: true,
              },
              { value: "board", label: text("看板", "Board") },
              { value: "details", label: text("详细信息", "Details") },
            ]}
          />
          <output id="segment-value" data-value={view}>
            {view}
          </output>
        </ComponentDoc>
        <form
          id="validation-form"
          className="ui-stack"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            setAttempted(true);
            if (!name.trim()) {
              setSaved(false);
              input.current?.focus();
            } else setSaved(true);
          }}
        >
          <div className="ui-fields">
            <Field
              id="validated-name"
              label={text("材料名称", "Material name")}
              required
              hint={text("使用可以辨认这份材料的名称。", "Choose a name that identifies this material.")}
              error={attempted && !name.trim() ? text("请输入材料名称。", "Enter a material name.") : undefined}
            >
              <Input
                ref={input}
                value={name}
                onChange={(event) => {
                  setName(event.target.value);
                  setSaved(false);
                }}
                autoComplete="off"
              />
            </Field>
            <Field
              id="readonly-field"
              label={text("只读编号", "Read-only reference")}
              hint={text("可选择和复制，不可修改。", "Select and copy this value; it cannot be edited.")}
            >
              <Input readOnly value="EXAMPLE-2026" />
            </Field>
            <Field id="pattern-notes" className="ui-field-wide" label={text("补充说明", "Additional notes")}>
              <Textarea rows={3} />
            </Field>
          </div>
          <div className="ui-actions">
            <Button id="validate-submit" type="submit" variant="primary">
              {text("保存材料", "Save material")}
            </Button>
            <Button id="safe-form-action" onClick={() => setActions((n) => n + 1)}>
              {text("查看帮助", "View help")}
            </Button>
          </div>
          <output id="safe-action-count">{actions}</output>
          <p id="validation-result" role="status">
            {saved ? text("示例材料已保存。", "Example material saved.") : ""}
          </p>
        </form>
        <div className="dlg-row">
          <label className="dlg-l" htmlFor="custom-search">
            {text("可自定义的方向", "Customizable focus")}
          </label>
          <SearchSelect
            id="custom-search"
            value={custom}
            onChange={setCustom}
            allowCustom
            ariaLabel={text("可自定义的方向", "Customizable focus")}
            searchPlaceholder={text("搜索或输入方向", "Search or enter a focus")}
            emptyLabel={text("没有匹配结果", "No matching results")}
            placeholder={text("选择方向", "Choose a focus")}
            customLabel={(value) => text(`使用「${value}」`, `Use “${value}”`)}
            options={[
              { value: "design", label: text("设计", "Design") },
              {
                value: "blocked",
                label: text("暂不可用", "Unavailable"),
                disabled: true,
              },
              { value: "research", label: text("研究", "Research") },
            ]}
          />
          <output id="custom-value" data-value={custom}>
            {custom}
          </output>
        </div>
        <SelectionPatterns />
      </div>
    </section>
  );
}
