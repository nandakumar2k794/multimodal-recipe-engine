import { AlertIcon, CheckIcon, CloseIcon, SnowflakeIcon } from "../components/icons";
import { NODE_BY_ID } from "./architecture";
import type { VisibleState } from "./engine";
import type { Check, SimNode } from "./types";

const STATUS_TONE: Record<string, string> = {
  COMPLETED: "bg-[#b6efc9] text-[#06381a]",
  FAILED: "bg-[#ffc9c9] text-[#6b1010]",
};

/** What is stored right now: the video's status, the S3 objects and the DynamoDB items. */
export function StatePanel({ state }: { state: VisibleState }) {
  const empty = !state.status && state.s3.length === 0 && state.ddb.length === 0;
  return (
    <section className="sim-panel p-4" aria-label="Live state of the stored data">
      <div className="flex items-center justify-between gap-3">
        <h3 className="label text-[#8fc2ee]">Live state</h3>
        {state.status && (
          <span className={`label px-2 py-1 ${STATUS_TONE[state.status] ?? "bg-white text-navy"}`}>{state.status}</span>
        )}
      </div>

      {empty ? (
        <p className="mt-3 text-sm text-[#b7d3ee]">Nothing stored yet.</p>
      ) : (
        <div className="mt-3 space-y-3 text-sm">
          <div>
            <p className="label text-[#8fc2ee]/80">S3 objects</p>
            <ul className="mt-1 space-y-1">
              {state.s3.length === 0 && <li className="text-[#b7d3ee]/70">none</li>}
              {state.s3.map((e) => (
                <li key={`s3-${e.id}-${e.text}`} className="sim-chip break-all font-mono text-[13px] text-white">
                  {e.text}
                </li>
              ))}
            </ul>
          </div>
          <div>
            <p className="label text-[#8fc2ee]/80">DynamoDB items</p>
            <ul className="mt-1 space-y-1">
              {state.ddb.length === 0 && <li className="text-[#b7d3ee]/70">none</li>}
              {state.ddb.map((e) => (
                <li key={`ddb-${e.id}-${e.text}`} className="sim-chip text-white">
                  {e.text}
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </section>
  );
}

const CHECK_STYLE: Record<Check["tone"], { icon: string; text: string }> = {
  pass: { icon: "bg-[#b6efc9] text-[#06381a]", text: "text-white" },
  fail: { icon: "bg-[#ffc9c9] text-[#6b1010]", text: "text-white" },
  info: { icon: "bg-[#cfe6ff] text-[#0c1a3a]", text: "text-white" },
};

export function ChecksPanel({ title, checks }: { title: string; checks: Check[] }) {
  return (
    <section className="sim-panel p-4" aria-label={title} aria-live="polite">
      <h3 className="label text-[#8fc2ee]">{title}</h3>
      <ul className="mt-3 space-y-2.5">
        {checks.map((c) => (
          <li key={c.text} className="sim-chip flex items-start gap-2.5 text-sm leading-snug">
            <span className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center text-sm ${CHECK_STYLE[c.tone].icon}`} aria-hidden="true">
              {c.tone === "pass" ? <CheckIcon /> : c.tone === "fail" ? <CloseIcon /> : <AlertIcon />}
            </span>
            <span className={CHECK_STYLE[c.tone].text}>{c.text}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

interface DrawerProps {
  notes: string[];
  node: SimNode | null;
  tab: "notes" | "service";
  onTab: (tab: "notes" | "service") => void;
  onClose: () => void;
}

/** Slide-over for the presenter: talking points for this step, or the details of a clicked service. */
export function Drawer({ notes, node, tab, onTab, onClose }: DrawerProps) {
  const showing = tab === "service" && node ? "service" : "notes";
  return (
    <aside
      className="sim-drawer sim-panel absolute bottom-3 right-3 top-3 z-20 flex w-[min(24rem,92%)] flex-col"
      aria-label="Presenter drawer"
    >
      <div className="flex items-center justify-between border-b border-white/15">
        <div role="tablist" className="flex">
          <button
            role="tab"
            aria-selected={showing === "notes"}
            onClick={() => onTab("notes")}
            className={`label px-4 py-3 ${showing === "notes" ? "bg-[#2358b5] text-white" : "text-[#b7d3ee] hover:bg-white/10"}`}
          >
            Talking points
          </button>
          <button
            role="tab"
            aria-selected={showing === "service"}
            disabled={!node}
            onClick={() => onTab("service")}
            className={`label px-4 py-3 disabled:opacity-40 ${showing === "service" ? "bg-[#2358b5] text-white" : "text-[#b7d3ee] hover:bg-white/10"}`}
          >
            Service
          </button>
        </div>
        <button onClick={onClose} aria-label="Close panel" className="px-3 py-3 text-xl text-[#b7d3ee] hover:text-white">
          <CloseIcon />
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-5">
        {showing === "notes" ? (
          notes.length === 0 ? (
            <p className="text-base text-[#b7d3ee]">No talking points for this view.</p>
          ) : (
            <ul className="space-y-4">
              {notes.map((n) => (
                <li key={n} className="flex gap-3 text-lg leading-snug text-white">
                  <SnowflakeIcon className="mt-1 shrink-0 text-base text-[#7db8f5]" /> <span>{n}</span>
                </li>
              ))}
            </ul>
          )
        ) : node ? (
          <div>
            <p className="label text-[#8fc2ee]">{node.service}</p>
            <h3 className="mt-1 text-2xl font-bold text-white">{node.title}</h3>
            <p className="mt-3 text-base leading-relaxed text-[#dcefff]">{node.detail.summary}</p>
            <h4 className="label mt-6 text-[#8fc2ee]">Configuration</h4>
            <ul className="mt-2 list-disc space-y-1.5 pl-5 text-base text-white marker:text-[#7db8f5]">
              {node.detail.config.map((c) => (
                <li key={c}>{c}</li>
              ))}
            </ul>
            <h4 className="label mt-6 text-[#8fc2ee]">Access</h4>
            <ul className="mt-2 list-disc space-y-1.5 pl-5 text-base text-white marker:text-[#7db8f5]">
              {node.detail.access.map((c) => (
                <li key={c}>{c}</li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
    </aside>
  );
}

export function nodeById(id: string | null): SimNode | null {
  return id ? (NODE_BY_ID[id] ?? null) : null;
}
