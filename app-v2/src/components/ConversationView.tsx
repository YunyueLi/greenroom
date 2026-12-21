import type { ReactNode, RefObject, UIEventHandler } from "react";

/** Shared conversation geometry; data, scrolling policy and effects belong to the host. */
export function ConversationLayout({
  children,
  dock,
  scrollControl,
  below,
  blank = false,
  viewRef,
  onScroll,
  className = "",
}: {
  children: ReactNode;
  dock: ReactNode;
  scrollControl?: ReactNode;
  below?: ReactNode;
  blank?: boolean;
  viewRef?: RefObject<HTMLDivElement>;
  onScroll?: UIEventHandler<HTMLDivElement>;
  className?: string;
}) {
  return (
    <div className={`chat ${blank ? "is-blank" : ""} ${className}`}>
      <div className="chat-view" ref={viewRef} onScroll={onScroll}>
        <div className="chat-track">{children}</div>
      </div>
      <div className="chat-dock">
        {scrollControl}
        <div className="chat-dock-track">{dock}</div>
      </div>
      {blank && below && <div className="chat-below">{below}</div>}
    </div>
  );
}

/** The same user/assistant message frame is used by the assistant and mock interview. */
export function ConversationMessage({
  role,
  messageId,
  last = false,
  author,
  className = "",
  children,
}: {
  role: "user" | "assistant";
  messageId?: string;
  last?: boolean;
  author?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div
      className={`chat-turn ${role === "user" ? "is-me" : "is-gr"} ${last ? "is-last" : ""} ${className}`}
      data-msg={messageId}
    >
      {author && <div className="chat-who">{author}</div>}
      {children}
    </div>
  );
}
