#!/usr/bin/env node
/* ============================================================================
   正文链接识别的验收
   ----------------------------------------------------------------------------
   这一段是纯字符串处理，边界多而且每一条都是实测撞出来的，所以卡口写成单测——
   不起浏览器，随时能跑，改一个字符就知道踩没踩回老坑。

   守的是四类：

   一、**中文行文里的标点不许被吃进地址。** 「…abc.html。投了没？」第一版削尾巴，
       削掉「？」之后停在「没」，句号连着后半句一起进了地址。所以中日韩标点直接
       排除在地址字符集之外。
   二、**只有域名的裸文本不许认，明确带路径的要认。** 这样既接住
       app.mokahr.com/apply/... 这种真链接，又不会把 Vue.js、index.html 变成链接。
   三、**芯片文案取解析后的主机名，不取原文。** https://github.com@evil.com 原文
       看着像 GitHub，真实目标是 evil.com；西里尔字母冒充的 аpple.com 转成
       punycode 才现形。这两种一律标成可疑、不给站点图标。
   四、**代码里的网址不是链接。** 反引号在网址之前打开，所以整段落进代码。

   跑法：node scripts/check-linkify.mjs
   ============================================================================ */

import { createRequire } from "node:module";
import { pathToFileURL, fileURLToPath } from "node:url";
import { join, dirname } from "node:path";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

/* 卡口必须查线上那一份，所以直接打包真源码，不另抄一份 JS 副本——副本一定会和
   真代码走散。这两个文件没有任何 import，普通打包就够，不必像 check-pipeline
   那样把依赖换成空模块。 */
async function load() {
  const req = createRequire(join(ROOT, "app-v2", "package.json"));
  const esbuild = await import(pathToFileURL(req.resolve("esbuild")).href);
  const out = await esbuild.build({
    entryPoints: [join(ROOT, "app-v2", "src", "lib", "inline-segment.ts")],
    bundle: true,
    write: false,
    format: "esm",
    platform: "neutral",
    target: "es2022",
    logLevel: "silent",
  });
  const code = out.outputFiles[0].text;
  return await import(`data:text/javascript;base64,${Buffer.from(code).toString("base64")}`);
}

let bad = 0;
const ok = (cond, what, got) => {
  if (cond) console.log(`  ✓ ${what}`);
  else {
    console.log(`  ✗ ${what}\n      实际：${got}`);
    bad++;
  }
};

const { segment } = await load();

/** 一行里的链接，按出现顺序 */
const links = (text, incomplete = false) =>
  segment(text, incomplete).filter((s) => s.t === "link").map((s) => s.link);
/** 分词后的类型序列，用来验代码与加粗的嵌套 */
const shape = (text) =>
  segment(text)
    .map((s) => (s.t === "bold" ? `bold(${s.kids.map((k) => k.t).join(",")})` : s.t))
    .join(" ");

console.log("一、中文标点不进地址");
{
  const [a] = links("岗位在这里 https://www.zhipin.com/job_detail/abc.html。投了没？");
  ok(a?.href === "https://www.zhipin.com/job_detail/abc.html", "句号后面还有字时也切干净", a?.href);
  const [b] = links("面试是上午 10.30，见 www.liepin.com/job/123，别迟到！");
  ok(b?.href === "https://www.liepin.com/job/123", "逗号后面还有字（www. 前缀）", b?.href);
  const [c] = links("详见 https://github.com/YunyueLi/greenroom（公开仓）");
  ok(c?.href === "https://github.com/YunyueLi/greenroom", "全角括号不进地址", c?.href);
  const [d] = links("「https://a.com」引号里");
  ok(d?.href === "https://a.com/", "全角引号不进地址", d?.href);
  const pair = links("两个连着 https://a.com、https://b.com 顿号分隔");
  ok(pair.length === 2, "顿号分隔的两个地址都认出来", pair.length);
  ok(pair[0]?.href === "https://a.com/", "顿号前那一个切干净", pair[0]?.href);
  const [f] = links("参考 https://en.wikipedia.org/wiki/Foo_(bar) 这一条");
  ok(f?.href === "https://en.wikipedia.org/wiki/Foo_(bar)", "地址自己的右括号要留着", f?.href);
  const [g] = links("结尾句点 https://example.com/a.");
  ok(g?.href === "https://example.com/a", "句末的半角句点削掉", g?.href);
}

console.log("二、缺协议但明确带路径的链接要认");
{
  ok(links("React 和 Vue.js 都可以，用 index.html 打开").length === 0, "Vue.js 与 index.html 不是链接", links("React 和 Vue.js 都可以，用 index.html 打开").map((l) => l.href).join(" "));
  ok(links("会议在上午 10 点，a.m. 之前到").length === 0, "a.m. 不是链接", links("会议在上午 10 点，a.m. 之前到").length);
  ok(links("薪资 60.8 万").length === 0, "小数不是链接", links("薪资 60.8 万").length);
  ok(links("直接写 example.com 不带前缀").length === 0, "不带前缀的域名不认", links("直接写 example.com 不带前缀").length);
  const [moka] = links("岗位 app.mokahr.com/apply/moonshot/148506 请帮我建进去");
  ok(moka?.href === "https://app.mokahr.com/apply/moonshot/148506", "招聘链接缺 https:// 也能点开", moka?.href);
  ok(moka?.label === "app.mokahr.com/apply/moonshot/148506", "缺协议链接显示可读域名和路径", moka?.label);
  const full = "app.mokahr.com/apply/moonshot/148506#/job/86ff8c7f-6ce7-4580-b014-4267cafb20da";
  const [specific] = links(`具体岗位 ${full} 收下`);
  ok(specific?.href === `https://${full}`, "岗位 hash 与 UUID 原样保留", specific?.href);
}

console.log("三、伪装地址标出来，不给图标");
{
  const [a] = links("同形异义 https://аpple.com 首字母是西里尔");
  ok(a?.suspicious === true, "非拉丁字母冒充的主机名标成可疑", String(a?.suspicious));
  ok(a?.label === "xn--pple-43d.com", "文案显示 punycode，伪装现形", a?.label);
  const [b] = links("用户名混淆 https://github.com@evil.com/x");
  ok(b?.suspicious === true, "user@host 藏真实主机的标成可疑", String(b?.suspicious));
  ok(b?.host === "evil.com", "取的是真实主机名，不是原文里那个", b?.host);
  ok(links("危险协议 javascript:alert(1) 和 data:text/html,x").length === 0, "javascript: 与 data: 认不出来，进不来", links("危险协议 javascript:alert(1) 和 data:text/html,x").length);
}

console.log("四、代码与加粗");
{
  ok(shape("写成 `https://example.com` 时不该变链接") === "text code text", "反引号里的网址是代码，不是链接", shape("写成 `https://example.com` 时不该变链接"));
  ok(shape("**https://x.com** 加粗里的地址") === "bold(link) text", "加粗里的网址仍是链接", shape("**https://x.com** 加粗里的地址"));
  ok(shape("前面 https://a.com 后面 `code` 再 **粗**") === "text link text code text bold(text)", "三种混排的顺序", shape("前面 https://a.com 后面 `code` 再 **粗**"));
}

console.log("五、文案与截断");
{
  const [a] = links("https://boards.greenhouse.io/x/jobs/123?gh_src=abc&utm_source=q&utm_campaign=zzz");
  ok(!a.label.includes("utm_"), "查询串不进文案", a.label);
  ok(a.label.startsWith("boards.greenhouse.io"), "主机名完整显示", a.label);
  const [b] = links("https://www.zhipin.com/");
  ok(b.label === "zhipin.com", "只有主机名时去掉 www. 与末尾斜杠", b.label);
  const [c] = links("中文路径 https://example.com/岗位/前端?q=简历");
  ok(c.label === "example.com/岗位/前端", "中文路径按原样显示", c.label);
  const long = links("https://example.com/a-very-long-path-segment-that-keeps-going-and-going/deeper")[0];
  ok(long.label.length <= "example.com".length + 28, "过长的路径截断", `${long.label.length} 字`);
  ok(long.label.endsWith("…"), "截断留省略号", long.label);
}

console.log("六、markdown 写法（存档里的复盘正文）");
{
  const [a] = links("详见 [上一轮复盘](https://example.com/round/3) 那一份");
  ok(a?.href === "https://example.com/round/3", "地址取括号里那个", a?.href);
  ok(a?.label === "上一轮复盘", "文案取方括号里那句人话", a?.label);
  const mixed = links("[一面记录](https://a.com/1) 和裸地址 https://b.com 一起");
  ok(mixed.length === 2, "markdown 与裸地址同一行都认出来", mixed.length);
  ok(mixed[0].label === "一面记录" && mixed[1].label === "b.com", "两种各自的文案", `${mixed[0].label} / ${mixed[1].label}`);
  ok(links("[空的]() 与 [假的](javascript:alert(1))").length === 0, "括号里不是能认的地址就整段当文字", links("[空的]() 与 [假的](javascript:alert(1))").map((l) => l.href).join(" "));
  const seq = links("[a](https://a.com)[b](https://b.com)");
  ok(seq.length === 2 && seq[0].end === seq[1].start, "两个紧挨着的位置不重叠", `${seq[0].end} / ${seq[1].start}`);
}

console.log("七、邮箱");
{
  const [a] = links("投递邮箱 hr@example.com，注明来源");
  ok(a?.kind === "mail" && a.href === "mailto:hr@example.com", "邮箱转 mailto", `${a?.kind} ${a?.href}`);
  ok(links("privacy@ungetsu.net 和 https://a.com").length === 2, "邮箱与网址同一行都认出来", links("privacy@ungetsu.net 和 https://a.com").length);
  const [withQuery] = links("[联系我](mailto:hr@example.com?subject=Greenroom%20resume)");
  ok(
    withQuery?.kind === "mail" && withQuery.href === "mailto:hr@example.com?subject=Greenroom%20resume",
    "带 subject 的合法 mailto 保留参数并仍可点击",
    `${withQuery?.kind} ${withQuery?.href}`
  );
  ok(withQuery?.label === "联系我", "带参数 mailto 仍使用 Markdown 文案", withQuery?.label);
}

console.log("八、流式输出时半截地址不闪");
{
  ok(links("正在写 https://exa", true).length === 0, "贴着文末的半截地址先不认", links("正在写 https://exa", true).length);
  ok(links("已经写完 https://exa 后面还有字", true).length === 1, "文末之外的照常认", links("已经写完 https://exa 后面还有字", true).length);
  ok(links("正在写 https://exa", false).length === 1, "答完之后认出来", links("正在写 https://exa", false).length);
}

console.log(bad ? `\n不通过：${bad} 条` : "\n全部通过");
process.exit(bad ? 1 : 0);
