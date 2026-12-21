/* 一个拖放上传区。入职引导和导入简历的浮层用的是同一个——原来两处各写一份，一处支持
   拖放、一处只能粘贴，同一件事在产品里有两种能力。 */

import { useRef, useState } from "react";
import { Upload } from "lucide-react";

export function FileDrop({
  label,
  hint,
  accept,
  onFile,
}: {
  label: string;
  hint: string;
  accept: string;
  onFile: (f: File) => void;
}) {
  const [drag, setDrag] = useState(false);
  const ref = useRef<HTMLInputElement>(null);
  const pick = () => ref.current?.click();
  return (
    <>
      <div
        className={`filedrop${drag ? " is-drag" : ""}`}
        role="button"
        tabIndex={0}
        onClick={pick}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            pick();
          }
        }}
        onDragOver={(e) => {
          e.preventDefault();
          setDrag(true);
        }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDrag(false);
          const f = e.dataTransfer.files?.[0];
          if (f) onFile(f);
        }}
      >
        <span className="filedrop-ico">
          <Upload size={20} />
        </span>
        <span className="filedrop-t">{label}</span>
        <span className="filedrop-h">{hint}</span>
      </div>
      <input
        ref={ref}
        type="file"
        hidden
        accept={accept}
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onFile(f);
          // 清掉，不然选同一个文件第二次不触发 change
          e.target.value = "";
        }}
      />
    </>
  );
}
