import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import * as Dialog from "@radix-ui/react-dialog";
import { useState } from "react";
import { Check, ChevronDown, X } from "lucide-react";
import { useLang } from "../i18n";
import { Button, StageBadge } from "./primitives";
import { WebpImage } from "./WebpImage";
import type { Opportunity, Stage } from "../data/types";
import { STAGES } from "./primitives";

/** 阶段徽章本身就是入口：点开选一个新阶段。表格行内用，页头也用。 */
export function StageMenuControl({ o, onChange }: { o: Opportunity; onChange: (to: Stage) => boolean }) {
  const { t } = useLang();
  const [celebrate, setCelebrate] = useState(false);
  return (
    <>
      <DropdownMenu.Root>
        <DropdownMenu.Trigger asChild>
          <button
            type="button"
            className="stagemenu-btn"
            aria-label={`${t("stage_" + o.stage)}，${t("stage_edit")}`}
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => e.stopPropagation()}
          >
            <StageBadge stage={o.stage} />
            <ChevronDown size={12} className="stagemenu-chev" aria-hidden />
          </button>
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <DropdownMenu.Content className="menu stagemenu" align="start" sideOffset={6}>
            <div className="menu-label">{t("stage_edit")}</div>
            {STAGES.map((s) => (
              <DropdownMenu.Item
                key={s}
                className="menu-item"
                aria-current={s === o.stage ? "true" : undefined}
                onSelect={() => {
                  const changed = onChange(s);
                  if (!changed) return;
                  if (s === "offer") setCelebrate(true);
                }}
              >
                <span className="menu-item-check">{s === o.stage && <Check size={14} />}</span>
                <StageBadge stage={s} />
              </DropdownMenu.Item>
            ))}
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>

      <Dialog.Root open={celebrate} onOpenChange={setCelebrate}>
        <Dialog.Portal>
          <Dialog.Overlay className="dlg-overlay" />
          <Dialog.Content className="dlg dlg-offer">
            <Dialog.Close className="dlg-x offer-celebration-close" aria-label={t("cancel")}>
              <X size={16} />
            </Dialog.Close>
            <WebpImage
              className="offer-celebration-art"
              webp="/art/v2-offer-celebration.webp"
              fallback="/art/v2-offer-celebration.png"
              alt=""
              aria-hidden="true"
              draggable={false}
            />
            <div className="offer-celebration-copy">
              <Dialog.Title className="dlg-title offer-celebration-title">
                {t("offer_celebration_title", { co: o.company })}
              </Dialog.Title>
              <Dialog.Description className="offer-celebration-body">
                {t("offer_celebration_body", { role: o.role })}
              </Dialog.Description>
            </div>
            <div className="dlg-foot offer-celebration-foot">
              <Dialog.Close asChild>
                <Button variant="primary" size="md">
                  {t("offer_celebration_cta")}
                </Button>
              </Dialog.Close>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </>
  );
}
