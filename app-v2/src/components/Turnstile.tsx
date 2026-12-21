import { useEffect, useRef } from "react";

type TurnstileApi = {
  render: (container: HTMLElement, options: Record<string, unknown>) => string;
  remove: (widgetId: string) => void;
};

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

let loader: Promise<void> | null = null;

function loadTurnstile(): Promise<void> {
  if (window.turnstile) return Promise.resolve();
  if (loader) return loader;
  loader = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>("script[data-greenroom-turnstile]");
    if (existing) {
      existing.addEventListener("load", () => resolve(), { once: true });
      existing.addEventListener("error", () => reject(new Error("turnstile-load")), { once: true });
      return;
    }
    const script = document.createElement("script");
    script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
    script.async = true;
    script.defer = true;
    script.dataset.greenroomTurnstile = "1";
    script.onload = () => resolve();
    script.onerror = () => reject(new Error("turnstile-load"));
    document.head.appendChild(script);
  }).catch((error) => {
    loader = null;
    throw error;
  });
  return loader!;
}

export function Turnstile({
  lang,
  resetKey,
  onToken,
  onError,
}: {
  lang: "zh" | "en";
  resetKey: number;
  onToken: (token: string | null) => void;
  onError: () => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const tokenHandler = useRef(onToken);
  const errorHandler = useRef(onError);
  const sitekey = import.meta.env.VITE_TURNSTILE_SITE_KEY;
  tokenHandler.current = onToken;
  errorHandler.current = onError;

  useEffect(() => {
    let active = true;
    let widgetId = "";
    tokenHandler.current(null);
    if (!sitekey) {
      errorHandler.current();
      return;
    }
    void loadTurnstile()
      .then(() => {
        if (!active || !host.current || !window.turnstile) return;
        widgetId = window.turnstile.render(host.current, {
          sitekey,
          language: lang === "zh" ? "zh-cn" : "en",
          theme: "auto",
          size: "flexible",
          callback: (token: string) => tokenHandler.current(token),
          "expired-callback": () => tokenHandler.current(null),
          "timeout-callback": () => tokenHandler.current(null),
          "error-callback": () => {
            tokenHandler.current(null);
            errorHandler.current();
          },
        });
      })
      .catch(() => {
        if (active) errorHandler.current();
      });
    return () => {
      active = false;
      tokenHandler.current(null);
      if (widgetId && window.turnstile) window.turnstile.remove(widgetId);
    };
  }, [lang, resetKey, sitekey]);

  return <div className="auth-captcha" ref={host} />;
}
