/*
 * The extension's only link to the instance.
 *
 * Every request to Hired goes through here, never from a content script, so
 * the address and key stay in extension storage and no job board's page can
 * read them. The key is the whole credential; it is stored in local storage,
 * not sync, so it does not travel to other machines on its own.
 */
const api = globalThis.browser ?? globalThis.chrome;

async function endpoint() {
  const { hiredUrl } = await api.storage.local.get("hiredUrl");
  return typeof hiredUrl === "string" && hiredUrl.includes("/api/extension/ext_") ? hiredUrl : "";
}

async function call(action, payload = {}) {
  const url = await endpoint();
  if (!url) return { ok: false, setup: true, message: "Open the extension's options and paste your Hired address." };
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, ...payload }),
    });
    const body = await response.json().catch(() => ({}));
    if (response.status === 404) {
      return { ok: false, setup: true, message: "Hired doesn't recognise this key. It may have been rotated: paste the new address in the options." };
    }
    return { ok: response.ok && body.ok !== false, ...body };
  } catch {
    return { ok: false, message: "Couldn't reach your Hired instance." };
  }
}

api.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || typeof message !== "object") return false;

  if (message.type === "api") {
    call(message.action, message.payload).then(sendResponse);
    return true;
  }

  // The panel lives in the top frame, but an application form is often in an
  // iframe (Greenhouse embeds, Workday). Every frame in the tab is asked to
  // fill what it has; each reports back on its own, and the report is passed
  // to the top frame, where the panel adds them up.
  if (message.type === "fill-tab" && sender.tab?.id !== undefined) {
    api.tabs.sendMessage(sender.tab.id, { type: "fill" }).catch(() => {});
    return false;
  }
  if (message.type === "filled" && sender.tab?.id !== undefined) {
    api.tabs.sendMessage(sender.tab.id, { type: "filled", result: message.result }, { frameId: 0 }).catch(() => {});
    return false;
  }

  if (message.type === "open-options") {
    api.runtime.openOptionsPage();
    return false;
  }
  return false;
});

// The toolbar button: on any page, inject the panel. That is what makes it work
// on an employer's own careers site, which no fixed list of hosts can name.
api.action.onClicked.addListener(async (tab) => {
  if (!tab.id) return;
  try {
    await api.scripting.executeScript({ target: { tabId: tab.id, allFrames: true }, files: ["content.js"] });
    await api.tabs.sendMessage(tab.id, { type: "open-panel" }, { frameId: 0 });
  } catch {
    // Pages the browser keeps to itself (the new tab page, the web store)
    // refuse scripts. Nothing to do there.
  }
});

api.runtime.onInstalled.addListener(async (details) => {
  if (details.reason === "install" && !(await endpoint())) api.runtime.openOptionsPage();
});
