import { DEFAULT_SETTINGS, normalizeSettings } from "./lib/schedule.js";

const WEEKDAY_LABELS = ["日", "一", "二", "三", "四", "五", "六"];
const weekdaysRoot = document.getElementById("weekdays");
const form = document.getElementById("form");
const statusEl = document.getElementById("status");

WEEKDAY_LABELS.forEach((label, index) => {
  const item = document.createElement("label");
  item.innerHTML = `<input type="checkbox" value="${index}" /> 周${label}`;
  weekdaysRoot.appendChild(item);
});

function pad(n) {
  return String(n).padStart(2, "0");
}

function toTimeValue(hour, minute) {
  return `${pad(hour)}:${pad(minute)}`;
}

function fillForm(settings) {
  const cfg = normalizeSettings(settings);
  document.getElementById("startTime").value = toTimeValue(cfg.startHour, cfg.startMinute);
  document.getElementById("endTime").value = toTimeValue(cfg.endHour, cfg.endMinute);
  document.getElementById("workMinutes").value = String(cfg.workMinutes);
  document.getElementById("restMinutes").value = String(cfg.restMinutes);
  document.getElementById("fullscreenRest").checked = cfg.fullscreenRest;
  document.getElementById("blockBrowsing").checked = cfg.blockBrowsing;
  document.getElementById("notify").checked = cfg.notify;
  document.getElementById("enabled").checked = cfg.enabled;
  weekdaysRoot.querySelectorAll("input[type=checkbox]").forEach((box) => {
    box.checked = cfg.weekdays.includes(Number(box.value));
  });
}

function readForm() {
  const [startHour, startMinute] = document.getElementById("startTime").value.split(":").map(Number);
  const [endHour, endMinute] = document.getElementById("endTime").value.split(":").map(Number);
  const weekdays = [...weekdaysRoot.querySelectorAll("input[type=checkbox]:checked")].map((box) => Number(box.value));
  return normalizeSettings({
    startHour,
    startMinute,
    endHour,
    endMinute,
    workMinutes: Number(document.getElementById("workMinutes").value),
    restMinutes: Number(document.getElementById("restMinutes").value),
    fullscreenRest: document.getElementById("fullscreenRest").checked,
    blockBrowsing: document.getElementById("blockBrowsing").checked,
    notify: document.getElementById("notify").checked,
    enabled: document.getElementById("enabled").checked,
    weekdays
  });
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const settings = readForm();
  await chrome.runtime.sendMessage({ type: "save-settings", settings });
  statusEl.textContent = "已保存，将按本地时间重新计算下一阶段。";
});

const stored = await chrome.storage.sync.get("settings");
fillForm(stored.settings || DEFAULT_SETTINGS);
