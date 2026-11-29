// The ChairSide Challenge A/B test, run with Flagsmith Experimentation.
// All SDK traffic goes through ChartSafe, which pseudonymises the visitor ID.
import flagsmith from "@flagsmith/flagsmith";

import { loadFlagsmithConfig } from "@/lib/flagsmith-config";

const FEATURE = "tooth_chart_style";
const VARIANT_3D = "three_d";
const ID_KEY = "predent_challenge_visitor";
const PLAYED_KEY = "predent_challenge_played";
// A slow or unreachable flag service must not stop anyone playing.
const LOAD_TIMEOUT_MS = 5000;

export type ChartStyle = "2d" | "3d";
export type ChallengeEvent = "challenge_completed" | "challenge_abandoned" | "wrong_tooth" | "task_ms";

export interface Assignment {
  chart: ChartStyle;
  /** Call when the player starts: records the exposure and returns whether this run is measured. */
  start: () => boolean;
}

function stored(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function store(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* private mode: the visitor is new each time */
  }
}

/** A random, anonymous ID that stays the same for this browser. */
function visitorId() {
  const existing = stored(ID_KEY);
  if (existing) return existing;
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  const id = `v-${Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("")}`;
  store(ID_KEY, id);
  return id;
}

const deviceType = () =>
  window.matchMedia("(pointer: coarse)").matches || window.innerWidth < 768 ? "mobile" : "desktop";

/** Not measured: the player sees the 2D chart and nothing is recorded. */
const unmeasured: Assignment = { chart: "2d", start: () => false };

let measuring = false;

async function assign(): Promise<Assignment> {
  const config = await loadFlagsmithConfig();
  if (!config) return unmeasured;
  const base = config.gatewayUrl.replace(/\/$/, "");
  await flagsmith.init({
    environmentID: config.environmentKey,
    api: `${base}/api/v1/`,
    identity: visitorId(),
    traits: { device: deviceType() },
    enableEvents: true,
    eventProcessorConfig: { eventsApiUrl: `${base}/api/`, flushInterval: 3000 },
  });

  // getAllFlags records nothing; the exposure waits until the player starts.
  const flag = flagsmith.getAllFlags()[FEATURE];
  if (!flag?.enabled) return unmeasured;
  const chart: ChartStyle = flag.variant === VARIANT_3D ? "3d" : "2d";

  return {
    chart,
    start: () => {
      const experiment = flag.experiment;
      // Replays are practice: only a first attempt is measured.
      if (!experiment?.inExperiment || !flag.variant || stored(PLAYED_KEY)) return false;
      store(PLAYED_KEY, "1");
      // Recorded before the chart loads, so people who give up waiting still count.
      flagsmith.trackExposureEvent(FEATURE, {
        value: flag.variant,
        metadata: { experiment_id: experiment.id },
      });
      measuring = true;
      void flush();
      return true;
    },
  };
}

let pending: Promise<Assignment> | null = null;

export function getAssignment(): Promise<Assignment> {
  pending ??= Promise.race([
    assign().catch(() => unmeasured),
    new Promise<Assignment>((resolve) => setTimeout(() => resolve(unmeasured), LOAD_TIMEOUT_MS)),
  ]);
  return pending;
}

export function track(event: ChallengeEvent, value?: number) {
  if (!measuring) return;
  flagsmith.trackEvent(event, value === undefined ? undefined : { value });
}

export async function flush() {
  try {
    await flagsmith.flushEvents();
  } catch {
    /* the SDK keeps the batch and retries */
  }
}

/** Ends the measured run: nothing after this counts. */
export function finish(event: "challenge_completed" | "challenge_abandoned", milliseconds?: number) {
  if (!measuring) return;
  track(event);
  if (milliseconds !== undefined) track("task_ms", milliseconds);
  measuring = false;
  void flush();
}
