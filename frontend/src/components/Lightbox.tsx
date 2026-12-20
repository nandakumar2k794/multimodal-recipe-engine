import { useEffect, useRef } from "react";
import { CloseIcon } from "./icons";

interface Props {
  src: string;
  alt: string;
  caption?: string;
  onClose: () => void;
}

export default function Lightbox({ src, alt, caption, onClose }: Props) {
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [onClose]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={alt}
      className="fixed inset-0 z-50 flex items-center justify-center bg-navy/85 p-4"
      onClick={onClose}
    >
      <figure className="max-w-4xl bg-white p-2" onClick={(e) => e.stopPropagation()}>
        <img src={src} alt={alt} className="max-h-[75vh] w-full object-contain" />
        {caption && <figcaption className="px-2 pb-2 pt-3 text-sm text-ink">{caption}</figcaption>}
      </figure>
      <button
        ref={closeRef}
        type="button"
        onClick={onClose}
        aria-label="Close image"
        className="absolute right-4 top-4 bg-white p-2 text-2xl text-navy hover:bg-brand-tint"
      >
        <CloseIcon />
      </button>
    </div>
  );
}
