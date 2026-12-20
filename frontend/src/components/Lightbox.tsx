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
      className="fixed inset-0 z-50 flex items-center justify-center bg-night-950/90 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <figure className="max-w-4xl" onClick={(e) => e.stopPropagation()}>
        <img src={src} alt={alt} className="max-h-[78vh] w-full rounded-xl border border-white/15 object-contain shadow-2xl" />
        {caption && <figcaption className="mt-3 text-center text-sm text-slate-300">{caption}</figcaption>}
      </figure>
      <button
        ref={closeRef}
        type="button"
        onClick={onClose}
        aria-label="Close image"
        className="absolute right-4 top-4 rounded-full bg-white/10 p-2 text-2xl text-white hover:bg-white/20 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
      >
        <CloseIcon />
      </button>
    </div>
  );
}
