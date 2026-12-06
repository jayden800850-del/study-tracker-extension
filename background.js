// Background service worker: keeps the extension badge updated while the stopwatch is running.

const TIMER_KEY = "korean_timer_state";

async function updateBadge() {
  try {
    const data = await chrome.storage.local.get([TIMER_KEY]);
    const timer = data[TIMER_KEY];
    if (timer && timer.isRunning && timer.startTimeMs) {
      const elapsedMin = Math.floor((Date.now() - timer.startTimeMs) / 60000);
      const label = elapsedMin >= 60
        ? `${Math.floor(elapsedMin / 60)}h`
        : `${elapsedMin}m`;
      await chrome.action.setBadgeText({ text: label });
      await chrome.action.setBadgeBackgroundColor({ color: "#40916c" });
    } else {
      await chrome.action.setBadgeText({ text: "" });
    }
  } catch (err) {
    // Ignore transient storage errors
  }
}

chrome.runtime.onInstalled.addListener(() => {
  chrome.alarms.create("badgeTick", { periodInMinutes: 1 });
  updateBadge();
});

chrome.runtime.onStartup.addListener(() => {
  chrome.alarms.create("badgeTick", { periodInMinutes: 1 });
  updateBadge();
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === "badgeTick") {
    updateBadge();
  }
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes[TIMER_KEY]) {
    updateBadge();
  }
});
