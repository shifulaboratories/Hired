const api = globalThis.browser ?? globalThis.chrome;
const input = document.getElementById("url");
const status = document.getElementById("status");

function say(text, ok) {
  status.textContent = text;
  status.className = ok === undefined ? "" : ok ? "ok" : "bad";
}

async function check() {
  const reply = await api.runtime.sendMessage({ type: "api", action: "hello" });
  if (reply?.ok) say(`Connected to ${reply.instance || "Hired"} as ${reply.name || "you"}.`, true);
  else say(reply?.message ?? "That didn't work.", false);
}

api.storage.local.get("hiredUrl").then(({ hiredUrl }) => {
  if (hiredUrl) {
    input.value = hiredUrl;
    check();
  }
});

document.getElementById("save").addEventListener("click", async () => {
  const value = input.value.trim();
  if (!/^https?:\/\/[^/]+\/api\/extension\/ext_[a-f0-9]+$/i.test(value)) {
    say("That isn't a Hired extension address. It ends in /api/extension/ext_ followed by letters and numbers.", false);
    return;
  }
  await api.storage.local.set({ hiredUrl: value });
  say("Checking…");
  await check();
});

document.getElementById("clear").addEventListener("click", async () => {
  await api.storage.local.remove("hiredUrl");
  input.value = "";
  say("Forgotten. The extension does nothing until you paste an address again.");
});
