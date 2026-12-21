/* ============================================================================
   发送到微信：一个二维码 + 一个只读链接
   ----------------------------------------------------------------------------
   微信里传不了一份能直接看的简历——发文件对方要下载、发图看不清、发 PDF 在手机上
   要装阅读器。中文求职里真实的做法是给一个二维码，对方扫开就在手机浏览器里读。

   这个面板只管四件事：生成链接、显示二维码、复制链接、立刻失效。冻稿子、挑字体、
   编二维码全在 lib/resume-share.ts，这里一行都不算。

   两条纪律
   --------
   · **二维码在本机画。** 把简历链接贴到第三方生成网站上换一张图，等于把这份简历
     交给了那个网站。所以 qrSvg 是自己写的编码器，不引库也不联网。
   · **有效期要写在脸上。** 简历是最敏感的个人材料，「这个链接什么时候失效」不该
     藏在说明里等他去问。生成之前就说默认七天，生成之后写明具体到哪一天。

   样式在 styles/share.css，由这个文件自己引进来：入口挂在哪一屏由主会话决定，
   组件不该要求它先去 main.tsx 加一行。
   ============================================================================ */
import { useEffect, useMemo, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { X, Copy, RefreshCw, CircleSlash, Smartphone } from "lucide-react";
import { useLang } from "../i18n";
import { Button, ErrorNote, AiWorking } from "./primitives";
import { ConfirmDialog } from "./ConfirmDialog";
import { useApp } from "./shell/app-context";
import type { ResumeArtifact } from "../data/store";
import { isShareSnapshotCurrent, shareMatchesArtifact } from "../lib/resume-delivery-policy.mjs";
import {
  buildSnapshot,
  createShare,
  revokeShare,
  savedShares,
  rememberShare,
  forgetShare,
  qrSvg,
  ShareError,
  type ShareLink,
} from "../lib/resume-share";
import "../styles/share.css";

/** 失败原因 → 文案键。ShareError 的 kind 是我们自己判的，所以能给出下一步 */
const ERR_KEY: Record<string, string> = {
  empty: "rsh_err_empty",
  login: "rsh_err_login",
  "too-big": "rsh_err_big",
  limit: "rsh_err_limit",
  net: "rsh_err_net",
  server: "rsh_err_server",
};

function fmtDay(iso: string, lang: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  if (lang === "en") {
    return d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
  }
  return `${d.getMonth() + 1} 月 ${d.getDate()} 日`;
}

/** 地址栏那一版：去掉协议头，屏幕上短一截，复制出去的仍然是完整链接 */
function pretty(url: string): string {
  return url.replace(/^https?:\/\//, "");
}

/** 和生成按钮共用同一条纸面冻结路径；复用判断不能另算一枚只含正文的 hash。 */
function captureVisibleSnapshot(language: "zh" | "en") {
  const visibleResume = document.querySelector<HTMLElement>(".studio-doc-wrap");
  return buildSnapshot({ lang: language, root: visibleResume ?? document });
}

export function ResumeShare({
  open,
  onOpenChange,
  artifact,
}: {
  open: boolean;
  onOpenChange: (b: boolean) => void;
  /** 当前或历史成品的不可变身份；旧链接只能回到这一个精确版本。 */
  artifact: Pick<ResumeArtifact, "resumeFileId" | "documentId" | "versionId" | "revision" | "textHash" | "language">;
}) {
  const { t, lang } = useLang();
  const { toast } = useApp();
  const [link, setLink] = useState<ShareLink | null>(null);
  const [busy, setBusy] = useState(false);
  const [checkingLink, setCheckingLink] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [killOpen, setKillOpen] = useState(false);

  /* 打开时只有“成品身份 + 此刻真实纸面”都一致才摆回旧二维码。artifact 只描述正文；
     隐藏经历、院校标签、版式和水印都在 buildSnapshot.hash 里。任一项变化后继续复用
     旧链接，会让用户以为对方看到的是当前纸面，实际却仍是改动前的快照。 */
  useEffect(() => {
    if (!open) return;
    let live = true;
    setErr(null);
    /* 先摆回身份完全一致的候选链接，再核对真实纸面 hash。这样重新打开面板不会先
       闪成“尚未生成”，同时也不会短暂露出另一份简历或旧版正文的二维码。校验期间
       禁用复制、作废与重新生成；纸面不一致或无法测量时再安全撤下候选。 */
    const candidate = savedShares().find((item) => shareMatchesArtifact(item, artifact)) ?? null;
    setLink(candidate);
    setCheckingLink(true);
    void captureVisibleSnapshot(artifact.language)
      .then((snapshot) => {
        if (!live) return;
        setLink(candidate && isShareSnapshotCurrent(candidate, artifact, snapshot.hash) ? candidate : null);
      })
      .catch(() => {
        /* 打开面板时量不到纸面就不复用旧链接；用户点生成时走原有可重试错误路径。 */
        if (live) setLink(null);
      })
      .finally(() => {
        if (live) setCheckingLink(false);
      });
    return () => {
      live = false;
    };
  }, [open, artifact.resumeFileId, artifact.documentId, artifact.versionId, artifact.revision, artifact.textHash, artifact.language]);

  const make = async () => {
    if (checkingLink) return;
    setBusy(true);
    setErr(null);
    try {
      /* 只冻结工作区中央当前可见的那份纸面。版式菜单里的缩略图也使用 ResumeSheet；
         从整个 document 收集会把缩略图一并发进分享页，历史版尤其可能混入最新版。 */
      const snap = await captureVisibleSnapshot(artifact.language);
      const made = await createShare(snap);
      const bound = {
        ...made,
        resumeFileId: artifact.resumeFileId,
        documentId: artifact.documentId,
        versionId: artifact.versionId,
        revision: artifact.revision,
        contentHash: artifact.textHash,
        language: artifact.language,
      };
      rememberShare(bound);
      setLink(bound);
    } catch (e) {
      const kind = e instanceof ShareError ? e.kind : "server";
      setErr(t(ERR_KEY[kind] ?? "rsh_err_server"));
    } finally {
      setBusy(false);
    }
  };

  const copy = async () => {
    if (!link || checkingLink) return;
    try {
      await navigator.clipboard.writeText(link.url);
      toast(t("copied_link"), { tone: "success" });
    } catch {
      toast(t("copy_failed"), { tone: "error" });
    }
  };

  /* 作废失败时那条链接可能还公开可访问，所以在服务端真的确认之前，本机这条记录
     一个字都不能丢。
     ------------------------------------------------------------------------
     原来的写法是先 setLink(null) + forgetShare(code) 把它从界面和本机记录里抹掉，
     再去请求服务端。服务端那一步失败之后：提示写着「链接可能还开着，稍后再试一次」，
     而 code 已经没了，那条仍然对外开着的简历链接此后既列不出来、也再无入口作废。
     现在成功了才撤，失败就留在屏幕上，并且重试的是作废本身。 */
  const [killErr, setKillErr] = useState(false);
  const kill = async () => {
    if (!link || busy || checkingLink) return;
    const code = link.code;
    setBusy(true);
    setErr("");
    setKillErr(false);
    try {
      await revokeShare(code);
      forgetShare(code);
      setLink(null);
      toast(t("rsh_killed"), { tone: "success" });
    } catch {
      setErr(t("rsh_err_kill"));
      setKillErr(true);
    } finally {
      setBusy(false);
    }
  };

  /* 二维码只跟链接有关，重画一次要跑一整轮纠错编码，别跟着每次重渲染算 */
  const qr = useMemo(() => (link ? qrSvg(link.url, { className: "rsh-qr-svg" }) : ""), [link]);

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="dlg-overlay" />
        <Dialog.Content className="dlg rsh" aria-describedby={undefined}>
          <div className="dlg-head">
            <Dialog.Title className="dlg-title">{t("rsh_title")}</Dialog.Title>
            <Dialog.Close className="dlg-x" aria-label={t("cancel")}>
              <X size={16} />
            </Dialog.Close>
          </div>

          <div className="dlg-body rsh-body">
            {link ? (
              <>
                <div className="rsh-qr" aria-label={t("rsh_qr_alt")} dangerouslySetInnerHTML={{ __html: qr }} />
                <p className="rsh-scan">
                  <Smartphone size={13} />
                  {t("rsh_scan")}
                </p>
                <div className="rsh-link">
                  <span className="rsh-url" title={link.url}>
                    {pretty(link.url)}
                  </span>
                  <Button variant="ghost" size="sm" icon={<Copy size={14} />} onClick={copy} disabled={checkingLink}>
                    {t("copy_result")}
                  </Button>
                </div>
                <p className="rsh-until">{t("rsh_until", { d: fmtDay(link.expires, lang) })}</p>
                <p className="rsh-note">{t("rsh_snapshot")}</p>
              </>
            ) : (
              <>
                <p className="rsh-lead">{t("rsh_lead")}</p>
                <ul className="rsh-facts">
                  <li>{t("rsh_fact_days")}</li>
                  <li>{t("rsh_fact_readonly")}</li>
                  <li>{t("rsh_fact_kill")}</li>
                </ul>
              </>
            )}
            {(busy || checkingLink) && <AiWorking label={t(checkingLink ? "rsh_checking" : "rsh_working")} />}
            {/* 重试的是刚才失败的那件事。作废砸了却把重试绑到「生成」上，按下去是
                再对外发一份新链接，而他以为自己把旧的关掉了。 */}
            {err && (
              <ErrorNote
                text={err}
                onRetry={killErr ? () => void kill() : make}
                retryLabel={t(killErr ? "rsh_kill_again" : "retry")}
              />
            )}
          </div>

          <div className="dlg-foot rsh-foot">
            {link && (
              <Button
                variant="ghost"
                size="md"
                icon={<CircleSlash size={14} />}
                className="rsh-kill"
                disabled={checkingLink}
                onClick={() => setKillOpen(true)}
              >
                {t("rsh_kill")}
              </Button>
            )}
            <Button
              variant={link ? "secondary" : "primary"}
              size="md"
              icon={link ? <RefreshCw size={14} /> : undefined}
              disabled={busy || checkingLink}
              onClick={make}
            >
              {link ? t("rsh_again") : t("rsh_make")}
            </Button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>

      <ConfirmDialog
        open={killOpen}
        onOpenChange={setKillOpen}
        title={t("rsh_kill_t")}
        body={t("rsh_kill_b")}
        confirmLabel={t("rsh_kill_go")}
        onConfirm={kill}
      />
    </Dialog.Root>
  );
}
