import type { ResumeFont, ResumeLanguage } from "../data/types";
export type { ResumeLanguage } from "../data/types";
export type ExplicitResumeFont = Exclude<ResumeFont, "serif" | "sans">;
export type ResumeOutputLanguage = ResumeLanguage | "mul";

/** 只用作旧数据/导入文件的初始判断；一旦写入主档，语言就是显式事实。 */
export function detectResumeLanguage(text: string): ResumeLanguage {
  const cjk = (text.match(/[一-鿿]/g) ?? []).length;
  const latin = (text.match(/[a-zA-Z]/g) ?? []).length;
  return cjk * 2 >= latin ? "zh" : "en";
}

export interface ResumeFontDefinition {
  id: ExplicitResumeFont;
  language: ResumeLanguage;
  labelKey: string;
  noteKey: string;
  preview: string;
  css: string;
  word: {
    ascii: string;
    hAnsi: string;
    eastAsia: string;
    cs: string;
    hint: string;
  };
}

const ZH_FALLBACK_SERIF = '"Noto Serif SC Variable", "Noto Serif SC", "Source Han Serif SC", serif';
const ZH_FALLBACK_SANS = '"Noto Sans SC Variable", "Noto Sans SC", "Source Han Sans SC", Arial, sans-serif';

/*
 * 简历字体优先调用操作系统随附的原版字族：Windows 使用中易宋体/黑体/楷体/仿宋，
 * macOS 使用宋体-简/黑体-简/楷体-简/华文仿宋。随产品分发的开源字体只在设备
 * 没有对应原版时兜底，不能反过来用替代字体冒充字体选择器里的原版名称。
 */
const ZH_SYSTEM_SONG = `SimSun, "Songti SC", STSong, "宋体", ${ZH_FALLBACK_SERIF}`;
const ZH_SYSTEM_HEI = `SimHei, "Heiti SC", STHeiti, "黑体", ${ZH_FALLBACK_SANS}`;
const ZH_SYSTEM_KAI = `KaiTi, "Kaiti SC", STKaiti, "楷体", "LXGW WenKai", ${ZH_FALLBACK_SERIF}`;
const ZH_SYSTEM_FANGSONG = `FangSong, STFangsong, "FangSong SC", "仿宋", "Zhuque Fangsong", ${ZH_FALLBACK_SERIF}`;

/**
 * 字体库按简历语言拆开；界面不会把中文与英文字体混在同一个选择器里。
 *
 * 中文四档以设备安装的系统原版字体开头；Noto Serif / Sans SC、霞鹜文楷和
 * 朱雀仿宋只负责缺失字体时的可嵌入兜底，避免导出缺字。
 */
export const RESUME_FONTS: readonly ResumeFontDefinition[] = [
  {
    id: "zh-song",
    language: "zh",
    labelKey: "sheet_font_zh_song",
    noteKey: "sheet_font_zh_song_note",
    preview: "中文简历",
    css: ZH_SYSTEM_SONG,
    word: { ascii: "Times New Roman", hAnsi: "Times New Roman", eastAsia: "SimSun", cs: "Times New Roman", hint: "eastAsia" },
  },
  {
    id: "zh-hei",
    language: "zh",
    labelKey: "sheet_font_zh_hei",
    noteKey: "sheet_font_zh_hei_note",
    preview: "中文简历",
    css: ZH_SYSTEM_HEI,
    word: { ascii: "Arial", hAnsi: "Arial", eastAsia: "Microsoft YaHei", cs: "Arial", hint: "eastAsia" },
  },
  {
    id: "zh-kai",
    language: "zh",
    labelKey: "sheet_font_zh_kai",
    noteKey: "sheet_font_zh_kai_note",
    preview: "中文简历",
    css: ZH_SYSTEM_KAI,
    word: { ascii: "Times New Roman", hAnsi: "Times New Roman", eastAsia: "KaiTi", cs: "Times New Roman", hint: "eastAsia" },
  },
  {
    id: "zh-fangsong",
    language: "zh",
    labelKey: "sheet_font_zh_fangsong",
    noteKey: "sheet_font_zh_fangsong_note",
    preview: "中文简历",
    css: ZH_SYSTEM_FANGSONG,
    word: { ascii: "Times New Roman", hAnsi: "Times New Roman", eastAsia: "FangSong", cs: "Times New Roman", hint: "eastAsia" },
  },
  {
    id: "en-charter",
    language: "en",
    labelKey: "sheet_font_en_charter",
    noteKey: "sheet_font_en_charter_note",
    preview: "Resume",
    css: 'Charter, XCharter, "Bitstream Charter", "Times New Roman", serif',
    /* Word/WPS 不保证安装 Charter。导出时写入成熟且跨平台可回退的 Times New Roman，
       PDF 则嵌入产品自带 Charter，不把正文栅格化。 */
    word: { ascii: "Times New Roman", hAnsi: "Times New Roman", eastAsia: "Times New Roman", cs: "Times New Roman", hint: "default" },
  },
  {
    id: "en-times",
    language: "en",
    labelKey: "sheet_font_en_times",
    noteKey: "sheet_font_en_times_note",
    preview: "Resume",
    css: '"Times New Roman", Times, "Liberation Serif", serif',
    word: { ascii: "Times New Roman", hAnsi: "Times New Roman", eastAsia: "Times New Roman", cs: "Times New Roman", hint: "default" },
  },
  {
    id: "en-arial",
    language: "en",
    labelKey: "sheet_font_en_arial",
    noteKey: "sheet_font_en_arial_note",
    preview: "Resume",
    css: 'Arial, Helvetica, "Liberation Sans", sans-serif',
    word: { ascii: "Arial", hAnsi: "Arial", eastAsia: "Arial", cs: "Arial", hint: "default" },
  },
  {
    id: "en-georgia",
    language: "en",
    labelKey: "sheet_font_en_georgia",
    noteKey: "sheet_font_en_georgia_note",
    preview: "Resume",
    css: 'Georgia, Cambria, "Times New Roman", serif',
    word: { ascii: "Georgia", hAnsi: "Georgia", eastAsia: "Georgia", cs: "Georgia", hint: "default" },
  },
  {
    id: "en-garamond",
    language: "en",
    labelKey: "sheet_font_en_garamond",
    noteKey: "sheet_font_en_garamond_note",
    preview: "Resume",
    css: 'Garamond, "EB Garamond Variable", "Iowan Old Style", Baskerville, Georgia, serif',
    word: { ascii: "Garamond", hAnsi: "Garamond", eastAsia: "Garamond", cs: "Garamond", hint: "default" },
  },
  {
    id: "en-calibri",
    language: "en",
    labelKey: "sheet_font_en_calibri",
    noteKey: "sheet_font_en_calibri_note",
    preview: "Resume",
    css: 'Calibri, Carlito, "Segoe UI", Arial, sans-serif',
    word: { ascii: "Calibri", hAnsi: "Calibri", eastAsia: "Calibri", cs: "Calibri", hint: "default" },
  },
  {
    id: "en-helvetica",
    language: "en",
    labelKey: "sheet_font_en_helvetica",
    noteKey: "sheet_font_en_helvetica_note",
    preview: "Resume",
    css: '"Helvetica Neue", Helvetica, Arial, sans-serif',
    word: { ascii: "Helvetica Neue", hAnsi: "Helvetica Neue", eastAsia: "Helvetica Neue", cs: "Helvetica Neue", hint: "default" },
  },
  /* XCharter 是用户偏好的扩展字形，作为末尾独立选项提供，不替换英文商务默认 Charter。 */
  {
    id: "en-xcharter",
    language: "en",
    labelKey: "sheet_font_en_xcharter",
    noteKey: "sheet_font_en_xcharter_note",
    preview: "Resume",
    css: '"XCharter", Charter, "Bitstream Charter", "Times New Roman", serif',
    word: { ascii: "Times New Roman", hAnsi: "Times New Roman", eastAsia: "Times New Roman", cs: "Times New Roman", hint: "default" },
  },
] as const;

const BY_ID = new Map(RESUME_FONTS.map((font) => [font.id, font]));

export function resumeFontsFor(language: ResumeLanguage): readonly ResumeFontDefinition[] {
  return RESUME_FONTS.filter((font) => font.language === language);
}

export function normalizeResumeFont(font: ResumeFont, language: ResumeLanguage): ExplicitResumeFont {
  if (font === "serif") return language === "zh" ? "zh-song" : "en-times";
  if (font === "sans") return language === "zh" ? "zh-hei" : "en-arial";
  const current = BY_ID.get(font);
  if (current?.language === language) return current.id;
  const isSans = font === "zh-hei" || font === "en-arial" || font === "en-calibri" || font === "en-helvetica";
  return language === "zh" ? (isSans ? "zh-hei" : "zh-song") : (isSans ? "en-arial" : "en-times");
}

export function resumeFontDefinition(font: ResumeFont, language: ResumeLanguage): ResumeFontDefinition {
  const id = normalizeResumeFont(font, language);
  return BY_ID.get(id) ?? RESUME_FONTS.find((candidate) => candidate.language === language) ?? RESUME_FONTS[0];
}

export function resumeFontCss(font: ResumeFont, language: ResumeLanguage): string {
  return resumeFontDefinition(font, language).css;
}
