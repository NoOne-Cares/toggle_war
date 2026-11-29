import type { SurfaceId } from "@/features/treatment/lib/dentition";

export interface ChallengeTask {
  tooth: number;
  surface: SurfaceId;
}

/** The same three charting jobs, in the same order, for every player. */
export const TASKS: readonly ChallengeTask[] = [
  { tooth: 36, surface: "occlusal" },
  { tooth: 11, surface: "mesial" },
  { tooth: 47, surface: "distal" },
];
