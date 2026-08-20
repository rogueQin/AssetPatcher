/**
 * 根据本地时钟计算当前是工作、休息，还是日程之外。
 * 不依赖链式计时器：每次都从「今天的开始时刻」重算，避免 Service Worker 被挂起后漂移。
 */

export const DEFAULT_SETTINGS = {
  enabled: true,
  startHour: 9,
  startMinute: 0,
  endHour: 18,
  endMinute: 0,
  workMinutes: 45,
  restMinutes: 10,
  // 0 = 周日 … 6 = 周六；默认周一到周五
  weekdays: [1, 2, 3, 4, 5],
  blockBrowsing: true,
  fullscreenRest: true,
  notify: true
};

export const PHASE = {
  OFF: "off",
  IDLE: "idle",
  WORK: "work",
  REST: "rest",
  AFTER: "after"
};

export function normalizeSettings(raw) {
  const merged = { ...DEFAULT_SETTINGS, ...(raw || {}) };
  merged.startHour = clampInt(merged.startHour, 0, 23, DEFAULT_SETTINGS.startHour);
  merged.startMinute = clampInt(merged.startMinute, 0, 59, DEFAULT_SETTINGS.startMinute);
  merged.endHour = clampInt(merged.endHour, 0, 23, DEFAULT_SETTINGS.endHour);
  merged.endMinute = clampInt(merged.endMinute, 0, 59, DEFAULT_SETTINGS.endMinute);
  merged.workMinutes = clampInt(merged.workMinutes, 1, 180, DEFAULT_SETTINGS.workMinutes);
  merged.restMinutes = clampInt(merged.restMinutes, 1, 60, DEFAULT_SETTINGS.restMinutes);
  merged.weekdays = Array.isArray(merged.weekdays)
    ? merged.weekdays.map((d) => Number(d)).filter((d) => d >= 0 && d <= 6)
    : [...DEFAULT_SETTINGS.weekdays];
  merged.enabled = Boolean(merged.enabled);
  merged.blockBrowsing = Boolean(merged.blockBrowsing);
  merged.fullscreenRest = Boolean(merged.fullscreenRest);
  merged.notify = Boolean(merged.notify);
  return merged;
}

export function formatClock(ms) {
  if (ms == null || Number.isNaN(ms) || ms < 0) {
    return "--:--";
  }
  const totalSeconds = Math.ceil(ms / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const mm = String(minutes).padStart(2, "0");
  const ss = String(seconds).padStart(2, "0");
  if (hours > 0) {
    return `${hours}:${mm}:${ss}`;
  }
  return `${mm}:${ss}`;
}

export function phaseLabel(phase) {
  switch (phase) {
    case PHASE.WORK:
      return "工作中";
    case PHASE.REST:
      return "休息中";
    case PHASE.IDLE:
      return "尚未开始";
    case PHASE.AFTER:
      return "今日已结束";
    case PHASE.OFF:
      return "已关闭";
    default:
      return "未知";
  }
}

/**
 * @param {Date} now
 * @param {typeof DEFAULT_SETTINGS} settings
 */
export function getSnapshot(now = new Date(), settings = DEFAULT_SETTINGS) {
  const cfg = normalizeSettings(settings);
  if (!cfg.enabled) {
    return {
      phase: PHASE.OFF,
      remainingMs: null,
      nextAt: null,
      cycleIndex: -1,
      label: phaseLabel(PHASE.OFF),
      settings: cfg
    };
  }

  const weekday = now.getDay();
  if (!cfg.weekdays.includes(weekday)) {
    const nextStart = nextScheduledStart(now, cfg);
    return {
      phase: PHASE.IDLE,
      remainingMs: nextStart ? nextStart.getTime() - now.getTime() : null,
      nextAt: nextStart ? nextStart.getTime() : null,
      cycleIndex: -1,
      label: "今日不在日程中",
      settings: cfg
    };
  }

  const start = atTime(now, cfg.startHour, cfg.startMinute);
  const end = atTime(now, cfg.endHour, cfg.endMinute);

  if (end.getTime() <= start.getTime()) {
    // 结束时间不晚于开始时间时，视为持续到当天 24:00
    end.setDate(end.getDate() + 1);
    end.setHours(0, 0, 0, 0);
  }

  if (now.getTime() < start.getTime()) {
    return {
      phase: PHASE.IDLE,
      remainingMs: start.getTime() - now.getTime(),
      nextAt: start.getTime(),
      cycleIndex: -1,
      label: phaseLabel(PHASE.IDLE),
      settings: cfg
    };
  }

  if (now.getTime() >= end.getTime()) {
    const nextStart = nextScheduledStart(now, cfg);
    return {
      phase: PHASE.AFTER,
      remainingMs: nextStart ? nextStart.getTime() - now.getTime() : null,
      nextAt: nextStart ? nextStart.getTime() : null,
      cycleIndex: -1,
      label: phaseLabel(PHASE.AFTER),
      settings: cfg
    };
  }

  const workMs = cfg.workMinutes * 60 * 1000;
  const restMs = cfg.restMinutes * 60 * 1000;
  const cycleMs = workMs + restMs;
  const elapsed = now.getTime() - start.getTime();
  const cycleIndex = Math.floor(elapsed / cycleMs);
  const pos = elapsed % cycleMs;

  if (pos < workMs) {
    const remainingMs = workMs - pos;
    const nextAtMs = now.getTime() + remainingMs;
    // 如果工作段会越过下班时间，则提前结束
    const clipped = Math.min(nextAtMs, end.getTime());
    return {
      phase: PHASE.WORK,
      remainingMs: clipped - now.getTime(),
      nextAt: clipped,
      cycleIndex,
      label: phaseLabel(PHASE.WORK),
      settings: cfg
    };
  }

  const remainingMs = cycleMs - pos;
  const nextAtMs = now.getTime() + remainingMs;
  const clipped = Math.min(nextAtMs, end.getTime());
  return {
    phase: PHASE.REST,
    remainingMs: clipped - now.getTime(),
    nextAt: clipped,
    cycleIndex,
    label: phaseLabel(PHASE.REST),
    settings: cfg
  };
}

function clampInt(value, min, max, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) {
    return fallback;
  }
  return Math.min(max, Math.max(min, Math.round(n)));
}

function atTime(reference, hour, minute) {
  const d = new Date(reference.getTime());
  d.setHours(hour, minute, 0, 0);
  return d;
}

function nextScheduledStart(now, cfg) {
  for (let offset = 0; offset <= 14; offset += 1) {
    const candidate = new Date(now.getTime());
    candidate.setDate(candidate.getDate() + offset);
    candidate.setHours(cfg.startHour, cfg.startMinute, 0, 0);
    if (!cfg.weekdays.includes(candidate.getDay())) {
      continue;
    }
    if (candidate.getTime() > now.getTime()) {
      return candidate;
    }
  }
  return null;
}
