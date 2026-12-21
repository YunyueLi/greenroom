/* 正文里的一条链接。
   ----------------------------------------------------------------------------
   长相：小图标 + 文案，绿色，下划线跟着悬停变实。绿色是全站唯一的强调色
   （见 tokens.css 顶部），外链不为自己另开一个色相。

   图标取不到就画通用地球，不留空位——一行里几条链接有的带图标有的不带，那一列就
   参差不齐。地球是「这是个网址」这件事本身的图标，它永远是对的。

   target=_blank 必须配 rel="noreferrer noopener"：noopener 挡住新页面通过
   window.opener 反向操作这一页，noreferrer 不把用户在看哪一屏告诉目标站点。
   正文里的链接可能来自模型输出，模型输出算不可信内容，这两个不是可选项。 */

import { useState } from "react";
import { Globe, Mail, TriangleAlert } from "lucide-react";
import type { Link } from "../lib/linkify";
import { siteIconUrl, markIconMissed } from "../lib/site-icon";
import { Hint } from "./primitives";

/** 图标边长。正文 14 号、行高 1.5 得 21 像素，14 的方块在这条基线上不顶行。 */
const ICON = 14;

export function LinkChip({ link }: { link: Link }) {
  const [src, setSrc] = useState(() => (link.kind === "mail" ? "" : siteIconUrl(link.host, link.suspicious)));

  const icon = src ? (
    <img
      className="lk-i"
      src={src}
      alt=""
      width={ICON}
      height={ICON}
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => {
        /* 取不到就换成地球，并把这个主机名压一天，免得同一屏里每条链接都去要一次
           404。这是有降级路径的失败，所以接住它。 */
        if (link.host) markIconMissed(link.host);
        setSrc("");
      }}
    />
  ) : link.kind === "mail" ? (
    <Mail className="lk-i" size={ICON} aria-hidden />
  ) : link.suspicious ? (
    <TriangleAlert className="lk-i is-warn" size={ICON} aria-hidden />
  ) : (
    <Globe className="lk-i" size={ICON} aria-hidden />
  );

  /* 文案里的路径截过，完整地址悬停时看得到——截断不该变成看不见真实目标。
     用站内那个深色浮层，不用浏览器自带的 title：自带的要等一秒多才出来、样式跟着
     系统走，而这一句是安全信息（点下去到底去哪儿），该第一时间看清。 */
  return (
    <Hint label={link.href} url delay={120}>
      <a
        className={`lk${link.suspicious ? " is-suspicious" : ""}`}
        href={link.href}
        target={link.kind === "mail" ? undefined : "_blank"}
        rel="noreferrer noopener"
      >
        {icon}
        <span className="lk-t">{link.label}</span>
      </a>
    </Hint>
  );
}
