import test from "node:test";
import assert from "node:assert/strict";
import {
  agentAttendance, attendanceRule, changeWorkTimer, easternTimestamp, effectiveAttendance, nextAgentAttendance, nextAttendance, parseAttendanceChange, workTimerElapsed, workTimerToday,
} from "../workspace/attendance.ts";

const at = Date.parse;
const early = at("2026-11-01T00:00:00Z");

test("accumulates only time between starts, resumes, and pauses within a Toronto workday", () => {
  const start = at("2026-12-09T22:00:00Z");
  const running = changeWorkTimer(null, "start", start);
  assert.equal(changeWorkTimer(running, "start", start + 9000), running);
  const paused = changeWorkTimer(running, "pause", start + 12000);
  assert.equal(workTimerElapsed(paused, start + 66000), 12000);
  assert.deepEqual(changeWorkTimer(paused, "pause", start + 66000), paused);
  const resumed = changeWorkTimer(paused, "resume", start + 67000);
  assert.equal(workTimerElapsed(resumed, start + 82000), 27000);
  const midnight = at("2026-12-10T05:00:00Z");
  assert.equal(workTimerToday(resumed, midnight), null);
  assert.equal(changeWorkTimer(resumed, "resume", midnight), null);
  assert.deepEqual(changeWorkTimer(resumed, "start", midnight), { day: "2026-12-10", elapsedMs: 0, startedAt: midnight });
  assert.equal(parseAttendanceChange({ scope: "agent", id: "lead", action: "timer", command: "start" }, start), null);
});

test("interprets winter and summer timestamps in Toronto, handles the DST gap and fold", () => {
  assert.equal(easternTimestamp("2026-12-02T09:00"), at("2026-12-02T14:00:00Z"));
  assert.equal(easternTimestamp("2026-07-02T09:00"), at("2026-07-02T13:00:00Z"));
  assert.equal(easternTimestamp("2026-03-08T02:30"), null);
  assert.equal(easternTimestamp("2026-11-01T01:30"), at("2026-11-01T05:30:00Z"));
  assert.equal(easternTimestamp("2026-02-30T09:00"), null);
});

test("applies a one-time personal exception over the department even when time advanced without a client", () => {
  const records = [
    { scope: "room", id: "shorts", manual: { on: true, at: early } },
    { scope: "agent", id: "lead", out: attendanceRule({ kind: "once", local: "2026-12-02T09:00" }, early) },
  ];
  assert.equal(agentAttendance(effectiveAttendance(records, at("2026-12-02T13:59:59Z")), "shorts", "lead"), true);
  const after = effectiveAttendance(records, at("2026-12-02T14:00:00Z"));
  assert.equal(agentAttendance(after, "shorts", "lead"), false);
  assert.equal(agentAttendance(after, "shorts", "editor"), true);
});

test("uses the most recent clock action in a scope and gives a coincident scheduled departure priority", () => {
  const weekly = attendanceRule({ kind: "weekly", days: [1, 2, 3, 4, 5], time: "09:00" }, early);
  const room = { scope: "room", id: "shorts", in: weekly,
    out: attendanceRule({ kind: "weekly", days: [1, 2, 3, 4, 5], time: "17:00" }, early),
    manual: { on: false, at: at("2026-12-01T15:00:00Z") } };
  assert.equal(effectiveAttendance([room], at("2026-12-01T15:10:00Z")).rooms.shorts, false);
  assert.equal(effectiveAttendance([room], at("2026-12-02T14:10:00Z")).rooms.shorts, true);
  assert.equal(effectiveAttendance([room], at("2026-12-02T22:10:00Z")).rooms.shorts, false);
  assert.equal(effectiveAttendance([{ ...room, out: weekly }], at("2026-12-02T14:00:00Z")).rooms.shorts, false);
  const global = { scope: "office", id: "", manual: { on: false, at: at("2026-12-02T14:30:00Z") } };
  assert.equal(agentAttendance(effectiveAttendance([room, global], at("2026-12-02T14:30:00Z")), "shorts", "lead"), false);
});

test("does not backdate a newly saved repeating rule and skips a missing recurring time", () => {
  const record = { scope: "room", id: "shorts",
    in: attendanceRule({ kind: "weekly", days: [0], time: "02:30" }, at("2026-03-08T00:00:00Z")) };
  assert.deepEqual(effectiveAttendance([record], at("2026-03-08T12:00:00Z")).rooms, {});
  assert.equal(effectiveAttendance([record], at("2026-03-15T06:30:00Z")).rooms.shorts, true);
});

test("validates the target and refuses a past or nonexistent one-time timestamp", () => {
  const change = { scope: "agent", id: "shorts-lead", action: "schedule", slot: "out" };
  assert.equal(parseAttendanceChange({...change, rule: {kind: "once", local: "2026-03-08T02:30"}}, 0), null);
  assert.equal(parseAttendanceChange({...change, rule: {kind: "once", local: "2026-10-01T09:00"}}, early), null);
  assert.equal(parseAttendanceChange({...change, rule: {kind: "weekly", days: [7], time: "09:00"}}, early), null);
  assert.deepEqual(parseAttendanceChange({...change, rule: {kind: "weekly", days: [3, 1, 3], time: "09:00"}}, early)?.rule.days, [1, 3]);
});

test("next application skips the Toronto DST gap and shows a one-time event only until it applies", () => {
  const saved = at("2026-03-01T00:00:00Z");
  const rule = attendanceRule({ kind: "weekly", days: [0], time: "02:30" }, saved);
  const once = attendanceRule({ kind: "once", local: "2026-03-10T17:00" }, saved);
  const record = { scope: "room", id: "shorts", in: rule, out: once };
  assert.deepEqual(nextAttendance(record, at("2026-03-08T00:00:00Z")), {
    slot: "out", at: at("2026-03-10T21:00:00Z"),
  });
  assert.deepEqual(nextAttendance(record, once.at), {
    slot: "in", at: at("2026-03-15T06:30:00Z"),
  });
  assert.equal(nextAttendance({ ...record, in: undefined }, once.at), null);
});

test("next employee application follows the department until a personal setting takes effect", () => {
  const now = at("2026-12-02T14:00:00Z");
  const department = { slot: "in", at: at("2026-12-02T15:00:00Z") };
  const personal = { scope: "agent", id: "lead", out: attendanceRule({ kind: "once", local: "2026-12-02T11:00" }, early) };
  assert.deepEqual(nextAgentAttendance(personal, department, now), { ...department, inherited: true });
  assert.deepEqual(nextAgentAttendance(personal, { ...department, at: personal.out.at }, now), { slot: "out", at: personal.out.at });
  assert.deepEqual(nextAgentAttendance({ ...personal, manual: { on: true, at: early } }, department, now), {
    slot: "out", at: personal.out.at,
  });
  assert.equal(nextAgentAttendance(personal, { ...department, at: personal.out.at + 3600000 }, personal.out.at), null);
});

test("next application resolves equal times to departure and uses the first repeated DST time", () => {
  const rule = attendanceRule({ kind: "weekly", days: [0], time: "01:30" }, early);
  const record = { scope: "room", id: "shorts", in: rule, out: rule };
  assert.deepEqual(nextAttendance(record, early), { slot: "out", at: at("2026-11-01T05:30:00Z") });
  assert.deepEqual(nextAttendance(record, at("2026-11-01T06:15:00Z")), { slot: "out", at: at("2026-11-08T06:30:00Z") });
});
