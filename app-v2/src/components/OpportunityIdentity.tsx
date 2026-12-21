import type { ReactNode } from "react";
import { Mark, SampleTag } from "./primitives";
import { COMPANY_MARK_SIZE } from "../lib/tiers";

/**
 * 机会在搜索、模拟面试与实战准备中的共用身份骨架。
 * 复用公司标识、身份与判断；搜索可优先呈现岗位，其余入口保持公司优先。
 */
export function OpportunityIdentity({
  company,
  role,
  primary = "company",
  companyShort,
  markHue,
  url,
  sample,
  markSize = COMPANY_MARK_SIZE.header,
  transitionName,
  titleMeta,
  secondary,
  trailing,
}: {
  company: string;
  role?: string;
  primary?: "company" | "role";
  companyShort: string;
  markHue: string;
  url?: string;
  sample?: boolean;
  markSize?: number;
  transitionName?: string;
  titleMeta?: ReactNode;
  secondary?: ReactNode;
  trailing?: ReactNode;
}) {
  return (
    <>
      {transitionName ? (
        <span className="vt" style={{ ["--vt" as string]: transitionName }}>
          <Mark short={companyShort} hue={markHue} company={company} url={url} size={markSize} />
        </span>
      ) : (
        <Mark short={companyShort} hue={markHue} company={company} url={url} size={markSize} />
      )}
      <span className="ls-opp-copy">
        <span className="ls-opp-title">
          <strong title={primary === "role" && role ? role : company}>{primary === "role" && role ? role : company}</strong>
          {sample && <SampleTag />}
          {titleMeta}
        </span>
        {role && <small title={primary === "role" ? company : role}>{primary === "role" ? company : role}</small>}
        {secondary}
      </span>
      {trailing && <span className="ls-opp-meta">{trailing}</span>}
    </>
  );
}
