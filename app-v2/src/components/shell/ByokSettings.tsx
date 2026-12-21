import { useEffect, useId, useRef, useState } from "react";
import { ArrowLeft, Check, ChevronRight, Cloud, Code2, Eye, EyeOff, KeyRound, LockKeyhole, Pencil, Plus, Trash2, Loader2 } from "lucide-react";
import { MODEL_PROVIDERS, modelProvider, type ModelProviderId, type ModelProtocol } from "../../../../shared/model-providers";
import { useLang } from "../../i18n";
import { currentAccount, useAccount } from "../../lib/auth";
import { ApiError } from "../../lib/api";
import { isEmbedded } from "../../lib/embed";
import { errText } from "../../lib/err-text";
import { byokErrorCode, disconnectByok, getByokModels, getByokState, saveByokConnection, setByokMode, testByokConnection,
  type ByokConnection, type ByokDraft, type ByokModel, type ByokState } from "../../lib/byok";
import { ByokPurchase } from "../commerce/ByokPurchase";
import { Button, IconButton } from "../ui/Button";
import { Field, Input } from "../ui/Field";
import { ErrorNote, Skeleton } from "../ui/feedback";
import { SearchSelect } from "../ui/SearchSelect";
import "../../styles/model-connections.css";

export interface ByokSettingsClient {
  getState: typeof getByokState; getModels: typeof getByokModels; save: typeof saveByokConnection;
  test: typeof testByokConnection; mode: typeof setByokMode; disconnect: typeof disconnectByok;
}
const liveClient: ByokSettingsClient = { getState: getByokState, getModels: getByokModels, save: saveByokConnection,
  test: testByokConnection, mode: setByokMode, disconnect: disconnectByok };
type Draft = ByokDraft & { provider: ModelProviderId; apiKey: string; name: string };
const draftFor = (connection: ByokConnection): Draft => ({ ...connection, apiKey: "" });
export function ProviderMark({ provider }: { provider: string }) {
  const preset = modelProvider(provider);
  return <span className={`model-mark model-mark-${provider}`} aria-hidden="true">{preset?.logo ? <img src={preset.logo} alt="" draggable={false} /> : <Code2 size={22} />}</span>;
}
export function ByokSettings({ portalContainer }: { portalContainer?: HTMLElement | null }) {
  const account = useAccount();
  return <div className="set-pane"><ByokSettingsView key={account?.userId ?? "signed-out"} ownerId={account?.userId ?? ""}
    isCurrentAccount={() => !!account && currentAccount()?.userId === account.userId} client={liveClient} portalContainer={portalContainer} /></div>;
}
export function ByokSettingsView({ ownerId, isCurrentAccount, client, portalContainer, initialAdd = false }: {
  ownerId: string; isCurrentAccount: () => boolean; client: ByokSettingsClient; portalContainer?: HTMLElement | null; initialAdd?: boolean;
}) {
  const { lang, t } = useLang();
  const [state, setState] = useState<ByokState | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [page, setPage] = useState<"list" | "providers" | "editor">(initialAdd ? "providers" : "list");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [models, setModels] = useState<ByokModel[]>([]);
  const [catalogue, setCatalogue] = useState<"idle" | "loading" | "ready" | "failed">("idle");
  const [manual, setManual] = useState(false);
  const [showKey, setShowKey] = useState(false);
  const [busy, setBusy] = useState("");
  const [confirm, setConfirm] = useState<"" | "delete" | "leave">("");
  const controllers = useRef(new Set<AbortController>());
  const catalogueSequence = useRef(0);
  const mounted = useRef(true);
  const modelId = useId();
  const choiceId = useId();
  const allowed = !!state?.available && !!state.access.eligible;
  const stored = draft?.id ? state?.connections.find(c => c.id === draft.id) : undefined;
  const sameEndpoint = !!draft && !!stored && stored.provider === draft.provider && stored.baseUrl === draft.baseUrl.trim().replace(/\/+$/, "") && stored.protocol === draft.protocol;
  const hasKey = !!draft?.apiKey.trim() || sameEndpoint && !!stored?.hasKey;
  const ready = !!draft && hasKey && !!draft.model.trim() && !!draft.baseUrl.trim();
  const changed = !!draft && (!stored || !!draft.apiKey || draft.name !== stored.name || draft.model !== stored.model || !sameEndpoint);
  const preset = draft ? modelProvider(draft.provider) : undefined;
  const name = (provider: string) => provider === "custom" ? t("byok_custom") : provider === "doubao" && lang === "en" ? "Doubao" : provider === "siliconflow" && lang === "en" ? "SiliconFlow" : modelProvider(provider)?.name ?? provider;
  const start = () => { const request = new AbortController(); controllers.current.add(request); return request; };
  const valid = (request: AbortController) => mounted.current && !request.signal.aborted && isCurrentAccount();
  const message = (cause: unknown) => {
    const code = typeof cause === "string" ? cause : byokErrorCode(cause);
    switch (code) {
      case "byok-key-invalid": case "byok-key-rejected": return t("byok_key_invalid");
      case "byok-key-required": return t("byok_key_required");
      case "byok-model-invalid": return t("byok_model_invalid");
      case "byok-endpoint-invalid": return t("byok_endpoint_invalid");
      case "byok-access-required": return t("byok_access_required");
      case "byok-unavailable": return t("byok_off");
      case "byok-test-rate-limited": return t("byok_rate");
      case "byok-connection-changed": return t("byok_changed");
      case "byok-connection-limit": return t("byok_limit");
    }
    return cause instanceof ApiError && !code ? errText(cause, t) : t("byok_failed");
  };
  async function load() {
    if (isEmbedded() || !ownerId) { setLoading(false); return; }
    const request = start(); setLoading(true); setError(null);
    try { const result = await client.getState(request.signal); if (valid(request)) setState(result); }
    catch (cause) { if (valid(request)) setError(cause); }
    finally { if (valid(request)) setLoading(false); controllers.current.delete(request); }
  }
  useEffect(() => {
    mounted.current = true; void load();
    return () => { mounted.current = false; catalogueSequence.current++; for (const request of controllers.current) request.abort(); controllers.current.clear(); };
  }, [ownerId]);
  function resetEditor() { catalogueSequence.current++; setCatalogue("idle"); setModels([]); setShowKey(false); setManual(false); setConfirm(""); setError(null); }
  function choose(provider: ModelProviderId) {
    const next = modelProvider(provider)!;
    resetEditor(); setDraft({ provider, name: "", model: "", apiKey: "", baseUrl: next.baseUrl, protocol: next.protocol }); setPage("editor");
  }
  function edit(connection: ByokConnection) { resetEditor(); setDraft(draftFor(connection)); setPage("editor"); setManual(true); }
  function update(change: Partial<Draft>, credentialChanged = false) {
    setError(null); setConfirm("");
    if (credentialChanged) { catalogueSequence.current++; setModels([]); setCatalogue("idle"); }
    setDraft(previous => previous ? { ...previous, ...change } : null);
  }
  function leave() {
    if (busy) return;
    if (changed) { setConfirm("leave"); return; }
    resetEditor(); setDraft(null); setPage("list");
  }
  async function loadModels() {
    if (!draft || !hasKey || !isCurrentAccount()) return;
    const request = start(); const sequence = ++catalogueSequence.current;
    setCatalogue("loading"); setError(null);
    try {
      const result = await client.getModels({ ...draft, ...(draft.apiKey.trim() ? { apiKey: draft.apiKey.trim() } : { apiKey: undefined }) }, request.signal);
      if (valid(request) && sequence === catalogueSequence.current) {
        setModels(result); setCatalogue("ready"); setManual(!result.length);
      }
    } catch (cause) {
      if (valid(request) && sequence === catalogueSequence.current) { setCatalogue("failed"); setManual(true); }
    } finally { controllers.current.delete(request); }
  }
  async function save(use: boolean) {
    if (!draft || !ready || busy || !isCurrentAccount()) return;
    const request = start(); setBusy("save"); setError(null); setConfirm("");
    try {
      const saved = await client.save({ ...draft, name: draft.name.trim() || models.find(model => model.id === draft.model.trim())?.name || draft.model.trim(), model: draft.model.trim(),
        ...(draft.apiKey.trim() ? { apiKey: draft.apiKey.trim() } : { apiKey: undefined }) }, request.signal);
      if (!valid(request)) return;
      const connection = saved.connections.find(c => c.id === saved.savedConnectionId)!;
      setState(saved); setDraft(draftFor(connection)); setShowKey(false);
      if (use) {
        setBusy("test");
        const tested = await client.test(connection.id, request.signal);
        if (!valid(request)) return;
        setState(tested);
        if (!tested.test.ok || !tested.test.capabilities.includes("text")) { setError(tested.test.code || "test-failed"); return; }
        const enabled = await client.mode("byok", connection.id, request.signal);
        if (!valid(request)) return;
        setState(enabled);
      }
      setDraft(null); setPage("list");
    } catch (cause) { if (valid(request)) setError(cause); }
    finally { if (valid(request)) setBusy(""); controllers.current.delete(request); }
  }
  async function select(connection?: ByokConnection) {
    if (busy || !isCurrentAccount()) return;
    if (connection && !connection.verifiedAt) { edit(connection); return; }
    const request = start(); setBusy(connection?.id ?? "hosted"); setError(null);
    try { const next = await client.mode(connection ? "byok" : "hosted", connection?.id, request.signal); if (valid(request)) setState(next); }
    catch (cause) { if (valid(request)) setError(cause); }
    finally { if (valid(request)) setBusy(""); controllers.current.delete(request); }
  }
  async function remove() {
    if (!stored || busy || !isCurrentAccount()) return;
    const request = start(); setBusy("delete"); setError(null);
    try {
      const next = await client.disconnect(stored.id, request.signal);
      if (valid(request)) { setState(next); resetEditor(); setDraft(null); setPage("list"); }
    } catch (cause) { if (valid(request)) setError(cause); }
    finally { if (valid(request)) setBusy(""); controllers.current.delete(request); }
  }
  function modelRow(connection?: ByokConnection) {
    const id = connection?.id ?? "hosted";
    const active = connection ? state?.mode === "byok" && state.connectionId === id : state?.mode === "hosted";
    const label = connection?.name ?? t("byok_hosted");
    return <div className={`model-row ${active ? "is-current" : ""}`} key={id}>
      <label className="model-choice">
        <input className="sr-only" type="radio" name={choiceId} value={id} checked={active} disabled={!!busy || !!connection && !allowed} onChange={() => void select(connection)} />
        {connection ? <ProviderMark provider={connection.provider} /> : <span className="model-mark model-mark-hosted" aria-hidden="true"><Cloud size={22} /></span>}
        <span className="model-row-copy"><strong>{label}</strong><span>{connection ? name(connection.provider) : t("byok_hosted_hint")}{connection && !connection.verifiedAt && <> · {t("byok_unverified")}</>}</span></span>
        <span className={`model-radio ${active ? "is-checked" : ""}`} aria-hidden="true">{busy === id ? <Loader2 size={14} className="spin" /> : active && <Check size={12} strokeWidth={2.5} />}</span>
      </label>
      <span className="model-edit-slot">{connection && <IconButton label={`${t("byok_edit")} ${label}`} disabled={!!busy} onClick={() => edit(connection)}><Pencil size={15} /></IconButton>}</span>
    </div>;
  }
  const feedback = !!error && <ErrorNote text={message(error)} retryLabel={t("byok_refresh")} />;
  if (isEmbedded() || !ownerId) return <p className="model-note">{t(isEmbedded() ? "byok_preview" : "byok_login")}</p>;
  if (loading) return <div className="model-connections" aria-busy="true"><Skeleton lines={3} /></div>;
  if (!state) return <ErrorNote text={t("byok_load_failed")} onRetry={() => void load()} retryLabel={t("byok_refresh")} />;
  return <div className="model-connections" data-model-page={page}>
    {state.access.source === "lifetime" ? <p className="model-note">{t("byok_lifetime_active")}</p>
      : state.available && !state.access.eligible ? <ByokPurchase compact /> : state.available ? <p className="model-note">{t("byok_plan_active")}</p> : <p className="model-note">{t("byok_off")}</p>}
    {page === "list" || !allowed ? <>
      <div className="model-section-head"><span>{t("byok_saved")}</span><Button variant="subtle" size="sm" icon={<Plus size={15} />} disabled={!allowed || !!busy} onClick={() => { resetEditor(); setPage("providers"); }}>{t("byok_add")}</Button></div>
      <fieldset className="model-list"><legend className="sr-only">{t("byok_saved")}</legend>{modelRow()}{state.connections.map(connection => modelRow(connection))}</fieldset>
      {!state.connections.length && allowed && <button className="model-add-empty" onClick={() => { resetEditor(); setPage("providers"); }}><KeyRound size={19} /><span><strong>{t("byok_empty")}</strong><small>{t("byok_empty_hint")}</small></span><Plus size={16} /></button>}
      {feedback}
      {!!state.connections.length && <p className="model-footnote">{t("byok_billing")}</p>}
    </> : page === "providers" ? <>
      <div className="model-editor-head"><IconButton label={t("byok_back")} onClick={() => { resetEditor(); setPage("list"); }}><ArrowLeft size={18} /></IconButton><h3>{t("byok_choose")}</h3></div>
      <div className="model-provider-grid">{MODEL_PROVIDERS.map(provider => <button className={`model-provider-option ${provider.id === "custom" ? "is-custom" : ""}`} key={provider.id} onClick={() => choose(provider.id)}><ProviderMark provider={provider.id} /><span>{name(provider.id)}</span><ChevronRight size={14} className="model-provider-arrow" /></button>)}</div>
      <p className="model-footnote">{t("byok_billing")}</p>
    </> : draft && <>
      <div className="model-editor-head"><IconButton label={t("byok_back")} disabled={!!busy} onClick={leave}><ArrowLeft size={18} /></IconButton><ProviderMark provider={draft.provider} /><h3>{name(draft.provider)}</h3>{preset?.docsUrl && <a className="model-text-link" href={preset.docsUrl} target="_blank" rel="noreferrer">{t("byok_get_key")}<ChevronRight size={13} /></a>}</div>
      <form className="model-editor" onSubmit={event => { event.preventDefault(); void save(true); }}>
        <Field label={t("byok_key")}><div className="model-key-input"><Input type={showKey ? "text" : "password"} autoComplete="new-password" spellCheck={false} value={draft.apiKey} disabled={!!busy} placeholder={sameEndpoint && stored?.hasKey ? t("byok_key_saved") : t("byok_key_placeholder")} onChange={event => update({ apiKey: event.target.value }, true)} /><IconButton label={t(showKey ? "byok_hide_key" : "byok_show_key")} aria-pressed={showKey} disabled={!draft.apiKey} onClick={() => setShowKey(!showKey)}>{showKey ? <EyeOff size={16} /> : <Eye size={16} />}</IconButton></div></Field>
        <div className="model-selection"><div className="model-field-head"><label className="dlg-l" htmlFor={modelId}>{t("byok_model")}</label><Button className="model-load" variant="ghost" size="sm" disabled={!!busy || catalogue === "loading" || !hasKey || !draft.baseUrl.trim()} loading={catalogue === "loading"} onClick={() => void loadModels()}>{t(catalogue === "ready" ? "byok_reload_models" : "byok_load_models")}</Button></div>
          {manual || catalogue !== "ready" ? <Input id={modelId} value={draft.model} disabled={!!busy} placeholder={t("byok_model_placeholder")} onChange={event => update({ model: event.target.value })} /> : <SearchSelect popoverClassName="model-picker-popover" id={modelId} options={models.map(model => ({ value: model.id, label: model.name }))} value={draft.model} onChange={model => update({ model })} ariaLabel={t("byok_model")} searchPlaceholder={t("byok_search")} emptyLabel={t("byok_no_models")} placeholder={t("byok_model_placeholder")} allowCustom customLabel={value => value} disabled={!!busy} portalContainer={portalContainer} />}
          {catalogue === "failed" && <p className="model-note" role="status">{t("byok_catalogue_failed")}</p>}
          {models.length > 0 && <button type="button" className="model-text-link model-manual-toggle" disabled={!!busy} onClick={() => setManual(!manual)}>{t(manual ? "byok_select" : "byok_manual")}</button>}
        </div>
        <details className="model-advanced" open={draft.provider === "custom" ? true : undefined}><summary>{t("byok_advanced")}</summary><div>
          <Field label={t("byok_address")}><Input type="url" autoComplete="off" spellCheck={false} value={draft.baseUrl} disabled={!!busy} placeholder="https://api.example.com/v1" onChange={event => update({ baseUrl: event.target.value, apiKey: "" }, true)} /></Field>
          <Field label={t("byok_protocol")}><select className="dlg-input" value={draft.protocol} disabled={!!busy} aria-label={t("byok_protocol")} onChange={event => update({ protocol: event.target.value as ModelProtocol }, true)}><option value="chat_completions">Chat Completions</option><option value="responses">Responses</option><option value="messages">Anthropic Messages</option></select></Field>
          <Field label={t("byok_name")}><Input value={draft.name} disabled={!!busy} placeholder={draft.model || name(draft.provider)} onChange={event => update({ name: event.target.value })} /></Field>
          {draft.provider === "custom" && <p className="model-note">{t("byok_custom_hint")}</p>}
        </div></details>
        {feedback}
        {confirm === "leave" && <div className="model-confirm" role="alert"><p>{t("byok_discard_question")}</p><div><Button size="sm" onClick={() => setConfirm("")}>{t("byok_keep_editing")}</Button><Button size="sm" variant="ghost" onClick={() => { resetEditor(); setDraft(null); setPage("list"); }}>{t("byok_discard")}</Button></div></div>}
        {confirm === "delete" && <div className="model-confirm" role="alert"><p>{t("byok_delete_question")}{state.mode === "byok" && state.connectionId === stored?.id && <small>{t("byok_delete_current")}</small>}</p><div><Button variant="danger" size="sm" loading={busy === "delete"} onClick={() => void remove()}>{t("byok_delete")}</Button><Button variant="ghost" size="sm" disabled={!!busy} onClick={() => setConfirm("")}>{t("byok_cancel")}</Button></div></div>}
        <div className="model-editor-actions"><Button variant="primary" type="submit" disabled={!ready || !!busy} loading={busy === "save" || busy === "test"}>{t(busy === "test" ? "byok_connecting" : "byok_connect")}</Button>{stored && <Button variant="ghost" disabled={!ready || !!busy} onClick={() => void save(false)}>{t("byok_save")}</Button>}{stored && <IconButton className="model-delete" label={t("byok_delete")} disabled={!!busy} onClick={() => setConfirm("delete")}><Trash2 size={16} /></IconButton>}</div>
      </form>
      <details className="model-help"><summary><LockKeyhole size={12} />{t("byok_privacy")}</summary><p>{t("byok_test_cost")}</p><p>{t("byok_billing")}</p></details>
    </>}
  </div>;
}
