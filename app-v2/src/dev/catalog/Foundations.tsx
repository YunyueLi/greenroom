import { useEffect, useState, type CSSProperties } from "react";
import { useLang } from "../../i18n";
import { Button } from "../../components/ui/Button";
import { ComponentDoc, Section } from "./Frame";

const colorGroups = [
  {
    zh: "表面",
    en: "Surfaces",
    tokens: ["bg", "surface", "surface-2", "surface-3", "surface-inset"],
  },
  {
    zh: "文字与边界",
    en: "Text and borders",
    tokens: ["ink", "ink-2", "ink-3", "ink-4", "line", "line-2", "line-strong"],
  },
  {
    zh: "主操作",
    en: "Primary action",
    tokens: ["signal", "signal-hover", "signal-press", "signal-ink", "signal-weak", "signal-text"],
  },
  {
    zh: "状态",
    en: "Status",
    tokens: ["blue", "blue-text", "amber", "amber-text", "red", "red-text", "violet", "violet-text"],
  },
];
const sizes = ["t-2xs", "t-xs", "t-sm", "t-md", "t-lg", "t-2xl", "t-3xl", "t-4xl", "t-5xl"];
const spaces = Array.from({ length: 13 }, (_, i) => `s${i + 1}`);
const radii = ["r-2", "r-4", "r-6", "r-8", "r-10", "r-16", "r-28", "r-round"];
const elevations = ["shadow-xs", "shadow-sm", "shadow-md", "shadow-lg", "shadow-xl"];
const times = ["dur-1", "dur-2", "dur-3", "dur-4"];
const allTokens = [
  ...colorGroups.flatMap((group) => group.tokens),
  ...sizes,
  ...spaces,
  ...radii,
  ...elevations,
  ...times,
];
const tokenStyle = (key: string, value: string) => ({ [key]: `var(--${value})` }) as CSSProperties;

export function Foundations({ theme, paper }: { theme: string; paper: string }) {
  const { lang } = useLang();
  const [values, setValues] = useState<Record<string, string>>({});
  const [motion, setMotion] = useState(false);
  useEffect(() => {
    const root = getComputedStyle(document.documentElement);
    setValues(Object.fromEntries(allTokens.map((name) => [name, root.getPropertyValue(`--${name}`).trim()])));
  }, [theme, paper]);
  const text = (zh: string, en: string) => (lang === "zh" ? zh : en);
  return (
    <Section
      id="foundations"
      title={text("视觉基础", "Foundations")}
      description={text(
        "直接读取生产 token。上方主题和纸色切换会同步更新色板与示例，值来自当前浏览器的计算结果。",
        "Read the production tokens directly. Theme and paper controls update the palette and examples; values are resolved by this browser.",
      )}
    >
      <ComponentDoc names={["colors"]}>
        <div className="catalog-palettes">
          {colorGroups.map((group) => (
            <div key={group.en}>
              <h3>{group[lang]}</h3>
              <div className="catalog-swatches">
                {group.tokens.map((name) => (
                  <div className="catalog-swatch" key={name}>
                    <span className="catalog-color" style={{ background: `var(--${name})` }} aria-hidden />
                    <code>--{name}</code>
                    <span>{values[name]}</span>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
        <p className="ui-muted">
          {text(
            "ink-4 仅用于装饰或禁用内容；状态底色与文字色分开使用。",
            "ink-4 is for decoration or disabled content only. Status fills and text colors have different roles.",
          )}
        </p>
      </ComponentDoc>
      <ComponentDoc names={["type"]}>
        <div className="catalog-type">
          {sizes.map((name) => (
            <div key={name}>
              <div>
                <code>--{name}</code>
                <span>{values[name]}</span>
              </div>
              <p style={{ fontSize: `var(--${name})` }}>{text("从准备到下一步", "Ready for what’s next")}</p>
            </div>
          ))}
        </div>
        <div className="catalog-font-roles">
          <div>
            <h3>{text("界面与正文", "Interface and prose")}</h3>
            <p>
              {text(
                "山岚实验室 Product Studio\n把复杂的经历整理成清晰的事实。",
                "Shanlan Lab 山岚实验室\nTurn complex experience into clear evidence.",
              )}
            </p>
          </div>
          <div>
            <h3>{text("展示字体", "Display type")}</h3>
            <p className="catalog-display-type">
              Greenroom
              <br />
              {text("准备下一步", "Your next chapter")}
            </p>
          </div>
          <div>
            <h3>{text("代码与数字", "Code and figures")}</h3>
            <code>const stage = "interviewing";</code>
            <p className="num tnum">0123456789　84 / 100</p>
          </div>
        </div>
        <div className="ui-actions">
          {["regular", "medium", "semibold"].map((name) => (
            <span key={name} style={{ fontWeight: `var(--w-${name})` }}>
              --w-{name} {text("字重", "weight")}
            </span>
          ))}
        </div>
      </ComponentDoc>
      <ComponentDoc names={["space"]}>
        <h3>{text("间距尺度", "Spacing scale")}</h3>
        <div className="catalog-space-scale">
          {spaces.map((name) => (
            <div key={name}>
              <code>--{name}</code>
              <span>{values[name]}</span>
              <i style={{ width: `var(--${name})` }} aria-hidden />
            </div>
          ))}
        </div>
        <h3>{text("圆角", "Corner radii")}</h3>
        <div className="catalog-radii">
          {radii.map((name) => (
            <div key={name}>
              <span style={tokenStyle("borderRadius", name)} aria-hidden />
              <code>--{name}</code>
              <small>{values[name]}</small>
            </div>
          ))}
        </div>
        <h3>{text("浮层深度", "Overlay elevation")}</h3>
        <div className="catalog-elevations">
          {elevations.map((name) => (
            <div key={name}>
              <span style={tokenStyle("boxShadow", name)} aria-hidden />
              <code>--{name}</code>
            </div>
          ))}
        </div>
        <h3>{text("动效时长", "Motion duration")}</h3>
        <p className="ui-muted">
          {text(
            "切换一次，比较同一段位移在不同 token 时长下的变化；系统开启减少动效时直接到达终点。",
            "Toggle once to compare the same movement across duration tokens. Reduced motion goes directly to the end state.",
          )}
        </p>
        <Button id="catalog-motion" variant="secondary" aria-pressed={motion} onClick={() => setMotion(!motion)}>
          {text("切换位置", "Toggle position")}
        </Button>
        <div className="catalog-motion">
          {times.map((name) => (
            <div key={name}>
              <code>
                --{name}　{values[name]}
              </code>
              <div className={`catalog-motion-track ${motion ? "is-end" : ""}`}>
                <span style={tokenStyle("transitionDuration", name)} />
              </div>
            </div>
          ))}
        </div>
      </ComponentDoc>
    </Section>
  );
}
