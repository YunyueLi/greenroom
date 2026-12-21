/* ============================================================================
   授权页
   ----------------------------------------------------------------------------
   只干一件事：在扩展自己的页面里，由用户的一次真点击去要访问网页的权限。

   为什么非要有这一张页面：`chrome.permissions.request` 只认扩展自己页面里的点击，
   网页里的点击不算。所以 Greenroom 网页发现没权限时，让后台开这一页，他在这儿点一下，
   浏览器才会弹原生授权框。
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
    say("已授权。Greenroom 正在自动继续刚才的操作，此页面将自动关闭。", true);
    window.setTimeout(() => window.close(), 900);
  }
  return granted;
}

$("go").addEventListener("click", async () => {
  try {
    const granted = await chrome.permissions.request(ALL_URLS);
    if (granted) await refresh();
    else say("未授权。代填申请表与邮件进度更新暂时无法使用，你可以随时回到本页重新授权。");
  } catch (e) {
    /* 少数情况下浏览器会拒绝这次请求（比如这一下没被算成真点击），照实说，
       不要停在一个没有反应的按钮上。 */
    say("未能打开授权确认框。请刷新本页后重试。");
  }
});

refresh();
