import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { BowlIcon } from "./icons";
import Snowfall from "./Snowfall";

export default function Shell({ children }: { children: ReactNode }) {
  return (
    <div className="relative min-h-screen">
      <Snowfall />
      <div className="relative z-10 flex min-h-screen flex-col">
        <header className="mx-auto flex w-full max-w-5xl items-center justify-between px-4 pt-6">
          <Link to="/" className="group flex items-center gap-3">
            <span className="ember-glow flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-amber-300 to-amber-600 text-2xl text-night-950">
              <BowlIcon />
            </span>
            <span className="font-display text-lg tracking-wide text-slate-50 group-hover:text-amber-200">
              Recipe Engine
            </span>
          </Link>
          <p className="hidden text-xs text-slate-400 sm:block">हिन्दी · தமிழ் · తెలుగు · മലയാളം · English</p>
        </header>

        <div className="flex-1">{children}</div>

        <footer className="mx-auto w-full max-w-5xl px-4 py-8 text-center text-xs text-slate-500">
          Powered by Amazon Bedrock and Amazon Transcribe. Anything the video does not clearly say or show is flagged,
          never guessed.
        </footer>
      </div>
    </div>
  );
}
