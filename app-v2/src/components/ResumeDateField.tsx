import { useEffect, useId, useMemo, useState } from "react";
import * as Popover from "@radix-ui/react-popover";
import * as Switch from "@radix-ui/react-switch";
import { CalendarDays, ChevronDown } from "lucide-react";
import { useLang } from "../i18n";
import {
  formatResumePeriod,
  parseResumePeriod,
  replaceResumePeriod,
  validResumePeriod,
  type ResumeDateFamily,
} from "../lib/resume-date";
import { Button, Select } from "./primitives";

const MIN_RESUME_YEAR = 1900;

function monthParts(value: string): { year: string; month: string } {
  const hit = value.match(/^(\d{4})-(0[1-9]|1[0-2])$/);
  if (hit) return { year: hit[1], month: hit[2] };
  const partial = value.match(/^(\d{4})-$/);
  return { year: partial?.[1] ?? "", month: "" };
}

/**
 * Safari、Chrome 和移动端对原生 input[type=month] 的外观、图标与值格式并不一致。
 * 简历编辑器统一使用自己的年份与月份菜单，确保用户看到的值就是实际写回的 YYYY-MM。
 */
function ResumeMonthSelect({
  label,
  value,
  disabled,
  lang,
  portalContainer,
  part,
  futureYears,
  onChange,
}: {
  label: string;
  value: string;
  disabled?: boolean;
  lang: "zh" | "en";
  portalContainer: HTMLElement | null;
  part: "start" | "end";
  futureYears: number;
  onChange: (value: string) => void;
}) {
  const labelId = useId();
  const { year, month } = monthParts(value);
  const currentYear = new Date().getFullYear();
  const yearOptions = useMemo(() => {
    const maxYear = currentYear + futureYears;
    const years = Array.from(
      { length: maxYear - MIN_RESUME_YEAR + 1 },
      (_, index) => String(maxYear - index),
    );
    if (year && !years.includes(year)) years.unshift(year);
    return [
      { value: "", label: lang === "zh" ? "年份" : "Year" },
      ...years.map((item) => ({ value: item, label: lang === "zh" ? `${item} 年` : item })),
    ];
  }, [currentYear, futureYears, lang, year]);
  const monthOptions = useMemo(() => [
    { value: "", label: lang === "zh" ? "月份" : "Month" },
    ...Array.from({ length: 12 }, (_, index) => {
      const item = String(index + 1).padStart(2, "0");
      return {
        value: item,
        label: lang === "zh"
          ? `${index + 1} 月`
          : new Intl.DateTimeFormat("en-US", { month: "short", timeZone: "UTC" })
            .format(new Date(Date.UTC(2024, index, 1))),
      };
    }),
  ], [lang]);

  return (
    <div
      className="red-date-part"
      data-date-part={part}
      data-date-value={value}
      role="group"
      aria-labelledby={labelId}
    >
      <span id={labelId} className="red-date-part-label">{label}</span>
      <div className={`red-month-selects${disabled ? " is-disabled" : ""}`}>
        <CalendarDays size={14} aria-hidden />
        <Select
          ariaLabel={lang === "zh" ? `${label}：年份` : `${label}: year`}
          value={year}
          onChange={(nextYear) => onChange(nextYear ? `${nextYear}-${month}` : "")}
          options={yearOptions}
          initialFocusValue={year || String(currentYear)}
          disabled={disabled}
          menuClassName="red-date-select-menu"
          portalContainer={portalContainer}
        />
        <span className="red-month-divider" aria-hidden />
        <Select
          ariaLabel={lang === "zh" ? `${label}：月份` : `${label}: month`}
          value={month}
          onChange={(nextMonth) => onChange(year && nextMonth ? `${year}-${nextMonth}` : `${year}-`)}
          options={monthOptions}
          disabled={disabled || !year}
          menuClassName="red-date-select-menu"
          portalContainer={portalContainer}
        />
      </div>
    </div>
  );
}

export function ResumeDateField({
  value,
  mode,
  family,
  resumeLang,
  label,
  dataCell,
  futureYears = 1,
  onChange,
}: {
  value: string;
  mode: "range" | "single";
  family: ResumeDateFamily;
  resumeLang: "zh" | "en";
  label: string;
  dataCell: string;
  /** Expected graduation can be further ahead; birth and earned awards cannot. Existing values remain available. */
  futureYears?: number;
  onChange: (value: string) => void;
}) {
  const { lang, t } = useLang();
  const parsed = useMemo(() => parseResumePeriod(value), [value]);
  /* 奖项通常只有获得月份；旧稿若已经写成区间，仍按区间打开，不能把结束时间吞掉。 */
  const range = mode === "range" || parsed.isRange;
  const [open, setOpen] = useState(false);
  const [start, setStart] = useState(parsed.start);
  const [end, setEnd] = useState(parsed.end);
  const [present, setPresent] = useState(parsed.present);
  const [portalContainer, setPortalContainer] = useState<HTMLElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setStart(parsed.start);
    setEnd(parsed.end);
    setPresent(parsed.present);
  }, [open, parsed.start, parsed.end, parsed.present]);

  const complete = validResumePeriod(start, end, present, range);
  const endBeforeStart = !!start && !!end && !present && end < start;
  const unparsedNote = !parsed.hasDate && value.trim();
  const displayValue = useMemo(() => {
    const raw = value.trim();
    if (!parsed.hasDate) return raw;
    const normalized = formatResumePeriod(parsed, family, resumeLang, range);
    return normalized ? replaceResumePeriod(value, normalized) : raw;
  }, [family, parsed, range, resumeLang, value]);

  const apply = () => {
    if (!complete) return;
    const nextDate = formatResumePeriod({ start, end, present }, family, resumeLang, range);
    onChange(replaceResumePeriod(value, nextDate));
    setOpen(false);
  };

  const clear = () => {
    onChange(replaceResumePeriod(value, ""));
    setOpen(false);
  };

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <button
          type="button"
          className={`red-in red-date-trigger ${value.trim() ? "" : "is-empty"}`}
          aria-label={label}
          data-cell={dataCell}
        >
          <CalendarDays size={15} aria-hidden />
          <span className="red-date-value">{displayValue || t("ed_date_choose")}</span>
          <ChevronDown size={14} aria-hidden />
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          ref={setPortalContainer}
          className="menu red-date-pop"
          align="start"
          sideOffset={6}
          collisionPadding={12}
        >
          <div className="red-date-head">
            <strong>{label}</strong>
            <span>{t("ed_date_hint")}</span>
          </div>
          <div className={`red-date-grid ${range ? "" : "is-single"}`}>
            <ResumeMonthSelect
              label={t(range ? "ed_date_start" : "ed_date_month")}
              value={start}
              lang={lang}
              portalContainer={portalContainer}
              part="start"
              futureYears={Math.min(futureYears, 1)}
              onChange={setStart}
            />
            {range && (
              <ResumeMonthSelect
                label={t("ed_date_end")}
                value={end}
                disabled={present}
                lang={lang}
                portalContainer={portalContainer}
                part="end"
                futureYears={futureYears}
                onChange={setEnd}
              />
            )}
          </div>
          {range && (
            <label className="red-date-present">
              <Switch.Root
                className="sw"
                checked={present}
                onCheckedChange={setPresent}
                aria-label={t("ed_date_present")}
              >
                <Switch.Thumb className="sw-thumb" />
              </Switch.Root>
              <span>{t("ed_date_present")}</span>
            </label>
          )}
          {endBeforeStart && (
            <p className="red-date-error" role="alert">
              {t("ed_date_invalid")}
            </p>
          )}
          {unparsedNote && (
            <p className="red-date-note">{t("ed_date_keep_note", { text: unparsedNote })}</p>
          )}
          <div className="red-date-actions">
            <span className="red-date-actions-start">
              {parsed.hasDate && (
                <Button type="button" size="sm" variant="ghost" onClick={clear}>
                  {t("ed_date_clear")}
                </Button>
              )}
            </span>
            <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(false)}>
              {t("cancel")}
            </Button>
            <Button type="button" size="sm" variant="primary" disabled={!complete} onClick={apply}>
              {t("ed_date_apply")}
            </Button>
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
