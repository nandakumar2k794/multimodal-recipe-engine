import { useCallback, useEffect, useRef, useState } from "react";
import type { Scenario } from "./types";

export const SPEEDS = [0.5, 1, 1.5, 2] as const;

function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;
}

/** Optional starting point, used by deep links such as /simulator?scenario=journey&step=6&t=4000&paused=1 */
export interface StartPoint {
  step: number; // zero-based
  t: number;
  paused: boolean;
}

/**
 * Drives a scenario: which step is showing, how far into it we are, and whether it is animating.
 * Steps play once and wait for the presenter (or auto-advance, if switched on). Looping steps repeat.
 */
export function useSimulation(scenario: Scenario, start?: StartPoint) {
  const [stepIndex, setStepIndex] = useState(start?.step ?? 0);
  const [t, setT] = useState(start?.t ?? 0);
  const [playing, setPlaying] = useState(!start?.paused);
  const [speed, setSpeed] = useState<number>(1);
  const [auto, setAuto] = useState(false);
  const tRef = useRef(start?.t ?? 0);
  const initializedFor = useRef<string | null>(null);
  const reduced = useRef(prefersReducedMotion());

  const step = scenario.steps[Math.min(stepIndex, scenario.steps.length - 1)];
  const lastIndex = scenario.steps.length - 1;

  const restart = useCallback(
    (index: number, at?: { t: number; paused: boolean }) => {
      const i = Math.max(0, Math.min(index, lastIndex));
      setStepIndex(i);
      // Reduced motion: show the finished step straight away instead of animating it.
      tRef.current = reduced.current ? scenario.steps[i].duration : Math.max(0, at?.t ?? 0);
      setT(tRef.current);
      setPlaying(!reduced.current && !at?.paused);
    },
    [lastIndex, scenario],
  );

  // Each scenario is set up once: a different scenario starts from its first step, and the very first one
  // honours a deep link. Running this twice (React development mode does) or with a new `restart` identity
  // (a live video changed status) must not reset anything, so it is keyed on the scenario id.
  useEffect(() => {
    if (initializedFor.current === scenario.id) return;
    const first = initializedFor.current === null;
    initializedFor.current = scenario.id;
    if (first && start) restart(start.step, { t: start.t, paused: start.paused });
    else restart(0);
  }, [scenario.id, restart, start]);

  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    let last = performance.now();
    const frame = (now: number) => {
      const dt = Math.min(now - last, 100); // a long pause (hidden tab) must not skip the animation
      last = now;
      let next = tRef.current + dt * speed;
      if (next >= step.duration) {
        if (step.loop) {
          next %= step.duration;
        } else {
          tRef.current = step.duration;
          setT(step.duration);
          if (auto && stepIndex < lastIndex) {
            restart(stepIndex + 1);
          } else {
            setPlaying(false);
          }
          return;
        }
      }
      tRef.current = next;
      setT(next);
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [playing, speed, step, auto, stepIndex, lastIndex, restart]);

  const next = useCallback(() => restart(stepIndex + 1), [restart, stepIndex]);
  const prev = useCallback(() => restart(stepIndex - 1), [restart, stepIndex]);
  const replay = useCallback(() => restart(stepIndex), [restart, stepIndex]);
  const togglePlay = useCallback(() => {
    if (!playing && tRef.current >= step.duration && !step.loop) {
      restart(stepIndex); // pressing play on a finished step replays it
    } else {
      setPlaying((p) => !p);
    }
  }, [playing, step, restart, stepIndex]);

  return { step, stepIndex, lastIndex, t, playing, speed, auto, setSpeed, setAuto, go: restart, next, prev, replay, togglePlay };
}
