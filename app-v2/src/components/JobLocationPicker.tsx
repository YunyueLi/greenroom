import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type RefObject,
} from "react";
import * as Dialog from "@radix-ui/react-dialog";
import * as Popover from "@radix-ui/react-popover";
import { Check, ChevronDown, ChevronLeft, ChevronRight, Loader2, MapPin, Search, X } from "lucide-react";
import "../styles/discover.css";
import { useLang } from "../i18n";
import { usePhoneViewport } from "./shell/app-context";
import { Button } from "./primitives";
import {
  cityLocation,
  countryLocation,
  jobLocationCountries,
  jobLocationLabel,
  jobLocationPathLabel,
  loadJobLocationCities,
  loadJobLocationRegions,
  regionLocation,
  type JobLocationCity,
  type JobLocationRegion,
  type JobLocationValue,
} from "../data/job-locations";

import { searchJobCities, type CitySearchResult } from "../data/job-city-search";

type Level = "country" | "region" | "city";

function normalized(value: string): string {
  return value.normalize("NFKC").trim().toLocaleLowerCase();
}

function matches(query: string, ...values: Array<string | undefined>): boolean {
  const needle = normalized(query);
  if (!needle) return true;
  return values.some((value) => normalized(value ?? "").includes(needle));
}

function moveOptionFocus(event: KeyboardEvent<HTMLButtonElement>) {
  if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
  const list = event.currentTarget.closest(".job-location-list");
  const options = Array.from(list?.querySelectorAll<HTMLButtonElement>(".job-location-option") ?? []);
  const current = options.indexOf(event.currentTarget);
  if (current < 0 || !options.length) return;
  const next = event.key === "Home"
    ? 0
    : event.key === "End"
      ? options.length - 1
      : event.key === "ArrowDown"
        ? Math.min(options.length - 1, current + 1)
        : Math.max(0, current - 1);
  if (next === current) return;
  event.preventDefault();
  options[next]?.focus();
}

function LocationSearch({
  value,
  onChange,
  placeholder,
  clearLabel,
  inputRef,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  clearLabel: string;
  inputRef?: RefObject<HTMLInputElement>;
}) {
  return (
    <div className="job-location-search">
      <Search size={15} aria-hidden="true" />
      <input
        ref={inputRef}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing || event.key !== "ArrowDown") return;
          const firstOption = event.currentTarget
            .closest(".job-location-pane")
            ?.querySelector<HTMLButtonElement>(".job-location-option");
          if (!firstOption) return;
          event.preventDefault();
          firstOption.focus();
        }}
        type="search"
        autoComplete="off"
        aria-label={placeholder}
        placeholder={placeholder}
      />
      {value && (
        <button type="button" className="job-location-search-clear" aria-label={clearLabel} onClick={() => onChange("")}>
          <X size={14} aria-hidden="true" />
        </button>
      )}
    </div>
  );
}

function useCompactLocationPicker(): boolean {
  const phone = usePhoneViewport();
  const [shortViewport, setShortViewport] = useState(() =>
    typeof window !== "undefined" && window.matchMedia("(max-height: 520px)").matches,
  );
  useEffect(() => {
    const query = window.matchMedia("(max-height: 520px)");
    const update = () => setShortViewport(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  return phone || shortViewport;
}

function LocationPickerPanel({
  value,
  mobile,
  onApply,
  onClose,
}: {
  value: JobLocationValue | null;
  mobile: boolean;
  onApply: (value: JobLocationValue | null) => void;
  onClose: () => void;
}) {
  const { t, lang } = useLang();
  const countries = useMemo(() => jobLocationCountries(lang), [lang]);
  const initialCountry = countries.find((country) => country.code === value?.countryCode) ?? null;
  const [draft, setDraft] = useState<JobLocationValue | null>(value);
  const [country, setCountry] = useState(initialCountry);
  const [region, setRegion] = useState<JobLocationRegion | null>(null);
  const [regions, setRegions] = useState<JobLocationRegion[]>([]);
  const [cities, setCities] = useState<JobLocationCity[]>([]);
  const [level, setLevel] = useState<Level>(value?.cityCode ? "city" : value?.regionCode ? "region" : "country");
  const [countryQuery, setCountryQuery] = useState("");
  const [regionQuery, setRegionQuery] = useState("");
  const [cityQuery, setCityQuery] = useState("");
  const [regionsState, setRegionsState] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const [citiesState, setCitiesState] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const [cityResults, setCityResults] = useState<CitySearchResult[]>([]);
  const [cityResultCount, setCityResultCount] = useState(0);
  const [searchState, setSearchState] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const [searchAttempt, setSearchAttempt] = useState(0);
  const firstSearchRef = useRef<HTMLInputElement>(null);
  const regionSearchRef = useRef<HTMLInputElement>(null);
  const citySearchRef = useRef<HTMLInputElement>(null);
  const applyRef = useRef<HTMLButtonElement>(null);
  const regionRequestRef = useRef(0);
  const cityRequestRef = useRef(0);

  const loadRegions = async (nextCountry: typeof country): Promise<JobLocationRegion[]> => {
    if (!nextCountry) return [];
    const requestId = ++regionRequestRef.current;
    setRegionsState("loading");
    try {
      const rows = await loadJobLocationRegions(nextCountry.code);
      if (requestId !== regionRequestRef.current) return [];
      setRegions(rows);
      setRegionsState("ready");
      setDraft((current) =>
        current?.scope === "country" && current.countryCode === nextCountry.code
          ? countryLocation(nextCountry, rows)
          : current,
      );
      return rows;
    } catch {
      if (requestId !== regionRequestRef.current) return [];
      setRegions([]);
      setRegionsState("error");
      return [];
    }
  };

  const loadCities = async (
    nextCountry: NonNullable<typeof country>,
    nextRegion: JobLocationRegion,
  ): Promise<JobLocationCity[]> => {
    const requestId = ++cityRequestRef.current;
    setCitiesState("loading");
    try {
      const rows = await loadJobLocationCities(nextCountry.code, nextRegion.code);
      if (requestId !== cityRequestRef.current) return [];
      setCities(rows);
      setCitiesState("ready");
      setDraft((current) =>
        current?.scope === "region"
          && current.countryCode === nextCountry.code
          && current.regionCode === nextRegion.code
          ? regionLocation(nextCountry, nextRegion, rows)
          : current,
      );
      return rows;
    } catch {
      if (requestId !== cityRequestRef.current) return [];
      setCities([]);
      setCitiesState("error");
      return [];
    }
  };

  useEffect(() => {
    window.requestAnimationFrame(() => firstSearchRef.current?.focus());
    if (initialCountry) void loadRegions(initialCountry).then(rows => {
      if (value?.regionCode) {
        const picked = rows.find(item => item.code === value.regionCode);
        if (picked) setRegion(current => current ?? picked);
      }
    });
    // 浮层每次打开都会重建，只需根据当前值恢复一次。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!country || !region || citiesState !== "idle") return;
    void loadCities(country, region);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [country, region]);

  useEffect(() => {
    let active = true;
    setCityResults([]);
    setCityResultCount(0);
    if (!cityQuery.trim()) { setSearchState("idle"); return; }
    setSearchState("loading");
    void searchJobCities(cityQuery, lang).then(({results, total}) => {
      if (!active) return;
      setCityResults(results);
      setCityResultCount(total);
      setSearchState("ready");
    }).catch(() => { if (active) setSearchState("error"); });
    return () => { active = false; };
  }, [cityQuery, lang, searchAttempt]);

  const pickSearchCity = (result: CitySearchResult, keyboard = false) => {
    setCountry(result.country);
    setRegion(result.region);
    setDraft(result.value);
    setCountryQuery("");
    setRegionQuery("");
    setLevel("city");
    void loadRegions(result.country);
    void loadCities(result.country, result.region);
    if (keyboard) window.requestAnimationFrame(() => applyRef.current?.focus());
  };

  const visibleCountries = countries.filter((item) => matches(countryQuery, item.name, item.english, item.code));
  const visibleRegions = regions.filter((item) => matches(
    regionQuery,
    item.name,
    item.native,
    item.code,
    item.sourceCode,
    ...(item.aliases ?? []),
  ));
  const visibleCities = cities.filter((item) => matches(
    cityQuery,
    item.name,
    item.native,
    item.code,
    ...(item.aliases ?? []),
  ));
  const chosenLabel = jobLocationLabel(draft) || t("disc_city_any");
  const chosenPath = jobLocationPathLabel(draft) || t("disc_city_any");

  const focusAfterPaint = (ref: RefObject<HTMLElement>) => {
    window.requestAnimationFrame(() => ref.current?.focus());
  };

  const pickCountry = (next: (typeof countries)[number], continueWithKeyboard = false) => {
    setCountry(next);
    setRegion(null);
    cityRequestRef.current += 1;
    setRegions([]);
    setCities([]);
    setRegionQuery("");
    setCityQuery("");
    setCitiesState("idle");
    setDraft(countryLocation(next));
    setLevel("region");
    void loadRegions(next).then(() => {
      if (continueWithKeyboard) focusAfterPaint(regionSearchRef);
    });
  };

  const pickRegion = (next: JobLocationRegion, continueWithKeyboard = false) => {
    if (!country) return;
    setRegion(next);
    setCities([]);
    setCityQuery("");
    setDraft(regionLocation(country, next));
    setLevel("city");
    void loadCities(country, next).then(() => {
      if (continueWithKeyboard) focusAfterPaint(citySearchRef);
    });
  };

  const pickCity = (next: JobLocationCity, continueWithKeyboard = false) => {
    if (!country || !region) return;
    setDraft(cityLocation(country, region, next));
    if (continueWithKeyboard) focusAfterPaint(applyRef);
  };

  const clearDraft = () => {
    regionRequestRef.current += 1;
    cityRequestRef.current += 1;
    setDraft(null);
    setCountry(null);
    setRegion(null);
    setRegions([]);
    setCities([]);
    setRegionsState("idle");
    setCitiesState("idle");
    setCountryQuery("");
    setRegionQuery("");
    setCityQuery("");
    setLevel("country");
    focusAfterPaint(firstSearchRef);
  };

  const empty = (state: typeof regionsState, label: string, retry?: () => void) => (
    <div
      className="job-location-empty"
      role={state === "error" ? "alert" : state === "loading" ? "status" : undefined}
      aria-live={state === "loading" ? "polite" : undefined}
    >
      {state === "loading" ? (
        <><Loader2 size={16} className="spin" /> <span>{t("disc_location_loading")}</span></>
      ) : state === "error" ? (
        <>
          <span>{t("disc_location_failed")}</span>
          {retry && <button type="button" onClick={retry}>{t("gen_retry")}</button>}
        </>
      ) : (
        <span>{label}</span>
      )}
    </div>
  );

  return (
    <div className={`job-location-panel${mobile ? " is-mobile" : ""}`} data-level={level}>
      {mobile && (
        <div className="job-location-mobile-nav">
          {level !== "country" ? (
            <button
              type="button"
              onClick={() => setLevel(level === "city" && country ? "region" : "country")}
              aria-label={t("back")}
            >
              <ChevronLeft size={18} />
            </button>
          ) : <span />}
          <span>{level === "country" ? t("disc_location_country") : level === "region" ? t("disc_location_region") : t("disc_location_city")}</span>
          <button type="button" onClick={onClose} aria-label={t("close")}><X size={18} /></button>
        </div>
      )}

      {mobile && level !== "city" && (
        <button type="button" className="job-location-direct" onClick={() => {
          setLevel("city");
          focusAfterPaint(citySearchRef);
        }}><Search size={15} aria-hidden="true" />{t("disc_location_direct_city")}</button>
      )}
      <div className="job-location-grid">
        <section className="job-location-pane is-country" aria-label={t("disc_location_country")}>
          <header>
            <span>{t("disc_location_country")}</span>
            <em>{countries.length}</em>
          </header>
          <LocationSearch
            value={countryQuery}
            onChange={setCountryQuery}
            placeholder={t("disc_location_search_country")}
            clearLabel={t("disc_location_clear_search")}
            inputRef={firstSearchRef}
          />
          <div className="job-location-list" role="listbox" aria-label={t("disc_location_country")}>
            {!visibleCountries.length
              ? empty("ready", t("disc_location_no_match"))
              : visibleCountries.map((item) => {
              const selected = country?.code === item.code;
              return (
                <button
                  type="button"
                  role="option"
                  aria-selected={selected}
                  className={`job-location-option${selected ? " is-selected" : ""}`}
                  key={item.code}
                  onClick={() => pickCountry(item)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      event.preventDefault();
                      pickCountry(item, true);
                    } else moveOptionFocus(event);
                  }}
                >
                  <span><b>{item.name}</b><small>{item.code}</small></span>
                  {selected ? <Check size={15} /> : <ChevronRight size={15} />}
                </button>
              );
            })}
          </div>
        </section>

        <section className="job-location-pane is-region" aria-label={t("disc_location_region")}>
          <header>
            <span>{country?.name || t("disc_location_region")}</span>
            {regionsState === "ready" && <em>{regions.length}</em>}
          </header>
          <LocationSearch
            value={regionQuery}
            onChange={setRegionQuery}
            placeholder={t("disc_location_search_region")}
            clearLabel={t("disc_location_clear_search")}
            inputRef={regionSearchRef}
          />
          <div className="job-location-list" role="listbox" aria-label={t("disc_location_region")}>
            {!country
              ? empty("idle", t("disc_location_pick_country"))
              : regionsState !== "ready" || !visibleRegions.length
                ? empty(
                    regionsState,
                    regions.length ? t("disc_location_no_match") : t("disc_location_no_regions"),
                    () => void loadRegions(country),
                  )
                : <>
                  {!regionQuery && (
                    <button
                      type="button"
                      role="option"
                      aria-selected={draft?.scope === "country" && draft.countryCode === country.code}
                      className={`job-location-option is-scope${draft?.scope === "country" && draft.countryCode === country.code ? " is-selected" : ""}`}
                      onClick={() => setDraft(countryLocation(country, regions))}
                      onKeyDown={moveOptionFocus}
                    >
                      <span><b>{t("disc_location_use", { v: country.name })}</b></span>
                      {draft?.scope === "country" && draft.countryCode === country.code && <Check size={15} />}
                    </button>
                  )}
                  {visibleRegions.map((item) => {
                    const selected = region?.code === item.code;
                    return (
                      <button
                        type="button"
                        role="option"
                        aria-selected={selected}
                        className={`job-location-option${selected ? " is-selected" : ""}`}
                        key={item.code}
                        onClick={() => pickRegion(item)}
                        onKeyDown={(event) => {
                          if (event.key === "Enter") {
                            event.preventDefault();
                            pickRegion(item, true);
                          } else moveOptionFocus(event);
                        }}
                      >
                        <span><b>{item.name}</b>{item.native && item.native !== item.name && <small>{item.native}</small>}</span>
                        {selected ? <Check size={15} /> : <ChevronRight size={15} />}
                      </button>
                    );
                  })}
                </>}
          </div>
        </section>

        <section className="job-location-pane is-city" aria-label={t("disc_location_city")}>
          <header>
            <span>{region?.name || t("disc_location_city")}</span>
            {citiesState === "ready" && <em>{cities.length}</em>}
          </header>
          <LocationSearch
            value={cityQuery}
            onChange={setCityQuery}
            placeholder={t("disc_location_search_city")}
            clearLabel={t("disc_location_clear_search")}
            inputRef={citySearchRef}
          />
          <div className="job-location-list" role="listbox" aria-label={t("disc_location_city")}>
            {cityQuery.trim()
              ? searchState !== "ready" || !cityResults.length
                ? empty(searchState, t("disc_location_no_match"), () => setSearchAttempt(x => x + 1))
                : <>
                    {cityResults.map(result => {
                      const selected = draft?.scope === "city" && draft.countryCode === result.value.countryCode
                        && draft.regionCode === result.value.regionCode && draft.cityCode === result.value.cityCode;
                      return <button type="button" role="option" aria-selected={selected}
                        key={`${result.country.code}:${result.region.code}:${result.city.code}`}
                        className={`job-location-option is-search-result${selected ? " is-selected" : ""}`}
                        onClick={() => pickSearchCity(result)} onKeyDown={event => {
                          if (event.key === "Enter" && !event.nativeEvent.isComposing) {
                            event.preventDefault(); pickSearchCity(result, true);
                          } else moveOptionFocus(event);
                        }}>
                        <span><b dir="auto">{result.displayName}</b>
                          {result.displayName !== result.city.name
                            ? <small dir="auto">{result.city.name}</small>
                            : result.matchedName !== result.city.name && <small dir="auto">{result.matchedName}</small>}
                          <small>{result.country.name} / {result.region.name}</small></span>
                        {selected && <Check size={15} aria-hidden="true" />}
                      </button>;
                    })}
                    {cityResultCount > cityResults.length && <p className="job-location-search-more" role="status">
                      {t("disc_location_more_matches", {n: cityResultCount})}
                    </p>}
                  </>
              : !region
              ? empty("idle", t("disc_location_city_hint"))
              : citiesState !== "ready" || !visibleCities.length
                ? empty(
                    citiesState,
                    cities.length ? t("disc_location_no_match") : t("disc_location_no_cities"),
                    () => country && void loadCities(country, region),
                  )
                : <>
                  {!cityQuery && (
                    <button
                      type="button"
                      role="option"
                      aria-selected={draft?.scope === "region" && draft.regionCode === region.code}
                      className={`job-location-option is-scope${draft?.scope === "region" && draft.regionCode === region.code ? " is-selected" : ""}`}
                      onClick={() => {
                        if (country) setDraft(regionLocation(country, region, cities));
                      }}
                      onKeyDown={moveOptionFocus}
                    >
                      <span><b>{t("disc_location_use", { v: region.name })}</b></span>
                      {draft?.scope === "region" && draft.regionCode === region.code && <Check size={15} />}
                    </button>
                  )}
                  {visibleCities.map((item) => {
                    const selected = draft?.scope === "city" && draft.cityCode === item.code;
                    return (
                      <button
                        type="button"
                        role="option"
                        aria-selected={selected}
                        className={`job-location-option${selected ? " is-selected" : ""}`}
                        key={item.code}
                        onClick={() => pickCity(item)}
                        onKeyDown={(event) => {
                          if (event.key === "Enter") {
                            event.preventDefault();
                            pickCity(item, true);
                          } else moveOptionFocus(event);
                        }}
                      >
                        <span><b>{item.name}</b>{item.native && item.native !== item.name && <small>{item.native}</small>}</span>
                        {selected && <Check size={15} />}
                      </button>
                    );
                  })}
                </>}
          </div>
        </section>
      </div>

      <footer className="job-location-footer">
        <div className="job-location-current">
          <span>{t("disc_location_selected")}</span>
          <strong title={chosenPath}>{chosenPath}</strong>
          <a href="/job-cities/NOTICE.txt" target="_blank" rel="noopener noreferrer">{t("disc_location_data_sources")}</a>
        </div>
        <div className="job-location-actions">
          <Button size="sm" variant="ghost" disabled={!draft} onClick={clearDraft}>{t("disc_location_clear")}</Button>
          <Button
            ref={applyRef}
            size="sm"
            variant="primary"
            onClick={() => {
              onApply(draft);
              onClose();
            }}
          >
            {t("disc_location_apply")}
          </Button>
        </div>
      </footer>
    </div>
  );
}

export function JobLocationPicker({
  value,
  onChange,
}: {
  value: JobLocationValue | null;
  onChange: (value: JobLocationValue | null) => void;
}) {
  const { t } = useLang();
  const compact = useCompactLocationPicker();
  const [open, setOpen] = useState(false);
  const label = jobLocationLabel(value) || t("disc_city_any");
  const trigger = (
    <button
      type="button"
      className={`sel sel-sm disc-location-trigger${value ? " is-active" : ""}`}
      aria-label={t("disc_location_trigger", { v: label })}
      aria-expanded={open}
    >
      <MapPin size={14} aria-hidden="true" />
      <span className="sel-l truncate">{label}</span>
      <ChevronDown size={14} className="sel-caret" aria-hidden="true" />
    </button>
  );

  if (compact) {
    return (
      <Dialog.Root open={open} onOpenChange={setOpen}>
        <Dialog.Trigger asChild>{trigger}</Dialog.Trigger>
        <Dialog.Portal>
          <Dialog.Overlay className="disc-filter-scrim job-location-scrim" />
          <Dialog.Content className="job-location-sheet" aria-describedby={undefined}>
            <Dialog.Title className="sr-only">{t("disc_location_title")}</Dialog.Title>
            {open && (
              <LocationPickerPanel
                value={value}
                mobile
                onApply={onChange}
                onClose={() => setOpen(false)}
              />
            )}
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    );
  }

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>{trigger}</Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          className="job-location-popover"
          align="start"
          sideOffset={8}
          collisionPadding={16}
          onOpenAutoFocus={(event) => event.preventDefault()}
        >
          {open && (
            <LocationPickerPanel
              value={value}
              mobile={false}
              onApply={onChange}
              onClose={() => setOpen(false)}
            />
          )}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
