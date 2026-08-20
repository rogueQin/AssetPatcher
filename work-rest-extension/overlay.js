(() => {
  if (window.__workRestOverlayInstalled) {
    return;
  }
  window.__workRestOverlayInstalled = true;

  const ROOT_ID = "work-rest-screensaver-root";

  chrome.runtime.onMessage.addListener((message) => {
    if (message?.type !== "work-rest-overlay") {
      return;
    }
    if (message.show) {
      showOverlay(message.snapshot);
    } else {
      hideOverlay();
    }
  });

  function showOverlay(snapshot) {
    let root = document.getElementById(ROOT_ID);
    if (!root) {
      root = document.createElement("div");
      root.id = ROOT_ID;
      root.innerHTML = `
        <div class="work-rest-screensaver-card">
          <p class="work-rest-screensaver-kicker">休息时段</p>
          <h1></h1>
          <p class="work-rest-screensaver-sub" id="work-rest-screensaver-sub"></p>
        </div>
      `;
      document.documentElement.appendChild(root);
    }
    const title = root.querySelector("h1");
    const restMinutes = snapshot?.settings?.restMinutes || 10;
    if (title) {
      title.textContent = `离开屏幕 ${restMinutes} 分钟`;
    }
    const sub = root.querySelector("#work-rest-screensaver-sub");
    if (sub && snapshot?.remainingMs != null) {
      const minutes = Math.max(1, Math.ceil(snapshot.remainingMs / 60000));
      sub.textContent = `还剩约 ${minutes} 分钟后自动恢复浏览`;
    }
  }

  function hideOverlay() {
    document.getElementById(ROOT_ID)?.remove();
  }
})();
