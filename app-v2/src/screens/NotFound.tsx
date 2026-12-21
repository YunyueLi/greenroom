import { useNavigate } from "react-router-dom";
import { useLang } from "../i18n";
import { Button, EmptyState } from "../components/primitives";

/* 应用里走岔了的地址。原来 /app/* 未匹配会把人直接踢回营销首页——书签、旧链接、
   分享出去的地址一律变成断头路，而且人已经登录了却被扔出应用外面。
   现在留在壳里：左栏还在，一步就回得到指挥台。 */
export function NotFound() {
  const nav = useNavigate();
  const { t } = useLang();
  return (
    <div className="page">
      <EmptyState
        art="/art/empty-steps.png"
        artWebp="/art/empty-steps.webp"
        title={t("nf_h")}
        sub={t("nf_sub")}
        action={
          <Button variant="secondary" size="md" onClick={() => nav("/app")}>
            {t("nf_go")}
          </Button>
        }
      />
    </div>
  );
}
