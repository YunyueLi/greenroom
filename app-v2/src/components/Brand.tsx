/* Greenroom brand assets — the illustrated doorway icon + custom wordmark
   (brand/icon-square.svg · brand/wordmark-ai.png, mirrored into src/assets).
   The icon ships full-bleed; .gr-mark rounds it to the squircle radius the
   favicon uses (rx 232/1024 ≈ 22.7%). The wordmark is a black-on-transparent
   PNG applied as a CSS mask so it inherits the theme ink in light AND dark. */
import iconUrl from "../assets/brand/icon-square.svg";
import iconMarkup from "../assets/brand/icon-square.svg?raw";
import wordmarkUrl from "../assets/brand/wordmark.png";

export function GreenroomMark({ size = 30 }: { size?: number }) {
  return (
    <img
      className="gr-mark"
      src={iconUrl}
      width={size}
      height={size}
      alt="Greenroom"
      draggable={false}
    />
  );
}

/* The full brand mark is inlined only where its door animation is used. Other
   surfaces keep the lighter image-based mark above. */
export function GreenroomDoor({ size = 22 }: { size?: number }) {
  return (
    <span
      className="gr-mark gr-door-mark"
      style={{ width: size, height: size }}
      role="img"
      aria-label="Greenroom"
      dangerouslySetInnerHTML={{ __html: iconMarkup }}
    />
  );
}

export function Wordmark() {
  return (
    <span
      className="wordmark"
      role="img"
      aria-label="Greenroom"
      style={{ WebkitMaskImage: `url(${wordmarkUrl})`, maskImage: `url(${wordmarkUrl})` }}
    />
  );
}

import { useLang } from "../i18n";
export function LangToggle({ className = "" }: { className?: string }) {
  const { lang, setLang } = useLang();
  return (
    <div className={`langtoggle ${className}`} role="group" aria-label="Language">
      <button type="button" aria-label="中文" aria-pressed={lang === "zh"} className={lang === "zh" ? "is-on" : ""} onClick={() => setLang("zh")}>
        中
      </button>
      <button type="button" aria-label="English" aria-pressed={lang === "en"} className={lang === "en" ? "is-on" : ""} onClick={() => setLang("en")}>
        EN
      </button>
    </div>
  );
}
