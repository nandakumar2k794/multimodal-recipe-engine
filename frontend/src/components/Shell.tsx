import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { BowlIcon } from "./icons";
import Snowfall from "./Snowfall";

export default function Shell({ children }: { children: ReactNode }) {
  return (
    <div className="relative min-h-screen">
      <Snowfall />
      <div className="relative z-10 flex min-h-screen flex-col">
        <header className="border-b border-white/10 bg-navy">
          <div className="mx-auto flex h-14 w-full max-w-6xl items-center justify-between px-4">
            <Link to="/" className="flex items-center gap-3 text-white">
              <span className="flex h-8 w-8 items-center justify-center bg-brand text-xl text-white">
                <BowlIcon />
              </span>
              <span className="text-base font-semibold tracking-tight">Recipe Engine</span>
            </Link>
            <div className="flex items-center gap-6">
              <p className="label hidden text-brand-light md:block">हिन्दी · தமிழ் · తెలుగు · മലയാളം · English</p>
              <Link to="/simulator" className="label border border-brand-light/60 px-3 py-1.5 text-white hover:bg-brand">
                How it works
              </Link>
            </div>
          </div>
        </header>

        <div className="flex-1">{children}</div>

        <footer className="mx-auto w-full max-w-6xl px-4 py-8 text-sm text-ink/75">
          Powered by Amazon Bedrock and Amazon Transcribe. Anything the video does not clearly say or show is flagged,
          never guessed.
        </footer>
      </div>
    </div>
  );
}
