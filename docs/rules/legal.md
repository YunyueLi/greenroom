---
paths:
  - "docs/legal/**"
  - "scripts/build-legal.mjs"
  - "scripts/check-legal.mjs"
  - "app-v2/src/styles/landing.css"
---

# 法务页规范

- **静态独立构建**：隐私政策与服务条款归属官网，由 `scripts/build-legal.mjs` 从 `docs/legal/*.md` 编译为独立静态 HTML，无 JS 即可完整阅读。
- **视觉与导航对齐**：配色、字体栈、顶栏与页脚与 `app-v2/src/styles/landing.css` 的 `.lp` 体系严格一致，锁定浅色暖纸主题；顶栏字标和返回链接指向官网首页 `/`，右侧「打开应用」指向 `/login`，页脚当前项标记 `aria-current`。
- **内容完备性**：文档中保持正式发布态文案，中英双语版本结构对等、生效日期一致。
- **专用字体子集**：使用 EB Garamond 与思源宋体按实际字符生成 `legal/fonts/` 子集切片。
- **构建校验**：`scripts/check-legal.mjs` 挂在 `app-v2` 的 `predev` 与 `scripts/build-pages.sh`，中文内容同时接受 `scripts/check-copy.mjs` 检查。
