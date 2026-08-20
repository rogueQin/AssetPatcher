import assert from "node:assert/strict";
import { test } from "node:test";
import { getSnapshot, PHASE, DEFAULT_SETTINGS, formatClock, normalizeSettings } from "../lib/schedule.js";

function at(hour, minute, weekdayDate = new Date(2026, 7, 20)) {
  // 2026-08-20 是周四
  const d = new Date(weekdayDate.getTime());
  d.setHours(hour, minute, 0, 0);
  return d;
}

test("09:00 进入第一轮工作，剩余 45 分钟", () => {
  const snapshot = getSnapshot(at(9, 0), DEFAULT_SETTINGS);
  assert.equal(snapshot.phase, PHASE.WORK);
  assert.equal(Math.round(snapshot.remainingMs / 60000), 45);
  assert.equal(snapshot.cycleIndex, 0);
});

test("09:44:59 仍在第一轮工作", () => {
  const now = at(9, 44);
  now.setSeconds(59);
  const snapshot = getSnapshot(now, DEFAULT_SETTINGS);
  assert.equal(snapshot.phase, PHASE.WORK);
});

test("09:45 进入第一次休息，剩余 10 分钟", () => {
  const snapshot = getSnapshot(at(9, 45), DEFAULT_SETTINGS);
  assert.equal(snapshot.phase, PHASE.REST);
  assert.equal(Math.round(snapshot.remainingMs / 60000), 10);
});

test("09:55 进入第二轮工作", () => {
  const snapshot = getSnapshot(at(9, 55), DEFAULT_SETTINGS);
  assert.equal(snapshot.phase, PHASE.WORK);
  assert.equal(snapshot.cycleIndex, 1);
  assert.equal(Math.round(snapshot.remainingMs / 60000), 45);
});

test("10:40 进入第二次休息", () => {
  const snapshot = getSnapshot(at(10, 40), DEFAULT_SETTINGS);
  assert.equal(snapshot.phase, PHASE.REST);
  assert.equal(snapshot.cycleIndex, 1);
});

test("08:30 尚未开始", () => {
  const snapshot = getSnapshot(at(8, 30), DEFAULT_SETTINGS);
  assert.equal(snapshot.phase, PHASE.IDLE);
  assert.equal(Math.round(snapshot.remainingMs / 60000), 30);
});

test("18:00 今日结束", () => {
  const snapshot = getSnapshot(at(18, 0), DEFAULT_SETTINGS);
  assert.equal(snapshot.phase, PHASE.AFTER);
});

test("关闭后始终为 off", () => {
  const snapshot = getSnapshot(at(10, 0), { ...DEFAULT_SETTINGS, enabled: false });
  assert.equal(snapshot.phase, PHASE.OFF);
  assert.equal(snapshot.remainingMs, null);
});

test("周末默认不生效", () => {
  const saturday = new Date(2026, 7, 22, 10, 0, 0);
  const snapshot = getSnapshot(saturday, DEFAULT_SETTINGS);
  assert.equal(snapshot.phase, PHASE.IDLE);
  assert.match(snapshot.label, /不在日程/);
});

test("临近下班时工作段会被裁剪", () => {
  const snapshot = getSnapshot(at(17, 50), DEFAULT_SETTINGS);
  assert.equal(snapshot.phase, PHASE.WORK);
  assert.equal(Math.round(snapshot.remainingMs / 60000), 10);
});

test("formatClock 向上取整秒", () => {
  assert.equal(formatClock(1000), "00:01");
  assert.equal(formatClock(45 * 60 * 1000), "45:00");
});

test("normalizeSettings 会限制非法输入", () => {
  const cfg = normalizeSettings({ workMinutes: 999, restMinutes: 0, startHour: 30 });
  assert.equal(cfg.workMinutes, 180);
  assert.equal(cfg.restMinutes, 1);
  assert.equal(cfg.startHour, 23);
});
