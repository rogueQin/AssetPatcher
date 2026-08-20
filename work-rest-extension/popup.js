import { PHASE, formatClock, normalizeSettings } from "./lib/schedule.js";

const phaseLabelEl = document.getElementById("phase-label");
const countdownEl = document.getElementById("countdown");
const hintEl = document.getElementById("hint");
const enabledEl = document.getElementById("enabled");
const openOptionsEl = document.getElementById("open-options");
const previewRestEl = document.getElementById("preview-rest");

let latestSnapshot = null;

openOptionsEl.addEventListener("click", () => {
  chrome.runtime.openOptionsPage();
});

previewRestEl.addEventListener("click", () => {
  chrome.runtime.sendMessage({ type: "preview-rest" });
});

enabledEl.addEventListener("change", async () => {
  const settings = normalizeSettings(latestSnapshot?.settings);
  settings.enabled = enabledEl.checked;
  await chrome.runtime.sendMessage({ type: "save-settings", settings });
  await refresh();
});

async function refresh() {
  latestSnapshot = await chrome.runtime.sendMessage({ type: "get-snapshot" });
  render(latestSnapshot);
}

function render(snapshot) {
  document.body.className = snapshot.phase;
  phaseLabelEl.textContent = snapshot.label;
  countdownEl.textContent = formatClock(snapshot.remainingMs);
  enabledEl.checked = Boolean(snapshot.settings?.enabled);

  if (snapshot.phase === PHASE.WORK) {
    hintEl.textContent = `工作 ${snapshot.settings.workMinutes} 分钟后进入休息。`;
  } else if (snapshot.phase === PHASE.REST) {
    hintEl.textContent = `休息 ${snapshot.settings.restMinutes} 分钟，页面会被全屏遮罩。`;
  } else if (snapshot.phase === PHASE.IDLE) {
    hintEl.textContent = "到达开始时间后会自动进入第一轮 45 分钟工作。";
  } else if (snapshot.phase === PHASE.AFTER) {
    hintEl.textContent = "今天的循环已经结束，明天会在开始时间重新计时。";
  } else {
    hintEl.textContent = "日程已关闭。打开开关后按本地时间重新计算。";
  }
}

await refresh();
setInterval(() => {
  void refresh();
}, 1000);
