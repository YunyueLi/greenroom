import { useEffect, useRef } from "react";

/* ============================================================================
   点阵底纹
   ----------------------------------------------------------------------------
   两层：一层 12 像素点阵铺满，另一层用同一张点阵当遮罩、背景是跟着指针走的光斑。
   做法照 Cloudflare 的 Ask AI 侧栏，颜色换成我们自己的绿。

   原来这段只长在助手栏里。指挥台改成整屏对话之后，同一条对话在两个地方各画一遍，
   一边有底纹一边没有——所以抽出来共用，而不是复制一份到首页。

   用法：放在一个 position: relative 的容器里，它自己铺满并且不吃指针事件。
   ============================================================================ */
export function DotField({ className = "" }: { className?: string }) {
  const ref = useRef<HTMLDivElement>(null);

  /* 指针在这块里走，光斑跟着走：坐标写成自定义属性交给 CSS 的渐变，
     离开把亮度收回去。写在包裹层上，两层共用同一组坐标。 */
  useEffect(() => {
    const el = ref.current?.parentElement;
    if (!el) return;
    const move = (e: PointerEvent) => {
      const r = el.getBoundingClientRect();
      el.style.setProperty("--gx", `${Math.round(e.clientX - r.left)}px`);
      el.style.setProperty("--gy", `${Math.round(e.clientY - r.top)}px`);
      el.style.setProperty("--glow", "1");
    };
    const leave = () => el.style.setProperty("--glow", "0");
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerleave", leave);
    return () => {
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerleave", leave);
    };
  }, []);

  return (
    <div ref={ref} className={`dotfield ${className}`} aria-hidden>
      <span className="dotfield-dots" />
      <span className="dotfield-glow" />
    </div>
  );
}
