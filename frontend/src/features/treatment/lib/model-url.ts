import teethUrl from "@/assets/models/teeth.glb?url";
import primaryTeethUrl from "@/assets/models/primary-dentition.glb?url";

import type { Dentition } from "@/features/treatment/lib/dentition";

export const TEETH_MODEL_URL: string = teethUrl;
export const PRIMARY_TEETH_MODEL_URL: string = primaryTeethUrl;

export const modelUrlFor = (dentition: Dentition) =>
  dentition === "permanent" ? TEETH_MODEL_URL : PRIMARY_TEETH_MODEL_URL;

/** Warms the browser cache with both models (19 MB + 23 MB), so opening a chart is instant. */
export function warmTeethModel() {
  for (const url of [TEETH_MODEL_URL, PRIMARY_TEETH_MODEL_URL]) {
    fetch(url, { priority: "low" } as RequestInit).catch(() => undefined);
  }
}
