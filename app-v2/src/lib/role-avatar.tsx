import { useEffect, useSyncExternalStore } from "react";
import { createAvatar, type StyleOptions } from "@dicebear/core";
import { pixelArt } from "@dicebear/collection";
import { UserRound } from "lucide-react";
import { useApp } from "../components/shell/app-context";
import { toneOptions } from "./avatar-tone";

/* ============================================================================
   Role portrait — the knowledge base's signature avatar, now switchable.

   DiceBear (CC0), generated deterministically and seeded by the role's English
   title, so one seat wears the same face everywhere it appears (map seat, list
   row, ⌘K result, 工卡). Generated in-process, no network. Memoized per
   style + seed.

   The STYLE is a user preference (设置 → 外观). pixel-art stays the default and
   is the only one bundled up front; every other style is a lazy chunk, loaded
   the moment it is actually chosen. That matters: statically importing all ten
   put 1.3 MB (459 KB gzipped) into the main bundle, roughly doubling it, for a
   preference most people never touch. Until a chosen style has arrived the
   portrait renders as pixel-art, then swaps in — one frame, once per session.
   ============================================================================ */

/* eslint-disable @typescript-eslint/no-explicit-any */
type Style = Parameters<typeof createAvatar>[0];

export const DEFAULT_AVATAR_STYLE = "pixelArt";

/* One module per style (src/lib/avatar-styles/*) so each dynamic import is its
   own tree-shaken chunk — `import("@dicebear/collection")` would drag in all 31. */
const LOADERS: Record<string, () => Promise<{ style: Style }>> = {
  notionists: () => import("./avatar-styles/notionists"),
  openPeeps: () => import("./avatar-styles/openPeeps"),
  lorelei: () => import("./avatar-styles/lorelei"),
  micah: () => import("./avatar-styles/micah"),
  adventurer: () => import("./avatar-styles/adventurer"),
  avataaars: () => import("./avatar-styles/avataaars"),
  bottts: () => import("./avatar-styles/bottts"),
  thumbs: () => import("./avatar-styles/thumbs"),
  shapes: () => import("./avatar-styles/shapes"),
};

/** 账号默认使用「抽象」生成式头像；按账号种子稳定生成，保留用户主动选择的风格。 */
export const DEFAULT_ME_AVATAR = "thumbs";

export const AVATAR_STYLES: { id: string; zh: string; en: string }[] = [
  { id: "pixelArt", zh: "像素", en: "Pixel" },
  { id: "notionists", zh: "手绘线条", en: "Line" },
  { id: "openPeeps", zh: "手绘人物", en: "Peeps" },
  { id: "lorelei", zh: "细线插画", en: "Lorelei" },
  { id: "micah", zh: "扁平插画", en: "Flat" },
  { id: "adventurer", zh: "冒险者", en: "Adventurer" },
  { id: "avataaars", zh: "经典卡通", en: "Classic" },
  { id: "bottts", zh: "机器人", en: "Bots" },
  { id: "thumbs", zh: "抽象", en: "Abstract" },
  { id: "shapes", zh: "几何色块", en: "Shapes" },
];

/* ---- tiny store: which styles have arrived --------------------------------- */
const ready: Record<string, Style> = { pixelArt: pixelArt as Style };
const inflight = new Set<string>();
/* 拿不到的（离线、chunk 404）。记下来才好把等待态收掉——否则自己的头像会一直
   停在那个空圆底上，等一个永远不来的分包。 */
const failed = new Set<string>();
let version = 0;
const subs = new Set<() => void>();
const subscribe = (f: () => void) => {
  subs.add(f);
  return () => subs.delete(f);
};

/** Kick off a style's chunk if it isn't here yet. Safe to call repeatedly. */
export function loadAvatarStyle(id: string) {
  if (ready[id] || inflight.has(id) || !LOADERS[id]) return;
  inflight.add(id);
  LOADERS[id]()
    .then((m) => {
      ready[id] = m.style;
      failed.delete(id);
    })
    .catch(() => failed.add(id))
    .finally(() => {
      inflight.delete(id);
      version++;
      subs.forEach((f) => f());
    });
}

/** 这个风格是不是已经确定拿不到了。等待态据此收尾，改用兜底风格。 */
export function avatarStyleFailed(id: string): boolean {
  return failed.has(id);
}

const STYLE_IDS = new Set(AVATAR_STYLES.map((s) => s.id));

/**
 * 存档里那个值该按哪种风格画。
 * `initials`（老默认）、`photo`、没存过、以及认不出来的值，一律归到 DEFAULT_ME_AVATAR。
 */
export function meAvatarStyle(stored?: string | null): string {
  return stored && STYLE_IDS.has(stored) ? stored : DEFAULT_ME_AVATAR;
}

const cache = new Map<string, string>();

/** A data-URI portrait for `seed`. Falls back to pixel-art while `styleId`'s
    chunk is still in flight, so nothing ever renders empty. */
export function roleAvatar(seed: string, styleId = DEFAULT_AVATAR_STYLE): string {
  const style = ready[styleId] ?? ready[DEFAULT_AVATAR_STYLE];
  const id = ready[styleId] ? styleId : DEFAULT_AVATAR_STYLE;
  const key = `${id}|${(seed || "greenroom").trim()}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const uri = createAvatar(style, {
    seed: (seed || "greenroom").trim(),
    size: 80,
    radius: 0,
    backgroundColor: [],
    // 肤色不用各风格自带的候选表：那张表是整条色阶均分，生成一屏人像深色调接近一半。
    // 见 avatar-tone.ts —— 一种肤色都没删，只是改了抽中的比例
    ...toneOptions(id),
  } as StyleOptions<any>).toDataUri();
  cache.set(key, uri);
  return uri;
}

/** The style actually renderable right now, re-rendering when a chunk lands. */
export function useAvatarStyle(want?: string): string {
  const id = want ?? DEFAULT_AVATAR_STYLE;
  useSyncExternalStore(subscribe, () => version, () => version);
  useEffect(() => loadAvatarStyle(id), [id]);
  return ready[id] ? id : DEFAULT_AVATAR_STYLE;
}

/**
 * 用户自己的头像。
 * 岗位席位那套 DiceBear 风格同样可以用在自己头上——同一套生成、同一批风格、同一份
 * 许可（CC0，本地生成不联网），种子换成他的名字，所以名字一改头像就跟着变。
 * 只有两种长相：自己传的那张照片，或者生成式头像（默认见 DEFAULT_ME_AVATAR）。
 */
export function MeAvatar({
  name,
  hue,
  size = 26,
  seed,
}: {
  name: string;
  /** 等待生成式头像到位时那个圆底的底色 */
  hue: string;
  size?: number;
  /** 生成式头像的种子；不给就用名字（点过「换一个」的人从偏好里带进来） */
  seed?: string;
}) {
  const { prefs } = useApp();
  const photo = prefs.mePhoto ?? "";
  /* 挑了上传又把图删掉的，回到生成式头像，不留一个空框 */
  const usePhoto = (prefs.meAvatar ?? "") === "photo" && !!photo;
  const want = usePhoto ? DEFAULT_ME_AVATAR : meAvatarStyle(prefs.meAvatar);
  // useAvatarStyle 必须无条件调用
  const styleId = useAvatarStyle(want);

  if (usePhoto) {
    return (
      <img
        className="avatar-img is-photo"
        src={photo}
        width={size}
        height={size}
        alt=""
        aria-hidden
        draggable={false}
      />
    );
  }

  /* 这一种还在路上：先摆一个中性圆底（.avatar-img 自带底色），别拿别的风格顶上去——
     先画一张脸再换成另一张脸，比空着半秒更显眼。确定拿不到了就走兜底风格。 */
  if (styleId !== want && !avatarStyleFailed(want)) {
    return (
      <span
        className="avatar-img"
        style={{ display: "inline-block", width: size, height: size, "--h": hue } as React.CSSProperties}
        aria-hidden
      />
    );
  }
  return (
    <img
      className={`avatar-img ${styleId === "pixelArt" ? "is-pixel" : ""}`}
      src={roleAvatar(seed || name, styleId)}
      width={size}
      height={size}
      alt=""
      aria-hidden
      draggable={false}
    />
  );
}

/** 全局账号入口的头像。未登录不是「某个没有名字的人」，而是没有账号身份：用中性的
    账户图标，不能生成一张看似真实的随机人像。登录后才使用用户选择或上传的头像。 */
export function AccountAvatar({
  signedIn,
  name,
  hue,
  size = 26,
  seed,
}: {
  signedIn: boolean;
  name: string;
  hue: string;
  size?: number;
  seed?: string;
}) {
  if (!signedIn) {
    return (
      <span
        className="avatar-img account-avatar-empty"
        style={{ width: size, height: size } as React.CSSProperties}
        aria-hidden
      >
        <UserRound size={Math.max(14, Math.round(size * 0.5))} strokeWidth={1.8} />
      </span>
    );
  }
  return <MeAvatar name={name} hue={hue} size={size} seed={seed} />;
}

/** Framed portrait in whatever style the user picked. `size` is the rendered
    box in px; pixel-art is nearest-neighbour upscaled so its pixels stay crisp
    (the other styles are vector and must NOT get that treatment). */
export function RoleAvatar({
  seed,
  size = 24,
  className,
}: {
  seed: string;
  size?: number;
  className?: string;
}) {
  const { prefs } = useApp();
  const styleId = useAvatarStyle(prefs.avatarStyle ?? DEFAULT_AVATAR_STYLE);
  return (
    <img
      className={`${className ?? ""} ${styleId === "pixelArt" ? "is-pixel" : ""}`}
      src={roleAvatar(seed, styleId)}
      width={size}
      height={size}
      alt=""
      aria-hidden
      draggable={false}
    />
  );
}
