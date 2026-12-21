import React from "react";
import * as Switch from "@radix-ui/react-switch";

export type PlanView = "overview" | "credits" | "student" | "referral";

export const LEDGER_LABEL: Record<string, string> = {
  grant: "cr_grant",
  chat: "cr_a_chat",
  chat_tools: "cr_a_chat_tools",
  image: "cr_a_image",
  resume_vision: "cr_a_resume_vision",
  read_image: "cr_a_resume_vision",
  score: "cr_a_search",
  mail: "mail_update_source",
  /* 这两个动作原来共用「简历诊断」这个名字。诊断整个在本机跑、不花钱，而提取经历
     每次扣 5——流水上就会出现一条「简历诊断 −5」，跟价目表上写的「免费」对不上。 */
  stories: "cr_a_stories",
  diagnose: "cr_a_diagnose",
  live_turn: "cr_a_live",
  listen_min: "cr_a_listen",
  mock: "cr_a_mock",
  mock_turn: "cr_a_mock",
  mock_report: "cr_a_mock",
  setup: "cr_a_setup",
  translate: "cr_a_translate",
  tailor: "cr_a_tailor",
};


export function Row({ label, hint, children, stacked }: { label: string; hint?: string; children: React.ReactNode; stacked?: boolean }) {
  return (
    <div className={`set-row ${stacked ? "is-stacked" : ""}`}>
      <div className="set-row-l">
        <div className="set-row-label">{label}</div>
        {hint && <div className="set-row-hint">{hint}</div>}
      </div>
      <div className="set-row-c">{children}</div>
    </div>
  );
}

export function Toggle({ on, onChange }: { on: boolean; onChange: (v: boolean) => void }) {
  return (
    <Switch.Root className="sw" checked={on} onCheckedChange={onChange}>
      <Switch.Thumb className="sw-thumb" />
    </Switch.Root>
  );
}

