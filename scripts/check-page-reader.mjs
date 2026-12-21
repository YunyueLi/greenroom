/** Offline rendered-page regression. All browser requests are fulfilled by synthetic fixtures. */
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {chromePath} from './lib/chrome-path.mjs';
import {readRenderedPage} from '../worker/src/page-reader.js';
import {looksLikeJd} from '../shared/job-text.js';
const require = createRequire(new URL('../app-v2/package.json',import.meta.url));
const {default:puppeteer}=await import(require.resolve('puppeteer-core'));
const jd='示例科技招聘 产品经理\n工作地点：上海\n职位描述\n负责用户研究与产品设计，和设计工程团队协作改进产品，使用数据验证设计并持续迭代。\n任职要求\n本科及以上学历，3 年以上工作经验，能清楚表达问题、制定计划并衡量业务效果。\n薪资与待遇面议。团队重视产品质量和团队合作，需要持续开展用户访谈、梳理场景、制定迭代计划并跟踪上线效果。';
const browser=await puppeteer.launch({executablePath:chromePath(),headless:true,pipe:true});
try {
  for(const mode of ['async','locale','empty']) {
    const page=await browser.newPage();
    const html=mode==='async' ? `<body>首页 登录 加载中<script>setTimeout(()=>document.body.innerText=${JSON.stringify(jd)},900)</script>`
      : mode==='locale' ? `<body><button onmouseover="document.querySelector('[role=menu]').hidden=false">Global</button><div role="menu" hidden><button onclick='document.body.innerText=${JSON.stringify(jd)}'>China</button></div><p>This position has expired.</p>`
      : '<body>首页 关于我们 社会招聘 校园招聘 登录 搜索职位';
    page.on('request', request => request.respond({status:200,contentType:'text/html; charset=utf-8',body:html}));
    const operation=readRenderedPage(page,`https://${mode}.example.org/job?positionId=123#detail`,{locale:'zh',ready:looksLikeJd,timeout:mode==='empty'?3000:12000});
    if(mode==='empty') await assert.rejects(operation,/page-content-timeout/);
    else {
      const result=await operation;
      assert.ok(result.text.includes(jd));
      assert.equal(result.finalUrl,`https://${mode}.example.org/job?positionId=123#detail`);
    }
    console.log(`PASS ${mode}: ${mode==='empty'?'空壳不成功':'实际渲染正文，完整地址保留'}`);
    await page.close();
  }
} finally {await browser.close();}
