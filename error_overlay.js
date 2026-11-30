// error-overlay.js
// Passive mobile-friendly error notifier + log drawer.
// Auto-initializes on import without interfering with app execution.

(() => {
  if (typeof window === "undefined" || typeof document === "undefined") return;
  if (window.__PASSIVE_ERROR_OVERLAY_INSTALLED__) return;
  window.__PASSIVE_ERROR_OVERLAY_INSTALLED__ = true;

  const MAX_LOGS = 200;
  const TOAST_DURATION_MS = 3800;
  const logs = [];
  let isDrawerOpen = false;
  let badgeCount = 0;

  // --- Styles (scoped via data attributes) ---
  const style = document.createElement("style");
  style.setAttribute("data-passive-error-overlay", "true");
  style.textContent = `
    .peo-toast-layer {
      position: fixed;
      top: env(safe-area-inset-top, 12px);
      left: 12px;
      right: 12px;
      z-index: 2147483640;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 8px;
      pointer-events: none;
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
    }

    .peo-toast {
      max-width: 540px;
      width: 100%;
      background: rgba(28, 14, 16, 0.94);
      color: #ffd6db;
      border: 1px solid rgba(255, 92, 112, 0.55);
      border-left: 4px solid #ff4d67;
      border-radius: 10px;
      padding: 10px 12px;
      box-shadow: 0 8px 24px rgba(0, 0, 0, 0.35);
      font-size: 12px;
      line-height: 1.4;
      opacity: 0;
      transform: translateY(-8px);
      transition: opacity 220ms ease, transform 220ms ease;
      pointer-events: none;
      word-break: break-word;
    }

    .peo-toast.peo-visible {
      opacity: 1;
      transform: translateY(0);
    }

    .peo-toast-meta {
      font-size: 10px;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      color: #ff9aa8;
      margin-bottom: 3px;
    }

    .peo-hamburger {
      position: fixed;
      right: calc(14px + env(safe-area-inset-right, 0px));
      bottom: calc(14px + env(safe-area-inset-bottom, 0px));
      z-index: 2147483645;
      width: 48px;
      height: 48px;
      border-radius: 14px;
      border: 1px solid rgba(255, 255, 255, 0.16);
      background: rgba(20, 23, 30, 0.9);
      color: #f3f5f8;
      display: flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      box-shadow: 0 6px 20px rgba(0, 0, 0, 0.35);
      -webkit-tap-highlight-color: transparent;
      touch-action: manipulation;
      pointer-events: auto;
    }

    .peo-hamburger.peo-has-errors {
      border-color: rgba(255, 77, 103, 0.85);
      box-shadow: 0 6px 22px rgba(255, 77, 103, 0.28);
    }

    .peo-badge {
      position: absolute;
      top: -6px;
      left: -6px;
      min-width: 20px;
      height: 20px;
      padding: 0 5px;
      border-radius: 999px;
      background: #ff4d67;
      color: #ffffff;
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      font-size: 11px;
      font-weight: 700;
      line-height: 20px;
      text-align: center;
      display: none;
    }

    .peo-badge.peo-show {
      display: inline-block;
    }

    .peo-drawer {
      position: fixed;
      left: 0;
      right: 0;
      bottom: 0;
      height: 62vh;
      max-height: 520px;
      z-index: 2147483644;
      background: rgba(15, 17, 23, 0.97);
      color: #e6e9ef;
      border-top: 1px solid rgba(255, 255, 255, 0.14);
      box-shadow: 0 -10px 32px rgba(0, 0, 0, 0.5);
      display: none;
      flex-direction: column;
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      pointer-events: auto;
    }

    .peo-drawer.peo-open {
      display: flex;
    }

    .peo-drawer-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 10px 14px;
      border-bottom: 1px solid rgba(255, 255, 255, 0.1);
      gap: 8px;
    }

    .peo-drawer-title {
      font-size: 13px;
      font-weight: 600;
      color: #ffffff;
    }

    .peo-drawer-actions {
      display: flex;
      gap: 8px;
      padding-right: 54px; /* keep clear of floating hamburger */
    }

    .peo-btn {
      background: rgba(255, 255, 255, 0.09);
      color: #f3f5f8;
      border: 1px solid rgba(255, 255, 255, 0.16);
      border-radius: 7px;
      padding: 6px 10px;
      font-size: 12px;
      font-family: inherit;
      cursor: pointer;
      touch-action: manipulation;
    }

    .peo-btn:active {
      background: rgba(255, 255, 255, 0.18);
    }

    .peo-log-list {
      flex: 1;
      overflow-y: auto;
      -webkit-overflow-scrolling: touch;
      padding: 10px 14px 72px;
      display: flex;
      flex-direction: column;
      gap: 8px;
    }

    .peo-empty {
      color: #8b93a5;
      font-size: 12px;
      text-align: center;
      margin-top: 28px;
    }

    .peo-log-item {
      background: rgba(255, 77, 103, 0.08);
      border: 1px solid rgba(255, 77, 103, 0.25);
      border-radius: 8px;
      padding: 8px 10px;
      font-size: 12px;
      line-height: 1.4;
      white-space: pre-wrap;
      word-break: break-word;
    }

    .peo-log-time {
      font-size: 10px;
      color: #9aa2b4;
      margin-bottom: 4px;
    }

    .peo-log-msg {
      color: #ffd6db;
      font-weight: 600;
    }

    .peo-log-stack {
      margin-top: 5px;
      font-size: 11px;
      color: #b7c0d1;
    }
  `;

  // --- DOM Elements ---
  const toastLayer = document.createElement("div");
  toastLayer.className = "peo-toast-layer";
  toastLayer.setAttribute("aria-live", "polite");

  const hamburger = document.createElement("button");
  hamburger.type = "button";
  hamburger.className = "peo-hamburger";
  hamburger.setAttribute("aria-label", "Toggle error console");
  hamburger.innerHTML = `
    <span class="peo-badge" id="peo-badge">0</span>
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true">
      <line x1="3" y1="6" x2="21" y2="6"></line>
      <line x1="3" y1="12" x2="21" y2="12"></line>
      <line x1="3" y1="18" x2="21" y2="18"></line>
    </svg>
  `;

  const badge = hamburger.querySelector(".peo-badge");

  const drawer = document.createElement("section");
  drawer.className = "peo-drawer";
  drawer.setAttribute("aria-label", "Error console log");
  drawer.innerHTML = `
    <div class="peo-drawer-header">
      <span class="peo-drawer-title">Error Log</span>
      <div class="peo-drawer-actions">
        <button type="button" class="peo-btn" data-action="clear">Clear</button>
        <button type="button" class="peo-btn" data-action="close">Close</button>
      </div>
    </div>
    <div class="peo-log-list"></div>
  `;

  const logList = drawer.querySelector(".peo-log-list");

  function mountUI() {
    if (!document.head.contains(style)) document.head.appendChild(style);
    if (!document.body) return;
    if (!document.body.contains(toastLayer)) document.body.appendChild(toastLayer);
    if (!document.body.contains(hamburger)) document.body.appendChild(hamburger);
    if (!document.body.contains(drawer)) document.body.appendChild(drawer);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", mountUI, { once: true });
  } else {
    mountUI();
  }

  // --- Helpers ---
  function formatDetail(value) {
    if (value == null) return "";
    if (value instanceof Error) {
      return {
        message: value.message || String(value),
        stack: value.stack || ""
      };
    }
    if (typeof value === "object") {
      try {
        return { message: JSON.stringify(value), stack: "" };
      } catch {
        return { message: String(value), stack: "" };
      }
    }
    return { message: String(value), stack: "" };
  }

  function formatTime(date) {
    return date.toTimeString().split(" ")[0] + "." + String(date.getMilliseconds()).padStart(3, "0");
  }

  function updateBadge() {
    if (!badge) return;
    if (badgeCount > 0) {
      badge.textContent = badgeCount > 99 ? "99+" : String(badgeCount);
      badge.classList.add("peo-show");
      hamburger.classList.add("peo-has-errors");
    } else {
      badge.textContent = "0";
      badge.classList.remove("peo-show");
      hamburger.classList.remove("peo-has-errors");
    }
  }

  function renderLogs() {
    if (!logList) return;
    if (logs.length === 0) {
      logList.innerHTML = `<div class="peo-empty">No errors captured yet.</div>`;
      return;
    }

    logList.innerHTML = "";
    for (let i = logs.length - 1; i >= 0; i--) {
      const entry = logs[i];
      const item = document.createElement("div");
      item.className = "peo-log-item";

      const timeEl = document.createElement("div");
      timeEl.className = "peo-log-time";
      timeEl.textContent = `[${entry.source}] ${formatTime(entry.timestamp)}`;

      const msgEl = document.createElement("div");
      msgEl.className = "peo-log-msg";
      msgEl.textContent = entry.message;

      item.appendChild(timeEl);
      item.appendChild(msgEl);

      if (entry.stack) {
        const stackEl = document.createElement("div");
        stackEl.className = "peo-log-stack";
        stackEl.textContent = entry.stack;
        item.appendChild(stackEl);
      }

      logList.appendChild(item);
    }
  }

  function showTooltip(source, message) {
    mountUI();
    if (!toastLayer) return;

    const toast = document.createElement("div");
    toast.className = "peo-toast";

    const meta = document.createElement("div");
    meta.className = "peo-toast-meta";
    meta.textContent = source;

    const body = document.createElement("div");
    body.textContent = message.length > 180 ? message.slice(0, 180) + "..." : message;

    toast.appendChild(meta);
    toast.appendChild(body);
    toastLayer.appendChild(toast);

    requestAnimationFrame(() => {
      toast.classList.add("peo-visible");
    });

    setTimeout(() => {
      toast.classList.remove("peo-visible");
      setTimeout(() => {
        toast.remove();
      }, 240);
    }, TOAST_DURATION_MS);
  }

  function recordError(source, rawDetail, extraStack = "") {
    try {
      const parsed = formatDetail(rawDetail);
      const entry = {
        source,
        message: parsed.message || "Unknown error",
        stack: parsed.stack || extraStack || "",
        timestamp: new Date()
      };

      logs.push(entry);
      if (logs.length > MAX_LOGS) logs.shift();

      if (!isDrawerOpen) {
        badgeCount += 1;
        updateBadge();
      }

      showTooltip(source, entry.message);
      if (isDrawerOpen) {
        renderLogs();
      }
    } catch {
      // Never let the error overlay itself throw
    }
  }

  function setDrawerOpen(nextState) {
    mountUI();
    isDrawerOpen = Boolean(nextState);
    drawer.classList.toggle("peo-open", isDrawerOpen);
    if (isDrawerOpen) {
      badgeCount = 0;
      updateBadge();
      renderLogs();
    }
  }

  // --- UI Events ---
  hamburger.addEventListener("click", () => {
    setDrawerOpen(!isDrawerOpen);
  });

  drawer.addEventListener("click", (event) => {
    const target = event.target instanceof Element ? event.target.closest("[data-action]") : null;
    if (!target) return;
    const action = target.getAttribute("data-action");
    if (action === "clear") {
      logs.length = 0;
      badgeCount = 0;
      updateBadge();
      renderLogs();
    } else if (action === "close") {
      setDrawerOpen(false);
    }
  });

  // --- Passive Error Listeners ---
  window.addEventListener("error", (event) => {
    if (event && event.error) {
      recordError("Error", event.error);
    } else if (event && event.message) {
      const loc = event.filename ? ` (${event.filename}:${event.lineno || 0})` : "";
      recordError("Error", `${event.message}${loc}`);
    }
  });

  window.addEventListener("unhandledrejection", (event) => {
    recordError("Promise", event ? event.reason : "Unhandled promise rejection");
  });

  const originalConsoleError = console.error.bind(console);
  console.error = (...args) => {
    originalConsoleError(...args);
    const combined = args
      .map((arg) => {
        if (arg instanceof Error) return arg.stack || arg.message;
        if (typeof arg === "object" && arg !== null) {
          try {
            return JSON.stringify(arg);
          } catch {
            return String(arg);
          }
        }
        return String(arg);
      })
      .join(" ");
    recordError("console.error", combined);
  };
})();
