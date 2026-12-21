/* ============================================================================
   看这一页，动这一页
   ----------------------------------------------------------------------------
   这个文件是代填的第二代做法，换掉了「靠词表猜」那一套。

   第一代（apply.js 的 pageScan / pageEnter / pageNext）把判断写死在代码里：
   哪个按钮是「进入申请表」靠一张词表，哪个是「下一步」靠另一张词表，页面上有没有
   申请表靠数控件。词表这条路走不通——招聘系统数以千计，按钮上写「立即投递」
   「我要应聘」「加入我们」「Start your application」的都有，写多少条都会漏；
   漏掉一条，用户看到的就是「该页面没有申请表」。2026.08.18 网易招贤纳士那一屏
   就是这么来的。

   第二代把判断权交给模型，代码只留两件事：

     pageObserve()  把这一页所有能动的东西读成一份带编号的清单
     pageDo(steps)  按编号动手

   模型看清单、决定下一步、我们执行、再看一遍，循环推进。它不需要认识北森、Moka、
   Greenhouse，它看到的是「3 号是个写着『下一步』的按钮」「7 号是个空着的必填框，
   标签是『期望薪资』」。这跟编码助手驱动浏览器是同一套办法。

   两条硬约束写在执行这一侧，不写在提示词里
   ----------------------------------------------------------------------------
   提示词是软的，模型可以不听；执行器是硬的，模型说了也不算。所以这几件事在
   pageDo 里拦死：

   1. **永不按提交。** 词表命中的一律拒点，回一句「这一下必须他自己按」。
   2. **进入申请表的按钮只在没有表单时能点。** 「立即投递」在岗位详情页上是
      「把申请表调出来」，在填好的表单上就是「交出去」——同一个词，两种后果。
      判据不看词，看这一页此刻有没有可填的控件。
   3. 密码框不填，同意条款不勾，验证码不填，性别族裔这类不填。

   这三条加起来的效果是：模型再怎么跑偏，最坏结果是把表填错，不会是把没填完的
   申请交出去。填错他能改，交出去收不回。
   ============================================================================ */

/* ---- 词表：只用于「拦」，不用于「认」 -----------------------------------------
   跟第一代的区别在这里。第一代拿词表去认「该点哪个」，认不出就干不了活，所以词表
   必须写全，而它永远写不全。这里的词表只拿来拦「绝对不能点的那个」，宁可拦错也不
   放过——拦错了最坏是让用户自己多按一下，放过了是把申请提前交出去。 */

/* ============================================================================
   看
   ============================================================================ */

/**
 * 把这一页读成一份带编号的清单。
 *
 * 不认站点、不要适配数据。返回的每一条都带编号，pageDo 按编号动手；编号写进元素的
 * data-gr-obs 属性，所以两次调用之间页面重绘也找得回来（找不回来就如实报 gone，
 * 不会填到别的格子上）。
 *
 * @param {{ max?: number, text?: number }} opt
 */
export function pageObserve(opt = {}) {
  /* chrome.scripting.executeScript 会序列化 func，模块作用域与闭包不会一起进页面。
     所以页面函数用到的规则必须定义在函数体内；放到文件顶部，本地 bundle 测试会绿，
     真扩展却会在第一轮观察时报 ReferenceError。Chrome 官方建议：注入函数必须自足，
     或只通过 args 接收 JSON 可序列化参数。这里的提交门禁留在函数体内，避免调用方漏传。 */
  /** 提交。整串就是这些词之一，命中即拒 */
  const NEVER_CLICK =
    /^(submit|submit application|submit my application|send application|confirm submit|finish and submit|提交|提交申请|确认提交|确定提交|确认无误并提交|完成提交|提交并投递|确认投递|确定投递)$/i;
  /** 提交，但按子串认；终审页没有可填控件，这一档也必须无条件拦截 */
  const SUBMITISH =
    /(提交|完成申请|确认申请|交简历|递交简历|submit|send\s*application|complete\s*application|finish\s*application)/i;
  /** 调出申请表。只有当这一页一个可填控件都没有时才准点 */
  const ENTER_ONLY_WHEN_EMPTY =
    /^(apply|apply now|apply for this job|apply to this job|start application|start your application|i'm interested|投递|投递简历|投递该职位|投递此职位|立即投递|马上投递|我要投递|申请|申请职位|申请岗位|申请该职位|立即申请|马上申请|我要申请|应聘|立即应聘|我要应聘|报名|立即报名|加入我们|加入我们吧)$/i;
  /** 同上，按子串认。「立即投递该职位」这种写法整串对不上，但意思是一样的 */
  const ENTERISH = /(投递|申请|应聘|报名|\bapply\b)/i;
  const TEXT = opt.text || 2200;
  /* 代填编排最多执行 1,000 个动作，观察侧必须至少看得到同样多的控件；否则编排
     明明还有预算，160 号以后的字段却从未进入清单。极端页面仍设 2,000 个候选的
     性能保险，且会把 truncated 明确返回，上层不得把截断页面说成完成。 */
  const MAX = Math.min(1000, Math.max(20, Number(opt.max) || 1000));
  const CANDIDATE_MAX = 2000;
  /* 真实站点只读验收可关闭 data-gr-obs 标记；扩展正常运行时保持默认写标记，
     pageDo 才能据此定位控件。 */
  const READ_ONLY = opt.readOnly === true;

  const clean = (s) => (s || "").replace(/\s+/g, " ").trim().slice(0, 150);
  /** 词表比对一律两种写法各比一遍：原样，以及去掉全部空白。
      Ant Design 会给「只有两个汉字」的按钮自动插一个空格，页面上真的写着「提 交」。
      漏认提交是这条路上后果最重的一种错。 */
  const tight = (re, txt) => re.test(txt) || re.test(String(txt || "").replace(/\s+/g, ""));

  const vis = (el) => {
    const r = el.getBoundingClientRect();
    const st = getComputedStyle(el);
    if (st.visibility === "hidden" || st.display === "none") return false;
    return r.width > 0 || r.height > 0;
  };

  /* 穿透影子根走一遍全页。Web Component 搭的表单（越来越多）把控件关在影子里，
     document.querySelectorAll 一个都看不到。 */
  const every = [];
  const walk = (root, depth) => {
    if (depth > 12) return;
    let list;
    try {
      list = root.querySelectorAll("*");
    } catch {
      /* 这一层查不动就整层跳过。别人的页面里什么都有——被脚本改过的 querySelectorAll、
         已经从文档上摘下来的影子根——为一层读不动而让整趟观察失败不划算。 */
      return;
    }
    for (const el of list) {
      every.push(el);
      if (el.shadowRoot) walk(el.shadowRoot, depth + 1);
    }
  };
  walk(document, 0);

  /* ---- 标签怎么找 ---------------------------------------------------------
     按可靠程度从高到低，第一个找到的就用。最后那条「往上找容器里的第一段文字」
     是给自绘表单准备的：React 表单常常没有 <label for>，标签只是控件上面一个 div。 */
  const structuralMetaOf = (el) => {
    const PARTS =
      "input:not([type='hidden']):not([type='button']):not([type='submit']):not([type='reset']):not([type='file']):not([type='checkbox']):not([type='radio']), textarea, select, [contenteditable='true'], [role='combobox'], [role='textbox']";
    let node = el.parentElement;
    /* 自绘选择器通常叠着 input → label → dropdown → tooltip → item → range → ctrl；
       九层仍远小于页面 section 深度，但足以回到真正的字段容器。 */
    for (let up = 0; node && up < 9; up++, node = node.parentElement) {
      /* 页面标题和整段 section 不是字段标题。结构标题只在至多容纳两个控件的字段容器里
         生效；明确带 field/question/form-item/control 结构的容器可以包含日期范围等多个
         子控件。否则登录页的 h2“登录后投递”会盖掉“请输入验证码”。 */
      const controlCount = node.querySelectorAll?.("input, textarea, select, [contenteditable='true'], [role='combobox']").length || 0;
      const fieldLike = /field|question|form[-_ ]?item|control/i.test(String(node.className || ""));
      if (controlCount > 2 && !fieldLike) continue;
      const children = node.children ? [...node.children] : [];
      for (const child of children) {
        if (child === el || child.contains?.(el) || !child.matches) continue;
        const semantic = child.matches("legend, [data-label], [data-title], [class*='title' i], [class*='label' i]");
        const fieldHeading = child.matches("h1, h2, h3, h4") && /field|question|form[-_ ]?item|control/i.test(String(node.className || ""));
        if (!semantic && !fieldHeading) continue;
        const t = clean(child.getAttribute?.("data-label") || child.getAttribute?.("data-title") || child.innerText || child.textContent);
        if (t && t.length <= 120) {
          const parts = [...node.querySelectorAll(PARTS)].filter((x) => {
            try {
              return vis(x);
            } catch {
              return true;
            }
          });
          const part = parts.indexOf(el);
          const required =
            /\*/.test(t) ||
            /required|asterisk/i.test(String(child.className || "")) ||
            !!child.querySelector?.(
              "[class*='required' i], [class*='asterisk' i], [aria-required='true'], [data-required='true']"
            );
          return { title: t, required, part: part >= 0 ? part + 1 : 0, parts: parts.length };
        }
      }
    }
    return null;
  };

  const structuralTitleOf = (el) => structuralMetaOf(el)?.title || "";

  const labelOf = (el) => {
    /* el.labels 也包含“把 input 包在里面”的组件容器。Moka 的自绘下拉正是一个
       巨大的 <label>，里面显示当前值“男”；那不是问题名。这里只先信明确写 for 的标签。 */
    const explicit = el.labels ? [...el.labels].find((x) => x.htmlFor && (!el.id || x.htmlFor === el.id)) : null;
    const byFor = explicit ? clean(explicit.innerText) : "";
    if (byFor) return byFor;
    const by = el.getAttribute("aria-labelledby");
    if (by) {
      const txt = by
        .split(/\s+/)
        .map((id) => clean(document.getElementById(id)?.innerText))
        .filter(Boolean)
        .join(" ");
      if (txt) return txt;
    }
    const aria = clean(el.getAttribute("aria-label"));
    if (aria) return aria;
    const type = (el.type || "").toLowerCase();
    const own = el.closest && el.closest("label");
    /* 勾选/单选的包裹标签是选项本身，必须优先保留；普通输入先看外层结构标题。 */
    if (own && (type === "checkbox" || type === "radio")) {
      const t = clean(own.innerText);
      if (t) return t;
    }
    const structural = structuralTitleOf(el);
    if (structural) return structural;
    if (own) {
      const t = clean(own.innerText);
      if (t) return t;
    }
    const ph = clean(el.getAttribute("placeholder"));
    if (ph) return ph;
    /* 影子根不是元素，parentElement 到那儿就断了。断了就只剩 name/id 可用，
       于是影子 DOM 里的格子标签全成了「fullname」这种。把影子根也算一层。 */
    const up1 = (x) => x.parentElement || (x.parentNode && x.parentNode.host ? x.parentNode : null);
    let node = up1(el);
    for (let up = 0; node && up < 4; up++, node = up1(node) || node.host || null) {
      const t = clean(node.innerText ?? node.textContent);
      if (t && t.length <= 120) return t;
      if (node.host && !node.parentElement) node = node.host;
    }
    return clean(el.getAttribute("name") || el.id);
  };

  /* 这一格属于哪个问题。勾选框和单选钮的标签是选项本身（「男」「亚裔」），
     问题写在外面一层（「性别」「你的族裔」）。不往上找就挡不住敏感项。 */
  const groupOf = (el) => {
    const rg = el.closest && el.closest('[role="radiogroup"]');
    if (rg) {
      const aria = clean(rg.getAttribute("aria-label"));
      if (aria) return aria;
      const byGroup = rg.getAttribute("aria-labelledby");
      if (byGroup) {
        const t = clean(byGroup.split(/\s+/).map((id) => document.getElementById(id)?.innerText || "").join(" "));
        if (t) return t;
      }
    }
    const fs = el.closest && el.closest("fieldset");
    const legend = fs && fs.querySelector("legend");
    if (legend) {
      const t = clean(legend.innerText);
      if (t) return t;
    }
    const by = el.getAttribute("aria-describedby");
    if (by) {
      const t = clean(document.getElementById(by)?.innerText);
      if (t) return t;
    }
    let node = el.parentElement;
    for (let up = 0; node && up < 5; up++, node = node.parentElement) {
      const own = clean(node.querySelector("legend, label, .label, [class*='label' i], h1, h2, h3, h4, p")?.innerText);
      if (own && own.length <= 120) return own;
    }
    return "";
  };

  /* 普通输入框也需要知道自己属于哪一段经历。只给单选/勾选回 group，会让六组同名
     “公司名称 / 职位名称 / 开始时间”失去组边界，模型只能按整页顺序猜。这里取最近
     祖先里的小节/卡片标题；只收人能看见的短文本，不上传整张卡片正文。 */
  const contextOf = (el, ownLabel) => {
    const out = [];
    let node = el.parentElement;
    for (let up = 0; node && up < 10 && out.length < 3; up++, node = node.parentElement) {
      const attrs = [
        node.getAttribute?.("data-section-title"),
        node.getAttribute?.("data-title"),
        node.getAttribute?.("aria-label"),
      ];
      const children = node.children ? [...node.children] : [];
      for (const child of children) {
        if (!child.matches || child === el || child.contains?.(el)) continue;
        if (!child.matches("legend, h1, h2, h3, h4, [data-section-title], [data-title], [class*='section-title' i], [class*='card-title' i], [class*='experience-title' i]")) continue;
        attrs.push(child.getAttribute?.("data-section-title"), child.getAttribute?.("data-title"), child.innerText || child.textContent);
      }
      for (const raw of attrs) {
        const text = clean(raw);
        if (!text || text === clean(ownLabel) || text.length > 120 || out.includes(text)) continue;
        out.push(text);
      }
    }
    return out.join(" / ").slice(0, 240);
  };

  /* ---- 自绘下拉：不认站点也要认得出 ---------------------------------------
     国内网申（北森、Moka、大易，以及大量自建系统）几乎没有原生 select，一张表上
     二三十个选择题全是 div 拼的。判据按可靠程度排：
     · ARIA 写明的——role=combobox、aria-haspopup、有 aria-expanded。组件库都会写。
     · 类名像下拉，而且里面那个输入框是只读的。element-plus、view-design 这类不写
       ARIA，但它们的输入框一律 readonly——只读输入框本来就没法打字，它存在的意义
       就是显示所选项。不要求只读的话，「选择城市」这种普通输入框会被误判。 */
  const PICKISH = /(^|[\s-])(select|picker|dropdown|combobox|cascader|autocomplete|choose)([\s_-]|$)/i;
  const comboTrigger = (el, role) => {
    if (role === "select" || role === "file" || role === "check" || role === "radio") return null;
    const byAria = (x) => {
      if (!x || !x.getAttribute) return false;
      const r = (x.getAttribute("role") || "").toLowerCase();
      const pop = (x.getAttribute("aria-haspopup") || "").toLowerCase();
      return r === "combobox" || pop === "listbox" || pop === "menu" || pop === "true" || x.hasAttribute("aria-expanded");
    };
    if (byAria(el)) return el;
    const readonly = el.readOnly === true || el.getAttribute("readonly") !== null;
    let node = el.parentElement;
    for (let up = 0; node && up < 3; up++, node = node.parentElement) {
      if (byAria(node)) return node;
      const cls = typeof node.className === "string" ? node.className : "";
      const affordance = node.children
        ? [...node.children].some((child) => {
            if (!child.matches || child === el || child.contains?.(el)) return false;
            return child.matches("[class*='addon' i], [class*='display-value' i], [class*='arrow' i], [class*='suffix' i]");
          })
        : false;
      if (PICKISH.test(cls) && (readonly || affordance)) return node;
    }
    return null;
  };

  const roleOf = (el) => {
    const tag = el.tagName.toLowerCase();
    if (tag === "select") return "select";
    if (tag === "textarea") return "textarea";
    if (el.isContentEditable) return "rich";
    if (tag === "input") {
      const t = (el.type || "text").toLowerCase();
      if (t === "file") return "file";
      if (t === "checkbox") return "check";
      if (t === "radio") return "radio";
      if (t === "submit" || t === "button" || t === "reset") return "button";
      return "text";
    }
    if (tag === "button") return "button";
    const r = (el.getAttribute("role") || "").toLowerCase();
    if (r === "combobox") return "combo";
    if (r === "checkbox" || r === "switch") return "check";
    if (r === "radio") return "radio";
    if (r === "textbox") return "text";
    if (r === "button") return "button";
    if (r === "tab") return "tab";
    if (r === "link") return "link";
    if (tag === "a" && el.getAttribute("href")) return "link";
    /* 仍有旧招聘页把可点击项画成没有 role 的 div/span/a。只收浏览器可见的交互信号
       （onclick 或可聚焦 + 按钮类名），不按“看着像按钮”的颜色猜，避免把卡片全收进来。 */
    if (
      ["div", "span", "a"].includes(tag) &&
      (el.hasAttribute("onclick") ||
        (Number(el.getAttribute("tabindex")) >= 0 && /(^|[\s_-])(button|btn|action|cta)([\s_-]|$)/i.test(String(el.className || ""))))
    )
      return "button";
    return "";
  };

  /* ---- 敏感项：认出来、标出来，一个字都不填 -------------------------------
     性别、族裔、退伍、残障、婚育这些是他本人才有资格勾的。中英文都要有：
     海外表单写 gender / veteran status，国内表单写性别 / 政治面貌 / 婚育状况。 */
  const SENSITIVE =
    /(性别|民族|政治面貌|党团|婚姻|婚育|生育|生理|残疾|残障|健康状况|病史|退伍|退役|兵役|宗教|信仰|性取向|身高|体重|户口|籍贯|身份证|证件号|出生日期|生日|年龄|gender|sex|ethnic|race|veteran|disabilit|marital|neurodiver|religio|sexual ?orientation|\bage\b|birth ?date|date ?of ?birth)/i;
  /** 同意条款。永不代勾——这是他跟对方之间的事 */
  const CONSENT =
    /(同意|授权|承诺|知悉|已阅读|阅读并|同步更新|同步.*简历|隐私政策|隐私条款|用户协议|服务条款|保密协议|个人信息处理|真实性声明|i agree|i consent|i accept|i acknowledge|i certify|privacy policy|terms of|terms and conditions|consent to)/i;
  /** 验证码。永不代填 */
  const CAPTCHA = /(验证码|图形验证|滑动验证|verif(y|ication) ?code|captcha|security ?code|smscode|checkcode)/i;

  /** 页头里的搜索框。两条都成立才算：提示词像搜索，且坐在页头、导航或搜索区里。
      不挡的话，腾讯招聘岗位页的那个搜索框会被当成申请表的第一格。 */
  const searchBox = (el) => {
    const hint = `${el.getAttribute("placeholder") || ""} ${el.getAttribute("aria-label") || ""} ${el.name || ""} ${el.id || ""}`;
    if (!/搜索|检索|查找|search|query|keyword|关键词|关键字/i.test(hint)) return false;
    return !!(
      el.closest &&
      el.closest(
        'header, nav, [role="search"], [role="banner"], [role="navigation"], [class*="header" i], [class*="navbar" i], [class*="search" i]'
      )
    );
  };

  /**
   * 人实际点不到的动作不交给上层尝试。招聘站为了桌面/移动端响应式布局，常同时渲染
   * 两三颗同名按钮，再给不用的副本设 pointer-events:none；只看“可见”会把副本排在
   * 真按钮前面。browser-use 的 DOM 快照同样保留 pointer-events 与无障碍 disabled
   * 状态来判断可操作性。这里不认站点，只认浏览器最终计算出的交互状态。
   */
  const actionDisabled = (el) => {
    if (el.disabled === true) return true;
    if (String(el.getAttribute?.("aria-disabled") || "").toLowerCase() === "true") return true;
    if (el.closest?.("[inert]")) return true;
    try {
      return getComputedStyle(el).pointerEvents === "none";
    } catch {
      return false;
    }
  };

  /* 组件库常把同一颗原生按钮的外壳、按钮本体和文字 span 都做成可聚焦的
     “button” 类节点。把三层都列出来会让上层依次点同一位置，真正的按钮反而排到
     轮次上限以后。只要非原生动作节点包着、或住在一个真正的交互控件里，就把动作
     归到那个语义最强的控件；没有原生后代的旧式 div 按钮仍然保留。 */
  const NATIVE_ACTION =
    'button, a[href], input[type="button"], input[type="submit"], input[type="reset"], [role="button"], [role="link"], [role="tab"]';
  const nestedActionDuplicate = (el, role) => {
    if (!['button', 'link', 'tab'].includes(role) || el.matches?.(NATIVE_ACTION)) return false;
    return !!el.closest?.(NATIVE_ACTION) || !!el.querySelector?.(NATIVE_ACTION);
  };

  /* 编号会因 sticky header、响应式副本和页面重绘而变化，不能拿编号当动作身份。
     这条 DOM 路径只在相邻几轮内比较，不持久化、不进日志；id 优先，否则使用稳定的
     同级位置。页面重绘后找不到时执行器仍按本轮编号失败关闭。 */
  const actionIdOf = (el) => {
    const parts = [];
    for (let node = el; node && node.nodeType === 1 && parts.length < 8; node = node.parentElement) {
      if (node.id) {
        parts.push(`${node.tagName.toLowerCase()}#${node.id}`);
        break;
      }
      const parent = node.parentElement;
      const index = parent ? [...parent.children].indexOf(node) + 1 : 1;
      parts.push(`${node.tagName.toLowerCase()}:${index}`);
    }
    return parts.reverse().join('>');
  };

  /* ---- 走一遍 ------------------------------------------------------------- */

  /* 先把候选全收下来、还不编号。编号要等裁完再打——超过上限时按「谁更要紧」裁，
     不能按文档顺序砍：招聘站的岗位页动辄上百个导航与页脚链接排在表单前面，
     照文档顺序砍到九十条，砍掉的正好是申请表本身。2026.08.18 在 Databricks 那张
     Greenhouse 表上实测到的就是这一种，读回来九十条里一格能填的都没有。 */
  const cand = [];
  const seenRadio = new Set();
  /* 这是一次性扫描，普通 Map 不会产生长期引用；不用 WeakMap 是因为部分浏览器的
     受限页面执行上下文根本不暴露该构造器，本地 jsdom 不会暴露这个差异。 */
  const radioGroupIds = new Map();
  let radioGroupSeq = 0;
  const radioKey = (el) => {
    const name = el.getAttribute("name") || "";
    if (name) return `name:${name}`;
    const group = el.closest?.('[role="radiogroup"]');
    if (!group) return "";
    if (!radioGroupIds.has(group)) radioGroupIds.set(group, ++radioGroupSeq);
    return `aria:${radioGroupIds.get(group)}`;
  };
  const radioMates = (el) => {
    const name = el.getAttribute("name") || "";
    if (name) return every.filter((x) => x.tagName === "INPUT" && x.type === "radio" && x.getAttribute("name") === name);
    const group = el.closest?.('[role="radiogroup"]');
    return group ? [...group.querySelectorAll('input[type="radio"], [role="radio"]')] : [el];
  };
  /** 可填的控件有几个。决定「进入申请表」那类按钮准不准点。按全部候选算，不按裁完的算 */
  let fillable = 0;

  /* 先清掉上一轮的两种记号：页面可能已经换了一批控件，旧记号留着会让 pageDo 找到
     一个早就不在表单里的元素。
     展开记号（data-gr-obs-open）尤其要清：它按编号找，而编号每一轮重新打——上一轮
     3 号下拉的触发器留着记号，这一轮 3 号换成了别的格子，选下拉那一下就会去点上一轮
     那个触发器，展开的是另一格的浮层，而且从头到尾不报错。 */
  for (const el of every) {
    if (!el.hasAttribute) continue;
    if (!READ_ONLY && el.hasAttribute("data-gr-obs")) el.removeAttribute("data-gr-obs");
    if (!READ_ONLY && el.hasAttribute("data-gr-obs-open")) el.removeAttribute("data-gr-obs-open");
  }

  for (const el of every) {
    /* 硬上限只为不让巨型页面把这一趟拖死，跟给模型看几条是两件事。触顶会在返回值
       里留下 truncated，不能静默包装成“填写完成”。 */
    if (cand.length >= CANDIDATE_MAX) break;
    const role = roleOf(el);
    if (!role) continue;
    if (nestedActionDuplicate(el, role)) continue;

    /* 文件输入框常年是隐藏的（页面画一颗自己的按钮盖在上面），所以它不走可见性检查 */
    if (role !== "file" && !vis(el)) continue;
    if ((role === "button" || role === "link" || role === "tab") && actionDisabled(el)) continue;
    if (el.disabled === true && role !== "button") continue;

    /* 自绘下拉常常在真控件旁边再摆一个透明的代理输入框，专门用来触发浏览器的必填
       提示（react-select 的 requiredInput 就是这样）。它有宽度、算「可见」，但人
       根本填不了——留着会在清单上多出一格空壳，模型还会认真去答。
       勾选框和单选钮不走这道：它们本来就常被做成透明的，样式画在旁边的标签上。 */
    if (role === "text" || role === "textarea" || role === "rich" || role === "combo") {
      const box = el.getBoundingClientRect();
      if (getComputedStyle(el).opacity === "0" || box.height <= 2 || box.width <= 2) continue;
    }

    if (role === "text" && searchBox(el)) continue;

    /* 同一组单选钮只留一条：它们问的是同一个问题，逐个列出来会把清单撑爆，
       模型还会以为有八个问题要答。选项在 options 里给全。 */
    if (role === "radio") {
      const g = radioKey(el);
      if (g && seenRadio.has(g)) continue;
      if (g) seenRadio.add(g);
    }

    /* 按钮和链接的名字只取它自己身上的，不往上找容器文字。
       labelOf 最后那条回退是给自绘表单的格子准备的（标签只是控件上面一个 div），
       用在按钮上会把整块面板的文字当成按钮名——腾讯招聘的分享面板里九颗按钮于是
       全叫「方式1:复制岗位链接 点击复…」，清单被这九条塞满，模型还得逐条读。
       名字取不到的按钮对模型没有用处，直接不列。 */
    const ownName = (x) =>
      clean(x.innerText || x.value) ||
      clean(x.getAttribute("aria-label")) ||
      clean(x.getAttribute("title")) ||
      clean(x.querySelector?.("img[alt]")?.getAttribute("alt"));
    const structuralMeta = role === "button" || role === "link" || role === "tab" ? null : structuralMetaOf(el);
    const baseName = role === "button" || role === "link" || role === "tab" ? ownName(el) : labelOf(el);
    /* 一个字段标题下有多个可填子控件时，把稳定的视觉顺序交给模型。日期范围、电话区号、
       复合地址都属于这一类；只写四遍“起止时间”，模型无法知道哪格是开始年或结束月。 */
    const name =
      structuralMeta && structuralMeta.title === baseName && structuralMeta.parts > 1 && structuralMeta.part > 0
        ? `${baseName}（第 ${structuralMeta.part}/${structuralMeta.parts} 项）`
        : baseName;
    if ((role === "button" || role === "link" || role === "tab") && !name) continue;
    const group = role === "check" || role === "radio" ? groupOf(el) : "";

    /* 按钮、链接、标签页只留看起来像动作的那些：有文字、不太长。
       一段话不是按钮名；导航栏那一串「首页 关于我们 联系我们」留着也只占提示词的地方。 */
    if ((role === "button" || role === "link" || role === "tab") && name.length > 40) continue;

    let kind = role;
    let trigger = null;
    if (kind === "text" || kind === "rich" || kind === "combo") {
      const t = comboTrigger(el, kind);
      if (t) {
        trigger = t;
        kind = "combo";
      }
    }

    /* 选项。原生下拉直接读，单选钮读同组的每一个。
       自绘下拉的选项要展开才看得到，这里给不出——模型先看标签答，答不中我们把
       真实选项回给它，下一轮它照着选。 */
    let options = [];
    if (kind === "select") {
      options = [...el.options].map((o) => clean(o.textContent) || o.value).filter(Boolean).slice(0, 50);
    } else if (kind === "radio") {
      const mates = radioMates(el);
      options = mates.map((r) => labelOf(r)).filter(Boolean).slice(0, 50);
    }

    /* ---- 这一条能不能动 ---------------------------------------------------- */
    let risk = "";
    const txt = kind === "button" ? clean(el.innerText || el.value || name) : name;
    if (kind === "button" || kind === "link") {
      /* 顺序就是严重程度。子串那一档也标 submit：模型看到的清单必须和执行器的判断
         一致，否则它会一直去点一颗永远点不动的按钮，而清单上没有任何警示。 */
      if (tight(NEVER_CLICK, txt) || SUBMITISH.test(txt)) risk = "submit";
      else if (tight(ENTER_ONLY_WHEN_EMPTY, txt) || ENTERISH.test(txt)) risk = "enter";
      else if (el.type === "submit") risk = "maybe-submit";
    } else if (el.type === "password") {
      risk = "password";
    } else if (CAPTCHA.test(`${name} ${group} ${el.getAttribute("placeholder") || ""} ${el.getAttribute("name") || ""}`)) {
      risk = "captcha";
    } else if ((kind === "check" || kind === "radio") && CONSENT.test(`${name} ${group}`)) {
      risk = "consent";
    } else if (SENSITIVE.test(`${name} ${group}`)) {
      risk = "sensitive";
    }

    const fills = kind !== "button" && kind !== "link" && kind !== "tab";
    if (fills && !risk) fillable++;

    cand.push({ el, trigger, kind, name, group, options, risk, fills, fieldRequired: structuralMeta?.required === true });
  }

  /* 裁到上限。优先级：能填的格子 → 带标记的按钮（进表键、提交键）→ 其余按钮 →
     链接和标签页。裁完回到文档顺序再编号，编号仍然是从上到下数下来的。 */
  let kept = cand;
  if (cand.length > MAX) {
    const rank = (c) => (c.fills ? 0 : c.risk ? 1 : c.kind === "button" ? 2 : 3);
    kept = cand
      .map((c, i) => ({ c, i }))
      .sort((a, b) => rank(a.c) - rank(b.c) || a.i - b.i)
      .slice(0, MAX)
      .sort((a, b) => a.i - b.i)
      .map((x) => x.c);
  }

  /* 详情页可能同时有订阅邮箱、站内搜索等别的表单。全页只要出现一个 input 就禁止
     “申请职位”，会让这种岗位永远进不去；反过来，申请表内部同名按钮又必须拦住。
     按实际 DOM 归属判断：同一个 form/role=form/申请表容器，或按钮的直接父容器里
     已有字段，才把它视为表单内动作。 */
  const entrySharesFields = (entry) => {
    const roots = [];
    if (entry.form) roots.push(entry.form);
    const declared = entry.closest?.(
      "form, [role='form'], [data-form], [class*='application-form' i], [class*='apply-form' i], [id*='application-form' i], [id*='apply-form' i]"
    );
    if (declared && !roots.includes(declared)) roots.push(declared);
    const parent = entry.parentElement;
    if (parent && !["BODY", "HTML"].includes(parent.tagName) && !roots.includes(parent)) roots.push(parent);
    return roots.some((root) => cand.some((c) => c.fills && root.contains?.(c.el)));
  };

  const items = [];
  let n = 0;
  for (const { el, trigger, kind, name, group, options, risk, fieldRequired } of kept) {
    if (!READ_ONLY) {
      el.setAttribute("data-gr-obs", String(n));
      if (trigger && trigger !== el) trigger.setAttribute("data-gr-obs-open", String(n));
    }

    const one = { n, role: kind, name };
    /* 字段也带相邻观察间稳定的 DOM 身份。长表单、动态新增经历和重复字段会改变当轮
       编号，只靠“第几个同名字段”会把新一页的公司名并到上一页。 */
    one.actionId = actionIdOf(el);
    if (group && group !== name) one.group = group;
    const context = contextOf(el, name);
    if (context && context !== group) one.context = context;
    const inputType = String(el.type || "").toLowerCase();
    if (inputType && !["text", "textarea", "select-one"].includes(inputType)) one.inputType = inputType;
    const autocomplete = clean(el.getAttribute?.("autocomplete"));
    if (autocomplete && autocomplete !== "off") one.autocomplete = autocomplete;
    const now =
      kind === "radio"
        ? (() => {
            const selected = radioMates(el).find(
              (r) => r.checked === true || String(r.getAttribute?.("aria-checked") || "").toLowerCase() === "true"
            );
            return selected ? labelOf(selected) : "";
          })()
        : kind === "check"
          ? el.checked === true || String(el.getAttribute?.("aria-checked") || "").toLowerCase() === "true"
            ? "on"
            : ""
        : kind === "rich"
          ? clean(el.innerText)
          : kind === "combo"
            ? clean(el.value) || clean(trigger && trigger.innerText)
            : String(el.value || "").slice(0, 300);
    /* 密码、验证码、身份信息、条款选择只报告“这里需要用户处理”，绝不把页面里的
       现值带回 Greenroom。尤其在登录交接期间，上层会定时只读复检；用户此时正在
       招聘网站里输入密码或短信码，轮询不能把这些字符顺手序列化出去。 */
    if (now && !risk) one.value = now;
    if (options.length) one.options = options;
    if (fieldRequired || el.required === true || el.getAttribute("aria-required") === "true" || /\*/.test(name)) one.required = true;
    if (el.disabled === true) one.disabled = true;
    if (el.readOnly === true && kind !== "combo") one.readonly = true;
    if (risk) one.risk = risk;
    if (risk === "enter") one.entrySafe = !entrySharesFields(el);
    if (kind === "file") one.accept = el.getAttribute("accept") || "";
    items.push(one);
    n++;
  }

  /* ---- 整页的信号 ---------------------------------------------------------
     这几条不认站点，判出来交给上层摊给人看，不在这里替他做决定。 */
  /* 正文不能走上面的 clean：clean 是给标签用的，硬截到 150 字。Moka 的登录弹窗挂在
     一千多字 JD 后面；拿 clean 处理整页，永远读不到末尾的「请先登录」，又会把登录墙
     当申请表。整页只做空白归一，最后再按自己的 6000 字上限截断。 */
  const bodyText = (document.body ? document.body.innerText : "").replace(/\s+/g, " ").trim().slice(0, 6000);
  const notice = [];
  const flag = (k) => {
    if (!notice.includes(k)) notice.push(k);
  };

  /* 验证码只报「要他动手的那一种」。reCAPTCHA v3 是无感的，页面右下角挂一枚徽标，
     用户什么都不用做——把它也报出来，等于每投一家都提示一句「还有一道验证要你过」。 */
  const realCaptcha = every.some((el) => {
    if (!el.matches) return false;
    try {
      if (
        !el.matches(
          'iframe[src*="recaptcha"], iframe[src*="hcaptcha"], iframe[src*="turnstile"], .g-recaptcha, .h-captcha, [class*="captcha" i], [id*="captcha" i]'
        )
      )
        return false;
    } catch {
      /* matches 在个别元素上会抛（页面自己覆写过原型）。抛了就当它不是验证码——
         这条判断只用来提示「有一道验证要你过」，判漏最多少提示一句。 */
      return false;
    }
    if (!vis(el)) return false;
    if (el.closest(".grecaptcha-badge, [class*='badge' i]")) return false;
    const cls = typeof el.className === "string" ? el.className : "";
    if (/badge|logo|error|response/i.test(cls)) return false;
    if (/size=invisible/i.test(el.getAttribute("src") || "")) return false;
    const r = el.getBoundingClientRect();
    return r.width >= 60 && r.height >= 60;
  });
  if (
    items.some((x) => x.risk === "captcha") ||
    realCaptcha ||
    /我不是机器人|i'm not a robot|请完成人机验证|请拖动滑块|verify you are human/i.test(bodyText)
  )
    flag("captcha");

  /* 要先登录。国内网申的主流写法里根本没有密码框——手机号加验证码就登进去了，
     还常常写着「首次登录会自动创建新账号」。只认密码框的话，这类页面会被当成申请表。
     有的登录页干脆什么控件都不摆，只有一张二维码：那就按地址和标题认，前提是
     这一页一个可填控件都没有（申请表挂在 /login/apply 这类路径下的站是有的）。 */
  const loginPath = /(^|[/.])(login|signin|sign-in|sso|passport|auth)([/.?]|$)/i.test(location.pathname + location.search);
  const loginTitle = /登\s*录|注\s*册|\bsign ?in\b|\blog ?in\b/i.test(document.title || "");
  const loginGateText =
    /请先登录|请登录后|登录后再|首次登录|自动创建新账号|获取验证码|发送验证码|短信验证码|未注册的手机号|扫码登录|微信登录|sign in to apply|log in to apply|please sign in/i.test(
      bodyText
    );
  if (
    items.some((x) => x.risk === "password") ||
    ((loginPath || loginTitle) && !fillable) ||
    loginGateText
  )
    flag("account");

  if (/不再接受申请|已停止招聘|职位已关闭|该职位已下线|申请已截止|报名已结束|no longer accepting|position (is )?closed|this job is closed/i.test(bodyText))
    flag("closed");

  /* 已经交出去了。翻页点错的唯一兜底——上层看到它必须立刻停手 */
  if (
    /提交成功|投递成功|申请成功|申请已提交|已收到你的申请|感谢你的申请|感谢您的申请|application (has been )?(submitted|received)|thank you for applying|thanks for applying|we('| ha)ve received your application/i.test(
      bodyText
    )
  )
    flag("sent");

  return {
    url: location.href,
    title: document.title || "",
    items,
    fillable,
    truncated: cand.length >= CANDIDATE_MAX || cand.length > MAX,
    observed: items.length,
    candidates: cand.length,
    notice,
    /* 这一页本身就是登录页（按网址和标题判，不按控件判）。
       上层要它是因为：登录页上往往有一两个能填的控件（手机号那一格），光看「有没有
       可填控件」判不出来，于是会把一张登录表当成申请表交给模型去答。网址是这件事上
       最硬的证据。 */
    login: loginPath || loginTitle || loginGateText,
    text: bodyText.slice(0, TEXT),
  };
}

/* ============================================================================
   动
   ============================================================================ */

/**
 * 按编号动手。一条一条来，每条回一句成没成。
 *
 * @param {{ n:number, do:"fill"|"click"|"choose"|"check"|"upload"|"scroll", value?:string, on?:boolean, risk?:string }[]} steps
 * @param {{ fillable?: number, filledAny?: boolean }} opt
 *   fillable  整个标签页此刻有多少可填控件。
 *   filledAny 这一轮代填有没有已经往表里写进过东西。终审页上没有可填控件，
 *             光看 fillable 判不出「再点一下就交出去了」，要靠这一件。
 *   为什么要外面告诉我们：这段代码只跑在一帧里，数得到的只有本帧。申请表装在 iframe 里
 *   而「立即投递」画在外层主帧上的页面是存在的——只按本帧数，主帧数出 0，那一下就放过去了，
 *   而它按下去就是把 iframe 里那张已经填好的表交出去。所以拦提交这道闸取两者的大值。
 */
export async function pageDo(steps, opt = {}) {
  const out = [];
  let wrote = opt.filledAny === true;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const clean = (s) => (s || "").replace(/\s+/g, " ").trim();
  const squash = (s) => clean(s).replace(/\s+/g, "").toLowerCase();
  const tight = (re, txt) => re.test(txt) || re.test(String(txt || "").replace(/\s+/g, ""));

  /* 这四条和文件顶部那四条必须一字不差。这个函数是注进页面里执行的，拿不到模块
     作用域，只能各写一份；两边写歪了，清单上的警示和真正拦不拦就对不上。
     scripts/check-apply-agent.mjs 有一条断言专门盯这件事。 */
  const NEVER =
    /^(submit|submit application|submit my application|send application|confirm submit|finish and submit|提交|提交申请|确认提交|确定提交|确认无误并提交|完成提交|提交并投递|确认投递|确定投递)$/i;
  const SUBMITISH =
    /(提交|完成申请|确认申请|交简历|递交简历|submit|send\s*application|complete\s*application|finish\s*application)/i;
  const ENTER =
    /^(apply|apply now|apply for this job|apply to this job|start application|start your application|i'm interested|投递|投递简历|投递该职位|投递此职位|立即投递|马上投递|我要投递|申请|申请职位|申请岗位|申请该职位|立即申请|马上申请|我要申请|应聘|立即应聘|我要应聘|报名|立即报名|加入我们|加入我们吧)$/i;
  const ENTERISH = /(投递|申请|应聘|报名|\bapply\b)/i;
  /** 表单写入后仍允许的页面推进动作。其余未知按钮一律交给本人，避免非中英文站点用
      type=button 画最终提交时绕过提交词表。 */
  const SAFE_NAV =
    /^(下一步|继续|保存并继续|保存后继续|上一步|返回|添加|新增|添加一段|新增一段|预览|核对|next|continue|save( and)? continue|previous|back|add( another| experience| education| project)?|review|preview|weiter|zurück|suivant|continuer|précédent|siguiente|continuar|anterior|próximo|continuar|voltar|次へ|続行|戻る|다음|계속|이전)$/i;
  const SENSITIVE =
    /(性别|民族|政治面貌|党团|婚姻|婚育|生育|生理|残疾|残障|健康状况|病史|退伍|退役|兵役|宗教|信仰|性取向|身高|体重|户口|籍贯|身份证|证件号|出生日期|生日|年龄|gender|sex|ethnic|race|veteran|disabilit|marital|neurodiver|religio|sexual ?orientation|\bage\b|birth ?date|date ?of ?birth)/i;
  const CONSENT =
    /(同意|授权|承诺|知悉|已阅读|阅读并|同步更新|同步.*简历|隐私政策|隐私条款|用户协议|服务条款|保密协议|个人信息处理|真实性声明|i agree|i consent|i accept|i acknowledge|i certify|privacy policy|terms of|terms and conditions|consent to)/i;
  const CAPTCHA = /(验证码|图形验证|滑动验证|verif(y|ication) ?code|captcha|security ?code|smscode|checkcode)/i;

  const securityText = (el) => {
    const labels = el.labels ? [...el.labels].map((x) => clean(x.innerText || x.textContent)).join(" ") : "";
    const wrapping = clean(el.closest?.("label")?.innerText || "");
    let structural = "";
    let node = el.parentElement;
    for (let up = 0; node && up < 9 && !structural; up++, node = node.parentElement) {
      const controlCount =
        node.querySelectorAll?.("input, textarea, select, [contenteditable='true'], [role='combobox']").length || 0;
      const fieldLike = /field|question|form[-_ ]?item|control/i.test(String(node.className || ""));
      if (controlCount > 2 && !fieldLike) continue;
      for (const child of node.children ? [...node.children] : []) {
        if (child === el || child.contains?.(el) || !child.matches) continue;
        const semantic = child.matches("legend, [data-label], [data-title], [class*='title' i], [class*='label' i]");
        const fieldHeading = child.matches("h1, h2, h3, h4") && /field|question|form[-_ ]?item|control/i.test(String(node.className || ""));
        if (!semantic && !fieldHeading) continue;
        structural = clean(child.getAttribute?.("data-label") || child.getAttribute?.("data-title") || child.innerText || child.textContent);
        if (structural) break;
      }
    }
    return clean(
      [
        labels,
        wrapping,
        structural,
        el.getAttribute?.("aria-label"),
        el.getAttribute?.("placeholder"),
        el.getAttribute?.("name"),
        el.getAttribute?.("id"),
        el.getAttribute?.("autocomplete"),
      ]
        .filter(Boolean)
        .join(" ")
    );
  };

  /** 最终执行边界自己重判，不能只相信模型看到的 risk 或上一轮观察结果。 */
  const blockedRisk = (el, step) => {
    const declared = String(step.risk || "");
    if (["password", "captcha", "consent", "sensitive", "submit", "maybe-submit"].includes(declared)) return declared;
    const type = String(el.type || "").toLowerCase();
    const text = securityText(el);
    if (type === "password") return "password";
    if (CAPTCHA.test(text)) return "captcha";
    if (
      (type === "checkbox" || type === "radio" || ["checkbox", "radio", "switch"].includes(el.getAttribute?.("role"))) &&
      CONSENT.test(text)
    )
      return "consent";
    if (SENSITIVE.test(text)) return "sensitive";
    if (step.do === "click" && type === "submit") return "maybe-submit";
    return "";
  };

  /** 最后一刻再核对一次。观察后页面可能重画，旧编号指到的元素也可能刚被禁用或遮住。 */
  const actionProblem = (el) => {
    if (!el.isConnected) return "gone";
    if (el.disabled === true) return "disabled";
    if (String(el.getAttribute?.("aria-disabled") || "").toLowerCase() === "true") return "disabled";
    if (el.closest?.("[inert]")) return "disabled";
    try {
      const st = getComputedStyle(el);
      if (st.display === "none" || st.visibility === "hidden" || st.pointerEvents === "none") return "not-interactive";
      const rect = el.getBoundingClientRect();
      if (rect.width <= 2 || rect.height <= 2) return "not-interactive";
      const x = Math.min(innerWidth - 1, Math.max(0, rect.left + rect.width / 2));
      const y = Math.min(innerHeight - 1, Math.max(0, rect.top + rect.height / 2));
      const root = el.getRootNode?.();
      const hit = root?.elementFromPoint?.(x, y) || document.elementFromPoint?.(x, y);
      const composedContains = (outer, node) => {
        for (let cur = node; cur; cur = cur.parentNode || cur.host) if (cur === outer) return true;
        return false;
      };
      /* 命中自己、子节点或包着自己的 label 都可点击；命中无关浮层说明人此刻也点不到。
         这对应 browser-use watchdog 的几何与遮挡核验，但保持在用户当前 Chrome 中完成。 */
      if (hit && !composedContains(el, hit) && !composedContains(hit, el)) return "occluded";
    } catch {
      /* 样式读不到时留给下面的点击与结果复检判断。 */
    }
    return "";
  };

  /* 穿透影子根按记号找回元素。每次都重新查，不把节点存下来：申请表填一格重画一次
     是常事，存下来的那个节点连同它的旧位置一起留在手上，写进去的值没人收。 */
  const find = (n, attr = "data-gr-obs") => {
    const sel = `[${attr}="${CSS.escape(String(n))}"]`;
    const dig = (root, seen) => {
      if (seen.has(root)) return null;
      seen.add(root);
      let hit = null;
      try {
        hit = root.querySelector(sel);
      } catch {
        /* 同上：这一层查不动就当这一层里没有，接着往别的层找。找不到最终会回 gone，
           上层如实报给用户，不会悄悄填到别的格子上。 */
        return null;
      }
      if (hit) return hit;
      for (const el of root.querySelectorAll("*")) {
        if (el.shadowRoot) {
          const deep = dig(el.shadowRoot, seen);
          if (deep) return deep;
        }
      }
      return null;
    };
    return dig(document, new Set());
  };

  /* 这一页此刻还有几个能填的控件。决定「进入申请表」那类按钮准不准点。
     ----------------------------------------------------------------------------
     排除法必须跟 pageObserve 那边一模一样，尤其是**页头搜索框**。它几乎每个招聘站的
     岗位详情页上都有一个，算进来的话「申请岗位」这一下永远被判成「会把表交出去」，
     于是整站填不了——2026.08.18 在腾讯招聘的岗位页上实测到的就是这一种，
     而且报出来的理由是 would-submit，看着像我们在保护他，实际是我们瞎了。 */
  const countFillable = (root = document) => {
    const clean1 = (x) => (x || "").replace(/\s+/g, " ").trim();
    const isSearch = (el) => {
      const hint = `${el.getAttribute("placeholder") || ""} ${el.getAttribute("aria-label") || ""} ${el.name || ""} ${el.id || ""}`;
      if (!/搜索|检索|查找|search|query|keyword|关键词|关键字/i.test(hint)) return false;
      return !!(
        el.closest &&
        el.closest(
          'header, nav, [role="search"], [role="banner"], [role="navigation"], [class*="header" i], [class*="navbar" i], [class*="search" i]'
        )
      );
    };
    let c = 0;
    const dig = (root, depth) => {
      if (depth > 12) return;
      for (const el of root.querySelectorAll("input, textarea, select, [contenteditable='true']")) {
        const t = (el.type || "").toLowerCase();
        if (t === "hidden" || t === "submit" || t === "button" || t === "reset") continue;
        if (el.disabled) continue;
        /* 密码框和验证码我们本来就不填，它们在不在都不改变「这一下会不会提交」 */
        if (t === "password") continue;
        if (/验证码|verif(y|ication) ?code|captcha|smscode|checkcode/i.test(
            clean1(`${el.getAttribute("placeholder") || ""} ${el.getAttribute("name") || ""} ${el.id || ""}`)
          ))
          continue;
        if (isSearch(el)) continue;
        const r = el.getBoundingClientRect();
        const st = getComputedStyle(el);
        if (st.visibility === "hidden" || st.display === "none") continue;
        if (r.width <= 2 && r.height <= 2 && t !== "file") continue;
        /* 自绘下拉旁边那个透明代理输入框：有宽度、算可见，人根本填不了 */
        if (st.opacity === "0" && t !== "file") continue;
        c++;
      }
      for (const el of root.querySelectorAll("*")) if (el.shadowRoot) dig(el.shadowRoot, depth + 1);
    };
    dig(root, 0);
    return c;
  };

  const entrySharesFields = (entry) => {
    const roots = [];
    if (entry.form) roots.push(entry.form);
    const declared = entry.closest?.(
      "form, [role='form'], [data-form], [class*='application-form' i], [class*='apply-form' i], [id*='application-form' i], [id*='apply-form' i]"
    );
    if (declared && !roots.includes(declared)) roots.push(declared);
    const parent = entry.parentElement;
    if (parent && !["BODY", "HTML"].includes(parent.tagName) && !roots.includes(parent)) roots.push(parent);
    return roots.some((root) => countFillable(root) > 0);
  };

  /** React / Vue 自己盯着 value，直接赋值它们认不出来，下一次重绘就把字擦回去。
      走原型上的那个 setter 再派发事件——这是这条路上最容易踩的坑，少了它填进去的
      字看着在、提交时是空的。 */
  const setValue = (el, val) => {
    const proto =
      el instanceof HTMLTextAreaElement
        ? HTMLTextAreaElement.prototype
        : el instanceof HTMLSelectElement
          ? HTMLSelectElement.prototype
          : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
    try {
      el.focus({ preventScroll: true });
    } catch {
      /* 有的控件拒绝聚焦，不影响赋值 */
    }
    if (setter) setter.call(el, val);
    else el.value = val;
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  };

  /** 完整的一下点击。只派发 click 的话，靠 mousedown 展开的浮层不会打开 */
  const realClick = (el) => {
    const r = el.getBoundingClientRect();
    const at = { bubbles: true, cancelable: true, view: window, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 };
    try {
      el.scrollIntoView({ block: "center", behavior: "auto" });
    } catch {
      /* 滚不动就算了，点击本身不依赖它 */
    }
    el.dispatchEvent(new PointerEvent("pointerdown", { ...at, pointerId: 1, isPrimary: true }));
    el.dispatchEvent(new MouseEvent("mousedown", at));
    el.dispatchEvent(new PointerEvent("pointerup", { ...at, pointerId: 1, isPrimary: true }));
    el.dispatchEvent(new MouseEvent("mouseup", at));
    /* click 只能发一次。先 dispatch click 再 el.click 会让 ARIA checkbox、switch 和
       若干自绘单选组件连翻两次，最后又回到原状态，却很难从界面看出原因。 */
    if (typeof el.click === "function") {
      try {
        el.click();
      } catch {
        el.dispatchEvent(new MouseEvent("click", at));
      }
    } else el.dispatchEvent(new MouseEvent("click", at));
  };

  /* ---- 自绘下拉：展开、找选项、选中 ---------------------------------------
     不认站点的做法：点开之后盯住整份文档新冒出来的节点，浮层就在里面。
     组件库把浮层挂到 body 末尾是主流写法（antd、element-plus、MUI 都这样），
     所以在触发器附近找是找不到的。 */
  const chooseCombo = async (el, want) => {
    const trigger = find(el.getAttribute("data-gr-obs"), "data-gr-obs-open") || el;
    const before = clean(el.value || el.innerText);

    /* 盯住新增节点。600 毫秒足够绝大多数浮层画出来 */
    const added = new Set();
    const root = el.getRootNode?.() || document;
    const mo = new MutationObserver((recs) => {
      for (const rec of recs) for (const node of rec.addedNodes) if (node.nodeType === 1) added.add(node);
    });
    mo.observe(root.documentElement || root, { childList: true, subtree: true });

    realClick(trigger);
    /* 能打字的就先打进去筛一遍：选项上千条的城市选择器，不筛出不来 */
    const typeable = el.tagName === "INPUT" && !el.readOnly && el !== trigger;
    if (typeable && want) {
      setValue(el, want);
      el.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, key: want.slice(-1) }));
      el.dispatchEvent(new KeyboardEvent("keyup", { bubbles: true, key: want.slice(-1) }));
    }
    await sleep(420);
    mo.disconnect();

    /* 候选浮层：新增的节点，加上 aria-controls 指着的那个，加上页面上此刻开着的
       listbox。三条都收，去重之后一起找选项。 */
    const pools = [...added];
    const ctl = trigger.getAttribute && trigger.getAttribute("aria-controls");
    if (ctl) {
      const box = root.getElementById?.(ctl) || document.getElementById(ctl);
      if (box) pools.push(box);
    }
    for (const box of root.querySelectorAll('[role="listbox"], [role="menu"], .dropdown-menu, [class*="dropdown" i][class*="open" i]')) {
      pools.push(box);
    }

    const seen = new Set();
    const opts = [];
    for (const pool of pools) {
      if (!pool.querySelectorAll) continue;
      const cands = [pool, ...pool.querySelectorAll('[role="option"], li, [class*="option" i], [class*="item" i]')];
      for (const c of cands) {
        if (seen.has(c)) continue;
        seen.add(c);
        if (c.getAttribute && c.getAttribute("aria-disabled") === "true") continue;
        const r = c.getBoundingClientRect();
        if (r.width < 4 || r.height < 4) continue;
        /* 只要叶子：外层容器的 innerText 是所有选项连在一起的一长串 */
        const kids = c.querySelectorAll('[role="option"], li');
        if (kids.length > 0) continue;
        const t = clean(c.innerText || c.textContent);
        if (!t || t.length > 120) continue;
        opts.push({ el: c, text: t });
      }
    }

    if (!opts.length) return { ok: false, why: "no-options" };

    /* 按精确程度依次匹配。宁可回一句「没这一项」，也不要随便挑一个近似的填上去 */
    const w = squash(want);
    let hit =
      opts.find((o) => squash(o.text) === w) ||
      opts.find((o) => squash(o.text).startsWith(w) && w.length >= 2) ||
      opts.find((o) => w.length >= 2 && squash(o.text).includes(w)) ||
      opts.find((o) => squash(o.text).length >= 2 && w.includes(squash(o.text)));

    if (!hit) {
      /* 关掉浮层，免得它挡住下一格 */
      document.body.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
      return { ok: false, why: "no-match", options: opts.map((o) => o.text).slice(0, 50) };
    }

    realClick(hit.el);
    await sleep(260);
    const after = clean(el.value || el.innerText) || clean(trigger.innerText);
    /* 回读核对：显示出来的那一串要跟选中的对上。对不上说明这一下没生效 */
    if (squash(after).includes(squash(hit.text)) || (after && after !== before)) {
      return { ok: true, got: after || hit.text };
    }
    return { ok: false, why: "not-kept", got: after, options: opts.map((o) => o.text).slice(0, 50) };
  };

  /** 单选题是一个“从整组选一项”的动作，不是“把扫描时碰巧排第一的 radio 勾上”。 */
  const chooseRadio = async (el, want) => {
    const name = el.getAttribute?.("name") || "";
    const group = el.closest?.('[role="radiogroup"]');
    const mates = name
      ? [...document.querySelectorAll(`input[type="radio"][name="${CSS.escape(name)}"]`)]
      : group
        ? [...group.querySelectorAll('input[type="radio"], [role="radio"]')]
        : [el];
    const label = (r) => {
      const explicit = r.labels ? [...r.labels].map((x) => clean(x.innerText || x.textContent)).join(" ") : "";
      return explicit || clean(r.getAttribute?.("aria-label") || r.innerText || r.value || "");
    };
    const w = squash(want);
    const hit =
      mates.find((r) => squash(label(r)) === w || squash(r.value || "") === w) ||
      mates.find((r) => w.length >= 2 && squash(label(r)).includes(w));
    if (!hit) return { ok: false, why: "no-match", options: mates.map(label).filter(Boolean).slice(0, 50) };
    realClick(hit);
    await sleep(80);
    const checked = hit.checked === true || String(hit.getAttribute?.("aria-checked") || "").toLowerCase() === "true";
    return checked
      ? { ok: true, got: label(hit) || String(hit.value || "") }
      : { ok: false, why: "not-kept", got: "", options: mates.map(label).filter(Boolean).slice(0, 50) };
  };

  /* ---- 逐条执行 ------------------------------------------------------------ */

  for (const step of Array.isArray(steps) ? steps : []) {
    const n = step.n;
    const act = step.do;
    const el = find(n);
    if (!el) {
      out.push({ n, ok: false, why: "gone" });
      continue;
    }
    const name = clean(el.innerText || el.value || el.getAttribute("aria-label") || "");

    try {
      const risk = blockedRisk(el, step);
      /* submit / maybe-submit 还要结合按钮文字和页面是否已有表单，才能给上层
         稳定返回 is-submit / would-submit。这里不能像密码、验证码、同意条款那样
         提前返回，否则安全拦截虽然生效，上层却只拿到含糊的 maybe-submit。 */
      if (risk && risk !== "submit" && risk !== "maybe-submit") {
        out.push({ n, ok: false, why: risk });
        continue;
      }
      if (act === "click") {
        try {
          el.scrollIntoView({ block: "center", behavior: "auto" });
          await sleep(40);
        } catch {
          /* 滚动失败时仍由下面的交互状态与结果复检失败关闭。 */
        }
        const problem = actionProblem(el);
        if (problem) {
          out.push({ n, ok: false, why: problem });
          continue;
        }
        /* 四道闸 --------------------------------------------------------------
           一、整串就是提交词，永不点。
           二、名字里带「提交 / submit / 完成申请」这类词，永不点，也不看这一页有
               没有可填控件。原来只有整串相等那一道，于是「确认无误，提交申请」和
               「Submit application →」都点穿了，页面当场变成「提交成功」。
           三、「立即投递」这类词在岗位页上是「调出申请表」，在填好的表单上就是
               「交出去」。同一个词两种后果，所以判据不看词，看两件事：这一页此刻
               有没有可填的控件，以及这一轮代填有没有已经往表里写过东西。
           四、type=submit 的按钮，同上两个判据。

           第二个判据（这一轮写过东西没有）是为终审页加的：那一页一个可填控件都没有，
           只按「可填控件数」判，所有闸门在最该收紧的一页上全部放行。 */
        if (risk === "submit" || tight(NEVER, name) || SUBMITISH.test(name)) {
          out.push({ n, ok: false, why: "is-submit" });
          continue;
        }
        const fillableNow = Math.max(countFillable(), Number(opt.fillable) || 0);
        if (
          (step.risk === "enter" || tight(ENTER, name) || ENTERISH.test(name)) &&
          (entrySharesFields(el) || wrote)
        ) {
          out.push({ n, ok: false, why: "would-submit" });
          continue;
        }
        if ((risk === "maybe-submit" || el.type === "submit") && (fillableNow > 0 || wrote)) {
          out.push({ n, ok: false, why: "would-submit" });
          continue;
        }
        /* 没有可填控件也不能自动点击一个无法确认用途的原生 submit。进入申请表
           应由 risk=enter 的普通按钮或链接完成；这里继续失败关闭。 */
        if (risk === "maybe-submit" || el.type === "submit") {
          out.push({ n, ok: false, why: "maybe-submit" });
          continue;
        }
        if (wrote && el.getAttribute?.("role") !== "tab" && !tight(SAFE_NAV, name)) {
          out.push({ n, ok: false, why: "would-submit" });
          continue;
        }
        window.__grStage?.focus?.(n);
        realClick(el);
        window.__grStage?.pulse?.();
        await sleep(step.wait || 900);
        out.push({ n, ok: true, url: location.href });
        continue;
      }

      if (risk) {
        out.push({ n, ok: false, why: risk });
        continue;
      }

      if (act === "fill") {
        const val = String(step.value ?? "");
        if (el.type === "password") {
          out.push({ n, ok: false, why: "password" });
          continue;
        }
        window.__grStage?.focus?.(n);
        if (el.isContentEditable) {
          el.focus();
          el.innerHTML = "";
          el.append(document.createTextNode(val));
          el.dispatchEvent(new InputEvent("input", { bubbles: true, data: val }));
          const ok = clean(el.innerText) === clean(val);
          if (ok) wrote = true;
          out.push({ n, ok, got: clean(el.innerText) });
          continue;
        }
        if (el.tagName === "SELECT") {
          const opt = [...el.options].find((o) => squash(o.textContent) === squash(val) || o.value === val) ||
            [...el.options].find((o) => squash(o.textContent).includes(squash(val)) && squash(val).length >= 2);
          if (!opt) {
            out.push({ n, ok: false, why: "no-match", options: [...el.options].map((o) => clean(o.textContent)).slice(0, 50) });
            continue;
          }
          el.value = opt.value;
          el.dispatchEvent(new Event("input", { bubbles: true }));
          el.dispatchEvent(new Event("change", { bubbles: true }));
          const ok = el.value === opt.value;
          if (ok) wrote = true;
          out.push({ n, ok, got: clean(opt.textContent) });
          continue;
        }
        setValue(el, val);
        /* 有的表单只在失焦时才把值收进自己的状态里 */
        el.dispatchEvent(new Event("blur", { bubbles: true }));
        await sleep(60);
        const got = String(el.value || "");
        const ok = got === val;
        if (ok) wrote = true;
        out.push({ n, ok, got: got.slice(0, 200), why: ok ? undefined : "not-kept" });
        continue;
      }

      if (act === "choose") {
        window.__grStage?.focus?.(n);
        const r = (el.type || "").toLowerCase() === "radio" || el.getAttribute?.("role") === "radio"
          ? await chooseRadio(el, String(step.value ?? ""))
          : await chooseCombo(el, String(step.value ?? ""));
        if (r.ok) wrote = true;
        out.push({ n, ...r });
        continue;
      }

      if (act === "check") {
        const on = step.on !== false;
        const checked = () =>
          el.checked === true || String(el.getAttribute?.("aria-checked") || "").toLowerCase() === "true";
        if (checked() === on) {
          out.push({ n, ok: true, got: on ? "on" : "" });
          continue;
        }
        window.__grStage?.focus?.(n);
        realClick(el);
        await sleep(80);
        /* 点不动就直接赋值——有的实现把真控件藏起来、只在标签上响应 */
        if (checked() !== on && el.tagName === "INPUT" && (el.type || "").toLowerCase() === "checkbox") {
          el.checked = on;
          el.dispatchEvent(new Event("input", { bubbles: true }));
          el.dispatchEvent(new Event("change", { bubbles: true }));
        }
        const kept = checked();
        if (kept === on) wrote = true;
        out.push({ n, ok: kept === on, got: kept ? "on" : "", why: kept === on ? undefined : "not-kept" });
        continue;
      }

      if (act === "upload") {
        /* 模型只挑「哪一格要简历」，文件本身由上层给——它读不到用户的文件，
           也不该读得到。 */
        const f = step.file;
        if (!f || !f.b64) {
          out.push({ n, ok: false, why: "no-file" });
          continue;
        }
        if ((el.type || "").toLowerCase() !== "file") {
          out.push({ n, ok: false, why: "not-file" });
          continue;
        }
        const bin = atob(f.b64);
        const buf = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
        const file = new File([buf], f.name, { type: f.mime || "application/octet-stream" });
        const dt = new DataTransfer();
        dt.items.add(file);
        el.files = dt.files;
        el.dispatchEvent(new Event("input", { bubbles: true }));
        el.dispatchEvent(new Event("change", { bubbles: true }));
        /* 自绘的拖放区常常只听 drop，不听 file input 的 change。多派发一次 drop，
           两种写法都能接住；派发失败不算错，上面那条才是主路。 */
        const zone = el.closest("[class*=drop], [class*=upload], label") || el.parentElement;
        if (zone) {
          try {
            zone.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: dt }));
          } catch {
            /* 有的浏览器不让自己造 DragEvent，忽略 */
          }
        }
        const got = el.files && el.files[0] ? el.files[0].name : "";
        if (got === f.name) wrote = true;
        out.push({ n, ok: got === f.name, got, why: got === f.name ? undefined : "not-kept" });
        continue;
      }

      if (act === "scroll") {
        el.scrollIntoView({ block: "center", behavior: "auto" });
        out.push({ n, ok: true });
        continue;
      }

      out.push({ n, ok: false, why: "unknown-action" });
    } catch (e) {
      out.push({ n, ok: false, why: String((e && e.message) || e).slice(0, 120) });
    }
  }

  return { results: out, url: location.href };
}
