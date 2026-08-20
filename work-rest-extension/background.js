import { getSnapshot, PHASE, normalizeSettings, DEFAULT_SETTINGS, formatClock } from "./lib/schedule.js";

const ALARM_TICK = "work-rest-tick";
const ALARM_PHASE = "work-rest-phase";
const REST_WINDOW_KEY = "restWindowId";
const LAST_PHASE_KEY = "lastAnnouncedPhase";

chrome.runtime.onInstalled.addListener(() => {
  void bootstrap();
});

chrome.runtime.onStartup.addListener(() => {
  void bootstrap();
});

chrome.alarms.onAlarm.addListener((alarm) => {
  void onAlarm(alarm);
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "sync" && changes.settings) {
    void reconcile("settings-changed");
  }
});

chrome.tabs.onUpdated.addListener((tabId, info) => {
  if (info.status === "complete") {
    void maybeApplyOverlayToTab(tabId);
  }
});

chrome.tabs.onCreated.addListener((tab) => {
  if (tab.id != null) {
    void maybeApplyOverlayToTab(tab.id);
  }
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type === "get-snapshot") {
    void (async () => {
      const snapshot = await readSnapshot();
      sendResponse(snapshot);
    })();
    return true;
  }
  if (message?.type === "save-settings") {
    void (async () => {
      await chrome.storage.sync.set({ settings: normalizeSettings(message.settings) });
      await reconcile("settings-saved");
      sendResponse({ ok: true });
    })();
    return true;
  }
  if (message?.type === "preview-rest") {
    void (async () => {
      await enterRestPreview();
      sendResponse({ ok: true });
    })();
    return true;
  }
  return false;
});

void bootstrap();

async function bootstrap() {
  const stored = await chrome.storage.sync.get("settings");
  if (!stored.settings) {
    await chrome.storage.sync.set({ settings: DEFAULT_SETTINGS });
  }
  await reconcile("bootstrap");
}

async function onAlarm(alarm) {
  if (alarm.name === ALARM_TICK || alarm.name === ALARM_PHASE) {
    await reconcile(alarm.name);
  }
}

async function readSnapshot() {
  const { settings } = await chrome.storage.sync.get("settings");
  return getSnapshot(new Date(), settings || DEFAULT_SETTINGS);
}

async function reconcile(reason) {
  const snapshot = await readSnapshot();
  await updateBadge(snapshot);
  await scheduleAlarms(snapshot);
  await announcePhase(snapshot, reason);
  await syncRestUi(snapshot);
}

async function scheduleAlarms(snapshot) {
  await chrome.alarms.clear(ALARM_PHASE);
  await chrome.alarms.clear(ALARM_TICK);

  // 1 分钟心跳：刷新角标，并在 Service Worker 被挂起后自我校正
  await chrome.alarms.create(ALARM_TICK, { periodInMinutes: 1 });

  if (snapshot.nextAt) {
    const when = Math.max(snapshot.nextAt, Date.now() + 1000);
    await chrome.alarms.create(ALARM_PHASE, { when });
  }
}

async function updateBadge(snapshot) {
  const colors = {
    [PHASE.WORK]: "#2f9e44",
    [PHASE.REST]: "#f08c00",
    [PHASE.IDLE]: "#868e96",
    [PHASE.AFTER]: "#868e96",
    [PHASE.OFF]: "#868e96"
  };
  let text = "";
  if (snapshot.phase === PHASE.WORK || snapshot.phase === PHASE.REST) {
    const minutes = Math.max(1, Math.ceil((snapshot.remainingMs || 0) / 60000));
    text = String(minutes);
  }
  await chrome.action.setBadgeBackgroundColor({ color: colors[snapshot.phase] || "#868e96" });
  await chrome.action.setBadgeText({ text });
  await chrome.action.setTitle({
    title:
      snapshot.phase === PHASE.WORK || snapshot.phase === PHASE.REST
        ? `${snapshot.label} · 剩余 ${formatClock(snapshot.remainingMs)}`
        : snapshot.label
  });
}

async function announcePhase(snapshot, reason) {
  const { [LAST_PHASE_KEY]: lastPhase } = await chrome.storage.session.get(LAST_PHASE_KEY);
  const phaseChanged = lastPhase !== snapshot.phase;
  await chrome.storage.session.set({ [LAST_PHASE_KEY]: snapshot.phase });

  if (!phaseChanged || !snapshot.settings.notify || reason === "bootstrap") {
    return;
  }

  if (snapshot.phase === PHASE.REST) {
    await notify("开始休息", `已经工作 ${snapshot.settings.workMinutes} 分钟，请休息 ${snapshot.settings.restMinutes} 分钟。`);
  } else if (snapshot.phase === PHASE.WORK && lastPhase === PHASE.REST) {
    await notify("继续工作", `休息结束，下一轮工作 ${snapshot.settings.workMinutes} 分钟。`);
  } else if (snapshot.phase === PHASE.IDLE) {
    await notify("日程待命", "尚未到开始时间，计时会在设定时刻自动启动。");
  } else if (snapshot.phase === PHASE.AFTER) {
    await notify("今日日程结束", "今天的工作/休息循环已经结束。");
  }
}

async function notify(title, message) {
  try {
    await chrome.notifications.create(`work-rest-${Date.now()}`, {
      type: "basic",
      iconUrl: "icons/icon128.png",
      title,
      message,
      priority: 2
    });
  } catch (error) {
    console.warn("通知失败", error);
  }
}

async function syncRestUi(snapshot) {
  const resting = snapshot.phase === PHASE.REST;
  if (resting) {
    if (snapshot.settings.fullscreenRest) {
      await openRestWindow();
    }
    if (snapshot.settings.blockBrowsing) {
      await applyOverlayToAllTabs(true);
    }
    return;
  }

  await closeRestWindow();
  await applyOverlayToAllTabs(false);
}

async function enterRestPreview() {
  await openRestWindow();
  await applyOverlayToAllTabs(true);
}

async function openRestWindow() {
  const { [REST_WINDOW_KEY]: existingId } = await chrome.storage.session.get(REST_WINDOW_KEY);
  if (existingId) {
    try {
      const win = await chrome.windows.get(existingId);
      if (win) {
        await chrome.windows.update(existingId, { focused: true, state: "fullscreen" });
        return;
      }
    } catch (_error) {
      await chrome.storage.session.remove(REST_WINDOW_KEY);
    }
  }

  const created = await chrome.windows.create({
    url: chrome.runtime.getURL("rest.html"),
    type: "popup",
    focused: true,
    state: "fullscreen"
  });
  if (created?.id != null) {
    await chrome.storage.session.set({ [REST_WINDOW_KEY]: created.id });
  }
}

async function closeRestWindow() {
  const { [REST_WINDOW_KEY]: existingId } = await chrome.storage.session.get(REST_WINDOW_KEY);
  if (existingId) {
    try {
      await chrome.windows.remove(existingId);
    } catch (_error) {
      // 窗口可能已被用户关掉
    }
    await chrome.storage.session.remove(REST_WINDOW_KEY);
  }
}

async function applyOverlayToAllTabs(show) {
  const tabs = await chrome.tabs.query({});
  await Promise.all(tabs.map((tab) => injectOverlay(tab.id, show)));
}

async function maybeApplyOverlayToTab(tabId) {
  const snapshot = await readSnapshot();
  const show = snapshot.phase === PHASE.REST && snapshot.settings.blockBrowsing;
  await injectOverlay(tabId, show);
}

async function injectOverlay(tabId, show) {
  if (tabId == null) {
    return;
  }
  try {
    await chrome.scripting.insertCSS({
      target: { tabId },
      files: ["overlay.css"]
    });
    await chrome.scripting.executeScript({
      target: { tabId },
      files: ["overlay.js"]
    });
    await chrome.tabs.sendMessage(tabId, {
      type: "work-rest-overlay",
      show,
      snapshot: await readSnapshot()
    });
  } catch (_error) {
    // chrome://、扩展页、Chrome Web Store 等无法注入，忽略即可
  }
}
