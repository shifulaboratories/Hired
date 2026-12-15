/**
 * The in-chat pipeline widget: one static page, served as ui://hired/pipeline.
 *
 * It speaks the MCP Apps postMessage protocol (JSON-RPC 2.0 with its host):
 * `ui/initialize` then `ui/notifications/initialized`, the tool's result
 * arrives as `ui/notifications/tool-result`, and anything it does is a plain
 * `tools/call` the host forwards to this server. With list_applications it is
 * a board; with get_application, or after a card is clicked, one application
 * with its stage, next follow-up, open tasks, people and recent events.
 *
 * Deliberately small and dependency-free: no framework, no fonts, no network.
 * Everything is set with textContent, never innerHTML, because every string it
 * draws is the person's own data and some of it came from a job posting.
 *
 * Moving a stage from here is direct manipulation — the same thing as dragging
 * a card on the web board — and goes through move_application_stage like any
 * other caller, so the timeline, the checklists and the webhooks all see it.
 */

const SCRIPT = String.raw`
(function () {
  var STAGES = ["WISHLIST", "APPLIED", "INTERVIEWING", "OFFER", "ACCEPTED", "LOST"];
  var LABEL = { WISHLIST: "Wishlist", APPLIED: "Applied", INTERVIEWING: "Interviewing", OFFER: "Offer", ACCEPTED: "Accepted", LOST: "Lost" };
  var root = document.getElementById("root");
  var nextId = 1;
  var pending = {};
  var board = null;

  function send(message) { window.parent.postMessage(message, "*"); }
  function request(method, params) {
    var id = nextId++;
    send({ jsonrpc: "2.0", id: id, method: method, params: params || {} });
    return new Promise(function (resolve, reject) { pending[id] = { resolve: resolve, reject: reject }; });
  }
  function notify(method, params) { send({ jsonrpc: "2.0", method: method, params: params || {} }); }

  function el(tag, cls, text) {
    var node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined && text !== null && text !== "") node.textContent = String(text);
    return node;
  }
  function day(iso) {
    if (!iso) return "";
    var d = new Date(iso);
    return isNaN(d) ? "" : d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
  }
  function resize() {
    notify("ui/notifications/size-changed", { height: Math.ceil(document.documentElement.scrollHeight) });
  }
  function openLink(url) { if (url) request("ui/open-link", { url: url }).catch(function () {}); }

  function structured(result) {
    if (!result) return null;
    if (result.structuredContent) return result.structuredContent;
    var blocks = result.content || [];
    for (var i = 0; i < blocks.length; i++) {
      if (blocks[i].type !== "text") continue;
      try {
        var parsed = JSON.parse(blocks[i].text);
        if (Array.isArray(parsed)) return { applications: parsed };
        if (parsed && typeof parsed === "object") return parsed;
      } catch (e) {}
    }
    return null;
  }

  function call(name, args) {
    return request("tools/call", { name: name, arguments: args }).then(function (result) {
      if (result && result.isError) {
        var text = (result.content && result.content[0] && result.content[0].text) || "That did not work.";
        throw new Error(text);
      }
      return structured(result);
    });
  }

  function message(text) {
    root.textContent = "";
    root.appendChild(el("p", "muted", text));
    resize();
  }

  function renderBoard(data) {
    board = data;
    root.textContent = "";
    var rows = data.applications || [];
    var head = el("div", "head");
    head.appendChild(el("strong", "", rows.length === 1 ? "1 application" : rows.length + " applications"));
    if (data.url) {
      var open = el("button", "link", "Open the board");
      open.onclick = function () { openLink(data.url); };
      head.appendChild(open);
    }
    root.appendChild(head);
    if (data.truncated) root.appendChild(el("p", "muted", data.truncated));
    if (!rows.length) { root.appendChild(el("p", "muted", "Nothing on the board matches.")); resize(); return; }

    var columns = el("div", "columns");
    STAGES.forEach(function (stage) {
      var here = rows.filter(function (row) { return row.stage === stage; });
      if (!here.length) return;
      var column = el("section", "column");
      column.appendChild(el("h3", "", LABEL[stage] + " · " + here.length));
      here.forEach(function (row) {
        var card = el("button", "card");
        card.appendChild(el("span", "company", row.company && row.company.name));
        card.appendChild(el("span", "role", row.roleTitle));
        var meta = [];
        if (row.location) meta.push(row.location);
        if (typeof row.quietDays === "number" && row.quietDays >= 7) meta.push("quiet " + row.quietDays + "d");
        else if (row.nextFollowUpAt) meta.push("follow up " + day(row.nextFollowUpAt));
        if (meta.length) card.appendChild(el("span", "meta", meta.join(" · ")));
        card.onclick = function () { show(row.id); };
        column.appendChild(card);
      });
      columns.appendChild(column);
    });
    root.appendChild(columns);
    resize();
  }

  function show(id) {
    message("Opening…");
    call("get_application", { id: id }).then(renderCard, function (error) { message(error.message); });
  }

  function section(title, items, line) {
    if (!items || !items.length) return null;
    var box = el("div", "section");
    box.appendChild(el("h4", "", title));
    var list = el("ul");
    items.forEach(function (item) { list.appendChild(el("li", "", line(item))); });
    box.appendChild(list);
    return box;
  }

  function renderCard(card) {
    root.textContent = "";
    if (!card || !card.id) { message("That application is not on the board any more."); return; }
    var head = el("div", "head");
    if (board) {
      var back = el("button", "link", "← Board");
      back.onclick = function () { renderBoard(board); };
      head.appendChild(back);
    }
    var open = el("button", "link", "Open in Hired");
    open.onclick = function () { openLink(card.url); };
    head.appendChild(open);
    root.appendChild(head);

    root.appendChild(el("div", "company big", card.company && card.company.name));
    root.appendChild(el("div", "role big", card.roleTitle));
    var mode = card.workMode && (card.location || "").toLowerCase().indexOf(card.workMode.toLowerCase()) < 0 ? card.workMode : "";
    var facts = [card.location, mode, card.salaryRange].filter(Boolean);
    if (facts.length) root.appendChild(el("p", "muted", facts.join(" · ")));

    var row = el("div", "stage-row");
    var picker = el("select");
    picker.setAttribute("aria-label", "Stage");
    STAGES.forEach(function (stage) {
      var option = el("option", "", LABEL[stage]);
      option.value = stage;
      if (stage === card.stage) option.selected = true;
      picker.appendChild(option);
    });
    picker.onchange = function () {
      picker.disabled = true;
      call("move_application_stage", { id: card.id, stage: picker.value })
        .then(function () { show(card.id); }, function (error) { picker.disabled = false; picker.value = card.stage; status.textContent = error.message; resize(); });
    };
    row.appendChild(picker);
    var bits = [];
    if (card.interviewRound) bits.push("round " + card.interviewRound + (card.roundLabel ? " (" + card.roundLabel + ")" : ""));
    if (card.nextFollowUpAt) bits.push("follow up " + day(card.nextFollowUpAt));
    if (typeof card.quietDays === "number") bits.push(card.quietDays === 0 ? "touched today" : "quiet " + card.quietDays + "d");
    if (card.offers) bits.push(card.offers === 1 ? "1 offer" : card.offers + " offers");
    row.appendChild(el("span", "muted", bits.join(" · ")));
    root.appendChild(row);
    var status = el("p", "muted");
    root.appendChild(status);

    if (card.notes) root.appendChild(el("p", "notes", card.notes));
    [
      section("Open tasks", card.openTasks, function (task) { return task.title + (task.dueAt ? " · due " + day(task.dueAt) : ""); }),
      section("People", card.contacts, function (person) { return person.name + (person.title ? " · " + person.title : ""); }),
      section("Recently", card.recent, function (event) { return day(event.occurredAt) + " · " + (event.body || event.type.toLowerCase().replace(/_/g, " ")); }),
    ].forEach(function (box) { if (box) root.appendChild(box); });
    resize();
  }

  function render(data) {
    if (!data) { message("Nothing to show."); return; }
    if (Array.isArray(data.applications)) renderBoard(data);
    else renderCard(data);
  }

  function theme(context) {
    if (context && context.theme) document.documentElement.setAttribute("data-theme", context.theme);
  }

  window.addEventListener("message", function (event) {
    var msg = event.data;
    if (!msg || msg.jsonrpc !== "2.0") return;
    if (msg.id !== undefined && pending[msg.id] && !msg.method) {
      var waiter = pending[msg.id];
      delete pending[msg.id];
      if (msg.error) waiter.reject(new Error(msg.error.message || "The host refused."));
      else waiter.resolve(msg.result);
      return;
    }
    if (msg.method === "ui/notifications/tool-result") render(structured(msg.params));
    else if (msg.method === "ui/notifications/host-context-changed") theme(msg.params);
    else if (msg.method === "ui/resource-teardown" && msg.id !== undefined) send({ jsonrpc: "2.0", id: msg.id, result: {} });
  });

  if (window.ResizeObserver) new ResizeObserver(resize).observe(document.body);
  request("ui/initialize", {
    protocolVersion: "2026-01-26",
    appInfo: { name: "hired-pipeline", version: "1.0.0" },
    appCapabilities: {},
  }).then(function (result) {
    theme(result && result.hostContext);
    notify("ui/notifications/initialized");
  }, function () {});
})();
`;

const STYLE = `
:root { --bg: #ffffff; --fg: #191a1e; --muted: #6b6f78; --line: #e4e6ea; --card: #f4f5f6; --accent: #191a1e; color-scheme: light; }
[data-theme="dark"] { --bg: #1b1c20; --fg: #eceef2; --muted: #9a9ea8; --line: #2e3036; --card: #24262b; --accent: #eceef2; color-scheme: dark; }
* { box-sizing: border-box; }
body { margin: 0; background: var(--bg); color: var(--fg); font: 13px/1.45 -apple-system, BlinkMacSystemFont, "Segoe UI", Inter, sans-serif; }
#root { padding: 12px; }
.head { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 10px; }
.muted { color: var(--muted); margin: 4px 0; }
button { font: inherit; color: inherit; }
.link { background: none; border: 0; padding: 0; cursor: pointer; text-decoration: underline; text-underline-offset: 2px; color: var(--muted); }
.columns { display: flex; gap: 10px; overflow-x: auto; padding-bottom: 4px; }
.column { flex: 1 0 160px; min-width: 0; max-width: 220px; }
h3 { font-size: 11px; font-weight: 600; text-transform: uppercase; letter-spacing: .04em; color: var(--muted); margin: 0 0 6px; }
h4 { font-size: 12px; font-weight: 600; margin: 12px 0 4px; }
.card { display: block; width: 100%; text-align: left; background: var(--card); border: 1px solid var(--line); border-radius: 8px; padding: 8px 9px; margin-bottom: 6px; cursor: pointer; }
.card:hover, .card:focus-visible { border-color: var(--accent); outline: none; }
.card span { display: block; overflow: hidden; text-overflow: ellipsis; }
.company { font-weight: 600; }
.role { color: var(--fg); }
.meta { color: var(--muted); font-size: 12px; margin-top: 2px; }
.big { font-size: 16px; }
.stage-row { display: flex; align-items: center; gap: 10px; margin-top: 8px; flex-wrap: wrap; }
select { font: inherit; color: var(--fg); background: var(--card); border: 1px solid var(--line); border-radius: 6px; padding: 4px 6px; }
.notes { white-space: pre-wrap; margin: 10px 0 0; }
ul { margin: 0; padding-left: 18px; }
li { margin: 2px 0; }
`;

export function widgetHtml(): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Hired</title>
<style>${STYLE}</style>
</head>
<body>
<div id="root"><p class="muted">Loading…</p></div>
<script>${SCRIPT}</script>
</body>
</html>`;
}
