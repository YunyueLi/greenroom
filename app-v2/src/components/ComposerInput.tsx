import { forwardRef, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from "react";
import TextareaAutosize, { type TextareaAutosizeProps } from "react-textarea-autosize";
import { findLinks } from "../lib/linkify";
import { useLang } from "../i18n";

/** Native editing keeps selection, undo, clipboard and IME intact; the mirror only paints links. */
export const ComposerInput = forwardRef<HTMLTextAreaElement, TextareaAutosizeProps>(function ComposerInput(props, ref) {
  const { t } = useLang();
  const input = useRef<HTMLTextAreaElement>(null);
  const paint = useRef<HTMLDivElement>(null);
  const [composing, setComposing] = useState(false);
  const value = String(props.value ?? "");
  const links = useMemo(() => findLinks(value), [value]);
  useImperativeHandle(ref, () => input.current!, []);
  const sync = () => {
    if (!input.current || !paint.current) return;
    paint.current.style.width = `${input.current.clientWidth}px`;
    paint.current.style.transform = `translate(${-input.current.scrollLeft}px, ${-input.current.scrollTop}px)`;
  };
  useLayoutEffect(sync);
  useLayoutEffect(() => {
    if (!input.current) return;
    const observer = new ResizeObserver(sync);
    observer.observe(input.current);
    return () => observer.disconnect();
  }, []);
  let end = 0;
  const content = links.flatMap(link => {
    const prefix = value.slice(end, link.start);
    end = link.end;
    return [prefix, <span key={link.start} className="hc-input-link" data-href={link.href}>{value.slice(link.start, link.end)}</span>];
  });
  content.push(value.slice(end), "\u200b");
  const decorated = links.length > 0 && !composing;
  return (
    <div className={`hc-editor${decorated ? " has-links" : ""}`}>
      <div className="hc-input-mirror" aria-hidden="true">
        <div className="hc-input hc-input-paint" ref={paint}>{content}</div>
      </div>
      <TextareaAutosize
        {...props}
        ref={input}
        title={links.length ? t("composer_link_open") : props.title}
        onScroll={event => { sync(); props.onScroll?.(event); }}
        onCompositionStart={event => { setComposing(true); props.onCompositionStart?.(event); }}
        onCompositionEnd={event => { setComposing(false); props.onCompositionEnd?.(event); }}
        onPointerDown={event => {
          props.onPointerDown?.(event);
          if (event.defaultPrevented || !(event.metaKey || event.ctrlKey) || !decorated) return;
          for (const link of paint.current?.querySelectorAll<HTMLElement>("[data-href]") ?? []) {
            if ([...link.getClientRects()].some(rect => event.clientX >= rect.left && event.clientX <= rect.right && event.clientY >= rect.top && event.clientY <= rect.bottom)) {
              event.preventDefault();
              window.open(link.dataset.href, "_blank", "noopener,noreferrer");
              break;
            }
          }
        }}
      />
    </div>
  );
});
