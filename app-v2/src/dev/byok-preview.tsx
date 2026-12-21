import { useEffect, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { Settings, SettingsPage } from "../components/shell/Settings";
import { AppProvider, useApp, usePhoneViewport } from "../components/shell/app-context";
import { Settings2 } from "lucide-react";
import { ByokSettingsView } from "../components/shell/ByokSettings";
import { Button } from "../components/ui/Button";
import { LanguageScope } from "../i18n";
import "../styles/tokens.css";
import "../styles/base.css";
import "../styles/primitives.css";
import "../styles/shell.css";
import "./byok-preview.css";

import { previewClient, scenarios, type Scenario } from "./byok-fixture";
import { liveByokClient } from "./byok-live-client";
function Preview() {
  const [lang, setLang] = useState<"zh" | "en">("zh");
  const [dark, setDark] = useState(false);
  const [scenario, setScenario] = useState<Scenario>("saved");
  const [revision, setRevision] = useState(0);
  const liveOrigin = new URLSearchParams(window.location.search).get("live");
  const live = useMemo(() => liveOrigin ? liveByokClient(liveOrigin) : null, [liveOrigin]);
  const client = useMemo(() => live?.client ?? previewClient(scenario), [live, scenario, revision]);
  const [reply, setReply] = useState("");
  const [testing, setTesting] = useState(false);
  async function testLive() {
    if (!live || testing) return;
    setTesting(true); setReply("");
    try {
      const text = await live.test(); const result = await live.result();
      setReply(`${result.model}：${text} · ${lang === "zh" ? "平台 Credits" : "Platform Credits"} ${result.platformCredits}`);
    } catch { setReply(lang === "zh" ? "真实调用未完成，请检查联调进程或当前连接。" : "The real call did not complete. Check the evaluation process and connection."); }
    finally { setTesting(false); }
  }
  const zh = lang === "zh";
  useEffect(() => { document.documentElement.dataset.theme = dark ? "dark" : "light"; document.documentElement.lang = zh ? "zh-CN" : "en"; }, [dark, zh]);
  const modelPane = (portalContainer?: HTMLElement | null) => <div className="set-pane"><ByokSettingsView key={`${scenario}-${revision}`} ownerId="fictional-preview" isCurrentAccount={() => true} client={client} portalContainer={portalContainer} initialAdd={scenario === "new" || scenario === "catalogue" || scenario === "failure"} />
    <footer className="byok-preview-footer"><span>{live ? zh ? "DeepSeek 真实联调 · 临时账号" : "Live DeepSeek · temporary account" : zh ? "交互预览 · 请勿输入真实密钥" : "Preview · do not enter a real key"}</span>{live ? <Button size="sm" variant="subtle" loading={testing} disabled={testing} onClick={() => void testLive()}>{zh ? "发送真实测试" : "Send real test"}</Button> : <details><summary aria-label={zh ? "预览选项" : "Preview options"}><Settings2 size={15} /></summary><div className="byok-preview-controls"><label htmlFor="byok-preview-scenario">{zh ? "状态" : "State"}<select id="byok-preview-scenario" className="dlg-input" value={scenario} onChange={event => setScenario(event.target.value as Scenario)}>{scenarios.map(item => <option key={item.id} value={item.id}>{zh ? item.zh : item.en}</option>)}</select></label><Button size="sm" variant="ghost" onClick={() => setLang(zh ? "en" : "zh")}>{zh ? "English" : "中文"}</Button><Button size="sm" variant="ghost" onClick={() => setDark(!dark)}>{zh ? dark ? "浅色" : "深色" : dark ? "Light" : "Dark"}</Button><Button size="sm" variant="ghost" onClick={() => setRevision(value => value + 1)}>{zh ? "重置" : "Reset"}</Button></div></details>}</footer>{reply && <p className="model-note" role="status">{reply}</p>}</div>;
  return <MemoryRouter initialEntries={["/app/settings", "/app/settings/model"]}><LanguageScope lang={lang} onChange={setLang}><AppProvider><SettingsPreview modelPane={modelPane} /></AppProvider></LanguageScope></MemoryRouter>;
}
function SettingsPreview({ modelPane }: { modelPane: (portalContainer?: HTMLElement | null) => React.ReactNode }) {
  const { setSettingsOpen, setSettingsSection } = useApp();
  const phone = usePhoneViewport();
  useEffect(() => { setSettingsSection("model"); setSettingsOpen(!phone); }, [phone, setSettingsOpen, setSettingsSection]);
  return <div className="settings-preview-shell">{phone ? <Routes><Route path="/app/settings" element={<SettingsPage modelPane={modelPane} />} /><Route path="/app/settings/:section" element={<SettingsPage modelPane={modelPane} />} /></Routes> : <><div className="settings-preview-background"><span>Greenroom</span><Button onClick={() => setSettingsOpen(true)}>设置</Button></div><Settings modelPane={modelPane} /></> }</div>;
}
if (import.meta.env.DEV) createRoot(document.getElementById("root")!).render(<Preview />);
