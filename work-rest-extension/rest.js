import { formatClock, PHASE } from "./lib/schedule.js";

const countdownEl = document.getElementById("countdown");
const subEl = document.getElementById("sub");

async function tick() {
  const snapshot = await chrome.runtime.sendMessage({ type: "get-snapshot" });
  countdownEl.textContent = formatClock(snapshot.remainingMs);
  if (snapshot.phase === PHASE.REST) {
    subEl.textContent = `休息 ${snapshot.settings.restMinutes} 分钟 · 结束后自动回到工作`;
    return;
  }
  subEl.textContent = snapshot.label;
  if (snapshot.phase === PHASE.WORK || snapshot.phase === PHASE.AFTER || snapshot.phase === PHASE.OFF) {
    window.close();
  }
}

await tick();
setInterval(() => {
  void tick();
}, 1000);
