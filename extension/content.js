/*
 * Hired, on the page.
 *
 * Three jobs, and one rule over all of them.
 *
 *   1. Read the posting: employer, title, location and description, from the
 *      page's own structured data first and its markup second.
 *   2. Show what Hired already knows: this job is on your board, other roles at
 *      this company are, you know someone there.
 *   3. Fill the application form from your profile and your answers bank.
 *
 * THE RULE: this script never submits anything. It never clicks a submit or
 * next button, never presses Enter in a form, never touches a file input, and
 * never overwrites a field that already has something in it. It fills, outlines
 * what it filled, and leaves the person to read the form and send it.
 *
 * It runs in every frame of the boards in manifest.json, and in any page when
 * the toolbar button is pressed. The panel lives only in the top frame; frames
 * fill their own forms when asked and report back.
 */
(() => {
  if (window.__hiredLoaded) return;
  window.__hiredLoaded = true;

  const api = globalThis.browser ?? globalThis.chrome;
  const isTop = window.top === window;
  const call = (action, payload = {}) => api.runtime.sendMessage({ type: "api", action, payload });

  const clean = (value) =>
    String(value ?? "")
      .replace(/\s+/g, " ")
      .replace(/\s*\*\s*$/, "")
      .replace(/\s*\(required\)\s*$/i, "")
      .trim();
  const textOf = (selector, root = document) => clean(root.querySelector(selector)?.textContent ?? "");
  const firstText = (selectors) => {
    for (const selector of selectors) {
      const value = textOf(selector);
      if (value) return value;
    }
    return "";
  };
  const host = location.hostname.replace(/^www\./, "");

  // ---------------------------------------------------------------------------
  // 1. Reading the posting
  // ---------------------------------------------------------------------------

  function htmlToText(html) {
    const div = document.createElement("div");
    div.innerHTML = String(html ?? "");
    return clean(div.textContent);
  }

  /** Most boards publish a schema.org JobPosting for search engines. It is the most reliable source. */
  function jsonLdPosting() {
    for (const script of document.querySelectorAll('script[type="application/ld+json"]')) {
      let data;
      try {
        data = JSON.parse(script.textContent ?? "");
      } catch {
        continue;
      }
      const queue = Array.isArray(data) ? [...data] : [data];
      while (queue.length) {
        const item = queue.shift();
        if (!item || typeof item !== "object") continue;
        if (Array.isArray(item["@graph"])) queue.push(...item["@graph"]);
        const type = item["@type"];
        if (type === "JobPosting" || (Array.isArray(type) && type.includes("JobPosting"))) {
          const org = item.hiringOrganization;
          const place = Array.isArray(item.jobLocation) ? item.jobLocation[0] : item.jobLocation;
          const address = place?.address ?? {};
          return {
            roleTitle: clean(item.title),
            company: clean(typeof org === "string" ? org : org?.name),
            location: clean([address.addressLocality, address.addressRegion, address.addressCountry?.name ?? address.addressCountry].filter((part) => typeof part === "string" && part).join(", ")),
            description: htmlToText(item.description).slice(0, 60000),
          };
        }
      }
    }
    return null;
  }

  /** "Product Designer at Acme", "Acme - Product Designer", "Product Designer @ Acme". */
  function fromTitle(title) {
    const t = clean(title).replace(/^job application for /i, "");
    let match = t.match(/^(.+?)\s+(?:at|@)\s+(.+?)(?:\s+[|–-]\s+.*)?$/i);
    if (match) return { roleTitle: match[1], company: match[2] };
    match = t.match(/^(.+?)\s+[|–-]\s+(.+)$/);
    if (match) return { company: match[1], roleTitle: match[2] };
    return {};
  }

  function workdayCompany() {
    const sub = host.split(".")[0] ?? "";
    return sub ? sub.charAt(0).toUpperCase() + sub.slice(1) : "";
  }

  function readPosting() {
    const ld = jsonLdPosting() ?? {};
    let site = {};
    if (host === "linkedin.com") {
      site = {
        roleTitle: firstText([".job-details-jobs-unified-top-card__job-title", ".jobs-unified-top-card__job-title", ".top-card-layout__title"]),
        company: firstText([".job-details-jobs-unified-top-card__company-name", ".jobs-unified-top-card__company-name", ".topcard__org-name-link"]),
        description: firstText(["#job-details", ".jobs-description__content", ".description__text"]),
      };
    } else if (host.endsWith("indeed.com")) {
      site = {
        roleTitle: firstText(['[data-testid="jobsearch-JobInfoHeader-title"]', "h1.jobsearch-JobInfoHeader-title"]).replace(/\s*- job post$/i, ""),
        company: firstText(['[data-testid="inlineHeader-companyName"]', '[data-company-name="true"]']),
        location: firstText(['[data-testid="inlineHeader-companyLocation"]', '[data-testid="job-location"]']),
        description: firstText(["#jobDescriptionText"]),
      };
    } else if (host.endsWith("greenhouse.io")) {
      site = {
        roleTitle: firstText(["h1.app-title", ".job__title h1", ".job-title", "h1"]),
        company: firstText([".company-name"]).replace(/^at\s+/i, ""),
        location: firstText([".location", ".job__location"]),
        description: firstText(["#content", ".job__description", ".job-post"]),
      };
    } else if (host.endsWith("lever.co")) {
      site = {
        roleTitle: firstText([".posting-headline h2"]),
        location: firstText([".posting-categories .location", ".sort-by-location"]),
        description: firstText(['[data-qa="job-description"]', ".section-wrapper.page-full-width"]),
      };
    } else if (host.endsWith("myworkdayjobs.com")) {
      site = {
        roleTitle: firstText(['[data-automation-id="jobPostingHeader"]']),
        location: firstText(['[data-automation-id="locations"] dd']),
        description: firstText(['[data-automation-id="jobPostingDescription"]']),
        company: workdayCompany(),
      };
    } else {
      site = { roleTitle: firstText(["h1"]) };
    }
    const og = document.querySelector('meta[property="og:site_name"]')?.getAttribute("content") ?? "";
    const titled = fromTitle(document.title);
    return {
      url: location.href,
      roleTitle: ld.roleTitle || site.roleTitle || titled.roleTitle || "",
      company: ld.company || site.company || titled.company || clean(og),
      location: ld.location || site.location || "",
      description: (ld.description || site.description || "").slice(0, 60000),
    };
  }

  // ---------------------------------------------------------------------------
  // 3. Filling the form
  // ---------------------------------------------------------------------------

  function visible(el) {
    if (el.disabled || el.readOnly) return false;
    // Libraries hide a real input behind their own widget (react-select's
    // "required" shadow input, for one). Those are not fields a person sees.
    if (el.getAttribute("aria-hidden") === "true" || el.tabIndex < 0) return false;
    const style = getComputedStyle(el);
    if (style.display === "none" || style.visibility === "hidden" || Number(style.opacity) === 0) return false;
    const box = el.getBoundingClientRect();
    return box.width > 0 && box.height > 0;
  }

  const CONTAINERS =
    '.field, .application-question, .form-group, .form-field, [data-automation-id^="formField"], [class*="question"], [class*="Field"], li, fieldset';

  /** The question a control answers, as a person would read it. */
  function labelFor(el) {
    const ids = el.getAttribute("aria-labelledby");
    if (ids) {
      const text = clean(ids.split(/\s+/).map((id) => document.getElementById(id)?.textContent ?? "").join(" "));
      if (text) return text;
    }
    if (el.type !== "radio" && el.type !== "checkbox" && el.labels?.length) {
      const text = clean(el.labels[0].textContent);
      if (text) return text;
    }
    const aria = clean(el.getAttribute("aria-label"));
    if (aria) return aria;
    const container = el.closest(CONTAINERS);
    if (container) {
      const heading = container.querySelector("legend, label, .application-label, [class*='label'], [class*='Label']");
      const text = clean(heading?.textContent);
      if (text && !(el.type === "radio" && heading?.contains(el))) return text;
    }
    return clean(el.getAttribute("placeholder")) || clean(el.name);
  }

  /** Everything that might name what a field is for, lowercased: label, name, id, autocomplete. */
  function descriptor(el, label) {
    return [label, el.name, el.id, el.getAttribute("autocomplete"), el.getAttribute("data-automation-id")]
      .filter(Boolean)
      .join(" ")
      .toLowerCase()
      .replace(/[_\-[\]]+/g, " ");
  }

  const AUTOCOMPLETE = {
    "given-name": "firstName",
    "family-name": "lastName",
    name: "fullName",
    email: "email",
    tel: "phone",
    "tel-national": "phone",
    organization: "currentCompany",
    "organization-title": "currentTitle",
    "address-level2": "location",
  };

  /**
   * Profile fields by what their label says. Order matters: the specific
   * before the general, so "LinkedIn profile URL" is LinkedIn and not a website.
   */
  const PROFILE_RULES = [
    ["firstName", /\b(first|given|preferred first)\s*name\b|\bfname\b|\bfirstname\b/],
    ["lastName", /\b(last|family|sur)\s*name\b|\bsurname\b|\blname\b|\blastname\b/],
    ["email", /\be ?mail\b/],
    ["phone", /\b(phone|mobile|cell|telephone)\b/, /\b(type|country|code|extension|ext)\b/],
    ["linkedin", /\blinked ?in\b/],
    ["github", /\bgit ?hub\b/],
    ["twitter", /\btwitter\b/],
    ["website", /\b(website|portfolio|personal (site|url|link))\b/],
    ["currentCompany", /\bcurrent (company|employer)\b|\bpresent employer\b/],
    ["currentTitle", /\bcurrent (job )?(title|role|position)\b/],
    ["location", /\b(current )?location\b|\bcity\b|\bwhere are you (based|located)\b/, /\b(relocat|willing|prefer|office)\w*/],
    ["fullName", /^(full |legal |your )?name\b|\bfull ?name\b/, /\b(company|employer|school|university|reference|manager|recruiter|refer\w*|emergency)\b/],
  ];

  function profileKey(el, label) {
    const auto = (el.getAttribute("autocomplete") ?? "").toLowerCase().split(/\s+/).pop();
    if (auto && AUTOCOMPLETE[auto]) return AUTOCOMPLETE[auto];
    // A contact field is labelled in a few words. A long label is a question —
    // "restrictions with your current employer", "sponsorship in your current
    // location" — and belongs to the answers bank, not to the profile.
    if (label.split(/\s+/).length > 7) return null;
    const text = descriptor(el, label);
    for (const [key, pattern, unless] of PROFILE_RULES) {
      if (pattern.test(text) && !(unless && unless.test(text))) return key;
    }
    return null;
  }

  function setValue(el, value) {
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
    el.focus({ preventScroll: true });
    if (setter) setter.call(el, value);
    else el.value = value;
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
    el.dispatchEvent(new Event("blur", { bubbles: true }));
    mark(el);
  }

  function mark(el) {
    el.dataset.hiredFilled = "1";
    el.style.outline = "2px solid #5b7cfa";
    el.style.outlineOffset = "1px";
  }

  /**
   * The fallback for a dropdown that only answers a real pointer or keyboard
   * (Greenhouse's newer boards check for that, and a page script cannot fake
   * it): the answer is written under the field for the person to pick, and the
   * field is outlined. Nothing is chosen for them.
   */
  function suggest(input, answer) {
    const box = input.closest('[class*="control"]')?.parentElement ?? input.closest(CONTAINERS) ?? input.parentElement;
    if (!box || box.querySelector(":scope > .hired-suggestion")) return;
    const note = document.createElement("div");
    note.className = "hired-suggestion";
    note.textContent = `Hired: ${answer.length > 120 ? `${answer.slice(0, 117)}…` : answer}`;
    note.style.cssText = "font:12px/1.4 system-ui,sans-serif;color:#3730a3;background:#eef2ff;border-radius:6px;padding:3px 8px;margin-top:4px;display:inline-block;";
    box.append(note);
    mark(box.querySelector('[class*="control"]') ?? input);
  }

  const norm = (value) => clean(value).toLowerCase().replace(/[^a-z0-9 ]/g, "");

  /** An option that says what the answer says: equal, or one starts with the other ("Yes" and "Yes, I am authorized"). */
  function optionMatches(optionText, answer) {
    const option = norm(optionText);
    const wanted = norm(answer);
    if (!option || !wanted) return false;
    if (option === wanted) return true;
    const firstWord = (text) => text.split(" ")[0];
    if (["yes", "no"].includes(firstWord(wanted))) return firstWord(option) === firstWord(wanted);
    return option.startsWith(wanted) || wanted.startsWith(option);
  }

  /**
   * A searchable dropdown (react-select on Greenhouse, Workday's prompts):
   * type the answer, wait for the options it offers, and pick the one that
   * says the same thing. If none does, the typing is undone and the field is
   * left as it was. Picking an option is not submitting anything.
   */
  async function fillCombobox(input, answer) {
    const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    const listOf = () => {
      const id = input.getAttribute("aria-controls") || input.getAttribute("aria-owns");
      return id ? document.getElementById(id) : null;
    };
    const pickFrom = (list) =>
      list
        ? [...list.querySelectorAll('[role="option"]')].find((option) => optionMatches(option.textContent, answer))
        : null;
    const close = () => {
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", keyCode: 27, bubbles: true }));
      input.blur();
    };

    // Open it the way a pointer does; most of these open on mousedown.
    // Focus first and let the page notice: react-select, for one, only opens
    // on a mousedown once it has registered the focus.
    input.focus({ preventScroll: true });
    await wait(60);
    input.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true, button: 0, view: window }));
    let option = null;
    for (let waited = 0; waited < 500 && !option; waited += 100) {
      await wait(100);
      option = pickFrom(listOf());
    }
    // A long list may only offer the answer once it is typed.
    if (!option) {
      setValue(input, answer);
      delete input.dataset.hiredFilled;
      input.style.outline = "";
      for (let waited = 0; waited < 700 && !option; waited += 100) {
        await wait(100);
        option = pickFrom(listOf());
      }
    }
    if (!option) {
      if (input.value) setValue(input, "");
      delete input.dataset.hiredFilled;
      input.style.outline = "";
      close();
      return false;
    }
    for (const type of ["mousedown", "mouseup", "click"]) {
      option.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, view: window }));
    }
    await wait(50);
    input.blur();
    const box = input.closest('[class*="control"]') ?? input.closest(CONTAINERS) ?? input;
    mark(box);
    return true;
  }

  const TEXT_TYPES = new Set(["", "text", "email", "tel", "url", "search", "number"]);

  function controls() {
    const out = [];
    const radios = new Map();
    for (const el of document.querySelectorAll("input, textarea, select")) {
      if (el.closest("#hired-panel-host")) continue;
      if (el instanceof HTMLInputElement) {
        const type = (el.getAttribute("type") ?? "").toLowerCase();
        if (type === "radio") {
          if (!visible(el) && !visible(el.closest("label") ?? el)) continue;
          const key = el.name || labelFor(el);
          if (!radios.has(key)) radios.set(key, []);
          radios.get(key).push(el);
          continue;
        }
        if (!TEXT_TYPES.has(type) || !visible(el)) continue;
        out.push({ kind: "text", el });
      } else if (el instanceof HTMLTextAreaElement) {
        if (visible(el)) out.push({ kind: "text", el });
      } else if (el instanceof HTMLSelectElement) {
        if (visible(el)) out.push({ kind: "select", el });
      }
    }
    for (const group of radios.values()) out.push({ kind: "radio", el: group[0], group });
    return out;
  }

  function radioLabel(el) {
    if (el.labels?.length) return clean(el.labels[0].textContent);
    return clean(el.closest("label")?.textContent ?? el.nextElementSibling?.textContent ?? el.value);
  }

  async function fillHere() {
    const found = controls();
    if (found.length === 0) return { filled: 0, fromAnswers: 0, suggested: 0, skipped: 0 };

    const profileReply = await call("profile");
    const profile = profileReply?.ok ? profileReply.profile : {};
    let filled = 0;
    let fromAnswers = 0;
    let suggested = 0;
    let skipped = 0;
    const questions = [];

    for (const item of found) {
      const label = labelFor(item.el);
      item.label = label;
      if (item.kind === "text") {
        if (item.el.value.trim()) {
          skipped += 1;
          continue;
        }
        const key = profileKey(item.el, label);
        if (key) {
          if (profile[key]) {
            setValue(item.el, profile[key]);
            filled += 1;
          }
          continue;
        }
      }
      if (item.kind === "select" && item.el.selectedIndex > 0) {
        skipped += 1;
        continue;
      }
      if (item.kind === "radio" && item.group.some((radio) => radio.checked)) {
        skipped += 1;
        continue;
      }
      if (label.length >= 3) questions.push(item);
    }

    if (questions.length) {
      const reply = await call("match", { questions: [...new Set(questions.map((item) => item.label))] });
      const byQuestion = new Map((reply?.matches ?? []).map((match) => [match.question, match]));
      const used = [];
      for (const item of questions) {
        const match = byQuestion.get(item.label.slice(0, 500));
        if (!match) continue;
        let done = false;
        if (item.kind === "text" && item.el.getAttribute("role") === "combobox") {
          done = await fillCombobox(item.el, match.answer);
          if (!done) {
            suggest(item.el, match.answer);
            suggested += 1;
            used.push(match.answerId);
          }
        } else if (item.kind === "text") {
          setValue(item.el, match.answer);
          done = true;
        } else if (item.kind === "select") {
          const option = [...item.el.options].find((opt, index) => index > 0 && optionMatches(opt.textContent, match.answer));
          if (option) {
            item.el.value = option.value;
            item.el.dispatchEvent(new Event("input", { bubbles: true }));
            item.el.dispatchEvent(new Event("change", { bubbles: true }));
            mark(item.el);
            done = true;
          }
        } else if (item.kind === "radio") {
          const radio = item.group.find((candidate) => optionMatches(radioLabel(candidate), match.answer));
          if (radio) {
            // A click, so the page's own handlers see the choice. Choosing a
            // radio button is not submitting anything.
            radio.click();
            mark(radio.closest("label") ?? radio);
            done = true;
          }
        }
        if (done) {
          filled += 1;
          fromAnswers += 1;
          used.push(match.answerId);
        }
      }
      if (used.length) call("used", { ids: used });
    }
    return { filled, fromAnswers, suggested, skipped };
  }

  api.runtime.onMessage.addListener((message) => {
    if (message?.type === "fill") {
      fillHere().then((result) => api.runtime.sendMessage({ type: "filled", result }));
    }
    if (isTop && message?.type === "filled") panel?.addFilled(message.result);
    if (isTop && message?.type === "open-panel") ensurePanel(true);
    return false;
  });

  if (!isTop) return;

  // ---------------------------------------------------------------------------
  // 2. The panel
  // ---------------------------------------------------------------------------

  let panel = null;

  const STYLE = `
    :host { all: initial; }
    .wrap { position: fixed; right: 16px; bottom: 16px; max-height: calc(100vh - 32px); overflow: auto; z-index: 2147483646; font: 13px/1.45 -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif; color: #111; }
    .pill { display: flex; align-items: center; gap: 6px; background: #111; color: #fff; border: 0; border-radius: 999px; padding: 7px 12px; cursor: pointer; font: inherit; font-weight: 600; box-shadow: 0 4px 16px rgba(0,0,0,.18); }
    .dot { width: 7px; height: 7px; border-radius: 50%; background: #5b7cfa; display: none; }
    .dot.on { display: inline-block; }
    .card { width: 300px; background: #fff; border: 1px solid #e4e4e7; border-radius: 12px; box-shadow: 0 8px 30px rgba(0,0,0,.16); padding: 12px 14px; display: none; }
    .card.open { display: block; }
    .head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px; }
    .title { font-weight: 600; }
    .x { background: none; border: 0; cursor: pointer; color: #71717a; font-size: 16px; line-height: 1; }
    .job { color: #52525b; margin-bottom: 8px; }
    .badge { display: block; background: #eef2ff; color: #3730a3; border-radius: 8px; padding: 6px 8px; margin: 6px 0; text-decoration: none; }
    .badge.people { background: #ecfdf5; color: #065f46; }
    .row { display: flex; gap: 6px; margin-top: 10px; }
    button.act { flex: 1; border: 1px solid #d4d4d8; background: #fff; border-radius: 8px; padding: 7px 8px; cursor: pointer; font: inherit; font-weight: 500; color: #111; }
    button.act.primary { background: #111; color: #fff; border-color: #111; }
    button.act:disabled { opacity: .5; cursor: default; }
    .note { color: #52525b; margin-top: 8px; }
    .note a { color: #3730a3; }
    @media (prefers-color-scheme: dark) {
      .card { background: #18181b; border-color: #27272a; color: #f4f4f5; }
      .job, .note { color: #a1a1aa; }
      button.act { background: #18181b; color: #f4f4f5; border-color: #3f3f46; }
      button.act.primary { background: #f4f4f5; color: #111; }
      .badge { background: #1e1b4b; color: #c7d2fe; } .badge.people { background: #052e16; color: #a7f3d0; }
      .note a { color: #a5b4fc; }
    }
  `;

  function el(tag, attrs = {}, children = []) {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(attrs)) {
      if (key === "text") node.textContent = value;
      else if (key.startsWith("on")) node.addEventListener(key.slice(2), value);
      else node.setAttribute(key, value);
    }
    for (const child of children) node.append(child);
    return node;
  }

  function ensurePanel(open = false) {
    if (!panel) panel = buildPanel();
    if (open) panel.open();
    return panel;
  }

  function buildPanel() {
    const hostEl = el("div", { id: "hired-panel-host" });
    const root = hostEl.attachShadow({ mode: "closed" });
    root.append(el("style", { text: STYLE }));
    const dot = el("span", { class: "dot" });
    const card = el("div", { class: "card", role: "dialog", "aria-label": "Hired" });
    const pill = el("button", { class: "pill", title: "Hired", onclick: () => toggle() }, [dot, document.createTextNode("Hired")]);
    const wrap = el("div", { class: "wrap" }, [card, pill]);
    root.append(wrap);
    document.documentElement.append(hostEl);

    const job = el("div", { class: "job" });
    const badges = el("div");
    const note = el("div", { class: "note" });
    const save = el("button", { class: "act primary", text: "Save to Hired", onclick: () => doSave() });
    const fill = el("button", { class: "act", text: "Fill this form", onclick: () => doFill() });
    card.append(
      el("div", { class: "head" }, [
        el("span", { class: "title", text: "Hired" }),
        el("button", { class: "x", "aria-label": "Close", text: "×", onclick: () => toggle(false) }),
      ]),
      job,
      badges,
      el("div", { class: "row" }, [save, fill]),
      note,
    );

    let tally = null;
    let autoOpened = false;
    let tallyTimer = null;

    function toggle(force) {
      const next = force ?? !card.classList.contains("open");
      card.classList.toggle("open", next);
      pill.style.display = next ? "none" : "";
    }

    function setNote(text, link) {
      note.replaceChildren(document.createTextNode(text));
      if (link) note.append(" ", el("a", { href: link.href, target: "_blank", rel: "noreferrer", text: link.text }));
    }

    async function refresh(keepNote = false) {
      const posting = readPosting();
      job.textContent = posting.roleTitle && posting.company ? `${posting.roleTitle} at ${posting.company}` : posting.roleTitle || "This page";
      badges.replaceChildren();
      dot.classList.remove("on");
      const status = await call("status", { url: posting.url, company: posting.company });
      if (!status?.ok) {
        if (status?.setup) {
          setNote(status.message);
          note.append(" ", el("a", { href: "#", text: "Open options", onclick: (event) => { event.preventDefault(); api.runtime.sendMessage({ type: "open-options" }); } }));
        } else if (status?.message) setNote(status.message);
        return;
      }
      if (!keepNote) setNote("");
      const here = status.posting?.[0];
      save.disabled = Boolean(here);
      save.textContent = here ? "On your board" : "Save to Hired";
      if (here) {
        badges.append(el("a", { class: "badge", href: here.href, target: "_blank", rel: "noreferrer", text: `Already on your board · ${stageName(here.stage)}` }));
      }
      if (status.company?.length) {
        const n = status.company.length;
        badges.append(el("a", { class: "badge", href: status.company[0].href, target: "_blank", rel: "noreferrer", text: `${n} other role${n === 1 ? "" : "s"} here on your board` }));
      }
      if (status.people?.length) {
        const names = status.people.slice(0, 3).map((p) => (p.title ? `${p.name} (${p.title})` : p.name)).join(", ");
        const rest = (status.peopleTotal ?? status.people.length) - Math.min(3, status.people.length);
        const more = rest > 0 ? ` and ${rest} more` : "";
        const warm = status.people[0].warmth === "warm" ? "You know" : "You're connected to";
        const first = status.people.find((p) => p.href)?.href;
        badges.append(el(first ? "a" : "div", { class: "badge people", ...(first ? { href: first, target: "_blank", rel: "noreferrer" } : {}), text: `${warm} ${names}${more}` }));
      }
      if (here || status.company?.length || status.people?.length) {
        dot.classList.add("on");
        // Open by itself once per page, so "you already applied" is seen
        // without anyone having to ask.
        if (!autoOpened) {
          autoOpened = true;
          toggle(true);
        }
      }
    }

    async function doSave() {
      save.disabled = true;
      const posting = readPosting();
      const result = await call("capture", posting);
      if (result?.ok) {
        save.textContent = "On your board";
        setNote(result.message ?? "Saved.", result.href ? { href: result.href, text: "Open it" } : null);
        refresh(true);
      } else {
        save.disabled = false;
        setNote(result?.message ?? "That didn't save.");
      }
    }

    function doFill() {
      tally = { filled: 0, fromAnswers: 0, suggested: 0, skipped: 0 };
      setNote("Filling…");
      api.runtime.sendMessage({ type: "fill-tab" });
      clearTimeout(tallyTimer);
      tallyTimer = setTimeout(showTally, 2500);
    }

    function addFilled(result) {
      if (!tally || !result) return;
      tally.filled += result.filled ?? 0;
      tally.fromAnswers += result.fromAnswers ?? 0;
      tally.suggested += result.suggested ?? 0;
      tally.skipped += result.skipped ?? 0;
      showTally();
    }

    function showTally() {
      if (!tally) return;
      if (tally.filled === 0 && tally.suggested === 0) {
        setNote("Nothing here to fill from Hired. Fields that already had something in them were left alone.");
        return;
      }
      const parts = [];
      if (tally.filled) {
        const answers = tally.fromAnswers ? `, ${tally.fromAnswers} from your answers` : "";
        parts.push(`Filled ${tally.filled} field${tally.filled === 1 ? "" : "s"}${answers}.`);
      }
      if (tally.suggested) {
        parts.push(`${tally.suggested} dropdown${tally.suggested === 1 ? "" : "s"} won't take a pick from an extension, so your answer is written under ${tally.suggested === 1 ? "it" : "each"} to choose.`);
      }
      parts.push("Everything is outlined in blue. Read it over, then submit it yourself.");
      setNote(parts.join(" "));
    }

    let lastUrl = location.href;
    // Job boards are single-page apps: the job changes without a page load.
    setInterval(() => {
      // Pages that render the whole document (Remix, Next) can throw away
      // anything they did not render when they hydrate. Put the panel back.
      if (!hostEl.isConnected) document.documentElement.append(hostEl);
      if (location.href !== lastUrl) {
        lastUrl = location.href;
        refresh();
      }
    }, 1000);
    refresh();

    return { open: () => toggle(true), addFilled };
  }

  function stageName(stage) {
    return String(stage ?? "").toLowerCase().replace(/^\w/, (c) => c.toUpperCase());
  }

  // On the boards in the manifest, the pill appears by itself. Elsewhere it
  // waits for the toolbar button.
  const BOARDS = /(^|\.)(linkedin\.com|indeed\.com|greenhouse\.io|lever\.co|ashbyhq\.com|myworkdayjobs\.com)$/;
  if (BOARDS.test(host)) {
    // LinkedIn's feed and Indeed's home page are not postings; wait for one.
    const onPosting = () => host !== "linkedin.com" || /\/jobs\/(view|search|collections)/.test(location.pathname);
    if (onPosting()) ensurePanel(false);
    else {
      const timer = setInterval(() => {
        if (onPosting()) {
          clearInterval(timer);
          ensurePanel(false);
        }
      }, 1500);
    }
  }
})();
