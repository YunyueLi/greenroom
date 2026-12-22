import type { ChatLink } from "../data/chat";

/** The same destination is used by result cards and model-visible references. */
export function chatLinkPath(link: ChatLink): string {
  return link.kind === "opp"
    ? `/app/opportunity/${link.id}${link.tab ? `?tab=${link.tab}` : ""}`
    : link.kind === "studio"
      ? `/app/studio?opp=${link.id}`
      : link.kind === "screen"
        ? link.id
        : `/app/stories?story=${link.id}`;
}

/** Give the model a usable reference, never the UI's kind/id/label object. */
export function chatLinkReference(link: ChatLink): string {
  const title = link.sub ? `${link.label}（${link.sub}）` : link.label;
  return `[${title}](${new URL(chatLinkPath(link), "https://greenroom.ungetsu.net").href})`;
}
