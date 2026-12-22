import { writeAccountCache } from "./lib/local-owner";
import React, { createContext, useContext, useEffect, useMemo, useState } from "react";
import { onAccountPrefsChange, touchAccountPrefs } from "./lib/account-prefs";

export type Lang = "zh" | "en";

/* Split a legacy "A · B" demo string into its two facts so each can be rendered
   in its own visual slot (tag / muted prefix / hierarchy) instead of a middot
   chain. Returns [whole, undefined] when there's no separator. */
export function splitDot(s: string): [string, string | undefined] {
  const i = s.indexOf(" · "); // copy-ok 兼容旧数据，只作内部切分，不会显示
  return i < 0 ? [s, undefined] : [s.slice(0, i), s.slice(i + 3)];
}

type Dict = Record<string, { zh: string; en: string }>;

/* All UI chrome strings. Workspace/demo content lives in the demo datasets. */
const D: Dict = {
  composer_link_open: { zh: "按住 ⌘ 或 Ctrl 点击打开链接", en: "Hold ⌘ or Ctrl and click to open a link" },
  // brand / shell
  wordmark: { zh: "Greenroom", en: "Greenroom" },
  nav_command: { zh: "助手", en: "Assistant" },
  nav_pipeline: { zh: "机会管线", en: "Pipeline" },
  nav_opportunity: { zh: "机会", en: "Opportunity" },
  nav_group_job_search: { zh: "求职", en: "Job search" },
  nav_group_materials: { zh: "材料", en: "Materials" },
  nav_group_interviews: { zh: "面试", en: "Interviews" },
  nav_primary: { zh: "主要导航", en: "Primary navigation" },
  nav_open_menu: { zh: "打开导航", en: "Open navigation" },
  nav_close_menu: { zh: "关闭导航", en: "Close navigation" },
  nav_current_opportunity: { zh: "当前机会", en: "Current opportunity" },
  breadcrumb_label: { zh: "面包屑", en: "Breadcrumb" },

  /* 登录。原来这一条写的是「尚未配置云同步…可在「设置 → 云同步」按提示配置」——
     那是早期可配置后端时代的话：账号和存储都归我们，用户既没有可配的东西，那一屏也已经撤了。
     对外只说明当前不可用，不披露具体故障边界；内部原因由监控与日志承载。 */
  auth_err_nocloud: {
    zh: "登录暂时不可用，请稍后重试。",
    en: "Login is temporarily unavailable. Please try again shortly.",
  },
  auth_err_bad: { zh: "邮箱或密码有误", en: "Wrong email or password" },
  /* 不当着面确认「这个邮箱注册过」。真正的账号枚举防护只能在 Supabase 那一侧做
     （它的注册接口本来就会回 user_already_exists），这里至少不由我们再说一遍。
     两条路都给出来，两种情况下这句话都成立。 */
  auth_err_exists: {
    zh: "这个邮箱可能已经有账号了。直接登录，或者用「忘记密码」重设一个。",
    en: "There may already be an account for this email. Log in, or use \u201cForgot password\u201d to set a new one.",
  },
  auth_err_weak: { zh: "密码长度不足，至少需要 12 位", en: "Password is too short — at least 12 characters" },
  auth_err_confirm: { zh: "邮箱尚未确认。请点击收件箱中的确认链接，再返回登录。", en: "Email not confirmed yet. Click the link in your inbox, then log in." },
  auth_err_offline: { zh: "无法连接服务器，请检查网络后重试", en: "Can't reach the server — check your connection and try again" },
  auth_err_unknown: { zh: "暂时无法完成登录，请稍后重试", en: "We couldn't complete sign-in. Try again shortly." },
  auth_err_link: { zh: "这个登录链接无效或已过期，请重新获取一封。", en: "This sign-in link is invalid or has expired. Request a new one." },
  auth_captcha_required: { zh: "请先完成人机验证。", en: "Complete the security check first." },
  auth_captcha_error: {
    zh: "安全验证暂时无法加载，请刷新页面后重试。",
    en: "The security check could not load. Refresh the page and try again.",
  },
  auth_confirm_sent_h: { zh: "确认邮件已发送", en: "Confirmation email sent" },
  auth_not_signed_in: { zh: "未登录", en: "Not logged in" },

  /* 2026.08.13：数据存我们这边，账号和存储都是随版本带的那一份。原来这一屏
     （「云同步」）叫用户自己去开一个 Supabase 项目、把地址和 anon key 填进来，
     那是早期可配置后端时代的做法，托管站上没有一个用户该做这件事。整屏撤掉，
     只剩的同步状态并进了「账号」。 */
  save: { zh: "保存", en: "Save" },
  edit: { zh: "编辑", en: "Edit" },

  mock_coach_report: { zh: "教练复盘", en: "Coach debrief" },
  live_paste_q: { zh: "输入面试官刚提出的问题", en: "Enter the interviewer's question" },
  live_ask: { zh: "生成建议回答", en: "Generate suggested answer" },
  live_question_input: { zh: "面试问题", en: "Interview question" },
  show: { zh: "显示", en: "Show" },
  hide: { zh: "隐藏", en: "Hide" },

  /* 报错文案。lib 层只判定原因（ApiError.kind / GmailError.kind），措辞在这里，
     所以英文界面报错也说英文。只有模型后端和 Google 自己说的话才原样显示。
     见 lib/err-text.ts。 */
  /* 「未填写模型密钥。请在「设置 → AI 助手」中填写。」删了：密钥是服务端的 secret，
     设置里没有那一栏，这条一出现就是把人指向一个不存在的地方。要模型就得登录，
     所以这一路和 err_login_needed 合成同一句。 */
  /* 我们这一侧的模型预算到顶时显示。原来客户端不认这个码，用户看到的是一段裸 JSON。
     不写具体金额，也不写「本月」——封顶口径改了这句话不用跟着改。 */
  err_budget: {
    zh: "该功能当前暂不可用，请稍后重试。",
    en: "This feature is temporarily unavailable. Try again later.",
  },
  err_bad_reply: {
    zh: "本次结果无法使用，请重新生成。",
    en: "This result could not be used. Generate it again.",
  },
  err_private_recovery: {
    zh: "本页没有收到完整结果。为保护你的内容，服务器未保留正文；请在这里重试，已完成的操作不会重复执行。",
    en: "This page did not receive the complete result. To protect your content, the server did not retain the text. Retry here; completed actions will not run again.",
  },
  /* 接口地址不是用户填的，别再叫他「到设置里核对」 */
  err_offline: {
    zh: "当前无法连接服务，请检查网络后重试。",
    en: "We couldn't connect. Check your network and try again.",
  },
  err_timeout: {
    zh: "本次执行已超过 15 分钟并安全终止。已完成的步骤会保留，可从原位重试未完成部分。",
    en: "This run exceeded 15 minutes and was safely stopped. Completed steps are preserved; retry here to continue the unfinished work.",
  },
  err_server: { zh: "暂时未能完成，请稍后重试。", en: "We couldn't complete that. Try again shortly." },
  /* 上面那段回答声称改过工作台，实际没有。措辞要让人一眼看出这段话不可信，
     并给出下一步——只说「未改动」，他会以为产品出了故障。 */
  chat_no_write: {
    zh: "这一轮没有改动你的工作台。上面提到「已完成」的部分并未发生，请再说一次，我重新执行。",
    en: "Nothing in your workspace changed this turn. Anything above that claims to be done did not happen — ask again and I will redo it.",
  },
  chat_canceled: {
    zh: "已停止，本轮未完成；已产生的步骤与正文保留在原位。",
    en: "Stopped before completion. Existing steps and text remain in place.",
  },
  chat_canceling: {
    zh: "正在停止并核对本轮用量。你可以继续提问，旧任务不会再写入内容。",
    en: "Stopping and reconciling this run. You can continue; the previous run can no longer publish changes.",
  },
  chat_timeout_settling: {
    zh: "本轮已超时，正在核对执行结果与用量。",
    en: "This run timed out. Its result and usage are being reconciled.",
  },
  chat_receipt_check: { zh: "执行核对", en: "Execution check" },
  chat_receipt_done: { zh: "已完成", en: "Completed" },
  chat_receipt_failed: { zh: "未完成", en: "Not completed" },
  chat_receipt_canceled: { zh: "已取消", en: "Canceled" },
  /* 走到这两句时，fetchWithRetry 已经退避重试过几轮仍然没成。文案里要说清这一点，
     否则他会以为再按一次就有救，然后连按五次。 */
  err_rate_limit: {
    zh: "模型当前排队人数过多，自动重试几次仍未成功。请一两分钟后重新发送，这段对话不会丢失。",
    en: "The model is rate-limited right now — a few automatic retries didn't get through. Give it a minute and send again; this thread is saved.",
  },
  err_job_search_rate_limit: {
    zh: "岗位搜索请求过于集中，请一分钟后继续。当前搜索条件已保留。",
    en: "Job searches are coming in too quickly. Continue in one minute; your search is saved.",
  },
  err_unconfigured: {
    zh: "该功能当前暂不可用，请稍后重试。",
    en: "This feature is temporarily unavailable. Try again later.",
  },
  err_credits_unreadable: {
    zh: "Credits 余额暂时无法读取，本次未产生消耗。请稍后重试。",
    en: "Your balance is temporarily unreadable, so nothing was charged. Please try again in a moment.",
  },
  err_refund_pending: {
    zh: "退款处理期间，相关 Credits 已暂时锁定。退款结果确认后将自动恢复或完成撤销。",
    en: "Credit use is temporarily locked while your refund is processed. Your balance will be restored or revoked when the result is confirmed.",
  },
  err_feature_off: {
    zh: "当前版本未开启这项功能。",
    en: "This feature is not enabled on this deployment.",
  },
  err_overloaded: {
    zh: "模型服务当前过载，自动重试几次仍未成功。请稍后重试，或换一句更短的问法。",
    en: "The model is overloaded — automatic retries didn't get through. Try again shortly, or ask something shorter.",
  },
  /* 粘进来的招聘信息太短，模型看不出岗位要求。原来这一句写死在 lib/generate.ts 里，
     借 server 那一档「原样显示 message」上屏，英文界面下冒出的是中文。 */
  err_jd_short: {
    zh: "招聘信息过短，无法识别岗位要求，请补充完整原文。",
    en: "The posting is too short to read the requirements — paste the full text.",
  },
  err_jd_identity: {
    zh: "无法可靠确认公司或岗位名称，因此没有创建残缺机会。请补充这两项后重试。",
    en: "The company or role could not be confirmed, so no incomplete opportunity was created. Add both and try again.",
  },
  /* 这三条是「提示词只在服务端」之后新出现的失败。都要给下一步，不能只说不行 */
  err_login_needed: {
    zh: "该功能需登录后使用，请先登录。",
    en: "You need to be logged in for this. Log in and try again.",
  },
  /* 没登录时红条里原来只有「再试一次」，而没登录按多少次都还是 401。
     这一条是那个红条旁边真正能往下走的去处，lib/agent.ts 落成一张可点的卡。 */
  err_login_go: { zh: "去登录", en: "Log in" },
  err_credits_go: { zh: "补充 Credits", en: "Add credits" },
  /* 上次流式写到一半页面被关掉，那条回答永远等不到下文。落盘时标的是一个中文哨兵
     （data/chat.ts），显示时翻成这一句，见 lib/err-text.ts。 */
  err_cut_off: {
    zh: "回答生成中断，重新生成以获取完整结果。",
    en: "Answer generation was interrupted. Regenerate to get the complete result.",
  },
  err_stale_backend: {
    zh: "服务端仍是旧版本，不支持这项功能。请等待下一次发布后重试。",
    en: "The service is still on an older version and does not support this task. Try again after the next release.",
  },
  err_no_resume: { zh: "尚未导入简历，请先导入一份。", en: "No resume imported yet. Import one first." },
  err_ext_off: {
    zh: "浏览器扩展尚未安装，或安装后本页尚未刷新。请刷新后重试。",
    en: "The browser extension isn't installed, or this page hasn't been reloaded since you installed it. Reload and try again.",
  },
  err_ext_noperm: {
    zh: "浏览器扩展尚未获得网页访问权限。请点击扩展图标，在打开的页面中完成授权。",
    en: "The browser extension does not have page access yet. Open it from the toolbar and grant access.",
  },
  err_ext_timeout: {
    zh: "浏览器扩展未响应。页面可能仍在加载，请稍后重试。",
    en: "The browser extension didn't answer in time — a page may still have been loading. Try again in a moment.",
  },
  err_ext_failed: { zh: "浏览器扩展未读取到内容，请刷新页面后重试。", en: "The browser extension came back with nothing. Reload the page and try again." },
  err_ext_failed_why: { zh: "浏览器扩展无法读取：{why}", en: "The browser extension couldn't read it: {why}" },
  nav_studio: { zh: "简历工作室", en: "Resume Studio" },
  nav_story: { zh: "经历库", en: "Experience library" },
  nav_atlas: { zh: "岗位地图", en: "Role Atlas" },
  /* 两屏各一份，侧栏名和页名共用这一份——同一个地方在两处叫两个名字，人会以为是
     两个地方。这两屏一度合成「面试间」一个入口（键是 nav_interview / ihub_*），
     拆回来之后那几个键一并删掉，别再让它们复活。 */
  nav_mock: { zh: "模拟面试", en: "Mock interviews" },
  nav_live: { zh: "实时助手", en: "Live assistant" },
  back: { zh: "返回", en: "Back" },
  cmd_roles: { zh: "岗位", en: "Roles" },
  cmd_no_match: { zh: "没有匹配的命令或岗位", en: "No matching command or role" },
  /* Palette group names have to describe what's IN the group. The action group
     used to borrow 指挥台's「最关键的下一步」and the nav group borrowed「查看机会管线」. */
  cmd_g_actions: { zh: "快捷动作", en: "Quick actions" },
  cmd_g_goto: { zh: "前往", en: "Go to" },
  cmd_k_move: { zh: "选择", en: "Select" },
  cmd_k_open: { zh: "打开", en: "Open" },
  cmd_k_close: { zh: "关闭", en: "Close" },

  // Story Memory (经历记忆)
  story_add: { zh: "新增经历", en: "Add experience" },
  story_facts: { zh: "事实", en: "Facts" },
  story_metrics: { zh: "量化与出处", en: "Metrics & source" },
  story_src: { zh: "来源：", en: "Source: " },
  story_tellas: { zh: "讲述方式", en: "How to tell it" },
  story_avoid: { zh: "避免提及", en: "What not to say" },
  story_traps: { zh: "追问陷阱", en: "Follow-up traps" },
  story_strengthen: { zh: "让 AI 补强", en: "Strengthen with AI" },
  story_run_title: { zh: "补强经历", en: "Strengthen story" },
  story_empty_h: { zh: "尚未添加经历", en: "No experiences yet" },
  story_empty_sub: { zh: "从简历生成，或手动添加一段经历。", en: "Generate from your resume, or add one." },
  story_sort: { zh: "排序", en: "Sort" },
  story_count: { zh: "{n} 段经历", en: "{n} stories" },
  mw_recap_line: { zh: "上一场 {s} 分。这一场重点练上次最弱的两项。", en: "Last session scored {s}. This one focuses on the two weakest areas." },
  /* 界面按钮替他说的那句话。写成他自己会说出口的样子——模型收到的和他手打的
     没有区别，工具选择也就不会因为入口不同而变（见 lib/run-in-chat.ts）。 */
  /* 每句都点名「存回去 / 落到那条机会上」。只说「帮我做了」，模型多半直接在
     对话里写一段就算完事——工具一件没调，工作台一个字没动，等于又回到了
     「看着像做了什么，其实什么都没发生」。 */
  opp_next_ask: {
    zh: "{co} 的{role}这条，下一步是「{what}」。帮我做了，做完的东西存回这条机会里。",
    en: "For the {role} at {co}, the next step is “{what}”. Do it, and save what you produce onto that opportunity.",
  },
  opp_script_ask: {
    zh: "给 {co} 的{role}起草一份面试逐字稿，写完存回这条机会。",
    en: "Draft an interview script for the {role} at {co}, and save it onto that opportunity.",
  },
  /* 这一句照着 strengthen_story 这件工具自己的说法写。原来写成「改完存回经历库」，
     而那件工具只出建议不改数据——说的和工具能做的对不上，模型就谁也不调，
     直接在对话里答一段完事。 */
  story_strengthen_ask: {
    zh: "经历“{name}”（{org}）：现有表述中哪些内容可能被追问？还需要补充哪些数据或事实？怎样表达会更清晰、更有依据？",
    en: "For “{name}” ({org}), identify the claims most likely to draw follow-up questions, the missing evidence, and a clearer, better-supported way to present the story.",
  },
  pipe_sort: { zh: "排序", en: "Sort" },
  pipe_sort_fit: { zh: "按匹配度", en: "By fit" },
  pipe_sort_stage: { zh: "按阶段", en: "By stage" },
  pipe_sort_risk: { zh: "按风险", en: "By risk" },
  pipe_sort_company: { zh: "按公司", en: "By company" },
  story_sort_recent: { zh: "按时间", en: "By recency" },
  story_sort_name: { zh: "按名称", en: "By name" },

  // Auth (login / signup shell)
  auth_login_h: { zh: "登录 Greenroom", en: "Log in to Greenroom" },
  auth_signup_h: { zh: "创建账号", en: "Create your account" },
  auth_sub: {
    zh: "Greenroom 仅向已登录用户开放。工作区、Credits 与订阅均与账号绑定。",
    en: "Greenroom is available to signed-in users. Your workspace, credits, and subscription belong to your account.",
  },
  auth_email: { zh: "邮箱", en: "Email" },
  auth_pw: { zh: "密码", en: "Password" },
  auth_forgot: { zh: "忘记密码？", en: "Forgot password?" },
  auth_show: { zh: "显示密码", en: "Show password" },
  auth_hide: { zh: "隐藏密码", en: "Hide password" },
  auth_login_cta: { zh: "登录", en: "Log in" },
  auth_signup_cta: { zh: "创建账号", en: "Create account" },
  auth_loggingin: { zh: "登录中…", en: "Logging in…" },
  auth_creating: { zh: "创建中…", en: "Creating…" },
  auth_magic: { zh: "改用登录链接", en: "Use a login link instead" },
  auth_magic_signup: { zh: "改用邮箱链接创建账号", en: "Create an account with an email link" },
  auth_or: { zh: "或", en: "or" },
  auth_google: { zh: "使用 Google 继续", en: "Continue with Google" },
  auth_github: { zh: "使用 GitHub 继续", en: "Continue with GitHub" },
  /* 这句里的两个书名号是真链接（指向随站发布的静态页），不是装饰文字 */
  auth_terms_pre: { zh: "注册即表示同意", en: "By creating an account you agree to the " },
  auth_terms_mid: { zh: "和", en: " and " },
  auth_terms_end: { zh: "。", en: "." },
  /* 页面大标题不带书名号——legal_terms 那两个是嵌在句子里用的 */
  legal_terms_h: { zh: "服务条款", en: "Terms of Service" },
  legal_privacy_h: { zh: "隐私政策", en: "Privacy Policy" },
  legal_refund_h: { zh: "退款与取消政策", en: "Refund & Cancellation Policy" },
  nf_h: { zh: "页面不存在", en: "Page not found" },
  nf_sub: { zh: "你访问的页面可能已被移动或删除。", en: "This page may have moved or no longer exists." },
  nf_go: { zh: "返回工作台", en: "Back to workspace" },
  /* 作战室认不出地址里那个机会 id 时说的话。原来它悄悄退回示例那一条，
     整间作战室照常渲染，地址栏却还是那个错的 id——看着就像那条机会真的存在。 */
  room_gone_h: { zh: "找不到这条机会", en: "No such opportunity" },
  room_gone_sub: {
    zh: "链接指向的机会不在你的管线中，可能已被删除，或者来自别人的账号。",
    en: "The opportunity in this address isn't in your pipeline. It may have been deleted, or the link belongs to someone else.",
  },
  room_gone_go: { zh: "回到管线", en: "Back to the pipeline" },
  legal_terms: { zh: "《服务条款》", en: "Terms of Service" },
  legal_privacy: { zh: "《隐私政策》", en: "Privacy Policy" },
  auth_toggle_signup_q: { zh: "还没有账号？", en: "New here?" },
  auth_toggle_login_q: { zh: "已有账号？", en: "Already have an account?" },
  auth_err_email: { zh: "请输入有效邮箱", en: "Enter a valid email" },
  auth_err_pw: { zh: "请输入密码", en: "Enter your password" },
  auth_magic_sent_h: { zh: "登录链接已发送", en: "Login link sent" },
  auth_reset_sent_h: { zh: "重置链接已发送", en: "Reset link sent" },
  /* 忘记密码是自己一屏，不再是密码框旁边一颗小字按钮。原来点它当场发信，而屏幕上
     唯一的反馈是登录那颗按钮转起圈写着「登录中…」，紧接着整屏变成「重置链接已发送」。 */
  auth_forgot_h: { zh: "重设密码", en: "Reset your password" },
  auth_forgot_sub: {
    zh: "填你注册用的邮箱，我们发一条链接过去。点开就能设一个新密码。",
    en: "Enter the email you signed up with. We'll send a link that lets you set a new password.",
  },
  auth_forgot_cta: { zh: "发送重设链接", en: "Send the reset link" },
  auth_sending: { zh: "发送中…", en: "Sending…" },
  /* 点开那条链接之后设新密码这一步。它以前不存在：全仓没有一处能改密码，那封信点开
     只是把人登进来，旧密码原样留着——界面说了一件做不到的事。 */
  auth_setpw_h: { zh: "设一个新密码", en: "Set a new password" },
  auth_setpw_sub: {
    zh: "这条链接已经验证过你的邮箱。设好新密码就能继续用。",
    en: "This link has verified your email. Set a new password and you're back in.",
  },
  auth_setpw_cta: { zh: "保存新密码", en: "Save the new password" },
  auth_setting_pw: { zh: "保存中…", en: "Saving…" },
  auth_pw_new: { zh: "新密码", en: "New password" },
  auth_pw_rule: { zh: "至少 12 个字符", en: "At least 12 characters" },
  auth_err_pw_short: { zh: "密码至少要 12 个字符", en: "Use at least 12 characters" },
  auth_pw_done_h: { zh: "新密码已生效", en: "Your new password is set" },
  auth_pw_done_b: { zh: "下次登录用这一个。", en: "Use it next time you log in." },
  auth_pw_done_go: { zh: "进入应用", en: "Go to the app" },
  auth_back_login: { zh: "回到登录", en: "Back to log in" },
  auth_mfa_h: { zh: "完成两步验证", en: "Complete two-step verification" },
  auth_mfa_sub: {
    zh: "打开验证器应用，输入当前显示的验证码。",
    en: "Open your authenticator app and enter the current code.",
  },
  auth_mfa_factor: { zh: "验证器应用", en: "Authenticator app" },
  auth_mfa_factor_n: { zh: "验证器应用 {n}", en: "Authenticator app {n}" },
  auth_mfa_code: { zh: "验证码", en: "Verification code" },
  auth_mfa_code_hint: { zh: "验证码每 30 秒更新一次", en: "The code refreshes every 30 seconds" },
  auth_mfa_code_error: { zh: "请输入验证器应用中的数字验证码", en: "Enter the numeric code from your authenticator app" },
  auth_mfa_cta: { zh: "验证并继续", en: "Verify and continue" },
  auth_mfa_loading: { zh: "正在检查账号…", en: "Checking your account…" },
  auth_mfa_verifying: { zh: "正在验证…", en: "Verifying…" },
  auth_mfa_load_error: {
    zh: "暂时无法加载验证方式，请检查网络连接后重试。",
    en: "We couldn't load your verification methods. Check your connection and try again.",
  },
  auth_mfa_verify_error: {
    zh: "验证码不正确或已失效。请输入验证器应用当前显示的验证码。",
    en: "That code is incorrect or has expired. Enter the current code from your authenticator app.",
  },
  auth_mfa_no_totp: {
    zh: "此账号使用当前版本暂不支持的验证方式。请联系账号管理员。",
    en: "This account uses a verification method this version does not support. Contact the account administrator.",
  },
  auth_mfa_retry: { zh: "重新检查", en: "Check again" },
  auth_mfa_other_account: { zh: "换一个账号登录", en: "Log in with another account" },
  auth_mfa_recovery_hint: {
    zh: "如果无法使用验证器应用，请联系 Greenroom 支持。核验身份后才能恢复访问。",
    en: "If you can't use your authenticator app, contact Greenroom Support. Access can only be restored after identity verification.",
  },
  /* 发过一封之后的冷却。真正的频率限制在 Supabase 那一侧，这里只是别替他连发几封 */
  auth_resend_in: { zh: "{n} 秒后可重发", en: "Resend in {n}s" },
  auth_sent_b: { zh: "请查收邮件：", en: "Check your inbox at" },
  auth_back: { zh: "返回", en: "Back" },

  /* 简历导入现在是简历工作室中的按需动作，不再属于一套强制首次引导。 */
  ob_r_drop: { zh: "拖入简历，或点击上传", en: "Drop your resume, or click to upload" },
  ob_r_formats: {
    zh: "支持 PDF、DOCX、图片、TXT 和 Markdown 文件",
    en: "Supports PDF, DOCX, images, TXT and Markdown files",
  },
  end_live: { zh: "结束实时助手", en: "End live assistant" },
  search_cmd: { zh: "搜索或执行命令", en: "Search or run a command" },
  notifications: { zh: "通知", en: "Notifications" },
  ask_greenroom: { zh: "问 Greenroom", en: "Ask Greenroom" },

  // command home
  greeting_morning: { zh: "早上好，{name}", en: "Good morning, {name}" },
  home_sub_open: { zh: "正在推进 {n} 个岗位", en: "{n} active opportunities" },
  greeting_night: { zh: "你好，{name}", en: "Hello, {name}" },
  /* 他还没填过自己的名字时用这几句。示例人物的名字不进问候位 */
  greeting_morning_anon: { zh: "早上好", en: "Good morning" },
  greeting_afternoon_anon: { zh: "下午好", en: "Good afternoon" },
  greeting_evening_anon: { zh: "晚上好", en: "Good evening" },
  greeting_night_anon: { zh: "你好", en: "Hello" },
  greeting_afternoon: { zh: "下午好，{name}", en: "Good afternoon, {name}" },
  greeting_evening: { zh: "晚上好，{name}", en: "Good evening, {name}" },
  home_ph: { zh: "描述你的目标，或粘贴职位描述", en: "Describe your goal, or paste a job description" },
  home_sug_resume: { zh: "进入简历工作室", en: "Open Resume Studio" },
  home_sug_resume_desc: { zh: "创建、完善并针对岗位调整简历", en: "Create, refine, and tailor your resume" },
  home_sug_next: { zh: "处理 {co} 的下一步", en: "Handle the next step for {co}" },
  home_sug_next_desc: { zh: "继续推进当前最重要的求职任务", en: "Move your highest-priority task forward" },
  home_sug_next_q: {
    zh: "{co} 岗位的下一步任务是「{what}」。请先起草一版，并说明建议依据。",
    en: "The next task for {co} is “{what}”. Draft it and explain the reasoning behind your recommendation.",
  },
  home_sug_jd: { zh: "添加目标岗位", en: "Add a target role" },
  home_sug_jd_desc: { zh: "记录职位要求与投递进展", en: "Track requirements and application progress" },
  home_sug_stories: { zh: "整理面试素材", en: "Organize interview evidence" },
  home_sug_stories_desc: { zh: "将关键经历转化为可用于面试的素材", en: "Turn key experience into interview-ready evidence" },
  home_sug_stories_q: {
    zh: "请基于我的简历，将关键经历整理为结构清晰、可用于面试作答的素材。",
    en: "Use my resume to organize the most relevant experience into structured material for interview answers.",
  },
  home_sug_mock: { zh: "开始模拟面试", en: "Start a mock interview" },
  home_sug_mock_desc: { zh: "根据目标岗位进行针对性练习", en: "Practice against the requirements of a target role" },
  home_sug_mock_q: { zh: "请选择近期最重要的面试，并开始模拟面试。", en: "Select my most important upcoming interview and start a mock interview." },
  home_sug_look: { zh: "查看下一步建议", en: "Review next-step recommendations" },
  home_sug_look_desc: { zh: "根据当前求职进展安排优先事项", en: "Prioritize actions from your current progress" },
  home_sug_look_q: {
    zh: "请根据当前工作台信息，给出优先级最高的下一步建议，并说明依据。",
    en: "Review my current workspace, recommend the highest-priority next step, and explain why.",
  },
  pf_label: { zh: "阶段分布", en: "Stage funnel" },
  mw_sum_len: { zh: "{n} 道题，约 {min} 分钟", en: "{n} questions, about {min} min" },
  home_recent_chats: { zh: "最近的对话", en: "Recent chats" },
  home_composer_ph: { zh: "要 Greenroom 做什么？", en: "What should Greenroom do?" },
  hc_attach: { zh: "添加附件", en: "Attach" },
  hc_file_name: { zh: "简历.pdf", en: "resume.pdf" },
  /* 全站一个叫法：界面上这一层就叫「简历」（var_master），别另起「主档」「主档案」。
     代码与注释里沿用 master / ResumeSet 的叫法，那是内部概念名，不出现在界面上。 */
  hc_file_desc: { zh: "简历", en: "resume" },
  src_conf_high: { zh: "来源可信度：高", en: "Source confidence: high" },
  src_conf_medium: { zh: "来源可信度：中", en: "Source confidence: medium" },
  src_conf_low: { zh: "来源可信度：低", en: "Source confidence: low" },
  src_included: { zh: "已纳入本次回答上下文", en: "Included in this answer context" },
  // 全局 AI 活动抽屉（⌘.）。「智能体/AGENT/问 AI」几处术语就此收拢到「AI」一族
  approve: { zh: "批准", en: "Approve" },
  chip_paste_jd: { zh: "贴一段招聘信息", en: "Paste a job posting" },
  chip_find_roles: { zh: "按我的简历找岗位", en: "Find jobs matching my resume" },
  chip_go_live: { zh: "开启实时", en: "Go live" },

  // verbs / actions
  cmd_tailor: { zh: "定制简历", en: "Tailor a resume" },

  // pipeline
  pipeline: { zh: "机会管线", en: "Pipeline" },
  view_table: { zh: "表格", en: "Table" },
  view_board: { zh: "看板", en: "Board" },
  pipe_all_sample: { zh: "当前展示示例机会。新建机会将优先显示。", en: "Sample opportunities are shown here. New opportunities appear first." },
  add_role: { zh: "添加岗位", en: "Add role" },
  f_active: { zh: "在投", en: "Active" },
  f_interviewing: { zh: "面试中", en: "Interviewing" },
  f_offers: { zh: "Offer", en: "Offers" },
  f_all: { zh: "全部", en: "All" },
  f_closed: { zh: "已关闭", en: "Closed" },
  col_company: { zh: "公司", en: "Company" },
  col_role: { zh: "岗位", en: "Role" },
  col_fit: { zh: "匹配", en: "Fit" },
  fit_bands: {
    zh: "匹配度色带：≥85 绿，75–84 蓝，65–74 琥珀，<65 红",
    en: "Fit bands: ≥85 green, 75–84 blue, 65–74 amber, <65 red",
  },
  col_stage: { zh: "阶段", en: "Stage" },
  col_next: { zh: "下一步", en: "Next action" },
  col_risk: { zh: "风险", en: "Risk" },
  col_updated: { zh: "更新", en: "Updated" },
  pipe_jd_match: { zh: "JD 要求 × 证据", en: "JD requirements × evidence" },
  pipe_hand_ai: { zh: "交给 AI", en: "Hand to AI" },
  pipe_open_room: { zh: "打开作战室", en: "Open room" },
  pipe_see_all_reqs: { zh: "在作战室看全部 {n} 条", en: "See all {n} in the room" },
  pipe_empty_h: { zh: "没有符合条件的机会", en: "No matching opportunities" },
  pipe_empty_fresh_h: { zh: "还没有机会记录", en: "No opportunities yet" },
  pipe_empty_fresh_sub: {
    zh: "添加第一个目标岗位，在这里统一追踪匹配度、简历定制与面试进度。",
    en: "Add your first target role to track fit, tailored resumes, and interview progress in one place.",
  },
  pipe_empty_sub: { zh: "换个筛选条件，或添加新岗位。", en: "Try a different filter, or add a role." },
  // renamed from 阶段漏斗: the rail shows where things stand right now (same
  // semantics as the table's 阶段 column), which is a distribution, not a funnel
  stage_mix: { zh: "阶段分布", en: "Stage mix" },

  // stages
  stage_sourced: { zh: "已发现", en: "Sourced" },
  stage_matched: { zh: "已匹配", en: "Matched" },
  stage_tailored: { zh: "已定制", en: "Tailored" },
  stage_applied: { zh: "已投递", en: "Applied" },
  stage_screening: { zh: "初筛中", en: "Screening" },
  stage_interviewing: { zh: "面试中", en: "Interviewing" },
  stage_offer: { zh: "Offer", en: "Offer" },
  stage_closed: { zh: "已关闭", en: "Closed" },
  offer_celebration_title: { zh: "{co} 已进入 offer 阶段", en: "{co} has reached the offer stage" },
  offer_celebration_body: {
    zh: "接下来请核对 {role} 的薪酬、截止时间和关键条款，再做决定。",
    en: "Next, review the compensation, deadline, and key terms for {role} before you decide.",
  },
  offer_celebration_cta: { zh: "继续处理", en: "Continue" },

  // risk levels
  risk_low: { zh: "低", en: "low" },
  risk_medium: { zh: "中", en: "medium" },
  risk_high: { zh: "高", en: "high" },

  // opportunity room
  tab_overview: { zh: "总览", en: "Overview" },
  tab_job: { zh: "招聘信息", en: "Posting" },
  tab_fit: { zh: "匹配", en: "Fit" },
  tab_materials: { zh: "材料", en: "Materials" },
  tab_research: { zh: "调研", en: "Research" },
  tab_interview: { zh: "面试", en: "Interview" },
  tab_debrief: { zh: "复盘", en: "Debrief" },
  next_step: { zh: "下一步", en: "Next step" },
  due: { zh: "截止", en: "Due" },
  stage_timeline: { zh: "阶段时间线", en: "Stage timeline" },
  fit_summary: { zh: "匹配概览", en: "Fit summary" },
  full_breakdown: { zh: "完整拆解", en: "Full breakdown" },
  prepared_materials: { zh: "岗位材料", en: "Job materials" },
  all: { zh: "全部", en: "All" },
  // 与「AI 活动」「问 AI」「交给 AI」同族：全站对这类能力只用「AI」一个称呼
  agent_plan: { zh: "AI 计划", en: "AI plan" },
  sources: { zh: "来源", en: "Sources" },
  pipe_job_facts: { zh: "岗位事实", en: "Job facts" },
  pipe_job_deadline: { zh: "申请截止", en: "Application deadline" },
  pipe_job_employment: { zh: "用工类型", en: "Employment type" },
  pipe_job_sources: { zh: "核验来源", en: "Verified sources" },
  pipe_job_review: { zh: "人工核对", en: "Manual review" },
  pipe_job_source_count: { zh: "{n} 个来源", en: "{n} sources" },
  pipe_job_review_count: { zh: "已核对 {n} 项", en: "{n} decisions reviewed" },
  missing_evidence: { zh: "缺失证据", en: "Missing evidence" },
  rr_no_sources: { zh: "还没有来源", en: "No sources yet" },
  ready_draft_script: { zh: "要起草第二轮评测案例题的逐字稿吗？", en: "Ready to draft the round-2 eval case script?" },
  later: { zh: "稍后", en: "Later" },
  draft_it: { zh: "起草", en: "Draft it" },
  predicted_questions: { zh: "预测面试题", en: "Predicted questions" },
  q_ready: { zh: "已备", en: "ready" },
  q_prep: { zh: "待备", en: "prep" },
  fit_strong: { zh: "强匹配，发挥你的深度。", en: "Strong fit, lead with your depth." },
  fit_good: { zh: "匹配不错，补上两个缺口。", en: "Good fit, close two gaps." },
  fit_stretch: { zh: "匹配偏弱，请判断是否值得投入。", en: "A stretch, decide if it's worth it." },
  n_strong: { zh: "强", en: "strong" },
  n_partial: { zh: "部分", en: "partial" },
  fit_rematch: { zh: "重新评估", en: "Re-assess" },
  fit_rematching: { zh: "正在重新评估", en: "Re-assessing" },
  fit_no_jd: { zh: "这条机会没有招聘信息原文，无法评估。贴一份进来再试。", en: "No job posting on this one — paste one in first." },
  fit_stale: { zh: "你的简历在这次判断之后又改过，这个分是旧的。", en: "Your resume changed after this was scored — it's out of date." },
  fit_stale_jd: { zh: "招聘信息在这次判断之后又改过，这个分仍基于旧版内容。", en: "The posting changed after this was scored — this result still uses the old version." },
  n_gap: { zh: "缺口", en: "gap" },
  not_created: { zh: "未创建", en: "not created" },
  no_research: { zh: "还没有调研内容", en: "No research yet" },
  no_research_sub: {
    zh: "投之前该弄清楚的几件事，和预测题一起出，一次生成两栏都有。",
    en: "What to check before you apply. Drafted together with the likely questions — one run fills both tabs.",
  },
  no_rounds: { zh: "还没有轮次记录。", en: "No rounds recorded yet." },
  more: { zh: "更多", en: "More" },
  st_ready: { zh: "就绪", en: "ready" },
  st_draft: { zh: "草稿", en: "draft" },
  st_stale: { zh: "待更新", en: "stale" },
  st_missing: { zh: "缺失", en: "missing" },
  w_must: { zh: "必须", en: "must" },
  w_strong: { zh: "重要", en: "strong" },
  w_nice: { zh: "加分", en: "nice" },
  depth_warm_up: { zh: "热身", en: "warm-up" },
  depth_core: { zh: "核心", en: "core" },
  depth_senior: { zh: "资深", en: "senior" },
  plan_parse: { zh: "解析招聘信息，提取要求", en: "Parse the posting into requirements" },
  plan_match_src: { zh: "地图", en: "Atlas" },
  plan_match: { zh: "对照岗位地图", en: "Match against the atlas" },
  /* 这一步产出的是「投之前该弄清楚的事，以及从哪查」，不是查到的结果——它读的是
     招聘信息原文，全程没有任何外部检索。标签写成「搜索公司动态」是在许一个做不到的
     承诺，人点完会等一份查好的情报。 */
  plan_search: { zh: "列出投递前需要确认的事项", en: "List what to find out first" },
  plan_fit: { zh: "起草匹配报告", en: "Draft fit report" },
  plan_script: { zh: "生成面试逐字稿", en: "Generate interview script" },
  // provenance kind tags (rendered as a muted prefix on SourceChip)
  src_kind_web: { zh: "网页", en: "Web" },
  src_kind_jd: { zh: "JD", en: "JD" },
  src_kind_atlas: { zh: "地图", en: "Atlas" },
  src_kind_recruiter: { zh: "猎头", en: "Recruiter" },
  src_kind_story: { zh: "经历", en: "Story" },
  src_kind_script: { zh: "逐字稿", en: "Script" },
  src_kind_resume: { zh: "简历", en: "Resume" },

  // studio
  studio_title: { zh: "简历工作室", en: "Resume Studio" },
  studio_home: { zh: "全部简历", en: "All resumes" },
  studio_home_new: { zh: "新建简历", en: "New resume" },
  studio_home_library: { zh: "我的简历", en: "My resumes" },
  studio_home_base_kind: { zh: "基础版本", en: "Base version" },
  studio_home_base_note: { zh: "包含全部经历，可继续生成岗位版本", en: "Includes every experience and can be tailored to a role" },
  studio_home_custom: { zh: "自定义副本", en: "Custom copy" },
  studio_home_open: { zh: "继续编辑", en: "Continue editing" },
  studio_home_target: { zh: "岗位版本", en: "Job version" },
  studio_home_translation: { zh: "语言版本", en: "Language version" },
  studio_home_not_created: { zh: "尚未创建", en: "Not created yet" },
  studio_home_choose_target: { zh: "选择岗位并创建", en: "Choose a job and create" },
  studio_home_create_version: { zh: "创建并编辑", en: "Create and edit" },
  studio_home_ready: { zh: "可以交付", en: "Ready to deliver" },
  studio_home_review: { zh: "{n} 条待确认", en: "{n} to review" },
  studio_home_blocked: { zh: "{n} 个交付硬伤", en: "{n} delivery blockers" },
  studio_home_stale: { zh: "基础简历已更新", en: "Base resume updated" },
  studio_home_updated: { zh: "最近更新 {at}", en: "Updated {at}" },
  studio_home_history_count: { zh: "{n} 个历史版本", en: "{n} historical versions" },
  studio_home_templates: { zh: "从专业模板开始", en: "Start with a professional template" },
  studio_template_filter_label: { zh: "按使用场景筛选模板", en: "Filter templates by use case" },
  studio_template_filter_all: { zh: "全部", en: "All" },
  studio_template_filter_ats: { zh: "通用与 ATS", en: "General & ATS" },
  studio_template_filter_campus: { zh: "学生与校招", en: "Students" },
  studio_template_filter_experienced: { zh: "资深与技术", en: "Experienced & technical" },
  studio_template_filter_international: { zh: "英文与海外", en: "International" },
  studio_template_use: { zh: "使用此模板", en: "Use this template" },
  studio_home_templates_note: {
    zh: "缩略图和最终导出使用同一套排版引擎，切换模板不会改动内容。",
    en: "Thumbnails and exports use the same renderer. Switching templates never changes your content.",
  },
  studio_start_target: { zh: "从目标岗位开始", en: "Start from a target job" },
  studio_start_target_note: { zh: "选择机会，先看要求与证据缺口。", en: "Pick an opportunity and start from its requirements and evidence gaps." },
  studio_start_import: { zh: "导入现有简历", en: "Import a resume" },
  studio_start_import_note: { zh: "支持 PDF、Word、扫描图片、Markdown 和纯文本。", en: "PDF, Word, scanned images, Markdown and plain text are supported." },
  studio_start_blank: { zh: "从空白结构开始", en: "Start with a blank structure" },
  studio_start_blank_note: { zh: "按学生、职场、技术或研究场景建立骨架。", en: "Create a structure for student, professional, technical or research use." },
  studio_start_copy: { zh: "复制现有简历", en: "Duplicate an existing resume" },
  studio_start_copy_note: { zh: "保留完整内容和排版，创建一份独立副本。", en: "Create an independent copy with all content and formatting preserved." },
  studio_start_copy_empty_note: { zh: "创建或导入简历后即可复制。", en: "Create or import a resume before duplicating it." },
  studio_mode_content: { zh: "内容", en: "Content" },
  studio_mode_fit: { zh: "岗位适配", en: "Job fit" },
  studio_mode_preview: { zh: "预览", en: "Preview" },
  studio_mode_deliver: { zh: "交付", en: "Deliver" },
  studio_back_home: { zh: "返回全部简历", en: "Back to all resumes" },
  studio_pick_target: { zh: "选择一个目标岗位", en: "Choose a target job" },
  studio_pick_target_note: { zh: "从当前简历创建完整独立副本，后续编辑不会改动基础版。", en: "Create a complete independent copy from the current resume. Later edits never change the base version." },
  material_ready_short: { zh: "材料已就绪", en: "Materials ready" },
  material_ready: { zh: "面试材料已就绪", en: "Interview materials ready" },
  material_ready_note: { zh: "基础简历、招聘信息与岗位分析均已就绪。", en: "Your resume, job description, and role analysis are ready." },
  material_gate_title: { zh: "完成准备后即可开始", en: "Complete the preparation to begin" },
  material_gate_progress: { zh: "已完成 {n}/{total} 项必需材料", en: "{n} of {total} required items complete" },
  material_gap_resume: { zh: "需要一份可用的基础简历", en: "A usable base resume is required" },
  material_gap_jd: { zh: "需要完整的职位描述", en: "A complete job description is required" },
  material_gap_analysis: { zh: "需要完成岗位要求分析", en: "Role requirements must be analyzed" },
  material_gap_questions: { zh: "需要准备面试问题", en: "Interview questions must be prepared" },
  material_action_resume: { zh: "补充简历", en: "Add resume" },
  material_action_jd: { zh: "补充职位描述", en: "Add job description" },
  material_action_analysis: { zh: "分析岗位要求", en: "Analyze role" },
  material_action_questions: { zh: "生成面试题", en: "Prepare questions" },
  material_edit_title: { zh: "补充机会材料", en: "Complete opportunity materials" },
  material_save_analyze: { zh: "保存并分析", en: "Save and analyze" },
  material_saved: { zh: "机会材料已保存。", en: "Opportunity materials saved." },
  material_saved_analyzing: { zh: "机会材料已保存，正在分析岗位要求。", en: "Materials saved. Analyzing the role requirements." },
  studio_no_target: { zh: "还没有可用的目标岗位", en: "No target jobs yet" },
  studio_no_target_note: { zh: "请先将目标岗位加入机会管线，再创建对应的定制简历。", en: "Add a target role to your pipeline before creating a tailored resume." },
  studio_go_pipeline: { zh: "去机会管线", en: "Open pipeline" },
  studio_template_for: { zh: "适合：{use}", en: "Best for: {use}" },
  studio_template_use_plain: { zh: "通用投递、ATS", en: "General applications, ATS" },
  studio_template_use_bar: { zh: "产品、运营、商科", en: "Product, operations, business" },
  studio_template_use_center: { zh: "学生、研究、校园经历", en: "Students, research, campus work" },
  studio_template_use_tight: { zh: "经历较多、需要压缩一页", en: "Dense experience, one-page fit" },
  studio_template_use_block: { zh: "工程、技术、层级清晰的经历", en: "Engineering, technical, structured experience" },
  studio_template_use_quiet: { zh: "资深职场、克制表达", en: "Senior professionals, restrained presentation" },
  studio_template_use_default: { zh: "专业简历", en: "Professional resumes" },
  studio_delivery_title: { zh: "交付检查", en: "Delivery check" },
  studio_delivery_clear: { zh: "这份简历可以交付", en: "This resume is ready to deliver" },
  studio_delivery_blocked: { zh: "还有 {n} 个硬伤需要处理", en: "{n} blockers still need attention" },
  studio_delivery_warn: { zh: "另有 {n} 条优化建议，不阻止导出", en: "{n} recommendations remain; they do not block export" },
  studio_delivery_pages: { zh: "{n} 页", en: "{n} pages" },
  studio_delivery_paper: { zh: "纸张 {paper}", en: "Paper {paper}" },
  studio_delivery_fix: { zh: "查看全部建议", en: "Review all recommendations" },
  studio_delivery_files: { zh: "真实文件", en: "Files" },
  studio_delivery_bilingual: { zh: "中英文合并稿", en: "Bilingual resume" },
  studio_export_word: { zh: "导出 Word", en: "Export Word" },
  studio_pdf_font_access: { zh: "无法读取预览字体。请在浏览器设置中允许访问本机字体，或使用系统打印保存 PDF", en: "Preview fonts are unavailable. Allow local font access in browser settings, or use system printing to save a PDF" },
  studio_export_failed: { zh: "{kind} 生成失败，已保留当前简历", en: "Couldn't create {kind}; your resume is unchanged" },
  studio_export_print: { zh: "使用系统打印", en: "Use system print" },
  studio_document_more: { zh: "文档操作", en: "Document actions" },
  studio_exporting_short: { zh: "处理中…", en: "Working…" },
  studio_draft_saving_short: { zh: "处理中", en: "Working" },
  studio_draft_saved_short: { zh: "已保留", en: "Preserved" },
  studio_save_state_saved: { zh: "已保存", en: "Saved" },
  studio_save_state_unsaved: { zh: "有未保存修改", en: "Unsaved changes" },
  studio_save_state_local: { zh: "草稿已保留", en: "Draft preserved" },
  studio_save_state_failed: { zh: "保存失败，草稿已保留", en: "Save failed; draft preserved" },
  studio_save_state_syncing: { zh: "正在同步", en: "Syncing" },
  studio_save_state_retry: { zh: "同步待重试", en: "Sync pending retry" },
  studio_switch_unsaved: { zh: "请先保存或取消当前修改，再切换简历。", en: "Save or cancel the current edits before switching resumes." },
  studio_tailored_clear_confirm: { zh: "清除这份岗位改写稿？基础简历不会受影响。", en: "Clear this tailored draft? Your base resume will not be changed." },
  undo: { zh: "撤销", en: "Undo" },
  redo: { zh: "重做", en: "Redo" },
  var_master: { zh: "基础简历", en: "Base resume" },
  export_pdf: { zh: "导出 PDF", en: "Export PDF" },
  jd_requirements: { zh: "岗位要求", en: "What the job wants" },
  studio_note: { zh: "右侧简历的每条要点都能追溯到一个要求和一张经历卡。", en: "Every bullet on the right traces to a requirement and a story card." },
  ai_suggestions: { zh: "AI 建议", en: "AI suggestions" },
  all_resolved: { zh: "建议已全部处理。", en: "All suggestions resolved." },
  keep_mine: { zh: "保留原文", en: "Keep mine" },
  // the rail points at the edit instead of carrying a second accept/reject
  accept_all: { zh: "全部采纳 {n} 条", en: "Accept all {n}" },
  accept: { zh: "采纳", en: "Accept" },
  doc_summary: { zh: "概述", en: "Summary" },
  doc_experience: { zh: "经历", en: "Experience" },
  sd_title: { zh: "AI 产品经理", en: "AI Product Manager" },
  sd_title_tag: { zh: "智能体产品、增长", en: "Agent products, growth" },
  sd_summary_body: {
    zh: "做 AI 智能体平台的产品经理。先看评测，再看模型，把不可靠的智能体做成团队敢在生产环境里依赖的产品。",
    en: "Product manager for AI agent platforms. I start from the eval, then the model, turning unreliable agents into products teams can trust in production.",
  },
  sd_role: { zh: "资深 PM", en: "Senior PM" },
  sd_org: { zh: "字节跳动", en: "Notion" },
  sb1: {
    zh: "为内部智能体平台搭建评测与测试框架层，运行规模扩大到每周 4 万次。",
    en: "Built the evaluation and harness layer for an internal agent platform, scaling it to 40k weekly runs.",
  },
  sb2: {
    zh: "用失败分类体系定位工具调用中的静默漂移，两个季度将静默失败降低 63%。",
    en: "Traced silent tool-call drift with a failure taxonomy, cutting silent failures 63% in two quarters.",
  },
  sb3: { zh: "负责消费级 app 的增长循环产品。", en: "Led product for the consumer app's growth loop." },
  sb3_to: { zh: "负责 SDK、公开接口与自助漏斗，也就是其他团队在上面开发的那层平台。", en: "Owned the SDK + public API surface and self-serve funnel — the platform other teams built on." },
  sb3_why: { zh: "腾讯这个岗位看重平台主导权，对消费增长兴趣不大。建议改写成平台方向。", en: "This one wants platform ownership, not consumer growth. Reframe to the platform story." },
  sb4: { zh: "和应用研究团队协作，把评测发现变成上线的产品。", en: "Partnered with applied research to turn eval findings into shipped product." },
  ev_agent: { zh: "Agent Harness", en: "Agent Harness" },
  ev_growth: { zh: "增长循环", en: "Growth Loop" },
  ev_sdk: { zh: "SDK 平台", en: "SDK Platform" },

  // resume studio — variants (master + tailored) & version history
  var_source_note: { zh: "包含全部经历与基本信息", en: "Includes all experience and profile details" },
  var_variants: { zh: "定制版本", en: "Tailored versions" },

  // resume studio — 多份简历（同一个人的不同求职方向各一份）
  err_byok_access: { zh: "自带模型的使用权限已失效，请在模型服务设置中检查套餐或授权。", en: "Your access to bring your own key has expired or been revoked. Check your plan or license in model service settings." },
  err_byok_connection: { zh: "自带模型服务暂不可用，请在模型服务设置中检查密钥、模型权限和服务商余额。", en: "Your model connection is unavailable. Check your API key, model access and provider balance in model service settings." },
  err_model_connection_changed: { zh: "模型连接已变更，请重新发起这项操作。", en: "The model connection changed. Start this operation again." },
  byok_plan_active: { zh: "当前方案已包含 BYOK 使用资格。", en: "Your current plan includes BYOK access." },
  byok_lifetime_active: { zh: "BYOK 永久授权已开通。", en: "BYOK lifetime access is active." },
  byok_add: {zh: "添加模型", en: "Add model"},
  byok_choose: {zh: "选择服务商", en: "Choose a provider"},
  byok_edit: {zh: "编辑连接", en: "Edit connection"},
  byok_back: {zh: "返回", en: "Back"},
  byok_hosted: {zh: "Greenroom 托管服务", en: "Greenroom hosted"},
  byok_hosted_hint: {zh: "使用套餐 Credits", en: "Uses plan Credits"},
  byok_saved: {zh: "默认模型", en: "Default model"},
  byok_empty: {zh: "连接你常用的模型", en: "Connect your models"},
  byok_empty_hint: {zh: "使用自己的 API Key，模型费用由服务商收取。", en: "Use your own API key and pay your provider directly."},
  byok_key: {zh: "API Key", en: "API key"},
  byok_key_placeholder: {zh: "粘贴 API Key", en: "Paste your API key"},
  byok_key_saved: {zh: "已保存，留空不变", en: "Saved, leave blank to keep"},
  byok_get_key: {zh: "获取密钥", en: "Get a key"},
  byok_model: {zh: "模型", en: "Model"},
  byok_model_placeholder: {zh: "选择或输入模型 ID", en: "Choose or enter a model ID"},
  byok_search: {zh: "搜索模型", en: "Search models"},
  byok_load_models: {zh: "读取模型", en: "Load models"},
  byok_reload_models: {zh: "刷新", en: "Refresh"},
  byok_manual: {zh: "手动输入", en: "Enter manually"},
  byok_select: {zh: "从列表选择", en: "Choose from list"},
  byok_no_models: {zh: "暂无模型，可手动填写", en: "No models. Enter an ID manually."},
  byok_catalogue_failed: {zh: "暂时无法读取，可手动填写模型 ID。", en: "Could not load models. You can enter an ID manually."},
  byok_advanced: {zh: "高级设置", en: "Advanced"},
  byok_address: {zh: "服务地址", en: "Base URL"},
  byok_protocol: {zh: "接口格式", en: "API format"},
  byok_name: {zh: "连接名称", en: "Connection name"},
  byok_custom: {zh: "自定义", en: "Custom"},
  byok_connect: {zh: "连接并使用", en: "Connect and use"},
  byok_save: {zh: "保存", en: "Save"},
  byok_connecting: {zh: "正在测试连接…", en: "Testing connection…"},
  byok_unverified: {zh: "未测试", en: "Not tested"},
  byok_delete: {zh: "删除连接", en: "Delete connection"},
  byok_delete_question: {zh: "删除这项连接？", en: "Delete this connection?"},
  byok_delete_current: {zh: "删除后需重新选择模型服务。", en: "Choose a model service after deleting this connection."},
  byok_cancel: {zh: "取消", en: "Cancel"},
  byok_discard: {zh: "放弃更改", en: "Discard changes"},
  byok_discard_question: {zh: "放弃未保存的更改？", en: "Discard unsaved changes?"},
  byok_keep_editing: {zh: "继续编辑", en: "Keep editing"},
  byok_failed: {zh: "连接失败，请检查密钥、模型和服务商余额。", en: "Connection failed. Check the key, model and provider balance."},
  byok_key_invalid: {zh: "请检查 API Key。", en: "Check your API key."},
  byok_model_invalid: {zh: "请输入有效的模型 ID。", en: "Enter a valid model ID."},
  byok_endpoint_invalid: {zh: "请填写公开的 HTTPS 服务地址。", en: "Enter a public HTTPS endpoint."},
  byok_key_required: {zh: "更换服务地址或服务商后，请重新填写密钥。", en: "Enter a new key after changing the provider or endpoint."},
  byok_rate: {zh: "请稍后重试。", en: "Try again shortly."},
  byok_changed: {zh: "连接已变更，请刷新后重试。", en: "The connection changed. Refresh and try again."},
  byok_access_required: {zh: "需要付费套餐或 BYOK 授权。", en: "A paid plan or BYOK license is required."},
  byok_off: {zh: "BYOK 尚未开放。", en: "BYOK is not available yet."},
  byok_privacy: {zh: "密钥加密保存", en: "Keys are encrypted"},
  byok_billing: {zh: "费用由模型服务商收取", en: "Your provider bills model usage"},
  byok_test_cost: {zh: "连接测试会向服务商发送一条简短请求，可能产生少量费用。", en: "The connection test sends a short request and may incur a small provider charge."},
  byok_custom_hint: {zh: "支持公开 HTTPS 接口；不支持本机或局域网地址。", en: "Public HTTPS endpoints only; local and private network addresses are not supported."},
  byok_show_key: {zh: "显示密钥", en: "Show key"},
  byok_hide_key: {zh: "隐藏密钥", en: "Hide key"},
  byok_refresh: {zh: "刷新", en: "Refresh"},
  byok_load_failed: {zh: "暂时无法读取模型设置。", en: "Could not load model settings."},
  byok_login: {zh: "登录后连接模型。", en: "Sign in to connect a model."},
  byok_preview: {zh: "示例空间不可更改模型连接。", en: "Model connections cannot be changed in a demo workspace."},
  byok_limit: {zh: "最多保存 20 项模型连接。", en: "You can save up to 20 model connections."},
  set_model_service: { zh: "模型服务", en: "Model service" },
  set_model_service_desc: { zh: "选择托管服务或连接自己的模型密钥", en: "Use hosted models or connect your own model key" },
  set_group: { zh: "我的简历", en: "My resumes" },
  set_new: { zh: "新建简历", en: "New resume" },
  set_split_note: {
    zh: "为不同的求职方向各保留一份完整的简历",
    en: "One complete resume per direction you apply to",
  },
  /* 新建的三个来源。点一下就建好，不再先问名字 */
  set_add_copy: { zh: "复制当前简历", en: "Copy of the current resume" },
  set_add_import: { zh: "导入文件…", en: "Import a file…" },
  set_add_blank: { zh: "空白简历", en: "Blank resume" },
  /* 自动给的占位名。这份有了正文之后，会换成从正文里认出来的职位 */
  set_default_name: { zh: "简历 {n}", en: "Resume {n}" },
  set_rename: { zh: "重命名", en: "Rename" },
  set_manage: { zh: "管理「{name}」", en: "Manage “{name}”" },
  set_rename_title: { zh: "重命名简历", en: "Rename resume" },
  set_name_ph: { zh: "例如：产品方向", en: "e.g. Product roles" },
  set_del: { zh: "删除此简历", en: "Delete this resume" },
  set_created: { zh: "已新建「{name}」", en: "Created “{name}”" },
  set_switched: { zh: "已切换至「{name}」", en: "Switched to “{name}”" },
  set_renamed: { zh: "已重命名为「{name}」", en: "Renamed to “{name}”" },
  set_deleted: { zh: "已删除「{name}」", en: "Deleted “{name}”" },
  set_archive: { zh: "归档此简历", en: "Archive this resume" },
  set_archived: { zh: "已归档「{name}」", en: "Archived “{name}”" },
  set_archived_count: { zh: "已归档 {n} 份简历", en: "{n} archived resumes" },
  set_archive_title: { zh: "已归档的简历", en: "Archived resumes" },
  set_archive_note: {
    zh: "归档的简历不会出现在日常工作区，正文、历史版本和版式仍会完整保留。",
    en: "Archived resumes stay out of your active workspace while preserving their content, history, and layout.",
  },
  set_restore: { zh: "恢复", en: "Restore" },
  set_restored: { zh: "已恢复「{name}」", en: "Restored “{name}”" },
  set_del_title: { zh: "删除「{name}」？", en: "Delete “{name}”?" },
  set_del_body: {
    zh: "该简历的正文与历史版本将一并删除，且无法撤销。其余简历不受影响。",
    en: "The text and version history of this resume will be deleted, and this cannot be undone. Your other resumes are unaffected.",
  },
  set_full: {
    zh: "已达 {n} 份上限",
    en: "{n} of {n} used",
  },
  ver_history: { zh: "版本历史", en: "Version history" },
  ver_current: { zh: "当前", en: "Current" },
  // 主档真实版本（导入/更换/恢复时记快照）
  // 页头范式统一后各屏的说明行
  // 作战室总览的两块速读
  room_peek_research: { zh: "调研速读", en: "Research digest" },
  room_peek_questions: { zh: "可能会被问", en: "Likely questions" },
  room_jd_title: { zh: "招聘信息原文", en: "Job posting" },
  room_jd_add: { zh: "补上招聘信息", en: "Add posting" },
  room_jd_copy: { zh: "复制全文", en: "Copy full text" },
  room_jd_edit: { zh: "编辑原文", en: "Edit posting" },
  room_jd_save: { zh: "保存招聘信息", en: "Save posting" },
  room_jd_saved: { zh: "招聘信息已保存", en: "Posting saved" },
  room_jd_chars: { zh: "{n} 字", en: "{n} characters" },
  room_jd_placeholder: {
    zh: "粘贴招聘页面中的岗位职责、任职要求及其他说明…",
    en: "Paste the responsibilities, qualifications, and other details from the job page…",
  },
  room_jd_too_short: {
    zh: "招聘信息至少需要 40 个字，才能可靠地解析岗位要求。",
    en: "Add at least 40 characters so the requirements can be read reliably.",
  },
  room_jd_changed: {
    zh: "招聘信息已修改。重新解析后，匹配、调研和面试准备才会按新版更新。",
    en: "The posting changed. Re-read it to update matching, research, and interview prep.",
  },
  room_jd_reparse: { zh: "重新解析", en: "Re-read posting" },
  // 找岗位结果的三档判词与可核对初判分
  // 真机会的四类标准材料（按工作区状态现算）
  mat_resume: { zh: "定制简历", en: "Tailored resume" },
  mat_report: { zh: "匹配报告", en: "Fit report" },
  mat_research: { zh: "公司调研", en: "Company research" },
  mat_script: { zh: "面试逐字稿", en: "Interview script" },
  ver_kind_create: { zh: "新建", en: "Created" },
  ver_kind_import: { zh: "导入", en: "Imported" },
  ver_kind_replace: { zh: "更换", en: "Replaced" },
  ver_kind_restore: { zh: "恢复", en: "Restored" },
  ver_kind_generated: { zh: "AI 生成", en: "AI generated" },
  ver_kind_edited: { zh: "手工编辑", en: "Edited" },
  ver_restored_real: { zh: "已恢复为当前简历", en: "Restored as the current resume" },
  tailored_at_short: { zh: "定制于 {d}", en: "Tailored {d}" },
  ver_by_you: { zh: "你", en: "You" },
  ver_by_ai: { zh: "AI", en: "AI" },
  ver_restore: { zh: "恢复此版本", en: "Restore this version" },
  ver_compare: { zh: "比较版本", en: "Compare" },
  ver_compare_title: { zh: "与当前版本比较", en: "Compare with current" },
  ver_compare_summary: { zh: "{at} 的版本，共 {n} 行发生变化", en: "Version from {at}; {n} changed lines" },
  ver_compare_removed: { zh: "历史版本中存在", en: "In older version" },
  ver_compare_added: { zh: "当前版本中存在", en: "In current version" },
  ver_delete: { zh: "删除记录", en: "Delete record" },
  ver_delete_title: { zh: "删除这条版本记录？", en: "Delete this version record?" },
  ver_delete_body: { zh: "将删除 {at} 保存的历史快照，不会修改当前简历。删除会同步到其他设备，且无法撤销。", en: "This removes the snapshot saved {at} without changing the current resume. The deletion syncs across devices and cannot be undone." },
  ver_deleted: { zh: "版本记录已删除", en: "Version record deleted" },
  ver_back_latest: { zh: "回到最新版本", en: "Back to latest" },
  ver_viewing: { zh: "正在查看历史版本，无法编辑", en: "Viewing an older version — read-only" },
  ver5_sum: { zh: "当前使用，已按腾讯这条机会定制", en: "Current, tailored to Databricks" },
  ver4_sum: { zh: "强化智能体主线，量化前置", en: "Agent track strengthened, metrics moved up" },
  /* v3 和 v1 原来缺键，版本历史里就直接显示出「ver3_sum」这行字。
     作者按 n % 2 算：v1、v3、v5 是他自己改的，v2、v4 是 AI 改的。 */
  ver3_sum: { zh: "自己补了一段智能体经历", en: "Added an agent entry by hand" },
  ver2_sum: { zh: "首轮 AI 定制，补齐招聘信息里的关键词", en: "First AI pass; posting keywords filled in" },
  ver1_sum: { zh: "导入的原文，尚未修改", en: "Raw import, untouched" },
  ver5_when: { zh: "刚刚", en: "just now" },
  ver4_when: { zh: "2 天前", en: "2d ago" },
  ver3_when: { zh: "3 天前", en: "3d ago" },
  ver2_when: { zh: "5 天前", en: "5d ago" },
  ver1_when: { zh: "上周", en: "last week" },
  ver_sum_early: {
    zh: "AI 产品经理，负责智能体平台和消费级产品增长。",
    en: "AI product manager working on agent platforms and consumer growth.",
  },
  ver_sum_raw: {
    zh: "产品经理。负责智能体平台，以及一款消费级应用的增长。",
    en: "Product manager. Agent platform, plus growth on a consumer app.",
  },

  // atlas
  turn_prep_plan: { zh: "根据这些信息生成准备计划", en: "Create a preparation plan from these insights" },
  generate_prep: { zh: "生成准备计划", en: "Create preparation plan" },
  /* 这两颗按钮说给对话听的话。写成他自己会说出口的样子——模型收到的和他手打的
     没有区别，工具选择也就不会因为入口不同而变（见 lib/run-in-chat.ts）。 */
  atlas_prep_ask: {
    zh: "我正在查看岗位地图中的「{role}」。请结合该岗位的面试重点与我的经历，生成一份准备计划：先说明相关经历和能力缺口，再列出后续准备事项。",
    en: "I am reviewing the “{role}” role in the Role Atlas. Compare its interview focus with my experience, identify relevant evidence and capability gaps, and create a preparation plan with clear next steps.",
  },
  atlas_prep_level_ask: {
    zh: "我正在查看岗位地图中的「{role}」，目标职级为「{name}」。请根据该职级的能力要求评估我的经历，说明差距，并生成后续准备计划。",
    en: "I am reviewing the “{role}” role in the Role Atlas and targeting the {name} level. Assess my experience against this level's expectations, identify the gaps, and create a preparation plan.",
  },
  clearance: { zh: "通行等级", en: "Clearance" },

  // live setup
  /* 实时与模拟使用同一个名词型分区标题，避免口语问句。 */
  which_interview: { zh: "选择面试机会", en: "Select an interview" },
  ls_no_opp: {
    zh: "暂无可用的面试机会。请先在机会管线中创建机会并补全所需材料。",
    en: "No interview opportunities are ready. Create one in the pipeline and complete the required materials.",
  },
  round_style: { zh: "面试轮次", en: "Interview round" },
  round_recruiter: { zh: "招聘初筛", en: "Recruiter screen" },
  /* 这两轮设置屏上写的就是 R1／R2，中英同形。补进字典是为了让对话那边也叫同一个名字 */
  round_r1: { zh: "R1", en: "R1" },
  round_r2: { zh: "R2", en: "R2" },
  round_panel: { zh: "多对一面试", en: "Panel interview" },
  /* 三种收音方式：外放 / 系统音频（虚拟声卡）/ 共享标签页 */
  /* 出问题才说的三句。别的情况这一屏一个字都不出 */
  prob_offline: { zh: "网络连接已断开。恢复连接后才能生成实时提词。", en: "You're offline. Reconnect to generate live prompts." },
  prob_mic_denied: { zh: "麦克风权限未开启。使用电脑扬声器收音时，请在浏览器设置中允许麦克风访问。", en: "Microphone access is off. If you're using computer speakers, allow microphone access in your browser settings." },
  prob_browser: { zh: "当前浏览器不支持所选收音方式。请使用最新版 Chrome 或 Edge，或选择其他音频来源。", en: "This browser doesn't support the selected audio source. Use the latest Chrome or Edge, or choose another source." },
  retry: { zh: "再试一次", en: "Try again" },
  /* 按用户的实际情形问，而不是问他要哪一路音频。视频面试大多数人戴耳机，
     默认那条路对他们听不到对面，所以这一节摆在明面上、写清后果。 */
  src_switched_sys: { zh: "音频来源已切换为“{name}”", en: "Audio source changed to “{name}”" },
  src_no_loopback: { zh: "未检测到虚拟声卡。请按照以下步骤完成安装。", en: "No virtual audio device detected. Follow the steps below to install one." },
  how_hear_h: { zh: "选择面试音频来源", en: "Choose the interview audio source" },
  case_speaker: { zh: "电脑扬声器", en: "Computer speakers" },
  case_speaker_m: { zh: "适合未佩戴耳机的会议；佩戴耳机时无法采集对方声音。", en: "For meetings without headphones. The other person's voice cannot be captured through headphones." },
  case_speaker_how: {
    zh: "该方式会同时识别双方声音。面试官提问结束后，说出“让我想想”或手动生成建议回答；回答结束后点击“继续识别下一题”。",
    en: "This source transcribes both voices. After the interviewer finishes, say “Let me think” or generate a suggested answer manually. When you finish answering, select “Continue to next question.”",
  },
  case_tab: { zh: "浏览器会议", en: "Browser meeting" },
  case_tab_m: { zh: "适合佩戴耳机、且会议在浏览器标签页中进行的场景。", en: "For meetings held in a browser tab while wearing headphones." },
  case_tab_how: {
    zh: "启动实时助手后，选择会议标签页并开启“共享标签页音频”。",
    en: "After starting the live assistant, select the meeting tab and enable “Share tab audio.”",
  },
  case_system: { zh: "桌面会议应用", en: "Desktop meeting app" },
  case_system_m: {
    zh: "适合佩戴耳机、且会议在桌面应用中进行的场景。",
    en: "For meetings held in a desktop app while wearing headphones.",
  },
  system_share_how: {
    zh: "启动实时助手后，选择“整个屏幕”并开启“共享系统音频”。macOS 需要 Chrome 141 或更高版本；旧版浏览器需先安装 BlackHole 等虚拟声卡。",
    en: "After starting the live assistant, select “Entire screen” and enable “Share system audio.” On macOS, this requires Chrome 141 or later; older versions need a virtual audio device such as BlackHole.",
  },
  input_device: { zh: "输入设备", en: "Input device" },
  device_default: { zh: "系统默认", en: "System default" },
  loopback_ok: { zh: "已选择虚拟声卡“{name}”，将从该设备采集会议音频。", en: "Virtual audio device “{name}” selected. Meeting audio will be captured from this device." },
  /* 这条的历史：先写「要密钥」（那一栏早已撤除），再写「要 FunASR」（托管转写上线前
     确实如此）。现在转写由服务端提供，真正的条件回到了登录本身。 */
  tab_needs_login: {
    zh: "请先登录以使用云端语音转写。",
    en: "Log in to use cloud transcription.",
  },
  level: { zh: "音量", en: "Level" },
  /* 第二块屏只能是同一浏览器的另一个标签页：同步走 BroadcastChannel（见
     live/session-store.ts），手机上打开只会永远停在「等待连接」。所以这里说的是
     它真能做到的事——另开一块屏、挪到第二台显示器上，面试那扇窗里就不留提词。 */
  use_phone: { zh: "在第二块屏幕显示提词", en: "Show prompts on a second screen" },
  scan_second: {
    zh: "将在新标签页打开；请移到未共享的显示器",
    en: "Opens in a new tab; move it to a display you're not sharing",
  },
  hotkeys: { zh: "快捷键", en: "Keyboard shortcuts" },
  hk_assist: { zh: "生成当前问题的建议回答", en: "Generate a suggested answer for the current question" },
  /* 认不出在面哪一家时用它。不回落到示例机会的公司名——那会在胶囊、驾驶舱和
     第二块屏上一起打出一家他没在面的公司。 */
  live_untitled: { zh: "面试中", en: "Interview" },
  hk_hide: { zh: "隐藏或显示提词", en: "Hide or show prompts" },
  /* 这两个原来是写死的英文 aria-label，读屏时在一排中文里蹦出两句英文 */
  live_collapse: { zh: "收起提词", en: "Collapse prompts" },
  live_expand: { zh: "展开提词", en: "Expand prompts" },
  live_move: { zh: "移动提词浮层", en: "Move prompt overlay" },
  /* 快捷键标签补上动词：按下会发生什么，不让人猜 */
  hk_opacity: { zh: "调整浮层背景透明度", en: "Adjust overlay background opacity" },
  hk_second: { zh: "打开第二屏提词", en: "Open second-screen prompts" },
  /* 这句原来写「依据：招聘信息」——那正是出事时的实况：只有 JD 进了上下文，模型照着
     招聘要求编他的履历。现在逐字稿、简历、经历库都在，文案要跟着说实话。 */
  grounded_in_jd: { zh: "依据：“{company}”机会的全部已保存材料", en: "Based on all saved materials for “{company}”" },
  grounded_thin: { zh: "“{company}”尚无职位描述；回答仅依据公司和岗位名称", en: "“{company}” has no job description; answers will use only the company and role names" },
  start_listening: { zh: "启动实时助手", en: "Start live assistant" },

  /* 顶部那条「候场中」横幅撤了：它和底栏「已就位」是同一件事的两种说法，一屏
     两个绿点状态，谁是真的说不清。状态只在底栏说一次；横幅里的隐私句并进右栏
     面板开头（lo_private_body），同一件事只在一处讲透。 */
  live_on_word: { zh: "实时助手运行中", en: "Live assistant is running" },
  lo_private_h: { zh: "控制提词显示位置", en: "Control where prompts appear" },
  lo_private_body: {
    zh: "如果需要共享屏幕，请将提词移到未共享的显示器或窗口。",
    en: "If you share your screen, move the prompts to a display or window that is not being shared.",
  },
  lo_armed: { zh: "准备就绪", en: "Ready" },
  /* 底栏是唯一的状态出口，绿色的「已就位」要配得上这个词：静默探测（网络、
     麦克风权限、浏览器能力）有一条没过，就换琥珀色的「还没就绪」；问题本身
     在主栏的问题条里给动作，这里不重复病情。 */
  live_not_ready: { zh: "暂未就绪", en: "Not ready" },
  /* 见底才说话，口径与 cr_low_body 同一套（计量单位统一为 Credits）；估算取
     lib/credits.ts 的 LIVE_SESSION_EST（每次提词 3 Credits × 约 90 次），不许在这儿另写一个数。 */
  live_low_credits: {
    zh: "剩余 {n} Credits，预计本场约需 {est} Credits；余额可能不足。",
    en: "{n} Credits remain; this session may use about {est}. Your balance may be insufficient.",
  },
  /* 模拟练习与实战原来互不引用，浮层的第一次使用被留在真实面试现场。
     一句安静的引导，把「第一次」挪进彩排。 */
  live_rehearse: { zh: "首次使用前，建议先通过模拟面试熟悉收音和提词流程。", en: "Before your first use, run a mock interview to learn the audio and prompting flow." },
  live_rehearse_go: { zh: "开始模拟面试", en: "Start mock interview" },

  /* 实时助手重构（screens/LiveSetup.tsx 的三个效果稿）。
     麦克风状态三句：已授权就只是一句话，不给动作；被拒或这浏览器不行是另一句；
     还没问过时出那个按钮。 */
  /* 方向 b 的三行就绪检查。写成他会问自己的三个问题，不写成功能名。 */
  /* 下拉里那条机会是示例时的后缀。中文用全角括号、英文前面要空一格，
     所以不能在代码里拼「（」——那样英文界面会出全角括号。 */

  // live assistant — pre-flight checks (the web-checkable ones run for real)
  /* 触发方式与误触发补救：静音 1.5 秒、并进窗口 12 秒 */
  trig_manual: { zh: "手动", en: "Manual" },
  trig_phrase: { zh: "口令", en: "Voice trigger" },
  trig_auto: { zh: "自动", en: "Auto" },
  trig_now: { zh: "生成建议回答", en: "Generate suggested answer" },
  trig_next: { zh: "继续识别下一题", en: "Continue to next question" },
  pause_short: { zh: "快速（1.0 秒）", en: "Quick (1.0s)" },
  pause_medium: { zh: "标准（1.6 秒）", en: "Standard (1.6s)" },
  pause_long: { zh: "宽松（2.2 秒）", en: "Relaxed (2.2s)" },
  speaker_phrase_hint: {
    zh: "电脑扬声器会同时识别双方声音。面试官提问结束后，说出“{phrase}”即可生成建议回答；建议回答生成后，你的回答不会被误识别为下一道问题。",
    en: "Computer speakers transcribe both voices. After the interviewer finishes, say “{phrase}” to generate a suggested answer. Once it is ready, your response will not be mistaken for the next question.",
  },
  speaker_manual_hint: {
    zh: "电脑扬声器会同时识别双方声音。面试官提问结束后，请手动生成建议回答；建议回答生成后，你的回答不会被误识别为下一道问题。",
    en: "Computer speakers transcribe both voices. Generate a suggested answer manually after the interviewer finishes. Once it is ready, your response will not be mistaken for the next question.",
  },
  speaker_answer_locked: {
    zh: "建议回答已生成。现在说的话会记录为你的回答，不会覆盖建议内容；回答结束后点击“继续识别下一题”。",
    en: "The suggested answer is ready. What you say now will be recorded as your response and will not replace it. When you finish, select “Continue to next question.”",
  },
  merge_pre: { zh: "问题补充", en: "Question add-on" },
  merge_go: { zh: "合并到当前问题", en: "Merge into current question" },

  // mock interview — setup (green room)
  mock_persona: { zh: "面试官风格", en: "Interviewer style" },
  persona_behavioral: { zh: "行为面试", en: "Behavioral" },
  persona_technical: { zh: "技术面试", en: "Technical" },
  persona_stress: { zh: "压力面试", en: "Stress" },
  persona_case: { zh: "案例面试", en: "Case" },
  persona_note_behavioral: {
    zh: "用具体经历回答：讲清背景、你的行动、结果。",
    en: "Answer with real stories — context, your actions, the result.",
  },
  persona_note_technical: {
    zh: "讲思路和取舍，别只停在结论。",
    en: "Show your reasoning and trade-offs, not just the answer.",
  },
  persona_note_stress: { zh: "连续追问，看你怎么稳住。", en: "Rapid follow-ups — stay composed under pressure." },
  persona_note_case: { zh: "拆解问题，一步步往下推。", en: "Break the problem down and reason step by step." },
  mock_mode: { zh: "默认输入", en: "Preferred input" },
  mode_text: { zh: "文本作答", en: "Typed" },
  mode_voice: { zh: "语音作答", en: "Voice" },
  mock_length: { zh: "题量", en: "Length" },
  len_quick: { zh: "精简", en: "Quick" },
  len_standard: { zh: "标准", en: "Standard" },
  len_full: { zh: "完整", en: "Full" },
  mock_q_unit: { zh: "题", en: "questions" },
  mock_plan_min: { zh: "约 {n} 分钟", en: "about {n} min" },
  // was "{公司} / {n} 题 / 约 {min} 分钟" — three facts chained with slashes
  mock_launch_meta: { zh: "{co}，{n} 道题，约 {min} 分钟", en: "{co}, {n} questions, about {min} min" },
  mock_start: { zh: "开始模拟面试", en: "Start the mock interview" },
  mock_no_opp_h: {
    zh: "还没有目标岗位",
    en: "No target roles yet",
  },
  mock_no_opp_sub: {
    zh: "先在机会管线中添加目标岗位并生成面试题，就可以开始模拟面试。",
    en: "Add a target role in Pipeline and generate interview questions to start a mock interview.",
  },
  mock_no_q: {
    zh: "该岗位还没有预测面试题，请先在机会详情中生成，再开始模拟。",
    en: "No predicted questions for this role yet — generate them in the opportunity view first.",
  },
  mock_prep_first: { zh: "先出一份预测题", en: "Draft the questions first" },
  mock_prep_first_sub: {
    zh: "模拟面试照着预测题问。{co} 已经解析过了，出一次题就能开始。",
    en: "The mock runs off the predicted questions. {co} is already parsed — one run and you can start.",
  },

  // mock interview — green-room warm-up (setup register)
  mw_pick: { zh: "选择目标岗位", en: "Choose a target role" },
  mw_focus_h: { zh: "本次重点", en: "Session focus" },
  mw_focus_sub: { zh: "最多选择两项", en: "Choose up to two" },
  focus_structure: { zh: "结构", en: "Structure" },
  focus_specifics: { zh: "事实细节", en: "Specifics" },
  focus_delivery: { zh: "表达", en: "Delivery" },
  focus_pressure: { zh: "抗压追问", en: "Pressure" },
  /* 主配置区标题：与实时助手的「轮次与风格」使用同一套名词型句式。 */
  mw_tune: { zh: "重点与作答方式", en: "Focus and answer mode" },
  /* 「热身」这个叫法撤了：导航叫模拟练习，页内叫热身，一件事两个名字。 */
  mw_start: { zh: "开始模拟面试", en: "Start the mock interview" },
  /* 发车条第二行：练完会得到什么。四个维度就是教练报告真实的四维
     （lib/mock-session.ts 的 ReportDims），不另造说法。 */
  mw_report_promise: {
    zh: "结束后生成面试复盘报告，并从结构、证据、岗位匹配和追问应对四个维度评分。",
    en: "Generates a debrief report with scores for structure, evidence, role fit, and follow-up handling.",
  },

  /* 模拟练习重构（screens/MockSetup.tsx 的三个效果稿）。
     四颗重点标签旧版只写名词，选了会发生什么一个字都没说——补上一句悬停说明，
     句子写成「教练会盯什么」，因为那正是选它的后果。 */
  focus_note_structure: {
    zh: "评估回答是否先给出结论，再说明过程。",
    en: "Your coach watches whether the point lands first and the steps follow.",
  },
  focus_note_specifics: {
    zh: "评估回答是否包含量化信息及可验证依据。",
    en: "Your coach watches for real numbers and where they came from.",
  },
  focus_note_delivery: {
    zh: "评估语速、口头语和句子长度。",
    en: "Your coach watches your pace, filler words and sentence length.",
  },
  focus_note_pressure: {
    zh: "评估连续追问下的稳定性与回应质量。",
    en: "The interviewer keeps pushing to see whether you hold steady.",
  },
  /* 方向 c 把配置写成一句能读的话。占位符都是当前选中的那一档。 */
  mp_plan_sentence: {
    zh: "{persona}，{n} {unit}，{mode}，重点关注{focus}。",
    en: "{persona}, {n} {unit}, {mode}, focusing on {focus}.",
  },
  /* 一项重点都没挑时用这一句。上面那条硬留着「重点盯」三个字，后面接空白读不通 */
  mp_plan_sentence_nofocus: {
    zh: "{persona}，{n} {unit}，{mode}。",
    en: "{persona}, {n} {unit}, {mode}.",
  },
  mp_and: { zh: "和", en: " and " },

  // mock interview — live session
  mock_interviewer: { zh: "面试官", en: "Interviewer" },
  /* 候场屏眉标：原来是「{风格} / 面试官」，斜杠把一个身份切成两半；
     组合成一个称谓，中文不留空格，英文留。 */
  mock_persona_interviewer: { zh: "{p}试官", en: "{p} interviewer" },
  mock_ready_line: {
    zh: "面试官逐题提问，可能追问。可以随时结束；结束后生成教练报告。",
    en: "The interviewer asks one question at a time, with follow-ups. End at any point — scoring and a debrief follow.",
  },
  mock_begin: { zh: "开始", en: "Begin" },
  mock_back_setup: { zh: "返回设置", en: "Back to setup" },
  mock_qcount: { zh: "第 {i} / {n} 题", en: "Q {i} / {n}" },
  mock_end: { zh: "结束", en: "End" },
  mock_coach: { zh: "实时教练", en: "Live coach" },
  coach_structure: { zh: "结构", en: "Structure" },
  coach_spec_yes: { zh: "有数据", en: "has data" },
  coach_spec_no: { zh: "缺量化", en: "add a number" },
  coach_words_clean: { zh: "干净", en: "clean" },
  coach_words_filler: { zh: "{n} 处口头语", en: "{n} fillers" },
  mock_chars: { zh: "字", en: "chars" },
  mock_coach_foot: { zh: "只有你看得到，作答时实时更新。", en: "Only you see this. It updates as you answer." },
  mock_answer_ph: { zh: "说出你的回答，或直接打字……", en: "Speak your answer, or just type…" },
  mock_answer_ph_text: { zh: "输入你的回答……", en: "Type your answer…" },
  mock_db_count: { zh: "答了 {a} 题，共 {b} 题", en: "Answered {a} of {b} questions" },
  mock_mic: { zh: "语音", en: "Voice" },
  /* 听不了的时候照实说，并且说清这一屏还能打字——语音这一档起不来不等于这道题做不了 */
  mock_mic_unsupported: {
    zh: "这个浏览器没有语音识别，这一题请直接打字。",
    en: "This browser has no speech recognition — please type this one.",
  },
  mock_mic_denied: {
    zh: "麦克风权限被拒了。在地址栏左侧允许麦克风后重试，或直接打字。",
    en: "Microphone permission was denied. Allow it from the address bar, or type instead.",
  },
  mock_mic_needs: {
    zh: "这一路要能转写才听得了。请登录后使用托管转写，也可以直接打字。",
    en: "This path needs transcription. Log in to use the hosted service, or type instead.",
  },
  mock_mic_err: { zh: "语音没能起来，请直接打字。", en: "Voice didn't start — please type instead." },
  ui_trigger_mode: { zh: "提示触发方式", en: "Prompt trigger mode" },
  ui_pause_length: { zh: "停顿时长", en: "Pause duration" },
  ui_display_mode: { zh: "显示方式", en: "Display mode" },
  ui_opportunity_filter: { zh: "机会范围", en: "Opportunity filter" },
  ui_material_source: { zh: "材料来源", en: "Material source" },
  ui_tab_filter: { zh: "浏览器标签页范围", en: "Browser tab filter" },
  ui_job_region: { zh: "岗位地区", en: "Job region" },
  skip_to_content: { zh: "跳到工作区内容", en: "Skip to workspace content" },
  mock_skip: { zh: "跳过", en: "Skip" },
  mock_next: { zh: "下一题", en: "Next" },
  mock_see_result: { zh: "看结果", en: "See results" },
  probe_1: { zh: "能给我一个具体的数字或结果吗？", en: "Can you give me a concrete number or result?" },
  probe_2: { zh: "你个人做的那部分，再讲细一点。", en: "Zoom in on the part you personally did." },
  probe_3: { zh: "如果结果反过来，你会怎么处理？", en: "What would you have done if it had gone the other way?" },

  // mock interview — debrief
  mock_debrief_h: { zh: "复盘", en: "Debrief" },
  mock_overall: { zh: "综合表现", en: "Overall" },
  dim_structure: { zh: "结构", en: "Structure" },
  dim_specifics: { zh: "具体", en: "Specifics" },
  dim_relevance: { zh: "相关", en: "Relevance" },
  dim_delivery: { zh: "表达", en: "Delivery" },
  mock_your_answer: { zh: "你的回答", en: "Your answer" },
  mock_save: { zh: "存入复盘", en: "Save to debrief" },
  mock_saved: { zh: "已存入该岗位的复盘时间线。", en: "Saved to this role's debrief timeline." },
  mock_saved_hint: { zh: "存入后可在作战室的「复盘」里回看。", en: "Find it later under the role's Debrief tab." },
  mock_saved_done: { zh: "已存入复盘", en: "Saved" },
  mock_auto_saved: { zh: "报告与逐字记录已自动存入该岗位的复盘。", en: "Report and transcript saved automatically to this role." },
  mock_room_unavailable: {
    zh: "这场模拟面试无法打开：缺少机会信息，或对应机会已不在工作台。请重新选择一条机会后开始。",
    en: "This mock interview could not be opened because its opportunity is missing or no longer in your workspace. Choose an opportunity and start again.",
  },
  mock_last_report: { zh: "上一场报告", en: "Last report" },
  mock_last_for: { zh: "{co} — {role}", en: "{co} — {role}" },
  mock_open_report: { zh: "查看完整报告", en: "Open full report" },
  mock_transcript: { zh: "面试逐字记录", en: "Interview transcript" },
  mock_report_detail: { zh: "面试报告", en: "Interview report" },
  mock_report_fixes: { zh: "优先改进", en: "Priority improvements" },
  mock_report_local: { zh: "本场综合评分 {n} 分。", en: "Overall score for this session: {n}." },
  mock_question_n: { zh: "第 {n} 题", en: "Question {n}" },
  mock_return_to_setup: { zh: "已返回本场设置。已保存的复盘仍可查看，未完成的问答暂时无法恢复。", en: "Returned to the settings for this session. Saved reports remain available; unfinished conversations cannot currently be restored." },
  mock_guide_title: { zh: "面试练习", en: "Interview practice" },
  mock_guide_intro: { zh: "结合目标岗位要求，针对所选重点开展模拟面试。", en: "Practice for your target role, with questions tailored to your selected focus areas." },
  mock_guide_voice: { zh: "点击麦克风开始语音输入。识别结果将显示为文字，可编辑后发送。", en: "Use the microphone to dictate your answer, then review and edit the text before sending." },
  mock_guide_report_title: { zh: "面试复盘", en: "Interview review" },
  mock_guide_report: { zh: "面试结束后，可查看表现评估、改进建议和完整问答记录。复盘报告将自动保存至对应岗位。", en: "After the interview, review your performance assessment, recommendations, and full transcript. The report is saved automatically with the selected role." },
  mock_send_answer: { zh: "发送回答", en: "Send answer" },
  mock_answer_any_mode: { zh: "输入回答，或点击麦克风开始说话…", en: "Type your answer, or use the microphone…" },
  mock_voice_starting: { zh: "正在连接麦克风…", en: "Connecting microphone…" },
  mock_voice_stop: { zh: "结束听写", en: "Stop dictation" },
  mock_voice_start: { zh: "语音输入", en: "Dictate answer" },
  mock_voice_level: { zh: "麦克风音量", en: "Microphone level" },
  mock_voice_listening: { zh: "正在听写", en: "Listening" },
  mock_answer_editable: { zh: "语音转成文字后，可以修改再发送。", en: "Edit your transcribed answer before sending." },
  mock_question_loading: { zh: "面试官正在准备问题", en: "The interviewer is preparing a question" },
  mock_answer_label: { zh: "回答", en: "Answer" },
  mock_skipped_label: { zh: "（本题跳过，未作答）", en: "(Skipped; no answer)" },
  mock_export_transcript: { zh: "导出逐字记录", en: "Export transcript" },
  mock_export_report: { zh: "导出报告", en: "Export report" },
  /* 存进复盘时间线的那一条。教练给了结论就用他的，没给才用这一句报四个维度 */
  mock_round_title: { zh: "模拟面试 {n} 分", en: "Mock interview — scored {n}" },
  mock_round_sum: {
    zh: "答了 {n} 题。结构 {a} / 具体 {b} / 相关 {c} / 表达 {d}。",
    en: "{n} questions answered. Structure {a} / specifics {b} / relevance {c} / delivery {d}.",
  },
  mock_again: { zh: "再来一次", en: "Again" },
  mock_to_opp: { zh: "返回作战室", en: "Back to role" },
  p_skipped: { zh: "已跳过，可稍后补答", en: "Skipped — come back and answer this" },
  p_struct_ok: { zh: "结构清楚：背景到结果", en: "Clear arc: context to result" },
  p_struct_gap: { zh: "结构再收紧：先背景，后结果", en: "Tighten the arc: context, then result" },
  p_num_ok: { zh: "有量化，可信", en: "Quantified — credible" },
  p_num_gap: { zh: "加一个数字会更有力", en: "One number would land harder" },
  p_filler: { zh: "口头语偏多，说慢一点", en: "Trim the fillers, slow down" },
  p_short: { zh: "太短，多给一层细节", en: "Too short — add one more layer" },
  p_good: { zh: "干净利落", en: "Crisp and clean" },

  // live overlay
  question_detected: { zh: "当前问题", en: "Current question" },
  live_preparing: { zh: "正在生成建议回答", en: "Generating a suggested answer" },
  live_correct: { zh: "修改问题", en: "Edit question" },
  live_correct_placeholder: { zh: "输入正确的面试问题", en: "Enter the correct interview question" },
  live_correct_go: { zh: "保存并重新生成", en: "Save and regenerate" },
  live_generate: { zh: "生成建议回答", en: "Generate suggested answer" },
  live_regenerate: { zh: "重新生成", en: "Regenerate" },
  live_generating: { zh: "正在生成", en: "Generating" },
  live_history: { zh: "此前 {n} 轮问答", en: "{n} earlier interview turns" },
  live_history_label: { zh: "历史问答", en: "Interview history" },
  live_history_no_answer: { zh: "本轮未生成建议回答。", en: "No suggested answer was generated for this turn." },
  live_prev_q: { zh: "上一问", en: "Previous question" },
  live_next_q: { zh: "下一问", en: "Next question" },
  say_now: { zh: "建议回答", en: "Suggested answer" },
  grounded_pct: { zh: "依据覆盖 {n}%", en: "{n}% evidence coverage" },
  if_pushed: { zh: "追问准备", en: "Follow-up prep" },
  ask_back: { zh: "可用反问", en: "Question to ask" },
  ask_back_action: { zh: "准备反问", en: "Prepare a question to ask" },
  follow_up: { zh: "预判追问", en: "Anticipate follow-ups" },
  shorter: { zh: "精简版", en: "Short version" },
  shorter_action: { zh: "精简回答", en: "Shorten answer" },
  listening: { zh: "语音识别中", en: "Transcribing" },
  /* 胶囊上那个点原来一直亮着，不管有没有真在听。现在按真实状态说话，而且每一句都
     带下一步——面试当中看到一句「没在听」只会让人更急。 */
  listen_paused: { zh: "语音识别已暂停", en: "Transcription paused" },
  listen_starting: { zh: "正在连接音频来源", en: "Connecting to audio source" },
  listen_denied: { zh: "无法访问所选音频来源。请完成授权后重试。", en: "The selected audio source is unavailable. Grant access and try again." },
  listen_no_audio: { zh: "未检测到共享音频。重新共享时，请开启“共享标签页音频”。", en: "No shared audio detected. Share again and enable “Share tab audio.”" },
  listen_unsupported: { zh: "当前浏览器不支持该音频来源。请使用最新版 Chrome 或 Edge。", en: "This browser doesn't support the selected audio source. Use the latest Chrome or Edge." },
  listen_needs_key: { zh: "请先登录以使用语音转写，或改用电脑扬声器。", en: "Log in to use transcription, or switch to computer speakers." },
  listen_error: { zh: "语音识别已中断。请结束并重新启动实时助手。", en: "Transcription stopped. End and restart the live assistant." },
  /* 上游转写服务的三类故障分开说：处置完全不同——用量要补充、密钥要更换、
     参数不被接受是我们自己的 bug。含糊成一句「收音中断」等于让人无从下手。 */
  listen_asr_quota: {
    zh: "语音转写服务已达到用量上限。此次不会扣除账户 Credits，请稍后重试。",
    en: "The transcription service has reached its usage limit. No account Credits will be charged; try again later.",
  },
  listen_asr_auth: {
    zh: "语音转写服务暂时不可用。这是服务端配置问题，请稍后重试或联系支持。",
    en: "The transcription service is temporarily unavailable due to a server configuration issue. Try again later or contact support.",
  },
  listen_asr_config: {
    zh: "语音转写服务暂时不可用。这是服务端配置问题，请稍后重试或联系支持。",
    en: "The transcription service is temporarily unavailable due to a server configuration issue. Try again later or contact support.",
  },
  transcript: { zh: "对话转写", en: "Conversation transcript" },
  suggested_answer: { zh: "建议回答", en: "Suggested answer" },
  memory_sources: { zh: "回答依据", en: "Answer sources" },
  memory_sources_show: { zh: "回答依据 {n} 项", en: "{n} answer sources" },
  memory_sources_hide: { zh: "收起回答依据", en: "Hide answer sources" },
  grounded_guard: { zh: "回答仅引用已保存材料中的事实与数字。", en: "Answers use only facts and figures from your saved materials." },
  interviewer: { zh: "面试官", en: "Interviewer" },
  you: { zh: "我", en: "Me" },
  listening_dots: { zh: "正在识别语音…", en: "Transcribing…" },
  live_assist: { zh: "生成建议回答", en: "Generate suggested answer" },
  live_panel: { zh: "实时面板", en: "Live panel" },
  live_open_panel: { zh: "展开实时面板", en: "Open live panel" },
  src_note_script: { zh: "使用针对该问题准备过的回答。", en: "Uses an answer prepared for this question." },
  src_note_atlas: { zh: "使用岗位地图中与当前阶段相关的行业信息。", en: "Uses relevant industry guidance from the Role Atlas." },
  src_note_story: { zh: "使用经历库中的事实与有来源的量化结果。", en: "Uses facts and sourced results from your experience library." },

  // landing
  lp_product: { zh: "功能介绍", en: "Features" },
  /* 顶栏右上那一颗。登录与未登录同一句文案，只有指向不同——见 SiteNav。 */
  lp_open_app: { zh: "进入工作台", en: "Open workspace" },
  lp_eyebrow: { zh: "AI 求职作战系统", en: "AI job-search command center" },
  lp_h1: { zh: "从简历\n到 offer。", en: "Get from resume\nto offer." },
  lp_lede: {
    zh: "找岗位、管理机会、准备材料、练习面试，所有进展都在 Greenroom 汇总。",
    en: "Find roles, manage opportunities, prepare materials, and rehearse interviews—all in one workspace.",
  },
  lp_cta_resume: { zh: "建立我的求职工作台", en: "Set up my workspace" },
  lp_cta_demo: { zh: "查看示例工作台", en: "Explore the live workspace" },
  lp_feat_command: { zh: "指挥台", en: "Command" },
  lp_feat_command_t: {
    zh: "一个入口，推进整个求职流程。",
    en: "One place to move your search forward.",
  },
  lp_feat_command_b: {
    zh: "输入目标与岗位信息，或上传简历。Greenroom 会分析要求并给出下一步建议。",
    en: "Add a goal, job posting, or resume. Greenroom analyzes the role and recommends the next step.",
  },
  lp_feat_pipe: {
    zh: "机会管线",
    en: "Pipeline",
  },
  lp_feat_pipe_t: {
    zh: "所有机会，进展一目了然。",
    en: "See every opportunity at a glance.",
  },
  lp_feat_pipe_b: {
    zh: "集中查看阶段、匹配度、风险与待办，及时跟进重点机会，无需另做表格。",
    en: "Track stage, fit, risk, and next steps in one pipeline—without maintaining a separate spreadsheet.",
  },
  lp_feat_atlas: {
    zh: "岗位地图",
    en: "Atlas",
  },
  lp_feat_atlas_t: {
    zh: "投递前，先看懂岗位要求。",
    en: "Understand the role before you apply.",
  },
  lp_feat_atlas_b: {
    zh: "拆解职责、评估重点与常见缺口，明确该准备哪些经历，以及面试可能关注什么。",
    en: "See the responsibilities, evaluation criteria, and common gaps, then focus your preparation where it matters.",
  },
  lp_explore: { zh: "了解更多", en: "Explore" },
  lp_live_eyebrow: { zh: "实时提词，别人做不好的那一段", en: "Live — the part nobody else nails" },
  lp_live_t: {
    zh: "面试现场，快速抓住回答重点。",
    en: "Find the right talking points in the moment.",
  },
  lp_live_b: {
    zh: "实时识别问题，结合你的材料给出回答要点与依据。可在独立窗口或第二屏查看。",
    en: "Get relevant talking points from your materials in real time, in a separate window or on a second screen.",
  },
  lp_live_l1: { zh: "答案是提纲，供你自己讲，不是照读的稿子", en: "An outline to deliver, not a script to read" },
  lp_live_l2: { zh: "每个数字都标着出处，说出口之前能核", en: "Every number shows its source — check it before you say it" },
  lp_live_l3: { zh: "第二块屏幕做提词器，不出现在共享的屏幕上", en: "A second screen as the prompter, off the shared one" },
  lp_live_l4: { zh: "面试一结束就复盘，问了什么、你怎么答，原样留档", en: "Debrief the moment it ends — what they asked and how you answered, kept as it happened" },
  lp_sup_eyebrow: { zh: "可监督的 AI", en: "AI you can supervise" },
  lp_sup_t: { zh: "能自己执行任务，每一步都看得见。", en: "Agentic, not a black box." },
  lp_cta_h: { zh: "开始你的求职准备", en: "Start preparing for your job search" },
  lp_cta_b: { zh: "导入简历，添加目标岗位，开始修改材料和练习面试。", en: "Import your resume, add a target role, and start refining your materials and practising interviews." },
  lp_open_gr: { zh: "打开 Greenroom", en: "Open Greenroom" },
  lp_foot_copy: { zh: "© Greenroom", en: "© Greenroom" },
  lp_github: { zh: "GitHub", en: "GitHub" },
  lp_opensource: { zh: "开源仓库", en: "Source repository" },

  /* 页脚分栏（components/SiteFoot.tsx；法务页那份静态页由 build-legal.mjs 生成同一套）。
     栏头是分类名，栏里是真实去处 —— 站里没有的页面不往这儿写。 */
  foot_col_product: { zh: "产品", en: "Product" },
  foot_col_resources: { zh: "资源", en: "Resources" },
  foot_manual: { zh: "使用手册", en: "Manual" },
  /* 手册九页的页名。这里是唯一的真源：静态站那份由 scripts/build-legal.mjs 的 MANUAL
     表带着，check-legal 第 13 节比对两边，改一处必须改两处。 */
  man_quickstart: { zh: "快速上手", en: "Quick start" },
  man_pipeline: { zh: "机会与管线", en: "Opportunities and pipeline" },
  man_materials: { zh: "材料准备", en: "Preparing materials" },
  man_rehearsal: { zh: "模拟面试与复盘", en: "Rehearsal and debrief" },
  man_live: { zh: "实时助手", en: "Live assistant" },
  man_extension: { zh: "浏览器扩展", en: "Browser extension" },
  man_credits: { zh: "Credits 与计价", en: "Credits and pricing" },
  man_troubleshooting: { zh: "常见问题", en: "Troubleshooting" },
  man_boundaries: { zh: "使用边界与数据", en: "Boundaries and data" },
  /* 左栏底部的帮助入口 */
  help_center: { zh: "帮助中心", en: "Help center" },
  help_support: { zh: "联系支持", en: "Contact support" },
  help_open: { zh: "帮助", en: "Help" },
  foot_col_legal: { zh: "法律信息", en: "Legal information" },
  foot_col_contact: { zh: "联系我们", en: "Contact us" },
  foot_features: { zh: "功能介绍", en: "Features" },
  // landing hero shot + marquee + live showcase
  lp_shot_url: { zh: "Greenroom / 管线", en: "Greenroom / pipeline" },
  lp_shot_q: { zh: "「你会怎么评测一个 agent 产品？」", en: "“How would you evaluate an agent product?”" },
  lp_shot_one: { zh: "先讲 eval，别先讲模型。", en: "Start with the eval, not the model." },
  lp_shot_p1: { zh: "从用户结果定义任务成功。", en: "Define task success from the user outcome." },
  lp_shot_p2: { zh: "把用户指标和模型指标分开。", en: "Separate user vs model metric." },
  lp_shot_p3: { zh: "用失败分类体系闭环。", en: "Close the loop with a failure taxonomy." },
  lp_live_listening: { zh: "聆听中 腾讯 R2", en: "listening Databricks R2" },
  lp_grounded88: { zh: "88% 有据", en: "88% grounded" },

  // shell — collapsible rail
  rail_collapse: { zh: "收起侧栏", en: "Collapse sidebar" },
  rail_expand: { zh: "展开侧栏", en: "Expand sidebar" },
  // 右栏收归作战室后，这一栏装的是这条机会的情报（岗位地图、AI 计划、来源、缺口）
  rr_show: { zh: "展开情报栏", en: "Show context panel" },
  rr_hide: { zh: "收起情报栏", en: "Hide context panel" },
  resize_rail: { zh: "拖动调整侧栏宽度", en: "Resize sidebar" },
  resize_rr: { zh: "拖动调整情报栏宽度", en: "Resize context panel" },

  // atlas — career map
  close: { zh: "关闭", en: "Close" },
  ask_ai: { zh: "问 AI", en: "Ask AI" },

  // atlas — industry operating maps (rebuilt)
  atlas_lg_solid: { zh: "实线：有明确来源", en: "Solid line: source-backed" },
  atlas_lg_dashed: { zh: "虚线：基于参考框架推导", en: "Dashed line: framework-derived" },
  atlas_lg_weight: { zh: "线宽：依据可信度分级", en: "Line weight: confidence level" },
  atlas_lg_emerging: { zh: "新兴岗位", en: "Emerging role" },
  atlas_loop: { zh: "反馈回路", en: "Feedback loop" },
  atlas_soc: { zh: "职业分类码", en: "SOC code" },
  atlas_no_soc: { zh: "暂无标准职业分类码", en: "No standard occupational code" },
  soc_full: {
    zh: "美国劳工部 O*NET-SOC 标准职业分类码",
    en: "O*NET-SOC, the U.S. standard occupational classification",
  },
  atlas_upstream: { zh: "上游交接", en: "Upstream handoffs" },
  atlas_downstream: { zh: "下游交接", en: "Downstream handoffs" },
  atlas_mobility: { zh: "职业发展路径", en: "Career paths" },
  atlas_mobility_note: {
    zh: "展示岗位之间常见的转岗与晋升方向，并与业务流程中的工作交接分别说明。",
    en: "Shows common lateral and promotional paths between roles, separately from operational handoffs.",
  },
  atlas_iv_screens: { zh: "面试重点", en: "Interview focus" },
  atlas_iv_asks: { zh: "高频问题", en: "Common questions" },
  atlas_iv_insider: { zh: "专业视角", en: "Professional perspective" },
  atlas_iv_followups: { zh: "追问", en: "Follow-ups" },

  /* ── 岗位地图那三屏 ─────────────────────────────────────────────────────────
     这三屏原来把中英两句直接写在显示的地方（八十二处），切语言照样对，但校文案
     得翻三个文件才找得全。下面按屏归拢：axm 是运转图本身，axf 是它外面那一圈，
     axp 是岗位图谱。三屏共用的几条放在最前面。
     ────────────────────────────────────────────────────────────────────── */
  atlas_hot: { zh: "热门", en: "Popular" },
  atlas_new: { zh: "新兴", en: "Emerging" },

  /* ---- 助手栏（右侧常驻那一栏）---- */
  ai_panel: { zh: "助手", en: "Assistant" },
  ai_resize: { zh: "拖动调整助手栏宽度", en: "Resize the assistant panel" },
  thread_history_empty: { zh: "开始新对话后，记录会显示在这里。", en: "Your conversations will appear here once you start chatting." },
  thread_search_empty: { zh: "没有找到匹配的对话。", en: "No matching conversations." },
  thread_show_all: { zh: "查看全部", en: "Show all chats" },
  thread_show_less: { zh: "收起列表", en: "Show recent chats" },
  thread_actions: { zh: "对话操作：{name}", en: "Chat actions: {name}" },
  thread_rename: { zh: "重命名对话", en: "Rename chat" },
  thread_name: { zh: "对话名称", en: "Chat name" },
  thread_pin: { zh: "置顶对话", en: "Pin chat" },
  thread_unpin: { zh: "取消置顶", en: "Unpin chat" },
  thread_chats: { zh: "对话", en: "Chats" },
  thread_delete: { zh: "删除", en: "Delete" },
  thread_delete_confirm: { zh: "删除“{name}”？这条对话的消息将被删除，无法恢复。已保存的机会和资料不会删除。", en: "Delete “{name}”? Its messages will be permanently deleted. Saved opportunities and materials will remain." },
  thread_rename_failed: { zh: "未能重命名，请确认对话仍存在，名称为 1–120 个字符。", en: "Could not rename. Check that the chat still exists and use 1–120 characters." },
  thread_delete_failed: { zh: "暂时无法删除，请稍后重试。", en: "Could not delete this chat. Try again shortly." },
  ai_history: { zh: "对话记录", en: "Chat history" },
  ai_new_thread: { zh: "新对话", en: "New chat" },
  ai_wide: { zh: "加宽助手栏", en: "Widen" },
  ai_narrow: { zh: "收窄助手栏", en: "Narrow" },
  ai_search_ph: { zh: "搜索对话", en: "Find a chat" },
  ai_greet_am: { zh: "早上好。", en: "Good morning." },
  ai_greet_pm: { zh: "下午好。", en: "Good afternoon." },
  ai_greet_eve: { zh: "晚上好。", en: "Good evening." },
  ai_greet_night: { zh: "你好。", en: "Hello." },
  ai_greet_sub: { zh: "需要我协助处理什么？", en: "What can I help you with?" },
  room_back: { zh: "回到管线", en: "Back to pipeline" },
  ai_composer_ph: { zh: "输入 @ 引用资料，输入 / 查看可用操作", en: "Type @ to tag a resource or / for what I can do" },
  ai_sug_pipe: { zh: "评估机会优先级", en: "Prioritize opportunities" },
  ai_sug_pipe_d: { zh: "综合匹配度与时间节点", en: "Using fit and key dates" },
  ai_sug_pipe_q: {
    zh: "请根据岗位匹配度、招聘进度和关键时间节点，建议我优先推进哪些机会，并说明依据。",
    en: "Prioritize my opportunities using role fit, hiring stage, and key dates, and explain the reasoning.",
  },
  ai_sug_story: { zh: "优化经历表述", en: "Refine an experience" },
  ai_sug_story_d: { zh: "用于简历与面试表达", en: "For resumes and interview answers" },
  ai_sug_story_q: {
    zh: "请选择经历库中证据较弱的一项，优化为结构清晰、可用于面试作答的表述。",
    en: "Select a weakly supported story and rewrite it into a structured interview answer.",
  },
  ai_sug_iv: { zh: "准备目标岗位面试", en: "Prepare for a target-role interview" },
  ai_sug_iv_d: { zh: "基于职位要求生成问题", en: "Questions based on role requirements" },
  ai_sug_iv_q: { zh: "请基于该岗位要求生成五道面试题，并逐题进行练习。", en: "Create five questions from this role's requirements and practice them with me one at a time." },
  /* 这两张是按当前页面选择建议时补充的：简历工作室优先提供简历相关任务。 */
  ai_sug_cv: { zh: "评估当前简历", en: "Review the current resume" },
  ai_sug_cv_d: { zh: "识别优先改进项", en: "Identify priority improvements" },
  ai_sug_cv_q: {
    zh: "请评估当前简历，列出最需要优先改进的内容，并逐项说明原因。",
    en: "Look at my resume as it stands and name what most needs fixing, with the reason for each.",
  },
  ai_sug_find: { zh: "搜索匹配岗位", en: "Find matching roles" },
  ai_sug_find_d: { zh: "基于经历筛选合适机会", en: "Filtered using your experience" },
  ai_sug_find_q: {
    zh: "请根据我的经历搜索匹配岗位，并说明每个岗位的匹配依据。",
    en: "Find roles that match my experience, and say why each one matches.",
  },
  ai_sug_jd: { zh: "分析职位要求", en: "Analyze role requirements" },
  ai_sug_jd_d: { zh: "与个人经历逐项匹配", en: "Match each item to your experience" },
  ai_sug_jd_q: { zh: "请将我提供的职位描述整理为要求清单，并与我的经历逐项匹配。", en: "Organize the job description into a requirements checklist and match each item to my experience." },

  /* ---- 输入框里的 @ 与 ? ---- */
  cue_res_title: { zh: "引用资料", en: "Reference a resource" },
  cue_cmd_title: { zh: "能做什么", en: "What I can do" },
  slash_tailor: { zh: "根据该岗位要求定制简历", en: "Tailor my resume for this role" },
  slash_tailor_d: { zh: "结果显示在简历工作室，可逐条采纳", en: "Lands in the studio, accept line by line" },
  slash_prep: { zh: "帮我准备这场面试", en: "Get me ready for this interview" },
  slash_prep_d: { zh: "按岗位要求出题并起草逐字稿", en: "Questions from the role plus a script" },
  slash_mock: { zh: "陪我练一场", en: "Run a mock interview with me" },
  slash_mock_d: { zh: "安排好这场面试，进入模拟面试", en: "Set it up and drop you into the room" },
  slash_live: { zh: "我即将面试这家公司，帮我设置实时助手", en: "I have an interview coming up — set up the live assistant" },
  slash_live_d: { zh: "选择面试机会、轮次与音频来源，准备实时提词", en: "Selects the interview, round, and audio source for live prompts" },
  slash_stories: { zh: "把我的经历整理进经历库", en: "Pull my experience into the story bank" },
  slash_stories_d: { zh: "从简历提取核心经历并整理讲述要点", en: "Extract key experiences and talking points from your resume" },
  slash_resume: { zh: "优化简历中的指定段落", en: "Rewrite this section of my resume" },
  slash_resume_d: { zh: "逐段修改，支持随时撤销", en: "Edit section by section with instant undo" },
  slash_rematch: { zh: "重新评估当前岗位匹配度", en: "Re-evaluate fit for this role" },
  slash_rematch_d: { zh: "按当前材料重新评估匹配度", en: "Re-assessed against your current material" },
  slash_log: { zh: "我刚面完，记一下", en: "I just interviewed — log it" }, // copy-ok 斜杠命令示例，是用户自己会打的那句话
  slash_log_d: { zh: "记入对应机会的复盘", en: "Filed under that opportunity" },
  slash_find: { zh: "帮我找匹配的岗位", en: "Find roles that fit me" },
  slash_find_d: { zh: "按你的方向搜索，逐条评估匹配度", en: "Searched against your target direction, each result assessed" },
  slash_next: { zh: "现在最该做的是什么", en: "What should I do next" },
  slash_next_d: { zh: "查看工作台后给出判断", en: "Reads your workspace, then makes a call" },
  cue_none: { zh: "没有匹配的", en: "Nothing matches" },
  cue_nav: { zh: "上下选", en: "to navigate" },
  cue_pick: { zh: "选中", en: "to choose" },
  cue_close: { zh: "关闭", en: "to dismiss" },
  cue_opp: { zh: "机会", en: "opportunity" },
  cue_opp_d: { zh: "在投的公司与岗位", en: "Companies and roles in play" },
  cue_story: { zh: "经历", en: "experience" },
  cue_story_d: { zh: "经历库里的一段", en: "An entry from your story bank" },
  cue_role: { zh: "岗位", en: "role" },
  cue_role_d: { zh: "岗位地图里的一个岗", en: "A role from the atlas" },
  atlas_external: { zh: "客户与外部协作方", en: "Customers and external partners" },
  atlas_full_detail: { zh: "查看岗位详情", en: "View role details" },
  atlas_aka: { zh: "常见岗位名称", en: "Common titles" },

  // 运转图画面：图上画着的字（这些由排版函数写进 SVG，不在组件里）
  axm_attrition: { zh: "候选项目随环节逐步减少 →", en: "Candidate pool narrows by stage →" },
  axm_accumulate: { zh: "累计价值随环节提升 →", en: "Cumulative value increases by stage →" },
  axm_lever_default: { zh: "岗位资历随环节逐步提高", en: "Role seniority increases by stage" },
  axm_band_senior: { zh: "资深", en: "Senior" },
  axm_band_mid: { zh: "中级", en: "Mid-level" },
  axm_band_junior: { zh: "初级", en: "Junior" },
  axm_support_lane: { zh: "支持职能与外部协作", en: "Support functions and external partners" },
  axm_rework: { zh: " → 返工", en: " → Rework" },
  axm_stack_up: { zh: "能力向上支撑", en: "Capabilities support upper layers" },
  axm_stack_down: { zh: "需求向下传导", en: "Demand informs lower layers" },
  axm_flywheel: { zh: "核心成果", en: "Core outcome" },
  axm_platform: { zh: "平台", en: "Platform" },
  axm_demand_side: { zh: "需求侧", en: "Demand side" },
  axm_supply_side: { zh: "供给侧", en: "Supply side" },
  axm_orders: { zh: "订单需求", en: "Order demand" },
  axm_supply_list: { zh: "供给接入", en: "Supply onboarding" },
  axm_delivered: { zh: "履约完成", en: "Fulfilment completed" },
  axm_loop_supply: { zh: "供给增加，选择与体验随之改善", en: "Broader supply improves choice and experience" },
  axm_loop_orders: { zh: "订单密度提高，经营收益与供给意愿同步提升", en: "Higher order density improves economics and attracts more supply" },
  axm_no_soc_role: { zh: "新兴岗位，暂无标准职业分类码", en: "Emerging role with no standard occupational code" },
  axm_back_map: { zh: "返回行业全景", en: "Return to industry overview" },
  axm_dashed_note: { zh: "基于参考框架推导的交接关系", en: "Handoff derived from a reference framework" },
  axm_solid_note: { zh: "有明确来源依据的交接关系", en: "Handoff supported by a cited source" },
  axm_zoom: { zh: "地图缩放", en: "Map zoom" },
  axm_zoom_in: { zh: "放大地图", en: "Zoom in" },
  axm_zoom_out: { zh: "缩小地图", en: "Zoom out" },
  axm_fit: { zh: "完整显示地图", en: "Fit map to view" },
  axm_reset: { zh: "恢复默认视图", en: "Reset view" },
  axm_fs: { zh: "全屏查看", en: "Enter full screen" },
  axm_exit_fs: { zh: "退出全屏", en: "Exit full screen" },
  axm_canvas: { zh: "岗位运转图", en: "Role operating map" },
  axm_touch_hint: { zh: "拖动平移，双指缩放", en: "Drag to pan; pinch to zoom" },

  // 运转图外围：口径徽章、图例提示、转岗通道、环节名册
  axf_count: { zh: "{stages} 个环节，{seats} 个代表岗位", en: "{stages} stages, {seats} representative roles" },
  axf_lg_hint: {
    zh: "选择岗位查看职责详情，选择交接连线查看协作内容及其来源依据。",
    en: "Select a role for its responsibilities, or a handoff for its content and supporting sources.",
  },
  axf_mob_lane: { zh: "职业发展路径", en: "Career paths" },
  axf_mob_note: {
    zh: "以下展示常见的转岗与晋升方向，并与业务流程中的工作交接分别说明。",
    en: "These common lateral and promotional paths are shown separately from operational handoffs.",
  },
  axf_scope_industry: { zh: "行业概览", en: "Industry overview" },
  axf_scope_company: { zh: "企业视角", en: "Company view" },
  axf_scope_hybrid: { zh: "综合视角", en: "Combined view" },
  axf_stage_n: { zh: "本环节包含 {n} 个岗位", en: "This stage includes {n} roles" },
  // 岗位图谱：目录、岗位速览、岗位详情、职级对照表
  axp_seg_catalog: { zh: "目录", en: "Roles" },
  axp_seg_flow: { zh: "运转图", en: "Flow" },
  axp_context_controls: { zh: "岗位地图视图与行业", en: "Role map view and industry" },
  axp_search_label: { zh: "搜索岗位", en: "Search roles" },
  axp_search_placeholder: { zh: "搜索岗位、职能或别称", en: "Search roles, functions, or aliases" },
  axp_search_clear: { zh: "清除搜索", en: "Clear search" },
  axp_pick_industry: { zh: "选择行业", en: "Select an industry" },
  axp_pick_sub: { zh: "选择细分行业", en: "Select a subsector" },
  /* 带着一个招聘标题从作战室跳过来时，目录先按这个标题筛一遍（?q=）。
     文案要说清「这是按你那个标题搜的」，不然他以为目录只有这几个岗位。 */
  axp_q_h: { zh: "按「{q}」搜索到以下岗位", en: "Roles matching “{q}”" },
  axp_q_clear: { zh: "查看全部岗位", en: "Show all roles" },
  axp_q_none: {
    zh: "未找到与「{q}」匹配的岗位。请调整搜索词，或切换行业浏览。",
    en: "No roles match “{q}”. Revise your search or browse another industry.",
  },
  axp_emerging_role: { zh: "新兴岗位", en: "Emerging role" },
  axp_seniority: { zh: "职级范围", en: "Seniority" },
  axp_lv_n: { zh: "{n} 级", en: "Level {n}" },
  axp_screened_on_term: { zh: "面试重点（以「{name}」为例）", en: "Interview focus, using {name} as an example" },
  axp_see_in_map: { zh: "查看岗位上下游关系", en: "View upstream and downstream relationships" },
  axp_scope: { zh: "影响范围", en: "Scope" },
  axp_autonomy: { zh: "自主性", en: "Autonomy" },
  axp_ambiguity: { zh: "模糊度", en: "Ambiguity" },
  axp_impact: { zh: "影响力", en: "Impact" },
  axp_ladder: { zh: "职级阶梯", en: "Seniority ladder" },
  axp_ladder_note: {
    zh: "各职级的职责范围与能力要求逐步提升。展开任一职级，可查看具体差异。",
    en: "Responsibilities and expectations increase by level. Expand a level to review the differences.",
  },
  axp_terminal: { zh: "常见最高职级", en: "Common terminal level" },
  axp_yoe: { zh: "相关经验", en: "Relevant experience" },
  axp_level_screen: { zh: "该职级的面试重点", en: "Interview focus for this level" },
  axp_leap: { zh: "晋升关键", en: "Promotion criteria" },
  axp_across_co: { zh: "不同公司的对应职级", en: "Comparable levels across companies" },
  axp_across_co_note: { zh: "根据公开信息与社区经验整理，不代表相关公司的官方职级定义。", en: "Based on public information and community reports; not an official company designation." },
  axp_cn: { zh: "中国", en: "China" },
  axp_intl: { zh: "海外", en: "Overseas" },
  axp_matrix_hide: { zh: "收起完整职级对照表", en: "Hide full matrix" },
  axp_matrix_show: { zh: "展开完整职级对照表", en: "Show full level matrix" },
  axp_prep_level: { zh: "生成「{name}」职级准备计划", en: "Create a preparation plan for the {name} level" },
  axp_family_more: { zh: "同一职系的其他岗位", en: "Other roles in this job family" },
  axp_where_in_map: { zh: "岗位在运转图中的位置", en: "Role position in the operating map" },
  axp_mates_n: { zh: "本环节另有 {n} 个岗位", en: "This stage includes {n} other roles" },
  axp_mates_cut: { zh: "本环节另有 {n} 个岗位，以下展示其中 {k} 个", en: "This stage includes {n} other roles; {k} are shown here" },
  axp_mx_level: { zh: "职级", en: "Level" },
  axp_mx_term: { zh: "常见最高职级", en: "Common terminal level" },

  // W2 interaction feedback
  view: { zh: "查看", en: "View" },
  run_s_scan: { zh: "检索工作台与经历库", en: "Scan workspace & story bank" },
  run_s_draft: { zh: "起草回应", en: "Draft a response" },
  /* 真任务的运行卡 */
  run_s_extract: { zh: "抽取岗位事实", en: "Extract the job facts" },
  run_s_judge: { zh: "对照你的材料逐条判断", en: "Judge each requirement against you" },
  run_s_readstory: { zh: "读取这条经历", en: "Read this story" },
  run_opp_title: { zh: "解析这份招聘信息", en: "Read this job posting" },
  run_opp_reading: { zh: "识别公司与岗位…", en: "Identifying company & role…" },
  run_action_title: { zh: "执行下一步", en: "Do the next step" },
  run_action_fallback: {
    zh: "判断当前最该做的一件事，并直接完成",
    en: "Work out the single most useful next step and do it",
  },
  run_used: { zh: "依据：{list}", en: "Based on {list}" },
  run_used_none: { zh: "工作台为空，没有可作依据的材料", en: "Workspace is empty — nothing to ground on" },
  used_resume: { zh: "你的简历", en: "your resume" },
  used_opps: { zh: "{n} 条机会", en: "{n} opportunities" },
  used_stories: { zh: "{n} 条经历", en: "{n} stories" },
  used_sep: { zh: "、", en: ", " },
  copy_result: { zh: "复制", en: "Copy" },
  copied: { zh: "已复制", en: "Copied" },
  round_prep: { zh: "备战", en: "Prep" },
  round_note: { zh: "随手记", en: "Note" },
  script_saved_title: { zh: "面试逐字稿草稿", en: "Interview script draft" },

  /* ---- 指挥台的对话 ---- */
  chat_new: { zh: "新对话", en: "New chat" },
  chat_del_thread: { zh: "删除这条对话", en: "Delete this chat" },
  chat_thinking: { zh: "思考中", en: "Thinking" },
  chat_stop: { zh: "停止", en: "Stop" },
  chat_retry: { zh: "重试本轮", en: "Retry this turn" },
  chat_regen: { zh: "重新回答", en: "Answer again" },
  chat_edit: { zh: "修改提问", en: "Edit" },
  chat_edit_send: { zh: "重新提问", en: "Resend" },
  room_open_post: { zh: "岗位原帖", en: "Job posting" },
  room_open_portal: { zh: "申请状态页", en: "Application status" },
  /* 执行记录里的改前改后。「助手给的理由」这个标签是刻意的：它说的理由未经核实，
     跟上面那两行已经发生的事实不是一档东西，标签上就得分开。 */
  diff_before: { zh: "改前", en: "Before" },
  diff_after: { zh: "改后", en: "After" },
  diff_removed: { zh: "（这一段删掉了）", en: "(this passage was removed)" },
  diff_why: { zh: "助手给的理由", en: "Assistant's stated reason" },
  chat_undo: { zh: "撤销", en: "Undo" },
  chat_undone: { zh: "已撤销", en: "Undone" },
  chat_undo_blocked: { zh: "无法撤销：目标简历已删除或后来又有修改", en: "Cannot undo: that resume was deleted or changed later" },
  chat_to_bottom: { zh: "回到最新消息", en: "Jump to latest" },
  chat_plan: { zh: "计划", en: "Plan" },
  trace_working: { zh: "正在处理", en: "Working" },
  trace_state_running: { zh: "进行中", en: "In progress" },
  trace_state_done: { zh: "已完成", en: "Completed" },
  trace_state_failed: { zh: "失败", en: "Failed" },
  trace_state_missed: { zh: "未完成", en: "Not completed" },
  secs_unit: { zh: "秒", en: "s" },
  trace_changes: { zh: "本轮修改 {n} 项", en: "Changes made: {n}" },
  trace_did: { zh: "完成 {n} 个步骤", en: "Completed {n} steps" },
  trace_did_secs: { zh: "完成 {n} 个步骤，用时 {s} 秒", en: "Completed {n} steps in {s}s" },
  chat_dock_ph: { zh: "继续对话", en: "Say more" },
  /* 工具步骤行上那一句。做过什么，一眼能看懂 */
  tool_look_ws: { zh: "查看了你的工作台", en: "Looked at your workspace" },
  tool_read_opp: { zh: "读取了「{name}」", en: "Read “{name}”" },
  tool_read_story: { zh: "读取了经历「{name}」", en: "Read the story “{name}”" },
  tool_search_jobs: { zh: "搜索了「{q}」", en: "Searched “{q}”" },
  tool_create_opp: { zh: "新建了一条机会", en: "Created an opportunity" },
  tool_import_opp: { zh: "导入了岗位链接", en: "Imported a job link" },
  tool_update_opp: { zh: "更新了「{name}」", en: "Updated “{name}”" },
  tool_save_opp: { zh: "存入了「{name}」", en: "Filed it under “{name}”" },
  tool_read_mail: { zh: "读取了你打开的邮箱页面", en: "Read your open mail tabs" },
  tool_apply: { zh: "填写了「{name}」的申请表", en: "Filled in the {name} application" },
  tool_read_resume: { zh: "读取了你的简历原文", en: "Read your resume" },
  tool_save_resume: { zh: "把简历存进了工作台", en: "Saved your resume to the workspace" },
  tool_draft_script: { zh: "给「{name}」起草了逐字稿", en: "Drafted a script for “{name}”" },
  tool_strengthen_story: { zh: "打磨了经历「{name}」", en: "Sharpened the story “{name}”" },
  tool_start_mock: { zh: "安排了一场「{name}」的模拟面试", en: "Set up a mock interview for “{name}”" },
  tool_arm_live: { zh: "已为“{name}”配置实时助手", en: "Set up the live assistant for “{name}”" },
  tool_log_round: { zh: "把本场面试记入了「{name}」", en: "Logged the round under “{name}”" },
  tool_rematch: { zh: "重新评估了「{name}」", en: "Re-assessed “{name}”" },
  tool_ask_user: { zh: "问了你一件需要决定的事", en: "Asked you to decide" },
  tool_plan: { zh: "列出了计划", en: "Laid out a plan" },
  tool_draft_for: { zh: "给「{name}」写了一份草稿", en: "Wrote a draft for “{name}”" },
  tool_export: { zh: "导出了文件", en: "Exported a file" },
  tool_search_missing_query: { zh: "请提供要搜索的职位关键词。", en: "Add a job title or keyword to search." },
  tool_detail_missing_query: { zh: "缺少搜索关键词", en: "Search keyword required" },
  lang_chinese: { zh: "中文", en: "Chinese-language" },
  lang_english: { zh: "英文", en: "English-language" },
  tool_search_company_unavailable: {
    zh: "按“{query}”共找到 {n} 条职位，但没有来自{companies}的结果。Greenroom 目前收录以下公司的公开招聘站点：{sources}，以及部分国际公开来源。未收录只代表当前无法读取该来源，并不表示该公司没有在招聘。你可以粘贴职位描述或岗位链接，我会直接保存为机会。",
    en: "I found {n} roles for “{query}”, but none from {companies}. Greenroom currently indexes the public career sites for {sources}, plus selected international sources. This means the source is not covered; it does not show that the company has no openings. Paste the posting text or link and I can save it as an opportunity.",
  },
  tool_search_no_company_detail: { zh: "当前来源中没有{companies}的结果", en: "No results from {companies} in the current sources" },
  tool_search_filter_comp: { zh: "年薪不低于 {n} 万元", en: "annual compensation of at least CNY {n}0,000" },
  tool_search_filter_remote: { zh: "仅远程", en: "remote only" },
  tool_search_no_results_filtered: {
    zh: "没有找到同时符合以下条件的职位：关键词“{query}”、语言“{language}”、{filters}。建议先放宽一项筛选条件，再重新搜索。",
    en: "No roles matched “{query}” with the selected language and {filters} filters. Relax one filter and search again.",
  },
  tool_search_no_results_zh: {
    zh: "没有找到与“{query}”匹配的中文职位。Greenroom 当前收录的国内公司招聘站点包括：{sources}；其他来源的中文职位覆盖仍有限。这是来源覆盖范围的限制，不代表你的关键词有误。相同关键词下另有 {english} 条英文职位。你也可以粘贴职位描述或岗位链接，直接保存为机会。",
    en: "No Chinese-language roles matched “{query}”. Greenroom currently covers these mainland China career sites: {sources}; Chinese-language coverage from other sources remains limited. This is a source-coverage limit, not a problem with your search. The same query returned {english} English-language roles. You can also paste a posting or link and save it directly as an opportunity.",
  },
  tool_search_no_results: {
    zh: "没有找到与“{query}”匹配的{language}职位。可以换用更常见的职位名称，或粘贴职位描述与链接直接创建机会。",
    en: "No {language}roles matched “{query}”. Try a more common job title, or paste the posting text or link to create the opportunity directly.",
  },
  tool_search_sources_failed: {
    zh: "\n本次未能连接以下来源：{sources}。",
    en: "\nThese sources could not be reached in this search: {sources}.",
  },
  tool_search_no_results_detail: { zh: "没有匹配结果", en: "No matching results" },
  tool_search_no_summary: { zh: "该来源未提供职位摘要。", en: "This source did not provide a job summary." },
  tool_search_location_unspecified: { zh: "地点未注明", en: "Location not specified" },
  tool_search_result_line: {
    zh: "- [{id}] {company}｜{role}｜{location}{compensation}｜来源：{source}\n  {url}\n  {summary}",
    en: "- [{id}] {company} — {role} | {location}{compensation} | Source: {source}\n  {url}\n  {summary}",
  },
  tool_search_language_split: { zh: "（中文 {zh} 条，英文 {en} 条）", en: " ({zh} Chinese, {en} English)" },
  tool_search_soft_filter: {
    zh: "经验年限和薪资筛选仅适用于职位描述中明确写出的信息；未注明的职位仍会保留。",
    en: "Experience and compensation filters apply only when a posting states those details; listings without them remain included.",
  },
  tool_search_can_continue: { zh: "已保存准确进度，可继续检索", en: "exact progress is saved and the search can continue" },
  tool_search_no_continuation: { zh: "当前已无确认的下一页", en: "there is no confirmed next page" },
  tool_search_run_state: {
    zh: "\n本轮实际请求 {requests} 次；未完成来源 {failed} 个；预算内未处理 {unprocessed} 条；{continuation}。",
    en: "\nThis run made {requests} actual requests; {failed} sources are incomplete; {unprocessed} roles remain unprocessed; {continuation}.",
  },
  tool_search_results: {
    zh: "共找到 {n} 条{language}职位{split}，以下为前 {shown} 条：\n{body}\n\n可直接使用方括号中的编号保存职位，无需再次粘贴职位描述。",
    en: "Found {n} {language}roles{split}. Here are the first {shown}:\n{body}\n\nUse the ID in brackets to save a role directly; you do not need to paste the posting again.",
  },
  tool_search_results_detail: { zh: "找到 {n} 条职位", en: "{n} roles found" },
  tool_story_candidate: { zh: "- [{id}] {title}{context}", en: "- [{id}] {title}{context}" },
  tool_opp_candidate_fit: { zh: "契合度 {fit}", en: "Fit {fit}" },
  tool_opp_candidate_next: { zh: "下一步：{next}", en: "Next: {next}" },
  tool_create_opp_need_identity: {
    zh: "请提供公司名称和职位名称。职位描述可以稍后补充；如果只有岗位链接，也可以直接发给我读取。",
    en: "Add both the company and job title. You can add the posting later, or provide a job link for Greenroom to read.",
  },
  tool_create_opp_not_saved: { zh: "信息不足，未保存", en: "Not saved — more information required" },
  agent_internal_action: { zh: "相应功能", en: "the relevant action" },
  agent_effect_uncertain: { zh: "本次修改的保存结果尚未确认，不能视为完成；为避免重复修改，本次不会自动重做。", en: "The save outcome of these changes is not yet confirmed. This action is not complete and will not run again automatically to avoid duplicate changes." },
  opp_add_posting_later: { zh: "待补充职位描述", en: "Add posting details" },
  opp_identifying: { zh: "正在识别职位", en: "Identifying the role" },
  tool_create_opp_saved_complete: {
    zh: "已把 {who} 建进工作台，并完成职位分析。",
    en: "Added {who} to the workspace and completed the posting analysis.",
  },
  tool_create_opp_fetched_complete: {
    zh: "已读取链接中的 {n} 字职位描述，把 {who} 建进工作台，并完成分析。",
    en: "Read {n} characters from the posting, added {who} to the workspace, and completed the analysis.",
  },
  tool_create_opp_analyzed_detail: {
    zh: "{who}｜已分析 {n} 字职位描述",
    en: "{who} | Analyzed {n} posting characters",
  },
  job_read_extension_missing: { zh: "读取此网页需要 Greenroom 浏览器扩展。扩展尚未连接，本次没有保存或修改岗位。", en: "This page requires the Greenroom browser extension. It is not connected; no opportunity was saved or changed." },
  job_read_extension_outdated: { zh: "浏览器扩展需要更新到 0.12.11 或更高版本才能可靠读取此网页。请更新扩展并刷新 Greenroom，本次没有保存或修改岗位。", en: "Update the browser extension to 0.12.11 or later and reload Greenroom to read this page. No opportunity was saved or changed." },
  job_read_incomplete: { zh: "网页内容尚未加载稳定或超出读取范围，本次没有保存或覆盖岗位。页面加载完成后可重试。", en: "Page content has not settled or exceeds the reading limit. No opportunity was saved or overwritten. Retry after the page finishes loading." },
  job_read_failed: { zh: "浏览器没有完成本次网页读取，本次没有保存或修改岗位。请确认原网页能正常打开后重试。", en: "The browser could not complete the page read. No opportunity was saved or changed. Check that the original page opens, then retry." },
  job_read_permission: { zh: "Greenroom 扩展尚未获得读取网页的权限，本次没有保存或修改岗位。请在扩展中完成授权后重试。", en: "The Greenroom extension needs permission to read webpages. No opportunity was saved or changed. Grant access in the extension, then retry." },
  tool_create_opp_url_unreadable: {
    zh: "没有读取到该链接的完整职位描述，因此没有保存半成品。请确认链接仍然有效后重试。",
    en: "Greenroom could not read the complete posting, so it did not save an incomplete opportunity. Check that the link is still valid and try again.",
  },
  tool_create_opp_url_unreadable_detail: { zh: "未读取到完整职位描述，未保存", en: "Complete posting not read; not saved" },
  tool_create_opp_saved_basic: {
    zh: "已保存“{who}”。补充职位描述后即可分析要求、契合度和面试重点。",
    en: "Saved “{who}”. Add the posting when available to analyze requirements, fit, and interview focus areas.",
  },
  tool_create_opp_saved_detail: { zh: "已保存 {who}", en: "Saved {who}" },
  tool_opp_no_match: { zh: "无法确定你指的是“{name}”中的哪一条，因此没有修改。现有候选：\n{candidates}", en: "I could not identify which “{name}” opportunity you meant, so nothing changed. Current matches:\n{candidates}" },
  tool_opp_none_to_update: { zh: "工作台中还没有可更新的机会。", en: "There are no opportunities to update yet." },
  tool_opp_none_to_delete: { zh: "工作台中还没有可删除的机会。", en: "There are no opportunities to delete yet." },
  tool_opp_invalid_stage: { zh: "阶段值无效，因此没有修改。", en: "That stage is not valid, so nothing changed." },
  tool_opp_no_changes: { zh: "没有修改", en: "No changes" },
  tool_opp_jd_too_short: { zh: "职位描述过短，因此没有覆盖现有内容。请提供完整原文，至少包含主要职责或任职要求。", en: "The posting text is too short, so the saved version was not replaced. Add the full text, including the main responsibilities or requirements." },
  tool_opp_refresh_no_url: { zh: "这条机会没有保存岗位原始链接，因此无法自动补全；现有内容没有修改。", en: "This opportunity has no saved job link, so Greenroom could not refresh it. Existing content was not changed." },
  tool_opp_refresh_unreadable: { zh: "没有从已保存的岗位链接读取到完整职位描述，现有机会保持不变。请确认链接仍然有效后重试。", en: "Greenroom could not read the complete posting from the saved link. The existing opportunity was left unchanged. Check the link and try again." },
  tool_opp_refresh_unreadable_detail: { zh: "未读取到完整职位描述，没有修改", en: "Complete posting not read; no changes" },
  tool_opp_invalid_due: { zh: "截止日期请使用 YYYY-MM-DD 格式，例如 2026-09-30。", en: "Use YYYY-MM-DD for the due date, for example 2026-09-30." },
  opp_field_stage: { zh: "阶段", en: "stage" },
  opp_field_company: { zh: "公司名称", en: "company" },
  opp_field_role: { zh: "职位名称", en: "job title" },
  opp_field_location: { zh: "地点", en: "location" },
  opp_field_compensation: { zh: "薪资", en: "compensation" },
  opp_field_note: { zh: "备注", en: "notes" },
  opp_field_url: { zh: "岗位链接", en: "job link" },
  opp_field_portal_url: { zh: "申请进度链接", en: "application status link" },
  opp_field_starred: { zh: "关注状态", en: "priority flag" },
  opp_field_posting: { zh: "职位描述", en: "posting" },
  opp_field_next_action: { zh: "下一步", en: "next action" },
  opp_field_due: { zh: "截止日期", en: "due date" },
  tool_opp_nothing_to_update: { zh: "现有信息已经与本次要求一致，无需修改。", en: "The saved information already matches this request." },
  tool_opp_updated: { zh: "已更新“{who}”的{fields}。", en: "Updated {fields} for “{who}”." },
  tool_opp_updated_complete: {
    zh: "已更新“{who}”的{fields}并完成职位分析：匹配度 {fit}%，识别出 {requirements} 项岗位要求。",
    en: "Updated {fields} for “{who}” and completed the posting analysis: {fit}% match with {requirements} requirements identified.",
  },
  tool_opp_refreshed_complete: {
    zh: "已从保存的岗位链接读取 {n} 字职位描述并完成“{who}”的分析：匹配度 {fit}%，识别出 {requirements} 项岗位要求。",
    en: "Read {n} characters from the saved posting and completed the analysis for “{who}”: {fit}% match with {requirements} requirements identified.",
  },
  tool_opp_update_analysis_failed: {
    zh: "职位信息分析未完成，本次修改已撤回，原有内容保持不变。请稍后重试。",
    en: "The posting analysis did not complete. This update was rolled back and the existing information was left unchanged. Try again later.",
  },
  tool_opp_update_analysis_failed_detail: { zh: "分析未完成，修改已撤回", en: "Analysis incomplete; update rolled back" },
  tool_opp_refreshed_detail: {
    zh: "{who}｜已读取并分析 {n} 字职位描述",
    en: "{who} | Read and analyzed {n} posting characters",
  },
  tool_opp_analyzed_detail: {
    zh: "{who}｜已更新并完成分析",
    en: "{who} | Updated and analyzed",
  },
  tool_opp_updated_detail: { zh: "{who}｜已更新：{fields}", en: "{who} | Updated: {fields}" },
  tool_archive_opp: { zh: "归档了“{name}”", en: "Archived “{name}”" },
  tool_delete_opp: { zh: "删除了“{name}”", en: "Deleted “{name}”" },
  tool_opp_already_archived: { zh: "这条机会已经归档，无需重复操作。", en: "This opportunity is already archived." },
  tool_opp_already_active: { zh: "这条机会当前未归档，无需恢复。", en: "This opportunity is already active." },
  tool_opp_archived: { zh: "已归档“{who}”。原阶段已保留，恢复时会回到原来的位置。", en: "Archived “{who}”. Its previous stage is preserved and will be restored if you reopen it." },
  tool_opp_restored: { zh: "已恢复“{who}”，当前阶段为“{stage}”。", en: "Restored “{who}” to “{stage}”." },
  tool_opp_archived_detail: { zh: "{who}｜已归档", en: "{who} | Archived" },
  tool_opp_restored_detail: { zh: "{who}｜已恢复", en: "{who} | Restored" },
  tool_opp_deleted: { zh: "已删除“{who}”。如有误，可立即撤销。", en: "Deleted “{who}”. You can undo this action if needed." },
  tool_opp_deleted_detail: { zh: "{who}｜已删除", en: "{who} | Deleted" },
  tool_tailor_no_opportunity: { zh: "请先保存目标职位，再开始定制简历。", en: "Save the target role before tailoring your resume." },
  tool_tailor_no_resume: { zh: "尚未导入简历。请先在材料工作室导入一份简历。", en: "No resume has been imported. Import one in Studio first." },
  tool_detail_no_resume: { zh: "尚未导入简历", en: "No resume imported" },
  tool_tailor_started: { zh: "已开始为“{who}”定制简历。进度和取消操作会显示在当前对话中；完成后可前往材料工作室逐条审阅。", en: "Started tailoring your resume for “{who}”. Progress and cancel controls are shown in this conversation; review each suggestion in Studio when it is ready." },
  tool_tailor_running_detail: { zh: "{who}｜正在定制", en: "{who} | Tailoring in progress" },
  tool_tailor_started_detail: { zh: "{who}｜已开始定制", en: "{who} | Tailoring started" },
  tool_round_missing_fields: { zh: "请同时提供面试轮次和复盘标题。", en: "Add both the interview round and a debrief title." },
  tool_detail_missing_fields: { zh: "信息不完整", en: "Required information missing" },
  tool_round_saved: { zh: "已将“{who}”的{round}复盘记入机会：{title}（{n} 条要点）。", en: "Logged the {round} debrief for “{who}”: {title} ({n} notes)." },
  tool_round_saved_advanced: { zh: "已将“{who}”的{round}复盘记入机会：{title}（{n} 条要点），并将阶段更新为“{stage}”。", en: "Logged the {round} debrief for “{who}”: {title} ({n} notes), and moved the opportunity to “{stage}”." },
  tool_round_saved_detail: { zh: "{round}｜{title}", en: "{round} | {title}" },
  tool_mock_questions_failed: { zh: "暂时无法生成面试题，因此没有开始练习。已保留这条机会和现有资料；请稍后重试。", en: "Greenroom could not generate interview questions, so the practice session was not started. The opportunity and its saved materials are unchanged; try again later." },
  tool_mock_no_questions: { zh: "“{who}”暂时没有可用的面试题，因此没有开始练习。请重新生成题目后再试。", en: "There are no usable interview questions for “{who}”, so the practice session was not started. Generate the questions again and retry." },
  tool_mock_questions_failed_detail: { zh: "面试题尚未生成", en: "Interview questions unavailable" },
  tool_prep_failed: { zh: "暂时无法为“{who}”生成面试题和公司调研。已保留现有资料，请稍后重试。", en: "Greenroom could not generate interview questions and company research for “{who}”. Existing materials are unchanged; try again later." },
  tool_prep_no_output: { zh: "“{who}”本次没有生成可用的面试题或调研内容。已保留现有资料，请重新生成。", en: "This run did not produce usable interview questions or research for “{who}”. Existing materials are unchanged; generate them again." },
  tool_prep_failed_detail: { zh: "准备内容尚未生成", en: "Preparation content unavailable" },
  tool_export_invalid_format: { zh: "不支持该导出格式。请选择 PDF、Word、纯文本或 Markdown。", en: "That export format is not supported. Choose PDF, Word, plain text, or Markdown." },
  tool_export_invalid_document: { zh: "请选择导出基础版、自定义副本或某个岗位版本。", en: "Choose a base version, custom copy, or job version to export." },
  tool_export_not_started: { zh: "未开始导出", en: "Export not started" },
  tool_export_no_tailored: { zh: "“{who}”还没有定制简历。请先生成一版，再在材料工作室审阅建议。", en: "There is no tailored resume for “{who}” yet. Generate one first, then review the suggestions in Studio." },
  tool_export_no_tailored_detail: { zh: "尚无定制简历", en: "No tailored resume" },
  tool_export_no_resume: { zh: "尚未导入简历，因此没有可导出的内容。", en: "No resume has been imported, so there is nothing to export." },
  export_resume_default_name: { zh: "简历", en: "Resume" },
  export_tailored_filename: { zh: "{owner}-{target}-定制简历-{date}", en: "{owner}-{target}-tailored-resume-{date}" },
  export_resume_filename: { zh: "{owner}-简历-{date}", en: "{owner}-resume-{date}" },
  tool_export_complete: { zh: "已导出 {format} 文件：{filename}", en: "Exported {filename} as {format}." },

  /* 对话工具的结果文案。中文与英文分别按各自产品语境撰写，不从内部实现术语直译。 */
  tool_target_opportunity: { zh: "这条机会", en: "this opportunity" },
  tool_target_story: { zh: "这段经历", en: "this story" },
  tool_target_interview: { zh: "本场面试", en: "this interview" },
  tool_target_image: { zh: "这张图片", en: "this image" },
  tool_target_role: { zh: "目标岗位", en: "the role" },
  tool_no_output: { zh: "未生成可用内容", en: "No usable output" },
  tool_missing_posting: { zh: "尚无职位描述", en: "No posting on file" },
  tool_value_empty: { zh: "未填写", en: "Not provided" },

  tool_ws_resume: { zh: "简历原文（节选）：\n{resume}", en: "Resume excerpt:\n{resume}" },
  tool_ws_no_resume: { zh: "尚未导入简历。", en: "No resume has been imported." },
  tool_ws_opportunities: { zh: "机会（{n} 条）：\n{opportunities}", en: "Opportunities ({n}):\n{opportunities}" },
  tool_ws_no_opportunities: { zh: "工作台中还没有机会。你可以搜索职位，或粘贴职位名称与公司信息新建一条。", en: "There are no opportunities in your workspace yet. Search for a role, or add one with a job title and company." },
  tool_ws_stories: { zh: "经历（{n} 条）：\n{stories}", en: "Stories ({n}):\n{stories}" },
  tool_ws_no_stories: { zh: "经历库中还没有内容。导入简历后，可以从中提取经历。", en: "Your story library is empty. Import a resume, then extract stories from it." },
  tool_ws_resume_detail: { zh: "已导入简历", en: "Resume imported" },
  tool_ws_opportunities_detail: { zh: "{n} 条机会", en: "{n} opportunities" },
  tool_ws_stories_detail: { zh: "{n} 条经历", en: "{n} stories" },
  tool_ws_empty_detail: { zh: "工作台尚无内容", en: "Workspace is empty" },

  tool_opp_select: { zh: "无法确定“{name}”对应哪条机会，因此没有继续操作。请选择以下候选之一：\n{candidates}", en: "I could not determine which opportunity “{name}” refers to, so I stopped without making changes. Choose one of these matches:\n{candidates}" },
  tool_read_opp_none_detail: { zh: "尚无机会", en: "No opportunities yet" },
  tool_read_opp_ambiguous: { zh: "无法确定“{name}”对应哪条机会。请选择以下候选之一：\n{candidates}", en: "I could not determine which opportunity “{name}” refers to. Choose one of these matches:\n{candidates}" },
  tool_export_tailored_ambiguous: {
    zh: "这个岗位存在多份定制简历，无法安全判断要导出哪一份：{candidates}。请先在简历工作室打开目标版本后重试。",
    en: "This role has multiple tailored resumes: {candidates}. Open the intended version in Resume Studio, then try again.",
  },
  tool_opp_full_header: { zh: "[{id}] {who}", en: "[{id}] {who}" },
  tool_opp_full_stage: { zh: "当前阶段：{stage}", en: "Stage: {stage}" },
  tool_opp_full_location: { zh: "地点：{location}", en: "Location: {location}" },
  tool_opp_full_compensation: { zh: "薪资：{compensation}", en: "Compensation: {compensation}" },
  tool_opp_full_fit: { zh: "匹配度：{fit}", en: "Fit: {fit}" },
  tool_opp_full_next: { zh: "下一步：{next}", en: "Next step: {next}" },
  tool_opp_full_risk: { zh: "风险提示：{risk}", en: "Risk: {risk}" },
  tool_opp_full_requirements: { zh: "职位要求：\n{requirements}", en: "Requirements:\n{requirements}" },
  tool_opp_requirement_classification: { zh: "[{weight}／{status}]", en: "[{weight} / {status}]" },
  tool_opp_requirement_evidence: { zh: "（依据：{evidence}）", en: " (Evidence: {evidence})" },
  tool_opp_weight_must: { zh: "必备", en: "Required" },
  tool_opp_weight_strong: { zh: "重点", en: "Priority" },
  tool_opp_weight_nice: { zh: "加分", en: "Preferred" },
  tool_opp_status_strong: { zh: "充分匹配", en: "Strong match" },
  tool_opp_status_partial: { zh: "部分匹配", en: "Partial match" },
  tool_opp_status_gap: { zh: "缺少依据", en: "Evidence gap" },
  tool_opp_full_questions: { zh: "预测问题：\n{questions}", en: "Likely questions:\n{questions}" },
  tool_opp_full_research: { zh: "调研记录：\n{research}", en: "Research notes:\n{research}" },
  tool_opp_full_records: { zh: "面试记录：\n{records}", en: "Interview records:\n{records}" },
  tool_opp_full_posting: { zh: "职位描述（节选）：\n{posting}", en: "Posting excerpt:\n{posting}" },

  tool_story_select: { zh: "无法确定“{name}”对应哪段经历，因此没有继续操作。请选择以下候选之一：\n{candidates}", en: "I could not determine which story “{name}” refers to, so I stopped without making changes. Choose one of these matches:\n{candidates}" },
  tool_read_story_none_detail: { zh: "尚无经历", en: "No stories yet" },
  tool_read_story_ambiguous: { zh: "无法确定“{name}”对应哪段经历。请选择以下候选之一：\n{candidates}", en: "I could not determine which story “{name}” refers to. Choose one of these matches:\n{candidates}" },
  tool_story_full_header: { zh: "{title}{context}", en: "{title}{context}" },
  tool_story_full_facts: { zh: "事实依据：\n{facts}", en: "Evidence:\n{facts}" },
  tool_story_full_metrics: { zh: "量化结果：\n{metrics}", en: "Metrics:\n{metrics}" },
  tool_story_full_tell: { zh: "建议讲法：{tell}", en: "Suggested framing: {tell}" },
  tool_story_full_risk: { zh: "风险提示：{risk}", en: "Risk: {risk}" },
  tool_story_full_traps: { zh: "可能追问：\n{traps}", en: "Likely follow-ups:\n{traps}" },

  tool_save_opp_ambiguous: { zh: "无法确定“{name}”对应哪条机会，因此没有保存。请选择以下候选之一：\n{candidates}", en: "I could not determine which opportunity “{name}” refers to, so nothing was saved. Choose one of these matches:\n{candidates}" },
  tool_save_opp_none: { zh: "工作台中还没有可保存内容的机会。请先新建或搜索一个职位。", en: "There is no opportunity to save this under yet. Add or search for a role first." },
  tool_save_opp_no_body: { zh: "没有收到要保存的正文，因此未做修改。", en: "No content was provided, so nothing changed." },
  tool_save_opp_no_body_detail: { zh: "未提供正文", en: "Content required" },
  tool_save_opp_complete: { zh: "已将“{title}”保存到“{who}”的记录中。", en: "Saved “{title}” under “{who}”." },
  tool_save_opp_complete_detail: { zh: "{who}｜{title}", en: "{who} | {title}" },

  tool_read_resume_none: { zh: "尚未导入简历，因此没有可读取的内容。", en: "No resume has been imported, so there is nothing to read." },
  tool_read_resume_truncated: { zh: "简历共有 {total} 个字符。本次只读取前 {shown} 个字符，剩余 {remaining} 个字符尚未查看；请勿据此判断后半部分不存在某项内容。如需定位后文，请提供关键词并再次读取。", en: "The resume contains {total} characters. I read only the first {shown}; {remaining} remain unread. Do not infer that something is absent from the unread portion. To inspect a later section, run another search with a keyword." },
  tool_read_resume_truncated_detail: { zh: "未完整读取：已读取 {shown}/{total} 个字符", en: "Partial read: {shown} of {total} characters" },
  tool_read_resume_complete: { zh: "已读取完整简历，共 {n} 个字符：\n\n{resume}", en: "Read the full resume ({n} characters):\n\n{resume}" },
  tool_read_resume_length: { zh: "完整读取 {n} 个字符", en: "Read all {n} characters" },
  tool_read_resume_not_found: { zh: "简历中没有找到“{query}”。本次没有修改任何内容。", en: "“{query}” does not appear in the resume. Nothing was changed." },
  tool_read_resume_not_found_detail: { zh: "未找到“{query}”", en: "No match for “{query}”" },
  tool_read_resume_matches: { zh: "共找到 {n} 处匹配，以下为全部相关段落：", en: "Found {n} matches. Here are all relevant passages:" },
  tool_read_resume_matches_truncated: { zh: "共找到 {n} 处匹配，本次显示前 {shown} 处，另有 {remaining} 处未显示：", en: "Found {n} matches. Showing the first {shown}; {remaining} more are not displayed:" },
  tool_read_resume_matches_detail: { zh: "找到 {n} 处匹配", en: "{n} matches found" },
  tool_read_resume_matches_truncated_detail: { zh: "显示 {shown}/{n} 处匹配", en: "Showing {shown} of {n} matches" },

  tool_edit_resume_none: { zh: "尚未导入简历，因此没有可修改的内容。", en: "No resume has been imported, so there is nothing to edit." },
  tool_edit_resume_missing_source: { zh: "请提供需要替换的原文。未收到明确原文前，Greenroom 不会修改简历。", en: "Provide the exact passage to replace. Greenroom will not edit the resume without a clear source passage." },
  tool_edit_resume_source_not_found: { zh: "简历中没有找到以下原文，因此未做修改：\n{source}", en: "The following passage was not found in the resume, so nothing changed:\n{source}" },
  tool_edit_resume_source_not_found_detail: { zh: "未找到待替换原文", en: "Source passage not found" },
  tool_edit_resume_source_repeated: { zh: "待替换原文在简历中出现了 {n} 次，无法安全确定目标位置。请补充上下文后重试。", en: "The source passage appears {n} times, so the target is ambiguous. Add surrounding context and try again." },
  tool_edit_resume_source_repeated_detail: { zh: "原文重复出现 {n} 次", en: "Source appears {n} times" },
  tool_edit_resume_numbers_unconfirmed: { zh: "本次修改会变更数字或日期（{numbers}），但当前对话中没有找到你的明确依据，因此未做修改。请先确认这些数值。\n\n修改前：{before}\n修改后：{after}", en: "This edit would change a number or date ({numbers}), but the current conversation contains no confirmation from you. Nothing changed. Confirm the values first.\n\nBefore: {before}\nAfter: {after}" },
  tool_edit_resume_deleted_text: { zh: "删除该段", en: "Remove this passage" },
  tool_edit_resume_numbers_unconfirmed_detail: { zh: "等待确认：{numbers}", en: "Confirmation required: {numbers}" },
  tool_edit_resume_complete: { zh: "已按要求修改简历。{reason}\n\n修改前：{before}\n修改后：{after}", en: "The resume has been updated as requested. {reason}\n\nBefore: {before}\nAfter: {after}" },
  tool_edit_resume_reason: { zh: "修改说明：{reason}", en: "Rationale: {reason}" },
  tool_edit_resume_complete_detail: { zh: "已修改，字符数变化 {delta}", en: "Updated; character count changed by {delta}" },
  tool_edit_resume_deleted_detail: { zh: "已删除 {n} 个字符", en: "Removed {n} characters" },
  tool_resume_write_conflict: { zh: "这份简历刚刚发生了其他修改，本次操作未保存。请确认当前内容后重试。", en: "This resume changed during the edit, so nothing was saved. Review the current content and try again." },
  tool_resume_write_conflict_detail: { zh: "版本已变化，未保存", en: "Version changed; not saved" },

  tool_save_resume_file_not_found: { zh: "没有找到名为“{name}”的附件，因此未保存。当前可用附件：{files}。", en: "No attachment matched “{name}”, so nothing was saved. Available attachments: {files}." },
  tool_save_resume_no_input: { zh: "没有收到简历正文或可读取的附件，因此未保存。", en: "No resume text or readable attachment was provided, so nothing was saved." },
  tool_save_resume_no_input_detail: { zh: "未收到简历内容", en: "Resume content required" },
  tool_save_resume_too_short: { zh: "收到的内容过短，无法确认它是一份完整简历，因此未覆盖现有版本。请重新上传或粘贴完整内容。", en: "The content is too short to verify as a complete resume, so the current version was not replaced. Upload or paste the full resume." },
  tool_save_resume_too_short_detail: { zh: "内容过短，未保存", en: "Content too short; not saved" },
  tool_save_resume_complete: { zh: "已将简历保存到工作台。{source}共 {n} 个字符。{owner}{history}", en: "Saved the resume to your workspace. {source}{n} characters. {owner}{history}" },
  tool_save_resume_source: { zh: "来源：{name}；", en: "Source: {name}. " },
  tool_save_resume_owner: { zh: "识别到姓名：{name}。", en: "Name detected: {name}. " },
  tool_save_resume_history: { zh: "上一版本已保留在历史记录中。", en: "The previous version remains available in history." },
  tool_save_resume_complete_detail: { zh: "已保存 {n} 个字符{owner}", en: "Saved {n} characters{owner}" },

  tool_story_sample_update: { zh: "“{title}”是示例经历，不能直接修改。请先添加一条属于你的经历。", en: "“{title}” is a sample story and cannot be edited. Add one of your own first." },
  tool_story_sample_update_detail: { zh: "示例内容未修改", en: "Sample content unchanged" },
  tool_story_update_ambiguous: { zh: "无法确定“{name}”对应哪段经历，因此没有修改。请选择以下候选之一：\n{candidates}", en: "I could not determine which story “{name}” refers to, so nothing changed. Choose one of these matches:\n{candidates}" },
  tool_story_update_none: { zh: "经历库中还没有可修改的内容。", en: "There are no stories to update yet." },
  tool_story_update_missing_fields: { zh: "没有收到需要修改的字段，因此未做更改。", en: "No fields were provided, so nothing changed." },
  tool_story_update_not_found: { zh: "目标经历已不存在，因此未做修改。请刷新后重试。", en: "The story no longer exists, so nothing changed. Refresh and try again." },
  tool_story_update_not_found_detail: { zh: "目标经历不存在", en: "Story not found" },
  tool_story_update_complete: { zh: "已更新“{title}”的 {n} 项内容。\n修改前：{before}\n修改后：{after}", en: "Updated {n} fields in “{title}”.\nBefore: {before}\nAfter: {after}" },
  tool_story_update_complete_detail: { zh: "{title}｜更新 {n} 项", en: "{title} | {n} fields updated" },
  tool_story_sample_delete: { zh: "“{title}”是示例经历，不能删除。示例内容不会写入你的个人数据。", en: "“{title}” is a sample story and cannot be deleted. Sample content is not part of your personal data." },
  tool_story_sample_delete_detail: { zh: "示例内容未删除", en: "Sample content unchanged" },
  tool_story_delete_ambiguous: { zh: "无法确定“{name}”对应哪段经历，因此没有删除。请选择以下候选之一：\n{candidates}", en: "I could not determine which story “{name}” refers to, so nothing was deleted. Choose one of these matches:\n{candidates}" },
  tool_story_delete_none: { zh: "经历库中还没有可删除的内容。", en: "There are no stories to delete yet." },
  tool_story_delete_not_found: { zh: "目标经历已不存在，因此没有删除任何内容。", en: "The story no longer exists, so nothing was deleted." },
  tool_story_delete_not_found_detail: { zh: "目标经历不存在", en: "Story not found" },
  tool_story_delete_complete: { zh: "已删除经历“{title}”{org}。如有误，可立即撤销。", en: "Deleted the story “{title}”{org}. You can undo this action if needed." },
  tool_story_delete_org: { zh: "（{org}）", en: " ({org})" },
  tool_story_deleted_diff: { zh: "已删除", en: "Deleted" },
  story_field_title: { zh: "标题", en: "Title" },
  story_field_org: { zh: "机构", en: "Organization" },
  story_field_period: { zh: "时间", en: "Period" },
  story_field_tell_as: { zh: "建议讲法", en: "Suggested framing" },
  story_field_avoid: { zh: "不建议用于", en: "Avoid using for" },
  story_field_risk: { zh: "风险提示", en: "Risk" },
  story_field_facts: { zh: "事实依据", en: "Evidence" },
  story_field_traps: { zh: "可能追问", en: "Likely follow-ups" },
  story_field_best_for: { zh: "适用场景", en: "Best used for" },
  tool_story_field_value: { zh: "{field}：{value}", en: "{field}: {value}" },
  tool_story_field_count: { zh: "{field}：{n} 条", en: "{field}: {n}" },

  tool_image_none: { zh: "当前对话中没有可读取的图片。请重新粘贴或上传图片。", en: "There is no image to read in this conversation. Paste or upload it again." },
  tool_image_invalid: { zh: "图片内容不可用，未开始识别。请重新上传原图。", en: "The image data is unavailable, so it was not analyzed. Upload the original image again." },
  tool_image_complete: { zh: "已读取“{name}”。请核对以下识别结果，尤其是姓名、数字和日期：\n\n{text}", en: "Read “{name}”. Review the extracted text, especially names, numbers, and dates:\n\n{text}" },
  tool_profile_missing_fields: { zh: "请至少提供姓名或目标职位中的一项。未收到有效信息，因此没有修改资料。", en: "Provide at least a name or target title. No profile changes were made." },
  tool_profile_complete: { zh: "已更新个人资料：{fields}。", en: "Updated your profile: {fields}." },
  tool_profile_name: { zh: "姓名“{name}”", en: "name to “{name}”" },
  tool_profile_title: { zh: "目标职位“{title}”", en: "target title to “{title}”" },
  tool_ask_missing_fields: { zh: "请提供一个明确问题和至少两个可选项。", en: "Provide a clear question and at least two options." },
  tool_ask_ready: { zh: "请选择一个选项；在你作出选择前，不会继续执行后续步骤。", en: "Choose an option. No further steps will run until you decide." },
  tool_plan_too_short: { zh: "计划至少需要两个明确步骤。", en: "A plan needs at least two clear steps." },
  tool_plan_ready: { zh: "计划已列出，共 {total} 步，其中 {done} 步已完成。", en: "Plan ready: {total} steps, {done} complete." },
  tool_open_invalid: { zh: "无法打开“{screen}”。可用页面包括：{options}。", en: "“{screen}” is not a valid destination. Available pages: {options}." },
  tool_open_invalid_detail: { zh: "页面名称无效", en: "Invalid destination" },
  tool_open_ready: { zh: "已准备好前往“{screen}”。", en: "Ready to open “{screen}”." },

  tool_draft_script_failed: { zh: "本次未生成可用的面试逐字稿，现有记录未更改。请稍后重试。", en: "No usable interview script was generated. Existing records are unchanged; try again later." },
  tool_draft_script_complete: { zh: "已起草面试逐字稿，并保存到“{who}”的备战记录中：\n\n{text}", en: "Drafted an interview script and saved it under “{who}”:\n\n{text}" },
  tool_strengthen_failed: { zh: "本次未生成可用的经历优化建议，经历库中的内容未更改。请稍后重试。", en: "No usable story recommendations were generated. Your story library is unchanged; try again later." },
  tool_strengthen_complete: { zh: "{story}\n\n{text}\n\n以上为建议，经历库中的原内容尚未修改。确认采用后，请更新编号为 [{id}] 的经历。", en: "{story}\n\n{text}\n\nThese are recommendations only; the saved story has not changed. If you approve them, update story [{id}]." },
  tool_mock_missing_posting: { zh: "“{who}”既没有可用的预测问题，也没有职位描述，因此暂时无法开始模拟面试。请先补充职位描述。", en: "“{who}” has no usable practice questions or posting text, so the mock interview cannot start yet. Add the posting first." },
  tool_mock_ready: { zh: "已为“{who}”配置模拟面试：{shape}，预计约 {minutes} 分钟。进入后由你回答问题，Greenroom 不会替你作答。", en: "Your mock interview for “{who}” is ready: {shape}, approximately {minutes} minutes. You will answer each question; Greenroom will not answer on your behalf." },
  tool_read_mock_result: { zh: "读取了“{name}”最近一次模拟面试", en: "Read the latest mock interview for “{name}”" },
  tool_mock_result_none: { zh: "“{who}”还没有已保存的模拟面试复盘。完成一场模拟面试后，复盘会自动保存。", en: "“{who}” does not have a saved mock interview debrief yet. Complete a mock interview and the debrief will be saved automatically." },
  tool_mock_result_none_detail: { zh: "尚无模拟面试复盘", en: "No mock interview debrief yet" },
  tool_mock_result_complete: { zh: "“{who}”最近一次模拟面试：{title}\n轮次：{round}\n日期：{date}\n总评：{summary}\n\n{body}", en: "Latest mock interview for “{who}”: {title}\nSession: {round}\nDate: {date}\nOverall: {summary}\n\n{body}" },
  tool_mock_result_detail: { zh: "{title}（{date}）", en: "{title} ({date})" },
  tool_mock_result_truncated: { zh: "\n\n（复盘较长，此处只读取了前 6000 个字符；完整内容可在机会复盘中查看。）", en: "\n\n(This debrief is long. Only the first 6,000 characters were read here; open the opportunity debrief for the full record.)" },
  tool_mock_result_no_summary: { zh: "未单独填写总评", en: "No separate summary was saved" },
  tool_mock_result_no_body: { zh: "这条复盘没有正文。", en: "This debrief has no body text." },
  tool_link_mock_result: { zh: "查看“{name}”的完整复盘", en: "Open the full debrief for “{name}”" },
  tool_live_round: { zh: "，面试轮次为{round}", en: ", for the {round} round" },
  tool_live_source: { zh: "，收音方式为{source}", en: ", using {source}" },
  tool_live_invalid_round: { zh: "无法识别面试轮次“{round}”。可选轮次为：{options}。实时助手尚未配置，请确认轮次后重试。", en: "“{round}” is not a recognized interview round. Available values: {options}. The live assistant was not configured; confirm the round and try again." },
  tool_live_invalid_round_detail: { zh: "面试轮次无效", en: "Invalid interview round" },
  tool_live_invalid_source: { zh: "无法识别收音方式“{source}”。可选方式为：{options}。实时助手尚未配置，请确认后重试。", en: "“{source}” is not a recognized audio source. Available values: {options}. The live assistant was not configured; confirm the source and try again." },
  tool_live_invalid_source_detail: { zh: "收音方式无效", en: "Invalid audio source" },
  tool_live_missing_posting_note: { zh: "这条机会尚无职位描述，实时建议会更偏通用；补充原文后，建议会更贴合目标岗位。", en: "This opportunity has no posting text, so live suggestions will be more general. Add the posting for role-specific guidance." },
  tool_live_ready: { zh: "已为“{who}”配置实时助手{round}{source}。{posting}\n进入页面后，请确认设置、授予所需权限并启动实时助手。", en: "The live assistant is ready for “{who}”{round}{source}.{posting}\nOpen it, review the setup, grant the required permissions, and start the live assistant." },
  tool_rematch_missing_posting: { zh: "“{who}”尚无职位描述，无法重新评估匹配度。请先补充完整原文。", en: "“{who}” has no posting text, so Greenroom cannot reassess the fit. Add the full posting first." },
  tool_rematch_failed: { zh: "暂时无法重新评估“{who}”。现有匹配结果和手动修改均已保留，请稍后重试。", en: "Greenroom could not reassess “{who}”. Existing results and manual edits are unchanged; try again later." },
  tool_rematch_failed_detail: { zh: "重新评估未完成", en: "Reassessment incomplete" },
  tool_rematch_complete: { zh: "重新评估完成：匹配度从 {before} 更新为 {after}。共识别 {requirements} 项要求，其中 {gaps} 项存在缺口。\n{gapList}", en: "Reassessment complete. Fit changed from {before} to {after}. Greenroom identified {requirements} requirements, including {gaps} gaps.\n{gapList}" },
  tool_rematch_gap_list: { zh: "需要补充或说明的要求：\n{items}", en: "Requirements that need evidence or clarification:\n{items}" },
  tool_rematch_no_gaps: { zh: "本次未识别到明确缺口。", en: "No clear gaps were identified." },
  tool_rematch_complete_detail: { zh: "匹配度 {before} → {after}", en: "Fit {before} → {after}" },
  tool_prep_missing_posting: { zh: "“{who}”尚无职位描述，无法生成有依据的预测问题和公司调研。请先补充完整原文。", en: "“{who}” has no posting text, so Greenroom cannot generate grounded interview questions or research. Add the full posting first." },
  tool_prep_complete: { zh: "已生成 {questions} 道预测问题和 {research} 条调研记录。其中 {gaps} 道问题尚无可直接使用的经历素材。\n{gapList}", en: "Generated {questions} likely questions and {research} research notes. {gaps} questions still lack a ready story from your background.\n{gapList}" },
  tool_prep_gap_list: { zh: "建议优先准备：\n{items}", en: "Prepare these first:\n{items}" },
  tool_prep_no_gaps: { zh: "现有经历已覆盖全部预测问题。", en: "Your saved stories cover all likely questions." },
  tool_draft_missing_task: { zh: "请说明需要起草的内容，例如跟进邮件、自我介绍或面试回答。", en: "Specify what to draft, such as a follow-up email, introduction, or interview answer." },
  tool_draft_failed: { zh: "本次未生成可用草稿，现有记录未更改。请稍后重试。", en: "No usable draft was generated. Existing records are unchanged; try again later." },
  tool_draft_complete: { zh: "已完成草稿，并保存到“{who}”的记录中：\n\n{text}", en: "Draft complete and saved under “{who}”:\n\n{text}" },

  tool_extract_no_resume: { zh: "尚未导入简历，因此无法提取经历。请先在材料工作室导入简历。", en: "No resume has been imported, so there is nothing to extract. Import one in Studio first." },
  tool_add_story_missing_title: { zh: "请先为这段经历提供一个标题。未收到标题前，Greenroom 不会保存。", en: "Give this story a title first. Greenroom will not save it without one." },
  tool_add_story_org: { zh: "（{org}）", en: " ({org})" },
  tool_add_story_metrics: { zh: "、{n} 项量化结果", en: " and {n} metrics" },
  tool_add_story_no_facts: { zh: "目前还没有具体事实，可以稍后在详情页补充。", en: "No concrete evidence is included yet; you can add it later from the story detail page." },
  tool_add_story_complete: { zh: "已将“{title}”{org}保存到经历库，包含 {facts} 条事实{metrics}。{note}", en: "Saved “{title}”{org} to your story library with {facts} evidence points{metrics}. {note}" },
  tool_add_story_complete_detail: { zh: "{title}｜{n} 条事实", en: "{title} | {n} evidence points" },

  tool_role_missing_title: { zh: "请提供要查询的岗位名称。", en: "Provide a job title to look up." },
  tool_role_no_match: { zh: "岗位图谱中没有找到与“{query}”匹配的岗位。可以换用更常见的职位名称后重试。", en: "No role in the career map matched “{query}”. Try a more common job title." },
  tool_role_no_match_detail: { zh: "未找到匹配岗位", en: "No matching role" },
  tool_role_level_line: { zh: "- {level}：{focus}", en: "- {level}: {focus}" },
  tool_role_header: { zh: "{name}（{secondary}）｜{industry} / {family}", en: "{name} ({secondary}) | {industry} / {family}" },
  tool_role_responsibility: { zh: "主要职责：{gist}", en: "Core responsibilities: {gist}" },
  tool_role_aliases: { zh: "常见名称：{aliases}", en: "Also known as: {aliases}" },
  tool_role_levels: { zh: "各职级常见考察重点：\n{levels}", en: "Common interview focus by level:\n{levels}" },

  tool_mail_no_tabs: { zh: "当前没有打开可读取的邮箱页面。请先在浏览器中打开相关邮件，再重新读取。", en: "No readable mail tab is open. Open the relevant email in your browser, then try again." },
  tool_mail_no_tabs_detail: { zh: "未发现邮箱页面", en: "No mail tab found" },
  tool_mail_no_matches: { zh: "已读取 {n} 个邮箱页面，但没有识别出与职位申请相关的邮件。未修改任何机会。", en: "Read {n} mail tabs, but found no messages related to job applications. No opportunities were changed." },
  tool_mail_no_matches_detail: { zh: "未发现申请相关邮件", en: "No application-related email found" },
  tool_mail_no_subject: { zh: "无主题", en: "No subject" },
  tool_mail_sender_unknown: { zh: "发件人未知", en: "Unknown sender" },
  tool_mail_line: { zh: "- {subject}｜{from}\n  {body}", en: "- {subject} | {from}\n  {body}" },
  tool_mail_complete: { zh: "从已打开的邮箱页面中识别出 {n} 封相关邮件：\n{mails}", en: "Found {n} relevant messages in the open mail tabs:\n{mails}" },
  tool_mail_complete_detail: { zh: "识别出 {n} 封邮件", en: "{n} messages found" },

  tool_apply_missing_url: { zh: "“{who}”尚无岗位链接，因此无法打开申请页面。请先补充招聘页面或申请页面的网址。", en: "“{who}” has no job link, so Greenroom cannot open the application page. Add the posting or application URL first." },
  tool_apply_missing_url_detail: { zh: "尚无岗位链接", en: "Job link required" },
  tool_apply_failed_generic: { zh: "申请表代填未完成", en: "The application form could not be completed" },
  tool_apply_manual_step: { zh: "该步骤需要你亲自在页面中完成；页面已保持打开。", en: "This step requires your action in the browser. The page remains open." },
  tool_apply_failed: { zh: "“{who}”的申请表本次未能完成：{reason}{next}", en: "The application for “{who}” could not be completed: {reason}{next}" },
  tool_apply_remaining: { zh: "仍有 {n} 个必填项需要你补充：\n{items}", en: "{n} required fields still need your input:\n{items}" },
  tool_apply_no_remaining: { zh: "未发现遗漏的必填项。", en: "No required fields appear to be missing." },
  tool_apply_attachment_added: { zh: "，并已添加简历附件", en: "; the resume attachment was added" },
  tool_submit_default: { zh: "提交", en: "Submit" },
  tool_apply_complete: { zh: "“{who}”的申请表已预填：共 {total} 项，已填写 {filled} 项{attachment}。申请页面已切换到前台。\n{remaining}\n请逐项核对；确认无误后，由你亲自点击“{submit}”。Greenroom 不会代为提交。", en: "The application for “{who}” has been prefilled: {filled} of {total} fields completed{attachment}. The application page is now in front.\n{remaining}\nReview every field, then click “{submit}” yourself. Greenroom will not submit the application for you." },
  tool_apply_complete_detail: { zh: "已填写 {filled}/{total} 项", en: "Filled {filled} of {total} fields" },

  tool_open_screen: { zh: "给出了进入「{name}」的入口", en: "Pointed you to “{name}”" },
  tool_edit_resume: { zh: "修改了简历中的一段", en: "Edited a passage in your resume" },
  story_no_facts: {
    zh: "这条还没有具体事实。点下面的补强，或者在对话里直接说给我听。",
    en: "No concrete facts yet. Use Strengthen below, or just tell me in the chat.",
  },
  story_bestfor: { zh: "最适合答", en: "Best used for" },
  story_delete: { zh: "删除这条经历", en: "Delete this story" },
  story_del_title: { zh: "删除「{name}」？", en: "Delete “{name}”?" },
  story_del_body: {
    zh: "这条经历会从经历库移除，其中的事实、数字与追问一并删掉。此处删除不可撤销。",
    en: "This story will be removed from your library, along with its facts, metrics and follow-ups. Deleting here cannot be undone.",
  },
  story_del_yes: { zh: "删除", en: "Delete" },
  tool_read_image_running: { zh: "读取你贴的图「{name}」", en: "Read the image you shared (“{name}”)" },
  tool_read_image_n: { zh: "读出 {n} 字", en: "{n} characters read" },
  tool_no_image: { zh: "这条对话里没有图", en: "no image in this conversation" },
  attach_img_name: { zh: "粘贴的截图", en: "pasted screenshot" },
  attach_img_big: {
    zh: "{name} 超过 {mb} MB，没有添加。请裁掉不相关的部分再贴，或者把关键内容打字发给我。",
    en: "{name} is over {mb} MB and was not attached. Crop it and try again, or type the key details instead.",
  },
  attach_img_fail: { zh: "{name} 没有读进来，请重新贴一次。", en: "Couldn't load {name} — please attach it again." },
  cr_a_image: { zh: "识别一张图片并继续对话", en: "Ask about a screenshot" },
  tool_update_story: { zh: "修改了经历「{name}」", en: "Updated the story “{name}”" },
  tool_remove_story: { zh: "删除了经历「{name}」", en: "Deleted the story “{name}”" },
  tool_set_profile: { zh: "更新了你的资料", en: "Updated your profile" },
  /* 按名字找不着东西时，步骤行下面那一行。原来写的是「对不准，没改」这类截头句，
     写死在 lib/agent-tools.ts 里，英文界面下照样是中文。 */
  tool_no_match_opp: { zh: "未找到匹配的机会", en: "No matching opportunity" },
  tool_no_match_story: { zh: "未找到匹配的经历", en: "No matching story" },
  tool_no_match_kept: { zh: "未找到匹配的机会，未做修改", en: "No match — nothing changed" },
  tool_no_match_many: { zh: "有 {n} 条候选，请确认是哪一条", en: "{n} possible matches — confirm which one" },
  /* 助手排好一场之后，消息底下那颗按钮上的字。说清去哪一屏、为哪一场 */
  tool_link_mock: { zh: "进入模拟面试：{name}", en: "Practice for {name}" },
  tool_link_live: { zh: "进入实时助手：{name}", en: "Open live assistant for {name}" },
  /* 提词是不是有招聘信息垫着。两句各占一格，不和轮次并成一串 */
  live_shape_with_jd: { zh: "以该岗位的招聘信息为依据", en: "Grounded in this posting" },
  live_shape_no_jd: { zh: "暂无招聘信息原文", en: "No job description on file" },
  sheet_font_library_zh: { zh: "中文字体", en: "Chinese fonts" },
  sheet_font_library_en: { zh: "英文字体", en: "English fonts" },
  sheet_resume_language: { zh: "简历语言", en: "Resume language" },
  sheet_resume_language_zh: { zh: "中文", en: "Chinese" },
  sheet_resume_language_en: { zh: "英文", en: "English" },
  sheet_font_language_note: { zh: "字体按当前简历语言提供", en: "Fonts follow the current resume language" },
  sheet_font_fallback_note: {
    zh: "优先使用设备安装的原版字体；设备缺失时使用同类可嵌入字体，避免预览和导出缺字。",
    en: "Original system fonts are preferred. An embeddable equivalent is used only when a device does not provide that face.",
  },
  sheet_role_position: { zh: "岗位位置", en: "Role position" },
  sheet_role_after_company: { zh: "公司后", en: "After company" },
  sheet_role_center: { zh: "居中", en: "Centre" },
  sheet_role_before_date: { zh: "日期前", en: "Before date" },
  sheet_education_layout: { zh: "教育经历", en: "Education entries" },
  sheet_education_standard: { zh: "学校优先", en: "Institution first" },
  sheet_education_degree_first: { zh: "学位前置", en: "Degree first" },
  sheet_font_zh_song: { zh: "宋体", en: "Song" },
  sheet_font_zh_song_note: { zh: "系统原版，正式稳健", en: "System original, formal" },
  sheet_font_zh_hei: { zh: "黑体", en: "Hei" },
  sheet_font_zh_hei_note: { zh: "系统原版，清晰现代", en: "System original, modern" },
  sheet_font_zh_kai: { zh: "楷体", en: "Kai" },
  sheet_font_zh_kai_note: { zh: "系统原版，人文书卷", en: "System original, literary" },
  sheet_font_zh_fangsong: { zh: "仿宋", en: "FangSong" },
  sheet_font_zh_fangsong_note: { zh: "系统原版，端正正式", en: "System original, structured" },
  sheet_font_en_charter: { zh: "Charter", en: "Charter" },
  sheet_font_en_charter_note: { zh: "专业、紧凑", en: "Professional and compact" },
  sheet_font_en_times: { zh: "Times New Roman", en: "Times New Roman" },
  sheet_font_en_times_note: { zh: "经典、正式", en: "Classic and formal" },
  sheet_font_en_arial: { zh: "Arial", en: "Arial" },
  sheet_font_en_arial_note: { zh: "清晰、通用", en: "Clear and universal" },
  sheet_font_en_georgia: { zh: "Georgia", en: "Georgia" },
  sheet_font_en_georgia_note: { zh: "舒展、易读", en: "Open and readable" },
  sheet_font_en_garamond: { zh: "Garamond", en: "Garamond" },
  sheet_font_en_garamond_note: { zh: "优雅、紧凑", en: "Elegant and compact" },
  sheet_font_en_calibri: { zh: "Calibri", en: "Calibri" },
  sheet_font_en_calibri_note: { zh: "商务、现代", en: "Business and modern" },
  sheet_font_en_helvetica: { zh: "Helvetica", en: "Helvetica" },
  sheet_font_en_helvetica_note: { zh: "克制、中性", en: "Neutral and restrained" },
  sheet_font_en_xcharter: { zh: "XCharter", en: "XCharter" },
  sheet_font_en_xcharter_note: { zh: "扩展字形、书卷感", en: "Extended forms and literary tone" },
  sheet_style: { zh: "版式", en: "Layout" },
  sheet_n_pages: { zh: "{n} 页", en: "{n}p" },
  sheet_over_short: { zh: "{n} 页 +{mm}mm", en: "{n}p +{mm}mm" },
  export: { zh: "导出", en: "Export" },
  sheet_font: { zh: "字体", en: "Font" },
  sheet_align: { zh: "对齐", en: "Align" },
  sheet_size: { zh: "字号", en: "Size" },
  sheet_lh: { zh: "行距", en: "Line height" },
  sheet_pad: { zh: "页边距", en: "Margins" },
  sheet_align_left: { zh: "左对齐", en: "Left" },
  sheet_align_justify: { zh: "两端对齐", en: "Justify" },
  sheet_one_page: { zh: "刚好一页", en: "Fits one page" },
  sheet_over: { zh: "{n} 页，超出 {mm} 毫米", en: "{n} pages, {mm}mm over" },
  sheet_fit: { zh: "智能一页", en: "Smart one-page" },
  sheet_fitting: { zh: "正在优化排版", en: "Optimizing layout" },
  sheet_fit_hint: { zh: "根据内容量自动收紧或舒展，同时保持专业可读性", en: "Automatically tighten or expand the layout while preserving professional readability" },
  sheet_fit_done: { zh: "已在保持可读性的前提下压缩为一页", en: "Fit to one page without compromising readability" },
  sheet_fit_done_tight: {
    zh: "已压缩为一页，当前排版较紧，建议导出前检查可读性",
    en: "Fit to one page with tight spacing; check readability before export",
  },
  sheet_fit_unreadable: {
    zh: "已经收紧行距、模块与要点间距和页边距，继续压缩会影响阅读。可精简次要内容，或保留两页。",
    en: "Line spacing, section and bullet spacing, and page margins have all been tightened. Further compression would hurt readability; trim lower-priority content or keep two pages.",
  },
  sheet_fit_expanded: {
    zh: "已舒展字号与段间节奏，减少大面积空白并保持一页",
    en: "Expanded type and vertical rhythm to reduce excess whitespace while keeping one page",
  },
  sheet_fit_balanced: {
    zh: "当前已经是一页的合适密度，无需调整",
    en: "This page already has a balanced one-page density",
  },
  sheet_fit_edit: { zh: "去精简内容", en: "Edit content" },
  sheet_reset: { zh: "还原版式", en: "Reset layout" },
  /* 基本信息那几格怎么印。没有「图标」那一档：政治面貌、民族、籍贯配不出像样的图标 */
  /* 版式取值表：一套模板就是这几档的一组取值 */
  sheet_tpl: { zh: "模板", en: "Template" },
  sheet_custom: { zh: "自定义", en: "Custom" },
  sheet_live_preview: { zh: "实时预览", en: "Live preview" },
  sheet_scope_all_versions: { zh: "版式调整会同步应用到这份简历的所有岗位版本。", en: "Layout changes apply to every job version of this resume." },
  sheet_adjust_preview: { zh: "去预览调整", en: "Adjust in Preview" },
  sheet_accent: { zh: "强调色", en: "Accent" },
  sheet_accent_ink: { zh: "墨黑", en: "Ink" },
  sheet_accent_crimson: { zh: "绛红", en: "Crimson" },
  sheet_accent_indigo: { zh: "靛蓝", en: "Indigo" },
  sheet_accent_pine: { zh: "松绿", en: "Pine" },
  sheet_accent_plum: { zh: "紫褐", en: "Plum" },
  sheet_accent_clay: { zh: "赭石", en: "Clay" },
  /* 模块标题拆成「族 × 收边」两个下拉：族管这几个字长什么样，收边管字周围画什么 */
  sheet_title: { zh: "模块标题", en: "Section titles" },
  sheet_title_face: { zh: "模块标题字样", en: "Section title face" },
  sheet_title_edge: { zh: "模块标题收边", en: "Section title edge" },
  sheet_face_plain: { zh: "纯字", en: "Plain" },
  sheet_face_bold: { zh: "加粗", en: "Bold" },
  sheet_face_wide: { zh: "疏排", en: "Spaced" },
  /* 中文标题上大写只剩字距，看得出差别的是英文版，所以名字里写明 */
  sheet_face_caps: { zh: "大写（英文）", en: "All caps" },
  sheet_face_center: { zh: "居中", en: "Centered" },
  sheet_face_fill: { zh: "反白", en: "Knockout" },
  sheet_face_tint: { zh: "浅底", en: "Tinted" },
  sheet_edge_none: { zh: "不收边", en: "No edge" },
  sheet_edge_under: { zh: "通栏线", en: "Full rule" },
  sheet_edge_short: { zh: "短线", en: "Short rule" },
  sheet_edge_left: { zh: "左竖条", en: "Left bar" },
  sheet_edge_frame: { zh: "细框", en: "Hairline box" },
  sheet_edge_sides: { zh: "两侧线", en: "Rules both sides" },
  sheet_head: { zh: "抬头", en: "Header" },
  sheet_head_left: { zh: "居左", en: "Left" },
  sheet_head_center: { zh: "居中", en: "Center" },
  sheet_head_right: { zh: "居右", en: "Right" },
  sheet_photo_shape: { zh: "照片形状", en: "Photo shape" },
  sheet_entry: { zh: "经历信息", en: "Entry details" },
  sheet_entry_one: { zh: "岗位同行", en: "Role on same line" },
  sheet_entry_two: { zh: "岗位换行", en: "Role on next line" },
  sheet_skill: { zh: "技能", en: "Skills" },
  sheet_skill_text: { zh: "整段", en: "Paragraph" },
  sheet_skill_tag: { zh: "标签块", en: "Chips" },
  sheet_skill_column: { zh: "分栏", en: "Columns" },
  /* 纸张本身：多大、什么颜色、什么纹理，以及印不印出来 */
  sheet_paper: { zh: "纸张", en: "Paper" },
  sheet_paper_size: { zh: "尺寸", en: "Size" },
  sheet_size_a4: { zh: "A4", en: "A4" },
  sheet_size_letter: { zh: "Letter", en: "Letter" },
  sheet_tint: { zh: "纸色", en: "Stock" },
  sheet_tint_white: { zh: "纯白", en: "White" },
  sheet_tint_ivory: { zh: "米白", en: "Ivory" },
  sheet_tint_cream: { zh: "米黄", en: "Cream" },
  sheet_tint_cool: { zh: "冷白", en: "Cool white" },
  sheet_tint_gray: { zh: "浅灰", en: "Light gray" },
  sheet_tex: { zh: "纹理", en: "Texture" },
  sheet_tex_none: { zh: "无", en: "None" },
  sheet_tex_fiber: { zh: "纸浆", en: "Pulp" },
  sheet_tex_cotton: { zh: "棉纹", en: "Cotton" },
  sheet_tex_smooth: { zh: "平滑", en: "Smooth" },
  sheet_tex_vertical: { zh: "竖纹", en: "Laid" },
  sheet_tex_linen: { zh: "麻纹", en: "Linen" },
  sheet_tex_cloud: { zh: "云斑", en: "Cloudy" },
  sheet_tex_grid: { zh: "细格", en: "Fine grid" },
  sheet_tex_vignette: { zh: "边缘微暗", en: "Soft edges" },
  sheet_print_paper: { zh: "打印时包含纸色与纹理", en: "Print the stock and texture" },
  sheet_print_paper_note: {
    zh: "默认使用白色纸张。开启后，所选纸张颜色和纹理将同时保留在导出的 PDF 中。",
    en: "White paper is used by default. Turn this on to keep the selected paper colour and texture in exported PDFs.",
  },
  sheet_attr: { zh: "基本信息", en: "Personal details" },
  sheet_attr_text: { zh: "显示标签", en: "Show labels" },
  sheet_attr_plain: { zh: "仅显示内容", en: "Values only" },
  sheet_attr_dot: { zh: "圆点分隔", en: "Dot-separated" },
  sheet_attr_box: { zh: "线框标签", en: "Outlined labels" },
  sheet_attr_tag: { zh: "色块标签", en: "Filled labels" },
  /* 定制版本整份复制到另一条机会 */
  /* ---- 结构化编辑 ---- */
  ed_basic: { zh: "基本信息", en: "Basic Information" },
  ed_name: { zh: "姓名", en: "Name" },
  ed_contacts: { zh: "联系方式", en: "Contact" },
  ed_contact_phone: { zh: "电话", en: "Phone" },
  ed_contact_email: { zh: "邮箱", en: "Email" },
  ed_contact_city: { zh: "现居城市", en: "Current city" },
  ed_contact_site: { zh: "个人网站", en: "Website" },
  ed_contact_wechat: { zh: "微信", en: "WeChat" },
  ed_contact_linkedin: { zh: "LinkedIn", en: "LinkedIn" },
  ed_contact_other: { zh: "其他联系方式", en: "Other contact details" },
  ed_headline: { zh: "个人标题", en: "Professional headline" },
  ed_contact_other_hint: {
    zh: "可填写备用电话、作品集等补充信息。",
    en: "Add a secondary phone number, portfolio, or other details.",
  },
  ed_bullets: { zh: "一行一条要点", en: "One bullet per line" },
  ed_loose: { zh: "内容", en: "Content" },
  ed_selected_all: { zh: "已选中此输入框内的全部内容", en: "All content in this field is selected" },
  /* 「其他」模块：标签是主档内容的一部分，描述框只负责同一行冒号后面的文字 */
  ed_extra_add: { zh: "添加一条", en: "Add a line" },
  ed_extra_ph_skill: {
    zh: "技能名称（程度描述），如：PPT（可设计模板）",
    en: "Skill and proficiency, e.g. PPT (template design)",
  },
  ed_extra_ph_language: {
    zh: "语言名称（程度描述），如：英语（CET-6）",
    en: "Language and proficiency, e.g. English (CET-6)",
  },
  ed_extra_ph_certificate: {
    zh: "证书名称（程度描述），如：CFA（二级）",
    en: "Certificate and level, e.g. CFA (Level II)",
  },
  ed_extra_ph_activity: {
    zh: "活动名称（程度描述），如：校园公众号（运营）",
    en: "Activity and role, e.g. a newsletter (editor)",
  },
  ed_extra_ph_interest: {
    zh: "兴趣名称（程度描述），如：篮球（校队队长）",
    en: "Interest and achievement, e.g. basketball (school team captain)",
  },
  ed_entry_add: { zh: "添加一段经历", en: "Add an entry" },
  ed_entry_del: { zh: "删除", en: "Remove" },
  /* 这一版不投这一段：留着不删，纸上不出现，主档正文一个字不动 */
  ed_entry_hide: { zh: "这一版不收录", en: "Leave this out of this version" },
  ed_entry_show: { zh: "这一版重新收录", en: "Put it back in this version" },
  /* 子条目：同一家公司里两段任职、一个项目下若干子项 */
  ed_entry_sub: { zh: "并入上一段", en: "Nest under the one above" },
  ed_entry_unsub: { zh: "拆分为独立一段", en: "Pull out as its own entry" },
  ed_cell_role: { zh: "你的角色", en: "Your role" },
  ed_cell_dept: { zh: "所在部门", en: "Team" },
  ed_cell_city: { zh: "所在城市", en: "City" },
  ed_reorder: { zh: "拖动排序，也可以用上下方向键移动", en: "Drag to reorder, or use the arrow keys" },
  ed_reorder_locked: { zh: "固定模块，不支持移动", en: "Fixed module; cannot be moved" },
  /* ---- 按模块类型分的字段标签（见 lib/resume-modules.ts）----
     位序永远是「名称｜角色｜部门｜城市｜时间」，各类型只改标签、只改露不露那一格。 */
  ed_f_name: { zh: "名称", en: "Name" },
  ed_f_when: { zh: "时间", en: "Dates" },
  ed_f_school: { zh: "学校名称", en: "School" },
  ed_school_recognized: { zh: "已识别院校", en: "Institution matched" },
  ed_school_show_in_resume: { zh: "简历中显示", en: "Show on resume" },
  ed_f_major: { zh: "专业", en: "Major" },
  ed_f_degree: { zh: "学位", en: "Degree" },
  ed_f_when_edu: { zh: "就读时间", en: "Dates attended" },
  ed_f_company: { zh: "公司名称", en: "Company" },
  ed_f_title: { zh: "职位名称", en: "Job title" },
  ed_f_when_work: { zh: "工作时间", en: "Dates" },
  ed_f_intern: { zh: "实习职位", en: "Internship title" },
  ed_f_when_intern: { zh: "实习时间", en: "Dates" },
  ed_f_project: { zh: "项目名称", en: "Project" },
  ed_f_team: { zh: "所属团队", en: "Team" },
  ed_f_when_project: { zh: "项目时间", en: "Dates" },
  ed_f_campus: { zh: "组织或活动名称", en: "Organization or activity" },
  ed_f_when_range: { zh: "起止时间", en: "Dates" },
  ed_f_award: { zh: "奖项名称", en: "Award" },
  ed_f_award_by: { zh: "颁发方", en: "Awarded by" },
  ed_f_when_award: { zh: "获得时间", en: "Date received" },
  /* 简历时间统一走年月选择，不再要求用户记住分隔符和日期格式。主档里的旧写法仍由
     解析层兼容；这些文案只说明当前动作，不拿技术格式打扰用户。 */
  ed_date_choose: { zh: "选择时间", en: "Select dates" },
  ed_date_start: { zh: "开始年月", en: "Start month" },
  ed_date_end: { zh: "结束年月", en: "End month" },
  ed_date_month: { zh: "获得年月", en: "Month received" },
  ed_date_present: { zh: "至今", en: "Ongoing" },
  ed_date_hint: {
    zh: "选择年月，简历会沿用当前日期格式。",
    en: "Choose the months. Your resume keeps its current date style.",
  },
  ed_date_invalid: { zh: "结束年月不能早于开始年月。", en: "End month cannot be earlier than start month." },
  ed_date_keep_note: {
    zh: "现有内容会保留为补充说明：{text}",
    en: "This existing text will be kept as a note: {text}",
  },
  ed_date_clear: { zh: "移除时间", en: "Remove dates" },
  ed_date_apply: { zh: "应用", en: "Apply" },
  /* 「添加一段××」跟类型走、中英各一份。不拼模块名：模块名是简历内容的语种，
     英文界面配中文简历会拼出「Add 工作经历」。 */
  ed_add_edu: { zh: "添加一段教育经历", en: "Add an education entry" },
  ed_add_work: { zh: "添加一段工作经历", en: "Add a work entry" },
  ed_add_intern: { zh: "添加一段实习经历", en: "Add an internship entry" },
  ed_add_project: { zh: "添加一段项目经历", en: "Add a project entry" },
  ed_add_campus: { zh: "添加一段校园经历", en: "Add a campus entry" },
  ed_add_award: { zh: "添加一项荣誉奖项", en: "Add an award" },
  /* 收起与展开。条目默认收起，模块默认展开，两处都能记住 */
  ed_entry_open: { zh: "展开这一段", en: "Expand this entry" },
  ed_entry_close: { zh: "收起这一段", en: "Collapse this entry" },
  ed_mod_open: { zh: "展开这个模块", en: "Expand this module" },
  ed_mod_close: { zh: "收起这个模块", en: "Collapse this module" },
  ed_mod_rename: { zh: "重命名模块", en: "Rename module" },
  ed_head_empty: { zh: "未命名的一段经历", en: "Untitled entry" },
  /* 行格式：作用在光标或选区盖到的那几行上 */
  ed_fmt_ul: { zh: "项目符号", en: "Bulleted list" },
  ed_fmt_ol: { zh: "编号列表", en: "Numbered list" },
  ed_fmt_indent: { zh: "增加缩进", en: "Increase indent" },
  ed_fmt_outdent: { zh: "减少缩进", en: "Decrease indent" },
  ed_fmt_left: { zh: "左对齐", en: "Align left" },
  ed_fmt_center: { zh: "居中", en: "Center" },
  ed_fmt_right: { zh: "右对齐", en: "Align right" },
  ed_fmt_bold: { zh: "粗体", en: "Bold" },
  ed_fmt_italic: { zh: "斜体", en: "Italic" },
  ed_fmt_link: { zh: "添加或编辑链接", en: "Add or edit link" },
  ed_fmt_clear: { zh: "清除格式", en: "Clear formatting" },
  ed_link_add: { zh: "添加链接", en: "Add link" },
  ed_link_edit: { zh: "编辑链接", en: "Edit link" },
  ed_link_text: { zh: "显示文字", en: "Display text" },
  ed_link_url: { zh: "链接地址", en: "Link URL" },
  ed_link_default: { zh: "链接文字", en: "Link text" },
  ed_link_error_text: { zh: "请输入显示文字，且不要包含方括号。", en: "Enter display text without square brackets." },
  ed_link_error_url: { zh: "请输入有效的网页地址或邮箱。", en: "Enter a valid web address or email." },
  ed_link_remove: { zh: "移除链接", en: "Remove link" },
  ed_link_insert: { zh: "插入链接", en: "Insert link" },
  ed_link_save: { zh: "保存链接", en: "Save link" },
  /* 合并中英文：主档和它的译文变体合成一份对照稿 */
  /* 用邮件发送：我们没有替他发信的能力，文案就照实说是「打开一封写好的信」 */
  send_mail: { zh: "用邮件发送", en: "Send by email" },
  send_mail_client: { zh: "打开本机邮件客户端", en: "Open your mail app" },
  send_mail_gmail: { zh: "打开 Gmail 网页版", en: "Open Gmail on the web" },
  send_mail_to: { zh: "收件人（可以留空）", en: "To (optional)" },
  send_mail_invalid: { zh: "邮箱格式不正确；请修改或留空。", en: "Enter a valid email address or leave this field empty." },
  send_mail_note: {
    zh: "邮件已经写好，收件人、主题都填好了，正文是简历全文。附件需要手动添加：先导出 PDF，再在邮件里添加。",
    en: "We fill in the recipient, subject and the full resume text. Attachments are yours to add — export the PDF first, then attach it.",
  },
  send_mail_long: {
    zh: "这份简历太长，超出本机邮件客户端的链接长度上限，请改用 Gmail 网页版",
    en: "Too long for a mail-app link — use Gmail on the web instead",
  },
  ed_sec_del: { zh: "删除模块", en: "Remove module" },
  ed_mod_add: { zh: "添加模块", en: "Add module" },
  ed_mod_name_ph: { zh: "模块名", en: "Module name" },
  ed_mod_custom_add: { zh: "添加", en: "Add" },
  ed_preset_1: { zh: "个人总结", en: "Summary" },
  ed_preset_2: { zh: "专业技能", en: "Skills" },
  ed_preset_3: { zh: "项目经历", en: "Projects" },
  ed_preset_4: { zh: "荣誉奖项", en: "Awards" },
  ed_preset_5: { zh: "语言", en: "Languages" },
  ed_preset_6: { zh: "作品集", en: "Portfolio" },
  ed_preset_7: { zh: "工作经历", en: "Work experience" },
  ed_preset_8: { zh: "教育经历", en: "Education" },
  ed_preset_9: { zh: "实习经历", en: "Internships" },
  ed_preset_10: { zh: "校园经历", en: "Campus experience" },
  ed_saved: { zh: "已保存，简历已更新", en: "Saved to your resume" },
  ed_saving: { zh: "正在保存", en: "Saving" },
  ed_save_failed: {
    zh: "暂时无法完成保存。编辑内容已保留，请重试。",
    en: "We couldn't finish saving. Your edits are preserved—please try again.",
  },
  export_png: { zh: "导出图片", en: "Save as image" },
  png_saved: { zh: "图片已导出", en: "Image saved" },
  png_saved_n: { zh: "已导出 {n} 张图片，每页一张", en: "Saved {n} images, one per page" },
  png_failed: { zh: "无法导出为图片，请改用导出 PDF", en: "Couldn't save as an image — use Export PDF instead" },
  /* ---- 照片 ---- */
  ed_photo_add: { zh: "添加头像", en: "Add profile photo" },
  ed_photo_label: { zh: "头像（可选）", en: "Photo (optional)" },
  ed_photo_change: { zh: "更换头像", en: "Change profile photo" },
  ed_photo_del: { zh: "删除", en: "Remove" },
  ed_photo_circle: { zh: "圆形", en: "Circle" },
  ed_photo_rounded: { zh: "圆角", en: "Rounded" },
  ed_photo_square: { zh: "方形", en: "Square" },
  ed_photo_err_type: { zh: "所选文件不是图片，请重新选择", en: "That's not an image — pick a photo" },
  ed_photo_err_decode: { zh: "无法读取这张图片，请更换一张", en: "Couldn't read that image — try another" },
  ed_photo_err_big: {
    zh: "压缩后仍超过 {n} KB，请更换一张",
    en: "Still over {n}KB after resizing — try another",
  },
  ed_photo_crop_title: { zh: "裁剪照片", en: "Crop photo" },
  ed_photo_crop_help: {
    zh: "拖动照片调整位置，也可以用方向键微调；裁剪框固定为 5:6。",
    en: "Drag to reposition, or use the arrow keys for fine adjustments. The crop stays at 5:6.",
  },
  ed_photo_crop_canvas: {
    zh: "照片裁剪区域，可拖动，也可用方向键调整",
    en: "Photo crop area; drag or use the arrow keys to reposition",
  },
  ed_photo_crop_loading: { zh: "正在读取照片…", en: "Loading photo…" },
  ed_photo_crop_zoom: { zh: "缩放", en: "Zoom" },
  ed_photo_crop_done: { zh: "完成裁剪", en: "Apply crop" },
  /* ---- 基本信息与求职意向的一格一格。没填的格不显示，也不进主档 ---- */
  ed_field_del: { zh: "删除这个字段", en: "Remove this field" },
  ed_fields_all: { zh: "已全部添加", en: "All added" },
  ed_grp_identity: { zh: "身份与联系方式", en: "Identity and contact" },
  ed_grp_social: { zh: "社交信息", en: "Social profiles" },
  ed_grp_basic: { zh: "其他信息", en: "Other details" },
  ed_add_social: { zh: "添加社交信息", en: "Add social profile" },
  ed_add_other: { zh: "添加其他信息", en: "Add other detail" },
  ed_grp_intent: { zh: "求职意向", en: "Job target" },
  ed_extra: { zh: "其他内容", en: "Other lines" },
  fld_gender: { zh: "性别", en: "Gender" },
  fld_age: { zh: "年龄", en: "Age" },
  fld_birth: { zh: "出生年月", en: "Date of birth" },
  fld_political: { zh: "政治面貌", en: "Political status" },
  fld_ethnicity: { zh: "民族", en: "Ethnicity" },
  fld_origin: { zh: "籍贯", en: "Hometown" },
  fld_marital: { zh: "婚姻状况", en: "Marital status" },
  fld_height: { zh: "身高", en: "Height" },
  fld_weight: { zh: "体重", en: "Weight" },
  fld_zodiac: { zh: "星座", en: "Zodiac" },
  fld_mbti: { zh: "MBTI", en: "MBTI" },
  fld_role: { zh: "期望职位", en: "Target role" },
  fld_city: { zh: "期望城市", en: "Preferred city" },
  fld_salary: { zh: "期望薪资", en: "Expected salary" },
  fld_status: { zh: "当前状态", en: "Status" },
  /* ---- 诊断 ---- */
  diag_btn: { zh: "诊断", en: "Check" },
  diag_title: { zh: "简历诊断", en: "Resume check" },
  diag_n_found: { zh: "{n} 处可改进", en: "{n} findings" },
  diag_none: { zh: "没有发现需要修改的地方。硬伤、表达、岗位对照和经历库都已检查。", en: "Nothing to fix — must-fix issues, wording, job match and story bank all checked." },
  diag_sec_hard: { zh: "硬伤", en: "Must-fix" },
  diag_sec_express: { zh: "表达", en: "Wording" },
  /* ── 过机筛：逐词 ───────────────────────────────────────────────────────
     上一组说的是「哪条要求没接住」，这一组说的是「哪个词没出现」。
     机筛不读语义，按词命中，所以这两件事必须分开讲。 */
  /* ── 招聘信息里值得问清楚的几句话 ────────────────────────────────────────
     刻意不做评级。一句「这家风险高」既没依据也没用，他还是要投，只是多了焦虑。
     产出是能问出口的问题。 */
  /* 投出去之前会致命的几件：他自己看一百遍也看不出来的那种 */
  dg_mail_typo: { zh: "邮箱域名可能有误：{bad}，是否应为 {good}", en: "Email domain looks wrong: {bad} — did you mean {good}?" },
  dg_mail_typo_d: {
    zh: "域名错一个字母，邮件就无法送达，而你只会以为对方没有回复。投递前先给自己发一封确认。",
    en: "One wrong letter and the mail never arrives — you'd just assume they ignored you. Send yourself a test first.",
  },
  dg_order: { zh: "「{s}」中的经历未按时间倒序排列", en: "Entries in “{s}” aren't newest-first" },
  dg_order_d: {
    zh: "读简历的人默认第一段是你最近的经历。顺序颠倒后，他先读到的会是最早的一段。",
    en: "Readers assume the first entry is what you do now. Reversed, the oldest thing you did is what they see first.",
  },

  diag_sec_jd: { zh: "岗位对照", en: "Against this job" },
  diag_sec_story: { zh: "经历库中未用到的材料", en: "Unused material" },
  diag_goto: { zh: "前往修改", en: "Fix" },
  /* 时间写法这一条能当场改齐，按钮上就写清改成哪一种 */
  diag_fix_dates: { zh: "统一为 {to}", en: "Use {to} everywhere" },
  diag_fix_hant: { zh: "转换为简体（{n} 个字）", en: "Convert to simplified ({n})" },
  diag_hant_done: { zh: "已将 {n} 个繁体字转换为简体，需要还原时可在版本历史里找到修改前的版本。", en: "Converted {n} character(s); the previous version is in history." },
  diag_dates_done: { zh: "时间写法已统一为 {to}", en: "Dates now all use {to}" },
  diag_opp_hint: {
    zh: "从作战室的「材料」进入，还可以对照该岗位已判定的要求检查缺口。",
    en: "Open from an opportunity's Materials tab to also check against that job's requirements.",
  },
  dg_no_mail: { zh: "联系方式里没有邮箱", en: "No email in your contact line" },
  dg_no_mail_d: { zh: "缺少邮箱，招聘方在初筛阶段无法联系到你。", en: "Recruiters can't reach you without one." },
  dg_no_tel: { zh: "联系方式里没有电话", en: "No phone number in your contact line" },
  dg_no_tel_d: { zh: "国内招聘流程通常通过电话预约面试。", en: "Most screeners call to schedule." },
  dg_no_name: { zh: "没有姓名", en: "No name" },
  dg_no_name_d: { zh: "姓名是交付文件的必填信息。", en: "A name is required on every delivered resume." },
  dg_en_name: { zh: "英文版姓名仍是中文", en: "The English resume still uses a Chinese-script name" },
  dg_en_name_d: { zh: "请本人确认英文姓名的顺序与拼写，AI 不替你做最终决定。", en: "Confirm the order and spelling yourself; AI should not make that final identity decision." },
  dg_en_name_review: { zh: "英文姓名尚未确认", en: "English name not yet confirmed" },
  dg_en_name_review_d: { zh: "请打开英文版基本信息，确认姓名顺序与拼写后保存。", en: "Open Basic Information in the English version, confirm the order and spelling, then save." },
  dg_en_pages: { zh: "英文版当前为 {n} 页", en: "The English resume is currently {n} pages" },
  dg_en_pages_d: { zh: "可以直接导出。若投递方要求一页，可精简内容或使用“压进一页”；请优先保留可读字号和完整经历。", en: "Ready to export. If the employer asks for one page, edit the content or use Fit to one page while keeping readable text and complete experience." },
  dg_en_readable: { zh: "英文版字号或页边距低于可读性底线", en: "Type size or margins are below the readability floor" },
  dg_en_readable_d: { zh: "英文版至少使用 10pt 字号和 0.5 英寸页边距；不要用缩小字体伪装成一页。", en: "Use at least 10pt type and 0.5-inch margins. Do not fake one page by shrinking the text." },
  dg_en_heading: { zh: "英文模块名“{from}”建议改为“{to}”", en: "Rename “{from}” to the standard “{to}”" },
  dg_en_heading_d: { zh: "使用招聘方熟悉的标准模块名，既更易扫读，也更利于 ATS 识别。", en: "Canonical section names are easier for recruiters and ATS systems to recognize." },
  dg_en_objective: { zh: "“{s}”通常不放在美国商科简历正文", en: "“{s}” is usually omitted from a US business resume" },
  dg_en_objective_d: { zh: "求职目标应由投递岗位和求职信表达；这里可以保留，但建议确认它是否提供了经历中没有的新信息。", en: "Let the target role and cover letter carry your objective. Keep this only if it adds evidence not shown elsewhere." },
  dg_en_pronoun: { zh: "{n} 条英文要点使用了人称代词", en: "{n} bullets use personal pronouns" },
  dg_en_pronoun_d: { zh: "例如“{ex}…”。英文简历要点直接以动作动词开头，不写 I / we / my / our。", en: "e.g. “{ex}…”. Start with the action verb; omit I, we, my and our." },
  dg_en_repeat: { zh: "动词“{verb}”重复开头 {n} 次", en: "“{verb}” starts {n} bullets" },
  dg_en_repeat_d: { zh: "保留最准确的动词，并为不同成果使用更具体的动作动词，避免整页节奏单一。", en: "Keep the most accurate instance and use more specific verbs for different outcomes." },
  dg_no_edu: { zh: "没有教育经历模块", en: "No education section" },
  dg_no_edu_d: { zh: "教育经历是初筛的必填项，缺失会被系统直接过滤。", en: "A hard field in screening — often auto-filtered when missing." },
  dg_no_work: { zh: "没有工作或实习经历模块", en: "No work / internship section" },
  dg_no_work_d: { zh: "请至少补充一段最相关的经历。", en: "Include at least your most relevant experience." },
  dg_no_metric: { zh: "「{e}」整段没有一个数字", en: "No numbers anywhere in “{e}”" },
  dg_no_metric_d: {
    zh: "规模、比例、周期，写出其中一项即可；没有数字的经历读起来都像形容词。",
    en: "Scale, percentage or timeframe — bullets without numbers read as adjectives.",
  },
  dg_weak_lead: { zh: "{n} 条要点用「负责 / 参与」开头", en: "{n} bullets start with weak verbs" },
  dg_weak_lead_d: {
    zh: "例如「{ex}…」。改用结果动词开头：搭建、主导、上线、把 X 降低 Y%。",
    en: "e.g. “{ex}…”. Lead with outcomes: built, led, shipped, cut X by Y%.",
  },
  dg_long_bullet: { zh: "「{ex}……」这条要点过长", en: "“{ex}…” runs too long" },
  dg_long_bullet_d: { zh: "{n} 字没有断句，建议拆成两条，每条只说一件事。", en: "{n} characters without a break — split it into two bullets." },
  dg_long_bullet_en_d: { zh: "这条有 {n} 个英文单词，建议拆成两条，每条只保留一个结果。", en: "This bullet has {n} words. Split it so each bullet carries one outcome." },
  dg_date_mix: { zh: "时间写法不统一", en: "Inconsistent date formats" },
  dg_date_mix_d: { zh: "同一份简历中既有「{a}」又有「{b}」，请统一为一种写法。", en: "Both “{a}” and “{b}” appear — pick one format." },
  dg_hant: { zh: "有 {n} 个繁体字混在简体正文里", en: "{n} traditional character(s) mixed into simplified text" },
  dg_hant_d: {
    zh: "查到的是：{chars}。多半来自其他软件导出的文件。公司名、学校名中本就使用繁体的，可以跳过。",
    en: "Found: {chars}. Usually carried in from an exported file. Skip any that belong in a company or school name.",
  },
  dg_too_many: { zh: "「{e}」有 {n} 条要点", en: "“{e}” has {n} bullets" },
  dg_too_many_d: { zh: "超过七条很少有人读完，请保留最有分量的几条。", en: "Past seven, nobody reads them all — keep the strongest." },
  dg_jd_gap: { zh: "岗位要求「{r}」，简历中没有对应内容", en: "The job asks for “{r}” — your resume doesn't answer it" },
  dg_jd_partial: { zh: "「{r}」只有部分对应", en: "“{r}” is only half-covered" },
  dg_jd_helper: { zh: "经历库中的「{s}」可以对应这条要求。", en: "Your story “{s}” could cover this." },
  dg_story_absent: { zh: "经历库中的「{s}」未写入简历", en: "Your story “{s}” never appears in the resume" },
  dg_story_absent_d: { zh: "如与目标岗位相关，可在简历中补充一条要点。", en: "Worth a bullet if it fits the roles you're after." },
  dg_story_metric: { zh: "量化数据「{v}」（{s}）未写入简历", en: "The metric “{v}” ({s}) isn't in the resume" },
  dg_story_metric_d: { zh: "经历库里有出处的数字，写进对应的那一段最有说服力。", en: "A sourced number from your story bank — strongest placed in that entry." },
  /* ---- 整份互译 ---- */
  tr_to_en: { zh: "生成英文版", en: "Make English version" },
  tr_to_zh: { zh: "生成中文版", en: "Make Chinese version" },
  tr_done: { zh: "翻译完成，已保存为一个版本", en: "Translated and saved as a version" },
  tr_source_changed: {
    zh: "生成期间原文已更新。为避免覆盖新内容，请按最新原文重新生成。",
    en: "The source changed while this version was being created. Generate again from the latest source to avoid overwriting newer work.",
  },
  tr_err_service_text: { zh: "翻译服务返回了错误说明，没有保存为简历版本。", en: "The translation service returned an error message, so no resume version was saved." },
  tr_err_incomplete: { zh: "译文不完整，可能在生成中途被截断；原文仍保留，可直接重试。", en: "The translation was cut off before completion. Your source is intact and ready to retry." },
  tr_err_structure: { zh: "译文缺少姓名或主要小节，没有保存为版本；请重试。", en: "The translation lost the name or major sections, so it was not saved. Please retry." },
  tr_err_facts: { zh: "英文版改动了原文中的数字或指标，已拦截且未保存；请重试。", en: "A number or metric changed during conversion, so the result was blocked and not saved. Please retry." },
  tr_err_format: { zh: "英文版未完整保留链接或文字格式，已拦截且未保存；请重试。", en: "A link or text format was lost, so the result was blocked and not saved. Please retry." },
  tr_err_ambiguous: {
    zh: "有多段经历过于接近，无法安全判断手工修改属于哪一段。已停止合并；请取消“保留我的手工修改”后整体替换，或先把同名经历区分清楚。",
    en: "Some entries are too similar to place manual edits safely. The merge was stopped. Turn off “Keep my manual edits” to replace the whole version, or distinguish the duplicate entries first.",
  },
  run_tr_s2: { zh: "校验结构、数字、链接和格式", en: "Validate structure, facts, links and formatting" },
  run_tr_s3: { zh: "保存独立语言版本", en: "Save as a separate language version" },
  tr_create_en: { zh: "AI 生成英文版", en: "Create English version with AI" },
  tr_create_zh: { zh: "AI 生成中文版", en: "Create Chinese version with AI" },
  tr_create_note: { zh: "生成后使用同一套完整编辑器", en: "Opens in the same complete editor" },
  tr_confirm_create_title: { zh: "生成{language}？", en: "Create the {language}?" },
  tr_confirm_create_body: {
    zh: "AI 将读取当前原文并创建一份独立{language}。不会修改原文；本次生成会消耗 Credits，通常需要 1–3 分钟，完成后可继续编辑。",
    en: "AI will read the current source and create a separate {language}. The source will not be changed. This uses Credits, usually takes 1–3 minutes, and remains fully editable.",
  },
  tr_confirm_create_action: { zh: "确认生成", en: "Create version" },
  tr_compare_title: { zh: "检查新生成版本", en: "Review regenerated version" },
  tr_compare_summary: { zh: "发现 {n} 处行级变化；确认后才会替换当前版本。", en: "{n} line-level change(s). Nothing is replaced until you confirm." },
  tr_compare_current: { zh: "当前版本", en: "Current version" },
  tr_compare_new: { zh: "新生成", en: "New generation" },
  tr_preserve_title: { zh: "保留我的手工修改", en: "Keep my manual edits" },
  tr_preserve_note: { zh: "已修改过的姓名、链接和正文默认不被 AI 覆盖。", en: "Names, links and copy you edited stay untouched by default." },
  tr_replace: { zh: "确认更新", en: "Apply update" },
  tr_confirm_name: { zh: "请确认英文姓名拼写；确认前不能交付或导出。", en: "Confirm the English spelling of your name before delivery or export." },
  tr_confirm_name_action: { zh: "确认姓名", en: "Confirm name" },
  var_en: { zh: "英文版", en: "English version" },
  var_zh: { zh: "中文版", en: "Chinese version" },
  export_md: { zh: "导出文本", en: "Export text" },
  /* ---- 发送到微信：只读分享页 + 二维码（components/ResumeShare.tsx） ---- */
  rsh_title: { zh: "发送到微信", en: "Send to WeChat" },
  rsh_lead: {
    zh: "生成一个二维码，对方扫码即可在手机上查看这份简历，无需下载文件，也无需安装阅读器。",
    en: "Generate a QR code — anyone who scans it can read this resume on their phone, with no download and no reader app.",
  },
  rsh_fact_days: { zh: "链接七天后自动失效", en: "The link expires after seven days" },
  rsh_fact_readonly: {
    zh: "页面只能查看，不能编辑，也不包含你的账号信息",
    en: "The page is read-only, and carries nothing about your account",
  },
  rsh_fact_kill: { zh: "可以随时让链接立刻失效", en: "You can revoke it at any time" },
  rsh_make: { zh: "生成链接", en: "Make a link" },
  rsh_again: { zh: "重新生成链接", en: "Make a new one" },
  rsh_working: { zh: "正在生成分享链接", en: "Creating the share link" },
  rsh_qr_alt: { zh: "这份简历的二维码", en: "QR code for this resume" },
  rsh_scan: { zh: "用微信或相机扫描二维码", en: "Scan with WeChat or the camera" },
  rsh_checking: { zh: "正在确认这份链接仍对应当前简历", en: "Checking this link against the current resume" },
  /* 「日」后面不留空格：空格只用来隔开数字和汉字，`19 日 之前` 会看成断开的两截 */
  rsh_until: { zh: "{d}之前有效", en: "Valid until {d}" },
  rsh_snapshot: {
    zh: "分享链接展示当前快照；后续修改简历不会影响已发出的链接内容。",
    en: "Share links display a snapshot of the current version; later edits do not change existing links.",
  },
  rsh_kill: { zh: "让链接立刻失效", en: "Revoke it now" },
  rsh_kill_t: { zh: "让这个链接立刻失效？", en: "Revoke this link now?" },
  rsh_kill_b: {
    zh: "已经发出去的二维码会立刻失效，云端保存的这份副本也会一并删除。如需再次分享，需要生成新的链接。",
    en: "The QR code you already sent stops working right away, and the stored copy is deleted. Sending again means a new link.",
  },
  rsh_kill_go: { zh: "立刻失效", en: "Revoke" },
  rsh_killed: { zh: "该链接已经失效", en: "That link has been revoked" },
  rsh_err_empty: { zh: "这份简历尚无内容，请先填写再生成链接", en: "This resume is empty — add some content first" },
  rsh_err_login: { zh: "生成链接要先登录", en: "Log in to make a link" },
  rsh_err_big: {
    zh: "这份简历太大，无法生成分享页。请换一张更小的照片，或减少页数后重试",
    en: "This copy is too large to share. Use a smaller photo, or fewer pages.",
  },
  rsh_err_limit: {
    zh: "有效的分享链接过多，请先让几个旧链接失效",
    en: "Too many active links — revoke a few old ones first",
  },
  rsh_err_net: { zh: "无法连接服务器，请检查网络后重试", en: "Can't reach the server — check your connection" },
  rsh_err_server: { zh: "服务器暂时无法保存这份副本，请稍后重试", en: "The server couldn't store this copy — try again shortly" },
  rsh_err_kill: {
    zh: "未能让链接失效，它可能仍然有效。请稍后重试",
    en: "Couldn't revoke it — the link may still be live. Try again shortly.",
  },
  rsh_kill_again: { zh: "重新让链接失效", en: "Try revoking again" },
  tool_read_role: { zh: "查阅了岗位地图中的「{name}」", en: "Looked up “{name}” in the role atlas" },
  tool_tailor: { zh: "按「{name}」定制了一份简历", en: "Tailored your resume for “{name}”" },
  tool_extract_stories: { zh: "从简历中提取了经历", en: "Pulled stories from your resume" },
  tool_add_story: { zh: "新增了经历「{name}」", en: "Filed the story “{name}”" },
  attach_added: { zh: "已添加附件 {name}", en: "Attached {name}" },
  attach_remove: { zh: "移除", en: "Remove" },
  attach_not_text: {
    zh: "{name} 中读不出文字。支持 PDF、Word（.docx）和文本文件，也可以直接把内容粘贴到输入框。",
    en: "Can't read text from {name}. PDF, Word (.docx) and text files work — or paste the content",
  },
  attach_reading: { zh: "正在读取 {name}", en: "Reading {name}" },
  attach_preview: { zh: "查看图片：{name}", en: "Preview image: {name}" },
  attach_empty: {
    zh: "{name} 中没有可提取的文字，可能是扫描件。请直接把内容粘贴到输入框。",
    en: "No selectable text in {name} — probably a scan. Paste the content instead",
  },
  attach_too_big: {
    zh: "{name} 超出解析上限（{mb} MB / {pages} 页）。请仅导出简历页面，或直接粘贴正文。",
    en: "{name} exceeds the parsing limit ({mb} MB / {pages} pages). Export only the resume pages or paste the text directly.",
  },
  attach_too_slow: {
    zh: "{name} 解析超过 {secs} 秒已中止，请直接粘贴正文内容。",
    en: "Parsing {name} exceeded {secs} seconds and was stopped. Paste the text directly instead.",
  },
  // notifications
  /* 通知按工作区里真有的事情算（见 lib/notifications.ts）。原来这里是三条写死的
     通知，链接指向两条示例机会——铃铛上永远亮着红点，点开永远是那三条。 */
  notif_sync_failed: { zh: "云同步失败", en: "Cloud sync failed" },
  // account menu
  account_label: { zh: "账号", en: "Account" },
  account_name: { zh: "昵称", en: "Display name" },
  account_name_edit: { zh: "编辑昵称", en: "Edit name" },
  account_name_hint: {
    zh: "用于账号入口，不影响求职资料中的姓名。",
    en: "Used for your account identity. It does not change the name in your job-search profile.",
  },
  account_name_saving: { zh: "保存中", en: "Saving" },
  account_name_saved: { zh: "账号昵称已更新", en: "Account name updated" },
  account_name_save_error: {
    zh: "昵称保存失败，请检查网络后重试。",
    en: "We couldn't save your account name. Check your connection and try again.",
  },
  community_open: { zh: "社群", en: "Community" },
  community_qq: { zh: "QQ群", en: "QQ group" },
  community_wechat: { zh: "微信群", en: "WeChat group" },
  community_qq_qr: { zh: "Greenroom QQ群二维码", en: "Greenroom QQ group QR code" },
  community_wechat_qr: { zh: "Greenroom 微信群二维码", en: "Greenroom WeChat group QR code" },
  community_scan_qq: { zh: "使用 QQ 扫码加入群聊", en: "Scan with QQ to join the group" },
  community_scan_wechat: { zh: "使用微信扫码加入群聊", en: "Scan with WeChat to join the group" },
  community_group_number: { zh: "群号 {number}", en: "Group ID {number}" },
  community_wechat_validity: { zh: "有效期：2026 年 9 月 23 日前", en: "QR code valid before September 23, 2026" },
  community_save_qr: { zh: "保存二维码", en: "Save QR code" },
  community_expired: { zh: "此微信群二维码已过期，请通过 QQ群或 Discord 联系我们。", en: "This WeChat QR code has expired. Please contact us via QQ or Discord." },
  community_image_failed: { zh: "二维码加载失败，请关闭后重试。", en: "The QR code could not load. Close this dialog and try again." },
  community_copy_failed: { zh: "复制失败，请手动复制上方群号。", en: "Copy failed. Please copy the group ID above manually." },
  menu_settings: { zh: "设置", en: "Settings" },
  menu_signout: { zh: "退出登录", en: "Log out" },
  soon: { zh: "即将上线", en: "Coming soon" },
  signed_out: { zh: "已退出登录", en: "Logged out" },
  signed_out_unconfirmed: {
    zh: "本机已退出，但远端会话撤销未确认。请联网后重新登录并修改密码。",
    en: "This device is logged out, but remote revocation was not confirmed. Reconnect, sign in, and change your password.",
  },

  // W2b per-screen actions
  add_role_title: { zh: "新建目标岗位", en: "Add a target role" },
  intake_review_title: { zh: "核对岗位信息", en: "Review role details" },
  intake_source_help: { zh: "提供招聘正文、岗位链接或截图，识别后核对信息，再确认创建。", en: "Add a job description, link, or screenshot. Review the details before creating an opportunity." },
  intake_review_help: { zh: "请核对公司、岗位和正文。确认后才会保存到机会管线。", en: "Check the company, role, and description. The opportunity is saved only after you confirm." },
  intake_manual: { zh: "手动填写", en: "Enter manually" },
  intake_identify: { zh: "识别并核对", en: "Identify and review" },
  intake_confirm: { zh: "确认创建", en: "Confirm and create" },
  intake_confirm_analyze: { zh: "确认创建并分析", en: "Create and analyze" },
  intake_back: { zh: "返回原始材料", en: "Back to source" },
  intake_stop: { zh: "停止识别", en: "Stop reading" },
  intake_cancel_pending: { zh: "已停止显示识别结果，服务端仍在确认取消状态。请稍后查看 Credits 记录。", en: "Reading has stopped locally. The service is still confirming cancellation. Check your credit history shortly." },
  intake_cancel_failed: { zh: "未能确认读图任务已取消，请检查网络后查看 Credits 记录。", en: "Image-reading cancellation could not be confirmed. Check your connection and credit history." },
  intake_recognized: { zh: "已识别，待确认", en: "Identified, awaiting confirmation" },
  intake_reading_image: { zh: "正在读取截图中的文字……", en: "Reading text from the screenshot…" },
  intake_reading_link: { zh: "正在读取岗位页面……", en: "Reading the job page…" },
  intake_extracting: { zh: "正在识别公司与岗位……", en: "Identifying the company and role…" },
  intake_image: { zh: "岗位截图", en: "Screenshot" },
  intake_image_help: { zh: "支持 PNG、JPEG、WebP 和 GIF，单张不超过 6 MB。原图仅用于本次识别。", en: "PNG, JPEG, WebP, or GIF, up to 6 MB. The original image is used only for this reading." },
  intake_image_paste: { zh: "可以选择图片，也可以直接粘贴截图。", en: "Choose an image or paste a screenshot here." },
  intake_image_preview: { zh: "待识别的岗位截图", en: "Job screenshot ready to read" },
  intake_image_type: { zh: "请选择 PNG、JPEG、WebP 或 GIF 图片。", en: "Choose a PNG, JPEG, WebP, or GIF image." },
  intake_image_size: { zh: "图片超过 6 MB，请选择更小的图片。", en: "The image exceeds 6 MB. Choose a smaller image." },
  intake_image_failed: { zh: "无法打开这张图片，请重新选择。", en: "This image could not be opened. Choose it again." },
  intake_short_body: { zh: "正文少于 40 字时可以先保存，补充完整后再分析。", en: "You can save a description under 40 characters and add more detail before analyzing." },
  intake_duplicate: { zh: "机会管线中已有相同岗位，请打开已有机会核对。", en: "This role already exists in your pipeline. Open the existing opportunity to review it." },
  intake_open_existing: { zh: "打开已有机会", en: "Open existing opportunity" },
  intake_url_invalid: { zh: "岗位链接无效，请返回原始材料重新输入。", en: "The job link is invalid. Go back and enter it again." },
  add_role_company: { zh: "公司", en: "Company" },
  add_role_role: { zh: "岗位", en: "Role" },
  add_role_jd: { zh: "职位描述", en: "Job description" },
  opp_added: { zh: "已加进机会管线", en: "Added to your pipeline" },
  opp_added_by_you: { zh: "自己添加", en: "Added by you" },
  opp_needs_parse: { zh: "尚未解析招聘信息", en: "Posting not read yet" },
  /* 还没解析时，作战室每一处空着的地方都指向同一件事 */
  room_unparsed_t: { zh: "先解析这条招聘信息", en: "Read this posting first" },
  /* 这一句不许再写「并生成公司调研和预测题」：那两块 2026-08-21 起不在解析里出了，
     写在这儿就是承诺了一件不会发生的事，人跑完解析去翻那两栏会以为坏了。 */
  room_unparsed_sub: {
    zh: "抽取岗位要求，逐条对照你的简历。这条机会上的其余功能都要等它完成。",
    en: "Pulls out the requirements and checks them against your resume. Everything else here waits on it.",
  },
  room_parse_now: { zh: "解析", en: "Read it" },
  room_parsing: { zh: "解析中", en: "Reading" },
  /* 正在跑的时候，空态说的是「在跑」，不是再摆一颗按钮请他点第二遍 */
  room_parsing_h: { zh: "正在解析这条招聘信息", en: "Reading this posting" },
  room_parsing_sub: {
    zh: "抽岗位要求、逐条比简历。跑完这一屏就有内容了，这期间你可以去做别的。",
    en: "Pulling out the requirements and checking them against your resume. You can go do something else while it runs.",
  },
  room_jd_reading_h: { zh: "正在从岗位原页读取招聘信息", en: "Reading the original job page" },
  room_jd_reading_sub: {
    zh: "普通抓取没有读到动态页面，正在改用浏览器助手读取已渲染的正文。",
    en: "The public fetch missed this dynamic page, so the browser helper is reading the rendered posting instead.",
  },
  /* 解析过了、这两块还没出时说的话。和上面那组是两回事：那边是招聘信息还没读过。 */
  room_prep_now: { zh: "出题", en: "Draft them" },
  room_prepping: { zh: "生成中", en: "Working" },
  room_prep_h: { zh: "正在出预测题和调研", en: "Drafting questions and research" },
  room_prep_sub: {
    zh: "对着岗位要求和你的经历出题，顺带列出投之前该弄清楚的事。跑完两栏都有内容。",
    en: "Working from the requirements and your background, plus what to check before you apply. Both tabs fill in when it finishes.",
  },
  /* 还没解析时那个圆环里的数不是契合度，是找岗位阶段的粗筛分。如实说 */
  room_fit_rough: { zh: "初筛", en: "Prescreen" },
  room_fit_rough_hint: {
    zh: "找岗位时的粗筛分，还没有比过你的简历。解析之后会按逐条对照重算。",
    en: "A rough score from the job search — your resume hasn't been compared yet. Reading the posting recalculates it.",
  },

  /* ---- 按钮发起的长活，落成对话里的一轮 ----
     标题是那一轮的正文，步骤名是它下面那棵树上的一行。写成他会说出口的话。 */
  run_parse_title: { zh: "解析 {who}", en: "Reading {who}" },
  run_parse_s1: { zh: "抽取岗位要求", en: "Pulling requirements" },
  run_parse_s2: { zh: "逐条比对简历", en: "Checking against your resume" },
  run_parse_done: {
    zh: "匹配度 {fit}，要求 {n} 条，缺口 {gap} 条",
    en: "Fit {fit}, {n} requirements, {gap} gaps",
  },
  tool_prep: { zh: "为 {name} 出预测题和调研", en: "Drafting questions and research for {name}" },
  tool_prep_done: { zh: "{q} 道题、{r} 条调研", en: "{q} questions, {r} research notes" },
  run_prep_title: { zh: "为 {who} 出预测题和调研", en: "Drafting questions and research for {who}" },
  run_prep_s1: { zh: "对着岗位要求和你的经历出题", en: "Working from the requirements and your background" },
  run_prep_done: { zh: "出了 {q} 道预测题、{r} 条调研", en: "{q} likely questions, {r} research notes" },
  run_tr_s1: { zh: "翻译全文", en: "Translating the whole thing" },
  run_tailor_title: { zh: "按 {who} 定制简历", en: "Tailoring your resume for {who}" },
  run_tailor_s1: { zh: "对照岗位要求逐条修改", en: "Reworking against the requirements" },
  run_tailor_done: { zh: "给出 {n} 条修改建议", en: "{n} suggested edits" },
  run_extract_s1: { zh: "读取简历并拆分为多条经历", en: "Reading and splitting into entries" },
  run_fit_title: { zh: "比对 {who}", en: "Checking against {who}" },
  run_fit_s1: { zh: "逐条对照要求", en: "Matching requirement by requirement" },
  run_fit_done: { zh: "匹配度 {n}", en: "Fit {n}" },
  run_fit_done_nil: { zh: "材料不足，无法评估匹配度", en: "Not enough material to score" },
  run_apply_title: { zh: "代填 {who} 的申请表", en: "Filling the form for {who}" },
  run_apply_done: { zh: "{m} 项中已填写 {n} 项，请核对", en: "Filled {n} of {m} — ready for you to check" },
  room_no_jd_t: { zh: "这条机会没有招聘信息原文", en: "No posting text on this one" },
  room_no_jd_sub: {
    zh: "请在「招聘信息」页签粘贴招聘页面正文，才能判断岗位要求与匹配度。",
    en: "Paste the job-page text in the Posting tab so the requirements and fit can be worked out.",
  },
  no_fit: { zh: "还没有逐条对照", en: "No requirement breakdown yet" },
  no_rounds_sub: {
    zh: "面完一场，把过程记下来，或做一次模拟面试，复盘就会出现在这里。",
    en: "After a real round — or a mock — the debrief lands here.",
  },
  /* 换账号或换设备之后，这个账号的东西还在从云端取回来的那一刻。
     不写「加载中」三个字了事：屏幕这时是空的，人最想知道的是自己的资料还在不在。 */
  auth_legacy_migration_confirm: {
    zh: "检测到无法确认归属的旧资料。继续登录会在此设备保留恢复副本，并载入当前账号的云端资料，不会自动合并旧资料。",
    en: "We found old data whose owner cannot be verified. Continuing will keep a recovery copy on this device and load this account's cloud data without merging the old data.",
  },
  hydrate_h: { zh: "正在载入你的工作区", en: "Loading your workspace" },
  hydrate_sub: {
    zh: "正在同步当前账号保存的简历、机会与面试资料。",
    en: "Syncing the resume, opportunities, and interview materials saved to this account.",
  },
  hydrate_privacy: {
    zh: "账号数据相互隔离。同步期间，不会显示上一账号的任何内容。",
    en: "Account data stays isolated. Content from the previous account remains hidden during sync.",
  },
  hydrate_progress: { zh: "云端同步中", en: "Cloud sync in progress" },
  just_now: { zh: "刚刚", en: "just now" },
  no_questions: { zh: "还没有预测面试题", en: "No predicted questions yet" },
  no_questions_sub: {
    zh: "这场面试大概率会问什么，和调研一起出，一次生成两栏都有。",
    en: "What this interview will likely ask. Drafted together with the research — one run fills both tabs.",
  },
  cancel: { zh: "取消", en: "Cancel" },
  room_archive: { zh: "归档机会", en: "Archive opportunity" },
  room_copylink: { zh: "复制链接", en: "Copy link" },
  archived: { zh: "已归档，收进「已关闭」", en: "Archived — moved to Closed" },
  unarchive: { zh: "取消归档", en: "Unarchive" },
  copied_link: { zh: "链接已复制", en: "Link copied" },
  copy_failed: { zh: "浏览器阻止了剪贴板访问，请手动复制地址栏里的链接", en: "Clipboard access was blocked — copy the link from the address bar" },
  draft_run: { zh: "起草面试逐字稿", en: "Draft the interview script" },
  second_device_hint: {
    zh: "第二屏提词已在新标签页打开。请将标签页移到未共享的显示器。",
    en: "Second-screen prompts opened in a new tab. Move it to a display you're not sharing.",
  },
  second_device_failed: {
    zh: "浏览器阻止了新标签页。请允许此网站打开弹出式窗口后重试。",
    en: "Your browser blocked the new tab. Allow pop-ups for this site and try again.",
  },
  open_word: { zh: "打开", en: "Open" },

  // W12 settings & account
  settings: { zh: "设置", en: "Settings" },
  set_group_account: { zh: "账号与服务", en: "Account & service" },
  set_group_preferences: { zh: "使用偏好", en: "Preferences" },
  set_group_privacy: { zh: "隐私与支持", en: "Privacy & support" },
  set_account: { zh: "账号与同步", en: "Account & sync" },
  set_account_desc: { zh: "登录状态、云端同步与账号安全", en: "Sign-in, cloud sync and account security" },
  set_account_desc_signed_out: {
    zh: "登录状态已失效，请重新登录",
    en: "Your session has expired. Log in again.",
  },
  set_profile: { zh: "求职资料", en: "Job-search profile" },
  set_profile_desc: { zh: "用于简历、面试与材料生成的姓名和目标职位", en: "Name and target role used in resumes, interviews and generated materials" },
  set_appearance: { zh: "外观与语言", en: "Appearance & language" },
  set_appearance_desc: { zh: "主题、界面语言与头像风格", en: "Theme, interface language and avatar styles" },
  set_assistant: { zh: "助手回答方式", en: "Assistant responses" },
  set_assistant_desc: { zh: "工作过程与生成结果的显示方式", en: "How steps and generated responses are displayed" },
  set_assistant_lede: {
    zh: "调整助手在界面中显示工作过程和回答的方式，不会改变回答所使用的资料。",
    en: "Choose how the assistant presents its work and responses. These options do not change the information used to answer.",
  },
  set_plan: { zh: "订阅与 Credits", en: "Plan & credits" },
  set_plan_desc: { zh: "查看方案、Credits 余额与使用记录", en: "Review plans, available credits and usage history" },
  set_privacy: { zh: "隐私与数据", en: "Privacy & data" },
  set_privacy_desc: { zh: "导出、清理与法律文件", en: "Export, clear and review legal documents" },
  set_shortcuts: { zh: "快捷键", en: "Shortcuts" },
  set_shortcuts_desc: { zh: "桌面端键盘操作", en: "Desktop keyboard controls" },
  set_about: { zh: "关于", en: "About" },
  set_about_desc: { zh: "版本、开源项目与联系方式", en: "Version, open-source project and contact details" },
  account_security: { zh: "账号安全", en: "Account security" },
  mfa_title: { zh: "两步验证", en: "Two-step verification" },
  mfa_hint_off: {
    zh: "未启用。设置后，登录时还需输入验证器应用生成的验证码。",
    en: "Not enabled. Once set up, signing in also requires a code from your authenticator app.",
  },
  mfa_hint_on: {
    zh: "已启用。登录时需要输入验证器应用生成的验证码。",
    en: "Enabled. A code from your authenticator app is required when signing in.",
  },
  mfa_add: { zh: "设置验证器应用", en: "Set up authenticator app" },
  mfa_adding: { zh: "正在准备…", en: "Preparing…" },
  mfa_loading: { zh: "正在加载安全设置…", en: "Loading security settings…" },
  mfa_load_error: { zh: "暂时无法加载安全设置，请重试。", en: "Security settings couldn't be loaded. Try again." },
  mfa_retry: { zh: "重试", en: "Retry" },
  mfa_scan_h: { zh: "扫描二维码", en: "Scan the QR code" },
  mfa_scan_b: {
    zh: "使用验证器应用扫描，再输入应用中显示的验证码。",
    en: "Scan with your authenticator app, then enter the code shown in the app.",
  },
  mfa_qr_alt: { zh: "用于设置两步验证的二维码", en: "QR code for setting up two-step verification" },
  mfa_manual: { zh: "无法扫描？使用设置密钥", en: "Can't scan? Use a setup key" },
  mfa_copy: { zh: "复制设置密钥", en: "Copy setup key" },
  mfa_copied: { zh: "设置密钥已复制", en: "Setup key copied" },
  mfa_copy_error: { zh: "无法复制设置密钥。请手动选择并复制。", en: "Couldn't copy the setup key. Select and copy it manually." },
  mfa_code: { zh: "验证码", en: "Verification code" },
  mfa_code_hint: { zh: "输入验证器应用当前显示的验证码。", en: "Enter the current code from your authenticator app." },
  mfa_enable: { zh: "启用两步验证", en: "Enable two-step verification" },
  mfa_enabling: { zh: "正在验证…", en: "Verifying…" },
  mfa_enabled: { zh: "两步验证已启用", en: "Two-step verification enabled" },
  mfa_cancel: { zh: "取消", en: "Cancel" },
  mfa_factor_default: { zh: "验证器应用", en: "Authenticator app" },
  mfa_added_on: { zh: "设置于 {date}", en: "Set up on {date}" },
  mfa_remove: { zh: "移除", en: "Remove" },
  mfa_remove_title: { zh: "移除验证器应用？", en: "Remove authenticator app?" },
  mfa_remove_body: {
    zh: "移除“{name}”后，将无法再使用它进行两步验证。如果这是最后一个验证器应用，两步验证将关闭。",
    en: "After you remove “{name}”, it can no longer be used for two-step verification. Removing your last authenticator app will turn off two-step verification.",
  },
  mfa_removed: { zh: "验证器应用已移除", en: "Authenticator app removed" },
  mfa_error_code: { zh: "请输入验证器应用中的数字验证码", en: "Enter the numeric code from your authenticator app" },
  mfa_error_verify: {
    zh: "验证码不正确或已失效。请输入验证器应用当前显示的验证码。",
    en: "That code is incorrect or has expired. Enter the current code from your authenticator app.",
  },
  mfa_error_action: { zh: "操作未完成，请稍后重试。", en: "The action couldn't be completed. Try again shortly." },
  mfa_hint_pending: { zh: "设置尚未完成。验证下方验证码后，两步验证才会启用。", en: "Setup is incomplete. Verify the code below to enable two-step verification." },
  mfa_hint_unknown: { zh: "确认安全设置后，即可管理验证器应用。", en: "Your authenticator settings will appear once their status is confirmed." },
  mfa_password: { zh: "当前密码", en: "Current password" },
  mfa_password_hint: { zh: "为确认是你本人操作，请输入当前账号的登录密码。", en: "Enter your current account password to confirm this change." },
  mfa_setup_hint: { zh: "准备好验证器应用，继续后扫描二维码并输入验证码。", en: "Have your authenticator app ready, then continue to scan the QR code and enter its code." },
  mfa_continue: { zh: "继续设置", en: "Continue setup" },
  mfa_error_password: { zh: "当前密码不正确，请重新输入。", en: "The current password is incorrect. Try again." },
  mfa_error_network: { zh: "无法连接认证服务，请检查网络后重试。", en: "Couldn't reach the authentication service. Check your connection and try again." },
  mfa_error_session: { zh: "请重新登录后再管理两步验证。", en: "Sign in again to manage two-step verification." },
  mfa_error_forbidden: { zh: "当前无法更改安全设置，请重新登录并完成身份验证。", en: "Security settings cannot be changed. Sign in again and complete verification." },
  mfa_error_rate_limit: { zh: "尝试次数过多，请稍后再试。", en: "Too many attempts. Try again later." },
  mfa_error_already_enabled: { zh: "已设置验证器应用，请关闭此窗口并刷新安全设置。", en: "An authenticator is already set up. Close this dialog and refresh security settings." },
  mfa_refresh: { zh: "刷新安全设置", en: "Refresh security settings" },
  danger_zone: { zh: "危险操作", en: "Danger zone" },
  sign_out: { zh: "退出登录", en: "Log out" },
  sign_out_hint: { zh: "退出当前账号，并清除这台设备上的账号缓存", en: "Log out and clear this account's cached data from this device" },
  delete_cloud: { zh: "删除云端工作区", en: "Delete cloud workspace" },
  delete_cloud_hint: {
    zh: "删除云端工作区并退出登录。请先导出所需材料并撤回分享链接；此操作不会注销账号、取消订阅或清除付款记录。",
    en: "Deletes the cloud workspace and logs you out. Export needed materials and revoke share links first. This does not close your account, cancel subscriptions, or erase payment records.",
  },
  confirm_delete: { zh: "再次点击确认删除", en: "Click again to delete" },
  deleted_cloud: { zh: "云端工作区已删除，已退出登录", en: "Cloud workspace deleted; logged out" },
  deleted_cloud_unconfirmed: {
    zh: "云端工作区已删除，本机已退出；远端会话撤销未确认。",
    en: "Cloud workspace was deleted and this device logged out; remote revocation was not confirmed.",
  },
  theme: { zh: "主题", en: "Theme" },
  theme_hint: { zh: "工作台配色", en: "Workspace appearance" },
  set_paper: { zh: "纸面", en: "Paper" },
  /* 原来这句写着「默认暖纸米白」。2026.08.06 默认已经换成冷调，这句一直没改，
     摆在一个明明选中冷调的开关旁边，等于当面告诉用户一件假的事。 */
  set_paper_hint: { zh: "浅色工作台的纸面色调", en: "Paper tone for the light workspace" },
  paper_cool: { zh: "冷调绿纸", en: "Cool green" },
  paper_warm: { zh: "暖纸米白", en: "Warm ivory" },
  theme_system: { zh: "跟随系统", en: "System" },
  theme_light: { zh: "浅色", en: "Light" },
  theme_dark: { zh: "深色", en: "Dark" },
  language: { zh: "语言", en: "Language" },
  avatar_style: { zh: "岗位头像", en: "Role portraits" },
  avatar_style_hint: {
    zh: "岗位地图和搜索结果中使用的头像风格；图像均在本地生成。",
    en: "Portrait style used in the role atlas and search results. Images are generated locally.",
  },
  /* 自己的头像也能用那套开源风格（DiceBear，CC0，本地生成不联网） */
  me_avatar_photo: { zh: "自己的照片", en: "Your photo" },
  me_avatar_roll: { zh: "重新生成", en: "Shuffle" },
  me_photo_pick: { zh: "上传照片", en: "Upload a photo" },
  me_photo_change: { zh: "换一张照片", en: "Replace photo" },
  me_photo_clear: { zh: "删除照片", en: "Remove photo" },
  me_photo_done: { zh: "头像已更新", en: "Avatar updated" },
  me_photo_err_type: { zh: "只支持图片文件", en: "Images only" },
  me_photo_err_decode: { zh: "这张图片无法读取，请换一张", en: "That image could not be read — try another" },
  me_photo_err_too_big: { zh: "这张图片压缩后仍超过 {kb} KB，请换一张", en: "Even resized this is over {kb} KB — try another" },
  me_avatar: { zh: "我的头像", en: "My avatar" },
  me_avatar_hint: {
    zh: "上传自己的照片，或用开源风格生成一个。生成与裁剪都在本地完成，不会联网。",
    en: "Upload a photo, or generate one in an open-source style. Generating and cropping happen locally, with no network.",
  },
  language_hint: { zh: "界面语言", en: "Interface language" },
  pref_show_trace: { zh: "显示 AI 工作过程", en: "Show the AI's steps" },
  pref_show_trace_hint: { zh: "展开每一步的具体操作", en: "Expand what the AI did at each step" },
  memory_title: { zh: "长期记忆", en: "Saved memory" },
  memory_hint: { zh: "只保存你明确要求记住的内容，供新的对话使用。可以在这里修改或删除；不会自动从聊天中提取。", en: "Only information you explicitly ask to remember is saved for future conversations. Edit or delete it here. Nothing is extracted automatically." },
  memory_read: { zh: "查看长期记忆", en: "Read saved memory" },
  memory_edit: { zh: "更新长期记忆", en: "Update saved memory" },
  memory_save: { zh: "保存记忆", en: "Save memory" },
  memory_delete: { zh: "删除全部记忆", en: "Delete all memory" },
  memory_saved: { zh: "记忆已更新", en: "Memory updated" },
  memory_empty: { zh: "还没有保存的记忆。", en: "No saved memory yet." },
  memory_save_failed: { zh: "记忆未能保存，请重试。", en: "Memory could not be saved. Please try again." },
  memory_conflict: { zh: "记忆已在别处更新，请重新读取后再修改。", en: "Memory changed elsewhere. Read it again before editing." },
  memory_request_required: { zh: "需要当前对话中明确的记忆修改请求。", en: "A memory change requires an explicit request in the current conversation." },
  pref_stream: { zh: "流式输出", en: "Streaming" },
  pref_stream_hint: { zh: "逐字显示生成结果", en: "Reveal the text as it is generated" },
  export_data: { zh: "导出工作区数据", en: "Export workspace data" },
  export_data_hint: { zh: "导出当前工作区的简历、机会、经历与准备材料为 JSON，不含助手对话、账号或付款记录。", en: "Export current workspace resumes, opportunities, stories, and preparation materials as JSON. Excludes assistant conversations, account details, and payment records." },

  // 原来写「不影响云端」——这个按钮真会删掉用户自己建的机会，文案得说实话。
  // 也不再提云端备份：登录后开着自动同步，清空这台设备之后云端那一份很可能跟着被
  // 覆盖，承诺「云端还在」是假的。
  clear_cache: { zh: "清空本机数据", en: "Clear local data" },
  clear_cache_hint: {
    zh: "删除这台设备上的机会和改动，恢复为示例内容，且无法撤销。",
    en: "Deletes the opportunities and edits on this device and restores the sample content. This cannot be undone.",
  },
  confirm_clear: { zh: "再次点击确认清空", en: "Click again to clear" },
  cache_cleared: { zh: "已清空，恢复为示例内容", en: "Cleared — sample content restored" },
  sc_palette: { zh: "命令面板", en: "Command palette" },
  sc_sidebar: { zh: "折叠侧栏", en: "Toggle sidebar" },
  sc_ask: { zh: "问 Greenroom", en: "Ask Greenroom" },
  sc_assist: { zh: "生成提词", en: "Prompt me" },
  sc_hide: { zh: "立即隐藏", en: "Hide instantly" },
  sc_opacity_up: { zh: "不透明度 +", en: "Opacity +" },
  sc_opacity_down: { zh: "不透明度 −", en: "Opacity −" },
  sc_second: { zh: "第二设备", en: "Second device" },
  // shortcuts editor
  sc_group_global: { zh: "全局", en: "Global" },
  sc_group_live: { zh: "实时", en: "Live" },
  sc_reset: { zh: "恢复默认", en: "Reset to defaults" },
  sc_recording: { zh: "按下组合键…", en: "Press keys…" },
  sc_need_mod: { zh: "组合键需包含 ⌘ 或 Ctrl", en: "Must include ⌘ or Ctrl" },
  sc_conflict: { zh: "已被「{name}」占用", en: "Already used by {name}" },
  about_tagline: { zh: "从简历到 offer 的 AI 求职作战系统。", en: "The AI command center that gets you from resume to offer." },
  version: { zh: "版本", en: "Version" },
  open_source: { zh: "源码仓库", en: "Source repository" },
  open_source_hint: {
    zh: "采用 AGPL-3.0 + No Anthropic 协议开放源码，可查阅并参与贡献",
    en: "Source-available under AGPL-3.0 + No Anthropic — inspect the code or contribute on GitHub",
  },
  license: { zh: "许可", en: "License" },
  license_note: { zh: "AGPL-3.0 + No Anthropic", en: "AGPL-3.0 + No Anthropic" },
  plan_lede: {
    zh: "先免费体验主要功能，再根据求职安排选择通行证或订阅方案。",
    en: "Try the core features for free, then choose a Pass or a subscription to suit your job search.",
  },
  /* 没登录时这一屏说自己的事。原来借用账号那屏「现在所有内容都存在这台设备…」那一段，
     同一个弹窗里两屏摆同一段话，而且它讲的是数据存哪儿，跟订阅无关。 */
  plan_need_login: {
    zh: "登录后，这里将显示你的 Credits 余额与使用记录。",
    en: "Log in and your balance and activity show up here.",
  },
  /* 「主推」是卖方视角的说法（我们主推它），对着买的人说要写「推荐」 */
  plan_recommended: { zh: "推荐", en: "Recommended" },
  plan_choose: { zh: "选择方案", en: "Choose a plan" },
  plan_selected: { zh: "当前选择", en: "Selected plan" },
  plan_upgrade: { zh: "升级", en: "Upgrade" },
  plan_view_pricing: { zh: "查看完整计价", en: "View full pricing" },
  plan_upgrade_toast: { zh: "支付功能开发中（预览）", en: "Checkout is under development (preview)" },
  /* 订阅页。每一行对照都必须对得上产品真在做的事——多写一行等于多欠一件事 */
  /* 标题用页名，不用宣传句。「找工作这段时间，值多少」是一句反问式的广告词，
     人是带着「多少钱、买到什么」来的，这一句既不回答，也不像正经价目页的抬头。 */
  /* 这一句原来写「实时提词不计费」，而同一页的表里就印着「实时提词，四十五分钟一场
     270 credits」——worker 的 CREDIT_COST 里 live_turn 是 3，它一直是计费的。
     一页之内自己打自己的脸，比不写更糟。现在这句只交代计费方式，具体数目看下面的表。 */
  pl_sub: {
    zh: "使用模型的操作均按次消耗 Credits，具体计价见下表。",
    en: "Anything that calls the model is metered per action. The table below lists what each one costs.",
  },
  /* 原来写「在此期间不限制使用」，事实相反：服务端新账号赠额是 0
     （wrangler.jsonc 里 FREE_GRANT_NEW / FREE_GRANT_MONTH 都是 "0"），余额为 0 时
     每一个用模型的动作都被拒（worker 里 bal <= 0 直接 402）。也就是说注册完什么都做不了，
     而这句话就摆在唯一的行动按钮旁边。 */
  pl_faq: { zh: "常见问题", en: "Questions" },
  /* ── 档位 ───────────────────────────────────────────────────────────────
     价格中英两份不是同一个数：面向海外的那份是美元定价，不是人民币换算。
     两边的 credits 数量一样，只有价格按地区定。 */
  plan_free: { zh: "免费", en: "Free" },
  plan_free_price: { zh: "¥0", en: "$0" },
  /* V1 新账号一次性发放体验 Credits；具体数字必须与 Worker 的 TRIAL_CREDITS / TRIAL_DAYS
     默认值一致，并由商业化卡口校验。 */
  /* 价钱底下这一行说「这笔钱买到多少」。原来只写数字（「1,500，不过期」），
     单位要读的人自己从别处推。带上单位，四档写法一致。 */
  plan_free_per: { zh: "300 Credits，14 天有效", en: "300 credits, valid for 14 days" },
  plan_topup: { zh: "加油包", en: "Top-up" },
  plan_topup_price: { zh: "¥99 起", en: "From $19" },
  plan_topup_per: { zh: "1,000 Credits 起，180 天有效", en: "From 1,000 credits, valid for 180 days" },
  plan_pass: { zh: "校招季通行证", en: "Graduate Recruitment Season Pass" },
  plan_pass_price: { zh: "¥329", en: "$109" },
  plan_pass_per: { zh: "8,500 Credits，90 天有效", en: "8,500 credits, valid for 90 days" },
  plan_month: { zh: "连续包月", en: "Monthly" },
  plan_month_price: { zh: "¥89", en: "$24" },
  plan_month_per: { zh: "每月 1,800 Credits，62 天有效", en: "1,800 credits monthly, valid for 62 days" },

  /* 四张卡的这一句原来是四句大白话（「看它对不对你的路子」「不订阅」「不用你退订」
     「一直在看机会的人」）：口语、断句、还夹着半句名词短语。价目页上这一行的职责是
     「谁该选这一档」，写成完整的书面句。 */
  /* 免费档没有 Credits（服务端赠送为 0），能做的是把随版本带的示例工作台看完，
     不是「完整体验一遍」——那句话读起来像免费试用全部功能。 */

  /* ── 消耗表 ───────────────────────────────────────────────────────────── */
  pl_cost_h: { zh: "每项操作消耗的 Credits", en: "What each action costs" },
  /* 原来这两句是「把每一步的代价摆出来，比让你猜要好」——自我表扬，也不是一句
     交代事实的话。价目页只需要说清数字从哪儿来。 */
  /* 原来写「按实际调用统计，不是估算」，同一张表里就有两行注解写着「估算」：实时提词
     是按一场九十次算的，找岗位是按六十个岗位算的。计价按每次调用走，这里的整场数字
     只能是常见用法的估算。 */
  pl_cost_sub: {
    zh: "按实际调用次数计费。下表列出常见用法下完成各项任务的大致 Credits 消耗。",
    en: "Charges happen per call. Below is roughly what a whole task costs in typical use.",
  },
  cr_unit: { zh: "Credits", en: "credits" },
  /* 品牌单位保留英文单复数：1 Credit，其余数字使用 Credits。 */
  cr_unit_one: { zh: "Credit", en: "credit" },
  cr_unit_from: { zh: "Credits 起", en: "credits and up" },
  cr_free: { zh: "免费", en: "Free" },
  cr_a_chat: { zh: "对话一轮", en: "One chat turn" },
  cr_a_chat_tools: { zh: "对话一轮，含工具调用", en: "One chat turn that calls tools" },
  cr_a_resume_vision: { zh: "识别扫描版简历", en: "Read a scanned resume" },
  cr_a_resume_vision_n: {
    zh: "按页数分为一至两批识别",
    en: "one or two batches depending on page count",
  },
  cr_a_diagnose: { zh: "简历诊断", en: "Resume check" },
  /* 「从简历提取经历卡片」是真扣费的（stories，5 分），原来它和不花钱的简历诊断
     共用一个标签，于是流水里会出现「简历诊断 −5」——而价目表上写着简历诊断免费。 */
  cr_a_stories: { zh: "从简历提取经历", en: "Extract stories from a resume" },
  cr_a_translate: { zh: "整份中英互译", en: "Translate a whole resume" },
  cr_a_setup: { zh: "新建机会或重新评估", en: "Build or re-assess an opportunity" },
  cr_a_prep: { zh: "生成预测题与调研清单", en: "Draft likely questions and a research list" },
  cr_a_apply: { zh: "代填一份申请表", en: "Fill in one application form" },
  cr_a_tailor: { zh: "按岗位定制一份简历", en: "Tailor a resume to one role" },
  cr_a_search: { zh: "搜索并评估一轮岗位", en: "Search for roles" },
  cr_a_mock: { zh: "模拟面试一场，含复盘", en: "One mock interview with the report" },
  cr_a_live: { zh: "实时提词，四十五分钟一场", en: "Live prompting, a 45-minute interview" },
  /* 这一句在动作名底下自己成一行，所以不能以「起」开头——「起」跟着数字走，
     写在 cr_unit_from 里 */
  cr_a_from: { zh: "调用的工具越多，消耗越高", en: "rises with the number of tool calls" },
  cr_a_apply_n: { zh: "普通表格约四轮往返，长表更多", en: "about four passes for a typical form, more for long ones" },
  cr_a_search_n: { zh: "生成一次检索式，再分批评估约六十个岗位", en: "one search plan, then about sixty postings scored in batches" },
  cr_a_mock_n: { zh: "五道题目与一份复盘", en: "five questions and one debrief" },
  cr_a_live_n: {
    zh: "按每次提词 3 Credits、聆听转写每分钟 4 Credits 估算",
    en: "estimated at 3 credits per prompt plus 4 credits per minute of transcription",
  },
  cr_a_listen: { zh: "实时聆听转写", en: "Live transcription" },

  pl_q_fail: { zh: "执行失败也会消耗 Credits 吗？", en: "Do failed runs cost credits?" },
  pl_q_fail_a: {
    zh: "只有操作形成可用结果时才会结算 Credits。失败、取消或没有形成可用结果的操作不计费；同一操作因网络重试或刷新重连时会复用原状态，不会重复扣费。",
    en: "Credits are settled only when an operation produces a usable result. Failed or canceled operations, and operations with no usable result, are not charged. Network retries or refresh recovery for the same operation reuse its existing state and are not charged twice.",
  },
  pl_q_refund: { zh: "校招季通行证到期后会怎样？", en: "What happens when the Graduate Recruitment Season Pass expires?" },
  pl_q_refund_a: {
    zh: "有效期自购买之日起为 90 天。到期后，通行证权益与未使用的 Credits 同时失效；一次购买，不自动续费。",
    en: "The pass is valid for 90 days from purchase. Access and any unused Credits expire at the end of that period. It is a one-time purchase and does not renew.",
  },

  /* 打不开的时候标题也得跟着改。写着「正在打开结算」、底下一句「这个地址缺少结算
     信息」，是同一屏上两句相反的话——开通页刚修掉的就是这个毛病。 */

  /* ── 开通页 ───────────────────────────────────────────────────────────── */
  act_h: { zh: "开通", en: "Activation" },
  act_sub_auto: {
    zh: "支付完成后，Credits 将自动发放至购买时登录的账号。你可以在此查看订单状态与退款进度。",
    en: "After payment, credits are issued to the account used at checkout. You can review order status and refund progress here.",
  },
  act_need_login: { zh: "请登录购买时使用的账号，查看订单与权益。", en: "Sign in to the account used at checkout to view your orders and access." },
  act_login_go: { zh: "前往登录", en: "Log in" },
  act_paid_back: {
    zh: "尚未取得本次订单的确认信息。请登录购买时使用的账号查看订单；如仍无法确认，请联系支持。",
    en: "Confirmation for this order is not available yet. Sign in to the account used at checkout to review your orders, or contact support if you still cannot confirm it.",
  },
  act_no_channel: {
    zh: "支付渠道尚未开放，当前暂不支持订单开通。",
    en: "Payments are not open yet, so order activation is currently unavailable.",
  },
  act_mine_h: { zh: "我的订单", en: "Your orders" },
  /* 订阅要能退。Creem 的门户没有公开登录页，链接由服务端换，所以这是一颗按钮而不是
     一条链接。只有名下有 Creem 订单的人才看得到它。 */
  act_portal_err: {
    zh: "客户门户暂时打不开，请稍后重试。如仍不可用，请写信至 privacy@ungetsu.net。",
    en: "The customer portal could not be opened. Please try again shortly, or write to privacy@ungetsu.net.",
  },

  /* ── 余额与流水 ───────────────────────────────────────────────────────── */
  cr_low: { zh: "Credits 即将用尽", en: "Running low on credits" },
  cr_low_body: {
    zh: "当前剩余 {n} Credits。定制一份简历约需 25 Credits，完成一场模拟面试约需 60 Credits。",
    en: "{n} left. Tailoring a resume is 25; one mock interview is 60.",
  },
  cr_out: { zh: "Credits 已用尽", en: "Out of credits" },
  /* 原来这条把「填一个自己的模型密钥」当成用完之后的出路——那条路已经没有了。 */
  /* 这里不写「支付还没开放」：渠道通没通由服务端配置说（/api/pay/config），订阅页
     会按当时的实情显示——通了是买按钮，没通是「请联系我们」那句。状态写死在这条
     提示里，渠道一通它就变成假话，而它出现的时机正是人被拦住、最看字面的时候。 */
  /* 这句话正是在动作被拒时显示的（402 → no-credits），原来却写着「不会真把你拦在外面」。
     人刚被拦住，界面说没拦——只会让人以为是产品坏了。 */
  cr_out_body: {
    zh: "Credits 余额不足，这一步没有执行。请前往价格页补充 Credits。",
    en: "Not enough credits, so this step did not run. Top up on the pricing page.",
  },
  cr_ledger_empty: { zh: "还没有记录。", en: "Nothing yet." },
  cr_grant: { zh: "赠送", en: "Granted" },

  // landing mocks — literal-string keys used inside marketing mock panels
  "Script / Q4 eval": { zh: "逐字稿 / Q4 评测", en: "Script / Q4 eval" },
  "R2 eval-design case still unprepped": {
    zh: "R2 的 eval 设计 case 还没备好",
    en: "R2 eval-design case still unprepped",
  },
  "Parse JD → requirements": { zh: "解析 JD → 要求", en: "Parse JD → requirements" },
  "Research Databricks, 12 sources": { zh: "调研腾讯，12 个来源", en: "Research Databricks, 12 sources" },
  "Predict R2 questions": { zh: "预测 R2 考题", en: "Predict R2 questions" },
  "Draft eval-case script": { zh: "起草 eval case 逐字稿", en: "Draft eval-case script" },

  /* ── 贴职位描述生成 ────────────────────────────────────────────────────── */
  gen_tab_paste: { zh: "粘贴职位描述", en: "Paste job description" },
  gen_tab_link: { zh: "岗位链接", en: "Job link" },
  gen_jd_ph: {
    zh: "粘贴完整的职位描述，包括岗位职责、任职要求和公司介绍",
    en: "Paste the complete job description, including responsibilities, requirements, and company information",
  },
  /* 「新建机会」里那条浏览器助手队列。文案要说清两件事：东西已经在了、点一下就建。
     不写「N 个页面」而写「N 个岗位页」——用户收的时候心里想的是岗位，不是页面。 */
  ext_queue_n: {
    zh: "浏览器扩展已保存 {n} 个岗位页面",
    en: "The browser extension saved {n} job page(s)",
  },
  ext_queue_do: { zh: "创建机会", en: "Add them" },
  ext_queue_doing: { zh: "正在创建", en: "Adding…" },
  ext_queue_started: {
    zh: "已开始处理 {n} 个岗位。进度显示在右侧的运行卡片上。",
    en: "Working on {n} job(s) — progress is on the run card",
  },
  ext_queue_none: {
    zh: "保存的页面中没有招聘信息。请到「更新进度」查看。",
    en: "None of the saved pages had a job posting — try “Update progress” instead",
  },
  gen_link_ph: { zh: "岗位页面链接", en: "Link to the job page" },
  gen_link_fetch: { zh: "读取职位信息", en: "Read job details" },
  gen_link_ok: { zh: "已读取职位描述，请确认公司和岗位信息。", en: "Job description loaded. Confirm the company and role details." },
  gen_link_unknown: {
    zh: "暂时无法读取该页面。请复制职位描述，然后切换至「粘贴职位描述」。",
    en: "This page cannot be read right now. Copy the job description and switch to “Paste job description”.",
  },
  gen_link_failed: { zh: "未能读取职位页面，请改为粘贴职位描述。", en: "The job page could not be read. Paste the job description instead." },
  gen_notes: { zh: "补充信息（可选）", en: "Additional context (optional)" },
  gen_notes_ph: { zh: "内推联系人、团队信息、求职动机等", en: "Referral contact, team information, motivation, and other context" },
  gen_done: { zh: "解析完成", en: "Analysis complete" },
  gen_started: { zh: "机会已创建，正在后台解析；你可以继续处理其他内容。", en: "Opportunity created and parsing in the background. You can keep working elsewhere." },
  gen_identity_required: { zh: "请先确认公司和岗位名称，再创建机会。", en: "Confirm both the company and role before creating the opportunity." },
  gen_no_key: {
    zh: "智能解析暂不可用。你可以先创建岗位，稍后再试。",
    en: "Smart analysis is temporarily unavailable. Add the role now and try the analysis again later.",
  },
  /* 多个功能共用的登录提示只描述用户需要完成的动作；具体任务由页面说明。 */
  feat_no_key: {
    zh: "登录后可使用此功能。",
    en: "Log in to use this feature.",
  },
  go_settings: { zh: "去设置", en: "Open settings" },
  sample_tag: { zh: "示例", en: "Sample" },
  profile_section: { zh: "求职资料", en: "Job-search profile" },
  profile_scope_hint: {
    zh: "姓名和目标职位仅用于简历、面试与材料生成，不会作为登录账号名称。",
    en: "Your name and target role are used only in resumes, interviews, and generated materials. They are not used as your account name.",
  },
  profile_name: { zh: "姓名", en: "Name" },
  profile_name_empty: { zh: "尚未填写姓名", en: "Name not added" },
  profile_use_name: { zh: "使用姓名「{name}」", en: "Use “{name}” in my materials" },
  studio_back_opportunity: { zh: "返回机会", en: "Back to opportunity" },
  profile_title: { zh: "目标职位", en: "Target role" },
  profile_title_empty: { zh: "尚未填写目标职位", en: "Target role not added" },
  profile_saved: { zh: "求职资料已更新", en: "Job-search profile updated" },
  inbox_none_sub: {
    zh: "已确认或已忽略的邮件不再显示。如需重新查看，请放宽时间范围。",
    en: "Emails you've already confirmed or skipped won't come back. Widen the range to look again.",
  },
  disc_saved_at: { zh: "更新于 {t}", en: "Updated {t}" },

  /* 作战室里的岗位地图那一块：这个岗位在行业里处在哪一环、上下游是谁、面试考什么 */
  atlas_link_h: { zh: "岗位在行业流程中的位置", en: "Role position in the industry workflow" },
  atlas_link_ask: {
    zh: "请选择与当前机会对应的岗位。关联后可查看该岗位的上下游协作关系与面试重点。",
    en: "Select the role that corresponds to this opportunity. Linking it reveals upstream and downstream relationships and interview focus.",
  },
  atlas_link_none: {
    zh: "岗位目录中未找到与当前职位名称匹配的结果。请在岗位地图中选择，或暂不关联。",
    en: "No role in the directory matches this title. Select one in the Role Atlas, or continue without linking.",
  },
  atlas_link_browse: { zh: "前往岗位地图", en: "Open Role Atlas" },
  atlas_link_change: { zh: "重新选择", en: "Select another role" },
  atlas_has_intel: { zh: "已整理面试重点", en: "Interview guidance available" },
  atlas_from: { zh: "上游", en: "Upstream" },
  atlas_to: { zh: "下游", en: "Downstream" },
  atlas_screens: { zh: "面试重点", en: "Interview focus" },
  atlas_asks: { zh: "这一环节的高频问题", en: "Common questions" },
  atlas_insider: { zh: "专业视角", en: "Professional perspective" },
  atlas_no_intel: {
    zh: "当前环节尚未整理面试重点。你仍可根据上下游协作关系，准备跨职能协作类问题。",
    en: "Interview guidance is not yet available for this stage. Use its upstream and downstream relationships to prepare for cross-functional collaboration questions.",
  },
  /* 英文原来两种说法：这里是 flow map，岗位图谱里内联写的是 operating map，
     中文都是「打开这张运转图」。归拢时统一成 operating map，和上面的运转图标题一致 */
  atlas_open_map: { zh: "打开这张运转图", en: "Open the operating map" },
  atlas_link_for_opp: { zh: "关联当前机会", en: "Link to current opportunity" },
  atlas_link_pick_hint: { zh: "请从搜索结果或岗位目录中选择对应岗位，然后确认关联。", en: "Select the corresponding role from search results or the role directory, then confirm the link." },
  atlas_link_selected: { zh: "已选择：{role}", en: "Selected: {role}" },
  atlas_link_confirm: { zh: "关联并返回机会详情", en: "Link and return to opportunity" },

  /* 材料工作室：针对一条机会改写简历 */
  studio_tailor: { zh: "针对这个岗位定制", en: "Tailor to this job" },
  studio_tailor_thin: { zh: "这一版结果过于单薄，已保留你原来的版本。可以重新生成，或换一种表述再试。", en: "That draft came back too thin, so your version was kept. Try again, or word it differently." },
  studio_tailoring: { zh: "定制中", en: "Tailoring" },
  studio_retailor: { zh: "重新定制", en: "Tailor again" },
  studio_tailor_confirm_title: { zh: "生成岗位版本？", en: "Create a job version?" },
  studio_tailor_confirm_body: {
    zh: "将基于当前简历，为 {company} 的 {role} 创建一份独立岗位版本。生成后可单独编辑，不会修改基础版本。",
    en: "Create a separate job version for {role} at {company} from the current resume. You can edit it independently, and the base version will not change.",
  },
  studio_retailor_confirm_title: { zh: "重新生成岗位建议？", en: "Regenerate job suggestions?" },
  studio_retailor_confirm_body: {
    zh: "将基于当前简历，为 {company} 的 {role} 重新生成岗位建议。当前岗位正文会保留在版本历史中，也不会写回基础版本。",
    en: "Regenerate job suggestions for {role} at {company} from the current resume. The current job-version copy stays in version history and will never be written back to the base version.",
  },
  studio_source_changed_during_generation: {
    zh: "生成期间源简历已更新。当前结果未保存，请按最新内容重新生成。",
    en: "The source resume changed during generation. This result was not saved; generate again from the latest content.",
  },
  studio_tailor_note: {
    zh: "读取这个岗位已经判定的逐条要求，从两方面调整简历：补上缺口，强化已经命中的部分。只重新组织已有的事实，不添加内容，不修改数字。",
    en: "Reads this job's already-judged requirements and reshapes your resume to close gaps and harden the hits. It reorganizes facts you already have: nothing added, no numbers changed.",
  },
  studio_tailor_need_resume: {
    zh: "尚未导入简历，右侧显示的是示例文档。导入之后，定制会在你自己的简历上完成。",
    en: "No resume yet — the document on the right is a sample. Import yours and tailoring works on your own content.",
  },
  studio_tailored: { zh: "已给出 {n} 条建议，请逐条决定是否采纳", en: "{n} suggestions — accept or keep each" },
  studio_tailored_at: { zh: "已定制，{n} 条建议", en: "Tailored — {n} suggestions" },
  studio_cannot_cover: { zh: "简历未覆盖的要求", en: "Requirements your resume can't cover" },
  studio_new_bullet: { zh: "（尚未写进简历）", en: "(not yet a bullet in your resume)" },
  studio_summary_current: { zh: "保留当前摘要", en: "Keep the current summary" },
  route_loading: { zh: "正在加载页面…", en: "Loading page…" },
  studio_draft_cache_failed: { zh: "草稿暂时无法保留，请先保存当前文档再切换。", en: "Couldn't keep a recovery draft. Save this document before switching." },
  studio_no_reqs: {
    zh: "这条机会还没有逐条要求，可能是手动创建的，也可能还没有执行过生成。请回到这条机会执行一次生成。",
    en: "No per-requirement judgment yet: this one was created by hand, or generation hasn't run. Go back to it and generate.",
  },
  exported_file: { zh: "已导出 {name}", en: "Exported {name}" },
  /* 还没有自己的简历时，工作室显示的是示例文档。导出这一份必须自报家门并写进
     文件名——否则他拿到的是抬头写着自己名字、正文却是示例人物自述的稿子，
     里面那些数字不属于他，而这份稿子是要粘进招聘系统的。 */

  /* 添加经历。经历是改写简历、答题、实时提词共同的取材来源 */
  story_import_continue: { zh: "继续核对 {n} 条", en: "Review {n} remaining" },
  story_import_review_title: { zh: "核对经历", en: "Review experiences" },
  story_import_edit_content: { zh: "编辑内容", en: "Edit content" },
  story_import_more: { zh: "更多操作", en: "More actions" },
  story_import_select_new_short: { zh: "选择新增", en: "Select new" },
  story_import_save_count: { zh: "确认保存 {n} 条", en: "Save {n} experiences" },
  story_import_running_title: { zh: "整理经历：{name}", en: "Organize experiences: {name}" },
  story_import_ready: { zh: "已从「{name}」整理出 {n} 条候选，尚未加入经历库。请打开审阅，确认新增或补充。", en: "Prepared {n} candidates from “{name}”. Nothing has been added yet. Review and confirm additions or updates." },
  story_import_pending: { zh: "待核对，尚未入库", en: "Awaiting review; not yet added" },
  story_import_applied: { zh: "已新增 {n} 条、补充 {u} 条、跳过 {s} 条经历。", en: "Added {n}, updated {u}, and skipped {s} experiences." },
  story_import_view: { zh: "查看经历整理结果", en: "Review experiences" },
  story_import_undone: { zh: "本次经历整理已撤销。", en: "This experience import was undone." },
  story_import_background: { zh: "正在读取本次选定的简历。关闭窗口后会继续，结果保留在经历库中。", en: "Reading the selected resume. You can close this window; the result will remain in your experience bank." },
  story_import_background_action: { zh: "关闭，后台继续", en: "Close and continue" },
  story_import_later: { zh: "稍后处理", en: "Review later" },
  story_import_stop: { zh: "停止提取", en: "Stop extraction" },
  story_import_stopped: { zh: "已停止本次提取。你可以重新开始；服务端处理状态可在任务记录中查看。", en: "Extraction was stopped. You can start again; the task record tracks server-side processing." },
  story_import_interrupted: { zh: "上次提取未完成。重试会先核对原任务；若结果无法恢复，将提示你确认是否重新生成。", en: "The previous extraction did not finish. Retry first checks the original operation. If the result cannot be recovered, you can choose whether to generate again." },
  story_import_regenerate: { zh: "选择重新生成", en: "Choose to generate again" },
  story_import_retry: { zh: "恢复提取", en: "Resume extraction" },
  story_import_source: { zh: "来源简历", en: "Source resume" },
  story_import_revision: { zh: "版本 {n}", en: "Revision {n}" },
  story_import_other_source: { zh: "选择其他简历", en: "Choose another resume" },
  story_import_sync_pending: { zh: "改动已写入当前工作区，云端同步尚待确认。", en: "Changes are in this workspace. Cloud sync has not yet been confirmed." },
  story_import_synced: { zh: "改动已同步到你的账户。", en: "Changes are synced to your account." },
  story_import_new: { zh: "再次整理", en: "Organize again" },
  story_import_changed: { zh: "经历库在审阅期间发生了变化。请重新检查相关候选并勾选，未提交任何改动。", en: "The experience bank changed during review. Recheck and select the affected candidates. No changes were applied." },
  story_import_undo_changed: { zh: "相关经历已经被再次修改，不能直接撤销。请打开经历核对，避免覆盖新内容。", en: "These experiences have changed since import. Review them before undoing to avoid overwriting newer work." },
  story_import_confirm: { zh: "确认新增 {n} 条、补充 {u} 条", en: "Confirm {n} additions and {u} updates" },
  story_import_keep: { zh: "保留现有经历", en: "Keep existing experiences" },
  story_import_summary: { zh: "候选分类", en: "Candidate categories" },
  story_import_update: { zh: "可补充", en: "Updates" },
  story_import_existing: { zh: "已存在", en: "Existing" },
  story_import_conflict: { zh: "需核对", en: "Needs review" },
  story_import_select_new: { zh: "选择可确认的新经历", en: "Select verified new entries" },
  story_import_discard: { zh: "清除本次候选", en: "Discard these candidates" },
  story_import_discard_body: { zh: "本次尚未提交的候选将被清除，经历库中的记录不会改变。再次提取会创建新任务。", en: "Unapplied candidates will be discarded. Existing experiences will not change. Extracting again starts a new operation." },
  story_import_rejected: { zh: "有 {n} 条结果结构不完整，未作为可保存候选。请对照源简历检查是否遗漏内容。", en: "{n} malformed results were excluded. Check the source resume for any missing content." },
  story_import_candidates: { zh: "经历候选", en: "Experience candidates" },
  story_import_select: { zh: "选择「{name}」", en: "Select “{name}”" },
  story_import_details: { zh: "核对完整内容", en: "Review complete content" },
  story_import_back: { zh: "返回候选列表", en: "Back to candidates" },
  story_import_review_hint: { zh: "核对将要保存的全部事实与数字。编辑后需要重新选择该候选；补充操作保留已有内容。", en: "Review every fact and metric to be saved. Reselect a candidate after editing. Updates preserve existing content." },
  story_import_existing_detail: { zh: "对照已有经历", en: "Compare with existing experience" },
  story_import_view_source: { zh: "查看本次源简历", en: "View the source snapshot" },
  story_import_verified: { zh: "我已对照来源核对这些内容，确认属于自己的真实经历。", en: "I have checked the source and confirm these are my own factual experiences." },
  story_import_replace_existing: { zh: "确认是同一段经历，以本次内容替换已有事实与指标，保留原记录以便撤销。", en: "This is the same experience. Replace its facts and metrics with this content and keep the previous record for undo." },
  story_import_separate: { zh: "这是独立的另一段经历，不与上面的记录合并。", en: "This is a separate experience, not an update to the record above." },
  story_import_facts_hint: { zh: "每行一条；保留个人贡献、方法与结果，不增加未经确认的数字。", en: "One fact per line. Preserve contribution, method and outcome; do not add unverified metrics." },
  story_import_value: { zh: "数值", en: "Value" },
  story_import_metric: { zh: "指标说明", en: "Metric" },
  story_import_remove_metric: { zh: "移除该指标", en: "Remove metric" },
  story_import_add_metric: { zh: "添加指标", en: "Add metric" },
  story_import_advice: { zh: "表达建议，不作为个人事实", en: "Presentation advice, not personal facts" },
  story_import_gap: { zh: "待补信息", en: "Information to clarify" },
  story_import_review_again: { zh: "继续核对", en: "Continue review" },
  story_import_too_long: { zh: "这份材料超过 64000 字符，请选择一份较短的简历。本次尚未开始提取。", en: "This material exceeds 64,000 characters. Select a shorter resume. Extraction has not started." },
  story_import_cost: { zh: "本次整理预计消耗 {n} Credits；重新打开已有候选不会再次提取。", en: "This extraction is expected to use {n} credits. Reopening existing candidates does not extract again." },
  story_edit: { zh: "编辑经历", en: "Edit experience" },
  story_source_missing: { zh: "尚未关联来源；请核对事实与数字。", en: "No source is linked yet. Check the facts and metrics." },
  story_import_create: { zh: "新增", en: "New" },
  story_from_resume: { zh: "从简历中提取", en: "From my resume" },
  story_write_one: { zh: "手动添加", en: "Write one" },
  story_extract: { zh: "开始提取", en: "Extract" },
  story_extracting: { zh: "正在读取简历", en: "Reading" },
  story_extract_note: {
    zh: "读取你导入的简历，从中提取可以讲述的经历：事实、数字、适合投递的岗位、讲述方式、容易被追问的地方。提取结果先交给你确认，选中的才会进入经历库。",
    en: "Reads your imported resume and pulls out tellable experiences — facts, numbers, what they suit, how to tell them, what gets probed. You review and pick before anything is added.",
  },
  /* 不再写「先去材料工作室」——现在就在这儿导，导完这个对话框还开着，接着抽。 */
  story_none_found: { zh: "没有从这份简历中提取到可讲述的经历。可以手动添加一段。", en: "Nothing tellable came out of that resume. You can write one by hand." },
  story_added: { zh: "已添加 {n} 段经历", en: "Added {n}" },
  story_f_title: { zh: "经历名称", en: "What to call it" },
  story_f_org: { zh: "所属机构", en: "Where" },
  story_f_period: { zh: "时间", en: "When" },
  story_f_facts: { zh: "事实（一行一条）", en: "Facts (one per line)" },

  /* 置顶提词窗（画中画）与第二块屏 */
  pip_pop: { zh: "打开置顶提词窗", en: "Open always-on-top prompter" },
  pip_pop_hint: {
    zh: "在独立置顶窗口中显示提词，可移动到会议窗口旁。",
    en: "Shows prompts in an always-on-top window that you can place beside your meeting.",
  },
  live_sample_note: {
    zh: "登录后可生成基于个人材料的实时提词。",
    en: "Log in to generate live prompts from your materials.",
  },
  cockpit_wait: { zh: "正在等待面试问题。识别完成后将在此生成建议回答。", en: "Waiting for an interview question. A suggested answer will appear here once it is recognized." },
  src_this_role: { zh: "当前面试机会", en: "Current interview" },
  src_no_opp: { zh: "未选择面试机会；回答仅依据当前问题。", en: "No interview selected; answers use only the current question." },
  src_this_jd: { zh: "职位描述", en: "Job description" },
  src_this_jd_note: { zh: "使用当前机会中保存的职位描述原文。", en: "Uses the job description saved with this opportunity." },
  /* 这一栏是他判断「我的哪些材料被送出去了」的唯一地方，所以逐样列清楚，
     一样都不含糊。对应 lib/live-session.ts 的 wsOf。 */
  src_this_resume: { zh: "你的简历", en: "Your resume" },
  src_this_resume_note: { zh: "优先使用该机会的定制简历；如无定制版本，则使用主简历。", en: "Uses the tailored resume for this opportunity, or your master resume if none exists." },
  src_this_stories: { zh: "经历库", en: "Your experience bank" },
  src_this_stories_note: { zh: "使用已保存的经历事实、量化结果及其来源。", en: "Uses saved experience facts, quantified results, and their sources." },
  src_this_intel: { zh: "公司调研", en: "Company research" },
  src_this_intel_note: { zh: "使用该机会下已保存的公司与岗位调研。", en: "Uses company and role research saved with this opportunity." },
  src_this_transcript: { zh: "面试准备记录", en: "Interview preparation notes" },
  src_this_transcript_note: { zh: "使用该机会下已保存的面试准备与问答口径。", en: "Uses saved interview preparation and answer guidance for this opportunity." },
  src_nothing_else: { zh: "当前仅使用公司、岗位和面试轮次；尚无可引用的个人材料。", en: "Only the company, role, and interview round are available; no personal materials can be cited yet." },
  transcript_empty: { zh: "尚未识别到对话。开始后，面试官的提问和你的回答会按时间记录在这里。", en: "No conversation has been transcribed yet. The interviewer's questions and your answers will appear here in chronological order." },
  sd_waiting: { zh: "等待主窗口连接", en: "Waiting for the main window" },
  sd_waiting_hint: {
    zh: "在电脑上启动实时助手后，此处会同步显示提词。",
    en: "Start the live assistant on your computer to sync prompts here.",
  },
  sd_idle: { zh: "已连接。识别到面试问题后，建议回答会显示在这里。", en: "Connected. Suggested answers will appear here when interview questions are recognized." },
  sd_no_channel: {
    zh: "当前浏览器不支持跨标签页同步。请使用最新版 Chrome、Edge 或 Safari，或改用置顶提词窗。",
    en: "This browser doesn't support cross-tab sync. Use the latest Chrome, Edge, or Safari, or use the always-on-top prompter.",
  },
  fit_unknown: { zh: "尚未计算匹配度，完成生成或补充简历后显示", en: "No fit score yet: generate, or add your resume" },
  disc_idle_h: { zh: "搜索你的目标岗位", en: "Search for your target roles" },
  disc_idle_sub: {
    zh: "输入一个或多个岗位名称。登录后即可从公开招聘源检索；导入简历可获得个性化匹配与排序。",
    en: "Enter one or more role names. Log in to search public job sources, and import your resume for personalized matching and ranking.",
  },
  disc_idle_sub_ready: {
    zh: "输入一个或多个岗位名称，从公开招聘源检索；导入简历可获得匹配度与排序。",
    en: "Enter one or more role names to search public job sources, or import your resume for personalized fit and ranking.",
  },
  disc_min_aria: { zh: "只看这个分数以上的岗位", en: "Only show jobs at or above this score" },
  ob_r_unsupported: {
    zh: "无法读取旧的 .doc 格式。请在 Word 中另存为 .docx 或 PDF，也可以将内容粘贴到下方。",
    en: "The old .doc format can't be read. Save it as .docx or PDF, or paste the text below.",
  },
  ob_r_empty: {
    zh: "这份文件没有可选文字。请在简历工作室中使用扫描件识别，或粘贴简历正文。",
    en: "This file has no selectable text. Use scan recognition in Resume Studio, or paste the resume text.",
  },
  ob_r_read_failed: { zh: "这个文件读不出来，改用粘贴", en: "Couldn't read that file — paste the text instead" },
  /* 上限和时限的数字由 lib/resume-file.ts 插进来，别在这里写死：改了那边的常量
     而这里还印着旧数，等于当着他的面报错数。 */
  ob_r_too_big: {
    zh: "文件超出解析上限（{mb} MB / {pages} 页）。请仅导出简历页面，或直接粘贴正文。",
    en: "File exceeds the parsing limit ({mb} MB / {pages} pages). Export only the resume pages or paste the text below.",
  },
  ob_r_too_slow: {
    zh: "文件解析超过 {secs} 秒已中止。复杂版式可能影响解析速度，建议直接粘贴正文。",
    en: "Parsing exceeded {secs} seconds and was stopped. For complex layouts, pasting the text below is fastest.",
  },
  /* 「模型在后台跑完自动填满」有个前提：账户里必须有 Credits。余额为 0 时这一步会被服务端
     拒掉，卡片就永远停在「生成中」，而这句话让人以为等着就行。把前提写出来。 */
  gen_generating: { zh: "生成中", en: "Generating" },
  gen_failed: { zh: "生成失败", en: "Generation failed" },
  gen_retry: { zh: "重试生成", en: "Retry" },
  sample_tag_hint: {
    zh: "当前内容为虚构示例。新增内容将优先显示。",
    en: "This is fictional sample content. New content appears first.",
  },
  inbox_scan_cmd: { zh: "更新投递进度", en: "Update application progress" },
  /* ── 找岗位 ─────────────────────────────────────────────────────────────── */
  nav_discover: { zh: "找岗位", en: "Discover" },
  disc_need_term: { zh: "先添加一个搜索词，例如「产品经理」；导入简历后可自动生成。", en: "Add a search term first, for example “Product Manager” — or import your resume and terms will be generated for you." },
  disc_no_resume_note: {
    zh: "导入简历后，可自动生成搜索词，并按你的经历评估与排序。",
    en: "Import your resume to generate search terms, then evaluate and rank results against your experience.",
  },
  disc_paste_resume: { zh: "导入简历", en: "Import resume" },
  disc_plan: { zh: "确定搜索词", en: "Working out what to search" },
  disc_task_title: { zh: "按简历搜索岗位", en: "Search for roles based on your resume" },
  disc_task_search: { zh: "从公开招聘源检索", en: "Search public job sources" },
  disc_task_score: { zh: "按简历评估与排序", en: "Evaluate and rank against your resume" },
  disc_task_empty: { zh: "没有找到符合当前条件的岗位。", en: "No roles matched the current criteria." },
  disc_task_done: { zh: "已评估 {n} 条；另有 {x} 条明确不符合硬性要求，默认收起。", en: "Evaluated {n} roles; {x} definite hard-requirement mismatches are hidden by default." },
  disc_search_progress: { zh: "正在检索关键词 {a}/{b}（已用 {s} 秒）", en: "Searching terms {a}/{b} ({s}s)" },
  disc_search_source_progress: { zh: "正在检索第 {p} 页，来源任务 {a}/{b}（已用 {s} 秒）", en: "Searching page {p}, source tasks {a}/{b} ({s}s)" },
  disc_hydrating: { zh: "正在读取岗位完整要求（已用 {s} 秒）", en: "Reading full job requirements ({s}s)" },
  disc_score_progress: { zh: "正在逐批评估 {a}/{b}（已用 {s} 秒）", en: "Evaluating batches {a}/{b} ({s}s)" },
  disc_partial_results: {
    zh: "有 {n} 个来源暂时未完成，当前结果可能不全。已找到的岗位不受影响。",
    en: "{n} sources did not finish, so these results may be incomplete. Jobs already found are unchanged.",
  },
  disc_source_insufficient: {
    zh: "有 {n} 个来源的候选页面无法核实为官方单一岗位，未生成可保存岗位。",
    en: "Candidates from {n} sources could not be verified as official individual jobs, so no saveable jobs were created from them.",
  },
  disc_retry_failed: { zh: "重试未完成的来源", en: "Retry unfinished sources" },
  disc_search_safety_paused: {
    zh: "已达到本轮安全读取上限，剩余 {n} 个来源分页已保存，可从当前位置继续。",
    en: "This run reached its safe read limit. {n} source pages are saved and can resume from this checkpoint.",
  },
  disc_continue_search: { zh: "继续读取", en: "Continue" },
  disc_more_results: { zh: "显示更多已有结果", en: "Show more existing results" },
  disc_retry: { zh: "重试搜索", en: "Retry search" },
  disc_login_to_retry: { zh: "登录后重试", en: "Log in to retry" },
  disc_login_resume_expired: {
    zh: "搜索条件已变化，现有结果已保留；请确认后重新搜索。",
    en: "Search settings changed. Existing results were kept; review them before searching again.",
  },
  disc_run: { zh: "搜索岗位", en: "Search jobs" },
  disc_login_to_search: { zh: "登录后搜索", en: "Log in to search" },
  disc_login_to_continue: { zh: "登录后继续", en: "Log in to continue" },
  disc_login_to_refresh: { zh: "登录后更新", en: "Log in to refresh" },
  disc_again: { zh: "更新结果", en: "Refresh results" },
  disc_sources: { zh: "来源", en: "Sources" },
  disc_src_auto: { zh: "自动选择来源", en: "Automatic source coverage" },
  disc_src_cn_only: { zh: "仅国内来源", en: "China sources only" },
  disc_src_intl_only: { zh: "仅海外来源", en: "International sources only" },
  disc_source_menu_note: {
    zh: "默认搜索全部可用来源；你也可以只选择国内或海外岗位。",
    en: "All available sources are searched by default. You can limit the search to China or overseas roles.",
  },
  /* 来源选择器显示预设范围；手动调整后显示已选择的来源数量。 */
  disc_src_n_on: { zh: "来源 {n} 个", en: "{n} sources" },
  disc_source_unavailable: { zh: "暂未完成", en: "Not completed" },
  disc_source_audit_title: { zh: "搜索详情", en: "Search details" },
  disc_search_interrupted: { zh: "搜索未完成", en: "Search interrupted" },
  disc_sources_partial: { zh: "部分来源未完成", en: "Some sources unfinished" },
  disc_sources_complete: { zh: "搜索完成", en: "Search complete" },
  disc_source_audit_summary: {
    zh: "{complete}/{total} 已完成，{pending} 可继续，{ended} 已结束未完成",
    en: "{complete}/{total} complete, {pending} continuable, {ended} ended incomplete",
  },
  disc_source_page: { zh: "第 {n} 页", en: "Page {n}" },
  disc_source_status_success: { zh: "已找到岗位", en: "Jobs found" },
  disc_source_status_zero: { zh: "合法零结果", en: "Valid zero results" },
  disc_source_status_insufficient: { zh: "无法核实单一岗位", en: "Individual job not verifiable" },
  disc_source_status_exhausted: { zh: "已读完", en: "Exhausted" },
  disc_source_status_partial: { zh: "部分完成", en: "Partially complete" },
  disc_source_status_not_run: { zh: "尚未执行", en: "Not run" },
  disc_source_status_pending: { zh: "可继续", en: "Continuable" },
  disc_source_status_timeout: { zh: "读取超时", en: "Timed out" },
  disc_source_status_error: { zh: "读取失败", en: "Failed" },
  disc_source_status_canceled: { zh: "已取消", en: "Canceled" },
  disc_found: { zh: "找到 {n} 个岗位", en: "{n} jobs found" },
  /* 原来这句写的是「少勾几个来源再试」——来源勾得越少结果只会更少，那是句反话。
     语种做成三档之后，一条都没有最常见的原因就是卡在单档上，所以改成指这一档。 */
  disc_none: {
    zh: "这一轮没有结果。换一组搜索词，或将岗位语种切换为「中英都要」。",
    en: "Nothing this round. Try different search terms, or set the job language to both.",
  },
  /* 这句原来是输入框左边的一整句灰字，现在是输入框自己的占位符，所以要短 */
  disc_target_roles: { zh: "目标岗位", en: "Target roles" },
  disc_kw_ph: { zh: "添加目标岗位；留空时将根据简历自动生成", en: "Add a target role, or leave empty to derive roles from your resume" },
  disc_keywords: { zh: "目标岗位", en: "Target roles" },
  disc_kw_add: { zh: "添加目标岗位，按回车确认", en: "Add a target role and press Enter" },
  disc_clear_terms: { zh: "全部清空", en: "Clear all" },
  disc_remove_term: { zh: "移除目标岗位「{term}」", en: "Remove target role {term}" },
  disc_match_basis: { zh: "匹配依据", en: "Why it matches" },
  disc_add: { zh: "保存到管线", en: "Save to pipeline" },
  disc_add_anyway: { zh: "仍保存到管线", en: "Save anyway" },
  disc_apply: { zh: "开始申请", en: "Start application" },
  disc_review_required: { zh: "需核对", en: "Review needed" },
  disc_review_before_save: { zh: "核对后保存", en: "Review before saving" },
  disc_review_before_apply: { zh: "核对后申请", en: "Review before applying" },
  disc_review_title: { zh: "保存前核对岗位", en: "Review before saving" },
  disc_review_description: {
    zh: "这条结果存在字段不一致或可能重复。请先对照企业官方职位，确认后才会写入机会管线。",
    en: "This result contains conflicting fields or a possible duplicate. Compare it with the employer's official posting before saving it to your pipeline.",
  },
  disc_review_conflicts: { zh: "字段不一致", en: "Conflicting fields" },
  disc_review_duplicates: { zh: "可能重复的岗位", en: "Possible duplicates" },
  disc_review_proposed_value: { zh: "当前拟保存", en: "Will save" },
  disc_review_source_unknown: { zh: "来源未标注", en: "Source not labelled" },
  disc_review_duplicate_same: { zh: "同一岗位", en: "Same job" },
  disc_review_duplicate_not_duplicate: { zh: "不是重复", en: "Not a duplicate" },
  disc_review_duplicate_save_separately: { zh: "分别保存", en: "Save separately" },
  disc_review_duplicate_unknown: { zh: "另一条可能重复的搜索结果", en: "Another similar search result" },
  disc_review_open_source: { zh: "对照企业官方职位", en: "Open employer posting" },
  disc_review_confirm_save: { zh: "已核对，保存机会", en: "Reviewed, save opportunity" },
  disc_review_confirm_apply: { zh: "已核对，保存并申请", en: "Reviewed, save and apply" },
  disc_review_remaining: { zh: "还需确认 {n} 项", en: "{n} items still need review" },
  disc_conflict_company: { zh: "公司", en: "Company" },
  disc_conflict_role: { zh: "岗位", en: "Role" },
  disc_conflict_location: { zh: "地点", en: "Location" },
  disc_conflict_remote: { zh: "办公方式", en: "Work mode" },
  disc_conflict_employment: { zh: "用工类型", en: "Employment type" },
  disc_conflict_comp: { zh: "薪资", en: "Compensation" },
  disc_conflict_posted: { zh: "发布时间", en: "Posted date" },
  disc_conflict_deadline: { zh: "截止时间", en: "Deadline" },
  disc_conflict_url: { zh: "职位链接", en: "Job URL" },
  disc_conflict_apply_url: { zh: "申请链接", en: "Application URL" },
  disc_conflict_other: { zh: "其他信息", en: "Other field" },
  disc_open_opportunity: { zh: "查看机会", en: "View opportunity" },
  disc_open: { zh: "查看原职位", en: "Open original posting" },
  disc_threshold_all: { zh: "显示全部匹配", en: "All match levels" },
  disc_threshold: { zh: "匹配度 {n}+", en: "Match {n}+" },
  /* 这里原来还有三段灰字，分别挂在「国内」「海外」「都要」三档下面，各写四五十字
     说明我们接了哪些站、没接的怎么办。用户点名要求删掉：常驻在筛选区里的说明文，
     一进屏就要读，读完还是原样操作。真要说的话进帮助，不占这一屏。 */
  disc_rg_cn: { zh: "国内", en: "China" },
  disc_rg_intl: { zh: "海外", en: "Overseas" },
  disc_rg_all: { zh: "不限", en: "Any" },
  /* 岗位语种这一档。中文界面默认中文岗位，英文界面默认英文岗位，他切过就记住 */
  disc_lg_zh: { zh: "中文", en: "Chinese" },
  disc_lg_en: { zh: "英文", en: "English" },
  /* 不写「都要」：紧挨着的来源那一排已经有一个「都要」，两个一模一样的字摆在
     上下两行，一眼看不出各管什么。 */
  disc_lg_all: { zh: "中英文", en: "Both languages" },
  disc_found_langs: { zh: "中文岗位 {a} 条，英文岗位 {b} 条", en: "{a} in Chinese, {b} in English" },
  disc_group_zh: { zh: "中文岗位 {n} 条", en: "{n} in Chinese" },
  disc_group_en: { zh: "英文岗位 {n} 条", en: "{n} in English" },
  /* 这两句不点公司名：国内源的名单还在往上加，写进文案里必定过时（上一版写的
     「腾讯、网易」就已经落后于当时的三家）。要说的是我们覆盖面有限这件事本身。 */
  /* 这两句原来各写了四五十字解释我们的覆盖面。留一句话：条数少是我们的源少，
     不是他词写错了。多余的解释他不会读，读了也改变不了下一步做什么。 */
  disc_thin_zh: {
    zh: "中文岗位仅 {n} 条，目前可直接读取的国内招聘页面有限。",
    en: "Only {n} Chinese-language jobs — our coverage of Chinese career sites is limited.",
  },
  disc_none_zh: {
    zh: "没有中文岗位。如果已有目标岗位，可将招聘信息粘贴给助手，直接创建到工作台。",
    en: "No Chinese-language jobs. If you already have a role in mind, paste the posting into the assistant and it will create the opportunity for you.",
  },
  disc_see_en: { zh: "看英文岗位", en: "Show English jobs" },
  disc_filters: { zh: "筛选", en: "Filters" },
  disc_filter_title: { zh: "筛选岗位", en: "Filter jobs" },
  disc_apply_filters: { zh: "查看结果", en: "View results" },
  disc_clear_filters: { zh: "清除筛选", en: "Clear filters" },
  disc_search_settings: { zh: "搜索设置", en: "Search settings" },
  disc_job_language: { zh: "招聘信息语言", en: "Posting language" },
  disc_source_advanced_note: {
    zh: "工作地点按招聘信息标注匹配，与信息语言互相独立；数据来源由系统自动选择。",
    en: "Location follows the posting's stated location and is independent of its language. Source coverage is automatic by default.",
  },
  disc_city_any: { zh: "地点不限", en: "Any location" },
  disc_location_title: { zh: "选择工作地点", en: "Choose a work location" },
  disc_location_country: { zh: "国家/地区", en: "Country or region" },
  disc_location_region: { zh: "省/州", en: "State or province" },
  disc_location_city: { zh: "城市", en: "City" },
  disc_location_search_country: { zh: "搜索国家或地区", en: "Search countries or regions" },
  disc_location_search_region: { zh: "搜索省、州或行政区", en: "Search states or provinces" },
  disc_location_data_sources: { zh: "地名数据来源", en: "Location data sources" },
  disc_location_direct_city: { zh: "直接搜索城市", en: "Search cities directly" },
  disc_location_city_hint: { zh: "输入中文、英文或拼音搜索城市", en: "Search cities by Chinese name, English name or pinyin" },
  disc_location_more_matches: { zh: "找到 {n} 个地点，请补充城市名缩小范围", en: "{n} places found. Refine the city name to narrow the results" },
  disc_location_search_city: { zh: "搜索城市", en: "Search cities" },
  disc_location_clear_search: { zh: "清除地点搜索", en: "Clear location search" },
  disc_location_pick_country: { zh: "先选择国家/地区", en: "Choose a country or region first" },
  disc_location_loading: { zh: "正在读取地点目录…", en: "Loading location directory…" },
  disc_location_failed: { zh: "地点目录暂时未能读取。", en: "The location directory could not be loaded." },
  disc_location_no_match: { zh: "没有匹配的地点", en: "No matching locations" },
  disc_location_no_regions: { zh: "该国家/地区没有可用的下级行政区，可直接选择整个国家/地区。", en: "No lower-level regions are available; you can use the whole country or region." },
  disc_location_no_cities: { zh: "该行政区没有可用的城市目录，可直接选择整个省/州。", en: "No city directory is available; you can use the whole state or province." },
  disc_location_selected: { zh: "当前选择", en: "Current selection" },
  disc_location_clear: { zh: "清除选择", en: "Clear selection" },
  disc_location_apply: { zh: "完成", en: "Done" },
  disc_location_trigger: { zh: "工作地点：{v}", en: "Location: {v}" },
  disc_location_use: { zh: "使用「{v}」", en: "Use {v}" },
  disc_years: { zh: "经验要求", en: "Experience" },
  disc_years_any: { zh: "经验不限", en: "Any experience" },
  disc_y_fresh: { zh: "应届", en: "New grad" },
  disc_y_1_3: { zh: "1–3 年", en: "1–3 yrs" },
  disc_y_3_5: { zh: "3–5 年", en: "3–5 yrs" },
  disc_y_5_10: { zh: "5–10 年", en: "5–10 yrs" },
  disc_y_10: { zh: "10 年以上", en: "10+ yrs" },
  disc_comp: { zh: "年薪下限", en: "Minimum pay" },
  disc_comp_any: { zh: "薪资不限", en: "Any pay" },
  disc_comp_n: { zh: "年薪 {n} 万以上", en: "¥{n}0k+ per year" },
  disc_remote_only: { zh: "只看远程", en: "Remote only" },
  disc_soft_filter: {
    zh: "未标注薪资或年限的岗位仍会保留。",
    en: "Postings that don't state pay or experience are kept.",
  },
  disc_narrowed: { zh: "已隐藏 {n} 条，清除筛选", en: "{n} hidden. Clear filters" },
  disc_assess: { zh: "分析匹配度", en: "Analyze match" },
  disc_match_incomplete: { zh: "部分匹配分析未完成，岗位已保留", en: "Some match analysis is unfinished. Jobs are retained." },
  disc_exclusions: { zh: "查看 {n} 条排除项", en: "View {n} excluded" },
  disc_hidden_hard: { zh: "另有 {n} 条明确不符合硬性要求，已默认收起。", en: "{n} definite hard-requirement mismatches are hidden." },
  disc_hide_hard: { zh: "收起排除项", en: "Hide excluded roles" },
  disc_rejected_group: { zh: "明确不符合硬性要求（{n}）", en: "Hard-requirement mismatches ({n})" },
  disc_more: { zh: "继续加载", en: "Load more" },
  /* disc_thin_cn 和 disc_widen 撤掉了：那两句写的是「国内源太少，把海外源也打开」，
     把语种和来源当成一件事。语种有了自己的档位之后，这一句换成 disc_thin_zh
     加「看英文岗位」——他要的是另一种语言的岗位，不是另一批来源。 */

  /* ── 邮箱进度 ────────────────────────────────────────────────────────────── */
  nav_inbox: { zh: "进度收件箱", en: "Inbox" },
  inbox_title: { zh: "更新进度", en: "Update progress" },
  // 收件箱并入管线后的入口与来源标签
  update_from_mail: { zh: "更新进度", en: "Update progress" },
  mail_update_source: { zh: "邮件更新", en: "Email update" },
  // 阶段编辑（管线行、看板卡、作战室页头共用）
  stage_edit: { zh: "改阶段", en: "Change stage" },
  board_moved_closed: { zh: "已移入「已关闭」。看板上不摆这一列，在表格视图或「已关闭」页签里找得到。", en: "Moved to Closed. The board has no column for it — find it in the table view or the Closed tab." },
  tl_stage_set: { zh: "阶段改为 {s}", en: "Stage set to {s}" },
  // 删除与归档（管线速览、作战室菜单共用）
  opp_delete: { zh: "删除机会", en: "Delete" },
  opp_delete_title: { zh: "删除这条机会？", en: "Delete this opportunity?" },
  opp_delete_body: {
    zh: "「{co}」的{role}将从管线中移除，相关材料、调研和复盘一并删除。此操作无法撤销。",
    en: "The {role} opportunity at {co} will be removed from the pipeline, along with its materials, research and debriefs. There is no undo.",
  },
  opp_deleted: { zh: "已删除 {co}", en: "Deleted {co}" },
  inbox_lede: {
    zh: "面试邀约、笔试、offer 和拒信有的通过邮件发送，有的只写在公司自己的招聘系统里。两边都会读取，并与看板上的机会对应。每一条改动都需要你确认后才生效。",
    en: "Interviews, assessments, offers and rejections arrive by email — or sit only inside the company's own hiring system. This reads both, matches them to your board, and applies nothing until you confirm.",
  },
  inbox_tab_ext: { zh: "已打开的邮箱页面", en: "Your open mail tabs" },
  inbox_tab_portal: { zh: "招聘系统", en: "Company portals" },
  inbox_tab_paste: { zh: "粘贴邮件", en: "Paste an email" },
  inbox_scanning: { zh: "读取中", en: "Reading" },
  inbox_fetched: { zh: "已取回 {n} 封邮件，正在判断", en: "Fetched {n} — reading them now" },
  inbox_paste_ph: {
    zh: "请粘贴邮件内容。发件人、主题和正文一并粘贴最准确。多封邮件之间空一行隔开。",
    en: "Paste an email here — sender, subject and body together works best. Separate multiple emails with a blank line.",
  },

  /* 浏览器助手这两条路。装没装、怎么装都在「设置 → 连接器」里说，这里只指过去 */
  inbox_ext_needed: {
    zh: "此方式需要安装浏览器扩展，由扩展读取你已经打开并登录的页面。",
    en: "This path needs the browser extension — it reads pages you already have open and are already logged in to.",
  },
  inbox_ext_only_mail: { zh: "已识别的邮箱页面", en: "Recognized mail tabs" },
  inbox_ext_all_tabs: { zh: "全部页面", en: "All tabs" },
  inbox_ext_recheck: { zh: "重新检查", en: "Check again" },
  inbox_ext_looking: { zh: "正在检查已打开的页面", en: "Looking at your open tabs" },
  inbox_ext_no_mail: {
    zh: "没有识别到已打开的邮箱页面。请先在浏览器中打开邮箱，再点击「重新检查」。企业自建域名的邮箱常常无法识别，可以切换到「全部页面」自行选择。",
    en: "No mail tab recognized. Open your mailbox in the browser, then choose “Check again” — company webmail domains often aren't recognized; in that case switch to “All tabs” and pick it yourself.",
  },
  inbox_ext_no_tabs: { zh: "浏览器中没有可读取的页面。", en: "No readable tabs open." },
  inbox_ext_open_one: {
    zh: "请先打开一封邮件再读取。列表页只有主题行，没有正文，判断会不准确。",
    en: "Open an individual message before reading: a list view gives you subject lines only, no bodies.",
  },
  inbox_ext_read_n: { zh: "读取这 {n} 个页面", en: "Read {n} tab(s)" },
  inbox_ext_reading: { zh: "正在读取页面", en: "Reading the page" },
  inbox_queue_n: {
    zh: "浏览器扩展已取回 {n} 个页面，尚未处理。",
    en: "The browser extension has {n} page(s) waiting.",
  },
  inbox_queue_do: { zh: "开始处理", en: "Process" },

  inbox_portal_lede: {
    zh: "填入招聘系统中「我的申请」页面的网址，填写一次即可保存复用。发起查询时，浏览器扩展会在后台逐个打开这些页面，读取后关闭，使用的是你已登录的身份。",
    en: "Paste the URL of the “my application” page in each hiring system — saved once, reused after. On Check, the browser extension opens each page in the background, reads it and closes it, using the session you're already logged in to.",
  },
  inbox_portal_ph: { zh: "https://…（这次申请的状态页）", en: "https://… (this application's status page)" },
  inbox_portal_none: {
    zh: "还没有已投递的机会。投递后会列在这里，填入进度查询链接即可查询。",
    en: "Nothing submitted yet. Once you apply, roles appear here and you can add their status-page links.",
  },
  inbox_portal_batch: { zh: "每次最多查询 8 条。", en: "Up to 8 at a time." },
  inbox_portal_go: { zh: "查询这 {n} 条", en: "Check {n}" },
  inbox_portal_opening: { zh: "正在后台打开 {n} 个页面", en: "Opening {n} page(s) in the background" },
  inbox_portal_reading: { zh: "已读取 {n} 个页面，正在判断", en: "Got {n} page(s) — reading them now" },
  inbox_portal_login: {
    zh: "这些页面都跳转到了登录页。请先在浏览器中登录，再重新查询。",
    en: "Every page landed on a login screen. Log in once in your browser, then check again.",
  },
  inbox_portal_some_login: {
    zh: "其中 {n} 个跳转到了登录页，已跳过。请先在浏览器中登录，再重新查询这几条。",
    en: "{n} of them landed on a login screen and were skipped. Log in once in your browser, then check those again.",
  },
  inbox_portal_nothing: {
    zh: "这些页面没有读到内容。可能需要先登录，也可能状态需要展开后才显示。",
    en: "Nothing readable came back — those pages may need a login, or the status may sit behind a click.",
  },
  /* 原来写「只在这个页面里过一遍，不保存、不上传」——不保存是真的，不上传不是：
     要从邮件里读出进度就得让模型读，而模型是我们代调的，那几段文字会经我们的服务器。
     隐私承诺只能写真的那部分。 */
  /* 连接器那一屏上这句已经撤了。这里留一句短的：这是在授权页跳出去之前的最后一眼，
     「只读、不保存」是他按下同意时真正需要知道的，长的那一版进隐私政策。 */
  inbox_read: { zh: "读取邮件", en: "Read" },
  inbox_none: { zh: "未读到与你求职相关的进展", en: "Nothing here relates to your job search." },
  inbox_n_found: { zh: "{n} 条待确认", en: "{n} to confirm" },
  inbox_apply: { zh: "确认", en: "Apply" },
  inbox_applied: { zh: "已更新", en: "Updated" },
  inbox_skip: { zh: "忽略", en: "Skip" },
  inbox_apply_all: { zh: "全部确认", en: "Apply all" },
  inbox_no_match: { zh: "看板上没有这家公司", en: "Not on your board" },
  inbox_create: { zh: "新建机会", en: "Create the opportunity" },
  inbox_stage_to: { zh: "移到「{s}」", en: "Move to “{s}”" },
  inbox_note_only: { zh: "仅记录进展，不改变阶段", en: "Log it, no stage change" },
  inbox_todo: { zh: "待办", en: "To do" },

  /* ── 材料工作室：我的简历 ──────────────────────────────────────────────────
     简历只在这一处存、这一处改。找岗位、判断岗位匹配、模拟面试都读它。 */
  studio_resume_import: { zh: "导入我的简历", en: "Import my resume" },
  resume_blank_title: { zh: "选择开始方式", en: "Choose how to start" },
  resume_blank_note: {
    zh: "可以导入现有简历，也可以从空白结构开始填写。",
    en: "Import an existing resume, or begin with an empty structure.",
  },
  resume_blank_import: { zh: "导入现有简历", en: "Import an existing resume" },
  resume_blank_import_note: { zh: "上传文件或粘贴文本。", en: "Upload a file or paste text." },
  resume_blank_create: { zh: "从空白开始", en: "Start from scratch" },
  resume_blank_create_note: {
    zh: "选择场景与语言后开始填写。",
    en: "Choose a scenario and language, then start writing.",
  },
  resume_blank_setup_title: { zh: "设置空白简历", en: "Set up a blank resume" },
  resume_blank_setup_note: {
    zh: "选定后只会生成模块标题和空白字段。",
    en: "Your draft will contain section headings and empty fields only.",
  },
  resume_blank_scene: { zh: "使用场景", en: "Scenario" },
  resume_blank_scene_student: { zh: "学生／实习", en: "Student / internship" },
  resume_blank_scene_professional: { zh: "职场", en: "Professional" },
  resume_blank_scene_technical: { zh: "技术", en: "Technical" },
  resume_blank_scene_research: { zh: "研究／升学", en: "Research / further study" },
  resume_blank_language: { zh: "简历语言", en: "Resume language" },
  resume_blank_lang_zh: { zh: "中文", en: "Chinese" },
  resume_blank_lang_en: { zh: "英文", en: "English" },
  resume_blank_use: { zh: "开始填写", en: "Start writing" },
  studio_resume_lede: {
    zh: "找岗位、评估匹配与模拟面试均以当前简历为基准；支持直接粘贴纯文本，内容随账号云端同步。",
    en: "Job search, fit scoring, and mock interviews use this resume. Plain text is supported and syncs with your account.",
  },
  studio_resume_clear: { zh: "清除", en: "Clear" },
  studio_resume_saved: { zh: "简历已保存，{n} 字", en: "Saved — {n} characters" },
  studio_resume_saved_local: {
    zh: "简历已保存在这台设备，云端同步尚未确认。内容不会丢失，可稍后在账户设置中重试同步。",
    en: "Saved on this device, but cloud sync is not confirmed yet. Your content is safe; retry sync later in Account settings.",
  },
  studio_resume_limit: {
    zh: "简历数量已达上限。请先归档一份暂时不用的简历，再继续导入。",
    en: "You've reached the resume limit. Archive a resume you are not using before importing another.",
  },
  studio_resume_mine: { zh: "我的简历", en: "My resume" },

  /* 导入简历的浮层。挂在外壳上，缺简历的那一屏就地叫它出来，不把人赶去别的屏。 */
  /* 提词小窗的单栏/两栏开关。版式默认跟窗口尺寸，但拖多宽算宽不该由我们说了算 */
  pip_two_col: { zh: "切换为双栏", en: "Switch to two columns" },
  pip_one_col: { zh: "切换为单栏", en: "Switch to one column" },
  /* 画中画开不起来的两种情形。这颗按钮是把提词浮到会议软件上面的唯一办法，
     失败又发生在真面试开始那一刻，所以必须给出原因和替代路径。 */
  pip_failed: {
    zh: "无法打开置顶提词窗。请关闭其他画中画窗口后重试；暂时可继续使用当前浮层。",
    en: "Unable to open the always-on-top prompter. Close other picture-in-picture windows and try again; you can continue using the current overlay.",
  },
  pip_unavailable: {
    zh: "当前浏览器不支持置顶提词窗。请使用最新版 Chrome 或 Edge，或继续使用当前浮层。",
    en: "This browser doesn't support the always-on-top prompter. Use the latest Chrome or Edge, or continue with the current overlay.",
  },
  pip_split: { zh: "调整双栏宽度", en: "Adjust column widths" },
  pip_split_hint: {
    zh: "拖动调整左右宽度；使用方向键微调，双击恢复均分。",
    en: "Drag to resize the columns, use arrow keys for fine adjustments, or double-click to reset them evenly.",
  },

  rz_update: { zh: "更新我的简历", en: "Update my resume" },
  rz_upload: { zh: "上传文件", en: "Upload a file" },
  rz_reading: { zh: "正在读这个文件…", en: "Reading the file…" },
  rz_scan_rendering: {
    zh: "正在准备扫描件（{done}/{total} 页）",
    en: "Preparing the scan ({done}/{total} pages)",
  },
  rz_scan_recognizing: {
    zh: "正在识别扫描件（{done}/{total} 页）",
    en: "Reading the scan ({done}/{total} pages)",
  },
  rz_scan_review: {
    zh: "已按页面结构识别 {pages} 页。保存前请核对姓名、联系方式、日期和数字；看不清的内容会标为「待核对」。",
    en: "Read {pages} pages with their visual structure. Before saving, check names, contact details, dates, and numbers; unclear text is marked “Check”.",
  },
  rz_structure_fallback: {
    zh: "这份文件的版式较复杂，页面结构识别暂时不可用。已保留本地读取到的文字，请重点核对姓名、日期和段落顺序。",
    en: "This file has a complex layout and visual structure reading is temporarily unavailable. The locally extracted text is preserved; check the name, dates, and section order carefully.",
  },
  rz_scan_too_many: {
    zh: "扫描件最多可识别 {pages} 页。请仅保留简历页后重新上传，或粘贴简历正文。",
    en: "Scan recognition supports up to {pages} pages. Upload only the resume pages, or paste the resume text.",
  },
  rz_scan_failed: {
    zh: "未能识别这份扫描件。请重试，或粘贴简历正文。",
    en: "The scan could not be read. Try again, or paste the resume text.",
  },
  rz_source_changed: {
    zh: "这份简历刚在其他位置更新。为避免覆盖新内容，请关闭导入窗口后重新打开。",
    en: "This resume was updated elsewhere. Close and reopen the import window so newer content is not overwritten.",
  },
  rz_paste: { zh: "粘贴文本", en: "Paste text" },
  rz_count: { zh: "{n} 字", en: "{n} characters" },
  rz_too_short: { zh: "还差 {n} 字", en: "{n} more characters needed" },

  /* 作战室的材料这一屏。原来那张卡写着「生成求职信」，而产品里没有写求职信这件事。 */
  mat_tailor_do: { zh: "针对这个岗位定制简历", en: "Tailor the resume to this role" },
  mat_tailor_open: { zh: "看这个岗位的定制简历", en: "Open the tailored draft" },
  mat_tailor_sub: {
    zh: "按逐条要求补缺口，在简历工作室里改",
    en: "Close the gaps requirement by requirement, in the studio",
  },

  /* ── 设置：邮箱 / 同步 ─────────────────────────────────────────────────── */
  set_resume_ph: { zh: "粘贴简历正文", en: "Paste your resume text" },
  /* 这一屏原来叫「邮箱」，正中间摆着一个 Google 客户端 ID 输入框——那是把部署方
     该做一次的事摊给了每个用户。改成「连接器」：每张卡说清读什么、连没连上，
     操作只有连接和断开。 */

  /* ── 连接器：按需启用的模块 ─────────────────────────────────────────────────
     一个模块就是一张表。所以动作词是「启用」不是「下载」——写「下载」会让人以为
     装进来的是一个程序，而浏览器扩展里根本下不了程序（见 lib/modules.ts）。 */
  /* 站点适配会腐坏：招聘站改个版，昨天还能填的表今天就填不上了。所以「上次核对
     是什么时候」必须露在卡片上，超过三个月直接标出来，别让人用着一份哑的规则。 */
  /* 按钮上的字要短，长了整行都被它撑歪。点它会把人带到底下那张助手卡并闪一下，
     所以不必在按钮上把话说全 */
  mod_get_ext: { zh: "下载浏览器扩展", en: "Download the extension" },
  ap_update_ext: { zh: "下载更新", en: "Download update" },
  /* 助手装了但还没被允许访问网页。这不是出错，是还差他点一次「允许」 */
  ap_b_noperm: {
    zh: "浏览器扩展尚未获得网页访问权限。请点击右侧按钮，在打开的页面中完成授权。",
    en: "The browser extension does not have page access yet. Use the button, then grant access on the page it opens.",
  },
  ap_grant: { zh: "前往授权", en: "Grant access" },
  ap_grant_waiting: { zh: "等待浏览器授权", en: "Waiting for access" },
  ap_grant_resuming: { zh: "正在自动继续", en: "Resuming automatically" },
  ap_grant_retry: { zh: "重新授权", en: "Try access again" },
  ap_grant_opened: {
    zh: "请在刚打开的浏览器授权页点击允许；完成后这里会自动继续，无需停止或重新发起。",
    en: "Allow access on the browser page that just opened. This task will resume automatically — do not stop or restart it.",
  },
  ap_grant_timeout: {
    zh: "尚未检测到授权。你可以回到授权页完成操作，或点击“重新授权”。",
    en: "Access has not been detected yet. Finish on the access page, or try again.",
  },
  /* 翻页那一下之后页面变成了「提交成功」。这一条要说得直白：申请可能已经交出去了 */
  ap_b_sent: {
    zh: "翻页后页面显示申请已提交，请打开该页面核对状态。",
    en: "After moving to the next step, the site reported the application as submitted. Open the tab and check its status.",
  },
  /* 分类是「他会怎么说这件事」，不是我们的功能分层。用户点名否过按厂商拆的那一版：
     求职的人不认识 Greenhouse、Ashby，也不会按那个挑。 */

  /* ── 代填申请表 ────────────────────────────────────────────────────────────
     这一屏上没有「提交」，一颗都没有。不是没做，是不能有：扩展的命令白名单里
     根本没有点击，最后那一下只能发生在他自己手里。所以终点动作写的是「切过去」。 */
  /* 按钮名不许写「投递」。这一屏刻意没有提交键，最后那一下只能发生在他自己手里——
     入口处就用「投递」当名字，等于在一开始就承诺了产品不会做的那件事。 */
  ap_start: { zh: "代填申请表", en: "Fill the form" },
  ap_title: { zh: "填写 {v} 的申请表", en: "{v} — application form" },
  ap_s_opening: { zh: "正在打开申请页", en: "Opening the application page" },
  ap_s_reading: { zh: "正在读取表单字段", en: "Reading the form fields" },
  ap_s_thinking: { zh: "正在根据简历生成每一项", en: "Drafting each answer from your resume" },
  ap_s_filling: { zh: "正在填写表单", en: "Filling in the form" },
  ap_s_attaching: { zh: "正在上传简历附件", en: "Uploading your resume" },
  ap_progress: { zh: "申请表填写进度", en: "Application form progress" },
  ap_step_access: { zh: "网页授权", en: "Page access" },
  ap_step_open: { zh: "打开原网页", en: "Open original page" },
  ap_step_read: { zh: "识别申请表", en: "Detect form" },
  ap_step_fill: { zh: "填写内容", en: "Fill answers" },
  ap_step_review: { zh: "核对并提交", en: "Review and submit" },
  ap_state_disconnected: { zh: "未连接", en: "Not connected" },
  ap_state_waiting_access: { zh: "待授权", en: "Waiting for access" },
  ap_state_waiting_login: { zh: "等待你登录", en: "Waiting for sign-in" },
  ap_state_waiting_verification: { zh: "等待你验证", en: "Waiting for verification" },
  ap_state_processing: { zh: "处理中", en: "In progress" },
  ap_state_waiting_you: { zh: "待你确认", en: "Waiting for you" },
  ap_state_failed: { zh: "需要处理", en: "Needs attention" },
  ap_state_done: { zh: "已完成", en: "Complete" },
  /* 收尾那两句。它们和上面几条一起，由 lib/auto-apply.ts 注到招聘网站那一页的标牌上 */
  ap_s_review: { zh: "填写完成，请核对后自行提交", en: "Filled in — review it, then submit it yourself" },
  ap_s_review_left: { zh: "填写完成，仍有几项需要你手动确认", en: "Filled in — a few fields still need you" },
  /* 标签栏上那一格：我们开的页面归在一个自己的分组里，分组标题就写在标签栏上。
     它和上面那几句说的是同一件事，但要短得多——标题挤在他自己的标签中间，写长了会把
     别的标签挤窄，所以每条只留一个图标加四五个字。图标是给余光看的：读表、拟答、填写
     都是信筒，轮到他动手换成手，全部填完换成勾，不必读完那行字就知道该不该回来。 */
  ap_g_opening: { zh: "📮 正在打开", en: "📮 Opening" },
  ap_g_reading: { zh: "📮 正在读表单", en: "📮 Reading form" },
  ap_g_thinking: { zh: "📮 正在拟答案", en: "📮 Drafting" },
  ap_g_filling: { zh: "📮 正在填写", en: "📮 Filling in" },
  ap_g_attaching: { zh: "📮 正在上传简历", en: "📮 Attaching CV" },
  ap_g_filled: { zh: "📮 已填 {n} 格", en: "📮 {n} filled" },
  ap_g_done: { zh: "✅ 已填 {n} 格", en: "✅ {n} filled" },
  ap_g_needsyou: { zh: "✋ 等你确认", en: "✋ Your turn" },
  ap_g_blocked: { zh: "✋ 等你接手", en: "✋ Over to you" },
  ap_filled: { zh: "已填写 {n}／{m} 项", en: "{n} of {m} fields filled" },
  ap_left: { zh: "{n} 项需要你补充", en: "{n} fields need you" },
  ap_required: { zh: "必填", en: "Required" },
  ap_empty: { zh: "未填写", en: "Not filled" },
  ap_change: { zh: "修改", en: "Edit" },
  ap_pick_one: { zh: "请选择", en: "Select" },
  ap_fill_again: { zh: "重新填写", en: "Refill" },
  ap_filling_one: { zh: "填写中", en: "Filling" },
  ap_skipped: { zh: "此项未填写，需要你手动完成", en: "Not filled — please complete this one yourself" },
  /* 终点。动词是「切过去」不是「投递」：这一步只是把那一页交到他手里 */
  ap_handoff: { zh: "打开申请页", en: "Open the application" },
  ap_take_over: { zh: "打开原网页，手动继续", en: "Open the original page" },
  ap_take_over_hint: {
    zh: "已打开原招聘页。请先完成登录、验证或网站不兼容的部分，再回到 Greenroom。",
    en: "The original job page is open. Complete any login, verification, or unsupported steps there, then return to Greenroom.",
  },
  /* 第三方招聘站的登录/验证码属于可恢复的人工步骤，不是失败。账号凭据始终只输入到
     招聘站自己的 origin；Greenroom 只复检那道门是否消失，不读取或保存凭据。 */
  ap_account_h: { zh: "先登录 {host}", en: "Sign in to {host}" },
  ap_account_body: {
    zh: "请在招聘网站自己的页面完成登录或注册。账号、密码和验证码不会经过 Greenroom；完成后，本次填写会从当前页面继续。",
    en: "Sign in or register on the hiring site's own page. Your account, password, and verification codes never pass through Greenroom. This run will continue from the same page when you're done.",
  },
  ap_account_open: { zh: "前往登录", en: "Open sign-in page" },
  ap_captcha_h: { zh: "完成 {host} 的人机验证", en: "Complete verification on {host}" },
  ap_captcha_body: {
    zh: "验证只能由你本人完成。当前页面和已填写内容会保留；验证通过后，本次填写会从这里继续。",
    en: "Only you can complete this verification. The current page and filled answers stay in place, and this run will continue from here afterward.",
  },
  ap_captcha_open: { zh: "前往验证", en: "Open verification page" },
  ap_entry_h: { zh: "继续进入 {host} 的申请表", en: "Continue to the application on {host}" },
  ap_entry_body: {
    zh: "助手已检查所有可操作入口，但页面没有出现可验证变化。当前页面和进度会保留；请在招聘网站上进入申请表，检测到后会自动继续填写。",
    en: "The assistant tried every actionable entry, but the page did not show a verifiable change. The current page and progress stay in place. Open the application on the hiring site and filling will resume automatically.",
  },
  ap_entry_open: { zh: "打开当前页面", en: "Open current page" },
  ap_userstep_waiting: {
    zh: "正在等待你完成操作。完成后会自动继续；如果招聘网站还提示“继续”或“返回”，请先在该页面完成。",
    en: "Waiting for you. This run resumes automatically; if the hiring site still shows Continue or Return, complete that step there first.",
  },
  ap_userstep_check: { zh: "我已完成，立即检查", en: "I'm done — check now" },
  ap_userstep_resuming: { zh: "已检测到完成，正在继续填写", en: "Done — resuming the form" },
  ap_userstep_timeout: {
    zh: "尚未检测到完成。页面和进度仍保留；请确认招聘网站已回到申请流程，再重新检查。",
    en: "Completion hasn't been detected yet. Your page and progress are still preserved. Return to the application flow on the hiring site, then check again.",
  },
  /* 「收起」和「不投了」是两件事，所以是两颗按钮。原来只有一颗「取消」，叉号做的
     又是同一件事——想先去干点别的，只能让这次代填作废。 */
  ap_minimize: { zh: "收起", en: "Minimize" },
  ap_cancel_run: { zh: "停止填写", en: "Stop filling" },
  ap_you_submit: {
    zh: "填写完成后请核对无误，并由你本人提交。",
    en: "Review the answers and submit the form yourself.",
  },
  /* 交接那一刻只说做完了什么，不说状态变成了什么。原来这一句写着「状态更新为已投递」,
     而那一刻表单还摆在屏幕上、提交键一次没被按过——这一句自己承认了这次状态写入的
     依据只是「已打开申请页」。 */
  ap_handed: { zh: "申请表已填好，页面已切到你面前", en: "The form is filled — the tab is in front of you" },
  ap_handed_h: { zh: "申请表已填好，页面在你面前", en: "Filled in — the tab is in front of you" },
  ap_handed_ask: {
    zh: "核对无误后由你自己按提交。提交完回来说一声，这条机会才会记成已投递。",
    en: "Review it and submit it yourself. Tell us once you have, and we'll mark this one applied.",
  },
  ap_handed_yes: { zh: "我已提交", en: "I submitted it" },
  ap_handed_no: { zh: "还没提交", en: "Not yet" },
  ap_marked_applied: { zh: "已记为投递", en: "Marked as applied" },
  /* 申请页自己显示了提交成功。这是唯一可查证的投递证据 */
  ap_page_sent: { zh: "申请页显示已提交", en: "The page reports it as submitted" },
  ap_page_sent_sub: {
    zh: "当前申请页已显示提交成功提示，确认后将标记为已投递。",
    en: "The application page shows a submission confirmation. Confirm to mark this role as applied.",
  },
  ap_submitted: { zh: "已记为投递，依据是申请页的提交回执", en: "Marked as applied — the page confirmed the submission" },
  /* 作战室与管线上那枚徽章：填好了但他还没说投没投 */
  opp_handed_badge: { zh: "已填好，待你提交", en: "Filled — waiting on you" },
  ap_failed: { zh: "未能开始填写申请表", en: "Couldn't start filling the form" },
  /* 卡住的每一种各说各的话，并且各自给出下一步 */
  ap_b_noext: { zh: "需要先安装浏览器扩展。申请表在你自己的浏览器中填写。", en: "Install the browser extension first — the form is filled in your own browser." },
  ap_b_oldext: { zh: "浏览器扩展版本过低，请更新后重试。", en: "The browser extension is out of date — please update it." },
  ap_b_nomod: { zh: "该网站的申请表适配尚未就绪。", en: "Support for this site's application form isn't ready yet." },
  ap_b_noada: { zh: "暂不支持该网站的申请表。", en: "This site isn't supported yet." },
  ap_b_captcha: { zh: "页面出现人机验证，需要你手动完成。", en: "The page shows a human verification step — please complete it yourself." },
  ap_b_account: { zh: "该网站需要先登录或注册账号，请你手动完成。", en: "This site requires you to log in or register first." },
  ap_b_closed: { zh: "该岗位已停止接收申请。", en: "This posting is no longer accepting applications." },
  ap_b_noform: { zh: "该页面没有申请表。", en: "There's no application form on this page." },
  ap_b_timeout: { zh: "申请表加载超时。", en: "The form didn't load in time." },
  ap_b_stalled: { zh: "页面没有响应申请入口，当前页面已保留。", en: "The page did not respond to its application entry. The current page has been preserved." },
  ap_b_noresume: { zh: "工作台中还没有简历，无法上传附件。", en: "No resume in your workspace, so there's nothing to attach." },
  ap_b_needsyou: { zh: "以下几项需要你补充。", en: "The fields below need your input." },
  /* 整次代填开不了头：这条机会连岗位链接都没有 */
  ap_no_url: {
    zh: "该机会没有岗位链接，无法打开申请页",
    en: "This opportunity has no job link, so the application page can't be opened",
  },
  /* 「过目」那一屏上，某一格为什么没填上。原来这十来句写死在 lib/auto-apply.ts 的
     reasonText 里，英文界面下逐格冒中文；现在那个函数返回下面这些键。 */
  ap_r_combobox: {
    zh: "此项为网站自定义下拉，暂无法自动展开，请手动选择",
    en: "This is a custom dropdown that can't be opened automatically — please choose it yourself",
  },
  ap_r_ambiguous: {
    zh: "有多个选项与建议值匹配，未代为选择，请手动确认",
    en: "Several options match the suggested value — nothing was selected, please confirm which one",
  },
  ap_r_nomenu: { zh: "此项下拉无法展开，请手动选择", en: "This dropdown wouldn't open — please choose it yourself" },
  ap_r_menushape: {
    zh: "此项下拉的结构无法确认，未做操作，请手动选择",
    en: "The shape of this dropdown couldn't be confirmed — nothing was changed, please choose it yourself",
  },
  ap_r_wiped: { zh: "填写后被网站清空，请手动填写", en: "The site cleared it after it was filled in — please enter it yourself" },
  ap_r_nooption: { zh: "选项中没有匹配项，请手动选择", en: "None of the options match — please choose one yourself" },
  ap_r_typefirst: {
    zh: "此项需先输入关键词才会出现候选，请手动选择",
    en: "This field only offers options after you type a keyword — please choose it yourself",
  },
  ap_r_readonly: { zh: "此项不可修改", en: "This field can't be edited" },
  ap_r_gone: { zh: "此项已从页面上消失", en: "This field is no longer on the page" },
  ap_r_needsyou: { zh: "这一项只有你自己答得了", en: "Only you can answer this one" },
  ap_r_unhandled: {
    zh: "未能根据现有材料完成此项，请核对补充",
    en: "This field couldn't be completed from the available information — please review it",
  },
  ap_r_wontsubmit: {
    zh: "这是提交键，最后一下要你自己按",
    en: "That is the submit button — the final click is yours to make",
  },
  ap_r_password: { zh: "密码只能你自己填", en: "Only you can enter a password" },
  ap_r_unknown: { zh: "未能填写", en: "Couldn't be filled in" },
  /* 验证码只有他收得到，跟「敏感信息」是两件事，话不能混着说 */
  ap_r_captcha: {
    zh: "验证码只有你收得到，请你自己填",
    en: "Only you receive the code — please enter it yourself",
  },
  /* 勾同意是法律行为，不是一格待填的空 */
  ap_r_consent: {
    zh: "同意条款要由你本人勾选",
    en: "Agreeing to the terms is yours to tick",
  },
  /* 性别、民族、政治面貌、婚育这一类：认出来、标出来、空着交给他 */
  ap_r_sensitive: {
    zh: "此项涉及个人敏感信息，请由你本人填写",
    en: "This asks for sensitive personal information — please fill it in yourself",
  },
  /* 简历附件那一格。和 ap_b_noresume 说的是同一件事，口径跟着它走 */
  ap_r_noresume_file: {
    zh: "工作台中还没有简历，请手动选择文件",
    en: "No resume in your workspace — please choose a file yourself",
  },
  /* 装法收进一句，长的那一版进帮助。原来这里是四行橙字，讲开发者模式、加载已解压的
     扩展程序、支持哪些浏览器；每个进来的人都要读一遍，读完照样得自己点。 */
  conn_ext_install: {
    zh: "下载并解压后，在浏览器扩展页开启开发者模式加载。",
    en: "Download and unzip it, then load it from your browser's extensions page with developer mode on.",
  },
  /* 连不上时只说两件事：现在连不了，以及不连也能办这件事（把邮件粘进来）。
     原来还教用户去 Google Cloud 建 OAuth 客户端 ID —— 那是部署方做一次的事。 */
  /* 「不连账号也能把邮件贴进去」这条退路写在管线的「更新进度」那一屏上，
     人在那儿才用得着；摆在这里只是把一句提示撑成三行。 */

  sync_title: { zh: "跨设备同步", en: "Cross-device sync" },
  sync_state_off: { zh: "未开启", en: "Off" },
  sync_state_syncing: { zh: "同步中", en: "Syncing" },
  sync_state_pending: { zh: "有更改待同步", en: "Changes waiting to sync" },
  sync_state_checking: { zh: "正在检查云端更新", en: "Checking cloud updates" },
  sync_state_receiving: { zh: "正在接收更新 {done}/{total}", en: "Receiving updates {done}/{total}" },
  sync_state_saving: { zh: "正在保存到云端", en: "Saving to cloud" },
  sync_e_capacity: { zh: "云端存储空间不足，更改仍保留在此设备。请导出并整理资料后重试。", en: "Cloud storage is full. Changes remain on this device. Export and organize your files, then retry." },
  sync_state_ok: { zh: "已同步", en: "In sync" },
  sync_state_error: { zh: "等待重试", en: "Retrying" },
  sync_now: { zh: "立即同步", en: "Sync now" },
  sync_last: { zh: "上次同步 {t}", en: "Last synced {t}" },
  /* 同步失败时状态行下面那一句。原来贴的是 lib/sync.ts 里写给日志看的中文
     （「还没登录」「重新登录一次」），英文界面下照样是中文。按失败种类取这三条；
     server 那一档仍显示后端自己说的话——那是外部信息，翻不了也不该编。 */
  sync_e_nosession: { zh: "登录状态已失效，请重新登录", en: "Your session has expired — please log in again" },
  sync_e_notables: { zh: "云端同步表尚未建立", en: "The cloud sync tables haven't been created yet" },
  sync_e_offline: {
    zh: "当前改动已保存在本机，正在自动重试云同步。",
    en: "Your changes are saved on this device. Cloud sync will retry automatically.",
  },
  sync_e_server: {
    zh: "当前改动已保存在本机，正在自动重试云同步。",
    en: "Your changes are saved on this device. Cloud sync will retry automatically.",
  },
  /* 存储归我们，建表也归我们。这一条是我们那头出问题时说给用户听的：
     该说的只有「东西没丢、不用你做什么」，不是叫他去 Supabase 执行 SQL。 */
  sync_broken: {
    zh: "云端暂时无法写入，当前改动尚未同步到账号。这是服务端的问题，稍后会自动重试。",
    en: "The cloud is temporarily unavailable, so these changes have not reached your account yet. This is on our side and will retry automatically.",
  },
  /* 只差存大件那张表时说的话。机会、简历、外观照常跟着账号走，所以不能笼统说
     「同步失败」；但对话和材料这会儿确实只在这台上，得说明白。 */
  sync_docs_missing: {
    zh: "对话记录、定制简历和上一轮找岗位的结果暂未完成云端同步，其余内容正常。这是服务端问题，无需你处理。",
    en: "Conversations, tailored resumes, and your last job search have not finished syncing; everything else is current. This is on our side and needs no action from you.",
  },

  /* ── 落地页（2026.08.11 重做）：首屏、展示台、实时提词演示的台词 ─────────
     价目相关的词条不在这里，四档共用订阅页那一套（见 lib/plans.ts）。 */
  dm_a1: {
    zh: `【开场这样说】我们当时没有评测集，先用人工抽检把明显错的那类挡在上线之前。
- 三个人两周做了 **两百条** 人工抽检，覆盖用户问得最多的六类问题。
- 错得最多的是**该有的信息没给全**，不是胡说，所以先补的是提示词里的必填项。
- 没做自动评测是因为当时没有标注预算，先用人工换时间，上线之后才补上。`,
    en: `We had no eval set at the time, so we used manual review to keep the clearly broken answers out.
- Three of us reviewed **200 answers** in two weeks, covering the six questions users asked most.
- The most common failure was **missing information**, not made-up facts, so we fixed the required fields in the prompt first.
- We skipped automated eval because there was no labeling budget. We traded people's time for speed and added it after launch.`,
  },
  dm_a2: {
    zh: `【开场这样说】不是算出来的，是抽到不再出现新错法就停。
- 前八十条里冒出五类错，后一百二十条只多出一类。
- 所以停在两百，剩下的力气拿去修，而不是继续抽。`,
    en: `It wasn't a calculation. We stopped when new failure types stopped appearing.
- The first 80 answers surfaced five kinds of failure. The next 120 added only one more.
- So we stopped at 200 and spent the remaining time fixing rather than sampling.`,
  },
  dm_q1: {
    zh: "上线之前，你们怎么确认模型的输出是能给用户看的？",
    en: "Before launch, how did you make sure the model output was good enough to ship?",
  },
  dm_q2: {
    zh: "那你怎么判断两百条就够了？",
    en: "How did you decide 200 was enough?",
  },
  dm_role: { zh: "腾讯 大模型平台产品经理", en: "Databricks, Mosaic AI PM" },
  dm_x1: {
    zh: `【开场这样说】两周三个人，大概占了我们那个迭代四分之一的人力。
- 值得，因为它挡住的是会直接退订的那类错。
- 后来自动评测上了，人工抽检降到每周一次做校准。`,
    en: `Two weeks for three people, roughly a quarter of that iteration's capacity.
- Worth it: the errors it caught were the kind that make people cancel.
- Once automated eval landed, manual review dropped to a weekly calibration pass.`,
  },
  dm_x1_k: { zh: "如果追问成本", en: "If they push on cost" },
  lp_footer_nav: { zh: "页脚导航", en: "Footer navigation" },
  /* 首页大标由 owner 定稿，逐字采用。中间的换行靠 .lp-h1 的
     white-space: pre-line 生效：宽屏显示两行，窄屏再自然折行。 */
  lp_h1_one: {
      zh: "Greenroom 是你的面试一站式工作台，基于 Agentic AI 技术打造，\n从写简历、找岗位、准备面试，一路陪伴你拿下 offer。", // copy-ok owner 定稿的宣传语
    en: "Greenroom is your all-in-one interview workspace, built on agentic AI.\nResume, job search, interview prep, all the way to the offer.",
  },
  lp_have_account: { zh: "已有账号？", en: "Already have an account?" },
  lp_lang_label: { zh: "界面语言", en: "Interface language" },
  lp_nav_main: { zh: "站内导航", en: "Site navigation" },
  lp_nav_plans: { zh: "价格", en: "Pricing" },
  lp_plans_t: { zh: "按需选择求职方案", en: "Choose a plan for your needs" },
  lp_sign_in: { zh: "登录", en: "Log in" },
  lp_work_intro_b: {
    zh: "查找岗位、管理机会、准备简历、练习面试，并在面试后复盘。相关资料与进展集中保存，便于随时查看和继续准备。",
    en: "Find roles, track opportunities, prepare your resume, practise interviews, and review how each interview went. Keep your materials and progress together so you can return to them whenever you need.",
  },
  lp_work_intro_t: { zh: "在一个工作台中，完成求职准备", en: "Prepare for your job search in one workspace" },
  rl_frame_title: { zh: "Greenroom 工作台（示例数据）", en: "Greenroom workspace (sample data)" },
  rl_live_note: {
    zh: "上方是真实产品，用的是示例工作台的数据，仅供演示。正式使用请打开应用。",
    en: "This is the real product, running on sample workspace data. It is a demo only — open the product to use it.",
  },
  rl_open_product: { zh: "进入工作台", en: "Open workspace" },
  rl_tabs_label: { zh: "选择要看的功能", en: "Pick a feature to see" },
  st_main: { zh: "Greenroom 工作台", en: "Greenroom workspace" },
  st_side: { zh: "第二块屏幕，实时提词", en: "Second screen — prompter" },
  lp_see_pricing: { zh: "查看计价明细", en: "See pricing" },
  /* 岗位覆盖这一节。数字由页面从目录实算后代入，不写死在文案里。 */
  lp_reach_t: { zh: "从目标岗位出发，做好求职准备", en: "Prepare for the role you want" },
  /* 行业、岗位族与岗位数量由目录实算代入。 */
  lp_reach_b: {
    zh: "覆盖 {industries} 个行业、{families} 个岗位族和 {roles} 个岗位，帮助你了解岗位职责与职级要求。围绕目标岗位修改简历、练习面试，并结合回答反馈复盘改进。",
    en: "Explore {roles} roles across {industries} industries and {families} role families to understand responsibilities and expectations at each level. Tailor your resume, practise interviews, and use feedback on your answers to improve your preparation for your target role.",
  },
  lp_reach_wall: { zh: "岗位卡片示例", en: "Sample role cards" },
  lp_reach_inds: { zh: "按行业筛选岗位卡片", en: "Filter the cards by industry" },
  lp_reach_reset: { zh: "全部行业", en: "All industries" },
  /* 下面两条只给构建出来的静态页用（scripts/build-seo.mjs）：那一页没有交互，
     所以标题要像标题，不能沿用界面上「按行业筛岗位卡」这种带动作的说法。 */
  seo_reach_names: { zh: "全部岗位名单", en: "Every role in the catalogue" },
  seo_reach_inds: { zh: "各行业的岗位数", en: "Roles per industry" },
  /* 卡片上只有数字和行业名，单位留给读屏软件念，界面上重复十四遍「个岗位」是噪音。 */
  lp_reach_all: { zh: "个岗位，分布在 {industries} 个行业", en: "roles, across {industries} industries" },
  lp_reach_one: { zh: "个岗位属于{industry}", en: "roles in {industry}" },
  lp_w_disc_b: {
    zh: "按方向、地点与偏好搜索公开岗位，并结合你的经历评估匹配度，让更合适的机会排在前面。",
    en: "Search public roles by direction, location, and preferences, then rank them against your experience.",
  },
  lp_w_disc_t: {
    zh: "优先查看更匹配的岗位。",
    en: "Start with the best-matched roles.",
  },
  lp_w_studio_b: {
    zh: "逐条对照岗位要求与个人经历，审阅每项建议。保留、调整或撤回，都由你决定。",
    en: "Review each suggestion against the role and your experience, then keep, revise, or revert it line by line.",
  },
  lp_w_studio_t: {
    zh: "每项修改，都有明确依据。",
    en: "Every edit comes with a reason.",
  },

  /* 岗位匹配度与按岗位重排（components/ResumeFit.tsx）。
     两件事共用一个面板，所以文案也放在一段里 */
  rfit_menu: { zh: "匹配度与排序", en: "Match & order" },
  rfit_title: { zh: "岗位匹配度", en: "Job match" },
  rfit_pick_job: { zh: "先选一个目标岗位，再来看匹配度。", en: "Pick a target job first." },
  rfit_need_resume: { zh: "还没有简历原文，先导入一份再来比对。", en: "No resume yet — import one to compare against." },
  rfit_run: { zh: "逐条比对", en: "Compare line by line" },
  rfit_run_hint: {
    zh: "从招聘正文中提取要求清单，逐条比对你的简历。分数由命中情况计算得出，不由模型直接给出。",
    en: "Requirements are extracted from the posting and checked one by one against your resume. The score is computed from what matches, not produced directly by the model.",
  },
  rfit_working: { zh: "比对中", en: "Comparing" },
  rfit_again: { zh: "重新比对", en: "Compare again" },
  rfit_unknown_h: { zh: "无法判断", en: "Not enough to judge" },
  rfit_unknown_d: {
    zh: "招聘正文中没有可提取的具体要求。此时给出的任何百分比都没有依据。",
    en: "No concrete requirement could be extracted from the posting. Any percentage here would have no basis.",
  },
  rfit_basis: {
    zh: "共 {n} 条要求：对上 {a} 条，部分符合 {b} 条，缺 {c} 条",
    en: "{n} requirements — {a} met, {b} partial, {c} missing",
  },
  rfit_cap_must: { zh: "必须项里缺了一条，总分按 70 封顶。", en: "A must-have is missing, so the score is capped at 70." },
  rfit_cap_gate: { zh: "硬门槛没过，总分按 45 封顶。", en: "A hard requirement isn't met, so the score is capped at 45." },
  rfit_from_reuse: { zh: "沿用这条机会已有的逐条比对结果，未重新分析", en: "Computed from this job's existing line-by-line comparison — no new analysis" },
  rfit_from_model: { zh: "本次逐条比对的结果", en: "Compared just now" },
  rfit_top_gap: { zh: "最大的缺口", en: "Biggest gap" },
  rfit_hits_h: { zh: "对上的", en: "What lines up" },
  rfit_gaps_h: { zh: "缺口（最大的排在最前）", en: "Gaps (biggest first)" },
  rfit_no_gap: { zh: "没有明显缺口。", en: "No obvious gaps." },
  rfit_w_must: { zh: "必须", en: "Must" },
  rfit_w_strong: { zh: "重要", en: "Key" },
  rfit_w_nice: { zh: "加分", en: "Bonus" },
  rfit_gate_years: { zh: "年限", en: "Years" },
  rfit_gate_degree: { zh: "学历", en: "Degree" },
  rfit_gate_location: { zh: "地点", en: "Location" },
  rfit_gate_pass: { zh: "符合要求", en: "Meets criteria" },
  rfit_gate_fail: { zh: "存在差距", en: "Gap identified" },
  rfit_gate_unknown: { zh: "简历未体现", en: "Not stated in resume" },
  rfit_sort_h: { zh: "按这个岗位重排", en: "Reorder for this job" },
  rfit_sort_lede: {
    zh: "只调整顺序和显隐，不改动一个字。需要改写请用「针对这个岗位改写」。",
    en: "Order and visibility only — not one word is rewritten. Rewriting lives under “Tailor to this job”.",
  },
  rfit_sort_none: { zh: "现在这个顺序已经合适，没什么可动的。", en: "The current order already fits — nothing to move." },
  rfit_sort_sum: { zh: "{n} 段经历调整顺序，{m} 段建议在这一版中隐藏", en: "{n} entries reordered, {m} suggested to hide in this version" },
  rfit_sort_apply: { zh: "采纳这个顺序", en: "Use this order" },
  rfit_sort_undo: { zh: "撤回", en: "Undo" },
  rfit_sort_done: { zh: "已按这个岗位重排", en: "Reordered for this job" },
  rfit_hits_label: { zh: "命中", en: "Matches" },
  rfit_no_hit: { zh: "跟这个岗位对不上", en: "Nothing here matches this job" },
  rfit_moved_up: { zh: "前移 {n} 位", en: "up {n}" },
  rfit_moved_down: { zh: "后移 {n} 位", en: "down {n}" },
  rfit_will_hide: { zh: "这一版收起", en: "hidden here" },

  /* 机会管线的表格（components/PipelineTable.tsx）。
     这一屏是他自己的投递台账，文案一律用他会说出口的话：「按公司」「已逾期」
     「不低于」，不用「维度」「归因」这类表格软件的行话。 */
  pt_col_due: { zh: "截止", en: "Due" },
  pt_col_comp: { zh: "薪资", en: "Comp" },
  pt_col_city: { zh: "城市", en: "City" },
  pt_col_source: { zh: "来源", en: "Source" },
  pt_col_applied: { zh: "投递日", en: "Applied" },
  pt_col_tags: { zh: "标签", en: "Tags" },
  pt_col_note: { zh: "备注", en: "Notes" },
  pt_col_actions: { zh: "操作", en: "Actions" },

  pt_group: { zh: "分组", en: "Group" },
  pt_group_none: { zh: "不分组", en: "No grouping" },
  pt_group_stage: { zh: "按阶段", en: "By stage" },
  pt_group_company: { zh: "按公司", en: "By company" },
  pt_group_city: { zh: "按城市", en: "By city" },
  pt_group_fit: { zh: "按匹配档位", en: "By fit band" },
  pt_group_empty: { zh: "没填", en: "Not set" },
  pt_band_high: { zh: "85 分以上", en: "85 and up" },
  pt_band_good: { zh: "75 到 84", en: "75 to 84" },
  pt_band_mid: { zh: "65 到 74", en: "65 to 74" },
  pt_band_low: { zh: "65 分以下", en: "Under 65" },
  pt_band_none: { zh: "尚未评估", en: "Not scored" },

  pt_filter: { zh: "筛选", en: "Filter" },
  pt_filter_n: { zh: "筛选 {n}", en: "Filter {n}" },
  pt_cond_add: { zh: "加一条", en: "Add a condition" },
  pt_cond_none: { zh: "还没有条件。加一条，比如「匹配 不低于 70」。", en: "No conditions yet. Add one — say, fit at least 70." },
  pt_cond_clear: { zh: "全部清掉", en: "Clear all" },
  pt_cond_drop: { zh: "删掉这条", en: "Remove this condition" },
  pt_match_n: { zh: "{n} 条符合", en: "{n} matching" },
  pt_empty_filtered: { zh: "把条件放宽一点，或者全部清掉。", en: "Loosen a condition, or clear them all." },
  pt_op_field: { zh: "字段", en: "Field" },
  pt_op_op: { zh: "条件", en: "Condition" },
  pt_op_val: { zh: "值", en: "Value" },
  pt_op_in: { zh: "是其中之一", en: "is any of" },
  pt_op_notin: { zh: "不是其中之一", en: "is none of" },
  pt_op_gte: { zh: "不低于", en: "at least" },
  pt_op_lte: { zh: "不高于", en: "at most" },
  pt_op_unset: { zh: "未填写", en: "not set" },
  pt_op_has: { zh: "包含", en: "contains" },
  pt_op_hasnot: { zh: "不包含", en: "excludes" },
  pt_op_within: { zh: "剩余不足", en: "due within" },
  pt_op_overdue: { zh: "已经逾期", en: "overdue" },
  pt_op_is: { zh: "是", en: "is" },
  pt_days: { zh: "天", en: "days" },
  pt_val_wan: { zh: "万元", en: "in 10k CNY" },
  pt_f_origin: { zh: "来历", en: "Origin" },
  pt_origin_mine: { zh: "我添加的", en: "Added by me" },
  pt_origin_sample: { zh: "示例", en: "Sample" },

  pt_cols: { zh: "列", en: "Columns" },
  pt_cols_h: { zh: "显示哪些列", en: "Columns shown" },
  pt_cols_reset: { zh: "恢复默认", en: "Reset to default" },
  pt_resize: { zh: "拖动调整列宽", en: "Drag to resize" },
  pt_sort_by: { zh: "按{col}排序", en: "Sort by {col}" },
  pt_sort_none: { zh: "不排序", en: "Unsorted" },

  pt_views: { zh: "视图", en: "View" },
  pt_view_default: { zh: "默认视图", en: "Default view" },
  pt_view_save: { zh: "保存视图", en: "Save view" },
  pt_view_save_h: { zh: "给这套设置起个名字", en: "Name this view" },
  pt_view_name_ph: { zh: "比如：这周要跟进的", en: "e.g. Follow up this week" },
  pt_view_update: { zh: "更新这个视图", en: "Update this view" },
  pt_view_delete: { zh: "删掉这个视图", en: "Delete this view" },
  pt_view_saved: { zh: "视图已保存", en: "View saved" },
  pt_view_deleted: { zh: "视图已删除", en: "View deleted" },

  pt_sel_n: { zh: "选中 {n} 条", en: "{n} selected" },
  pt_sel_all: { zh: "全选", en: "Select all" },
  pt_sel_clear: { zh: "取消选择", en: "Clear selection" },
  pt_row_select: { zh: "选中这一行", en: "Select this row" },
  pt_bulk_stage: { zh: "改阶段", en: "Set stage" },
  pt_bulk_archive: { zh: "归档", en: "Archive" },
  pt_bulk_staged: { zh: "{n} 条改成「{s}」", en: "{n} moved to “{s}”" },
  pt_bulk_archived: { zh: "已归档 {n} 条", en: "Archived {n}" },
  /* 删除原来只长在「展开某一行之后的那块面板」里，要一条条点开才删得掉，选中一批
     也只能改阶段和归档。多出来几条不想要的，只能一条条点开——所以这里补上批量删除，
     每一行也给一个菜单。 */
  pt_bulk_delete: { zh: "删除", en: "Delete" },
  pt_bulk_delete_title: { zh: "删除选中的机会？", en: "Delete the selected opportunities?" },
  pt_bulk_delete_body: {
    zh: "将删除 {n} 条机会，连同它们的定制简历、面试记录和备注。此操作无法撤销。",
    en: "This deletes {n} opportunities along with their tailored resumes, interview notes, and comments. There is no undo.",
  },
  pt_bulk_deleted: { zh: "已删除 {n} 条", en: "Deleted {n}" },
  pt_row_more: { zh: "更多操作", en: "More actions" },
  pt_row_delete: { zh: "删除这条", en: "Delete this one" },

  pt_edit_cell: { zh: "编辑此单元格", en: "Edit this cell" },
  pt_next_ph: { zh: "写下一步做什么", en: "What happens next" },
  pt_note_ph: { zh: "添加备注", en: "Add a note" },
  pt_comp_ph: { zh: "比如 ¥60万–80万", en: "e.g. US$180k–220k" },
  pt_comp_approx: {
    zh: "约合 {v}，按 {d} 的汇率折算，仅用于排序和筛选。",
    en: "About {v}, converted at {d} rates — used only for sorting and filtering.",
  },
  pt_due_set: { zh: "设截止日", en: "Set a due date" },
  pt_due_today: { zh: "今天", en: "Today" },
  pt_due_tomorrow: { zh: "明天", en: "Tomorrow" },
  pt_due_clear: { zh: "清掉", en: "Clear" },
  pt_overdue: { zh: "逾期", en: "overdue" },
  pt_fit_matched: { zh: "对上的", en: "What lines up" },
  pt_fit_gap: { zh: "最大的缺口", en: "Biggest gap" },
  pt_prep: { zh: "准备面试", en: "Prep interview" },

  /* ---- 标签页标题 ------------------------------------------------------------
     多数屏直接用侧栏那一组 nav_* —— 标签页写的和面包屑写的是同一个屏名，本来就该
     一样。只有壳外那几屏和模拟间没有对应的 nav_*，在这里补。
     组装规则见下面 docTitle()。 */
  /* 落地页那一条就是 index.html 里那句写死的标题，一字不差：那句同时是 og:title 和
     没跑 JS 时的标签页标题，两处不该差一号标点。 */
  doc_landing: { zh: "Greenroom — AI 求职作战系统", en: "Greenroom — AI job-search command center" },
  doc_pricing: { zh: "订阅与计价", en: "Plans and pricing" },
  doc_onboarding: { zh: "开始设置", en: "Get set up" },
  /* 这个标题盖住候场、进行、复盘三个阶段，措辞保持阶段中立：
     候场时写「进行中」是不准确的。 */
  doc_mock_room: { zh: "模拟面试间", en: "Mock interview room" },
  kickoff_btn: { zh: "快速定制：简历 + 目标岗位", en: "Quick kickoff: Resume + JD" },
  kickoff_sub: { zh: "贴入岗位要求，一步完成匹配分析、简历改写与高频面试题", en: "Paste a JD for fit check, resume tailoring, and key questions in one step" },
  kickoff_resume_l: { zh: "个人简历", en: "Resume" },
  kickoff_resume_ph: { zh: "粘贴简历正文，将自动保存至简历工作室", en: "Paste resume text — saved automatically to Resume Studio" },
  kickoff_saved_ok: { zh: "已关联当前工作区简历，可直接开始", en: "Using your current workspace resume" },
  kickoff_use_saved: { zh: "使用已有简历", en: "Use saved resume" },
  kickoff_replace: { zh: "替换为新文本", en: "Paste another" },
  kickoff_jd_l: { zh: "目标岗位或链接", en: "Target JD or link" },
  kickoff_jd_ph: { zh: "粘贴岗位描述正文或企业官方招聘链接", en: "Paste job description text or an official posting URL" },
  kickoff_hint: { zh: "完成后自动同步至机会管线与简历工作室", en: "Automatically syncs to your pipeline and Resume Studio" },
  kickoff_go: { zh: "开始定制", en: "Start tailoring" },
  live_glance: { zh: "精简提词", en: "Glance" },
  live_full: { zh: "完整要点", en: "Full" },
  mock_apply_fixes: { zh: "带回简历与经历库", en: "Apply to resume & stories" },
};

/* ============================================================================
   标签页标题
   ----------------------------------------------------------------------------
   各条路由原来共用 index.html 里那一句写死的 <title>：多开几个标签、翻历史记录、
   看收藏夹，全是「Greenroom — AI 求职作战系统」，分不出哪个是哪个；英文界面下
   （html lang 已经正确切成 en）标签页也还是那句中文。

   为什么写在这个文件里：标题是文案，而且要跟着界面语言走 —— 这个 Provider 已经在
   管 <html lang>，标题是同一件事的另一半。它又坐在整棵树的根上，一处覆盖壳内壳外，
   不用去每一屏各挂一遍（那样漏一屏就没人发现）。

   为什么不用 useLocation：这个 Provider 坐在 BrowserRouter 外面（见 main.tsx），
   拿不到路由上下文。react-router 换页只走 history.pushState / replaceState 两个
   口子，加上前进后退的 popstate，三个加起来就是全部。包装时永远调回原函数、原样
   把返回值交出去，跳转行为一点不变；卸载时还原，不留全局补丁。
   ============================================================================ */

/** 从长到短匹配，第一条命中的算。壳内的未匹配地址落到最后那条 404。 */
const DOC_TITLES: [RegExp, string][] = [
  [/^\/login\/?$/, "auth_login_h"],
  [/^\/signup\/?$/, "auth_signup_h"],
  [/^\/pricing\/?$/, "doc_pricing"],
  [/^\/onboarding\/?$/, "doc_onboarding"],
  [/^\/second-device\/?$/, "hk_second"],
  [/^\/app\/pipeline/, "nav_pipeline"],
  [/^\/app\/discover/, "nav_discover"],
  [/^\/app\/opportunity\//, "nav_opportunity"],
  [/^\/app\/studio/, "nav_studio"],
  [/^\/app\/stories/, "nav_story"],
  [/^\/app\/atlas/, "nav_atlas"],
  /* room 要排在 mock 前面：/app/mock/room 也匹配 /app/mock */
  [/^\/app\/mock\/room/, "doc_mock_room"],
  [/^\/app\/mock/, "nav_mock"],
  [/^\/app\/live/, "nav_live"],
  [/^\/app\/settings\/account\/?$/, "set_account"],
  [/^\/app\/settings\/profile\/?$/, "set_profile"],
  [/^\/app\/settings\/appearance\/?$/, "set_appearance"],
  [/^\/app\/settings\/assistant\/?$/, "set_assistant"],
  [/^\/app\/settings\/plan\/?$/, "set_plan"],
  [/^\/app\/settings\/privacy\/?$/, "set_privacy"],
  [/^\/app\/settings\/shortcuts\/?$/, "set_shortcuts"],
  [/^\/app\/settings\/?$/, "settings"],
  [/^\/app\/?$/, "nav_command"],
  [/^\/app\//, "nav_command"],
  [/^\/?$/, "doc_landing"],
];

/** 这条地址该显示什么标题。落地页自己就是品牌那一句，不再缀一遍。 */
export function docTitle(lang: Lang, path: string): string {
  const hit = DOC_TITLES.find(([re]) => re.test(path));
  const key = hit ? hit[1] : "doc_landing";
  if (key === "doc_landing") return tr(lang, key);
  /* 屏名在前、品牌在后：标签窄的时候先被截掉的是右边，而人要认的是屏名。 */
  return tr(lang, key) + " — Greenroom";
}

function useDocTitle(lang: Lang) {
  useEffect(() => {
    const set = () => {
      document.title = docTitle(lang, window.location.pathname);
    };
    set();
    const origPush = history.pushState;
    const origReplace = history.replaceState;
    history.pushState = function (...args: Parameters<History["pushState"]>) {
      const r = origPush.apply(this, args);
      set();
      return r;
    };
    history.replaceState = function (...args: Parameters<History["replaceState"]>) {
      const r = origReplace.apply(this, args);
      set();
      return r;
    };
    window.addEventListener("popstate", set);
    return () => {
      history.pushState = origPush;
      history.replaceState = origReplace;
      window.removeEventListener("popstate", set);
    };
  }, [lang]);
}

const LangCtx = createContext<{ lang: Lang; setLang: (l: Lang) => void } | null>(null);

/** A local language scope with no persistence, account or document effects. */
export function LanguageScope({ lang, onChange, children }: {
  lang: Lang;
  onChange: (lang: Lang) => void;
  children: React.ReactNode;
}) {
  return <LangCtx.Provider value={{ lang, setLang: onChange }}>{children}</LangCtx.Provider>;
}

export function LangProvider({ children }: { children: React.ReactNode }) {
  const [lang, setLangState] = useState<Lang>(() => {
    const s = typeof localStorage !== "undefined" ? localStorage.getItem("gr_lang") : null;
    return s === "en" ? "en" : "zh";
  });
  const setLang = (l: Lang) => {
    setLangState(l);
    try {
      writeAccountCache("gr_lang", l);
    } catch {
      /* ignore */
    }
    /* 界面语言跟着账号走（见 lib/account-prefs.ts）。叫一声让自动同步早点开工 */
    touchAccountPrefs();
  };
  /* 另一台设备上换过语言：同步层写完 gr_lang 之后叫这一声，这里跟着换。
     下面那条 storage 监听管的是同源的别的文档（首屏那个 iframe、别的标签页），
     它收不到本文档自己写的那次，所以两条都要有。 */
  useEffect(
    () =>
      onAccountPrefsChange(() => {
        try {
          setLangState(localStorage.getItem("gr_lang") === "en" ? "en" : "zh");
        } catch {
          /* 隐私模式读不到：保持现状 */
        }
      }),
    []
  );
  useEffect(() => {
    document.documentElement.lang = lang === "zh" ? "zh-CN" : "en";
  }, [lang]);
  useDocTitle(lang);
  /* 别的同源文档改了语言，这边跟着换。
     首屏展示台里那份产品是同源 iframe：在落地页上切成英文，iframe 自己不会知道
     ——它只在挂载那一刻读过一次，于是外面整页英文、里面还是中文。storage 事件
     会发给除了改动者以外的所有同源文档，正好覆盖 iframe，也顺带把多标签页对齐。 */
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key !== "gr_lang") return;
      setLangState(e.newValue === "en" ? "en" : "zh");
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);
  return <LanguageScope lang={lang} onChange={setLang}>{children}</LanguageScope>;
}

/**
 * 取一条文案。组件里用下面的 useLang()，它就是包了一层的这个。
 * 直接暴露出来是给不在组件里的地方用：岗位地图那几张图的排版是纯函数算的，
 * 它们只拿到 lang，用不了 hook。
 */
export function tr(lang: Lang, key: string, vars?: Record<string, string | number>): string {
  const entry = D[key];
  let s = entry ? entry[lang] : key;
  if (vars) for (const k in vars) s = s.replace(`{${k}}`, String(vars[k]));
  return s;
}

export function useLang() {
  const c = useContext(LangCtx);
  const lang = c?.lang ?? "zh";
  const t = useMemo(
    () => (key: string, vars?: Record<string, string | number>) => tr(lang, key, vars),
    [lang]
  );
  return { lang, setLang: c?.setLang ?? (() => {}), t };
}
