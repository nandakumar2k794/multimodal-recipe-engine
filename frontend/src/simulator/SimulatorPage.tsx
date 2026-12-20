import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { api } from "../api/client";
import type { VideoStatus } from "../api/types";
import { ExpandIcon, NextIcon, NotesIcon, PauseIcon, PlayIcon, PrevIcon, ReplayIcon } from "../components/icons";
import Snowfall from "../components/Snowfall";
import Diagram from "./Diagram";
import { checksAt, stateAt } from "./engine";
import { liveScenario } from "./live";
import { ChecksPanel, Drawer, StatePanel, nodeById } from "./panels";
import { SCENARIOS, SCENARIO_BY_ID } from "./scenarios";
import { parseDeepLink } from "./deeplink";
import { SPEEDS, useSimulation } from "./useSimulation";
import "./simulator.css";

/** The Hindi carrot halwa video from development. Any video ID from this deployment works. */
const SAMPLE_VIDEO_ID = "2342bd2f8482465d86e8109e63392465";
const VIDEO_ID = /^[0-9a-f]{32}$/;
const TERMINAL = new Set(["COMPLETED", "FAILED"]);

type TabId = (typeof SCENARIOS)[number]["id"] | "live";

function isTyping(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  return Boolean(el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable));
}

function LivePanel(props: {
  value: string;
  onChange: (v: string) => void;
  onWatch: (id: string) => void;
  info: VideoStatus | null;
  error: string | null;
}) {
  const valid = VIDEO_ID.test(props.value.trim());
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (valid) props.onWatch(props.value.trim());
  };
  return (
    <section className="sim-panel p-4" aria-label="Follow a real video">
      <h3 className="label text-[#8fc2ee]">Follow a real video</h3>
      <form onSubmit={submit} className="mt-3 flex gap-2">
        <input
          value={props.value}
          onChange={(e) => props.onChange(e.target.value)}
          aria-label="Video ID"
          placeholder="32-character video ID"
          spellCheck={false}
          className="min-w-0 flex-1 border-2 border-[#7db8f5]/60 bg-[#08142e] px-2 py-1.5 font-mono text-[13px] text-white placeholder:text-[#7db8f5]/50"
        />
        <button type="submit" disabled={!valid} className="sim-btn px-3 py-1.5 text-sm font-semibold disabled:opacity-40">
          Watch
        </button>
      </form>
      <button
        type="button"
        onClick={() => {
          props.onChange(SAMPLE_VIDEO_ID);
          props.onWatch(SAMPLE_VIDEO_ID);
        }}
        className="mt-2 text-sm text-[#7db8f5] underline hover:text-white"
      >
        Use the sample (Hindi carrot halwa)
      </button>
      {props.error && <p className="mt-3 text-sm text-[#ffc9c9]">{props.error}</p>}
      {props.info && (
        <dl className="mt-3 space-y-1 text-sm">
          <div className="flex justify-between gap-3">
            <dt className="text-[#b7d3ee]">Status</dt>
            <dd className="font-mono text-white">{props.info.status}</dd>
          </div>
          <div className="flex justify-between gap-3">
            <dt className="text-[#b7d3ee]">File</dt>
            <dd className="truncate text-white">{props.info.filename}</dd>
          </div>
          <div className="flex justify-between gap-3">
            <dt className="text-[#b7d3ee]">Language</dt>
            <dd className="text-white">{props.info.sourceLanguage}</dd>
          </div>
          {props.info.status === "FAILED" && props.info.error && <p className="text-[#ffc9c9]">{props.info.error.message}</p>}
        </dl>
      )}
      <p className="mt-3 text-xs text-[#b7d3ee]/80">
        The diagram follows the video's real status. Upload one from the main app to watch it travel live.
      </p>
    </section>
  );
}

export default function SimulatorPage() {
  const deep = useMemo(() => parseDeepLink(typeof window === "undefined" ? "" : window.location.search), []);
  const [tab, setTab] = useState<TabId>(deep.tab);
  const [selected, setSelected] = useState<string | null>(deep.node);
  const [drawer, setDrawer] = useState<null | "notes" | "service">(deep.node ? "service" : deep.notes ? "notes" : null);

  // ---- following a real video ----
  const [videoInput, setVideoInput] = useState(deep.video ?? "");
  const [watching, setWatching] = useState<string | null>(deep.video);
  const [liveInfo, setLiveInfo] = useState<VideoStatus | null>(null);
  const [liveError, setLiveError] = useState<string | null>(null);

  useEffect(() => {
    if (tab !== "live" || !watching) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const poll = async () => {
      try {
        const v = await api.getVideo(watching);
        if (cancelled) return;
        setLiveInfo(v);
        setLiveError(null);
        if (TERMINAL.has(v.status)) return;
      } catch (e) {
        if (cancelled) return;
        setLiveError(e instanceof Error ? e.message : "Could not load the video.");
        return;
      }
      timer = setTimeout(poll, 3000);
    };
    void poll();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [tab, watching]);

  const liveStatus = liveInfo?.status ?? null;
  const live = useMemo(() => liveScenario(liveStatus), [liveStatus]);
  const scenario = tab === "live" ? live : SCENARIO_BY_ID[tab];
  const sim = useSimulation(scenario, deep.start);
  const { step, stepIndex, lastIndex, t } = sim;
  const isLive = tab === "live";

  const state = useMemo(() => stateAt(scenario, stepIndex, t), [scenario, stepIndex, t]);
  const checks = useMemo(() => checksAt(step, t), [step, t]);
  const selectedNode = nodeById(selected);

  const selectNode = useCallback((id: string) => {
    setSelected(id);
    setDrawer("service");
  }, []);

  const chooseTab = useCallback((id: TabId) => {
    setTab(id);
    setSelected(null);
  }, []);

  const toggleFullscreen = useCallback(() => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void document.documentElement.requestFullscreen().catch(() => undefined);
  }, []);

  const toggleNotes = useCallback(() => setDrawer((d) => (d === "notes" ? null : "notes")), []);

  // Presenter shortcuts. The handler reads the latest controls through a ref, so the listener is added once.
  const simRef = useRef(sim);
  simRef.current = sim;
  const liveRef = useRef(isLive);
  liveRef.current = isLive;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isTyping(e.target) || e.metaKey || e.ctrlKey || e.altKey) return;
      const k = e.key;
      const s = simRef.current;
      if (k === " " || k === "ArrowRight") {
        e.preventDefault();
        if (!liveRef.current) s.next();
      } else if (k === "ArrowLeft") {
        e.preventDefault();
        if (!liveRef.current) s.prev();
      } else if (k === "Home") {
        s.go(0);
      } else if (k === "p" || k === "P") {
        s.togglePlay();
      } else if (k === "r" || k === "R") {
        s.replay();
      } else if (k === "n" || k === "N") {
        toggleNotes();
      } else if (k === "f" || k === "F") {
        toggleFullscreen();
      } else if (k === "Escape") {
        setDrawer(null);
        setSelected(null);
      } else if (k >= "1" && k <= String(SCENARIOS.length)) {
        chooseTab(SCENARIOS[Number(k) - 1].id);
      } else if (k === String(SCENARIOS.length + 1)) {
        chooseTab("live");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [toggleNotes, toggleFullscreen, chooseTab]);

  const finished = !sim.playing && t >= step.duration;
  const progress = Math.min(100, (t / step.duration) * 100);

  const statePanel = isLive ? (
    <LivePanel
      value={videoInput}
      onChange={setVideoInput}
      onWatch={(id) => {
        setLiveInfo(null);
        setLiveError(null);
        setWatching(id);
      }}
      info={liveInfo}
      error={liveError}
    />
  ) : (
    <StatePanel state={state} />
  );
  const checksPanel = checks.length > 0 ? <ChecksPanel title={step.checksTitle ?? "Checks"} checks={checks} /> : null;

  const tabs: { id: TabId; label: string }[] = [...SCENARIOS.map((s) => ({ id: s.id as TabId, label: s.label })), { id: "live", label: "Live" }];

  return (
    <main className={`sim-stage relative flex h-screen min-h-[640px] flex-col overflow-hidden ${deep.start?.paused ? "sim-static" : ""}`}>
      <Snowfall />

      <header className="relative z-10 flex flex-wrap items-center gap-x-6 gap-y-2 border-b border-white/10 px-4 py-2.5">
        <Link to="/" className="label text-[#7db8f5] hover:text-white">
          ← Back to app
        </Link>
        <h1 className="text-lg font-bold text-white">Architecture simulator</h1>
        <div role="tablist" aria-label="Scenarios" className="flex flex-wrap gap-1">
          {tabs.map((s, i) => (
            <button
              key={s.id}
              role="tab"
              aria-selected={tab === s.id}
              onClick={() => chooseTab(s.id)}
              className={`sim-btn px-3 py-1.5 text-sm font-medium ${tab === s.id ? "on" : ""}`}
              title={`Shortcut: ${i + 1}`}
            >
              {s.label}
            </button>
          ))}
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <div role="group" aria-label="Speed" className="flex">
            {SPEEDS.map((s) => (
              <button
                key={s}
                aria-pressed={sim.speed === s}
                onClick={() => sim.setSpeed(s)}
                className="sim-btn label -ml-px px-2.5 py-1.5"
              >
                {s}×
              </button>
            ))}
          </div>
          {!isLive && (
            <button aria-pressed={sim.auto} onClick={() => sim.setAuto(!sim.auto)} className="sim-btn label px-3 py-1.5">
              Auto-advance
            </button>
          )}
          <button aria-pressed={drawer === "notes"} onClick={toggleNotes} className="sim-btn label flex items-center gap-2 px-3 py-1.5" title="N">
            <NotesIcon className="text-base" /> Notes
          </button>
          <button onClick={toggleFullscreen} className="sim-btn label flex items-center gap-2 px-3 py-1.5" title="F">
            <ExpandIcon className="text-base" /> Fullscreen
          </button>
        </div>
      </header>

      <div className="relative z-10 flex min-h-0 flex-1 items-center justify-center p-2">
        <div
          className="relative"
          style={{ aspectRatio: "16 / 9", width: "min(100%, calc((100vh - 14.5rem) * 16 / 9))" }}
        >
          <Diagram step={step} t={t} selected={selected} onSelect={selectNode} />

          <div className="pointer-events-none absolute inset-0 hidden lg:block">
            {checksPanel && (
              <div className="pointer-events-auto absolute left-[15.5%] top-[3%] w-[24.5%] max-h-[40%] overflow-y-auto">{checksPanel}</div>
            )}
            <div className="pointer-events-auto absolute bottom-[3.5%] left-[15.5%] w-[24.5%] max-h-[34%] overflow-y-auto">{statePanel}</div>
          </div>

          {drawer && (
            <Drawer
              notes={step.notes}
              node={selectedNode}
              tab={drawer}
              onTab={(next) => setDrawer(next)}
              onClose={() => setDrawer(null)}
            />
          )}
        </div>
      </div>

      <div className="relative z-10 space-y-3 px-4 pb-3 lg:hidden">
        {checksPanel}
        {statePanel}
      </div>

      <footer className="relative z-10 border-t-2 border-[#7db8f5]/30 bg-[#08142e]/95">
        <div className="h-1 bg-white/10" aria-hidden="true">
          <div className="sim-progress h-full" style={{ width: `${progress}%` }} />
        </div>
        <div className="mx-auto flex max-w-[1800px] flex-wrap items-center gap-x-8 gap-y-3 px-5 py-3">
          <div className="min-w-0 flex-1 basis-[28rem]">
            <p className="label text-[#8fc2ee]">
              {scenario.label}
              {!isLive && ` · step ${stepIndex + 1} of ${lastIndex + 1}`}
              {isLive && liveStatus && ` · ${liveStatus}`}
            </p>
            <h2 className="mt-1 text-2xl font-bold text-white sm:text-3xl">{step.title}</h2>
            <p className="mt-1 max-w-4xl text-base leading-snug text-[#dcefff] sm:text-lg" aria-live="polite">
              {step.narration}
            </p>
          </div>

          <div className="flex flex-col items-end gap-3">
            {!isLive && (
              <>
                <div className="flex items-center gap-2">
                  <button onClick={sim.prev} disabled={stepIndex === 0} aria-label="Previous step" title="←" className="sim-btn p-3 text-xl disabled:opacity-35">
                    <PrevIcon />
                  </button>
                  <button
                    onClick={sim.togglePlay}
                    aria-label={sim.playing ? "Pause" : finished ? "Replay step" : "Play"}
                    title="P"
                    className="sim-btn on p-3 text-xl"
                  >
                    {sim.playing ? <PauseIcon /> : finished ? <ReplayIcon /> : <PlayIcon />}
                  </button>
                  <button onClick={sim.next} disabled={stepIndex === lastIndex} aria-label="Next step" title="Space or →" className="sim-btn p-3 text-xl disabled:opacity-35">
                    <NextIcon />
                  </button>
                </div>
                <ol className="flex flex-wrap justify-end gap-1" aria-label="Steps">
                  {scenario.steps.map((s, i) => (
                    <li key={s.id}>
                      <button
                        onClick={() => sim.go(i)}
                        aria-current={i === stepIndex ? "step" : undefined}
                        aria-label={`Go to ${s.title}`}
                        title={s.title}
                        className={`label h-8 w-8 border-2 ${
                          i === stepIndex
                            ? "border-white bg-[#2358b5] text-white"
                            : i < stepIndex
                              ? "border-[#7db8f5]/60 bg-[#143272] text-[#cfe6ff]"
                              : "border-white/20 text-[#8fc2ee] hover:border-white/60"
                        }`}
                      >
                        {i + 1}
                      </button>
                    </li>
                  ))}
                </ol>
              </>
            )}
            <p className="label hidden text-[#8fc2ee]/70 xl:block">Space next · ← back · P play · R replay · N notes · F fullscreen · click a service</p>
          </div>
        </div>
      </footer>
    </main>
  );
}
