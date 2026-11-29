// Every check is appended as one JSON line: the evidence and what was done.
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname } from "node:path";
import type { Check } from "./autopilot.ts";

export function timeline(path: string) {
  mkdirSync(dirname(path), { recursive: true });
  return {
    record(check: Check) {
      appendFileSync(path, JSON.stringify(check) + "\n");
    },
    read(limit = 2000): Check[] {
      if (!existsSync(path)) return [];
      const lines = readFileSync(path, "utf8").trim().split("\n").filter(Boolean);
      return lines.slice(-limit).map((line) => JSON.parse(line) as Check);
    },
  };
}
