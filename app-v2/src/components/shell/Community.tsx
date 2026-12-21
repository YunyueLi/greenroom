import { useState, type RefObject } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import * as Menu from "@radix-ui/react-dropdown-menu";
import { Copy, Download, ExternalLink } from "lucide-react";
import { Button } from "../primitives";
import { DialogContent } from "../ui/Dialog";
import { useLang } from "../../i18n";

import discordIcon from "../../assets/community/discord.svg";
import qqIcon from "../../assets/community/qq.svg";
import wechatIcon from "../../assets/community/wechat.svg";

const BRAND_ICONS = { discord: discordIcon, qq: qqIcon, wechat: wechatIcon };
function CommunityIcon({ brand }: { brand: keyof typeof BRAND_ICONS }) {
  const mask = `url("${BRAND_ICONS[brand]}")`;
  return <span className="community-brand" aria-hidden="true" style={{ maskImage: mask, WebkitMaskImage: mask }} />;
}

export type CommunityChannel = "qq" | "wechat";
const GROUPS = {
  qq: { image: "/community/qq-1095914752.jpg", number: "1095914752" },
  wechat: { image: "/community/wechat-2026-09-23.jpg", validBefore: "2026-09-23" },
} as const;

export function CommunityItems({ onSelect }: { onSelect: (channel: CommunityChannel) => void }) {
  const { t } = useLang();
  return <>
    <Menu.Item asChild><a className="menu-item" href="https://discord.gg/PVJtekfWW" target="_blank" rel="noopener noreferrer">
      <CommunityIcon brand="discord" /><span className="grow">Discord</span><ExternalLink size={14} />
    </a></Menu.Item>
    <Menu.Item className="menu-item" onSelect={() => onSelect("qq")}><CommunityIcon brand="qq" /><span className="grow">{t("community_qq")}</span></Menu.Item>
    <Menu.Item className="menu-item" onSelect={() => onSelect("wechat")}><CommunityIcon brand="wechat" /><span className="grow">{t("community_wechat")}</span></Menu.Item>
  </>;
}

export function CommunityDialog({ channel, onClose, returnFocusRef }: {
  channel: CommunityChannel | null;
  onClose: () => void;
  returnFocusRef: RefObject<HTMLButtonElement>;
}) {
  const { t } = useLang();
  const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">("idle");
  const [imageFailed, setImageFailed] = useState(false);
  const close = () => { setCopyState("idle"); setImageFailed(false); onClose(); };
  const group = channel ? GROUPS[channel] : null;
  const expired = channel === "wechat" && new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Shanghai" }) >= GROUPS.wechat.validBefore;
  return <Dialog.Root open={!!channel} onOpenChange={(open) => { if (!open) close(); }}>
    {channel && group && <DialogContent className="community-dialog" title={t(channel === "qq" ? "community_qq" : "community_wechat")}
      closeLabel={t("close")} returnFocusRef={returnFocusRef}>
      <div className="community-content">
        {expired || imageFailed ? <p className="community-note" role="status">{t(expired ? "community_expired" : "community_image_failed")}</p> : <>
          <div className={`community-qr community-qr-${channel}`}>
            <img src={group.image} alt={t(channel === "qq" ? "community_qq_qr" : "community_wechat_qr")} onError={() => setImageFailed(true)} />
          </div>
          <p className="community-note">{t(channel === "qq" ? "community_scan_qq" : "community_scan_wechat")}</p>
        </>}
        {channel === "qq" ? <>
          <Button variant="ghost" size="sm" icon={<Copy size={14} />} onClick={async () => {
            try { await navigator.clipboard.writeText(GROUPS.qq.number); setCopyState("copied"); }
            catch { setCopyState("failed"); }
          }}>{t("community_group_number", { number: GROUPS.qq.number })}</Button>
          {copyState !== "idle" && <p className="community-note" role="status">{t(copyState === "copied" ? "copied" : "community_copy_failed")}</p>}
        </> : !expired && <p className="community-note community-expiry">{t("community_wechat_validity")}</p>}
        {!expired && !imageFailed && <a className="btn btn-secondary btn-sm community-download" href={group.image} download><Download size={14} />{t("community_save_qr")}</a>}
      </div>
    </DialogContent>}
  </Dialog.Root>;
}
