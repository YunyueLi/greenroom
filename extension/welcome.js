/* ============================================================================
   装好之后的第一屏
   ----------------------------------------------------------------------------
   为什么要有这一页：Chrome 装完扩展不会自动开任何东西，用户手上唯一的线索是工具栏
   那个图标。点开它看到两个按钮，猜不出这东西跟 Greenroom 的关系，也猜不出「代填」
   要去哪儿发起——弹窗底下明明写着申请表由它填。所以装完开一次这一页，把三件事说清：
   代填从网站上的一条机会发起、工具栏那个图标是顺手收东西用的、它只在你发起时动手。

   顺带把网页访问权在这里就要掉。不要的话，他第一次真用的时候会撞上一次「读取失败」，
   而那一刻他正忙着做别的事，最不该在那时候被拦下来。

   授权逻辑跟 grant.js 是同一套（`chrome.permissions.request` 只认扩展自己页面里的
   点击）。两页各写一份而不是共用一个模块：它们只有这十几行重合，抽出去反而要多一层
   间接，改一处得跳两个文件。
   ============================================================================ */

const ALL_URLS = { origins: ["<all_urls>"] };
const $ = (id) => document.getElementById(id);

function say(text, ok = false) {
  const el = $("msg");
  el.textContent = text;
  el.className = ok ? "msg is-ok" : "msg is-no";
  el.hidden = !text;
}

async function refresh() {
  const granted = await chrome.permissions.contains(ALL_URLS);
  if (granted) {
    $("go").hidden = true;
    say("已授权。请前往 Greenroom 的管线，选定一条机会后点击「投递」。", true);
  }
  return granted;
}

$("go").addEventListener("click", async () => {
  try {
    const granted = await chrome.permissions.request(ALL_URLS);
    if (granted) await refresh();
    else say("未授权。代填与邮件进度更新暂无法使用，你可以随时返回本页重新授权。");
  } catch {
    say("未能打开授权确认框。请刷新本页后重试。");
  }
});

refresh();
