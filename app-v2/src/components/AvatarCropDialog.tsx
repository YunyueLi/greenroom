import { useEffect, useRef, useState } from "react";
import type { KeyboardEvent, PointerEvent as ReactPointerEvent } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import type { ResumeAvatar } from "../data/types";
import {
  AVATAR_MAX_KB,
  AvatarReadError,
  avatarFromCropCanvas,
  decodeAvatarFile,
  type AvatarError,
} from "../lib/avatar-file";
import { useLang } from "../i18n";
import { Button, IconButton } from "./primitives";

/* 预览画布按 2 倍常见显示尺寸绘制，拖动时足够细；落盘前再缩到 250×300。 */
const CROP_W = 500;
const CROP_H = 600;
const MIN_ZOOM = 1;
const MAX_ZOOM = 3;

type ImageInfo = { width: number; height: number };
type Offset = { x: number; y: number };

function metrics(image: ImageInfo, zoom: number) {
  const base = Math.max(CROP_W / image.width, CROP_H / image.height);
  const width = image.width * base * zoom;
  const height = image.height * base * zoom;
  return {
    width,
    height,
    maxX: Math.max(0, (width - CROP_W) / 2),
    maxY: Math.max(0, (height - CROP_H) / 2),
  };
}

function clampOffset(image: ImageInfo, zoom: number, offset: Offset): Offset {
  const m = metrics(image, zoom);
  return {
    x: Math.max(-m.maxX, Math.min(m.maxX, offset.x)),
    y: Math.max(-m.maxY, Math.min(m.maxY, offset.y)),
  };
}

export function AvatarCropDialog({
  file,
  shape,
  onCancel,
  onComplete,
}: {
  file: File;
  /** 只为兼容旧头像记录；形状的可见设置已经放到版式面板 */
  shape: ResumeAvatar["shape"];
  onCancel: () => void;
  onComplete: (avatar: ResumeAvatar) => void;
}) {
  const { t } = useLang();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const bitmapRef = useRef<ImageBitmap | null>(null);
  const dragRef = useRef<{ id: number; x: number; y: number; offset: Offset } | null>(null);
  const [image, setImage] = useState<ImageInfo | null>(null);
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState<Offset>({ x: 0, y: 0 });
  const [error, setError] = useState<AvatarError | null>(null);

  useEffect(() => {
    let active = true;
    bitmapRef.current?.close?.();
    bitmapRef.current = null;
    setImage(null);
    setZoom(1);
    setOffset({ x: 0, y: 0 });
    setError(null);

    void decodeAvatarFile(file)
      .then((bitmap) => {
        if (!active) {
          bitmap.close?.();
          return;
        }
        bitmapRef.current = bitmap;
        setImage({ width: bitmap.width, height: bitmap.height });
      })
      .catch((cause) => {
        if (!active) return;
        setError(cause instanceof AvatarReadError ? cause.kind : "decode");
      });

    return () => {
      active = false;
    };
  }, [file]);

  useEffect(
    () => () => {
      bitmapRef.current?.close?.();
      bitmapRef.current = null;
    },
    []
  );

  useEffect(() => {
    if (!image) return;
    setOffset((cur) => clampOffset(image, zoom, cur));
  }, [image, zoom]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const bitmap = bitmapRef.current;
    if (!canvas || !bitmap || !image) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const m = metrics(image, zoom);
    ctx.clearRect(0, 0, CROP_W, CROP_H);
    ctx.fillStyle = "#171816";
    ctx.fillRect(0, 0, CROP_W, CROP_H);
    ctx.drawImage(
      bitmap,
      (CROP_W - m.width) / 2 + offset.x,
      (CROP_H - m.height) / 2 + offset.y,
      m.width,
      m.height
    );
  }, [image, offset, zoom]);

  const pointerPoint = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    return {
      x: ((event.clientX - rect.left) / rect.width) * CROP_W,
      y: ((event.clientY - rect.top) / rect.height) * CROP_H,
    };
  };

  const moveBy = (dx: number, dy: number) => {
    if (!image) return;
    setOffset((cur) => clampOffset(image, zoom, { x: cur.x + dx, y: cur.y + dy }));
  };

  const onPointerDown = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!image) return;
    const point = pointerPoint(event);
    dragRef.current = { id: event.pointerId, x: point.x, y: point.y, offset };
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const drag = dragRef.current;
    if (!image || !drag || drag.id !== event.pointerId) return;
    const point = pointerPoint(event);
    setOffset(
      clampOffset(image, zoom, {
        x: drag.offset.x + point.x - drag.x,
        y: drag.offset.y + point.y - drag.y,
      })
    );
  };

  const stopDrag = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (dragRef.current?.id !== event.pointerId) return;
    dragRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLCanvasElement>) => {
    const step = event.shiftKey ? 24 : 8;
    if (event.key === "ArrowLeft") moveBy(-step, 0);
    else if (event.key === "ArrowRight") moveBy(step, 0);
    else if (event.key === "ArrowUp") moveBy(0, -step);
    else if (event.key === "ArrowDown") moveBy(0, step);
    else return;
    event.preventDefault();
  };

  const complete = () => {
    const canvas = canvasRef.current;
    if (!canvas || !image || error) return;
    try {
      onComplete(avatarFromCropCanvas(canvas, shape));
    } catch (cause) {
      setError(cause instanceof AvatarReadError ? cause.kind : "decode");
    }
  };

  const errorText = error
    ? error === "too-big"
      ? t("ed_photo_err_big", { n: AVATAR_MAX_KB })
      : t("ed_photo_err_" + error)
    : "";

  return (
    <Dialog.Root open onOpenChange={(open) => !open && onCancel()}>
      <Dialog.Portal>
        <Dialog.Overlay className="dlg-overlay avatar-crop-overlay" />
        <Dialog.Content className="avatar-crop" aria-describedby="avatar-crop-help">
          <div className="avatar-crop-head">
            <Dialog.Title className="dlg-title">{t("ed_photo_crop_title")}</Dialog.Title>
            <Dialog.Close asChild>
              <IconButton className="avatar-crop-close" label={t("cancel")}>
                <X size={16} />
              </IconButton>
            </Dialog.Close>
          </div>

          <p id="avatar-crop-help" className="avatar-crop-help">
            {t("ed_photo_crop_help")}
          </p>

          <div className="avatar-crop-stage" aria-busy={!image && !error}>
            <canvas
              ref={canvasRef}
              className="avatar-crop-canvas"
              width={CROP_W}
              height={CROP_H}
              tabIndex={image ? 0 : -1}
              aria-label={t("ed_photo_crop_canvas")}
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={stopDrag}
              onPointerCancel={stopDrag}
              onKeyDown={onKeyDown}
            />
            {image && <span className="avatar-crop-grid" aria-hidden="true" />}
            {image && (shape === "square" || shape === "circle") && (
              <span className={`avatar-crop-safe is-${shape}`} aria-hidden="true" />
            )}
            {!image && !error && <span className="avatar-crop-loading" role="status">{t("ed_photo_crop_loading")}</span>}
          </div>

          {error ? (
            <p className="avatar-crop-error" role="alert">{errorText}</p>
          ) : (
            <label className="avatar-crop-zoom">
              <span>{t("ed_photo_crop_zoom")}</span>
              <input
                type="range"
                min={MIN_ZOOM}
                max={MAX_ZOOM}
                step={0.01}
                value={zoom}
                disabled={!image}
                onChange={(event) => setZoom(Number(event.target.value))}
              />
            </label>
          )}

          <div className="avatar-crop-actions">
            <Button variant="secondary" onClick={onCancel}>{t("cancel")}</Button>
            <Button variant="primary" disabled={!image || !!error} onClick={complete}>{t("ed_photo_crop_done")}</Button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
