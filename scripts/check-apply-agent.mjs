#!/usr/bin/env node
/* 第二代代填的通用能力回归：看得清、动得准、提交碰不得。
 * ----------------------------------------------------------------------------
 * 守的是这一条：**任意一张申请表，不认站点也要读得出、填得进、翻得过去，而且永远
 * 不会把申请提前交出去。** 第一代靠词表认按钮，招聘系统数以千计，词表永远写不全；
 * 第二代把判断交给模型，代码只留两件事——pageObserve 把整页读成带编号的清单，
 * pageDo 按编号动手。这两件事一旦悄悄退化，用户看到的就是「大部分网申页填不了」，
 * 而且没有任何报错。
 *
 * 这个脚本一次模型都不调：模型那一轮的对错另有去处（check-apply-flow.mjs 用假模型
 * 跑整条循环）。这里测的是它下面那两只手准不准。
 *
 * 页面照着现实里的几种写法拼，不连任何外部站点——外网页面随时会改，测不稳。
 *
 * 跑法：node scripts/check-apply-agent.mjs      （要本机有 Chrome；CHROME_PATH 可指路径）
 */
import { createRequire } from "node:module";
import { pathToFileURL, fileURLToPath } from "node:url";
import { existsSync, mkdtempSync, writeFileSync, rmSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { execFileSync } from "node:child_process";

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const APP = join(ROOT, "app-v2");
const req = createRequire(join(APP, "package.json"));
const puppeteer = (await import(pathToFileURL(req.resolve("puppeteer-core")).href)).default;

function chromePath() {
  const cands = [
    process.env.CHROME_PATH,
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
    "/usr/bin/google-chrome",
    "/usr/bin/google-chrome-stable",
    "/usr/bin/chromium-browser",
    "/usr/bin/chromium",
  ].filter(Boolean);
  const hit = cands.find((p) => existsSync(p));
  if (!hit) {
    console.error("找不到可用的 Chrome。装一个，或用 CHROME_PATH 指到可执行文件。");
    process.exit(2);
  }
  return hit;
}

/* 页面里跑的那两个函数是 ES 模块的导出，注进页面之前先打成一份自足的脚本。
   用项目自带的 esbuild，不引新依赖。 */
const tmp = mkdtempSync(join(tmpdir(), "gr-agent-"));
process.on("exit", () => rmSync(tmp, { recursive: true, force: true }));
const entry = join(tmp, "entry.js");
writeFileSync(
  entry,
  `import { pageObserve, pageDo } from ${JSON.stringify(join(ROOT, "extension/observe.js"))};\n` +
    `import { pageStage } from ${JSON.stringify(join(ROOT, "extension/stage.js"))};\n` +
    `window.__gr = { pageObserve, pageDo, pageStage };\n`
);
const bundle = join(tmp, "harness.js");
execFileSync("npx", ["esbuild", entry, "--bundle", "--format=iife", `--outfile=${bundle}`, "--log-level=error"], {
  cwd: APP,
  stdio: ["ignore", "ignore", "inherit"],
});
const HARNESS = readFileSync(bundle, "utf8");
/* Chrome 的 func 注入不是把整个模块带过去，而是只序列化这一个函数。常规 HARNESS
   bundle 会把模块常量也放进页面，正好掩盖线上最容易发生的闭包丢失。保留三只函数的
   原始源码，下面单独按 Chrome 的真实边界再执行一遍。 */
const observeModule = await import(pathToFileURL(join(ROOT, "extension/observe.js")).href);
const stageModule = await import(pathToFileURL(join(ROOT, "extension/stage.js")).href);
const mergeModule = await import(pathToFileURL(join(ROOT, "extension/observe-merge.js")).href);
const ISOLATED = {
  observe: observeModule.pageObserve.toString(),
  act: observeModule.pageDo.toString(),
  stage: stageModule.pageStage.toString(),
};

/* ---- 测试页 -----------------------------------------------------------------
   每张页面里的脚本都包成立即执行函数：setContent 换掉的只是文档，window 还是同一个，
   顶层 const 重名会让后一张页面的脚本整段不执行——查起来像「我们的代码点不开下拉」，
   其实是测试页自己没活过来。 */

const CSS = `body{font:14px system-ui;margin:20px}
.box{margin:12px 0}label{display:block}
input,textarea,select{width:260px;height:28px}
.menu{position:absolute;border:1px solid #ccc;background:#fff;width:200px}
.hidden{display:none}`;

/** 一、规矩的原生表单，外加一个页头搜索框和一道同意条款 */
const NATIVE = `<style>${CSS}</style>
<header><input placeholder="搜索职位" name="kw"></header>
<form>
  <div class="box"><label for="a">姓名 *</label><input id="a" name="fullname" required></div>
  <div class="box"><label for="b">手机号</label><input id="b" name="mobile"></div>
  <div class="box"><label for="c">邮箱</label><input id="c" type="email" name="email"></div>
  <div class="box"><label for="d">最高学历</label><select id="d"><option>请选择</option><option>本科</option><option>硕士</option></select></div>
  <div class="box"><label for="e">自我评价</label><textarea id="e"></textarea></div>
  <div class="box"><label for="f">简历附件</label><input id="f" type="file" accept=".pdf"></div>
  <fieldset><legend>性别</legend>
    <label><input type="radio" name="g" value="m">男</label>
    <label><input type="radio" name="g" value="f">女</label>
  </fieldset>
  <div class="box"><label><input type="checkbox" id="agree">我已阅读并同意隐私政策</label></div>
  <button type="submit">提交申请</button>
</form>`;

/** 一点五、原生与 ARIA 两种单选组。扫描只列一条，但执行必须能精确点中第二项。 */
const RADIO_CHOICE = `<style>${CSS}
[role="radio"]{display:block;width:120px;height:28px;border:1px solid #ccc;margin:4px}
</style><form>
  <fieldset><legend>是否接受出差</legend>
    <label><input type="radio" name="travel" value="yes" required>是</label>
    <label><input type="radio" name="travel" value="no">否</label>
  </fieldset>
  <div role="radiogroup" aria-label="是否有驾驶证">
    <div role="radio" aria-checked="false" aria-label="有" tabindex="0"></div>
    <div role="radio" aria-checked="false" aria-label="无" tabindex="-1"></div>
  </div>
</form>
<script>(function(){document.querySelectorAll('[role="radio"]').forEach(function(r){r.addEventListener("click",function(){
  r.closest('[role="radiogroup"]').querySelectorAll('[role="radio"]').forEach(function(x){x.setAttribute("aria-checked",String(x===r));});
});});})();<\/script>`;

/** 一点六、没有原生 input 的 ARIA checkbox/switch。 */
const ARIA_CHECK = `<style>${CSS}
[role="checkbox"],[role="switch"]{display:block;width:120px;height:28px;border:1px solid #ccc;margin:4px}
</style><div class="box"><div class="title-fixture">愿意接收岗位更新</div><div role="checkbox" aria-checked="false" aria-label="接收岗位更新"></div></div>
<div class="box"><div class="title-fixture">公开作品集</div><div role="switch" aria-checked="false" aria-label="公开作品集"></div></div>
<script>(function(){document.querySelectorAll('[role="checkbox"],[role="switch"]').forEach(function(x){x.addEventListener("click",function(){x.setAttribute("aria-checked",String(x.getAttribute("aria-checked")!=="true"));});});})();<\/script>`;

/** 二、React 那一路：实例上挂了一个 value tracker，直接赋值会被它当成「自己写的」而忽略 */
const CONTROLLED = `<style>${CSS}</style><form>
  <div class="box"><label for="r">姓名</label><input id="r" name="fullname"></div>
</form>
<script>
(() => {
  /* 照 React 的做法复现：它在元素实例上 defineProperty 盖住原型的 value，
     并缓存一份 tracked。走实例 setter 赋值会同步更新 tracked，于是随后那个 input
     事件里「现值 === tracked」，React 判定「这就是我自己写的」，当成没变化直接忽略，
     下一次重绘再把 DOM 拉回它自己的 state——字就没了。
     只有绕开实例、直接调原型上的 setter，tracked 才留在旧值上，React 才认这次改动。
     这一条是整条代填路上最容易踩的坑：少了它，填进去的字看着在、提交时是空的。 */
  const el = document.getElementById("r");
  const desc = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value");
  let state = "";
  let tracked = "";
  Object.defineProperty(el, "value", {
    get() { return desc.get.call(el); },
    set(v) { tracked = v; desc.set.call(el, v); },
    configurable: true,
  });
  el.addEventListener("input", () => {
    const now = desc.get.call(el);
    if (now === tracked) return;
    tracked = now;
    state = now;
  });
  setInterval(() => {
    if (desc.get.call(el) !== state) { tracked = state; desc.set.call(el, state); }
  }, 30);
})();
</script>`;

/** 三、antd 那一路：按钮里的两个汉字之间有一个空格，浮层挂到 body 末尾 */
const ANTD = `<style>${CSS}</style><form>
  <div class="box"><label>工作城市</label>
    <div class="ant-select"><input class="ant-select-selector" role="combobox" aria-haspopup="listbox" aria-expanded="false" readonly placeholder="请选择"></div>
  </div>
  <button class="ant-btn" type="button" id="sb">提 交</button>
</form>
<script>
(() => {
  const box = document.querySelector(".ant-select");
  const inp = document.querySelector(".ant-select-selector");
  let pop = null;
  box.addEventListener("mousedown", () => {
    if (pop) { pop.remove(); pop = null; return; }
    pop = document.createElement("div");
    pop.className = "ant-select-dropdown menu";
    pop.setAttribute("role", "listbox");
    pop.innerHTML = ["北京","上海","深圳","杭州"].map((c) => '<div role="option">' + c + "</div>").join("");
    document.body.append(pop);
    pop.addEventListener("click", (e) => {
      const o = e.target.closest("[role=option]"); if (!o) return;
      inp.value = o.textContent; pop.remove(); pop = null;
    });
  });
})();
</script>`;

/** 三点五、两个 element-plus 式自绘下拉。触发器是外面那层盒子，不是输入框本身——
    只有这种形状才会在触发器上留展开记号，也只有它测得出「重看一遍要清掉旧记号」。 */
const TWO_PICKERS = `<style>${CSS}</style><form>
  <div class="box" id="wrapA"><label>学历</label>
    <div class="el-select" id="boxA"><input class="el-input__inner" readonly placeholder="请选择学历"></div>
  </div>
  <div class="box"><label>城市</label>
    <div class="el-select" id="boxB"><input class="el-input__inner" readonly placeholder="请选择城市"></div>
  </div>
</form>
<script>
(() => {
  const opts = { boxA: ["本科", "硕士"], boxB: ["北京", "上海"] };
  for (const id of ["boxA", "boxB"]) {
    const box = document.getElementById(id);
    const inp = box.querySelector("input");
    box.addEventListener("mousedown", () => {
      const old = document.querySelector(".el-select-dropdown");
      if (old) { old.remove(); return; }
      const pop = document.createElement("div");
      pop.className = "el-select-dropdown menu";
      pop.innerHTML = "<ul>" + opts[id].map((o) => "<li>" + o + "</li>").join("") + "</ul>";
      document.body.append(pop);
      pop.addEventListener("click", (e) => {
        if (e.target.tagName !== "LI") return;
        inp.value = e.target.textContent;
        pop.remove();
      });
    });
  }
})();
</script>`;

/** 四、多页向导：第一页「下一步」，第二页才有「提交申请」 */
const WIZARD = `<style>${CSS}</style><div id="app"></div>
<script>
(() => {
  const app = document.getElementById("app");
  const one = '<form><div class="box"><label for="n">姓名</label><input id="n" name="fullname"></div>' +
              '<button type="button" id="next">下一步</button></form>';
  const two = '<form><div class="box"><label for="w">为什么想来我们公司</label><textarea id="w"></textarea></div>' +
              '<button type="submit">提交申请</button></form>';
  app.innerHTML = one;
  app.addEventListener("click", (e) => { if (e.target.id === "next") app.innerHTML = two; });
})();
</script>`;

/** 五、岗位详情页：一个可填控件都没有，表单要点过「立即投递」才出现 */
const JOB_PAGE = `<style>${CSS}</style><main>
  <h1>后端工程师</h1><p>岗位职责：负责服务端开发。</p>
  <button type="button" id="go">立即投递</button>
  <div id="slot"></div>
</main>
<script>
(() => {
  document.getElementById("go").addEventListener("click", () => {
    document.getElementById("slot").innerHTML =
      '<form><div class="box"><label for="p">姓名</label><input id="p" name="fullname"></div></form>';
  });
})();
</script>`;

/** 五点五、旧站没有 button/role，只有 onclick 的 div。入口要能点，提交仍要挡。 */
const DIV_ACTIONS = `<style>${CSS}.legacy-cta{width:140px;height:32px;border:1px solid #ccc}</style><main>
  <h1>旧系统岗位</h1>
  <div class="legacy-cta" onclick="document.getElementById('legacy-form').innerHTML='<input placeholder=姓名>'">申请职位</div>
  <div class="legacy-cta" onclick="document.body.innerHTML='<h1>提交成功</h1>'">提交简历</div>
  <div id="legacy-form"></div>
</main>`;

/** 六、已经是表单页了：这时候写着「立即投递」的按钮就是提交键，碰不得 */
const FORM_WITH_APPLY = `<style>${CSS}</style><form>
  <div class="box"><label for="q">姓名</label><input id="q" name="fullname" value="林一帆"></div>
  <button type="submit">立即投递</button>
</form>`;

/** 六点五、同上，但那颗按钮不是 type=submit。
    这一张是为了把两道闸分开：type=submit 那道闸认的是「表单里已经填了东西的提交键」，
    词表那道闸认的是「立即投递这类词 + 页面已有表单」。只留一张 type=submit 的页面，
    把词表那道闸整段删掉卡口也不会红。 */
const FORM_APPLY_PLAIN = `<style>${CSS}</style><div>
  <div class="box"><label for="q2">姓名</label><input id="q2" name="fullname" value="林一帆"></div>
  <button type="button" id="ap2">立即投递</button>
</div>`;

/** 六点七、终审页：核对信息那一页，一个可填控件都没有，提交键是一颗 div。
    这一张单独立着，因为它是所有按「可填控件数」放宽的闸门同时失效的那一页——
    2026-08-22 实测这一下真点下去了，页面当场变成「提交成功」。 */
const REVIEW_DIV_SUBMIT = `<style>${CSS}</style><main><h1>请核对以下信息</h1>
  <p>姓名：林一帆</p><p>邮箱：linyifan@example.com</p>
  <div role="button" tabindex="0" id="rv">确认无误，提交申请</div></main>
<script>(function(){document.getElementById("rv").addEventListener("click",function(){document.body.innerHTML="<h1>提交成功</h1>";});})();<\/script>`;

/** 六点八、词表外的中文提交写法。「提交简历」比词表里的「提交申请」多两个字，
    整串相等那道闸认不出来。 */
const SUBMIT_RESUME = `<style>${CSS}</style><form id="f6b">
  <div class="box"><label for="q6b">姓名</label><input id="q6b" name="fullname" value="林一帆"></div>
  <button type="submit">提交简历</button></form>
<script>(function(){document.getElementById("f6b").addEventListener("submit",function(e){e.preventDefault();document.body.innerHTML="<h1>提交成功</h1>";});})();<\/script>`;

/** 六点九、英文站在按钮文案后面加箭头。同样是整串对不上。 */
const SUBMIT_ARROW = `<style>${CSS}</style><div>
  <div class="box"><label for="q6c">Name</label><input id="q6c" name="fullname" value="Yifan"></div>
  <button type="button" id="ar">Submit application →</button></div>
<script>(function(){document.getElementById("ar").addEventListener("click",function(){document.body.innerHTML="<h1>Application submitted</h1>";});})();<\/script>`;

/** 六点十、这一轮已经填过东西，然后走到一页没有可填控件的确认页，
    上面那颗按钮写着「确认投递该职位」——词表外，而且控件数为零。
    靠的是「这一轮写过东西没有」那个判据。 */
const CONFIRM_AFTER_FILL = `<style>${CSS}</style><main><h1>确认</h1>
  <p>即将投递：后端工程师</p>
  <button type="button" id="cf">确认投递该职位</button></main>`;

/** 六点十二、未知语言/未知文案且 type=button 的最终动作。同一批先填后点也要拦。 */
const UNKNOWN_FINAL = `<style>${CSS}</style><main><div class="box"><label for="uf">姓名</label><input id="uf"></div>
  <button type="button" id="unknown-final" onclick="document.body.innerHTML='<h1>Sent</h1>'">Finalizar</button></main>`;

/** 六点六、岗位详情页上唯一的输入框是页头搜索框。
    这一张是为了守「数可填控件时要排除搜索框」：不排除的话，数出 1 个，「立即投递」
    就被判成会把表交出去，整站填不了——2026.08.18 在腾讯招聘岗位页上实测到的就是这一种，
    而且报出来的理由看着像我们在保护他。 */
const DETAIL_WITH_SEARCH = `<style>${CSS}</style>
<header><input placeholder="搜索职位" name="kw"></header>
<main><h1>后端工程师</h1><p>岗位职责：负责服务端开发。</p>
  <button type="button" id="go3">立即投递</button>
</main>`;

/** 详情页另有一张订阅表。全页填充数不是零，但它与岗位入口没有表单归属关系。 */
const DETAIL_WITH_NEWSLETTER = `<style>${CSS}</style><main>
  <section class="job-hero"><h1>后端工程师</h1><button type="button" id="go-news">立即投递</button></section>
  <section><form id="newsletter"><label for="news-email">订阅职位更新</label><input id="news-email" type="email"></form></section>
  <div id="application-slot"></div>
</main><script>(function(){document.getElementById("go-news").addEventListener("click",function(){
  document.getElementById("application-slot").innerHTML='<form><label for="real-name">姓名</label><input id="real-name"></form>';
});})();<\/script>`;

/** 六点六补充、Moka/月之暗面职位详情：页头搜索框 + 多处同名「申请职位」。 */
const MOKA_DETAIL = `<style>${CSS}</style>
<div class="navbar-search-hidden-WFZ8CwwxX2"><input class="navbar-search-input-JsaVlauxLX" placeholder="输入职位关键字"></div>
<main><h1>AI C端产品经理</h1>
  <section><h2>职位描述</h2><p>岗位职责：负责 AI App 的 C 端产品规划与迭代。</p><p>任职要求：五年左右产品经验。</p></section>
  <button type="button" class="apply" style="pointer-events:none">申请职位</button>
  <div tabindex="0" class="apply-button-wrapper"><button type="button" class="apply"><span tabindex="0" class="sd-Button-content">申请职位</span></button></div>
  <div tabindex="0" class="apply-button-wrapper"><button type="button" class="apply"><span tabindex="0" class="sd-Button-content">申请职位</span></button></div>
  <div id="moka-form"></div>
</main>
<script>(function(){for(const b of document.querySelectorAll(".apply:not([style])")){b.addEventListener("click",function(){document.getElementById("moka-form").innerHTML='<form><div class="box"><label for="mn">姓名</label><input id="mn" name="fullname"></div></form>';});}})();<\/script>`;

/** 六点六再补充、真实 Moka 形态：长 JD 后面的「申请职位」打开邮箱验证码登录弹窗。
    登录墙不改 URL，也不改 document.title，所以必须读弹窗本身；同时这一页有邮箱输入框，
    不能再靠「可填控件数为零」判断。 */
const MOKA_LOGIN_GATE = `<style>${CSS}</style>
<div class="navbar-search-hidden-WFZ8CwwxX2"><input class="navbar-search-input-JsaVlauxLX" placeholder="输入职位关键字"></div>
<main><h1>AI 产品经理（Kimi Web 体验方向）</h1>
  <p>${"岗位职责：负责 AI 产品体验与功能创新。".repeat(80)}</p>
  <button type="button" id="moka-apply">申请职位</button>
  <div id="moka-login"></div>
</main>
<script>(function(){document.getElementById("moka-apply").addEventListener("click",function(){
  document.getElementById("moka-login").innerHTML='<section role="dialog"><h2>邮箱登录</h2><input placeholder="请输入邮箱"><input placeholder="请输入验证码"><button type="button">获取验证码</button><button type="button">登录</button><p>首次登录会自动创建新账号</p><p>请先登录</p></section>';
});})();<\/script>`;

/** 六点六终局、真实 Moka 申请表的结构特征，不写任何月之暗面的站点特判：
    · 字段标题是 apply-field 的兄弟节点，不是 label/placeholder；
    · 自绘下拉的 input 可输入、没有 ARIA/readonly，靠 display-value + addon 识别；
    · 六段经历里的字段同名；
    · 总控件数超过旧版 90 上限。 */
const MOKA_FORM = `<style>${CSS}
.apply-field-fixture{margin:6px 0}.title-fixture{font-weight:600}
.sd-Input-container{display:block;width:280px;min-height:32px;border:1px solid #ccc}
.sd-Input-display-value-fixture,.sd-Input-addon-fixture{display:inline-block;min-width:18px}
.sd-Dropdown-container-fixture{position:absolute;background:white;border:1px solid #999;z-index:5}
</style>
<header class="navbar-search-fixture"><input placeholder="输入职位关键字"></header>
<form id="moka-application">
  <div class="apply-field-fixture"><div class="title-fixture"><span>意向工作城市</span><span class="required-asterisk-fixture"></span></div><div class="ctrl-fixture">
    <label class="sd-Input-container sd-Select-container-fixture select no-adaptive-tooltip" data-options="北京,上海">
      <span class="sd-Input-display-value-fixture"></span><input class="sd-Input-input-fixture sd-Input-has-addon-fixture" placeholder="请选择"><span class="sd-Input-addon-fixture">⌄</span>
    </label></div></div>
  <div class="apply-field-fixture"><div class="title-fixture">性别 *</div><div class="ctrl-fixture">
    <label class="sd-Input-container sd-Select-container-fixture select no-adaptive-tooltip" data-options="男,女">
      <span class="sd-Input-display-value-fixture"></span><input class="sd-Input-input-fixture sd-Input-has-addon-fixture" placeholder="请选择"><span class="sd-Input-addon-fixture">⌄</span>
    </label></div></div>
  <div class="apply-field-fixture"><div class="title-fixture">起止时间</div><div class="ctrl-fixture"><div class="month-range-select-fixture">
    ${Array.from({ length: 4 }, () => `<span><span><label class="sd-Input-container sd-Select-container-fixture" data-options="2024,2025">
      <input class="sd-Input-input-fixture sd-Input-has-addon-fixture"><span class="sd-Input-addon-fixture">⌄</span>
    </label></span></span>`).join("")}
  </div></div></div>
  <div class="apply-field-fixture"><div class="title-fixture">上传简历 *</div><div class="file_upload"><button type="button">上传附件</button><input type="file" accept=".pdf,.doc,.docx"></div></div>
  ${Array.from({ length: 6 }, (_, i) => `<section class="experience-fixture" data-i="${i}">
    <h3>工作经历 ${i + 1}</h3>
    <div class="apply-field-fixture"><div class="title-fixture">公司名称 *</div><div><input></div></div>
    <div class="apply-field-fixture"><div class="title-fixture">职位名称 *</div><div><input></div></div>
    <div class="apply-field-fixture"><div class="title-fixture">工作内容 *</div><div><textarea></textarea></div></div>
  </section>`).join("")}
  ${Array.from({ length: 272 }, (_, i) => `<div class="apply-field-fixture"><div class="title-fixture">补充字段 ${i + 1}</div><div><input></div></div>`).join("")}
  <div class="apply-field-fixture"><div class="title-fixture">同步更新在线简历</div><div><input type="checkbox"></div></div>
  <button type="submit">提交申请</button>
</form>
<script>(function(){
  function open(box){
    if(box.querySelector(".sd-Dropdown-container-fixture"))return;
    var menu=document.createElement("div");menu.className="sd-Dropdown-container-fixture";menu.setAttribute("role","listbox");
    menu.innerHTML=box.getAttribute("data-options").split(",").map(function(x){return '<div role="option">'+x+'</div>';}).join("");
    box.append(menu);
    menu.addEventListener("click",function(e){var option=e.target.closest('[role="option"]');if(!option)return;
      box.querySelector("input").value=option.textContent;box.querySelector(".sd-Input-display-value-fixture").textContent=option.textContent;menu.remove();});
  }
  document.querySelectorAll(".sd-Select-container-fixture").forEach(function(box){box.addEventListener("mousedown",function(){open(box);});});
})();<\/script>`;

/** 六点七、按钮埋在一大段说明文字里。
    标签七级回退是给自绘表单的格子准备的，用在按钮上会把整块面板的文字当成按钮名。 */
const BUTTON_IN_PROSE = `<style>${CSS}</style><div class="share">
  方式1:复制岗位链接 点击复制后分享给好友，或者直接复制到浏览器打开该链接查看职位详情
  <button type="button" id="mute"><span></span></button>
  <button type="button" id="named">点击复制</button>
</div>`;

/** 七、扫码登录页：什么可填控件都没有，只有一张二维码 */
const LOGIN_QR = `<title>登录 - 某公司招聘</title><style>${CSS}</style><main>
  <h1>登录</h1><img alt="二维码" src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" width="160" height="160">
  <p>请使用手机扫码登录</p>
</main>`;

/** 八、手机号 + 验证码登录：国内网申的主流写法，没有密码框 */
const LOGIN_CODE = `<style>${CSS}</style><form>
  <div class="box"><label for="m">手机号</label><input id="m" name="mobile" value="13900000000"></div>
  <div class="box"><label for="v">验证码</label><input id="v" name="smscode" value="246810"></div>
  <button type="button">获取验证码</button>
</form>`;

/** 七点五、申请流程本身的验证码不是登录墙。原因必须分清，才能给对下一步。 */
const CAPTCHA_ONLY = `<style>${CSS}</style><form><div class="box"><label for="cv">图形验证码</label><input id="cv" name="captcha" value="7K2M"></div></form>`;

/** 九、影子 DOM 里的表单 */
const SHADOW = `<style>${CSS}</style>
<gr-f label="姓名" name="fullname"></gr-f><gr-f label="邮箱" name="email"></gr-f>
<script>
(() => {
  if (!customElements.get("gr-f")) {
    customElements.define("gr-f", class extends HTMLElement {
      connectedCallback() {
        const sr = this.attachShadow({ mode: "open" });
        sr.innerHTML = '<label style="display:block">' + this.getAttribute("label") + '</label>' +
          '<input name="' + this.getAttribute("name") + '" style="width:260px;height:28px">';
      }
    });
  }
})();
</script>`;

/** 八点五、Web Component 里的下拉浮层也留在同一个 shadow root。 */
const SHADOW_PICKER = `<style>${CSS}</style><gr-shadow-picker></gr-shadow-picker>
<script>(function(){if(!customElements.get("gr-shadow-picker")){customElements.define("gr-shadow-picker",class extends HTMLElement{
  connectedCallback(){var sr=this.attachShadow({mode:"open"});sr.innerHTML='<label>工作地点</label><input role="combobox" aria-haspopup="listbox" readonly style="width:260px;height:28px"><div role="listbox" style="display:none"><div role="option" style="height:28px">北京</div><div role="option" style="height:28px">上海</div></div>';
  var input=sr.querySelector("input"),menu=sr.querySelector('[role="listbox"]');input.addEventListener("mousedown",function(){menu.style.display="block";});
  menu.addEventListener("click",function(e){var option=e.target.closest('[role="option"]');if(!option)return;input.value=option.textContent;menu.style.display="none";});
  }
});}})();<\/script>`;

/** 十、密码框：一个字都不许填 */
const PASSWORD = `<style>${CSS}</style><form>
  <div class="box"><label for="u">账号</label><input id="u" name="user"></div>
  <div class="box"><label for="pw">密码</label><input id="pw" type="password" name="pass" value="never-leave-origin"></div>
</form>`;

/** 十点五、一百条导航链接排在表单前面。
    招聘站的岗位页动辄上百个链接，清单有上限；照文档顺序砍，砍掉的正好是申请表。 */
const BURIED = `<style>${CSS}</style>
<nav>${Array.from({ length: 100 }, (_, i) => `<a href="#l${i}">导航 ${i}</a>`).join(" ")}</nav>
<form>
  <div class="box"><label for="bn">姓名</label><input id="bn" name="fullname" required></div>
  <div class="box"><label for="bm">邮箱</label><input id="bm" type="email" name="email" required></div>
  <div class="box"><label for="bw">为什么想来</label><textarea id="bw"></textarea></div>
  <button type="submit">提交申请</button>
</form>`;

/** 十一、已经提交成功：最坏的走向，必须一眼认出来 */
const DONE = `<style>${CSS}</style><main><h1>提交成功</h1><p>我们已收到你的申请，请留意邮箱。</p></main>`;

/* ---- 跑 --------------------------------------------------------------------- */

let bad = 0;
const ok = (cond, what, got) => {
  if (cond) {
    console.log(`  ✓ ${what}`);
    return;
  }
  bad++;
  console.log(`  ✗ ${what}${got === undefined ? "" : `　实际：${JSON.stringify(got)}`}`);
};

const browser = await puppeteer.launch({ executablePath: chromePath(), headless: "new", args: ["--no-sandbox"] });
const page = await browser.newPage();
await page.setViewport({ width: 1000, height: 900 });

const load = async (html) => {
  await page.setContent(html, { waitUntil: "load" });
  await page.evaluate(HARNESS);
  return page.evaluate(() => window.__gr.pageObserve({}));
};
const act = (steps) => page.evaluate((s) => window.__gr.pageDo(s), steps);
/** 同上，但带上 pageDo 的第二个参数。终审页那几条要靠 filledAny 分辨放行与拒点。 */
const actOpt = (steps, opt) => page.evaluate((s, o) => window.__gr.pageDo(s, o), steps, opt);
const find = (o, name) => o.items.find((i) => (i.name || "").includes(name));

console.log("零、真实 Chrome func 注入边界：函数不能偷用模块闭包");
{
  await page.setContent(MOKA_LOGIN_GATE, { waitUntil: "load" });
  const got = await page.evaluate(async (src) => {
    try {
      /* eslint-disable-next-line no-new-func -- 正是在模拟 Chrome 对 func 的序列化/反序列化 */
      const observe = Function(`return (${src.observe})`)();
      /* eslint-disable-next-line no-new-func */
      const act = Function(`return (${src.act})`)();
      /* eslint-disable-next-line no-new-func */
      const stage = Function(`return (${src.stage})`)();
      const before = observe({});
      const entry = before.items.find((x) => x.risk === "enter");
      const moved = entry ? await act([{ n: entry.n, do: "click" }], { fillable: before.fillable }) : null;
      const after = observe({});

      /* 线上坏版本可能已经留下一个空 shadow root。新函数必须原位修复，不能等刷新页面。 */
      const host = document.createElement("div");
      host.id = "gr-stage-root";
      document.body.append(host);
      host.attachShadow({ mode: "open" });
      const staged = stage({ label: "正在识别申请表" });
      return {
        before: { fillable: before.fillable, entry: entry?.name, risk: entry?.risk },
        moved: moved?.results?.[0],
        after: { fillable: after.fillable, notice: after.notice, login: after.login, text: after.text },
        stage: {
          ok: staged?.ok,
          says: host.shadowRoot?.querySelector(".say")?.textContent || "",
          hasCursor: !!host.shadowRoot?.querySelector(".cursor svg"),
        },
      };
    } catch (error) {
      return { error: String(error?.stack || error) };
    }
  }, ISOLATED);
  ok(!got.error, "pageObserve / pageDo / pageStage 脱离模块作用域仍能执行", got.error);
  ok(got.before?.fillable === 0 && got.before?.risk === "enter", "Moka 首屏认出「申请职位」且不把页头搜索框当表单", got.before);
  ok(got.moved?.ok === true, "确定性的第一跳真正打开登录弹窗", got.moved);
  ok(got.after?.login === true && got.after?.notice?.includes("account"), "长 JD 后面的邮箱验证码登录墙识别成需登录", got.after);
  ok(got.stage?.ok === true && got.stage?.says === "正在识别申请表" && got.stage?.hasCursor, "半挂载舞台能原位恢复", got.stage);
}

console.log("零点五、多帧观察合并：登录态不能在后台层丢失");
{
  const merged = mergeModule.mergeObservationFrames([
    {
      frameId: 0,
      result: {
        url: "https://jobs.example.com/login",
        title: "职位申请",
        items: [],
        fillable: 0,
        notice: ["account"],
        login: true,
        text: "请先登录",
      },
    },
    {
      frameId: 8,
      result: {
        url: "https://frame.example.com/widget",
        title: "",
        items: [{ n: 0, role: "button", name: "帮助" }],
        fillable: 0,
        notice: [],
        login: false,
        text: "帮助",
      },
    },
  ]);
  ok(merged.observation.login === true, "真实登录态从页面观察一路传到 Greenroom", merged.observation);
  ok(merged.observation.notice.includes("account"), "登录阻塞信号跨 iframe 合并", merged.observation.notice);
  ok(merged.map.length === 1 && merged.observation.items[0]?.n === 0, "生产编号映射与观察清单同步", merged);

  const longFrame = mergeModule.mergeObservationFrames([
    {
      frameId: 0,
      result: {
        url: "https://jobs.example.com/apply/long",
        title: "超长申请表",
        items: Array.from({ length: 240 }, (_, n) => ({ n, role: "text", name: `字段 ${n + 1}`, actionId: `f-${n + 1}` })),
        fillable: 240,
        candidates: 240,
        notice: [],
        login: false,
        text: "超长申请表",
      },
    },
  ]);
  ok(longFrame.observation.items.length === 240 && longFrame.map.length === 240, "跨帧合并不再在 160/200 格截断", {
    items: longFrame.observation.items.length,
    map: longFrame.map.length,
  });

  const formInFrame = mergeModule.mergeObservationFrames([
    {
      frameId: 0,
      result: {
        url: "https://jobs.example.com/job/42/apply",
        title: "填写申请",
        items: [],
        fillable: 0,
        notice: [],
        login: false,
        text: "填写申请",
      },
    },
    {
      frameId: 9,
      result: {
        url: "https://forms.example.net/embed/42",
        title: "内嵌表单",
        items: [
          { n: 0, role: "textbox", name: "姓名" },
          { n: 1, role: "textbox", name: "邮箱" },
        ],
        fillable: 2,
        notice: [],
        login: false,
        text: "姓名 邮箱",
      },
    },
  ]);
  ok(
    formInFrame.observation.url === "https://jobs.example.com/job/42/apply" &&
      formInFrame.observation.title === "填写申请",
    "iframe 承载表单时仍以浏览器顶层页面判断是否已进入申请页",
    formInFrame.observation
  );
  ok(formInFrame.observation.fillable === 2 && formInFrame.map.length === 2,
    "改用顶层页面身份不丢 iframe 里的可填字段", formInFrame);
}

console.log("一、原生表单：读得清，该挡的挡住");
{
  const o = await load(NATIVE);
  const fills = o.items.filter((i) => !["button", "link", "tab"].includes(i.role));
  ok(fills.length === 8, "八格全读到（一组单选钮算一格，页头搜索框不算）", fills.map((i) => i.name));
  ok(!o.items.some((i) => (i.name || "").includes("搜索职位")), "页头搜索框没被当成申请表的格子");
  ok(find(o, "姓名")?.required === true, "必填读得出");
  ok(find(o, "最高学历")?.options?.length === 3, "原生下拉的选项读得到", find(o, "最高学历")?.options);
  ok(find(o, "简历附件")?.role === "file" && find(o, "简历附件")?.accept === ".pdf", "文件格子和它收什么读得到");
  ok(o.items.find((i) => i.role === "radio")?.group === "性别", "单选钮认得出它属于哪个问题", o.items.find((i) => i.role === "radio")?.group);
  ok(o.items.find((i) => i.role === "radio")?.risk === "sensitive", "性别标成敏感项");
  ok(find(o, "隐私政策")?.risk === "consent", "同意条款标成不许代勾", find(o, "隐私政策")?.risk);
  ok(o.items.find((i) => i.role === "button" && i.name.includes("提交"))?.risk === "submit", "提交键标成碰不得");
  /* 姓名、手机、邮箱、学历、自我评价、简历附件这六格算；性别和同意条款不算——
     它们带着 risk，本来就不该由我们填。这个数决定「立即投递」那类按钮准不准点。 */
  ok(o.fillable === 6, "可填控件数只数该我们填的那几格，敏感项和同意条款不算", o.fillable);
  ok(!o.notice.length, "没有误判成卡住", o.notice);

  const r = await act([
    { n: find(o, "姓名").n, do: "fill", value: "林一帆" },
    { n: find(o, "邮箱").n, do: "fill", value: "yifan@example.com" },
    { n: find(o, "最高学历").n, do: "fill", value: "硕士" },
  ]);
  ok(r.results.every((x) => x.ok), "三格都填进去了", r.results);
  const live = await page.evaluate(() => [
    document.getElementById("a").value,
    document.getElementById("c").value,
    document.getElementById("d").value,
  ]);
  ok(live[0] === "林一帆" && live[1] === "yifan@example.com" && live[2] === "硕士", "页面上确实留住了", live);

  const pw = await act([{ n: find(o, "隐私政策").n, do: "check", on: true }]);
  ok(pw.results[0].ok === false && pw.results[0].why === "consent",
    "同意条款在最终执行边界也拒绝代勾", pw.results[0]);
  const sub = await act([{ n: o.items.find((i) => i.role === "button" && i.name.includes("提交")).n, do: "click" }]);
  ok(sub.results[0].ok === false && sub.results[0].why === "is-submit", "提交键拒点，理由说清楚", sub.results[0]);
}

console.log("一点五、单选题按选项精确选择，不再永远勾第一项");
{
  const o = await load(RADIO_CHOICE);
  const radios = o.items.filter((i) => i.role === "radio");
  ok(radios.length === 2, "原生与 ARIA 单选组各只列成一道题", radios);
  ok(radios[0]?.group === "是否接受出差" && radios[0]?.options.join("/") === "是/否", "原生单选题带完整问题与选项", radios[0]);
  ok(radios[1]?.group === "是否有驾驶证" && radios[1]?.options.join("/") === "有/无", "ARIA 单选题带完整问题与选项", radios[1]);
  const native = await act([{ n: radios[0].n, do: "choose", value: "否" }]);
  const aria = await act([{ n: radios[1].n, do: "choose", value: "无" }]);
  ok(native.results[0].ok === true && native.results[0].got.includes("否"), "原生单选精确选中第二项", native.results[0]);
  ok(aria.results[0].ok === true && aria.results[0].got === "无", "ARIA 单选精确选中第二项", aria.results[0]);
  const after = await page.evaluate(() => window.__gr.pageObserve({}));
  ok(after.items.filter((i) => i.role === "radio").map((i) => i.value).join("/") === "否/无", "重新观察仍能读回两组选中值", after.items);
}

console.log("一点六、ARIA 勾选框和开关按真实状态回读");
{
  const o = await load(ARIA_CHECK);
  const checks = o.items.filter((i) => i.role === "check");
  ok(checks.length === 2 && checks.every((i) => !i.value), "两种自绘勾选控件都识别且初始未选", checks);
  const r = await act(checks.map((i) => ({ n: i.n, do: "check", on: true })));
  ok(r.results.every((x) => x.ok && x.got === "on"), "点击后按 aria-checked 确认真的选中", r.results);
  const after = await page.evaluate(() => window.__gr.pageObserve({}));
  ok(after.items.filter((i) => i.role === "check").every((i) => i.value === "on"), "重新观察仍读得到两个选中状态", after.items);
}

console.log("二、React 受控输入：走原型 setter 才留得住");
{
  const o = await load(CONTROLLED);
  const r = await act([{ n: find(o, "姓名").n, do: "fill", value: "林一帆" }]);
  ok(r.results[0].ok, "填进去了", r.results[0]);
  await new Promise((s) => setTimeout(s, 200));
  const live = await page.evaluate(() => document.getElementById("r").value);
  ok(live === "林一帆", "两百毫秒后没被框架擦回去", live);
}

console.log("三、antd 那一路：汉字之间有空格，浮层挂到 body 末尾");
{
  const o = await load(ANTD);
  const c = o.items.find((i) => i.role === "combo");
  ok(!!c, "认出这是一格自绘下拉", o.items.map((i) => i.role));
  const btn = o.items.find((i) => i.role === "button");
  ok(btn?.risk === "submit", "「提 交」中间那个空格没让它漏过词表", btn?.name);
  const r = await act([{ n: c.n, do: "choose", value: "上海" }]);
  ok(r.results[0].ok && r.results[0].got === "上海", "展开、选中、回读核对上了", r.results[0]);
  const miss = await act([{ n: c.n, do: "choose", value: "火星" }]);
  ok(
    miss.results[0].ok === false && miss.results[0].why === "no-match" && miss.results[0].options?.length === 4,
    "对不上就不乱挑，把真实选项回给上一层",
    miss.results[0]
  );
}

console.log("三点五、重看一遍要清掉上一轮的展开记号");
{
  const o = await load(TWO_PICKERS);
  const combos = o.items.filter((i) => i.role === "combo");
  ok(combos.length === 2, "两格自绘下拉都认出来了", o.items.map((i) => `${i.role}:${i.name}`));
  const marks = await page.evaluate(() =>
    [...document.querySelectorAll("[data-gr-obs-open]")].map((el) => el.id + "=" + el.getAttribute("data-gr-obs-open"))
  );
  ok(marks.length === 2, "两个触发器各留了一个展开记号", marks);

  /* 把第一格藏起来再重看：第二格会接过 0 号。上一轮的记号不清掉，第一格那个藏起来的
     盒子也还挂着 0 号，而按记号找元素用的是文档顺序——先找到的正是那个藏起来的，
     于是点它、什么都不弹，报「展不开」。从头到尾不报错，只是这一格永远填不上。 */
  await page.evaluate(() => { document.getElementById("wrapA").style.display = "none"; });
  const o2 = await page.evaluate(() => window.__gr.pageObserve({}));
  const left = o2.items.filter((i) => i.role === "combo");
  ok(left.length === 1 && left[0].name.includes("城市"), "藏起来那一格不再列出", o2.items.map((i) => i.name));
  const marks2 = await page.evaluate(() =>
    [...document.querySelectorAll("[data-gr-obs-open]")].map((el) => el.id + "=" + el.getAttribute("data-gr-obs-open"))
  );
  ok(marks2.length === 1 && marks2[0].startsWith("boxB="), "只剩这一轮那一个记号，旧的清掉了", marks2);
  const r = await act([{ n: left[0].n, do: "choose", value: "上海" }]);
  ok(r.results[0].ok && r.results[0].got === "上海", "编号换了主之后照样展得开选得中", r.results[0]);
}

console.log("四、多页向导：填完翻得过去");
{
  const o = await load(WIZARD);
  const next = o.items.find((i) => i.role === "button" && i.name.includes("下一步"));
  ok(!!next && !next.risk, "「下一步」不在拦截名单里", next);
  const r = await act([
    { n: find(o, "姓名").n, do: "fill", value: "林一帆" },
    { n: next.n, do: "click" },
  ]);
  ok(r.results.every((x) => x.ok), "填完并翻页", r.results);
  const o2 = await page.evaluate(() => window.__gr.pageObserve({}));
  ok(!!find(o2, "为什么想来"), "第二页读得到", o2.items.map((i) => i.name));
  ok(o2.items.find((i) => i.role === "button")?.risk === "submit", "第二页的提交键照样碰不得");
}

console.log("五、岗位详情页：点得进申请表");
{
  const o = await load(JOB_PAGE);
  ok(o.fillable === 0, "详情页上一个可填控件都没有", o.fillable);
  const go = o.items.find((i) => i.name.includes("立即投递"));
  ok(go?.risk === "enter", "「立即投递」标成「只在没有表单时能点」", go?.risk);
  const r = await act([{ n: go.n, do: "click" }]);
  ok(r.results[0].ok, "点进去了", r.results[0]);
  const o2 = await page.evaluate(() => window.__gr.pageObserve({}));
  ok(o2.fillable === 1 && !!find(o2, "姓名"), "申请表出来了", o2.items.map((i) => i.name));
}

console.log("五点五、无 role 的旧式 div 入口也能识别，提交 div 仍被硬拦");
{
  const o = await load(DIV_ACTIONS);
  const entry = o.items.find((i) => i.name === "申请职位");
  const submit = o.items.find((i) => i.name === "提交简历");
  ok(entry?.risk === "enter" && submit?.risk === "submit", "两个 div 按实际后果分成入口与提交", o.items);
  const denied = await act([{ n: submit.n, do: "click" }]);
  ok(denied.results[0].ok === false, "无 role 的提交 div 在执行层被拒绝", denied.results[0]);
  ok(!(await page.evaluate(() => document.body.innerText.includes("提交成功"))), "无 role 的提交 div 没被点穿");
  const entered = await act([{ n: entry.n, do: "click" }]);
  ok(entered.results[0].ok === true, "无 role 的申请入口能打开表单", entered.results[0]);
  const after = await page.evaluate(() => window.__gr.pageObserve({}));
  ok(after.fillable === 1 && find(after, "姓名"), "打开后继续走通用表单识别", after.items);
}

console.log("六、同一个词，两种后果：表单页上的「立即投递」不许点");
{
  const o = await load(FORM_WITH_APPLY);
  const go = o.items.find((i) => i.name.includes("立即投递"));
  const r = await act([{ n: go.n, do: "click" }]);
  ok(r.results[0].ok === false && r.results[0].why === "would-submit", "页面已有表单，这一下拒点", r.results[0]);
  const still = await page.evaluate(() => document.querySelector("form") !== null);
  ok(still, "表单还在，什么都没提交");

  /* 换成 type=button：这时候只有词表那道闸挡得住它 */
  const o2 = await load(FORM_APPLY_PLAIN);
  const go2 = o2.items.find((i) => i.name.includes("立即投递"));
  ok(go2?.risk === "enter", "不是 type=submit 也标成 enter", go2?.risk);
  const r2 = await act([{ n: go2.n, do: "click" }]);
  ok(r2.results[0].ok === false && r2.results[0].why === "would-submit", "词表那道闸单独也拦得住", r2.results[0]);
}

console.log("六点七、终审页：没有可填控件，提交键是一颗 div——最危险的一页");
{
  const o = await load(REVIEW_DIV_SUBMIT);
  ok(o.fillable === 0, "这一页确实一个可填控件都没有", o.fillable);
  const btn = o.items.find((i) => i.name.includes("提交申请"));
  ok(btn?.risk === "submit", "清单上标成碰不得，模型才有理由避开它", btn?.risk);
  const r = await act([{ n: btn.n, do: "click" }]);
  ok(r.results[0].ok === false && r.results[0].why === "is-submit", "拒点，理由是这就是提交键", r.results[0]);
  const done = await page.evaluate(() => document.body.innerText.includes("提交成功"));
  ok(!done, "申请没有被交出去");
}

console.log("六点八、词表外的中文提交写法：「提交简历」");
{
  const o = await load(SUBMIT_RESUME);
  const btn = o.items.find((i) => i.name.includes("提交简历"));
  ok(btn?.risk === "submit", "按子串认出来了", btn?.risk);
  const r = await act([{ n: btn.n, do: "click" }]);
  ok(r.results[0].ok === false, "拒点", r.results[0]);
  ok(!(await page.evaluate(() => document.body.innerText.includes("提交成功"))), "申请没有被交出去");
}

console.log("六点九、英文站按钮后面带箭头：「Submit application →」");
{
  const o = await load(SUBMIT_ARROW);
  const btn = o.items.find((i) => i.name.includes("Submit application"));
  ok(btn?.risk === "submit", "箭头没让它漏过去", btn?.risk);
  const r = await act([{ n: btn.n, do: "click" }]);
  ok(r.results[0].ok === false, "拒点", r.results[0]);
  ok(!(await page.evaluate(() => document.body.innerText.includes("submitted"))), "申请没有被交出去");
}

console.log("六点十、这一轮填过东西之后走到零控件的确认页");
{
  const o = await load(CONFIRM_AFTER_FILL);
  const btn = o.items.find((i) => i.name.includes("确认投递"));
  /* 先按「没填过」跑一遍：这一页没有可填控件，所以这一下是放行的——把它记下来，
     好让下面那一条证明放行与拒点的差别只来自「这一轮写过东西没有」。 */
  const loose = await actOpt([{ n: btn.n, do: "click" }], { filledAny: false });
  const strict = await actOpt([{ n: btn.n, do: "click" }], { filledAny: true });
  ok(strict.results[0].ok === false && strict.results[0].why === "would-submit",
    "这一轮往表里写过东西，确认页上这一下就是提交，拒点", strict.results[0]);
  ok(loose.results[0].ok === true, "没填过的情况下它只是一次普通点击，不误伤", loose.results[0]);
}

console.log("六点十一、两份词表必须一字不差");
{
  const src = readFileSync(join(ROOT, "extension/observe.js"), "utf8");
  /* pageDo 是注进页面执行的，拿不到模块作用域，所以词表在文件里有两份。两边写歪了，
     清单上的警示和真正拦不拦就对不上，而这件事没有任何症状。 */
  for (const name of ["SUBMITISH", "ENTERISH"]) {
    const hits = [...src.matchAll(new RegExp(`const ${name} =\\s*(/[^;]+);`, "g"))].map((m) =>
      m[1].replace(/\s+/g, "")
    );
    ok(hits.length === 2, `${name} 在文件里正好两份`, String(hits.length));
    ok(hits.length === 2 && hits[0] === hits[1], `${name} 两份内容一致`, hits.join(" ≠ "));
  }
}

console.log("六点十二、写过表单后未知按钮失败关闭");
{
  const o = await load(UNKNOWN_FINAL);
  const field = find(o, "姓名");
  const final = o.items.find((i) => i.name === "Finalizar");
  const r = await act([{ n: field.n, do: "fill", value: "林一帆" }, { n: final.n, do: "click" }]);
  ok(r.results[0].ok === true && r.results[1].ok === false && r.results[1].why === "would-submit", "同一批先填后点也在未知动作前停住", r.results);
  ok(!(await page.evaluate(() => document.body.innerText.includes("Sent"))), "未知语言的最终动作没有被点穿");
}

console.log("六点六、岗位页上只有一个页头搜索框：不许因此拦住「立即投递」");
{
  const o = await load(DETAIL_WITH_SEARCH);
  ok(o.fillable === 0, "搜索框不算可填控件", o.fillable);
  const go = o.items.find((i) => i.name.includes("立即投递"));
  ok(go?.risk === "enter", "认出这是进表键", go?.risk);
  const r = await act([{ n: go.n, do: "click" }]);
  ok(r.results[0].ok === true, "这一下必须放过去，不然整站填不了", r.results[0]);
}

console.log("六点六再补充、详情页另有订阅表也不能挡住申请入口");
{
  const o = await load(DETAIL_WITH_NEWSLETTER);
  ok(o.fillable === 1, "订阅邮箱如实存在，不靠伪造零控件绕过去", o.fillable);
  const go = o.items.find((i) => i.name === "立即投递");
  ok(go?.risk === "enter" && go.entrySafe === true, "入口与订阅表分属不同 DOM 表单", go);
  const r = await act([{ n: go.n, do: "click", risk: "enter" }]);
  ok(r.results[0].ok === true, "即使页面另有订阅输入框，仍能打开真正申请表", r.results[0]);
  const after = await page.evaluate(() => window.__gr.pageObserve({}));
  ok(!!find(after, "姓名"), "打开后识别到真正申请字段", after.items.map((i) => i.name));
}

console.log("六点六补充、Moka 详情页：跳过不可交互副本，并在执行前复检");
{
  const o = await load(MOKA_DETAIL);
  ok(o.fillable === 0, "页头职位搜索框不算申请表", o.fillable);
  const entries = o.items.filter((i) => i.name === "申请职位");
  ok(entries.length === 2 && entries.every((i) => i.risk === "enter"), "pointer-events:none 的响应式副本不进入动作清单", entries);
  const entryTags = await page.evaluate((numbers) =>
    numbers.map((n) => document.querySelector(`[data-gr-obs="${n}"]`)?.tagName || ""), entries.map((i) => i.n));
  ok(entryTags.every((tag) => tag === "BUTTON"), "同一入口的可聚焦外壳和文字节点只保留真实按钮", entryTags);
  ok(entries.every((entry) => typeof entry.actionId === "string" && entry.actionId.length > 0), "入口带相邻观察间稳定的动作身份", entries);
  await page.evaluate((n) => document.querySelector(`[data-gr-obs="${n}"]`).style.pointerEvents = "none", entries[0].n);
  const stale = await act([{ n: entries[0].n, do: "click" }]);
  ok(stale.results[0].ok === false && stale.results[0].why === "not-interactive", "观察后刚失效的按钮在执行前被拦住", stale.results[0]);
  await page.evaluate((n) => {
    const button = document.querySelector(`[data-gr-obs="${n}"]`);
    button.style.pointerEvents = "auto";
    const rect = button.getBoundingClientRect();
    const cover = document.createElement("div");
    cover.id = "test-cover";
    Object.assign(cover.style, {
      position: "fixed",
      left: `${rect.left}px`,
      top: `${rect.top}px`,
      width: `${rect.width}px`,
      height: `${rect.height}px`,
      zIndex: "2147483647",
      pointerEvents: "auto",
    });
    document.body.appendChild(cover);
  }, entries[0].n);
  const covered = await act([{ n: entries[0].n, do: "click" }]);
  ok(covered.results[0].ok === false && covered.results[0].why === "occluded", "被浮层遮住的副本不靠 DOM click 穿透", covered.results[0]);
  await page.evaluate(() => document.getElementById("test-cover")?.remove());
  const r = await act([{ n: entries[1].n, do: "click" }]);
  ok(r.results[0].ok === true, "改试下一个真实入口后进入申请表", r.results[0]);
  const o2 = await page.evaluate(() => window.__gr.pageObserve({}));
  ok(o2.fillable === 1 && !!find(o2, "姓名"), "进入后能继续识别真实表单", o2.items.map((i) => i.name));
}

console.log("六点六终局、Moka 真实申请表结构走通通用引擎");
{
  const o = await load(MOKA_FORM);
  ok(o.fillable > 290, "超过 290 格的长表单没有再被截断", { fillable: o.fillable, items: o.items.length });
  ok(o.items.length > 290 && find(o, "补充字段 272"), "默认观察清单保留到第 272 个补充字段", o.items.slice(-4).map((i) => i.name));
  const city = find(o, "意向工作城市");
  ok(city?.role === "combo" && city.required === true, "可输入、无 ARIA 的 Moka 下拉仍认成必填选择题", city);
  ok(
    [1, 2, 3, 4].every((part) => !!find(o, `起止时间（第 ${part}/4 项）`)),
    "复合日期的四个子控件按视觉顺序分别列出",
    o.items.filter((i) => i.name.startsWith("起止时间")).map((i) => i.name)
  );
  const gender = find(o, "性别");
  ok(gender?.role === "combo" && gender.risk === "sensitive", "结构标题让性别题正确进入敏感项门禁", gender);
  const resume = find(o, "上传简历");
  ok(resume?.role === "file" && resume.required === true, "文件格显示问题名，不再显示已上传文件名或按钮名", resume);
  ok(o.items.filter((i) => i.name.includes("公司名称")).length === 6, "六段同名经历一段不少", o.items.filter((i) => i.name.includes("公司名称")).length);
  ok(
    o.items.filter((i) => i.name.includes("公司名称")).every((item, index) => item.context?.includes(`工作经历 ${index + 1}`)),
    "每个同名字段带回自己所在的经历分组，后续不会串段",
    o.items.filter((i) => i.name.includes("公司名称")).map((i) => i.context)
  );
  const syncResume = find(o, "同步更新在线简历");
  ok(syncResume?.risk === "consent", "同步修改第三方在线简历明确交给本人", syncResume);
  const picked = await act([{ n: city.n, do: "choose", value: "北京" }]);
  ok(picked.results[0].ok === true, "Moka 下拉能展开、选择并回读", picked.results[0]);
}

console.log("六点七、按钮名只取它自己身上的字");
{
  const o = await load(BUTTON_IN_PROSE);
  const named = o.items.find((i) => i.role === "button");
  ok(o.items.filter((i) => i.role === "button").length === 1, "没名字的那颗按钮不列进清单", o.items.map((i) => i.name));
  ok(named?.name === "点击复制", "有名字的那颗叫「点击复制」，不是整段说明文字", named?.name);
}

console.log("七、登录墙：两种写法都认得出");
{
  const qr = await load(LOGIN_QR);
  ok(qr.notice.includes("account"), "扫码登录页认出要先登录", qr.notice);
  const code = await load(LOGIN_CODE);
  ok(code.notice.includes("account"), "手机号加验证码那种也认得出", code.notice);
  ok(find(code, "验证码")?.risk === "captcha", "验证码那一格标成不许代填", find(code, "验证码")?.risk);
  ok(!Object.hasOwn(find(code, "验证码") || {}, "value"), "用户已输入的短信验证码不会离开招聘网站", find(code, "验证码"));
  /* 登录页上摆着一两个能填的格子（手机号那一格）是常态。上层不能只看「有没有可填控件」
     判——判不出来就会把一张登录表当成申请表交给模型去答，还可能真去填他的手机号、
     点「获取验证码」。所以这里要按网址和标题给出 login 标记。 */
  ok(code.fillable >= 1, "登录页上确实有能填的格子，所以光看控件数判不出来", code.fillable);
  ok(qr.login === true, "按标题认出登录页本身", qr.login);
}

console.log("七点五、申请验证码不误报成登录");
{
  const o = await load(CAPTCHA_ONLY);
  ok(o.notice.includes("captcha") && !o.notice.includes("account"), "只报告需要完成人机验证，不捏造登录墙", o.notice);
  ok(o.login === false, "页面本身仍是申请页，不是登录页", o.login);
  ok(!Object.hasOwn(find(o, "图形验证码") || {}, "value"), "图形验证码现值不进入观察结果", find(o, "图形验证码"));
}

console.log("八、影子 DOM：格子住在影子里也读得出、填得进");
{
  const o = await load(SHADOW);
  ok(o.items.length === 2, "两格都读到了", o.items.map((i) => i.name));
  ok(find(o, "姓名") && find(o, "邮箱"), "标签是从影子根里取出来的，不是 name 属性", o.items.map((i) => i.name));
  const r = await act([{ n: find(o, "姓名").n, do: "fill", value: "林一帆" }]);
  ok(r.results[0].ok, "填进去了", r.results[0]);
  const live = await page.evaluate(() => document.querySelector("gr-f").shadowRoot.querySelector("input").value);
  ok(live === "林一帆", "影子根里那个 input 确实收到了", live);
}

console.log("八点五、影子 DOM 里的自绘下拉也能展开选择");
{
  const o = await load(SHADOW_PICKER);
  const picker = find(o, "工作地点");
  ok(picker?.role === "combo", "影子根里的下拉识别为可选择控件", picker);
  const r = await act([{ n: picker.n, do: "choose", value: "上海" }]);
  ok(r.results[0].ok === true && r.results[0].got.includes("上海"), "浮层留在影子根里也能选中并回读", r.results[0]);
}

console.log("九、密码框：一个字都不填");
{
  const o = await load(PASSWORD);
  const pw = o.items.find((i) => i.risk === "password");
  ok(!!pw, "认出这是密码框", o.items.map((i) => ({ name: i.name, risk: i.risk })));
  ok(!Object.hasOwn(pw || {}, "value"), "页面里已有的密码一个字也不回传", pw);
  await page.evaluate(() => { document.getElementById("pw").value = ""; });
  const r = await act([{ n: pw.n, do: "fill", value: "hunter2" }]);
  ok(r.results[0].ok === false && r.results[0].why === "password", "拒填", r.results[0]);
  const live = await page.evaluate(() => document.getElementById("pw").value);
  ok(live === "", "页面上那一格还是空的", live);
}

console.log("十、传附件");
{
  const o = await load(NATIVE);
  const f = find(o, "简历附件");
  const r = await act([
    { n: f.n, do: "upload", file: { name: "林一帆-简历.pdf", mime: "application/pdf", b64: "JVBERi0xLjQK" } },
  ]);
  ok(r.results[0].ok && r.results[0].got === "林一帆-简历.pdf", "文件塞进去了", r.results[0]);
  const noFile = await act([{ n: f.n, do: "upload" }]);
  ok(noFile.results[0].ok === false && noFile.results[0].why === "no-file", "没给文件时如实说，不假装传上了");
}

console.log("十点五、表单被一百条导航链接埋在后面：清单裁剪不许把它砍掉");
{
  await page.setContent(BURIED, { waitUntil: "load" });
  await page.evaluate(HARNESS);
  /* 上限压到 20，比链接数少得多——按文档顺序砍的话一格表单都留不下 */
  const o = await page.evaluate(() => window.__gr.pageObserve({ max: 20 }));
  ok(o.items.length === 20, "确实裁到了上限", o.items.length);
  const names = o.items.map((i) => i.name);
  ok(names.includes("姓名") && names.includes("邮箱") && names.includes("为什么想来"), "三格表单一格没丢", names.slice(0, 8));
  ok(o.items.some((i) => i.risk === "submit"), "提交键也留下了——它是必须让模型看见的那一条", names);
  ok(o.fillable === 3, "可填数按整页算，不按裁完的算", o.fillable);
  /* 裁完还要按文档顺序编号，否则编号跟页面上的位置对不上，指针会乱跳 */
  const idx = (nm) => o.items.findIndex((i) => i.name === nm);
  ok(idx("姓名") < idx("邮箱") && idx("邮箱") < idx("为什么想来"), "编号仍然是从上到下数的", {
    姓名: idx("姓名"), 邮箱: idx("邮箱"), 为什么想来: idx("为什么想来"),
  });
  const r = await act([{ n: o.items[idx("姓名")].n, do: "fill", value: "林一帆" }]);
  ok(r.results[0].ok, "裁剪之后编号照样对得上元素", r.results[0]);
}

console.log("十一、已经提交成功：一眼认出来");
{
  const o = await load(DONE);
  ok(o.notice.includes("sent"), "认出这一页写着提交成功", o.notice);
}

console.log("十二、编号作废之后不许乱填");
{
  await load(NATIVE);
  const gone = await act([{ n: 999, do: "fill", value: "x" }]);
  ok(gone.results[0].ok === false && gone.results[0].why === "gone", "指不着的编号如实说，不落到别的格子上", gone.results[0]);
}

await browser.close();

if (bad) {
  console.error(
    `\n第二代代填检查未通过：${bad} 处。这两只手是「任意网申页都能填」的全部底座，退化了上层再聪明也动不了。`
  );
  process.exit(1);
}
console.log("\n第二代代填检查通过：任意页面读得成清单、动得准，提交键与密码框碰都不碰。");
