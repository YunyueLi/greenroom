import { useEffect, useRef, useState } from "react";
import { ImagePlus, Shuffle, Upload } from "lucide-react";
import { useApp } from "../shell/app-context";
import { useLang } from "../../i18n";
import { useAccount } from "../../lib/auth";
import { resolveAccountIdentity } from "../../lib/me";
import { Segmented, Button } from "../primitives";
import { readSquareAvatar, AvatarReadError, ME_AVATAR_MAX_KB } from "../../lib/avatar-file";
import {
  AVATAR_STYLES, DEFAULT_AVATAR_STYLE, roleAvatar, loadAvatarStyle, useAvatarStyle,
  MeAvatar, meAvatarStyle, DEFAULT_ME_AVATAR,
} from "../../lib/role-avatar";
import { Row } from "./shared";

const AVATAR_SAMPLE = "Consumer PM";

export function AppearancePane() {
  const { t, lang, setLang } = useLang();
  const { prefs, setPref, toast } = useApp();
  const acct = useAccount();
  /* the picker is the one screen that wants every style at once; opening
     设置 → 外观 is what pays for those chunks, not app start */
  useAvatarStyle(prefs.avatarStyle ?? DEFAULT_AVATAR_STYLE);
  const file = useRef<HTMLInputElement | null>(null);
  const ident = resolveAccountIdentity({
    email: acct?.email,
    displayName: acct?.displayName,
    signedInLabel: t("account_label"),
    signedOutLabel: t("auth_not_signed_in"),
    hue: "#0ea972",
    seed: prefs.meSeed,
  });
  useEffect(() => {
    AVATAR_STYLES.forEach((s) => loadAvatarStyle(s.id));
  }, []);
  return (
    <div className="set-pane">
      <h2 className="sr-only">{t("set_appearance")}</h2>
      <Row label={t("theme")} hint={t("theme_hint")}>
        <Segmented ariaLabel={t("theme")}
          size="sm"
          options={[
            { value: "system", label: t("theme_system") },
            { value: "light", label: t("theme_light") },
            { value: "dark", label: t("theme_dark") },
          ]}
          value={prefs.theme}
          onChange={(v) => setPref("theme", v as typeof prefs.theme)}
        />
      </Row>
      {prefs.theme !== "dark" && (
        <Row label={t("set_paper")} hint={t("set_paper_hint")}>
          <Segmented ariaLabel={t("set_paper")}
            size="sm"
            options={[
              { value: "cool", label: t("paper_cool") },
              { value: "warm", label: t("paper_warm") },
            ]}
            value={prefs.paper ?? "cool"}
            onChange={(v) => setPref("paper", v as typeof prefs.paper)}
          />
        </Row>
      )}
      <Row label={t("language")} hint={t("language_hint")}>
        <Segmented ariaLabel={t("language")}
          size="sm"
          options={[
            { value: "zh", label: "中文" },
            { value: "en", label: "English" },
          ]}
          value={lang}
          onChange={(v) => setLang(v as "zh" | "en")}
        />
      </Row>
      {/* Picked by looking, not by name: every swatch is the SAME role rendered
          in that style, so the grid is its own preview. */}
      <Row label={t("avatar_style")} hint={t("avatar_style_hint")} stacked>
        <div className="set-avgrid" role="radiogroup" aria-label={t("avatar_style")}>
          {AVATAR_STYLES.map((s) => {
            const on = (prefs.avatarStyle ?? DEFAULT_AVATAR_STYLE) === s.id;
            return (
              <button
                key={s.id}
                role="radio"
                aria-checked={on}
                className={`set-avopt ${on ? "is-on" : ""}`}
                onClick={() => setPref("avatarStyle", s.id)}
              >
                <img
                  className={`set-avopt-img ${s.id === "pixelArt" ? "is-pixel" : ""}`}
                  src={roleAvatar(AVATAR_SAMPLE, s.id)}
                  width={40}
                  height={40}
                  alt=""
                  aria-hidden
                  draggable={false}
                />
                <span className="set-avopt-l">{lang === "zh" ? s.zh : s.en}</span>
              </button>
            );
          })}
        </div>
      </Row>
      {/* 自己的头像也走同一套 DiceBear 风格（CC0、本地生成、不联网），种子是他的名字。
          十种风格与上面那一组同序同位：两组共用一套风格，格子对不齐就没法上下比着看。
          这里原来还有第十一格「首字母」，而且是默认值——一个色块顶着名字里的两个字，
          在纸白＋衬线这套版面里是最扎眼的一块。那一格连同它的兜底一起去掉了，
          现在只有两种长相：生成式头像，或者自己传的照片。 */}
      <Row label={t("me_avatar")} hint={t("me_avatar_hint")} stacked>
        <div className="set-avgrid" role="radiogroup" aria-label={t("me_avatar")}>
          {AVATAR_STYLES.map((s) => {
            const on = meAvatarStyle(prefs.meAvatar) === s.id && (prefs.meAvatar ?? "") !== "photo";
            return (
              <button
                key={s.id}
                role="radio"
                aria-checked={on}
                className={`set-avopt ${on ? "is-on" : ""}`}
                onClick={() => setPref("meAvatar", s.id)}
              >
                <img
                  className={`set-avopt-img ${s.id === "pixelArt" ? "is-pixel" : ""}`}
                  src={roleAvatar(ident.seed, s.id)}
                  width={40}
                  height={40}
                  alt=""
                  aria-hidden
                  draggable={false}
                />
                <span className="set-avopt-l">{lang === "zh" ? s.zh : s.en}</span>
              </button>
            );
          })}

          {/* 上传自己的照片。它和上面十种是同一组单选里的一格：选了它就用这张照片。
              没上传过的时候这一格是一个「＋」，点了先挑文件；上传过就显示那张照片，
              旁边给一个换掉的入口。 */}
          <button
            role="radio"
            aria-checked={(prefs.meAvatar ?? "") === "photo"}
            className={`set-avopt ${(prefs.meAvatar ?? "") === "photo" ? "is-on" : ""}`}
            onClick={() => (prefs.mePhoto ? setPref("meAvatar", "photo") : file.current?.click())}
          >
            {prefs.mePhoto ? (
              <img className="set-avopt-img is-photo" src={prefs.mePhoto} width={40} height={40} alt="" aria-hidden />
            ) : (
              <span className="set-avopt-add" aria-hidden>
                <ImagePlus size={18} />
              </span>
            )}
            <span className="set-avopt-l">{t("me_avatar_photo")}</span>
          </button>
        </div>

        {/* 两个动作：换一张照片，和重摇生成式头像的种子。
            种子这件事没有它就说不通——十种风格都按名字生成，同一个名字永远同一张脸，
            想换只能改名字。 */}
        <div className="set-avactions">
          <input
            ref={file}
            type="file"
            accept="image/*"
            hidden
            onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (!f) return;
              try {
                const src = await readSquareAvatar(f);
                setPref("mePhoto", src);
                setPref("meAvatar", "photo");
                toast(t("me_photo_done"), { tone: "success" });
              } catch (err) {
                const kind = err instanceof AvatarReadError ? err.kind : "decode";
                toast(t("me_photo_err_" + kind, { kb: ME_AVATAR_MAX_KB }), { tone: "error" });
              }
            }}
          />
          <Button variant="secondary" size="sm" icon={<Upload size={14} />} onClick={() => file.current?.click()}>
            {prefs.mePhoto ? t("me_photo_change") : t("me_photo_pick")}
          </Button>
          {(prefs.meAvatar ?? "") !== "photo" && (
            <Button
              variant="secondary"
              size="sm"
              icon={<Shuffle size={14} />}
              onClick={() => setPref("meSeed", Math.random().toString(36).slice(2, 10))}
            >
              {t("me_avatar_roll")}
            </Button>
          )}
          {prefs.mePhoto && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setPref("mePhoto", "");
                if ((prefs.meAvatar ?? "") === "photo") setPref("meAvatar", DEFAULT_ME_AVATAR);
              }}
            >
              {t("me_photo_clear")}
            </Button>
          )}
        </div>
      </Row>

    </div>
  );
}
/* one fixed seed across the whole picker, so the swatches differ by STYLE only */
