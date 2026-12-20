import type { CSSProperties } from "react";

const FLAKES = 42;

/** Stable pseudo-random number in [0, 1) so the snow looks the same on every render. */
function rand(seed: number): number {
  const x = Math.sin(seed * 12.9898) * 43758.5453;
  return x - Math.floor(x);
}

const flakes = Array.from({ length: FLAKES }, (_, i) => {
  const size = 2 + rand(i + 1) * 4;
  return {
    key: i,
    style: {
      left: `${rand(i + 100) * 100}%`,
      width: `${size}px`,
      height: `${size}px`,
      opacity: 0.35 + rand(i + 200) * 0.55,
      animationDuration: `${9 + rand(i + 300) * 12}s`,
      animationDelay: `-${rand(i + 400) * 20}s`,
      filter: size < 3.2 ? "blur(0.6px)" : undefined,
      ["--drift" as string]: `${(rand(i + 500) - 0.5) * 120}px`,
    } as CSSProperties,
  };
});

/** Decorative falling snow. Hidden for users who prefer reduced motion (see index.css). */
export default function Snowfall() {
  return (
    <div className="snowfall" aria-hidden="true" data-testid="snowfall">
      {flakes.map((f) => (
        <span key={f.key} className="snowflake" style={f.style} />
      ))}
    </div>
  );
}
