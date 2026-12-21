import { useState } from "react";
import { useLang } from "../../i18n";
import { GreenroomMark, GreenroomDoor, Wordmark } from "../../components/Brand";
import { Mark } from "../../components/primitives";
import { FileDrop } from "../../components/FileDrop";
import { WebpImage } from "../../components/WebpImage";
import { Button } from "../../components/ui/Button";
import { AvatarCropDialog } from "../../components/AvatarCropDialog";
import { DotField } from "../../components/DotField";
import type { ResumeAvatar } from "../../data/types";
import { ComponentDoc, Section } from "./Frame";

export function MediaExamples() {
  const { lang } = useLang();
  const text = (zh: string, en: string) => (lang === "zh" ? zh : en);
  const [cropFile, setCropFile] = useState<File | null>(null);
  const [avatar, setAvatar] = useState<ResumeAvatar | null>(null);
  const [file, setFile] = useState<{
    name: string;
    size: number;
    type: string;
  } | null>(null);
  return (
    <Section
      id="media"
      title={text("品牌与文件", "Brand and files")}
      description={text(
        "随包品牌资产、公司标记和文件入口。未知公司有明确回退，文件选择只展示元信息。",
        "Bundled brand assets, company marks and file controls. Unknown companies have a clear fallback; file selection only displays metadata.",
      )}
    >
      <ComponentDoc names={["brand", "brand-motion"]}>
        <div className="catalog-brand">
          <div className="catalog-wordmark">
            <GreenroomMark size={44} />
            <Wordmark />
          </div>
          <div className="ui-actions">
            <GreenroomDoor size={40} />
            <GreenroomMark size={24} />
            <span>{text("可动门形与应用图标", "Animated door mark and app icon")}</span>
          </div>
          <figure className="catalog-assistant-art">
            <DotField />
            <WebpImage
              webp="/art/art-greenroom-door.webp"
              fallback="/art/art-greenroom-door.png"
              alt={text(
                "Greenroom 欢迎插画：透出暖光的绿色木门",
                "Greenroom welcome illustration: a green door with warm light",
              )}
            />
            <figcaption>{text("助手欢迎页 · 当前使用的插画", "Assistant welcome · current illustration")}</figcaption>
          </figure>
        </div>
      </ComponentDoc>
      <ComponentDoc names={["mark"]}>
        <div className="catalog-mark-samples">
          {[24, 32, 44].map((size) => (
            <div key={size}>
              <Mark company="山岚实验室" short="EX" hue="signal" size={size} />
              <code>{size}px</code>
              <span>{text("未知公司", "Unknown company")}</span>
            </div>
          ))}
          <div>
            <Mark company="Microsoft" short="MS" hue="blue" size={32} />
            <span>Microsoft</span>
            <small>{text("随包 Logo", "Bundled logo")}</small>
          </div>
        </div>
      </ComponentDoc>
      <ComponentDoc names={["filedrop"]}>
        <FileDrop
          label={text("选择或拖入示例文件", "Choose or drop an example file")}
          hint={text(
            "TXT、Markdown、PDF、Word；仅显示文件名称和大小",
            "TXT, Markdown, PDF, Word; only the name and size are shown",
          )}
          accept=".txt,.md,.markdown,.pdf,.doc,.docx"
          onFile={(selected) =>
            setFile({
              name: selected.name,
              size: selected.size,
              type: selected.type,
            })
          }
        />
        <div id="catalog-file-result" role="status">
          {file ? (
            <div className="ui-stack">
              <p>{file.name}</p>
              <p className="ui-muted">
                {file.size.toLocaleString()} bytes · {file.type || text("未标注类型", "Unspecified type")}
              </p>
              <div>
                <Button onClick={() => setFile(null)}>{text("清空本地选择", "Clear local selection")}</Button>
              </div>
            </div>
          ) : (
            <p className="ui-muted">{text("尚未选择文件。", "No file selected.")}</p>
          )}
        </div>
      </ComponentDoc>
      <ComponentDoc names={["avatar-crop"]}>
        <FileDrop
          label={text("选择一张图片试用裁剪", "Choose an image to try cropping")}
          hint={text("PNG、JPEG、WebP；裁剪结果只留在本页", "PNG, JPEG, WebP; the cropped result stays in this page")}
          accept="image/png,image/jpeg,image/webp"
          onFile={setCropFile}
        />
        {cropFile && (
          <AvatarCropDialog
            file={cropFile}
            shape="square"
            onCancel={() => setCropFile(null)}
            onComplete={(next) => {
              setAvatar(next);
              setCropFile(null);
            }}
          />
        )}
        {avatar && (
          <div className="ui-actions">
            <img
              className="catalog-cropped-avatar"
              src={avatar.src}
              alt={text("本地裁剪结果", "Local cropped result")}
            />
            <Button onClick={() => setAvatar(null)}>{text("清空裁剪结果", "Clear cropped result")}</Button>
          </div>
        )}
      </ComponentDoc>
      <ComponentDoc names={["dot-field"]}>
        <div className="catalog-dot-field">
          <DotField />
          <p>
            {text(
              "在此区域移动指针查看背景反馈。",
              "Move the pointer across this area to inspect background feedback.",
            )}
          </p>
        </div>
      </ComponentDoc>
      <ComponentDoc names={["webp"]}>
        <figure className="catalog-image">
          <WebpImage
            webp="/art/v2-offer-celebration.webp"
            fallback="/art/v2-offer-celebration.png"
            alt={text("Greenroom 岗位录用庆祝插画示例", "Example Greenroom offer-celebration illustration")}
          />
          <figcaption>
            {text("随包产品插画，使用 WebP 与 PNG 回退。", "Bundled product illustration with WebP and PNG fallback.")}
          </figcaption>
        </figure>
      </ComponentDoc>
    </Section>
  );
}
