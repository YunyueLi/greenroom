import type { ImgHTMLAttributes } from "react";

type WebpImageProps = Omit<ImgHTMLAttributes<HTMLImageElement>, "src"> & {
  /** Modern delivery asset. Browsers that understand WebP select this source. */
  webp: string;
  /** Original PNG/JPEG kept as the compatibility and failure-safe source. */
  fallback: string;
};

/**
 * Prefer a compact WebP without making the original asset unreachable.
 *
 * `display: contents` keeps the `<img>` in the caller's existing flex/grid
 * layout, so adopting `<picture>` does not add a new visual box.
 */
export function WebpImage({ webp, fallback, ...rest }: WebpImageProps) {
  const image: ImgHTMLAttributes<HTMLImageElement> = { decoding: "async", ...rest };
  return (
    <picture style={{ display: "contents" }}>
      <source srcSet={webp} type="image/webp" />
      <img {...image} src={fallback} />
    </picture>
  );
}
