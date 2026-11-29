import { lazy, Suspense, useEffect, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";

import { FlatChart } from "@/features/challenge/components/flat-chart";
import { finish, getAssignment, track, type Assignment } from "@/features/challenge/lib/experiment";
import { TASKS } from "@/features/challenge/lib/tasks";
import { surfaceLabel, surfacesFor, type SurfaceId } from "@/features/treatment/lib/dentition";

import { ActivityIndicator } from "@/components/ui/activity-indicator";
import { Button } from "@/components/ui/button";

// three.js and the model download only for players in the 3D variant.
const ThreeDChart = lazy(() => import("@/features/challenge/components/three-d-chart"));

/** Whole milliseconds since a performance.now() reading. */
const elapsed = (since: number) => Math.round(performance.now() - since);

type Stage =
  | { name: "intro" }
  | { name: "playing"; startedAt: number }
  | { name: "done"; milliseconds: number; mistakes: number }
  | { name: "gave-up" };

export default function ChallengePage() {
  const [assignment, setAssignment] = useState<Assignment | null>(null);
  const [stage, setStage] = useState<Stage>({ name: "intro" });
  const [step, setStep] = useState(0);
  const [selected, setSelected] = useState<number | null>(null);
  const [mistakes, setMistakes] = useState(0);
  const [hint, setHint] = useState("");

  useEffect(() => {
    let active = true;
    void getAssignment().then((value) => active && setAssignment(value));
    return () => {
      active = false;
    };
  }, []);

  // Closing or leaving the page mid-game counts as giving up.
  useEffect(() => {
    if (stage.name !== "playing") return;
    const leave = () => finish("challenge_abandoned");
    window.addEventListener("pagehide", leave);
    return () => window.removeEventListener("pagehide", leave);
  }, [stage.name]);

  const task = TASKS[step];

  const start = () => {
    assignment?.start();
    setStep(0);
    setSelected(null);
    setMistakes(0);
    setHint("");
    setStage({ name: "playing", startedAt: performance.now() });
  };

  const pickTooth = (fdi: number) => {
    if (fdi === task.tooth) {
      setSelected(fdi);
      setHint("Right tooth. Now choose the surface.");
      return;
    }
    if (selected !== null) return;
    track("wrong_tooth");
    setMistakes((count) => count + 1);
    setHint(`That was tooth ${fdi}. Find ${task.tooth}.`);
  };

  const pickSurface = (surface: SurfaceId) => {
    if (stage.name !== "playing") return;
    if (surface !== task.surface) {
      setHint(`Not that surface. Choose ${surfaceLabel(task.surface, task.tooth).toLowerCase()}.`);
      return;
    }
    setSelected(null);
    setHint("");
    if (step + 1 < TASKS.length) {
      setStep(step + 1);
      return;
    }
    const milliseconds = elapsed(stage.startedAt);
    finish("challenge_completed", milliseconds);
    setStage({ name: "done", milliseconds, mistakes });
  };

  const giveUp = () => {
    finish("challenge_abandoned");
    setStage({ name: "gave-up" });
  };

  if (stage.name === "intro") {
    return (
      <Screen>
        <h1 className="text-3xl font-semibold tracking-tight text-balance">
          Can you chart three teeth like a dentist?
        </h1>
        <p className="text-contrast-medium">
          Find each tooth by its number, then mark the surface. It takes about 30 seconds and the clock
          starts when you press Start.
        </p>
        <Button size="lg" onClick={start} disabled={!assignment} aria-busy={!assignment}>
          {assignment ? "Start" : "Getting ready…"}
        </Button>
        <p className="text-xs text-contrast-medium">
          This page runs an A/B test of two tooth charts. We record an anonymous random ID, your device
          type, taps on wrong teeth and your time. No name, email or phone number.
        </p>
      </Screen>
    );
  }

  if (stage.name === "done") return <Result {...stage} onReplay={start} />;

  if (stage.name === "gave-up") {
    return (
      <Screen>
        <h1 className="text-3xl font-semibold tracking-tight">No problem</h1>
        <p className="text-contrast-medium">Charting takes practice. Have another go whenever you like.</p>
        <Button size="lg" onClick={start}>
          Try again
        </Button>
      </Screen>
    );
  }

  return (
    <main className="mx-auto flex h-dvh w-full max-w-[48rem] flex-col gap-3 p-4">
      <header className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs text-contrast-medium tabular-nums">
            Task {step + 1} of {TASKS.length}
          </p>
          <h1 className="text-lg font-semibold">
            Mark decay on tooth {task.tooth},{" "}
            {surfaceLabel(task.surface, task.tooth).toLowerCase()} surface
          </h1>
        </div>
        <Button variant="ghost" size="sm" onClick={giveUp}>
          Give up
        </Button>
      </header>

      <section aria-label="Chart" className="group-panel relative min-h-0 flex-1 overflow-hidden">
        {assignment?.chart === "3d" ? (
          <Suspense fallback={<Loading />}>
            <ThreeDChart className="absolute inset-0" selected={selected} onSelect={pickTooth} />
          </Suspense>
        ) : (
          <FlatChart className="absolute inset-0 size-full p-2" selected={selected} onSelect={pickTooth} />
        )}
      </section>

      <p role="status" className="min-h-5 text-sm">
        {hint || "Tap the tooth on the chart."}
      </p>
      {/* The same buttons in both variants, so only the chart differs. */}
      <div className="flex min-h-20 flex-wrap content-start gap-2">
        {selected !== null &&
          surfacesFor(selected).map((surface) => (
            <Button key={surface} variant="outline" size="sm" onClick={() => pickSurface(surface)}>
              {surfaceLabel(surface, selected)}
            </Button>
          ))}
      </div>
    </main>
  );
}

function Result({
  milliseconds,
  mistakes,
  onReplay,
}: {
  milliseconds: number;
  mistakes: number;
  onReplay: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const seconds = (milliseconds / 1000).toFixed(1);
  const url = `${window.location.origin}/challenge`;
  const text = `I charted 3 teeth in ${seconds}s with ${mistakes} wrong taps. Can you beat it?`;

  const share = async () => {
    try {
      if (navigator.share) await navigator.share({ text, url });
      else {
        await navigator.clipboard.writeText(`${text} ${url}`);
        setCopied(true);
      }
    } catch {
      /* the player closed the share sheet */
    }
  };

  return (
    <Screen>
      <p className="text-sm text-contrast-medium">Your time</p>
      <h1 className="text-6xl font-semibold tracking-tight tabular-nums">{seconds}s</h1>
      <p className="text-contrast-medium">
        {mistakes === 0 ? "Every tooth first time." : `Wrong teeth tapped: ${mistakes}.`}
      </p>
      <Button size="lg" onClick={share}>
        {copied ? "Copied" : "Challenge a friend"}
      </Button>
      <Button variant="outline" size="lg" onClick={onReplay}>
        Play again (practice)
      </Button>
      <Button variant="ghost" asChild>
        <Link to="/demo">Try Predent free, the clinic software behind this chart</Link>
      </Button>
    </Screen>
  );
}

function Screen({ children }: { children: ReactNode }) {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-[28rem] flex-col justify-center gap-4 p-6 text-center">
      <title>Charting challenge · Predent</title>
      {children}
    </main>
  );
}

function Loading() {
  return (
    <div className="grid size-full place-items-center" aria-busy="true">
      <ActivityIndicator className="size-6" label="Loading chart" />
    </div>
  );
}
