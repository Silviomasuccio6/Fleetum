import assert from "node:assert/strict";
import test from "node:test";
import { createDeadlineScheduler } from "../src/application/services/vehicle-deadline-slots.js";

test("the 17:18 Rome reproduction rolls over rather than creating a past reminder", () => {
  const now = new Date("2026-12-19T16:18:02Z");
  const slot = createDeadlineScheduler(now)(now);
  assert.equal(slot.startAt.toISOString(), "2026-12-20T07:30:00.000Z");
  assert.equal(slot.endAt.getTime() - slot.startAt.getTime(), 45 * 60_000);
});

test("only book slots with time left for the full reminder, including at the boundary", () => {
  for (const [iso, start] of [
    ["2026-12-19T06:29:00Z", "2026-12-19T07:30:00Z"],
    ["2026-12-19T06:30:00Z", "2026-12-19T08:30:00Z"],
    ["2026-12-19T15:29:00Z", "2026-12-19T16:30:00Z"],
    ["2026-12-19T15:30:00Z", "2026-12-20T07:30:00Z"],
    ["2026-12-31T23:30:00Z", "2027-01-01T07:30:00Z"],
    ["2026-07-01T11:35:00Z", "2026-07-01T13:30:00Z"]
  ]) {
    const now = new Date(iso);
    assert.equal(createDeadlineScheduler(now)(now).startAt.getTime(), Date.parse(start), iso);
  }
});

test("Rome business hours survive both DST transitions independently of the server zone", () => {
  for (const [iso, start] of [
    ["2026-03-28T19:00:00Z", "2026-03-29T06:30:00Z"],
    ["2026-10-24T19:00:00Z", "2026-10-25T07:30:00Z"]
  ]) {
    const now = new Date(iso);
    assert.equal(createDeadlineScheduler(now)(now).startAt.getTime(), Date.parse(start));
  }
});

test("batch overflow shares the next day with revisions without reusing reserved slots", () => {
  const now = new Date("2026-07-01T01:00:00Z");
  const tomorrow = new Date("2026-07-02T12:00:00Z");
  const next = createDeadlineScheduler(now, [new Date("2026-07-02T07:30:00Z")]);
  const slots = Array.from({length: 11}, () => next(now).startAt.getTime());
  assert.equal(new Set(slots).size, 11);
  assert.equal(slots[10], Date.parse("2026-07-02T06:30:00Z"));
  assert.equal(next(tomorrow).startAt.getTime(), Date.parse("2026-07-02T08:30:00Z"));
  assert.equal(next(new Date("2026-08-03T12:00:00Z")).startAt.getTime(), Date.parse("2026-08-03T06:30:00Z"));
});
