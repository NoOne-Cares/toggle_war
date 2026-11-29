// The two slot engines, as pure functions. No database needed:
//   npx tsx --test tests/slot-finder.test.ts
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  findSlotV1,
  findSlotV2,
  findSlotV2Faulty,
  gapMinutes,
  type SlotInput,
} from "../src/modules/appointments/slot-finder";

const at = (hhmm: string) => new Date(`2026-11-30T${hhmm}:00Z`);
const appt = (from: string, to: string) => ({ startsAt: at(from), endsAt: at(to) });
const day = (busy: SlotInput["busy"], now = "07:00", durationMin = 30): SlotInput => ({
  busy,
  opening: at("09:00"),
  closing: at("17:00"),
  durationMs: durationMin * 60_000,
  now: at(now),
});

describe("slot engines", () => {
  test("an empty day starts at opening", () => {
    assert.deepEqual(findSlotV1(day([])), at("09:00"));
    assert.deepEqual(findSlotV2(day([])), at("09:00"));
  });

  test("v2 fills a gap that v1 skips", () => {
    const input = day([appt("09:00", "09:30"), appt("11:00", "11:30")]);
    assert.deepEqual(findSlotV1(input), at("11:30"));
    assert.deepEqual(findSlotV2(input), at("09:30"));
    assert.equal(gapMinutes(input, at("11:30")), 90);
    assert.equal(gapMinutes(input, at("09:30")), 60);
  });

  test("v2 ignores a gap that is too short", () => {
    const input = day([appt("09:00", "09:30"), appt("09:45", "10:00")]);
    assert.deepEqual(findSlotV2(input), at("10:00"));
  });

  test("v2 never offers a past slot; v1 does", () => {
    const input = day([appt("09:00", "09:30")], "13:02");
    assert.deepEqual(findSlotV1(input), at("09:30"));
    assert.deepEqual(findSlotV2(input), at("13:05"));
  });

  test("v2 respects closing and returns null when the day is full", () => {
    assert.deepEqual(findSlotV2(day([appt("09:00", "16:30")])), at("16:30"));
    assert.equal(findSlotV2(day([appt("09:00", "16:45")])), null);
    assert.equal(findSlotV2(day([], "16:50")), null);
  });

  test("overlapping and unsorted appointments are handled", () => {
    const input = day([appt("10:00", "11:00"), appt("09:00", "10:30"), appt("12:00", "12:15")]);
    assert.deepEqual(findSlotV2(input), at("11:00"));
  });

  test("the planted fault picks a slot that is already taken", () => {
    const input = day([appt("09:00", "09:30"), appt("10:00", "11:00")]);
    const slot = findSlotV2Faulty(input)!;
    assert.ok(input.busy.some((b) => b.startsAt <= slot && slot < b.endsAt), slot.toISOString());
  });
});
