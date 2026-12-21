/* Shared site navigation bar used by landing, pricing, legal, and manual pages. */
import { Link } from "react-router-dom";
import { Github, Menu } from "lucide-react";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { GreenroomDoor, GreenroomMark, Wordmark } from "./Brand";
import { useLang } from "../i18n";

const OSS_REPO = "https://github.com/YunyueLi/greenroom";
const MANUAL_HOME = "/manual/quickstart.html";

export function SiteNav({
  current,
  solid = false,
  door = false,
  home = false,
}: {
  current?: "product" | "plans" | "manual";
  solid?: boolean;
  door?: boolean;
  home?: boolean;
}) {
  const { t, lang } = useLang();
  /* 「产品」是落地页上的一节，没有独立页面：在落地页上是页内锚点，别的页先回首页。
     「价格」有独立的订阅页，一律指那儿 —— 原来它指落地页的 #plans，那一段只是四档
     的摘要，末尾还要再点一次「查看订阅页」才到真正能下单的地方；而页脚同一个词条
     指的就是 /pricing。同一个词在站里指两个去处，从手册或法务页点它更离谱：先被
     甩回落地页，滚到一段摘要，真页面还在下一跳。 */
  const work = home ? "#work" : "/#work";

  return (
    <header className={`lp-nav${solid ? " is-solid" : ""}`}>
      <div className="lp-nav-in">
        <Link to="/" className="lp-mark" aria-label={t("wordmark")}>
          {door ? <GreenroomDoor size={22} /> : <GreenroomMark size={22} />}
          <Wordmark />
        </Link>
        <nav className="lp-nav-mid" aria-label={t("lp_nav_main")}>
          <Link className="lp-nav-link" to={work} aria-current={current === "product" ? "page" : undefined}>
            {t("lp_product")}
          </Link>
          <Link className="lp-nav-link" to="/pricing" aria-current={current === "plans" ? "page" : undefined}>
            {t("lp_nav_plans")}
          </Link>
          <a className="lp-nav-link" href={MANUAL_HOME} aria-current={current === "manual" ? "page" : undefined}>
            {t("foot_manual")}
          </a>
        </nav>
        <div className="lp-nav-actions">
          <a
            className="lp-nav-link is-icon"
            href={OSS_REPO}
            target="_blank"
            rel="noreferrer"
            aria-label={t("lp_opensource")}
            title={t("lp_opensource")}
          >
            <Github size={17} />
          </a>
          {/* 所有页面都把「打开应用」指向产品本身。路由守卫统一判断登录态：已登录直接
              打开，未登录转到 /login 并保留 /app 作为 next，静态页与 React 页不再分叉。 */}
          <Link to="/app" className="lp-pill is-sm is-primary">
            {t("lp_open_app")}
          </Link>
          <div className="lp-nav-mobile">
            <DropdownMenu.Root modal={false}>
              <DropdownMenu.Trigger asChild><button type="button" className="lp-nav-menu-trigger" aria-label={lang === "zh" ? "打开网站导航" : "Open website navigation"}><Menu size={20} aria-hidden="true" /></button></DropdownMenu.Trigger>
              <DropdownMenu.Content className="lp-site-menu" align="end" sideOffset={12} collisionPadding={20}>
                <DropdownMenu.Item asChild><Link to={work}>{t("lp_product")}</Link></DropdownMenu.Item>
                <DropdownMenu.Item asChild><Link to="/pricing">{t("lp_nav_plans")}</Link></DropdownMenu.Item>
                <DropdownMenu.Item asChild><a href={MANUAL_HOME}>{t("foot_manual")}</a></DropdownMenu.Item>
                <DropdownMenu.Item asChild><a href={OSS_REPO} target="_blank" rel="noreferrer">GitHub</a></DropdownMenu.Item>
              </DropdownMenu.Content>
            </DropdownMenu.Root>
          </div>
        </div>
      </div>
    </header>
  );
}
