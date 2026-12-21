#!/usr/bin/env bash
set -euo pipefail

# 生成发到 greenroom.ungetsu.net 的静态产物（见 DEPLOYMENT.md）。
#
# Pages 只发布 app-v2 构建出来的当前产品。旧单文件控制台、迁移页及其运行时
# 已从仓库删除；旧 URL 只在 _redirects 中跳转到当前 /app。

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT="${1:-"$ROOT/dist/pages"}"
V2="$ROOT/app-v2"

rm -rf "$OUT"
mkdir -p "$OUT/brand"

copy_file() {
  local src="$1"
  local dst="${2:-$1}"
  if [ ! -f "$ROOT/$src" ]; then
    echo "missing required deploy asset: $src" >&2
    exit 1
  fi
  mkdir -p "$(dirname "$OUT/$dst")"
  cp "$ROOT/$src" "$OUT/$dst"
}

# 先放图标、字标和分享预览图。管理员界面已经合并进 V2 React 应用，不再单独发布
# admin.html；旧地址由 _redirects 永久跳转。网站不发布 Web App Manifest：
# Greenroom 当前只有 Web 产品，浏览器不得再把它包装成一个伪桌面客户端。
copy_file brand/favicon-32.png favicon-32.png
copy_file brand/og.png og.png
copy_file brand/icon-square.svg
copy_file brand/wordmark-ai.png

# 再构建 V2 铺到根目录。同名文件以 V2 为准（图标、清单都用新的那套）
if [ ! -d "$V2/node_modules" ]; then
  (cd "$V2" && npm ci)
fi
node "$ROOT/scripts/check-pages-auth-config.mjs" --test
node "$ROOT/scripts/check-pages-auth-config.mjs"
(cd "$V2" && npm run build)

# 登录配置在构建时注入（app-v2/.env.local，或者 CI 里的同名环境变量）。
# 少了它构建照样成功，产物照样能打开，登录页也照样画出来——按下「登录」才报
# 「我们那头的问题」。2026.08.14 就是这么把线上登录弄哑的：在一个临时工作树里直接
# 构建部署，那里没有 .env.local，于是发出去一份谁也登不进的站，隔了两次发布才发现。
# 所以这里检产物：包里必须包含本次构建选择的登录地址。
AUTH_ENDPOINT="$(cd "$V2" && node --input-type=module -e 'import { loadEnv } from "vite"; const e=loadEnv("production",process.cwd(),"VITE_"); process.stdout.write((e.VITE_CLOUD_AUTH_URL || "").replace(/\/+$/, ""));')"
if [ -z "$AUTH_ENDPOINT" ] || ! grep -rFqs "$AUTH_ENDPOINT" "$V2/dist/assets" 2>/dev/null; then
  echo "构建产物里没有云端地址：登录和跨设备同步会全哑。" >&2
  echo "请恢复已核验的 VITE_CLOUD_AUTH_URL 再重来。" >&2
  exit 1
fi

cp -R "$V2/dist/." "$OUT/"

# 连接器那些按需下载的模块不在这里编：它们由 app-v2 的 prebuild 编进 public/，
# vite build 顺手带进 dist。放在那一步而不是这一步，是为了让开发服务器也拿得到
# ——否则目录页在本地永远是空的，那种「只有发出去才看得见」的差别最后总是靠线上
# 事故发现。清单校验（包含几条规则、覆盖多少家、上次核对是哪天，这三句会原样显示
# 给用户）跟着一起跑，不合格构建就停。

# 隐私政策与服务条款：从 docs/legal 渲染成静态页随站发布（gen-manual-facts 已由 app-v2 prebuild 校验）。
node "$ROOT/scripts/build-legal.mjs"
node "$ROOT/scripts/check-legal.mjs"

# 收录底座：把对外那几页预渲染成带正文的静态 HTML（V2 是客户端渲染，爬虫本来读到的
# 是一个空 #root），并生成 robots.txt / sitemap.xml / llms.txt。要排在 build-legal
# 后面：sitemap 里要列法律那四页。说明见 scripts/build-seo.mjs 文件头。
node "$ROOT/scripts/build-seo.mjs" "$OUT"
# 卡口：三处「哪六条功能、摆哪三档、列哪几条问答」的清单必须一致，产物里预渲染的
# 正文必须真的在。预渲染坏掉的样子是静默的——构建照样成功、人照样看不出区别，
# 只有爬虫读到空壳，所以这里按字数卡一道。
node "$ROOT/scripts/check-seo.mjs" "$OUT"

# 没有 404.html：Cloudflare Pages 找不到文件时会回落到 index.html，前端路由才走得通
copy_file config/pages/_headers _headers
copy_file config/pages/_redirects _redirects

# 浏览器助手打成压缩包一起发出去。没有这一步，界面上让人「选这份代码里的 extension
# 目录」就只有克隆过仓库的人做得到，其他人根本拿不到那个目录。Chrome 装未上架的扩展
# 必须给一个文件夹，所以给压缩包、让人解压后选，是目前唯一走得通的路。
if [ -d "$ROOT/extension" ]; then
  node "$ROOT/scripts/package-artifact.mjs" extension-local "$OUT/greenroom-extension.zip"

  # 上架用的那一份另打一次：应用商店要求 manifest.json 就在压缩包根目录，
  # 上面那份根目录下是 extension/ 目录（本地加载要的正是一个目录），传上去会被判无效。
  # 放在 dist 下、不进 $OUT——它是提交商店时用的，不该跟着站点发出去。
  node "$ROOT/scripts/package-artifact.mjs" extension-store "$ROOT/dist/greenroom-extension-store.zip"
fi

find "$OUT" -type f | sort
