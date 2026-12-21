import type React from "react";
import { CircleAlert } from "lucide-react";
import { WebpImage } from "../WebpImage";

/* ---- Empty state ------------------------------------------------------------ */
export function EmptyState({
  icon,
  title,
  sub,
  action,
  art,
  artWebp,
}: {
  icon?: React.ReactNode;
  title: string;
  sub?: string;
  action?: React.ReactNode;
  /** 空态品牌插画（统一 3:2 编辑插画系列，/art/ 下）。给了插画就不再显示图标位 */
  art?: string;
  /** WebP 交付图；`art` 仍作为不支持 WebP 时的原图兜底。 */
  artWebp?: string;
}) {
  return (
    <div className="gr-empty">
      {art ? (
        artWebp ? (
          <WebpImage
            className="gr-empty-art"
            webp={artWebp}
            fallback={art}
            alt=""
            aria-hidden
            loading="lazy"
            decoding="async"
          />
        ) : (
          <img className="gr-empty-art" src={art} alt="" aria-hidden />
        )
      ) : (
        icon && <span className="gr-empty-ico">{icon}</span>
      )}
      <div className="gr-empty-t">{title}</div>
      {sub && <div className="gr-empty-sub">{sub}</div>}
      {action && <div className="gr-empty-act">{action}</div>}
    </div>
  );
}

/* ============================================================================
   加载态与错误态（照 ChatGPT：等内容给同形的骨架块，出错就地一行加重试）
   样式见 styles/primitives.css 末尾两段。
   ============================================================================ */
export function Skeleton({ w, h, lines }: { w?: number | string; h?: number; lines?: number }) {
  if (lines && lines > 1) {
    return (
      <div aria-hidden>
        {Array.from({ length: lines }, (_, i) => (
          <span
            key={i}
            className="skel skel-line"
            style={{ width: i === lines - 1 ? "62%" : typeof w === "number" ? w + "px" : w ?? "100%" }}
          />
        ))}
      </div>
    );
  }
  return (
    <span
      className="skel"
      aria-hidden
      style={{ width: typeof w === "number" ? w + "px" : w ?? "100%", height: (h ?? 14) + "px" }}
    />
  );
}

/* 文案由调用方传入；重试按钮在表单里也只负责重试，不触发表单提交。 */
export function ErrorNote({ text, onRetry, retryLabel }: { text: string; onRetry?: () => void; retryLabel: string }) {
  return (
    <div className="errnote" role="alert">
      <CircleAlert size={14} className="errnote-ico" />
      <span>{text}</span>
      {onRetry && (
        <button type="button" className="errnote-retry" onClick={onRetry}>
          {retryLabel}
        </button>
      )}
    </div>
  );
}
