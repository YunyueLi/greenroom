#!/usr/bin/env node
/* 手机端不是桌面三栏的等比缩小版。
   这条卡口固定三项产品约束：助手使用完整页面且输入优先；首屏三个高优先级任务纵向完整展示；
   机会卡片的动作标签不可拆行，说明文字可以在独立一列自然换行。 */

import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const APP = join(ROOT, "app-v2");
const failures = [];
let count = 0;

function check(condition, message) {
  count++;
  console.log(`${condition ? "  ✓" : "  ✗"} ${message}`);
  if (!condition) failures.push(message);
}

console.log("\n移动端信息架构");
const shell = readFileSync(join(APP, "src/components/shell/AppShell.tsx"), "utf8");
const settings = readFileSync(join(APP, "src/components/shell/Settings.tsx"), "utf8") + "\n" + readFileSync(join(APP, "src/components/settings/PlanPane.tsx"), "utf8");
const routes = readFileSync(join(APP, "src/App.tsx"), "utf8");
const panel = readFileSync(join(APP, "src/components/shell/AiPanel.tsx"), "utf8");
const context = readFileSync(join(APP, "src/components/shell/app-context.tsx"), "utf8");
const home = readFileSync(join(APP, "src/screens/CommandHome.tsx"), "utf8");
const pipeline = readFileSync(join(APP, "src/screens/Pipeline.tsx"), "utf8");
const discover = readFileSync(join(APP, "src/screens/Discover.tsx"), "utf8");
const jobLocationPicker = readFileSync(join(APP, "src/components/JobLocationPicker.tsx"), "utf8");
const jobLocations = readFileSync(join(APP, "src/data/job-locations.ts"), "utf8");
const atlasExplore = readFileSync(join(APP, "src/screens/atlas-explore.tsx"), "utf8");
const atlasFlow = readFileSync(join(APP, "src/screens/atlas-flow.tsx"), "utf8");
const atlasMap = readFileSync(join(APP, "src/screens/atlas-map.tsx"), "utf8") + "\n" + readFileSync(join(APP, "src/lib/atlas-layout.tsx"), "utf8");
const atlasData = readFileSync(join(APP, "src/data/atlas.ts"), "utf8");
const atlasLifeServiceData = readFileSync(join(APP, "src/data/map-lifesvc.ts"), "utf8");
const atlasTransportData = readFileSync(join(APP, "src/data/map-transport.ts"), "utf8");
const screens = [
  "src/styles/screens.css",
  "src/styles/atlas.css",
  "src/styles/discover.css",
  "src/styles/interview-setup.css",
  "src/styles/opportunity-room.css",
  "src/styles/resume-studio.css",
].map((p) => readFileSync(join(APP, p), "utf8")).join("\n");
const table = readFileSync(join(APP, "src/styles/pipeline.css"), "utf8");
const shellStyles = readFileSync(join(APP, "src/styles/shell.css"), "utf8");
const commandPalette = readFileSync(join(APP, "src/components/shell/CommandPalette.tsx"), "utf8") + readFileSync(join(APP, "src/components/shell/CommandPaletteView.tsx"), "utf8");
const primitiveStyles = readFileSync(join(APP, "src/styles/primitives.css"), "utf8");
const dict = readFileSync(join(APP, "src/i18n.tsx"), "utf8");
const commercialPlans = readFileSync(join(APP, "src/lib/commercialization-plans.ts"), "utf8");

check(/if \(phone\)[\s\S]*?nav\("\/app"\)/.test(shell), "手机端助手入口打开完整助手页");
check(/nav_command:\s*\{\s*zh:\s*"助手",\s*en:\s*"Assistant"/.test(dict), "助手使用准确的中英文名称");
check(/const ASSISTANT_NAV:[^\n]*nav_command/.test(shell) && /const NAV:[\s\S]*?ASSISTANT_NAV[\s\S]*?nav_pipeline[\s\S]*?nav_discover[\s\S]*?nav_atlas[\s\S]*?nav_studio[\s\S]*?nav_story[\s\S]*?nav_mock[\s\S]*?nav_live/.test(shell) && !/NAV_GROUPS/.test(shell), "全局导航使用一份连续、稳定的一级入口顺序");
check(/className="rail-nav"[\s\S]*?\{NAV\.map/.test(shell) && /className="mnav-primary"[\s\S]*?\{NAV\.map/.test(shell), "桌面侧栏与手机抽屉共用不分组导航");
check(/aria-current=\{isActive \? "page" : undefined\}/.test(shell) && /aria-current=\{active\(item\) \? "page" : undefined\}/.test(shell), "桌面与手机导航向辅助技术标明当前页面");
check(/\.rail-nav\s*\{[^}]*gap:\s*2px/.test(shellStyles) && /\.mnav-primary\s*\{[^}]*gap:\s*2px/.test(shellStyles), "桌面与手机所有一级入口使用统一纵向节奏");
check(!/\.rail-group|\.mnav-group\s*\{/.test(shellStyles) && !/\.nav-item:active\s*\{[^}]*transform/.test(shellStyles), "侧栏不保留分组间隔且按下时不缩放图标");
check(/data-nav-key=\{n\.key\}/.test(shell) && /@media \(hover: hover\) and \(pointer: fine\)/.test(shellStyles) && /nav-telescope-aim/.test(shellStyles) && /nav-audio-pulse/.test(shellStyles), "桌面导航图标具备按语义区分的短悬停动效");
check(/prefers-reduced-motion: reduce[\s\S]*?\.rail \.nav-item \.nav-ico svg[\s\S]*?animation:\s*none/.test(shellStyles), "导航悬停动效遵循减弱动态偏好");
check(/\.rail\.is-swing \.gr-door\s*\{[^}]*var\(--dur-2\)/.test(shellStyles) && !/\.rail-brand:hover \.gr-door/.test(shellStyles), "品牌门只在侧栏开合时进行一次短动效");
check(/ASSISTANT_NAV[\s\S]*?MessageCircle/.test(shell) && !/mtab-ai-mark|mtab-ico/.test(shell + shellStyles), "助手使用标准会话图标且不再伪装成底栏悬浮按钮");
check(/const panelVisible = !phone/.test(panel) && /if \(!panelVisible\) return null/.test(panel), "手机端不渲染桌面助手侧栏");
check(/AI_WIDE\s*=\s*1080/.test(panel) && /setRailExpanded\(false\)/.test(panel) && /setRailExpanded\(true\)/.test(panel), "助手打开时暂时收起主导航并在关闭后恢复");
check(/is-stage/.test(panel) && !/\.aip\.is-stage\s*\{[^}]*position:\s*fixed/.test(shellStyles) && !/\.aip\.is-drawer/.test(shellStyles), "小窗口助手接管工作区而非覆盖页面的浮层");
check(/PHONE_MAX\s*=\s*700/.test(context) && /DESKTOP_RAIL_MIN\s*=\s*861/.test(context), "手机、平板与桌面使用明确的自适应断点");
check(/function MobileNavMenu/.test(shell) && /Dialog\.Content className="mnav"/.test(shell), "手机使用具备焦点管理的全高导航抽屉");
check(/!isHome &&[\s\S]*?<nav className="topbar-crumb"/.test(shell), "助手顶栏以当前会话标题为主，不重复显示静态页名");
check(/\.topbar-menu\s*\{[^}]*margin-right:\s*var\(--s1\)/.test(shellStyles), "手机菜单焦点与顶栏标题预留安全视觉间距");
check(/<ThreadHistory onNavigate=/.test(shell) && /Dialog\.Content className="mnav"/.test(shell), "手机对话记录复用左侧导航抽屉");
check(/ROOM_TABS\.map/.test(shell) && /nav_current_opportunity/.test(shell), "机会详情在手机导航中提供完整的情境二级入口");
check(!/MobileTabs|className="mtabs"|className="msheet"/.test(shell), "手机不再机械保留固定底栏或更多面板");
check(/<ul className="hw-sugs(?:\s+is-track)?"/.test(home), "快捷建议使用真实列表语义");
check(/home-mobile-welcome[\s\S]*?<Suggestions variant="cards"/.test(home) && /className="aip-sugs home-aip-sugs"/.test(home), "手机首屏直接复用助手空态的纵向能力卡");
check(/\.home \.chat\.is-blank \.chat-dock[\s\S]*?order:\s*3/.test(screens), "手机首屏复用对话布局并将输入框固定在能力卡下方");
check(/kind:\s*"navigate"[\s\S]*?to:\s*"\/app\/studio"/.test(home), "简历工作室建议直接进入真实功能");
check(/to:\s*"\/app\/pipeline"[\s\S]*?state:\s*\{\s*addOpen:\s*true\s*\}/.test(home), "添加目标岗位建议直接打开新建流程");
check(/\.hw-sug\.is-primary[\s\S]*?background:\s*var\(--signal-weak\)/.test(screens), "首个下一步任务使用克制的产品强调色");
check(/guided:\s*true/.test(home) && /\.hw-sug\.is-guided/.test(screens), "简历与目标岗位未完成时使用状态型弱引导");
check(
  !/(把简历贴进来|贴一条招聘信息进来|现在最该做什么|找几个岗位|拆一段招聘信息|看管线|看一遍这份简历)/.test(dict),
  "首页与助手建议使用规范、专业的任务名称",
);
check(/\.pipe-head-actions[\s\S]*?grid-template-columns:\s*84px\s+44px\s+minmax\(0,\s*1fr\)/.test(screens), "管线视图、更新与新增按手机任务优先级收成一行");
check(/\.ptbl-bar:not\(\.is-bulk\)[\s\S]*?overflow-x:\s*auto/.test(table) && /\.ptbl-view-admin\s*\{\s*display:\s*none/.test(table), "手机将查看工具收进单行轨道且隐藏桌面级视图管理");
check(/\.td-next-verb[\s\S]*?white-space:\s*nowrap/.test(screens), "下一步动作标签禁止拆行");
check(/className="pcard-next-t"/.test(pipeline) && !/className="pcard-next-t truncate"/.test(pipeline), "下一步说明保留两行可读空间");
check(/pt_view_save:\s*\{\s*zh:\s*"保存视图",\s*en:\s*"Save view"/.test(dict), "视图操作使用规范简洁的中英文");
check(/menu_settings/.test(shell) && !/menu_account|menu_prefs/.test(shell), "账号与手机导航只保留一个设置入口");
check(/path="settings"/.test(routes) && /path="settings\/:section"/.test(routes), "手机设置使用可返回的页面路由");
check(/export function SettingsPage/.test(settings) && /set-page-list/.test(settings), "手机设置使用纵向分组首页与独立详情页");
check(/@media \(max-width: 700px\)[\s\S]*?\.set-nav\s*\{\s*display:\s*none/.test(shellStyles), "手机设置不再压缩桌面侧栏或横向滚动分区");
check(
  /PRIMARY_PLAN_IDS/.test(settings)
    && /COMMERCE_PLAN_SELECTOR_ART/.test(settings)
    && /catalogSpec/.test(settings)
    && /\["month", "pass", "annual"\]/.test(commercialPlans)
    && /plan-selector-annual\.webp/.test(commercialPlans)
    && /set-plan-card/.test(settings),
  "应用内方案页复用商业化 V1 档位事实与统一产品素材",
);
check(/aria-pressed=\{selected\}/.test(settings) && /set-plan-selection/.test(settings), "三个等尺寸方案支持明确选中状态与联动摘要");
check(dict.includes('[/^\\/app\\/settings\\/plan\\/?$/, "set_plan"]'), "设置详情页标签标题不会误报为无内容");
check(/company=\{o\.company\}[\s\S]*?url=\{o\.url\}[\s\S]*?size=\{26\}/.test(commandPalette), "全局搜索的机会结果接入真实公司标识");
check(/cmd-item-copy/.test(commandPalette) && /\.cmd-item-copy[\s\S]*?min-width:\s*0/.test(shellStyles) && /\.mark-chip[\s\S]*?white-space:\s*nowrap/.test(primitiveStyles), "全局搜索结果使用稳定列宽且公司标识禁止逐字换行");

console.log("\n找岗位信息层级");
check(/disc_target_roles/.test(discover) && /添加目标岗位，按回车确认/.test(dict), "搜索区明确表达目标岗位与录入方式");
check(/!canSearch[\s\S]*?disc_login_to_search/.test(discover) && !/feat_no_key/.test(discover), "未登录时主按钮直接说明登录后搜索且不叠加告警卡");
check(/disc-search-options[\s\S]*?disc-resume-link/.test(discover) && /导入简历后，可自动生成搜索词/.test(dict), "简历增强入口融入搜索选项，并保留规范说明");
check(/disc_clear_terms/.test(discover) && /clearTerms/.test(discover), "多个目标岗位可一键清空并回到干净搜索");
check(/JobLocationPicker/.test(discover) && !/const CITIES/.test(discover), "工作地点使用正式目录而非手写热门城市");
check(
  /getStatesOfCountry/.test(jobLocations)
    && /getCitiesOfState/.test(jobLocations)
    && /cn-division\/dist\/code\/pca\.json/.test(jobLocations),
  "国家、省州、城市三级数据齐全，中国行政区使用本地目录",
);
check(
  /Popover\.Root/.test(jobLocationPicker)
    && /Dialog\.Root/.test(jobLocationPicker)
    && /role="listbox"/.test(jobLocationPicker)
    && /moveOptionFocus/.test(jobLocationPicker),
  "地点目录区分桌面弹层与手机底部面板，并支持键盘方向键",
);
check(/--radix-popover-content-available-height/.test(screens), "地点目录根据触发器剩余空间限高，短屏不会遮住完成操作");
check(/disc-filter-sheet/.test(discover) && /SlidersHorizontal/.test(discover), "手机筛选进入独立底部面板");
check(/disc_threshold_all/.test(discover) && !/type="range"/.test(discover), "匹配门槛使用可理解的离散选项而非无刻度滑杆");
check(/opportunity-card-grid/.test(discover) && /<OpportunityIdentity/.test(discover) && !/disc-verdict/.test(discover), "搜索直接复用面试岗位卡，不额外重复推荐标签");
check(/existing \? \([\s\S]*?disc_open_opportunity[\s\S]*?: have \? null/.test(discover), "已保存岗位只提供查看机会，不重复显示申请动作");
check(!/disc-result-body|disc-why|disc-gap/.test(discover), "搜索卡片不默认展开分析正文与短板");
check(/disc_add:\s*\{\s*zh:\s*"保存到管线",\s*en:\s*"Save to pipeline"/.test(dict), "岗位动作使用规范一致的中英文管线术语");

console.log("\n岗位地图移动端层级");
check(/className="axp-search" role="search"/.test(atlasExplore) && /axp_search_placeholder/.test(atlasExplore), "岗位地图以跨行业岗位搜索作为第一入口");
const atlasCopySources = [dict, atlasData, atlasLifeServiceData, atlasTransportData].join("\n");
const atlasTaglineCount = [atlasData, atlasLifeServiceData, atlasTransportData]
  .reduce((total, source) => total + (source.match(/\btagline:\s*(?:b\(|\{)/g)?.length ?? 0), 0);
check(
  dict.includes("选择岗位查看职责详情，选择交接连线查看协作内容及其来源依据。")
    && dict.includes("Select a role for its responsibilities, or a handoff for its content and supporting sources."),
  "岗位与交接关系的帮助文案使用准确、对齐的现代中英文",
);
check(
  atlasTaglineCount === 26
    && atlasData.includes("产品、设计、研发与数据团队共同完成产品建设")
    && atlasData.includes("Product, design, engineering, and data teams build the product"),
  "二十六张岗位运转图均保留双语行业概述并使用专业表述",
);
check(
  [
    "产品做出来只是半个环",
    "点击连线或岗位，可以查看每条交接的出处",
    "一个个 deal 进漏斗",
    "跑在这张图上的是宠物",
    "过不去就白烧钱",
    "评分掉下去，投放再多也补不回来",
    "click a line or seat to check its provenance",
    "Prep for the {name} bar",
  ].every((phrase) => !atlasCopySources.includes(phrase)),
  "岗位地图不再出现随口话、内部术语或不规范英文",
);
check(/<OperatingMap industry=\{industry\}/.test(atlasFlow) && !/axp-flow-mobile/.test(atlasFlow), "手机与桌面共用真正的岗位运转图，不降级为岗位索引");
check(/touchRef/.test(atlasMap) && /pinchRef/.test(atlasMap), "岗位运转图实现单指平移与双指缩放");
check(/\.mv-minimap/.test(screens) && /\.mv-fsbar/.test(screens) && /touch-action:\s*none/.test(screens), "手机运转图具备小地图、全屏查看与独立触控画布");
check(
  /layoutChainPortrait/.test(atlasMap)
    && /layoutPipelinePortrait/.test(atlasMap)
    && /layoutStackPortrait/.test(atlasMap)
    && /layoutFunnelPortrait/.test(atlasMap)
    && /layoutHubPortrait/.test(atlasMap)
    && /layoutPlatformPortrait/.test(atlasMap)
    && /data-layout-orientation/.test(atlasMap),
  "六类非循环运转图均有手机竖屏专用构图，飞轮保留独立纵向算法",
);
check(/PM_NODE_H\s*=\s*64/.test(atlasMap) && /minTouchScale/.test(atlasMap), "手机岗位卡在最窄适配比例下仍守住 44px 触控下限");
check(/@container \(max-width: 300px\)[\s\S]*?\.mv-minimap[\s\S]*?width:\s*66px/.test(screens), "窄容器会收紧小地图，避免与四项地图操作互相遮挡");
check(/\.axp-content:not\(\.is-flow\)\s*\{\s*container-type:\s*inline-size/.test(screens) && /@container \(max-width: 620px\)[\s\S]*?\.axp-rolegrid\s*\{\s*display:\s*flex;\s*flex-direction:\s*column/.test(screens), "手机岗位目录使用内容驱动的单列索引而非压缩卡片墙");

if (process.env.GR_BASE) {
  console.log("\n真实浏览器验收");
  const req = createRequire(join(APP, "package.json"));
  const puppeteerModule = await import(pathToFileURL(req.resolve("puppeteer-core")).href);
  const puppeteer = puppeteerModule.default;
  const executablePath = process.env.GR_CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  const browser = await puppeteer.launch({ executablePath, headless: "new" });
  const page = await browser.newPage();
  const cdp = await page.target().createCDPSession();
  const base = process.env.GR_BASE.replace(/\/$/, "");
  await page.setRequestInterception(true);
  page.on("request", (request) => {
    const url = request.url();
    if (url.startsWith(base) || url.startsWith("data:") || url.startsWith("blob:")) void request.continue();
    else void request.abort();
  });

  async function boot(path, lang, width, height, safeArea = {}) {
    await page.setViewport({ width, height, deviceScaleFactor: 1, isMobile: width <= 940, hasTouch: width <= 940 });
    await cdp.send("Emulation.setSafeAreaInsetsOverride", { insets: safeArea });
    await page.goto(`${base}/app`, { waitUntil: "domcontentloaded" });
    await page.evaluate((nextLang) => {
      localStorage.clear();
      localStorage.setItem("gr_lang", nextLang);
      localStorage.setItem("gr_ai", "0");
      localStorage.setItem("gr_rail", "0");
      localStorage.setItem(
        "gr_prefs",
        JSON.stringify({ theme: "light", paper: "cool", showTrace: true, stream: true, avatarStyle: "pixelArt", meAvatar: "openPeeps", mePhoto: "", meSeed: "", v: 2 })
      );
    }, lang);
    await page.goto(`${base}${path}`, { waitUntil: "networkidle0" });
  }

  async function seedDiscover() {
    await page.evaluate(() => {
      const at = new Date("2026-08-24T10:00:00+08:00").toISOString();
      localStorage.setItem("gr_workspace", JSON.stringify({
        v: 2,
        savedAt: at,
        touched: true,
        bullets: {},
        stories: [],
        opportunities: [{
          id: "opp-tencent",
          company: "腾讯",
          role: "AI 产品经理",
          stage: "sourced",
          updated: "刚刚",
          nextAction: { label: "", verb: "" },
          risk: { level: "low", label: "" },
        }],
        jobSearch: {
          resultContract: "verified-job-v3",
          at,
          terms: ["AI 产品经理", "游戏商业化"],
          taken: {},
          hits: [
            {
              id: "job-tencent",
              source: "cn",
              sourceLabel: "腾讯",
              company: "腾讯",
              role: "AI 产品经理",
              location: "深圳",
              remote: "产品",
              comp: "40–60k",
              url: "https://careers.example.com/tencent",
              tags: ["产品"],
              snippet: "",
              jd: "",
              lang: "zh",
              score: 82,
              why: "生成式 AI 与游戏平台经验匹配",
              gap: "无明确短板",
            },
            {
              id: "job-global",
              source: "ats",
              sourceLabel: "Greenhouse",
              company: "Example AI",
              role: "Senior AI Product Manager",
              location: "Singapore",
              remote: "Hybrid",
              comp: "S$180k",
              url: "https://careers.example.com/global",
              tags: [],
              snippet: "",
              jd: "",
              lang: "zh",
              score: 58,
              why: "平台产品与模型评估经验相关",
              gap: "需要确认跨时区协作安排",
            },
            {
              id: "job-openai",
              source: "ats",
              sourceLabel: "Greenhouse",
              company: "OpenAI",
              role: "Product Manager, Agents",
              location: "San Francisco",
              remote: "Hybrid",
              comp: "$220k–$280k",
              url: "https://careers.example.com/openai",
              tags: [],
              snippet: "",
              jd: "",
              lang: "en",
              score: 78,
              why: "Agent platform and evaluation experience align with the role",
              gap: "Confirm location requirements",
            },
          ],
        },
      }));
    });
    await page.reload({ waitUntil: "networkidle0" });
    await page.waitForSelector("[data-job-result]");
  }

  async function clickLocationOption(pane, label) {
    await page.waitForFunction(
      (paneClass, text) => [...document.querySelectorAll(`${paneClass} .job-location-option`)]
        .some((el) => el.textContent?.includes(text)),
      {},
      pane,
      label,
    );
    await page.evaluate((paneClass, text) => {
      const option = [...document.querySelectorAll(`${paneClass} .job-location-option`)]
        .find((el) => el.textContent?.includes(text));
      if (!(option instanceof HTMLElement)) throw new Error(`地点选项不存在：${text}`);
      option.click();
    }, pane, label);
  }

  async function pipelineMetrics() {
    await page.waitForSelector(".pcard .td-next-verb");
    return page.evaluate(() => {
      const verb = document.querySelector(".pcard .td-next-verb");
      const label = document.querySelector(".pcard .pcard-next-t");
      const header = document.querySelector(".pipe-head-actions");
      const primary = [...document.querySelectorAll(".pipe-head-actions > .btn")];
      const tools = document.querySelector(".ptbl-bar:not(.is-bulk)");
      const narrow = document.querySelector(".ptbl-narrow");
      const wide = document.querySelector(".ptbl-wide");
      const vStyle = verb ? getComputedStyle(verb) : null;
      const lStyle = label ? getComputedStyle(label) : null;
      const tStyle = tools ? getComputedStyle(tools) : null;
      return {
        bodyOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        narrowVisible: !!narrow && getComputedStyle(narrow).display !== "none",
        wideHidden: !!wide && getComputedStyle(wide).display === "none",
        verbWhiteSpace: vStyle?.whiteSpace,
        verbHeight: verb?.getBoundingClientRect().height ?? 0,
        labelClamp: lStyle?.webkitLineClamp,
        headerDisplay: header ? getComputedStyle(header).display : "",
        primaryHeights: primary.map((el) => el.getBoundingClientRect().height),
        toolsOverflow: tStyle?.overflowX,
        toolsWrap: tStyle?.flexWrap,
      };
    });
  }

  try {
    await boot("/app/pipeline", "zh", 390, 844);
    const zh = await pipelineMetrics();
    check(zh.bodyOverflow <= 1, "390px 管线页面没有整页横向溢出");
    check(zh.narrowVisible && zh.wideHidden, "390px 管线使用移动卡片而非压缩表格");
    check(zh.verbWhiteSpace === "nowrap" && zh.verbHeight <= 30, "中文动作标签保持一行且尺寸稳定");
    check(zh.labelClamp === "2", "下一步说明最多显示两行");
    check(zh.headerDisplay === "grid" && zh.primaryHeights.every((h) => h >= 44), "管线主操作在单行任务栏中达到 44px 触控高度");
    check(zh.toolsOverflow === "auto" && zh.toolsWrap === "nowrap", "查看、分组与筛选工具只在自身横向滚动");
    await page.screenshot({ path: "/tmp/greenroom-mobile-pipeline.png", fullPage: true });

    const navButton = '.topbar button[aria-label="打开导航"]';
    await page.waitForSelector(navButton);
    await page.click(navButton);
    await page.waitForSelector(".mnav");
    await page.waitForFunction(() => Math.abs(document.querySelector(".mnav")?.getBoundingClientRect().left ?? -999) <= 1);
    const mobileNav = await page.evaluate(() => ({
      role: document.querySelector(".mnav")?.getAttribute("role"),
      groups: [...document.querySelectorAll(".mnav-primary .mnav-group-label")].map((el) => el.textContent?.trim()),
      items: [...document.querySelectorAll(".mnav-primary .mnav-item")].map((el) => el.textContent?.trim()),
      settingsCount: [...document.querySelectorAll(".mnav-foot button")].filter((el) => el.textContent?.trim() === "设置").length,
      utilityTargets: [...document.querySelectorAll(".mnav-head .iconbtn, .mnav-account")].map((el) => {
        const rect = el.getBoundingClientRect();
        return { width: rect.width, height: rect.height };
      }),
      hasBottomTabs: !!document.querySelector(".mtabs"),
    }));
    check(mobileNav.role === "dialog" && mobileNav.groups.length === 0, "手机导航以标准抽屉连续呈现一级入口");
    check(mobileNav.items.join("|") === "助手|机会管线|找岗位|岗位地图|简历工作室|经历库|模拟面试|实时助手", "手机导航完整承载全部一级页面且顺序稳定");
    check(mobileNav.settingsCount === 1 && !mobileNav.hasBottomTabs, "手机只保留一个设置入口且不再渲染固定底栏");
    check(mobileNav.utilityTargets.every(({ width, height }) => width >= 44 && height >= 44), "手机导航的关闭与辅助入口均达到 44px 触控尺寸");
    await page.screenshot({ path: "/tmp/greenroom-mobile-navigation.png", fullPage: true });
    await page.click('.mnav-primary [data-nav-key="nav_command"]');
    await page.waitForFunction(() => location.pathname === "/app");
    await page.waitForSelector(".chat-composer");
    const assistant = await page.evaluate(() => {
      const rail = document.querySelector(".hw-sugs");
      const style = rail ? getComputedStyle(rail) : null;
      const menu = document.querySelector('.topbar button[aria-label="打开导航"]')?.getBoundingClientRect();
      const composer = document.querySelector(".chat-composer")?.getBoundingClientRect();
      return {
        panelCount: document.querySelectorAll(".aip").length,
        hasBottomTabs: !!document.querySelector(".mtabs"),
        menuSize: menu ? { width: menu.width, height: menu.height } : null,
        composerBottom: composer?.bottom ?? 0,
        railWrap: style?.flexWrap,
        railOverflow: style?.overflowX,
        suggestionCount: document.querySelectorAll(".hw-sug").length,
        suggestionHeights: [...document.querySelectorAll(".hw-sug")].map((el) => el.getBoundingClientRect().height),
      };
    });
    check(assistant.panelCount === 0 && !assistant.hasBottomTabs, "助手在手机上使用完整页面且不叠加桌面侧栏或固定底栏");
    check(!!assistant.menuSize && assistant.menuSize.width >= 44 && assistant.menuSize.height >= 44 && assistant.composerBottom <= 844, "顶部导航入口达到 44px 触控尺寸且底部输入区完整可见");
    check(assistant.railWrap === "nowrap" && assistant.railOverflow === "auto", "助手建议在单行轨道内横向浏览");
    check(assistant.suggestionCount >= 3 && assistant.suggestionHeights.every((h) => h >= 44), "快捷建议可发现且达到触控尺寸");
    await page.screenshot({ path: "/tmp/greenroom-mobile-assistant.png", fullPage: true });

    await page.click(".topbar-menu");
    await page.waitForSelector(".mnav");
    await page.waitForFunction(() => Math.abs(document.querySelector(".mnav")?.getBoundingClientRect().left ?? -999) <= 1);
    check(Math.abs(await page.$eval(".mnav", (el) => el.getBoundingClientRect().left)) <= 1, "手机对话记录随导航从左侧展开");
    await page.screenshot({ path: "/tmp/greenroom-thread-drawer.png", fullPage: true });
    await page.keyboard.press("Escape");
    await page.waitForSelector(".mnav", { hidden: true });
    await page.click(navButton);
    await page.waitForSelector(".mnav");
    await page.evaluate(() => {
      const item = [...document.querySelectorAll(".mnav-foot button")].find((el) => el.textContent?.trim() === "设置");
      if (item instanceof HTMLElement) item.click();
    });
    await page.waitForFunction(() => location.pathname === "/app/settings");
    await page.waitForSelector(".set-page-root");
    const settingsRoot = await page.evaluate(() => ({
      overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      hasTabs: !!document.querySelector(".mtabs"),
      hasTopbar: !!document.querySelector(".topbar"),
      rowHeights: [...document.querySelectorAll(".set-page-item")].map((el) => el.getBoundingClientRect().height),
      labels: [...document.querySelectorAll(".set-page-item-title")].map((el) => el.textContent?.trim()),
    }));
    check(settingsRoot.overflow <= 1 && !settingsRoot.hasTabs && !settingsRoot.hasTopbar, "设置首页独占手机内容区且没有横向溢出");
    check(settingsRoot.rowHeights.length === 7 && settingsRoot.rowHeights.every((height) => height >= 64), "七个设置任务按纵向列表排列并具备充足触控高度");
    check(settingsRoot.labels.includes("账号与同步") && settingsRoot.labels.includes("助手回答方式") && !settingsRoot.labels.includes("快捷键"), "手机设置按任务命名并降级桌面快捷键");
    await page.screenshot({ path: "/tmp/greenroom-settings-root-mobile.png", fullPage: true });

    await page.evaluate(() => {
      const item = [...document.querySelectorAll(".set-page-item")].find((el) => el.textContent?.includes("订阅与 Credits"));
      if (item instanceof HTMLElement) item.click();
    });
    await page.waitForFunction(() => location.pathname === "/app/settings/plan");
    await page.waitForSelector(".set-plan-card");
    await page.$eval(".set-plan-card:last-child", (el) => el.scrollIntoView({ block: "center" }));
    await page.waitForFunction(() => [...document.querySelectorAll(".set-plan-grid img")].every((img) => img.complete && img.naturalWidth > 0));
    const planScreen = await page.evaluate(() => {
      const cards = [...document.querySelectorAll(".set-plan-card")];
      const selected = document.querySelector('.set-plan-card[aria-pressed="true"]');
      return {
        overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        cardCount: cards.length,
        heights: cards.map((card) => card.getBoundingClientRect().height),
        widths: cards.map((card) => card.getBoundingClientRect().width),
        imageSizes: [...document.querySelectorAll(".set-plan-grid img")].map((img) => [img.naturalWidth, img.naturalHeight]),
        selectedName: selected?.querySelector(".set-plan-card-name")?.textContent?.trim(),
        summaryName: document.querySelector(".set-plan-selection h3")?.textContent?.trim(),
        ctaHeight: document.querySelector(".set-plan-selection .btn")?.getBoundingClientRect().height ?? 0,
        docTitle: document.title,
      };
    });
    check(planScreen.overflow <= 1 && planScreen.cardCount === 3, "手机方案页完整展示三种等尺寸方案且没有横向溢出");
    check(planScreen.heights.every((height) => Math.abs(height - planScreen.heights[0]) <= 1) && planScreen.widths.every((width) => Math.abs(width - planScreen.widths[0]) <= 1), "手机三张方案卡保持完全一致的几何尺寸");
    check(planScreen.imageSizes.every(([width, height]) => width === 1200 && height === 800), "三张产品绿色素材使用统一 3:2 规格");
    check(planScreen.selectedName === "校招季通行证" && planScreen.summaryName === "校招季通行证", "推荐方案默认选中并同步更新方案摘要");
    check(planScreen.ctaHeight >= 44, "完整计价入口达到手机触控尺寸");
    check(planScreen.docTitle === "订阅与 Credits · greenroom", "中文方案页标签标题准确");
    await page.click(".set-plan-card:first-child");
    const planChanged = await page.evaluate(() => ({
      selected: document.querySelector('.set-plan-card[aria-pressed="true"] .set-plan-card-name')?.textContent?.trim(),
      summary: document.querySelector(".set-plan-selection h3")?.textContent?.trim(),
      selectedTone: getComputedStyle(document.querySelector('.set-plan-card[aria-pressed="true"]')).backgroundColor,
      unselectedTone: getComputedStyle(document.querySelector('.set-plan-card[aria-pressed="false"]')).backgroundColor,
    }));
    check(planChanged.selected === "连续包月" && planChanged.summary === "连续包月" && planChanged.selectedTone !== planChanged.unselectedTone, "点击方案后选中态与摘要同步切换且以颜色和状态共同表达");
    await page.$eval(".shell-surface", (el) => { el.scrollTop = 0; });
    await new Promise((resolve) => setTimeout(resolve, 300));
    await page.screenshot({ path: "/tmp/greenroom-settings-plan-mobile.png", fullPage: true });
    await page.click(".set-page-back");
    await page.waitForFunction(() => location.pathname === "/app/settings");

    await page.evaluate(() => {
      const item = [...document.querySelectorAll(".set-page-item")].find((el) => el.textContent?.includes("外观与语言"));
      if (item instanceof HTMLElement) item.click();
    });
    await page.waitForFunction(() => location.pathname === "/app/settings/appearance");
    await page.waitForSelector(".set-page-detail");
    check((await page.$(".set-nav")) === null, "手机设置详情不再渲染横向分区栏");
    check((await page.$eval(".set-page-title", (el) => el.textContent?.trim())) === "外观与语言", "设置详情页只保留一个清晰标题");
    await page.screenshot({ path: "/tmp/greenroom-settings-appearance-mobile.png", fullPage: true });
    await page.click(".set-page-back");
    await page.waitForFunction(() => location.pathname === "/app/settings");
    await page.click(".set-page-back");
    await page.waitForFunction(() => location.pathname === "/app");
    await page.waitForSelector(".chat-composer");

    await page.focus(".chat-composer textarea");
    check((await page.$(".mtabs")) === null && (await page.$(".mnav")) === null, "文字输入时没有固定底栏或展开的导航遮挡输入区");

    await boot("/app/pipeline", "en", 390, 844);
    const en = await pipelineMetrics();
    check(en.verbWhiteSpace === "nowrap" && en.verbHeight <= 30, "英文 Prepare 等动作标签也不拆行");
    await page.click('.topbar button[aria-label="Open navigation"]');
    await page.waitForSelector(".mnav");
    check((await page.$eval('.mnav-primary [data-nav-key="nav_command"]', (el) => el.textContent?.trim())) === "Assistant", "英文手机导航使用准确的助手名称");
    await page.click('.mnav-primary [data-nav-key="nav_command"]');
    await page.waitForFunction(() => location.pathname === "/app");

    await boot("/app/pipeline", "zh", 667, 375);
    await page.click('.topbar button[aria-label="打开导航"]');
    await page.waitForSelector(".mnav");
    await page.click('.mnav-primary [data-nav-key="nav_command"]');
    await page.waitForFunction(() => location.pathname === "/app");
    await page.waitForSelector(".chat-composer");
    const landscape = await page.evaluate(() => {
      const composer = document.querySelector(".chat-composer")?.getBoundingClientRect();
      return { visible: !!composer && composer.width > 0 && composer.height > 0, inViewport: !!composer && composer.bottom <= innerHeight + 1 };
    });
    check(landscape.visible && landscape.inViewport, "667×375 手机横屏下输入框完整可见且不被导航遮挡");

    await boot("/app/pipeline", "zh", 768, 1024);
    const tablet = await page.evaluate(() => {
      const rail = document.querySelector(".rail");
      return {
        railWidth: rail?.getBoundingClientRect().width ?? 0,
        railDisplay: rail ? getComputedStyle(rail).display : "none",
        hasMobileNavTrigger: !!document.querySelector('.topbar button[aria-label="打开导航"]'),
      };
    });
    check(tablet.railDisplay !== "none" && tablet.railWidth >= 55 && tablet.railWidth <= 57, "768px 平板使用紧凑侧栏");
    check(!tablet.hasMobileNavTrigger, "平板不重复显示手机导航抽屉入口");
    await page.screenshot({ path: "/tmp/greenroom-tablet-pipeline.png", fullPage: true });

    await boot("/app", "zh", 390, 844);
    await page.click(".cmdk");
    await page.waitForSelector(".cmd");
    await page.waitForFunction(() => [...document.querySelectorAll(".cmd-group img")].every((img) => img.complete));
    const commandResults = await page.evaluate(() => {
      const group = [...document.querySelectorAll(".cmd-group")].find((el) => el.querySelector(".cmd-group-h")?.textContent?.trim() === "机会管线");
      const rows = group ? [...group.querySelectorAll(".cmd-item")] : [];
      return {
        count: rows.length,
        logos: rows.filter((row) => !!row.querySelector(".mark-chip.is-logo img")).length,
        marks: rows.map((row) => {
          const rect = row.querySelector(".mark-chip")?.getBoundingClientRect();
          return rect ? { width: rect.width, height: rect.height } : null;
        }),
        heights: rows.map((row) => row.getBoundingClientRect().height),
        copiesFit: rows.every((row) => {
          const copy = row.querySelector(".cmd-item-copy");
          return !!copy && copy.scrollWidth <= copy.clientWidth + 1;
        }),
        hints: rows.map((row) => row.querySelector(".cmd-item-hint")?.textContent?.trim()),
        overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      };
    });
    check(commandResults.count >= 5 && commandResults.logos >= 4, "手机全局搜索中的机会结果显示真实公司图标");
    check(commandResults.marks.every((mark) => !!mark && mark.width === 26 && mark.height === 26), "公司图标保持统一 26px 尺寸");
    check(commandResults.heights.every((height) => height >= 52) && commandResults.copiesFit && commandResults.overflow <= 1, "公司、职位与匹配分数在窄屏下分层排布且没有文字溢出");
    check(commandResults.hints.every((hint) => /^匹配 \d+$/.test(hint || "")), "匹配分数稳定保留在独立尾列");
    await page.evaluate(() => {
      const group = [...document.querySelectorAll(".cmd-group")].find((el) => el.querySelector(".cmd-group-h")?.textContent?.trim() === "机会管线");
      group?.scrollIntoView({ block: "start" });
    });
    await page.screenshot({ path: "/tmp/greenroom-command-palette-mobile.png", fullPage: true });
    await page.keyboard.press("Escape");

    await boot("/app/opportunity/databricks-mosaic-pm", "zh", 390, 844);
    await page.waitForSelector(".topbar-back");
    await page.click('.topbar button[aria-label="打开导航"]');
    await page.waitForSelector(".mnav-context");
    const contextNav = await page.evaluate(() => ({
      label: document.querySelector(".mnav-context .mnav-group-label")?.textContent?.trim(),
      items: [...document.querySelectorAll(".mnav-context .mnav-item")].map((el) => el.textContent?.trim()),
    }));
    check(contextNav.label === "当前机会" && contextNav.items.length === 7 && contextNav.items.includes("面试") && contextNav.items.includes("复盘"), "机会详情抽屉完整提供返回与六个情境二级页面");
    await page.keyboard.press("Escape");
    await page.waitForSelector(".mnav", { hidden: true });
    await page.click(".topbar-back");
    await page.waitForFunction(() => location.pathname === "/app/pipeline");

    await boot("/app/settings/plan", "zh", 1440, 900);
    await page.waitForFunction(() => [...document.querySelectorAll(".set-plan-grid img")].every((img) => img.complete && img.naturalWidth > 0));
    const planDesktop = await page.evaluate(() => {
      const cards = [...document.querySelectorAll(".set-plan-card")].map((el) => el.getBoundingClientRect());
      return {
        overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        cardCount: cards.length,
        sameRow: cards.length === 3 && cards.every((card) => Math.abs(card.top - cards[0].top) <= 1),
        sameSize: cards.length === 3 && cards.every((card) => Math.abs(card.width - cards[0].width) <= 1 && Math.abs(card.height - cards[0].height) <= 1),
        selectedCount: document.querySelectorAll('.set-plan-card[aria-pressed="true"]').length,
        summaryVisible: (document.querySelector(".set-plan-selection")?.getBoundingClientRect().height ?? 0) >= 100,
      };
    });
    check(planDesktop.overflow <= 1, "桌面方案页没有整页横向溢出");
    check(planDesktop.cardCount === 3 && planDesktop.sameRow && planDesktop.sameSize, "桌面三种方案在同一行使用完全一致的卡片尺寸");
    check(planDesktop.selectedCount === 1 && planDesktop.summaryVisible, "桌面方案选择保持单一选中项并联动独立摘要");
    await page.screenshot({ path: "/tmp/greenroom-settings-plan-desktop.png", fullPage: true });

    await boot("/app/settings/plan", "en", 390, 844);
    await page.waitForFunction(() => [...document.querySelectorAll(".set-plan-grid img")].every((img) => img.complete && img.naturalWidth > 0));
    const planEnglish = await page.evaluate(() => ({
      title: document.querySelector('.set-plan-card[aria-pressed="true"] .set-plan-card-name')?.textContent?.trim(),
      cta: document.querySelector(".set-plan-selection .btn")?.textContent?.trim(),
      overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      docTitle: document.title,
    }));
    check(planEnglish.title === "Graduate Recruitment Season Pass" && planEnglish.cta === "View full pricing" && planEnglish.overflow <= 1, "英文方案页使用规范文案且没有横向溢出");
    check(planEnglish.docTitle === "Plan & credits · greenroom", "英文方案页标签标题准确");
    await page.evaluate(() => {
      const prefs = JSON.parse(localStorage.getItem("gr_prefs") || "{}");
      localStorage.setItem("gr_prefs", JSON.stringify({ ...prefs, theme: "dark" }));
    });
    await page.reload({ waitUntil: "networkidle0" });
    const planDark = await page.evaluate(() => {
      const selected = document.querySelector('.set-plan-card[aria-pressed="true"]');
      const unselected = document.querySelector('.set-plan-card[aria-pressed="false"]');
      return {
        theme: document.documentElement.dataset.theme,
        selectedTone: selected ? getComputedStyle(selected).backgroundColor : "",
        unselectedTone: unselected ? getComputedStyle(unselected).backgroundColor : "",
      };
    });
    check(planDark.theme === "dark" && planDark.selectedTone !== planDark.unselectedTone, "深色主题下方案页保留清晰且稳定的选中状态");
    await page.screenshot({ path: "/tmp/greenroom-settings-plan-en-dark.png", fullPage: true });

    await boot("/app/discover", "zh", 1440, 900);
    await seedDiscover();
    const discoverDesktop = await page.evaluate(() => {
      const first = document.querySelector("[data-job-result]");
      const actions = first?.querySelector(".disc-save")?.getAttribute("aria-label") ?? "";
      return {
        overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        usesOpportunityPattern: !!first?.matches(".ls-opp") && !!first?.querySelector(".mark-chip")
          && !!first?.querySelector(".ls-opp-copy") && !!first?.querySelector(".fit"),
        actions,
        hasRange: !!document.querySelector('.disc-bar input[type="range"]'),
        hasFalseTag: !!first?.querySelector(".disc-meta .tag"),
        hasEmptyGap: (first?.textContent ?? "").includes("无明确短板"),
      };
    });
    check(discoverDesktop.overflow <= 1, "桌面找岗位页面没有整页横向溢出");
    check(discoverDesktop.usesOpportunityPattern, "岗位结果复用模拟面试与机会管线的公司、职位和匹配判断骨架");
    check(discoverDesktop.actions.includes("查看机会") && !discoverDesktop.actions.includes("开始申请"), "已保存岗位只显示查看机会，不再重复申请");
    check(!discoverDesktop.hasRange, "结果工具栏不再使用无刻度滑杆");
    check(!discoverDesktop.hasFalseTag && !discoverDesktop.hasEmptyGap, "非工作方式字段与空短板不再伪装成标签或警告");
    await page.screenshot({ path: "/tmp/greenroom-discover-desktop.png", fullPage: true });

    await boot("/app/discover", "zh", 1280, 720);
    await page.click(".disc-location-trigger");
    await page.waitForSelector(".job-location-popover");
    await page.type(".is-country .job-location-search input", "中国");
    await clickLocationOption(".is-country", "中国大陆");
    await clickLocationOption(".is-region", "广东省");
    await clickLocationOption(".is-city", "深圳市");
    const locationDesktop = await page.evaluate(() => {
      const popover = document.querySelector(".job-location-popover")?.getBoundingClientRect();
      const panes = [...document.querySelectorAll(".job-location-pane")]
        .map((el) => getComputedStyle(el).display !== "none");
      const option = document.querySelector(".job-location-option")?.getBoundingClientRect();
      const search = document.querySelector(".job-location-search")?.getBoundingClientRect();
      return {
        bottom: popover?.bottom ?? Infinity,
        viewport: innerHeight,
        panes,
        optionHeight: option?.height ?? 0,
        searchHeight: search?.height ?? 0,
        path: document.querySelector(".job-location-current strong")?.textContent?.trim() ?? "",
      };
    });
    check(locationDesktop.bottom <= locationDesktop.viewport - 12, "1280×720 地点目录的底部操作始终留在可见区");
    check(locationDesktop.panes.every(Boolean) && locationDesktop.optionHeight >= 44 && locationDesktop.searchHeight >= 40, "桌面地点目录三列完整且选项与搜索区达到规范高度");
    check(locationDesktop.path.includes("中国大陆 / 广东省 / 深圳市"), "选中城市后保留国家、省份与城市的完整路径");
    await page.screenshot({ path: "/tmp/greenroom-discover-location-desktop.png", fullPage: true });
    await page.click(".job-location-actions .btn-primary");
    check((await page.$eval(".disc-location-trigger", (el) => el.textContent?.trim()))?.includes("深圳市"), "完成后地点立即回写筛选器");

    await boot("/app/discover", "zh", 390, 844);
    await seedDiscover();
    const discoverPhone = await page.evaluate(() => ({
      overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      hasFilterTrigger: !!document.querySelector(".disc-filter-trigger"),
      actionHeight: document.querySelector(".disc-result-actions")?.getBoundingClientRect().height ?? 0,
    }));
    check(discoverPhone.overflow <= 1 && discoverPhone.hasFilterTrigger, "390px 找岗位页面无横向溢出且筛选入口清晰");
    check(discoverPhone.actionHeight >= 32, "手机岗位行动区保留可读、可触达的独立层级");
    await page.click(".disc-filter-trigger");
    await page.waitForSelector(".disc-filter-sheet");
    await page.waitForFunction(() => Math.abs((document.querySelector(".disc-filter-sheet")?.getBoundingClientRect().bottom ?? 0) - window.innerHeight) <= 1);
    const filterSheet = await page.$eval(".disc-filter-sheet", (el) => {
      const rect = el.getBoundingClientRect();
      return { bottom: rect.bottom, width: rect.width, role: el.getAttribute("role") };
    });
    check(filterSheet.role === "dialog" && Math.abs(filterSheet.bottom - 844) <= 1 && filterSheet.width === 390, "手机筛选使用全宽、吸底且可聚焦的标准面板");
    await page.click(".disc-filter-sheet .disc-location-trigger");
    await page.waitForSelector(".job-location-sheet");
    await page.type(".job-location-sheet .is-country .job-location-search input", "中国");
    await clickLocationOption(".job-location-sheet .is-country", "中国大陆");
    await clickLocationOption(".job-location-sheet .is-region", "广东省");
    await clickLocationOption(".job-location-sheet .is-city", "深圳市");
    const mobileLocation = await page.evaluate(() => {
      const sheet = document.querySelector(".job-location-sheet")?.getBoundingClientRect();
      const footer = document.querySelector(".job-location-sheet .job-location-footer")?.getBoundingClientRect();
      const visiblePanes = [...document.querySelectorAll(".job-location-sheet .job-location-pane")]
        .filter((el) => getComputedStyle(el).display !== "none").length;
      const option = document.querySelector(".job-location-sheet .is-city .job-location-option")?.getBoundingClientRect();
      return {
        width: sheet?.width ?? 0,
        bottom: sheet?.bottom ?? 0,
        footerBottom: footer?.bottom ?? Infinity,
        visiblePanes,
        optionHeight: option?.height ?? 0,
      };
    });
    check(mobileLocation.width === 390 && Math.abs(mobileLocation.bottom - 844) <= 1, "390×844 地点目录使用全宽吸底面板");
    check(mobileLocation.visiblePanes === 1 && mobileLocation.optionHeight >= 48 && mobileLocation.footerBottom <= 844, "手机地点目录按层级单列前进，触控高度和完成操作均可达");
    await page.screenshot({ path: "/tmp/greenroom-discover-location-mobile.png", fullPage: true });
    await page.click(".job-location-sheet .job-location-actions .btn-primary");
    await page.waitForSelector(".job-location-sheet", { hidden: true });
    check((await page.$eval(".disc-filter-sheet .disc-location-trigger", (el) => el.textContent?.trim()))?.includes("深圳市"), "手机地点完成后返回筛选面板并保留选择");
    await page.screenshot({ path: "/tmp/greenroom-discover-filter-sheet.png", fullPage: true });
    await page.keyboard.press("Escape");
    await page.waitForSelector(".disc-filter-sheet", { hidden: true });
    await page.screenshot({ path: "/tmp/greenroom-discover-mobile.png", fullPage: true });

    await boot("/app/discover", "zh", 768, 1024);
    await page.click(".disc-location-trigger");
    await page.waitForSelector(".job-location-popover");
    const tabletLocation = await page.$eval(".job-location-popover", (el) => {
      const rect = el.getBoundingClientRect();
      return { left: rect.left, right: rect.right, bottom: rect.bottom, viewportWidth: innerWidth, viewportHeight: innerHeight };
    });
    check(tabletLocation.left >= 64 && tabletLocation.right <= tabletLocation.viewportWidth - 16 && tabletLocation.bottom <= tabletLocation.viewportHeight - 16, "768×1024 平板地点目录避开侧栏且保留安全边距");
    await page.screenshot({ path: "/tmp/greenroom-discover-location-tablet.png", fullPage: true });

    await boot("/app/atlas", "zh", 390, 844);
    await page.waitForSelector(".axp-search input");
    await page.waitForSelector(".axp-rc");
    const atlasCatalog = await page.evaluate(() => {
      const search = document.querySelector(".axp-search");
      const segments = [...document.querySelectorAll(".axp-context-controls.is-bottom .axp-viewtoggle .seg-item")];
      const rows = [...document.querySelectorAll(".axp-rc")].slice(0, 8);
      const searchRect = search?.getBoundingClientRect();
      return {
        overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        searchWidth: searchRect?.width ?? 0,
        searchHeight: searchRect?.height ?? 0,
        segmentTops: segments.map((el) => Math.round(el.getBoundingClientRect().top)),
        rowHeights: rows.map((el) => el.getBoundingClientRect().height),
        roleGridDisplay: getComputedStyle(document.querySelector(".axp-rolegrid")).display,
      };
    });
    check(atlasCatalog.overflow <= 1 && atlasCatalog.searchWidth >= 340 && atlasCatalog.searchHeight >= 44, "390px 岗位地图无横向溢出且搜索入口占满可用宽度");
    check(atlasCatalog.segmentTops.length === 2 && atlasCatalog.segmentTops[0] === atlasCatalog.segmentTops[1], "目录与运转图保持在同一行的标准分段控件中");
    check(atlasCatalog.roleGridDisplay === "flex" && atlasCatalog.rowHeights.every((h) => h >= 68), "手机岗位目录使用单列触控行且每行不低于 68px");
    await page.type(".axp-search input", "AI 产品经理");
    await page.waitForSelector(".axp-qline");
    const atlasSearch = await page.evaluate(() => ({
      value: document.querySelector(".axp-search input")?.value,
      results: document.querySelectorAll(".axp-rolegrid .axp-rc").length,
      line: document.querySelector(".axp-qline")?.textContent ?? "",
    }));
    check(atlasSearch.value === "AI 产品经理" && atlasSearch.results > 0 && atlasSearch.line.includes("AI 产品经理"), "手机可直接跨行业搜索岗位并得到可见结果");
    await page.click(".axp-search-clear");
    await page.click(".axp-context-controls.is-bottom .axp-viewtoggle .seg-item:nth-child(2)");
    await page.waitForSelector(".mv-outer .mv-node");
    await new Promise((resolve) => setTimeout(resolve, 240));
    const atlasFlowPhone = await page.evaluate(() => ({
      overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      hasCanvas: !!document.querySelector(".mv-scroll .mv-board"),
      hasIndex: !!document.querySelector(".axp-flow-mobile"),
      nodes: document.querySelectorAll(".mv-node").length,
      nodeHeights: [...document.querySelectorAll(".mv-node")].slice(0, 8).map((el) => el.getBoundingClientRect().height),
      controlHeights: [...document.querySelectorAll(".mv-zbtn")].map((el) => el.getBoundingClientRect().height),
      mapHeight: document.querySelector(".mv-scroll")?.getBoundingClientRect().height ?? 0,
      mapTop: document.querySelector(".mv-scroll")?.getBoundingClientRect().top ?? 999,
      touchAction: getComputedStyle(document.querySelector(".mv-scroll")).touchAction,
      hasMinimap: !!document.querySelector(".mv-minimap"),
      furnitureOverlap: (() => {
        const minimap = document.querySelector(".mv-minimap")?.getBoundingClientRect();
        const controls = document.querySelector(".mv-zoom")?.getBoundingClientRect();
        if (!minimap || !controls) return 0;
        return Math.max(0, Math.min(minimap.right, controls.right) - Math.max(minimap.left, controls.left))
          * Math.max(0, Math.min(minimap.bottom, controls.bottom) - Math.max(minimap.top, controls.top));
      })(),
      gestureHintDisplay: getComputedStyle(document.querySelector(".mv-touch-hint")).display,
      headerHeight: document.querySelector(".axp-flow-head")?.getBoundingClientRect().height ?? 999,
      bottomEdge: document.querySelector(".axp-context-controls.is-bottom")?.getBoundingClientRect().bottom ?? 0,
      bottomControlTops: [...document.querySelectorAll(".axp-context-controls.is-bottom > *")]
        .map((el) => Math.round(el.getBoundingClientRect().top)),
      bottomControlHeights: [...document.querySelectorAll(".axp-context-controls.is-bottom .axp-indpick, .axp-context-controls.is-bottom .seg")]
        .map((el) => el.getBoundingClientRect().height),
      defaultComposition: (() => {
        const viewport = document.querySelector(".mv-scroll")?.getBoundingClientRect();
        const nodes = [...document.querySelectorAll(".mv-node")].map((node) => node.getBoundingClientRect());
        if (!viewport || !nodes.length) return null;
        const bounds = {
          left: Math.min(...nodes.map((node) => node.left)),
          right: Math.max(...nodes.map((node) => node.right)),
          top: Math.min(...nodes.map((node) => node.top)),
          bottom: Math.max(...nodes.map((node) => node.bottom)),
        };
        return {
          allHorizontallyVisible: bounds.left >= viewport.left - 1 && bounds.right <= viewport.right + 1,
          centreDeltaX: Math.abs((bounds.left + bounds.right) / 2 - (viewport.left + viewport.right) / 2),
          centreDeltaY: Math.abs((bounds.top + bounds.bottom) / 2 - (viewport.top + viewport.bottom) / 2),
        };
      })(),
      boardWidth: document.querySelector(".mv-sizer")?.getBoundingClientRect().width ?? 0,
      ring: (() => {
        const rect = document.querySelector(".mv-ring")?.getBoundingClientRect();
        return rect ? { width: rect.width, height: rect.height } : null;
      })(),
    }));
    check(atlasFlowPhone.overflow <= 1 && atlasFlowPhone.hasCanvas && !atlasFlowPhone.hasIndex && atlasFlowPhone.nodes === 8, "手机完整保留八岗位运转图，不降级为岗位索引");
    check(atlasFlowPhone.nodeHeights.every((h) => h >= 44) && atlasFlowPhone.controlHeights.length === 4 && atlasFlowPhone.controlHeights.every((h) => h >= 44), "手机岗位节点与四项地图控制均达到 44px 触控尺寸");
    check(atlasFlowPhone.furnitureOverlap === 0, "手机小地图与四项地图控制位于同一底部工具区且互不遮挡");
    check(
      atlasFlowPhone.mapHeight >= 600
        && atlasFlowPhone.mapTop <= 90
        && atlasFlowPhone.headerHeight <= 24
        && atlasFlowPhone.touchAction === "none"
        && atlasFlowPhone.hasMinimap
        && atlasFlowPhone.gestureHintDisplay === "none",
      "手机首屏以运转图为第一层级：状态行紧凑、画布不少于 600px，且不再常驻手势胶囊",
    );
    check(
      atlasFlowPhone.bottomEdge === 844
        && new Set(atlasFlowPhone.bottomControlTops).size === 1
        && atlasFlowPhone.bottomControlHeights.every((h) => h >= 44),
      "行业、子行业与视图切换共用底部单行栏并贴合视口底边",
    );
    check(
      atlasFlowPhone.defaultComposition?.allHorizontallyVisible
        && atlasFlowPhone.defaultComposition.centreDeltaX <= 2
        && atlasFlowPhone.defaultComposition.centreDeltaY <= 24,
      "默认相机完整容纳八个岗位，并把运转图视觉重心置于首屏中心",
    );
    check(!!atlasFlowPhone.ring && atlasFlowPhone.ring.height > atlasFlowPhone.ring.width * 1.7, "手机竖屏将飞轮重排为纵向椭圆并保持岗位文字正向");

    await page.click('.mv-zbtn[aria-label="完整显示地图"]');
    await page.waitForFunction(
      (width) => {
        const button = document.querySelector('.mv-zbtn[aria-label="恢复默认视图"]');
        const fitted = document.querySelector(".mv-sizer")?.getBoundingClientRect().width ?? width;
        return !!button && fitted < width * 0.95;
      },
      {},
      atlasFlowPhone.boardWidth,
    );
    const fitted = await page.evaluate(() => ({
      width: document.querySelector(".mv-sizer")?.getBoundingClientRect().width ?? 0,
      height: document.querySelector(".mv-sizer")?.getBoundingClientRect().height ?? 0,
      viewportHeight: document.querySelector(".mv-scroll")?.getBoundingClientRect().height ?? 0,
    }));
    await page.click('.mv-zbtn[aria-label="恢复默认视图"]');
    await page.waitForFunction((width) => (document.querySelector(".mv-sizer")?.getBoundingClientRect().width ?? 0) > width * 1.05, {}, fitted.width);
    check(
      fitted.width < atlasFlowPhone.boardWidth * 0.95
        && fitted.height <= fitted.viewportHeight + 1,
      "完整显示地图与恢复默认视图在完整概览和可读尺度之间明确切换",
    );

    const atlasTouch = await page.evaluate(async () => {
      const el = document.querySelector(".mv-scroll");
      if (!(el instanceof HTMLElement)) return { pan: 0, pinch: 1 };
      const rect = el.getBoundingClientRect();
      const fire = (type, pointerId, x, y, isPrimary = false) => el.dispatchEvent(new PointerEvent(type, {
        bubbles: true,
        cancelable: true,
        pointerId,
        pointerType: "touch",
        isPrimary,
        clientX: x,
        clientY: y,
        buttons: type === "pointerup" ? 0 : 1,
      }));
      const x = rect.left + rect.width * 0.54;
      const y = rect.top + rect.height * 0.48;
      /* The authored opening camera now contains the complete role map, so a
         pan at the initial scale may legitimately have no scroll range. Zoom
         first, then verify that a one-finger drag moves the enlarged canvas. */
      const beforePinch = document.querySelector(".mv-sizer")?.getBoundingClientRect().width ?? 1;
      fire("pointerdown", 51, rect.left + 110, y, true);
      fire("pointerdown", 52, rect.left + 220, y, false);
      fire("pointermove", 52, rect.left + 288, y, false);
      fire("pointerup", 52, rect.left + 288, y, false);
      fire("pointerup", 51, rect.left + 110, y, true);
      await new Promise((resolve) => setTimeout(resolve, 120));
      const afterPinch = document.querySelector(".mv-sizer")?.getBoundingClientRect().width ?? beforePinch;
      const startLeft = el.scrollLeft;
      const startTop = el.scrollTop;
      fire("pointerdown", 41, x, y, true);
      fire("pointermove", 41, x - 72, y - 72, true);
      fire("pointerup", 41, x - 72, y - 72, true);
      await new Promise((resolve) => setTimeout(resolve, 80));
      const afterPan = el.scrollLeft;
      const afterPanTop = el.scrollTop;
      return { pan: Math.max(Math.abs(afterPan - startLeft), Math.abs(afterPanTop - startTop)), pinch: afterPinch / beforePinch };
    });
    check(Math.abs(atlasTouch.pan) >= 30 && atlasTouch.pinch >= 1.25, "单指拖动与双指缩放真实改变地图视口");

    await page.click('.mv-zbtn[aria-label="全屏查看"]');
    await page.waitForSelector(".mv-outer.is-fs .mv-fsbar");
    const atlasFullscreen = await page.evaluate(() => {
      const outer = document.querySelector(".mv-outer.is-fs")?.getBoundingClientRect();
      const exit = document.querySelector(".mv-fs-exit")?.getBoundingClientRect();
      return {
        outer: outer ? { left: outer.left, top: outer.top, right: outer.right, bottom: outer.bottom } : null,
        exitHeight: exit?.height ?? 0,
        title: document.querySelector(".mv-fsbar-title")?.textContent?.trim(),
      };
    });
    check(
      !!atlasFullscreen.outer
        && atlasFullscreen.outer.left === 0
        && atlasFullscreen.outer.top === 0
        && atlasFullscreen.outer.right === 390
        && atlasFullscreen.outer.bottom === 844
        && atlasFullscreen.exitHeight >= 44
        && atlasFullscreen.title?.includes("互联网 / IT"),
      "全屏模式完整接管手机视口并保留行业上下文与明确退出入口",
    );
    await page.screenshot({ path: "/tmp/greenroom-atlas-fullscreen-mobile.png", fullPage: true });
    await page.click(".mv-fs-exit");
    await page.waitForSelector(".mv-outer.is-fs", { hidden: true });
    await page.screenshot({ path: "/tmp/greenroom-atlas-mobile.png", fullPage: true });

    await page.$eval(".mv-node", (el) => el.click());
    await page.waitForSelector(".rightrail.is-open .atlas-rail");
    const atlasRoleDetail = await page.evaluate(() => ({
      overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      railOpen: !!document.querySelector(".rightrail.is-open .atlas-rail"),
      backHeight: document.querySelector(".rightrail.is-open .rr-back")?.getBoundingClientRect().height ?? 0,
      backgroundHidden: document.querySelector(".rightrail")?.getAttribute("aria-hidden"),
    }));
    check(
      atlasRoleDetail.overflow <= 1
        && atlasRoleDetail.railOpen
        && atlasRoleDetail.backHeight >= 44
        && atlasRoleDetail.backgroundHidden === "false",
      "手机点击岗位后以可返回的完整详情页承接，不丢失岗位上下文",
    );
    await page.click(".rightrail.is-open .rr-back");
    await page.waitForSelector(".rightrail.is-open", { hidden: true });

    // Start high-density topology checks from a clean atlas view. This avoids
    // coupling the picker assertions to the detail drawer's focus restoration.
    await boot("/app/atlas", "zh", 390, 844);
    await page.waitForSelector(".axp-context-controls.is-bottom .axp-viewtoggle .seg-item:nth-child(2)");
    await page.click(".axp-context-controls.is-bottom .axp-viewtoggle .seg-item:nth-child(2)");
    await page.waitForSelector(".mv-outer .mv-node");
    const denseFlywheels = [
      { option: 2, label: "电商", seats: 13, shot: "/tmp/greenroom-atlas-ecommerce-vertical-mobile.png" },
      { option: 3, label: "社交内容", seats: 12 },
      { option: 6, label: "企业服务 / SaaS", seats: 13 },
    ];
    for (const track of denseFlywheels) {
      await page.click(".axp-context-controls.is-bottom .axp-subpick");
      await page.waitForSelector(".axp-subpanel");
      await page.click(`.axp-subpanel .axp-indopt:nth-child(${track.option})`);
      await page.waitForFunction(
        (label, seats) =>
          document.querySelector(".axp-context-controls.is-bottom .axp-subpick .axp-indpick-n")?.textContent?.trim() === label
          && document.querySelectorAll(".mv-node").length === seats,
        {},
        track.label,
        track.seats,
      );
      await new Promise((resolve) => setTimeout(resolve, 160));
      const geometry = await page.evaluate(() => {
        const nodeElements = [...document.querySelectorAll(".mv-node")];
        const nodes = nodeElements.map((node) => {
          const rect = node.getBoundingClientRect();
          return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom, width: rect.width, height: rect.height };
        });
        const overlaps = nodes.flatMap((a, i) => nodes.slice(i + 1).filter((b) =>
          Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1
          && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1
        )).length;
        const ring = document.querySelector(".mv-ring")?.getBoundingClientRect();
        const viewport = document.querySelector(".mv-scroll")?.getBoundingClientRect();
        const controls = document.querySelector(".mv-zoom")?.getBoundingClientRect();
        const hint = document.querySelector(".mv-touch-hint")?.getBoundingClientRect();
        const controlHintOverlap = controls && hint
          ? Math.max(0, Math.min(controls.right, hint.right) - Math.max(controls.left, hint.left))
            * Math.max(0, Math.min(controls.bottom, hint.bottom) - Math.max(controls.top, hint.top))
          : 0;
        const boxes = (selector, type) => [...document.querySelectorAll(selector)].map((element) => ({
          type,
          text: element.textContent?.trim() ?? "",
          rect: element.getBoundingClientRect(),
        }));
        const intersect = (a, b) => (
          Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left))
          * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top))
        );
        const nodesAndSlots = [
          ...boxes(".mv-node", "node"),
          ...boxes(".mv-slot-l", "slot"),
          ...boxes(".mv-axle-cap, .mv-axle-t", "axle"),
        ];
        const internalOverlaps = nodesAndSlots.flatMap((a, index) => nodesAndSlots.slice(index + 1).filter((b) => (
          !(a.type === "node" && b.type === "node")
          && !(a.type === "axle" && b.type === "axle")
          && intersect(a.rect, b.rect) > 4
        ))).length;
        const clippedNames = nodeElements.filter((node) => {
          const name = node.querySelector(".mv-node-name");
          return name && (name.scrollHeight > name.clientHeight + 1 || name.scrollWidth > name.clientWidth + 1);
        }).length;
        return {
          count: nodes.length,
          minHeight: Math.min(...nodes.map((node) => node.height)),
          overlaps,
          horizontallyVisible: !!viewport && nodes.every((node) =>
            node.left >= viewport.left - 2
            && node.right <= viewport.right + 2
          ),
          ring: ring ? { width: ring.width, height: ring.height } : null,
          controlHintOverlap,
          internalOverlaps,
          clippedNames,
        };
      });
      check(
        geometry.count === track.seats
          && geometry.minHeight >= 44
          && geometry.overlaps === 0
          && geometry.internalOverlaps === 0
          && geometry.clippedNames === 0
          && geometry.horizontallyVisible
          && geometry.controlHintOverlap === 0
          && !!geometry.ring
          && geometry.ring.height > geometry.ring.width * 1.7,
        `手机竖屏 ${track.label} 高密度飞轮保留 ${track.seats} 个岗位、纵向拓扑且无重叠遮挡`,
      );
      if (track.shot) await page.screenshot({ path: track.shot, fullPage: true });
    }

    await boot("/app/atlas", "zh", 667, 375);
    await page.waitForSelector(".axp-context-controls.is-bottom .axp-viewtoggle .seg-item:nth-child(2)");
    await page.click(".axp-context-controls.is-bottom .axp-viewtoggle .seg-item:nth-child(2)");
    await page.waitForSelector(".mv-outer .mv-node");
    const atlasLandscape = await page.evaluate(() => {
      const map = document.querySelector(".mv-scroll")?.getBoundingClientRect();
      return {
        hasCanvas: !!document.querySelector(".mv-board"),
        hasIndex: !!document.querySelector(".axp-flow-mobile"),
        overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        mapTop: map?.top ?? 999,
        mapHeight: map?.height ?? 0,
        ring: (() => {
          const rect = document.querySelector(".mv-ring")?.getBoundingClientRect();
          return rect ? { width: rect.width, height: rect.height } : null;
        })(),
      };
    });
    check(
      atlasLandscape.hasCanvas
        && !atlasLandscape.hasIndex
        && atlasLandscape.overflow <= 1
        && atlasLandscape.mapTop <= 190
        && atlasLandscape.mapHeight >= 190
        && !!atlasLandscape.ring
        && atlasLandscape.ring.width > atlasLandscape.ring.height,
      "手机横屏将上下文收成一行、恢复横向飞轮并把主要高度交给画布",
    );

    const landscapeProfiles = [
      { label: "844×390 iPhone 横屏", width: 844, height: 390, safe: { top: 0, right: 44, bottom: 21, left: 44 } },
      { label: "852×393 Pro 横屏", width: 852, height: 393, safe: { top: 0, right: 47, bottom: 21, left: 47 } },
      { label: "932×430 Max 横屏", width: 932, height: 430, safe: { top: 0, right: 47, bottom: 21, left: 47 } },
    ];
    for (const profile of landscapeProfiles) {
      await boot("/app/atlas", "zh", profile.width, profile.height, profile.safe);
      await page.waitForSelector(".axp-context-controls.is-bottom .axp-viewtoggle .seg-item:nth-child(2)");
      await page.click(".axp-context-controls.is-bottom .axp-viewtoggle .seg-item:nth-child(2)");
      await page.waitForSelector(".mv-scroll .mv-node");
      await new Promise((resolve) => setTimeout(resolve, 100));
      const geometry = await page.evaluate((safe) => {
        const map = document.querySelector(".mv-scroll")?.getBoundingClientRect();
        const outer = document.querySelector(".mv-outer")?.getBoundingClientRect();
        const bottomElement = document.querySelector(".axp-context-controls.is-bottom");
        const bottom = bottomElement?.getBoundingClientRect();
        const menu = document.querySelector(".topbar-menu")?.getBoundingClientRect();
        const ring = document.querySelector(".mv-ring")?.getBoundingClientRect();
        const nodes = [...document.querySelectorAll(".mv-node")].map((el) => el.getBoundingClientRect());
        const bounds = nodes.length ? {
          left: Math.min(...nodes.map((node) => node.left)),
          right: Math.max(...nodes.map((node) => node.right)),
          top: Math.min(...nodes.map((node) => node.top)),
          bottom: Math.max(...nodes.map((node) => node.bottom)),
        } : null;
        return {
          overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
          railDisplay: getComputedStyle(document.querySelector(".rail")).display,
          menuSafe: !!menu && menu.left >= safe.left && menu.right <= innerWidth - safe.right,
          mapHeight: map?.height ?? 0,
          mapBottom: outer?.bottom ?? 999,
          bottomLeft: bottom?.left ?? 0,
          bottomRight: bottom?.right ?? innerWidth,
          bottomTop: bottom?.top ?? 0,
          bottomEdge: bottom?.bottom ?? 0,
          bottomChildrenFit: !!bottom && !!bottomElement && Array.from(bottomElement.children).every((child) => {
            const rect = child.getBoundingClientRect();
            return rect.left >= bottom.left - 1 && rect.right <= bottom.right + 1;
          }),
          minimap: !!document.querySelector(".mv-minimap"),
          controls: document.querySelectorAll(".mv-zbtn").length,
          ring: ring ? { width: ring.width, height: ring.height } : null,
          centreDeltaX: bounds && map ? Math.abs((bounds.left + bounds.right) / 2 - (map.left + map.right) / 2) : 999,
          centreDeltaY: bounds && map ? Math.abs((bounds.top + bounds.bottom) / 2 - (map.top + map.bottom) / 2) : 999,
        };
      }, profile.safe);
      check(
        geometry.overflow <= 1
          && geometry.railDisplay === "none"
          && geometry.menuSafe
          && geometry.mapHeight >= 180
          && geometry.mapBottom <= geometry.bottomTop + 1
          && geometry.bottomLeft >= profile.safe.left
          && geometry.bottomRight <= profile.width - profile.safe.right
          && Math.abs(geometry.bottomEdge - profile.height) <= 1
          && geometry.bottomChildrenFit
          && geometry.minimap
          && geometry.controls === 4
          && !!geometry.ring
          && geometry.ring.width > geometry.ring.height
          && geometry.centreDeltaX <= 3
          && geometry.centreDeltaY <= 24,
        `${profile.label} 使用手机抽屉、横向运转图与左右安全区`,
      );
    }

    await boot("/app/atlas", "zh", 768, 1024);
    await page.waitForSelector(".axp-context-controls.is-top .axp-viewtoggle .seg-item:nth-child(2)");
    await page.click(".axp-context-controls.is-top .axp-viewtoggle .seg-item:nth-child(2)");
    await page.waitForSelector(".mv-outer");
    check((await page.$(".mv-minimap")) === null && (await page.$(".mv-board")) !== null, "平板保留完整自适应运转图，不套用手机小地图控件");

    await boot("/app/atlas", "en", 390, 844);
    await page.waitForSelector(".axp-search input");
    await page.click(".axp-context-controls.is-bottom .axp-viewtoggle .seg-item:nth-child(2)");
    await page.waitForSelector(".mv-board .mv-node");
    const atlasEnglish = await page.evaluate(() => ({
      overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      placeholder: document.querySelector(".axp-search input")?.getAttribute("placeholder"),
      segments: [...document.querySelectorAll(".axp-context-controls.is-bottom .axp-viewtoggle .seg-item")].map((el) => ({
        text: el.textContent?.trim(),
        fits: el.scrollWidth <= el.clientWidth + 1,
      })),
      canvasLabel: document.querySelector(".mv-scroll")?.getAttribute("aria-label"),
      fullLabel: document.querySelector(".mv-zbtn:last-child")?.getAttribute("aria-label"),
      nodes: document.querySelectorAll(".mv-node").length,
    }));
    check(
      atlasEnglish.overflow <= 1
        && atlasEnglish.placeholder === "Search roles, functions, or aliases"
        && atlasEnglish.segments.map(({ text }) => text).join("|") === "Roles|Flow"
        && atlasEnglish.segments.every(({ fits }) => fits)
        && atlasEnglish.canvasLabel === "Role operating map"
        && atlasEnglish.fullLabel === "Enter full screen"
        && atlasEnglish.nodes === 8,
      "英文手机岗位地图保留完整运转图且使用规范控制文案",
    );

    const mobileProfiles = [
      { label: "320×568 小屏", width: 320, height: 568, safe: { top: 20, right: 0, bottom: 0, left: 0 } },
      { label: "375×667 紧凑屏", width: 375, height: 667, safe: { top: 20, right: 0, bottom: 0, left: 0 } },
      { label: "360×800 安卓窄长屏", width: 360, height: 800, safe: { top: 24, right: 0, bottom: 24, left: 0 } },
      { label: "390×844 灵动岛", width: 390, height: 844, safe: { top: 47, right: 0, bottom: 34, left: 0 }, sheet: true },
      { label: "393×852 高刘海屏", width: 393, height: 852, safe: { top: 59, right: 0, bottom: 34, left: 0 } },
      { label: "412×915 安卓大屏", width: 412, height: 915, safe: { top: 32, right: 0, bottom: 24, left: 0 } },
      { label: "430×932 Pro Max", width: 430, height: 932, safe: { top: 59, right: 0, bottom: 34, left: 0 } },
    ];
    for (const profile of mobileProfiles) {
      await boot("/app/atlas", "zh", profile.width, profile.height, profile.safe);
      await page.waitForSelector(".axp-context-controls.is-bottom .axp-viewtoggle .seg-item:nth-child(2)");
      await page.click(".axp-context-controls.is-bottom .axp-viewtoggle .seg-item:nth-child(2)");
      await page.waitForSelector(".mv-scroll .mv-node");
      await new Promise((resolve) => setTimeout(resolve, 100));
      const geometry = await page.evaluate((safe) => {
        const topbar = document.querySelector(".topbar")?.getBoundingClientRect();
        const menu = document.querySelector(".topbar-menu")?.getBoundingClientRect();
        const viewport = document.querySelector(".mv-scroll")?.getBoundingClientRect();
        const outer = document.querySelector(".mv-outer")?.getBoundingClientRect();
        const bottom = document.querySelector(".axp-context-controls.is-bottom")?.getBoundingClientRect();
        const controls = [...document.querySelectorAll(".axp-context-controls.is-bottom .axp-indpick, .axp-context-controls.is-bottom .seg")]
          .map((el) => el.getBoundingClientRect());
        const nodes = [...document.querySelectorAll(".mv-node")].map((el) => el.getBoundingClientRect());
        const bounds = nodes.length ? {
          left: Math.min(...nodes.map((node) => node.left)),
          right: Math.max(...nodes.map((node) => node.right)),
          top: Math.min(...nodes.map((node) => node.top)),
          bottom: Math.max(...nodes.map((node) => node.bottom)),
        } : null;
        return {
          overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
          topbarHeight: topbar?.height ?? 0,
          menuTop: menu?.top ?? 0,
          mapTop: viewport?.top ?? 999,
          mapHeight: viewport?.height ?? 0,
          mapBottom: outer?.bottom ?? 999,
          bottomTop: bottom?.top ?? 0,
          bottomEdge: bottom?.bottom ?? 0,
          controlsSafe: controls.every((control) => control.bottom <= innerHeight - safe.bottom + 1),
          allRolesHorizontallyVisible: !!bounds && !!viewport
            && bounds.left >= viewport.left - 1
            && bounds.right <= viewport.right + 1,
          allRolesVerticallyVisible: !!bounds && !!viewport
            && bounds.top >= viewport.top - 1
            && bounds.bottom <= viewport.bottom + 1,
          minRoleHeight: nodes.length ? Math.min(...nodes.map((node) => node.height)) : 0,
          centreDeltaX: bounds && viewport ? Math.abs((bounds.left + bounds.right) / 2 - (viewport.left + viewport.right) / 2) : 999,
          centreDeltaY: bounds && viewport ? Math.abs((bounds.top + bounds.bottom) / 2 - (viewport.top + viewport.bottom) / 2) : 999,
        };
      }, profile.safe);
      const profileOk = geometry.overflow <= 1
          && geometry.topbarHeight >= 52 + profile.safe.top
          && geometry.menuTop >= profile.safe.top
          && geometry.mapTop >= geometry.topbarHeight
          && geometry.mapHeight >= (profile.height <= 568 ? 290 : 380)
          && geometry.mapBottom <= geometry.bottomTop + 1
          && Math.abs(geometry.bottomEdge - profile.height) <= 1
          && geometry.controlsSafe
          && geometry.allRolesHorizontallyVisible
          && geometry.allRolesVerticallyVisible
          && geometry.minRoleHeight >= 44
          && geometry.centreDeltaX <= 2
          && geometry.centreDeltaY <= 24;
      check(
        profileOk,
        `${profile.label} 遵守顶部与底部安全区，默认地图相机居中且无布局溢出`,
      );
      if (!profileOk) console.log(`      ${JSON.stringify(geometry)}`);
      if (profile.sheet) {
        await page.click(".axp-context-controls.is-bottom .axp-indpick");
        await page.waitForSelector(".axp-indpanel");
        const sheet = await page.$eval(".axp-indpanel", (el) => {
          const rect = el.getBoundingClientRect();
          const bar = document.querySelector(".axp-context-controls.is-bottom")?.getBoundingClientRect();
          const targetHeights = [...el.querySelectorAll(".axp-indopt")]
            .map((item) => item.getBoundingClientRect().height);
          return {
            left: rect.left,
            right: rect.right,
            bottom: rect.bottom,
            width: rect.width,
            barTop: bar?.top ?? 0,
            targetHeights,
          };
        });
        check(
          sheet.left >= 12
            && sheet.right <= profile.width - 12
            && sheet.bottom <= sheet.barTop - 4
            && sheet.width <= 342
            && sheet.width < profile.width - 24
            && sheet.targetHeights.every((height) => height >= 44),
          "灵动岛设备的行业菜单保持锚定宽度，在安全区内向上展开且触控区不小于 44px",
        );
        await page.keyboard.press("Escape");

        const subTrigger = ".axp-context-controls.is-bottom [data-current-map-id]";
        if (await page.$(subTrigger)) {
          await page.click(subTrigger);
          await page.waitForSelector(".axp-subpanel");
          const subpanel = await page.$eval(".axp-subpanel", (el) => {
            const rect = el.getBoundingClientRect();
            const view = document.querySelector(".axp-context-controls.is-bottom .axp-viewtoggle")?.getBoundingClientRect();
            return {
              left: rect.left,
              right: rect.right,
              bottom: rect.bottom,
              width: rect.width,
              viewLeft: view?.left ?? innerWidth,
            };
          });
          check(
            subpanel.left >= 12
              && subpanel.right <= profile.width - 12
              && subpanel.bottom <= geometry.bottomTop - 4
              && subpanel.width <= 290
              && subpanel.right <= subpanel.viewLeft - 4,
            "细分行业菜单比行业菜单更紧凑，并与右侧视图切换保持清晰边界",
          );
          await page.keyboard.press("Escape");
        }
      }
    }

    /* Every top-level and subindustry entry gets a real opening-camera check at
       the smallest supported phone size. This catches data-dependent regressions
       that a single "互联网总览" screenshot cannot: a larger role roster, a lone
       support seat, or a seven-seat wheel can all stress different geometry. */
    await boot("/app/atlas", "zh", 320, 568, { top: 20, right: 0, bottom: 0, left: 0 });
    await page.waitForSelector(".axp-context-controls.is-bottom .axp-viewtoggle .seg-item:nth-child(2)");
    await page.click(".axp-context-controls.is-bottom .axp-viewtoggle .seg-item:nth-child(2)");
    await page.waitForSelector(".mv-outer .mv-node");
    const industryTrigger = ".axp-context-controls.is-bottom [data-current-industry-id]";
    const trackTrigger = ".axp-context-controls.is-bottom [data-current-map-id]";
    await page.click(industryTrigger);
    const industryIds = await page.$$eval(
      ".axp-context-controls.is-bottom [data-industry-id]",
      (options) => options.map((option) => option.getAttribute("data-industry-id")).filter(Boolean),
    );
    await page.keyboard.press("Escape");
    const atlasEntries = [];
    for (const industryId of industryIds) {
      const currentIndustry = await page.$eval(industryTrigger, (el) => el.getAttribute("data-current-industry-id"));
      if (currentIndustry !== industryId) {
        await page.click(industryTrigger);
        await page.click(`.axp-context-controls.is-bottom [data-industry-id="${industryId}"]`);
        await page.waitForFunction(
          (id) => document.querySelector('.axp-context-controls.is-bottom [data-current-industry-id]')?.getAttribute("data-current-industry-id") === id,
          {},
          industryId,
        );
      }
      if (await page.$(trackTrigger)) {
        await page.click(trackTrigger);
        const tracks = await page.$$eval(
          ".axp-context-controls.is-bottom [data-track-id]",
          (options) => options.map((option) => ({
            trackId: option.getAttribute("data-track-id"),
            mapId: option.getAttribute("data-map-id"),
          })).filter((entry) => entry.trackId && entry.mapId),
        );
        atlasEntries.push({ industryId, tracks });
        await page.keyboard.press("Escape");
      } else {
        const mapId = await page.$eval(".mv-outer", (el) => el.getAttribute("data-map-id"));
        atlasEntries.push({ industryId, tracks: [{ trackId: industryId, mapId }] });
      }
    }

    const atlasMapFailures = [];
    let atlasEntryCount = 0;
    const atlasUniqueMaps = new Set();
    for (const group of atlasEntries) {
      const currentIndustry = await page.$eval(industryTrigger, (el) => el.getAttribute("data-current-industry-id"));
      if (currentIndustry !== group.industryId) {
        await page.click(industryTrigger);
        await page.click(`.axp-context-controls.is-bottom [data-industry-id="${group.industryId}"]`);
        await page.waitForFunction(
          (id) => document.querySelector('.axp-context-controls.is-bottom [data-current-industry-id]')?.getAttribute("data-current-industry-id") === id,
          {},
          group.industryId,
        );
      }
      for (const track of group.tracks) {
        atlasEntryCount++;
        atlasUniqueMaps.add(track.mapId);
        if (await page.$(trackTrigger)) {
          const currentMap = await page.$eval(trackTrigger, (el) => el.getAttribute("data-current-map-id"));
          if (currentMap !== track.mapId) {
            await page.click(trackTrigger);
            await page.click(`.axp-context-controls.is-bottom [data-track-id="${track.trackId}"]`);
          }
        }
        await page.waitForFunction(
          (mapId) => document.querySelector(".mv-outer")?.getAttribute("data-map-id") === mapId,
          {},
          track.mapId,
        );
        await new Promise((resolve) => setTimeout(resolve, 45));
        const geometry = await page.evaluate(() => {
          const outer = document.querySelector(".mv-outer");
          const archetype = outer?.getAttribute("data-archetype");
          const viewport = document.querySelector(".mv-scroll")?.getBoundingClientRect();
          const nodeElements = [...document.querySelectorAll(".mv-node")];
          const nodes = nodeElements.map((node) => node.getBoundingClientRect());
          const structuralPlanes = [...document.querySelectorAll(
            ".mv-mobile-section, .mv-mobile-lane, .mv-mobile-support-zone, .mv-band, .mv-zone",
          )].map((plane) => plane.getBoundingClientRect());
          const minimap = document.querySelector(".mv-minimap")?.getBoundingClientRect();
          const controls = document.querySelector(".mv-zoom")?.getBoundingClientRect();
          const overlaps = nodes.flatMap((a, index) => nodes.slice(index + 1).filter((b) =>
            Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1
            && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1
          )).length;
          const visible = viewport ? nodes.filter((node) => {
            const iw = Math.max(0, Math.min(node.right, viewport.right) - Math.max(node.left, viewport.left));
            const ih = Math.max(0, Math.min(node.bottom, viewport.bottom) - Math.max(node.top, viewport.top));
            return iw * ih >= node.width * node.height * 0.5;
          }).length : 0;
          const furnitureOverlap = minimap && controls
            ? Math.max(0, Math.min(minimap.right, controls.right) - Math.max(minimap.left, controls.left))
              * Math.max(0, Math.min(minimap.bottom, controls.bottom) - Math.max(minimap.top, controls.top))
            : 0;
          const boxes = (selector, type) => [...document.querySelectorAll(selector)].map((element) => ({
            type,
            rect: element.getBoundingClientRect(),
          }));
          const intersect = (a, b) => (
            Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left))
            * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top))
          );
          const internalBoxes = [
            ...boxes(".mv-node", "node"),
            ...boxes(".mv-slot-l", "slot"),
            ...boxes(".mv-axle-cap, .mv-axle-t", "axle"),
          ];
          const internalOverlaps = internalBoxes.flatMap((a, index) => internalBoxes.slice(index + 1).filter((b) => (
            !(a.type === "node" && b.type === "node")
            && !(a.type === "axle" && b.type === "axle")
            && intersect(a.rect, b.rect) > 4
          ))).length;
          const clippedNames = nodeElements.filter((node) => {
            const name = node.querySelector(".mv-node-name");
            return name && (name.scrollHeight > name.clientHeight + 1 || name.scrollWidth > name.clientWidth + 1);
          }).length;
          /* A node can avoid every sibling and still look broken by touching or
             crossing the stage plane that owns it. Associate a role with the
             smallest structural plane containing its centre, then require an
             optical inset on all four sides. Flywheel seats and topology nodes
             without a plane are intentionally excluded. */
          const planeClearances = nodes.flatMap((node) => {
            const cx = (node.left + node.right) / 2;
            const cy = (node.top + node.bottom) / 2;
            const planes = structuralPlanes
              .filter((plane) => cx >= plane.left && cx <= plane.right && cy >= plane.top && cy <= plane.bottom)
              .sort((a, b) => a.width * a.height - b.width * b.height);
            const plane = planes[0];
            if (!plane) return [];
            return [Math.min(
              node.left - plane.left,
              plane.right - node.right,
              node.top - plane.top,
              plane.bottom - node.bottom,
            )];
          });
          return {
            mapId: outer?.getAttribute("data-map-id"),
            archetype,
            orientation: outer?.getAttribute("data-layout-orientation"),
            expectedCount: Number(outer?.getAttribute("data-role-count") ?? 0),
            count: nodes.length,
            visible,
            overlaps,
            minHeight: nodes.length ? Math.min(...nodes.map((node) => node.height)) : 0,
            pageOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
            furnitureOverlap,
            minPlaneClearance: planeClearances.length ? Math.min(...planeClearances) : null,
            controls: document.querySelectorAll(".mv-zbtn").length,
            internalOverlaps,
            clippedNames,
          };
        });
        if (
          geometry.mapId !== track.mapId
          || geometry.orientation !== "portrait"
          || geometry.count < 1
          || geometry.count !== geometry.expectedCount
          || geometry.visible < Math.min(3, geometry.count)
          || geometry.overlaps !== 0
          || geometry.internalOverlaps !== 0
          || geometry.clippedNames !== 0
          || geometry.minHeight < 43.5
          || geometry.pageOverflow > 1
          || geometry.furnitureOverlap !== 0
          || (geometry.minPlaneClearance != null && geometry.minPlaneClearance < 7.25)
          || geometry.controls !== 4
        ) atlasMapFailures.push({ industryId: group.industryId, trackId: track.trackId, expected: track.mapId, ...geometry });
      }
    }
    check(
      atlasEntryCount >= 116
        && atlasUniqueMaps.size >= 108
        && atlasMapFailures.length === 0,
      `320px 逐项验收 ${atlasEntryCount} 个行业入口、${atlasUniqueMaps.size} 张不同运转图：默认构图、触控尺寸和底部工具均无回归`,
    );
    if (atlasMapFailures.length) console.log(`      ${JSON.stringify(atlasMapFailures.slice(0, 12))}`);

    await boot("/app/discover", "en", 1440, 900);
    await seedDiscover();
    check((await page.$eval(".disc-control-label", (el) => el.textContent?.trim())) === "Target roles", "英文搜索层级使用规范产品文案");
    check((await page.$eval("[data-job-result] .disc-save", (el) => el.getAttribute("aria-label"))) === "View opportunity", "英文已保存岗位仍提供明确的查看操作名称");

    await boot("/app", "zh", 375, 812);
    await page.click('.topbar button[aria-label="打开导航"]');
    await page.waitForSelector(".mnav");
    const smallPhoneNav = await page.evaluate(() => {
      const drawer = document.querySelector(".mnav")?.getBoundingClientRect();
      const items = [...document.querySelectorAll(".mnav-item")];
      return {
        overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        drawerWidth: drawer?.width ?? 0,
        targetSizes: items.map((item) => {
          const rect = item.getBoundingClientRect();
          return { width: rect.width, height: rect.height };
        }),
        labelsFit: items.every((item) => item.scrollWidth <= item.clientWidth + 1),
      };
    });
    check(
      smallPhoneNav.overflow <= 1
        && smallPhoneNav.labelsFit
        && smallPhoneNav.drawerWidth <= 360
        && smallPhoneNav.targetSizes.every(({ width, height }) => width >= 200 && height >= 44),
      "375px 小屏下导航抽屉无溢出、标签完整且触控区不小于 44px",
    );
    await page.keyboard.press("Escape");
    await page.waitForSelector(".mnav", { hidden: true });
    /* Radix removes the dialog before its focus-restoration microtask settles.
       Measure the finished interaction, not the one-frame transition state. */
    await page.waitForFunction(() => document.activeElement === document.querySelector(".topbar-menu"));
    const assistantTopbar = await page.evaluate(() => {
      const menu = document.querySelector(".topbar-menu");
      const title = document.querySelector(".aip-title");
      const menuRect = menu?.getBoundingClientRect();
      const titleRect = title?.getBoundingClientRect();
      return {
        hasDuplicatePageName: !!document.querySelector(".topbar-crumb"),
        menuWidth: menuRect?.width ?? 0,
        titleFits: !!title && title.scrollWidth <= title.clientWidth + 1,
        gap: menuRect && titleRect ? titleRect.left - menuRect.right : -1,
        focusRestored: document.activeElement === menu,
        focusVisible: !!menu && getComputedStyle(menu).boxShadow !== "none",
        overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      };
    });
    check(
      !assistantTopbar.hasDuplicatePageName
        && assistantTopbar.menuWidth >= 44
        && assistantTopbar.titleFits
        && assistantTopbar.gap >= 12
        && assistantTopbar.focusRestored
        && assistantTopbar.focusVisible
        && assistantTopbar.overflow <= 1,
      "手机助手顶栏关闭抽屉后焦点清晰、标题唯一且与菜单保持至少 8px 视觉间距",
    );

    await page.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }]);
    await boot("/app", "zh", 390, 844);
    await page.click('.topbar button[aria-label="打开导航"]');
    await page.waitForSelector(".mnav");
    check((await page.$eval(".mnav", (el) => getComputedStyle(el).animationName)) === "none", "减弱动态模式下产品导航不播放位移动画");
    await page.keyboard.press("Escape");
    await page.click(".topbar-menu");
    await page.waitForSelector(".mnav");
    check((await page.$eval(".mnav", (el) => getComputedStyle(el).animationName)) === "none", "减弱动态模式下对话记录不播放位移动画");
    await page.keyboard.press("Escape");
    await boot("/app/discover", "zh", 390, 844);
    await page.click(".disc-filter-trigger");
    await page.waitForSelector(".disc-filter-sheet");
    check((await page.$eval(".disc-filter-sheet", (el) => getComputedStyle(el).animationName)) === "none", "减弱动态模式下岗位筛选不播放位移动画");
    await page.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "no-preference" }]);
    await page.keyboard.press("Escape");

    await boot("/app", "zh", 390, 844);
    await page.evaluate(() => {
      const prefs = JSON.parse(localStorage.getItem("gr_prefs") ?? "{}");
      localStorage.setItem("gr_prefs", JSON.stringify({ ...prefs, theme: "dark" }));
    });
    await page.reload({ waitUntil: "networkidle0" });
    await page.waitForSelector(".chat-composer");
    check((await page.$eval("html", (el) => el.getAttribute("data-theme"))) === "dark", "深色主题下自适应助手界面使用完整语义主题");
    await page.screenshot({ path: "/tmp/greenroom-mobile-assistant-dark.png", fullPage: true });

    console.log("  截图：/tmp/greenroom-mobile-pipeline.png");
    console.log("  截图：/tmp/greenroom-mobile-assistant.png");
    console.log("  截图：/tmp/greenroom-mobile-assistant-dark.png");
    console.log("  截图：/tmp/greenroom-mobile-navigation.png");
    console.log("  截图：/tmp/greenroom-thread-drawer.png");
    console.log("  截图：/tmp/greenroom-settings-root-mobile.png");
    console.log("  截图：/tmp/greenroom-settings-plan-mobile.png");
    console.log("  截图：/tmp/greenroom-settings-plan-desktop.png");
    console.log("  截图：/tmp/greenroom-settings-plan-en-dark.png");
    console.log("  截图：/tmp/greenroom-settings-appearance-mobile.png");
    console.log("  截图：/tmp/greenroom-tablet-pipeline.png");
    console.log("  截图：/tmp/greenroom-discover-desktop.png");
    console.log("  截图：/tmp/greenroom-discover-mobile.png");
    console.log("  截图：/tmp/greenroom-discover-filter-sheet.png");
    console.log("  截图：/tmp/greenroom-discover-location-desktop.png");
    console.log("  截图：/tmp/greenroom-discover-location-tablet.png");
    console.log("  截图：/tmp/greenroom-discover-location-mobile.png");
    console.log("  截图：/tmp/greenroom-atlas-mobile.png");
  } finally {
    await cdp.detach().catch(() => {});
    await browser.close();
  }
}

if (failures.length) {
  console.error(`\n移动端产品卡口失败：${failures.length}/${count}`);
  process.exit(1);
}
console.log(`\n移动端产品卡口通过：${count}/${count}`);
