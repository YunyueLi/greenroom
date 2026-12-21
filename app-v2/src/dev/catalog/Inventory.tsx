import { useState } from "react";
import { useLang } from "../../i18n";
import { Field, Input } from "../../components/ui/Field";
import { Section } from "./Frame";
import { componentCatalog } from "./registry";
import inventory from "./inventory.generated.json";

const connected: Record<string, { preview?: string; developmentPreview?: string; route: string; zh: string; en: string }> = {
  "commerce/PlanSelection.tsx": {
    route: "/#plans",
    zh: "首页和完整价目共用的方案选择与购买组件，包含地区价格、学生资格、权益和登录回跳。价格从同一商品目录读取；隔离回归拦截结算请求，验证两个入口的实际购买参数，不发起真实付款。",
    en: "The homepage and full pricing share plan selection and purchase, including regional prices, student eligibility, entitlements and sign-in return paths. Isolated regression checks actual checkout parameters on both surfaces without real payments.",
  },
  "RouteScrollRestoration.tsx": {
    route: "/pricing",
    zh: "公开页面的文档滚动与历史恢复宿主，依赖真实路由、页面尺寸和浏览器前进后退。隔离定价回归覆盖跨页复位、历史位置、锚点及手机横向区域；本目录不安装第二个滚动宿主。",
    en: "Document scrolling and history restoration require the real router, page geometry and browser traversal. Isolated pricing regression covers navigation resets, history positions, anchors and the mobile deck; the catalog does not install a second scroll host.",
  },
  "commerce/ByokPurchase.tsx": {
    route: "/app/settings/model",
    zh: "BYOK 买断卡读取真实商品配置、账号与授权，发起绑定账号的美元结账；模型设置页复用此入口，定价页使用同一商品和支付模块。隔离定价回归验证商品、学生价切换与开通回跳。",
    en: "The BYOK purchase card reads the live catalog, account and license before starting account-bound USD checkout. Model settings reuse this entry; pricing uses the same SKU and payment module. Isolated pricing checks cover the SKU, student-price switching and activation return path.",
  },
  "AddOpportunityDialog.tsx": {
    route: "/app/pipeline?add=1",
    developmentPreview: "/src/dev/opportunity-intake-preview.html",
    zh: "岗位导入读取正文、链接或截图，调用模型识别后由用户核对并确认保存；需要登录与工作区。隔离导入回归覆盖确认、重复检测、失败恢复、取消及窄屏操作。",
    en: "Role intake reads text, links, or screenshots, then asks the user to review and confirm before saving. It needs sign-in and a workspace. Isolated regression covers confirmation, duplicates, recovery, cancellation, and narrow layouts.",
  },
  "AddOpportunityDialogView.tsx": {
    route: "/app/pipeline?add=1",
    developmentPreview: "/src/dev/opportunity-intake-preview.html",
    zh: "实际导入视图通过显式运行接口接收读取、识别与确认保存。开发预览使用虚构岗位和模拟模型，所有结果仅留在本页内存。",
    en: "The production intake view receives reading, recognition, and confirmed saving through an explicit runtime. Its development preview uses fictional roles and simulated models with page-local results.",
  },
  "shell/ByokSettings.tsx": {
    route: "/app/settings/model",
    developmentPreview: "/src/dev/byok-preview.html",
    zh: "账号容器管理真实模型连接与权限，ByokSettingsView 接收显式服务接口。开发预览复用实际视图与虚构模型目录，保存、测试和切换仅改变预览内存。",
    en: "The account container owns model connections and permissions; ByokSettingsView receives an explicit service client. Its development preview reuses the view with fictional models and in-memory save, test, and mode actions.",
  },
  "stories/StoryImportDialog.tsx": {
    route: "/app/stories",
    zh: "经历候选绑定来源、账户与任务；完整审阅、保存、恢复、撤销和键盘路径由隔离经历导入回归验证。",
    en: "Experience review is bound to source, account and task. Isolated import regression covers review, apply, recovery, undo and keyboard paths.",
  },
  "shell/Community.tsx": {
    route: "/app",
    zh: "账户菜单内的社群入口，包含真实邀请链接、二维码下载与群号复制；有效期和菜单到弹窗的焦点交接由隔离侧栏验收覆盖。",
    en: "Account-menu community links include real invites, QR downloads and clipboard access. Isolated sidebar checks cover expiry and menu-to-dialog focus handoff.",
  },
  "shell/ThreadHistory.tsx": {
    preview: "thread-history", route: "/app",
    zh: "读取账号对话、驱动路由并调用既有安全删除；收起侧栏使用 Radix 抽屉。目录复用纯列表视图。",
    en: "Reads account history, navigates and delegates safe deletion; collapsed rails use a Radix drawer. The catalogue reuses the list view.",
  },
  "shell/AiMark.tsx": {
    preview: "brand-motion",
    route: "/app",
    zh: "仅在助手欢迎插画加载失败时使用的旧 SVG 备用图形；正常展示使用绿色木门插画。",
    en: "Legacy SVG used only if the assistant illustration fails to load; the normal welcome uses the green doorway artwork.",
  },
  "Composer.tsx": {
    preview: "composer",
    route: "/app",
    zh: "实际发送、附件读取与对话历史由容器负责；预览复用 ComposerView。",
    en: "The container owns sending, file reading and history; ComposerView is previewed.",
  },
  "ComposerInput.tsx": {
    preview: "composer",
    route: "/app",
    zh: "原生文本编辑与链接高亮由 ComposerView 复用；在共用输入框示例中验收。",
    en: "ComposerView reuses native text editing and link highlighting; verify them in the shared composer example.",
  },
  "PipelineTable.tsx": {
    preview: "pipeline-table",
    route: "/app/pipeline",
    zh: "实际工作区与账号偏好由容器负责；预览复用 PipelineTableView。",
    en: "The container owns workspace and account preferences; PipelineTableView is previewed.",
  },
  "StageMenu.tsx": {
    preview: "stage-menu",
    route: "/app/pipeline",
    zh: "真实阶段变更由容器写入；预览复用 StageMenuControl。",
    en: "The container persists stage mutations; StageMenuControl is previewed.",
  },
  "InterviewOpportunityPicker.tsx": {
    preview: "opportunity-picker",
    route: "/app/mock",
    zh: "当前简历的分数由容器解析；预览复用选择卡与材料缺口视图。",
    en: "The container resolves current-resume scores; selection and readiness views are previewed.",
  },
  "shell/CommandPalette.tsx": {
    preview: "command",
    route: "/app",
    zh: "账号内容搜索与真实导航属于容器；预览复用命令面板视图。",
    en: "Account search and real navigation belong to the container; its view is previewed.",
  },
  "Conversation.tsx": {
    preview: "composer",
    route: "/app",
    zh: "完整对话含模型运行、工具确认、恢复与历史；本页展示共用正文和输入框。",
    en: "The full conversation owns model runs, approvals, recovery and history; shared prose and composer are previewed.",
  },
  "ComposerCue.tsx": {
    route: "/app",
    zh: "引用选择会读取工作区中的机会、经历与岗位目录。",
    en: "Mention selection reads opportunities, stories and roles from the workspace.",
  },
  "AutoApply.tsx": {
    route: "/app/pipeline",
    zh: "投递辅助需要登录、浏览器扩展、岗位和站点授权。",
    en: "Application assistance needs sign-in, an extension, a job and site permissions.",
  },
  "MailUpdate.tsx": {
    route: "/app/pipeline",
    zh: "进度扫描涉及邮箱授权、邮件读取与机会更新。",
    en: "Progress scanning involves mailbox permission, mail reads and opportunity updates.",
  },
  "JobLocationPicker.tsx": {
    route: "/app/discover",
    zh: "地点目录按需加载；中国目录在包内，部分海外省市依赖外部数据服务。",
    en: "Location data loads on demand; China is bundled, while some international subdivisions use an external data service.",
  },
  "ResumeEditor.tsx": {
    preview: "resume-date",
    route: "/app/studio",
    zh: "完整编辑器绑定简历版本、撤回与编辑偏好；本页复用日期和纸面组件。",
    en: "The full editor owns versions, undo and editing preferences; date and sheet components are previewed.",
  },
  "ResumeFit.tsx": {
    preview: "fit-summary",
    route: "/app/studio",
    zh: "完整匹配流程会发起模型任务与采纳重排；本页展示实际 FitSummary。",
    en: "The full fit flow starts model tasks and applies reordering; FitSummary is previewed.",
  },
  "ResumeShare.tsx": {
    route: "/app/studio",
    zh: "创建、撤销公开简历链接需要账号与真实服务端记录。",
    en: "Creating and revoking public resume links requires account and server records.",
  },
  "ResumeStudioPanels.tsx": {
    preview: "resume-sheet",
    route: "/app/studio",
    zh: "首页、模式导航、目标、模板、导出、交付和邮件面板属于完整简历工作流。",
    en: "Home, mode, target, template, export, delivery and mail panels form the complete resume workflow.",
  },
  "shell/ResumeImport.tsx": {
    preview: "filedrop",
    route: "/app/studio",
    zh: "完整导入会读取文档并写入账号主简历；本页展示文件入口。",
    en: "Import reads a document and writes the account resume; its file entry is previewed.",
  },
  "shell/Settings.tsx": {
    route: "/app/settings/appearance",
    zh: "设置面板会持久化账号、外观、快捷键与方案选择。",
    en: "Settings persist account, appearance, shortcut and plan choices.",
  },
  "shell/MemorySettings.tsx": {
    route: "/app/settings/assistant",
    zh: "长期记忆读写账号偏好并参与跨设备同步；需要登录，在设置的助手页面管理。",
    en: "Long-term memory reads and writes synced account preferences; manage it in Assistant settings after signing in.",
  },
  "shell/AppShell.tsx": {
    route: "/app",
    zh: "工作台框架包含真实路由、账号导航与全局侧栏状态。",
    en: "The workspace shell contains routing, account navigation and global sidebar state.",
  },
  "shell/AiPanel.tsx": {
    route: "/app",
    zh: "助手侧栏与对话切换器绑定真实对话记录及运行状态。",
    en: "The assistant panel and thread picker bind conversation history and run state.",
  },
  "shell/app-context.tsx": {
    route: "/app",
    zh: "工作台上下文与全局通知宿主；不是可脱离应用运行的控件。",
    en: "Workspace context and global notification host are application infrastructure.",
  },
  "Turnstile.tsx": {
    route: "/login",
    zh: "真实人机验证依赖 Cloudflare 和站点配置，目录不触发挑战。",
    en: "Real human verification requires Cloudflare and site configuration; this directory does not start a challenge.",
  },
  "SiteNav.tsx": {
    route: "/",
    zh: "官网整体导航，含真实页面与登录入口。",
    en: "Site-wide navigation includes actual pages and sign-in entries.",
  },
  "SiteFoot.tsx": {
    route: "/",
    zh: "官网页脚与语言菜单，含真实法律及产品链接。",
    en: "Site footer and language menu include real legal and product links.",
  },
  "CrashScreen.tsx": {
    route: "/app",
    zh: "应用级错误边界与恢复入口，错误由真实子树异常触发。",
    en: "Application error boundary and recovery entry, triggered by subtree errors.",
  },
  "RouteBoundary.tsx": {
    route: "/app",
    zh: "路由加载失败恢复边界，不是普通内容组件。",
    en: "A recovery boundary for route-load failures, rather than a content control.",
  },
  "commerce/CommerceSuccess.tsx": {
    route: "/app/settings/plan",
    zh: "回跳后核对实际订单及权益到账结果。",
    en: "Reconciles actual orders and provisioned entitlements after returning from checkout.",
  },
  "commercialization/ReferralPanel.tsx": {
    route: "/app/settings/plan",
    zh: "邀请关系与奖励记录属于账号数据。",
    en: "Referral relationships and reward records are account data.",
  },
  "commercialization/StudentVerification.tsx": {
    route: "/app/settings/plan",
    zh: "学生核验涉及证件、审批状态与账号权益。",
    en: "Student verification involves documents, review state and account entitlements.",
  },
};

export function Inventory() {
  const { lang } = useLang();
  const [query, setQuery] = useState("");
  const rows = inventory.filter((item) =>
    `${item.source} ${item.exports.join(" ")}`.toLowerCase().includes(query.toLowerCase()),
  );
  return (
    <Section
      id="inventory"
      title={lang === "zh" ? "完整源码索引" : "Source inventory"}
      description={
        lang === "zh"
          ? "按实际导出自动生成，区分本页可操作视图和需要完整应用运行的流程。源码新增或移除组件时，检查会要求同步这个索引。"
          : "Generated from actual exports, distinguishing previewable views from full application workflows. Checks require the inventory to stay in sync with source changes."
      }
      wide
    >
      <p className="ui-muted">
        {lang === "zh"
          ? `${inventory.length} 个源码文件，${inventory.reduce((n, row) => n + row.exports.length, 0)} 个组件导出。导出数量包含容器和上下文，不等于独立预览数量。`
          : `${inventory.length} source files, ${inventory.reduce((n, row) => n + row.exports.length, 0)} component exports. This includes containers and providers, not just standalone previews.`}
      </p>
      <Field id="catalog-source-search" label={lang === "zh" ? "搜索源码或导出名称" : "Search source or export name"}>
        <Input type="search" value={query} onChange={(event) => setQuery(event.target.value)} />
      </Field>
      <div className="catalog-inventory">
        {rows.map((row) => {
          const own = componentCatalog.filter(
            (item) => item.source === row.source && row.source !== "components/shell/Settings.tsx",
          );
          const boundary = connected[row.source.replace("components/", "")];
          return (
            <article key={row.source} className="catalog-source-row">
              <div>
                <code>{row.source}</code>
                <p>{row.exports.join(", ")}</p>
              </div>
              <div>
                {own.length ? (
                  <nav aria-label={row.source}>
                    {own.map((item) => (
                      <a key={item.id} href={`#component-${item.id}`}>
                        {item.title[lang]}
                      </a>
                    ))}
                  </nav>
                ) : boundary ? (
                  <>
                    <p>{boundary[lang]}</p>
                    <div className="ui-actions">
                      {boundary.preview && (
                        <a href={`#component-${boundary.preview}`}>
                          {lang === "zh" ? "查看共用视图" : "View shared component"}
                        </a>
                      )}
                      {boundary.developmentPreview && (
                        <a href={boundary.developmentPreview} target="_blank" rel="noreferrer noopener">
                          {lang === "zh" ? "交互开发预览" : "Interactive development preview"}
                        </a>
                      )}
                      <a
                        href={`https://greenroom.ungetsu.net${boundary.route}`}
                        target="_blank"
                        rel="noreferrer noopener"
                      >
                        {lang === "zh" ? "完整应用入口" : "Open full application"}
                      </a>
                    </div>
                  </>
                ) : (
                  <p role="alert">
                    {lang === "zh" ? "此项缺少目录说明，需要补充。" : "This entry needs a catalogue description."}
                  </p>
                )}
              </div>
            </article>
          );
        })}
      </div>
      {!rows.length && (
        <p role="status">
          {lang === "zh" ? "没有匹配的组件，试试 Button 或 Resume。" : "No matching component. Try Button or Resume."}
        </p>
      )}
    </Section>
  );
}

export function Guidelines() {
  const { lang } = useLang();
  const zh = lang === "zh";
  return (
    <Section
      id="guidelines"
      title={zh ? "使用与组合规范" : "Usage guidelines"}
      description={
        zh
          ? "让下一次开发继续使用这一套组件。先确定语义和状态归属，再选择外观。"
          : "Keep the next feature on this same system. Decide semantics and state ownership before appearance."
      }
    >
      <div className="catalog-guidelines">
        <div>
          <h3>{zh ? "选择正确的入口" : "Choose the right control"}</h3>
          <p>
            {zh
              ? "执行动作使用 Button；页面导航使用链接；少量互斥值使用 Segmented；需要过滤长词表时使用 SearchSelect。"
              : "Use Button for actions, links for navigation, Segmented for a few exclusive values and SearchSelect for a long searchable vocabulary."}
          </p>
        </div>
        <div>
          <h3>{zh ? "状态由事实驱动" : "Drive states from evidence"}</h3>
          <p>
            {zh
              ? "加载不等于成功；没有匹配结论时显示未知；失败应保留输入并提供恢复入口。组件负责展示，真实请求、保存和权限由业务容器负责。"
              : "Loading is not success. Show unknown when fit evidence is absent. Preserve input on failure and provide recovery. Components render; hosts own requests, persistence and permissions."}
          </p>
        </div>
        <div>
          <h3>{zh ? "把键盘路径一起实现" : "Build the keyboard path"}</h3>
          <p>
            {zh
              ? "表单标签与错误需要关联。弹窗先记住打开入口，再聚焦初始字段；关闭后返回同一个按钮。不要用原生 autoFocus 抢先聚焦弹窗子字段。"
              : "Associate field labels and errors. Dialogs capture the invoker before focusing the initial field, then return to that same button. Do not use native autoFocus on a dialog child."}
          </p>
        </div>
        <div>
          <h3>{zh ? "复用真实视图" : "Reuse production views"}</h3>
          <p>
            {zh
              ? "本目录直接使用生产组件。表格、命令和输入框通过显式 props 接收数据与操作，预览只提供内存宿主。不要复制一套看起来相同的假组件。"
              : "This directory imports production components. Tables, commands and composers receive data and effects through explicit props; the preview supplies an in-memory host. Do not copy lookalike components."}
          </p>
        </div>
        <div>
          <h3>{zh ? "新增组件的交付内容" : "Deliverables for a new component"}</h3>
          <p>
            {zh
              ? "补充可运行示例、错误和空态、键盘行为、来源与代码用法；更新源码索引。检查中英文、浅深主题、冷暖纸色与窄屏，保持开发入口不进入生产产物。"
              : "Add a runnable example, error/empty states, keyboard behavior, source and usage; update the inventory. Check both languages, themes, paper tones and narrow screens. Keep the development entry out of production artifacts."}
          </p>
        </div>
        <pre tabIndex={0} aria-label={zh ? "组件验证命令" : "Component validation commands"}>
          <code>
            {
              "node scripts/generate-ui-inventory.mjs --check\nnode scripts/check-ui.mjs\nnode scripts/check-ui-accessibility.mjs\nnode scripts/check-ui-build.mjs"
            }
          </code>
        </pre>
      </div>
    </Section>
  );
}
