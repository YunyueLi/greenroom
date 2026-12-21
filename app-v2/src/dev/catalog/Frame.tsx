import { useState, type ReactNode } from "react";
import { Search, X } from "lucide-react";
import { useLang } from "../../i18n";
import { Button, IconButton } from "../../components/ui/Button";
import { Input } from "../../components/ui/Field";
import { sections, componentCatalog } from "./registry";

export function Section({
  id,
  title,
  description,
  children,
  wide = false,
}: {
  id: string;
  title: string;
  description: string;
  children: ReactNode;
  wide?: boolean;
}) {
  return (
    <section id={id} className={`ui-section${wide ? " ui-section-wide" : ""}`} aria-labelledby={`${id}-title`}>
      <div className="ui-section-heading">
        <h2 id={`${id}-title`}>{title}</h2>
        <p>{description}</p>
      </div>
      <div className="ui-stack">{children}</div>
    </section>
  );
}

export function ComponentDoc({ names, children }: { names: string[]; children?: ReactNode }) {
  const { lang } = useLang();
  const entries = componentCatalog.filter((item) => names.includes(item.id));
  return (
    <div className="catalog-example">
      {children}
      <div className="catalog-docs">
        {entries.map((item) => (
          <details key={item.id} id={`component-${item.id}`} className="catalog-doc">
            <summary>
              <code>{item.name}</code>
              <span>{item.title[lang]}</span>
            </summary>
            <div className="catalog-doc-body">
              <p>{item.description[lang]}</p>
              <dl>
                <div>
                  <dt>{lang === "zh" ? "来源" : "Source"}</dt>
                  <dd>
                    <code>{item.source}</code>
                  </dd>
                </div>
                <div>
                  <dt>{lang === "zh" ? "状态与变体" : "States and variants"}</dt>
                  <dd>{item.states[lang]}</dd>
                </div>
                <div>
                  <dt>{lang === "zh" ? "使用边界" : "Usage boundary"}</dt>
                  <dd>{item.boundary[lang]}</dd>
                </div>
              </dl>
              <pre tabIndex={0} aria-label={`${item.name} ${lang === "zh" ? "代码示例" : "example code"}`}>
                <code>{item.code}</code>
              </pre>
            </div>
          </details>
        ))}
      </div>
    </div>
  );
}

export function CatalogueNavigation() {
  const { lang } = useLang();
  const [query, setQuery] = useState("");
  const [expanded, setExpanded] = useState(false);
  const matches = componentCatalog.filter((item) =>
    `${item.name} ${item.title.zh} ${item.title.en}`.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()),
  );
  return (
    <aside className="catalog-nav" aria-label={lang === "zh" ? "组件目录" : "Component directory"}>
      <a className="catalog-home" href="#ui-showcase">
        Greenroom <span>{lang === "zh" ? "设计系统" : "Design system"}</span>
      </a>
      <Button
        className="catalog-menu-toggle"
        variant="secondary"
        aria-expanded={expanded}
        aria-controls="catalog-navigation"
        onClick={() => setExpanded(!expanded)}
      >
        {lang === "zh" ? "浏览目录" : "Browse directory"}
      </Button>
      <div id="catalog-navigation" className={`catalog-nav-body ${expanded ? "is-open" : ""}`}>
        <label className="catalog-search-label" htmlFor="catalog-search">
          {lang === "zh" ? "查找组件" : "Find a component"}
        </label>
        <div className="catalog-search">
          <Search size={15} aria-hidden />
          <Input
            id="catalog-search"
            type="search"
            placeholder={lang === "zh" ? "名称或用途" : "Name or purpose"}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          {query && (
            <IconButton label={lang === "zh" ? "清空搜索" : "Clear search"} onClick={() => setQuery("")}>
              <X size={14} />
            </IconButton>
          )}
        </div>
        {query ? (
          <div className="catalog-results">
            <p role="status">{lang === "zh" ? `${matches.length} 个结果` : `${matches.length} results`}</p>
            <nav aria-label={lang === "zh" ? "组件搜索结果" : "Component search results"}>
              {matches.map((item) => (
                <a href={`#component-${item.id}`} key={item.id} onClick={() => setExpanded(false)}>
                  <span>{item.title[lang]}</span>
                  <code>{item.name}</code>
                </a>
              ))}
            </nav>
            {!matches.length && (
              <p>{lang === "zh" ? "试试“弹窗”“表格”或 Select。" : "Try “dialog”, “table” or Select."}</p>
            )}
          </div>
        ) : (
          <nav className="ui-jumps" aria-label={lang === "zh" ? "跳转到示例" : "Jump to examples"}>
            {sections.map((section) => (
              <a href={`#${section.id}`} key={section.id} onClick={() => setExpanded(false)}>
                {section.title[lang]}
              </a>
            ))}
          </nav>
        )}
        <p className="catalog-nav-note">
          {lang === "zh"
            ? `${componentCatalog.length} 项组件与组合用法`
            : `${componentCatalog.length} components and compositions`}
          <br />
          {lang === "zh" ? "虚构材料 · 本页内存状态" : "Fictional content · In-memory state"}
        </p>
      </div>
    </aside>
  );
}
