/* ============================================================================
   导入简历（全局浮层）
   ----------------------------------------------------------------------------
   简历是这个产品的地基：找岗位按它搜、机会匹配按它判、经历库从它抽、改写按它改、
   模拟面试拿它出题。凡是缺这一份就走不下去的地方，都要能在原地把它补上。

   原来不是这样：找岗位没简历，按钮把人踢去材料工作室；经历库没简历，也踢去材料
   工作室。踢走的代价不只是多点一下——他手上正在做的事（刚搜出来的一屏岗位、填了
   一半的经历表单）全丢了，回来还得从头。所以这里做成和「设置」同一类东西：挂在
   外壳上、任何一屏调 openResume() 就地弹出，存完人还在原地，那一屏自己就亮了。

   要说清的是：这不是又加了一个简历输入口。当前正文只从 store 的当前文档接口读取，
   材料工作室里那个「导入」按的也是这一个浮层——同一个入口，只是能在别处叫出来。
   ============================================================================ */

import { useEffect, useRef, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { X, FileText, Check, ScanText } from "lucide-react";
import { Button, Segmented } from "../primitives";
import { FileDrop } from "../FileDrop";
import { useLang } from "../../i18n";
import { useApp } from "./app-context";
import {
  MAX_RESUME_SETS,
  currentResumeArtifact,
  createResumeFile,
  flushSave,
  getWorkspace,
  guessResumeRole,
  initializeBaseResume,
  setProfile,
  setResumeTextIfCurrent,
  useProfile,
  useResumeText,
} from "../../data/store";
import { syncLatest } from "../../lib/sync";
import { isResumeImage, readFailKey, readFailVars, readResumeFile, RESUME_ACCEPT } from "../../lib/resume-file";
import {
  needsResumeVision,
  readResumeVisually,
  ResumeVisionError,
  type ResumeVisionProgress,
} from "../../lib/resume-vision";
import { errText } from "../../lib/err-text";
import { detectResumeLanguage } from "../../lib/resume-fonts";
import { prepareResumeImport } from "../../lib/resume-skeletons";

/** 太短的东西当不了简历：搜岗位和判匹配都要有实际内容才做得准。 */
const MIN = 40;

export function ResumeImportDialog() {
  const { t } = useLang();
  const { toast, resumeOpen, resumeCreate, setResumeOpen } = useApp();
  const saved = useResumeText();
  const profile = useProfile();
  const [mode, setMode] = useState<"file" | "paste">("file");
  const [text, setText] = useState("");
  const [name, setName] = useState("");
  const [note, setNote] = useState("");
  const [noteTone, setNoteTone] = useState<"review" | "error">("error");
  const [progress, setProgress] = useState<ResumeVisionProgress | null>(null);
  const [saving, setSaving] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  /* 每次打开都从已存的那份起手：有简历时这就是「改一改」，不是让他重新贴一遍。 */
  useEffect(() => {
    if (!resumeOpen) return;
    setText(resumeCreate ? "" : saved);
    setName("");
    setNote("");
    setNoteTone("error");
    setProgress(null);
    setSaving(false);
    setMode(!resumeCreate && saved ? "paste" : "file");
  }, [resumeOpen, resumeCreate, saved]);

  useEffect(() => () => abortRef.current?.abort(), []);

  /* 读 PDF / Word 要解压、解版面，几秒钟起步。原来这段全程没有任何反馈：他把文件
     拖进来，拖放区一动不动，多数人会再拖一次。 */
  const [reading, setReading] = useState(false);
  const takeFile = async (f: File) => {
    if (reading) return;
    setReading(true);
    try {
      await readOne(f);
    } finally {
      setReading(false);
    }
  };
  const readOne = async (f: File) => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setName(f.name);
    setNote("");
    setProgress(null);
    const r = isResumeImage(f)
      ? ({ ok: false, reason: "empty", name: f.name } as const)
      : await readResumeFile(f);
    if (!needsResumeVision(f, r)) {
      if (!r.ok) {
        setNoteTone("error");
        setNote(t(readFailKey(r.reason, "screen"), readFailVars));
        setMode("paste");
        return;
      }
      setText(r.text);
      setName(r.name);
      setNote("");
      setMode("paste");
      return;
    }
    /* 复杂版式会先尝试视觉结构恢复；若账号状态、额度或网络阻止了这一步，确定性读取
       出来的文字仍然是可用退路，不能让已读到的正文因为增强失败而变回空白。 */
    if (r.ok) {
      setText(r.text);
      setName(r.name);
    }
    try {
      const visual = await readResumeVisually(f, {
        signal: controller.signal,
        onProgress: setProgress,
      });
      setText(visual.text);
      setName(f.name);
      setNoteTone("review");
      setNote(t("rz_scan_review", { pages: visual.pages }));
      setMode("paste");
    } catch (error) {
      if (controller.signal.aborted) return;
      if (r.ok) {
        setNoteTone("review");
        setNote(t("rz_structure_fallback"));
      } else if (error instanceof ResumeVisionError) {
        setNoteTone("error");
        setNote(t(error.kind === "too-many-pages" ? "rz_scan_too_many" : "rz_scan_failed", {
          pages: 8,
        }));
      } else {
        setNoteTone("error");
        setNote(errText(error, t));
      }
      setMode("paste");
    } finally {
      setProgress(null);
      if (abortRef.current === controller) abortRef.current = null;
    }
  };

  const progressLabel = progress
    ? t(progress.phase === "rendering" ? "rz_scan_rendering" : "rz_scan_recognizing", {
        done: progress.done,
        total: progress.total,
      })
    : t("rz_reading");

  const n = text.trim().length;
  const short = n < MIN;

  return (
    <Dialog.Root
      open={resumeOpen}
      onOpenChange={(open) => {
        if (!open) abortRef.current?.abort();
        setResumeOpen(open);
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="dlg-overlay" />
        <Dialog.Content
          className="dlg dlg-gen dlg-resume-import"
          data-resume-flow={resumeCreate ? "create" : "update"}
          aria-describedby={undefined}
        >
          <div className="dlg-head">
            <Dialog.Title className="dlg-title">
              {t(!resumeCreate && saved ? "rz_update" : "studio_resume_import")}
            </Dialog.Title>
            <Dialog.Close className="dlg-x" aria-label={t("cancel")}>
              <X size={16} />
            </Dialog.Close>
          </div>

          <div className="dlg-body" aria-busy={reading}>
            <p className="gen-hint">{t("studio_resume_lede")}</p>

            <Segmented ariaLabel={t("ui_material_source")}
              value={mode}
              onChange={setMode}
              size="sm"
              options={[
                { value: "file" as const, label: t("rz_upload") },
                { value: "paste" as const, label: t("rz_paste") },
              ]}
            />

            {mode === "file" ? (
              <FileDrop
                label={reading ? progressLabel : t("ob_r_drop")}
                hint={t("ob_r_formats")}
                accept={RESUME_ACCEPT}
                onFile={(f) => void takeFile(f)}
              />
            ) : (
              <>
                {name && !note && (
                  <p className="rz-file">
                    <FileText size={14} /> <span className="truncate">{name}</span>
                    <Check size={13} className="rz-file-ok" />
                  </p>
                )}
                <textarea
                  className="dlg-textarea set-resume-ta"
                  rows={13}
                  value={text}
                  placeholder={t("set_resume_ph")}
                  onChange={(e) => setText(e.target.value)}
                  autoFocus
                />
              </>
            )}

            {note && (
              <p className={`rz-note is-${noteTone}`} role={noteTone === "error" ? "alert" : "status"}>
                {noteTone === "review" && <ScanText size={15} aria-hidden="true" />}
                <span>{note}</span>
              </p>
            )}
          </div>

          <div className="dlg-foot">
            {/* 保存灰着的时候要说清为什么，不能只是按不动 */}
            <span className="rz-count">
              {n === 0 ? "" : short ? t("rz_too_short", { n: MIN - n }) : t("rz_count", { n })}
            </span>
            <Dialog.Close asChild>
              <Button variant="ghost" size="md">
                {t("cancel")}
              </Button>
            </Dialog.Close>
            <Button
              variant="primary"
              size="md"
              onClick={async () => {
                if (saving) return;
                setSaving(true);
                const current = currentResumeArtifact();
                const editTarget = current ? { id: current.documentId, revision: current.revision } : null;
                /* 先让打开弹窗前已经在飞的同步收尾，再创建新主档。只在创建之后排队
                   还不够：旧同步若先把工作区换回旧快照，后续队列已经无从知道那份
                   新主档曾经存在。文件内容仍留在本组件状态里，所以这一步不会丢输入。 */
                await syncLatest();
                const clean = prepareResumeImport(text.trim(), detectResumeLanguage(text));
                let suggestedName: string | false;
                if (resumeCreate) {
                  const currentFiles = (getWorkspace().resumeSets ?? []).filter((item) => item.kind === "base");
                  if (currentFiles.length >= MAX_RESUME_SETS) {
                    suggestedName = false;
                  } else {
                    const initialized = createResumeFile(clean, {
                      name: guessResumeRole(clean) || t("set_default_name", { n: currentFiles.length + 1 }),
                      kind: "import",
                      language: detectResumeLanguage(clean),
                      auto: true,
                    });
                    suggestedName = initialized.ok ? initialized.suggestedName : false;
                  }
                } else {
                  const savedResult = editTarget
                    ? setResumeTextIfCurrent(
                        editTarget,
                        clean,
                        saved.trim() ? "replace" : "import",
                        detectResumeLanguage(clean)
                      )
                    : initializeBaseResume(clean, {
                        name: guessResumeRole(clean) || t("set_default_name", { n: 1 }),
                        kind: "import",
                        language: detectResumeLanguage(clean),
                        auto: true,
                      });
                  if (!savedResult.ok) {
                    setNoteTone("error");
                    setNote(t("rz_source_changed"));
                    setSaving(false);
                    return;
                  }
                  suggestedName = savedResult.suggestedName;
                }
                if (suggestedName === false) {
                  setNoteTone("error");
                  setNote(t("studio_resume_limit"));
                  setSaving(false);
                  return;
                }
                /* 导入同样是正式保存：先立刻落浏览器恢复副本，再排进最新同步队列。
                   否则弹窗打开前在飞的旧同步可能在新主档创建后把它整份覆盖回去。 */
                flushSave();
                const result = await syncLatest();
                const confirmed = result.state === "ok" && currentResumeArtifact(getWorkspace())?.text === clean;
                toast(t(confirmed ? "studio_resume_saved" : "studio_resume_saved_local", { n }), {
                  tone: confirmed ? "success" : "error",
                  ...(!profile.name?.trim() && suggestedName
                    ? {
                        action: {
                          label: t("profile_use_name", { name: suggestedName }),
                          onClick: () => setProfile({ name: suggestedName }),
                        },
                      }
                    : {}),
                });
                setResumeOpen(false);
              }}
              disabled={short || saving}
            >
              {saving ? t("ed_saving") : t("save")}
            </Button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
