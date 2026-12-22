# Greenroom 设计 token（自动生成）

唯一数值源：[app-v2/src/styles/tokens.css](../../app-v2/src/styles/tokens.css)。由 PostCSS 解析实际声明；禁止手工维护第二套数值。

源文件 SHA-256：<code>a870a4ebbf1de8efe0bb7e36ed914ffc2a9cfa8275a5fbf09e4cbbfaf9b0c1ca</code>。

更新：`node scripts/sync-ui-tokens.mjs`。只读检查：`node scripts/sync-ui-tokens.mjs --check`。离线临时 fixture 回归：`node scripts/check-ui-tokens.mjs`。

## 扩展共享子集

[生成 CSS](../../extension/tokens.generated.css) 由 popup、grant、welcome 三页在各自 CSS 之前加载。浅色取顶层 `:root`，系统暗色把顶层 `:root[data-theme="dark"]` 映射到 `@media (prefers-color-scheme: dark)` 下的 `:root`；未覆盖的值继续继承浅色。Web 的 warm / live 作用域只在下方记录，不导入扩展。

子集来自三页 CSS 的实际引用并递归包含两种主题的依赖。`--danger-text` 仅为 `var(--red-text)` 的兼容别名，主按钮前景引用 `--signal-ink`，焦点使用 `--ring-focus` 及可见 outline。字体仅复用栈，不下载 Web 字体资源；未生成额外类型档位。

检查会拒绝缺失或过期产物、独立 token / 配色 / 字体 / 字号 / 圆角定义、未定义引用、循环引用、内联样式、缺失或有条件的 HTML 加载，以及缺失或重复的精确产物清单项。源作用域如改为条件嵌套，生成器会明确失败，避免悄悄丢掉主题。

| 扩展 token | 浅色 :root | 系统暗色覆盖 |
| --- | --- | --- |
| <code>--bg</code> | <code>#f3f4f3</code> | <code>#090c0b</code> |
| <code>--danger-text</code> | <code>var(--red-text)</code> | <code>var(--red-text)</code> |
| <code>--font-display</code> | <code>"Noto Serif SC Variable", "Noto Serif SC", "Source Han Serif SC", "Songti SC", Georgia, "Times New Roman", serif</code> | <code>继承 :root</code> |
| <code>--font-sans</code> | <code>-apple-system, system-ui, BlinkMacSystemFont, "Segoe UI Variable Display", "Segoe UI", Roboto, "Helvetica Neue", Arial, "PingFang SC", "HarmonyOS Sans SC", "Microsoft YaHei", "微软雅黑", "Source Han Sans SC", "Noto Sans SC", sans-serif, "Apple Color Emoji", "Segoe UI Emoji"</code> | <code>继承 :root</code> |
| <code>--ink</code> | <code>#14171a</code> | <code>#edf0ee</code> |
| <code>--ink-2</code> | <code>#52595e</code> | <code>#a6aea9</code> |
| <code>--ink-3</code> | <code>#666d73</code> | <code>#8f9792</code> |
| <code>--lh-normal</code> | <code>1.6</code> | <code>继承 :root</code> |
| <code>--lh-relaxed</code> | <code>1.75</code> | <code>继承 :root</code> |
| <code>--lh-snug</code> | <code>1.32</code> | <code>继承 :root</code> |
| <code>--line</code> | <code>rgba(15, 23, 18, 0.075)</code> | <code>rgba(255, 255, 255, 0.09)</code> |
| <code>--line-2</code> | <code>rgba(15, 23, 18, 0.125)</code> | <code>rgba(255, 255, 255, 0.14)</code> |
| <code>--r-10</code> | <code>10px</code> | <code>继承 :root</code> |
| <code>--r-16</code> | <code>16px</code> | <code>继承 :root</code> |
| <code>--r-6</code> | <code>6px</code> | <code>继承 :root</code> |
| <code>--r-8</code> | <code>8px</code> | <code>继承 :root</code> |
| <code>--r-round</code> | <code>999px</code> | <code>继承 :root</code> |
| <code>--red-text</code> | <code>#c02a24</code> | <code>#f18981</code> |
| <code>--ring-focus</code> | <code>0 0 0 2px var(--surface), 0 0 0 4px var(--signal)</code> | <code>0 0 0 2px var(--bg), 0 0 0 4px var(--signal)</code> |
| <code>--signal</code> | <code>#0c8459</code> | <code>#16bd85</code> |
| <code>--signal-hover</code> | <code>#0b7a52</code> | <code>#20c78e</code> |
| <code>--signal-ink</code> | <code>#ffffff</code> | <code>#04120c</code> |
| <code>--signal-text</code> | <code>#08704b</code> | <code>#4ddba4</code> |
| <code>--signal-weak</code> | <code>rgba(14, 169, 114, 0.1)</code> | <code>rgba(52, 224, 161, 0.13)</code> |
| <code>--surface</code> | <code>#ffffff</code> | <code>#121614</code> |
| <code>--surface-2</code> | <code>#f5f6f5</code> | <code>#1a201d</code> |
| <code>--t-2xl</code> | <code>1.75rem</code> | <code>继承 :root</code> |
| <code>--t-2xs</code> | <code>0.75rem</code> | <code>继承 :root</code> |
| <code>--t-lg</code> | <code>1.25rem</code> | <code>继承 :root</code> |
| <code>--t-md</code> | <code>1rem</code> | <code>继承 :root</code> |
| <code>--t-sm</code> | <code>0.875rem</code> | <code>继承 :root</code> |
| <code>--t-xs</code> | <code>0.8125rem</code> | <code>继承 :root</code> |
| <code>--tr-head</code> | <code>0</code> | <code>继承 :root</code> |
| <code>--tr-label</code> | <code>0</code> | <code>继承 :root</code> |
| <code>--w-medium</code> | <code>500</code> | <code>继承 :root</code> |
| <code>--w-semibold</code> | <code>600</code> | <code>继承 :root</code> |

## 保留的页面几何例外

这些值定义浏览器宿主与内容布局，不另建一套设计 token。宽度、间距、网格、按钮最小高度和交互结构继续由各页 CSS 负责；字号、字重、字距、行高与圆角归入 Web 已有档位。

- popup：保留 300px 宿主宽、20px 图标、21px 状态标记高度、32px 按钮最小高度，以及可换行的双按钮布局。
- grant：保留 560px 内容上限、32px 卡片内边距，以及按钮按下时 1px 的位移。
- welcome：保留 620px 内容上限、62ch 阅读宽、34px 编号列、20px 图标及三步引导布局。
- 三页：原有 margin / padding / gap、1px 分隔线保持局部几何；焦点 outline 的 2px 宽度与 2px 间距用于保证键盘可见性，不作为颜色或字号例外。

## 源文件全部实际作用域

以下按源码顺序记录实际声明值（保留 var() 引用及 !important），不是手抄的说明值或强行求值后的颜色表。后续作用域只列自身声明，其他值沿 CSS 继承与层叠规则生效。

## <code>:root</code>

| Token / 属性 | 源码值 |
| --- | --- |
| <code>--font-sans</code> | <code>-apple-system, system-ui, BlinkMacSystemFont, "Segoe UI Variable Display", "Segoe UI", Roboto, "Helvetica Neue", Arial, "PingFang SC", "HarmonyOS Sans SC", "Microsoft YaHei", "微软雅黑", "Source Han Sans SC", "Noto Sans SC", sans-serif, "Apple Color Emoji", "Segoe UI Emoji"</code> |
| <code>--font-mono</code> | <code>"Geist Mono Variable", ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, "PingFang SC", "Microsoft YaHei", monospace</code> |
| <code>--font-display</code> | <code>"Noto Serif SC Variable", "Noto Serif SC", "Source Han Serif SC", "Songti SC", Georgia, "Times New Roman", serif</code> |
| <code>--t-2xs</code> | <code>0.75rem</code> |
| <code>--t-xs</code> | <code>0.8125rem</code> |
| <code>--t-sm</code> | <code>0.875rem</code> |
| <code>--t-base</code> | <code>0.875rem</code> |
| <code>--t-md</code> | <code>1rem</code> |
| <code>--t-lg</code> | <code>1.25rem</code> |
| <code>--t-xl</code> | <code>1.25rem</code> |
| <code>--t-2xl</code> | <code>1.75rem</code> |
| <code>--t-3xl</code> | <code>2rem</code> |
| <code>--t-4xl</code> | <code>2.5rem</code> |
| <code>--t-5xl</code> | <code>3.25rem</code> |
| <code>--t-6xl</code> | <code>4rem</code> |
| <code>--t-7xl</code> | <code>5rem</code> |
| <code>--w-regular</code> | <code>400</code> |
| <code>--w-medium</code> | <code>500</code> |
| <code>--w-semibold</code> | <code>600</code> |
| <code>--lh-display</code> | <code>1.1</code> |
| <code>--lh-tight</code> | <code>1.16</code> |
| <code>--lh-snug</code> | <code>1.32</code> |
| <code>--lh-normal</code> | <code>1.6</code> |
| <code>--lh-relaxed</code> | <code>1.75</code> |
| <code>--lh-cjk</code> | <code>1.5</code> |
| <code>--lh-ui</code> | <code>1.43</code> |
| <code>--tr-display</code> | <code>0</code> |
| <code>--tr-head</code> | <code>0</code> |
| <code>--tr-body</code> | <code>0</code> |
| <code>--tr-cjk</code> | <code>0</code> |
| <code>--tr-label</code> | <code>0</code> |
| <code>--tr-caps</code> | <code>0.08em</code> |
| <code>--s1</code> | <code>4px</code> |
| <code>--s2</code> | <code>8px</code> |
| <code>--s3</code> | <code>12px</code> |
| <code>--s4</code> | <code>16px</code> |
| <code>--s5</code> | <code>20px</code> |
| <code>--s6</code> | <code>24px</code> |
| <code>--s7</code> | <code>32px</code> |
| <code>--s8</code> | <code>40px</code> |
| <code>--s9</code> | <code>48px</code> |
| <code>--s10</code> | <code>64px</code> |
| <code>--s11</code> | <code>80px</code> |
| <code>--s12</code> | <code>96px</code> |
| <code>--s13</code> | <code>128px</code> |
| <code>--r-2</code> | <code>2px</code> |
| <code>--r-4</code> | <code>4px</code> |
| <code>--r-6</code> | <code>6px</code> |
| <code>--r-8</code> | <code>8px</code> |
| <code>--r-10</code> | <code>10px</code> |
| <code>--r-16</code> | <code>16px</code> |
| <code>--r-28</code> | <code>28px</code> |
| <code>--r-round</code> | <code>999px</code> |
| <code>--rail-w</code> | <code>232px</code> |
| <code>--rail-w-compact</code> | <code>56px</code> |
| <code>--right-w</code> | <code>336px</code> |
| <code>--composer-h</code> | <code>60px</code> |
| <code>--topbar-h</code> | <code>52px</code> |
| <code>--w-read</code> | <code>47rem</code> |
| <code>--z-rail</code> | <code>20</code> |
| <code>--z-sticky</code> | <code>30</code> |
| <code>--z-composer</code> | <code>40</code> |
| <code>--z-popover</code> | <code>60</code> |
| <code>--z-modal</code> | <code>80</code> |
| <code>--z-overlay</code> | <code>100</code> |
| <code>--z-toast</code> | <code>120</code> |
| <code>--ease</code> | <code>cubic-bezier(0.2, 0.6, 0.2, 1)</code> |
| <code>--ease-out</code> | <code>cubic-bezier(0.16, 1, 0.3, 1)</code> |
| <code>--ease-spring</code> | <code>cubic-bezier(0.32, 0.72, 0, 1)</code> |
| <code>--ease-in-out</code> | <code>cubic-bezier(0.65, 0, 0.35, 1)</code> |
| <code>--dur-1</code> | <code>150ms</code> |
| <code>--dur-2</code> | <code>200ms</code> |
| <code>--dur-3</code> | <code>260ms</code> |
| <code>--dur-4</code> | <code>420ms</code> |
| <code>color-scheme</code> | <code>light</code> |
| <code>--bg</code> | <code>#f3f4f3</code> |
| <code>--bg-tint</code> | <code>#f3f4f3</code> |
| <code>--surface</code> | <code>#ffffff</code> |
| <code>--brand-mark-surface</code> | <code>#ffffff</code> |
| <code>--surface-2</code> | <code>#f5f6f5</code> |
| <code>--surface-3</code> | <code>#ebeeec</code> |
| <code>--surface-inset</code> | <code>#f8f9f8</code> |
| <code>--ink</code> | <code>#14171a</code> |
| <code>--ink-2</code> | <code>#52595e</code> |
| <code>--ink-3</code> | <code>#666d73</code> |
| <code>--ink-4</code> | <code>#a4abb0</code> |
| <code>--line</code> | <code>rgba(15, 23, 18, 0.075)</code> |
| <code>--line-2</code> | <code>rgba(15, 23, 18, 0.125)</code> |
| <code>--line-strong</code> | <code>rgba(15, 23, 18, 0.22)</code> |
| <code>--signal</code> | <code>#0c8459</code> |
| <code>--signal-hover</code> | <code>#0b7a52</code> |
| <code>--signal-press</code> | <code>#0a7049</code> |
| <code>--signal-ink</code> | <code>#ffffff</code> |
| <code>--signal-weak</code> | <code>rgba(14, 169, 114, 0.1)</code> |
| <code>--signal-weak-2</code> | <code>rgba(14, 169, 114, 0.16)</code> |
| <code>--signal-line</code> | <code>rgba(14, 169, 114, 0.32)</code> |
| <code>--signal-text</code> | <code>#08704b</code> |
| <code>--dot</code> | <code>rgba(13, 13, 13, 0.075)</code> |
| <code>--dot-hot</code> | <code>rgba(14, 169, 114, 0.5)</code> |
| <code>--dot-field</code> | <code>radial-gradient(circle, var(--dot) 1px, transparent 1px)</code> |
| <code>--dot-cell</code> | <code>12px 12px</code> |
| <code>--forest</code> | <code>#0d3322</code> |
| <code>--forest-2</code> | <code>#0a2619</code> |
| <code>--blue</code> | <code>#2e6ee6</code> |
| <code>--blue-weak</code> | <code>rgba(46, 110, 230, 0.1)</code> |
| <code>--blue-line</code> | <code>rgba(46, 110, 230, 0.3)</code> |
| <code>--blue-text</code> | <code>#2159c9</code> |
| <code>--amber</code> | <code>#c9820f</code> |
| <code>--amber-weak</code> | <code>rgba(201, 130, 15, 0.12)</code> |
| <code>--amber-line</code> | <code>rgba(201, 130, 15, 0.32)</code> |
| <code>--amber-text</code> | <code>#875704</code> |
| <code>--red</code> | <code>#ce342e</code> |
| <code>--red-weak</code> | <code>rgba(220, 59, 52, 0.1)</code> |
| <code>--red-line</code> | <code>rgba(220, 59, 52, 0.3)</code> |
| <code>--red-text</code> | <code>#c02a24</code> |
| <code>--indigo</code> | <code>#4f46c9</code> |
| <code>--indigo-text</code> | <code>#4338a8</code> |
| <code>--indigo-weak</code> | <code>rgba(79, 70, 201, 0.1)</code> |
| <code>--teal</code> | <code>#00838f</code> |
| <code>--teal-text</code> | <code>#006b75</code> |
| <code>--teal-weak</code> | <code>rgba(0, 131, 143, 0.1)</code> |
| <code>--violet</code> | <code>#7358f6</code> |
| <code>--violet-weak</code> | <code>rgba(115, 88, 246, 0.1)</code> |
| <code>--violet-line</code> | <code>rgba(115, 88, 246, 0.3)</code> |
| <code>--violet-text</code> | <code>#5b3fe0</code> |
| <code>--shadow-xs</code> | <code>0 1px 2px rgba(13, 28, 20, 0.045)</code> |
| <code>--shadow-sm</code> | <code>0 1px 3px rgba(13, 28, 20, 0.06), 0 1px 1px rgba(13, 28, 20, 0.03)</code> |
| <code>--shadow-md</code> | <code>0 8px 20px -6px rgba(13, 28, 20, 0.11), 0 2px 6px rgba(13, 28, 20, 0.05)</code> |
| <code>--shadow-lg</code> | <code>0 16px 40px -12px rgba(13, 28, 20, 0.16), 0 4px 12px rgba(13, 28, 20, 0.06), 0 0 0 1px rgba(13, 28, 20, 0.04)</code> |
| <code>--glass</code> | <code>rgba(255, 255, 255, 0.88)</code> |
| <code>--glass-line</code> | <code>rgba(13, 13, 13, 0.1)</code> |
| <code>--glass-sheen</code> | <code>rgba(255, 255, 255, 0.7)</code> |
| <code>--shadow-xl</code> | <code>0 32px 72px -18px rgba(16, 20, 18, 0.28), 0 10px 22px rgba(16, 20, 18, 0.1)</code> |
| <code>--ring</code> | <code>0 0 0 3px var(--signal-weak-2)</code> |
| <code>--ring-focus</code> | <code>0 0 0 2px var(--surface), 0 0 0 4px var(--signal)</code> |
| <code>--live-bg</code> | <code>#090b0a</code> |
| <code>--live-bg-2</code> | <code>#0d100e</code> |
| <code>--live-scrim</code> | <code>rgba(6, 8, 7, 0.62)</code> |
| <code>--live-glass</code> | <code>rgba(20, 24, 22, 0.72)</code> |
| <code>--live-glass-2</code> | <code>rgba(30, 35, 32, 0.64)</code> |
| <code>--live-raise</code> | <code>rgba(44, 50, 46, 0.66)</code> |
| <code>--live-solid</code> | <code>#101312</code> |
| <code>--live-text</code> | <code>#f1f5f2</code> |
| <code>--live-2</code> | <code>#b6bfb9</code> |
| <code>--live-3</code> | <code>#808a84</code> |
| <code>--live-4</code> | <code>#5a635d</code> |
| <code>--live-line</code> | <code>rgba(255, 255, 255, 0.1)</code> |
| <code>--live-line-2</code> | <code>rgba(255, 255, 255, 0.16)</code> |
| <code>--live-hair</code> | <code>rgba(255, 255, 255, 0.06)</code> |
| <code>--live-signal</code> | <code>#34e0a1</code> |
| <code>--live-signal-dim</code> | <code>rgba(52, 224, 161, 0.16)</code> |
| <code>--live-signal-line</code> | <code>rgba(52, 224, 161, 0.34)</code> |
| <code>--live-blue</code> | <code>#5b93f7</code> |
| <code>--live-amber</code> | <code>#eab24a</code> |
| <code>--live-red</code> | <code>#f2665d</code> |
| <code>--live-shadow</code> | <code>0 24px 70px rgba(0, 0, 0, 0.6), 0 4px 14px rgba(0, 0, 0, 0.45), inset 0 1px 0 rgba(255, 255, 255, 0.07), inset 0 0 0 1px rgba(255, 255, 255, 0.05)</code> |
| <code>--live-glow</code> | <code>0 0 0 1px var(--live-signal-line), 0 0 24px -4px rgba(52, 224, 161, 0.4)</code> |

## <code>:root[data-paper="warm"]</code>

| Token / 属性 | 源码值 |
| --- | --- |
| <code>--bg</code> | <code>#f0ede6</code> |
| <code>--bg-tint</code> | <code>#f0ede6</code> |
| <code>--surface</code> | <code>#fffdf9</code> |
| <code>--surface-2</code> | <code>#f5f2eb</code> |
| <code>--surface-3</code> | <code>#ebe7de</code> |
| <code>--surface-inset</code> | <code>#faf8f2</code> |
| <code>--ink</code> | <code>#171512</code> |
| <code>--ink-2</code> | <code>#575249</code> |
| <code>--ink-3</code> | <code>#6b665c</code> |
| <code>--ink-4</code> | <code>#aca69a</code> |
| <code>--line</code> | <code>#e8e4da</code> |
| <code>--line-2</code> | <code>#d9d4c8</code> |
| <code>--line-strong</code> | <code>#c4bfb1</code> |

## <code>[data-surface="live"]</code>

| Token / 属性 | 源码值 |
| --- | --- |
| <code>color-scheme</code> | <code>dark</code> |
| <code>--bg</code> | <code>var(--live-bg)</code> |
| <code>--surface</code> | <code>var(--live-glass)</code> |
| <code>--surface-2</code> | <code>var(--live-glass-2)</code> |
| <code>--surface-3</code> | <code>var(--live-raise)</code> |
| <code>--surface-inset</code> | <code>var(--live-glass-2)</code> |
| <code>--ink</code> | <code>var(--live-text)</code> |
| <code>--ink-2</code> | <code>var(--live-2)</code> |
| <code>--ink-3</code> | <code>var(--live-3)</code> |
| <code>--ink-4</code> | <code>var(--live-3)</code> |
| <code>--line</code> | <code>var(--live-line)</code> |
| <code>--line-2</code> | <code>var(--live-line-2)</code> |
| <code>--line-strong</code> | <code>var(--live-line-2)</code> |

## <code>:root[data-theme="dark"]</code>

| Token / 属性 | 源码值 |
| --- | --- |
| <code>color-scheme</code> | <code>dark</code> |
| <code>--bg</code> | <code>#090c0b</code> |
| <code>--bg-tint</code> | <code>#090c0b</code> |
| <code>--surface</code> | <code>#121614</code> |
| <code>--surface-2</code> | <code>#1a201d</code> |
| <code>--surface-3</code> | <code>#232a26</code> |
| <code>--surface-inset</code> | <code>#0e1210</code> |
| <code>--ink</code> | <code>#edf0ee</code> |
| <code>--ink-2</code> | <code>#a6aea9</code> |
| <code>--ink-3</code> | <code>#8f9792</code> |
| <code>--ink-4</code> | <code>#545b56</code> |
| <code>--line</code> | <code>rgba(255, 255, 255, 0.09)</code> |
| <code>--line-2</code> | <code>rgba(255, 255, 255, 0.14)</code> |
| <code>--line-strong</code> | <code>rgba(255, 255, 255, 0.22)</code> |
| <code>--signal</code> | <code>#16bd85</code> |
| <code>--signal-hover</code> | <code>#20c78e</code> |
| <code>--signal-press</code> | <code>#2ad097</code> |
| <code>--signal-ink</code> | <code>#04120c</code> |
| <code>--signal-weak</code> | <code>rgba(52, 224, 161, 0.13)</code> |
| <code>--signal-weak-2</code> | <code>rgba(52, 224, 161, 0.2)</code> |
| <code>--dot</code> | <code>rgba(255, 255, 255, 0.075)</code> |
| <code>--dot-hot</code> | <code>rgba(52, 224, 161, 0.42)</code> |
| <code>--signal-line</code> | <code>rgba(52, 224, 161, 0.34)</code> |
| <code>--signal-text</code> | <code>#4ddba4</code> |
| <code>--forest</code> | <code>#10442d</code> |
| <code>--forest-2</code> | <code>#0c3322</code> |
| <code>--blue-weak</code> | <code>rgba(91, 147, 247, 0.16)</code> |
| <code>--blue-line</code> | <code>rgba(91, 147, 247, 0.36)</code> |
| <code>--blue-text</code> | <code>#7ba6f6</code> |
| <code>--amber-weak</code> | <code>rgba(234, 178, 74, 0.16)</code> |
| <code>--amber-line</code> | <code>rgba(234, 178, 74, 0.36)</code> |
| <code>--amber-text</code> | <code>#e6b45c</code> |
| <code>--red-weak</code> | <code>rgba(242, 102, 93, 0.16)</code> |
| <code>--red-line</code> | <code>rgba(242, 102, 93, 0.36)</code> |
| <code>--red-text</code> | <code>#f18981</code> |
| <code>--indigo</code> | <code>#a39bff</code> |
| <code>--indigo-text</code> | <code>#b6afff</code> |
| <code>--indigo-weak</code> | <code>rgba(163, 155, 255, 0.16)</code> |
| <code>--teal</code> | <code>#42cbd0</code> |
| <code>--teal-text</code> | <code>#6bdbdf</code> |
| <code>--teal-weak</code> | <code>rgba(66, 203, 208, 0.16)</code> |
| <code>--violet-weak</code> | <code>rgba(157, 134, 248, 0.16)</code> |
| <code>--violet-line</code> | <code>rgba(157, 134, 248, 0.36)</code> |
| <code>--violet-text</code> | <code>#a794f8</code> |
| <code>--shadow-xs</code> | <code>0 1px 2px rgba(0, 0, 0, 0.45)</code> |
| <code>--shadow-sm</code> | <code>0 1px 2px rgba(0, 0, 0, 0.5), 0 1px 1px rgba(0, 0, 0, 0.4)</code> |
| <code>--shadow-md</code> | <code>0 6px 16px -6px rgba(0, 0, 0, 0.62), 0 2px 5px rgba(0, 0, 0, 0.42)</code> |
| <code>--shadow-lg</code> | <code>0 14px 36px -10px rgba(0, 0, 0, 0.7), 0 4px 10px rgba(0, 0, 0, 0.5), 0 0 0 1px rgba(255, 255, 255, 0.06)</code> |
| <code>--glass</code> | <code>rgba(30, 35, 32, 0.86)</code> |
| <code>--glass-line</code> | <code>rgba(255, 255, 255, 0.14)</code> |
| <code>--glass-sheen</code> | <code>rgba(255, 255, 255, 0.1)</code> |
| <code>--shadow-xl</code> | <code>0 32px 72px -18px rgba(0, 0, 0, 0.8), 0 10px 22px rgba(0, 0, 0, 0.55)</code> |
| <code>--ring-focus</code> | <code>0 0 0 2px var(--bg), 0 0 0 4px var(--signal)</code> |
