/**
 * The free tools on hired.tools: a resume checker, a keyword matcher and a
 * follow-up writer.
 *
 * The first two send the pasted text to the app's /api/free/<tool>, which
 * checks it with the same rules the app uses and keeps nothing. The third runs
 * entirely here: a follow-up email is a template plus the facts you type, and
 * shipping those facts to a server to fill in blanks would be a privacy cost
 * for no gain.
 *
 * Every result ends by pointing at the app, because each of these is one
 * moment of something Hired does continuously.
 */
(function () {
  "use strict";

  var API = "https://app.hired.tools/api/free/";

  function el(tag, attrs, text) {
    var node = document.createElement(tag);
    if (attrs) for (var k in attrs) node.setAttribute(k, attrs[k]);
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function say(out, message, bad) {
    out.innerHTML = "";
    out.appendChild(el("p", bad ? { class: "bad" } : null, message));
  }

  function post(tool, body) {
    return fetch(API + tool, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }).then(function (response) {
      return response.json().then(function (json) {
        if (!response.ok) throw new Error(json.error || "That didn't work. Try again in a minute.");
        return json;
      });
    });
  }

  // A PDF goes as its own bytes, not JSON: base64 would add a third to the size
  // for nothing. The route checks the size and that it really is a PDF.
  function postPdf(file) {
    if (file.size > 3 * 1024 * 1024) return Promise.reject(new Error("That PDF is bigger than any resume needs to be (3 MB at most)."));
    return fetch(API + "resume-pdf", {
      method: "POST",
      headers: { "Content-Type": "application/pdf" },
      body: file,
    }).then(function (response) {
      return response.json().then(function (json) {
        if (!response.ok) throw new Error(json.error || "That didn't work. Try again in a minute.");
        return json;
      });
    });
  }

  function saveNote(out, text) {
    var box = el("div", { class: "tool-save" });
    box.appendChild(el("span", null, text + " "));
    var link = el("a", { href: "/#join" }, "Get Hired");
    box.appendChild(link);
    out.appendChild(box);
  }

  function wire(form, run) {
    var out = document.querySelector(form.getAttribute("data-out"));
    var button = form.querySelector("button[type=submit]");
    form.addEventListener("submit", function (event) {
      event.preventDefault();
      button.disabled = true;
      say(out, "Checking...");
      Promise.resolve()
        .then(function () { return run(form, out); })
        .catch(function (error) { say(out, error.message, true); })
        .then(function () { button.disabled = false; });
    });
  }

  var checker = document.querySelector("[data-tool=resume-check]");
  if (checker) {
    wire(checker, function (form, out) {
      var file = form.pdf && form.pdf.files && form.pdf.files[0];
      var request = file ? postPdf(file) : post("resume-check", { resume: form.resume.value });
      return request.then(function (result) {
        out.innerHTML = "";
        if (result.pdf) {
          out.appendChild(el("h2", null,
            result.pdf.layout === "one column" ? "It reads in order" :
            result.pdf.layout === "columns" ? "It comes out scrambled" : "A tracker sees a blank page"));
          out.appendChild(el("p", null, result.pdf.note));
          if (result.pdf.layout !== "one column") {
            saveNote(out, "Hired's resumes are one column, plain text in the PDF, and checked by reading the exported file back before you send it.");
            return;
          }
        }
        var read = result.read;
        out.appendChild(el("h2", null, "What a tracker reads"));
        var summary = read.roles.length
          ? read.roles.length + (read.roles.length === 1 ? " job" : " jobs") + " found" +
            (read.name ? " for " + read.name : "") + ", " + read.skills + " skills, " +
            read.education + (read.education === 1 ? " school." : " schools.")
          : "No jobs could be read at all. A tracker probably can't either: check for columns, tables or text in images.";
        out.appendChild(el("p", null, summary));
        if (read.roles.length) {
          var roles = el("ul");
          read.roles.forEach(function (role) {
            roles.appendChild(el("li", null,
              [role.title, role.company].filter(Boolean).join(" at ") +
              (role.dates ? " (" + role.dates + ")" : " (no dates read)") +
              ", " + role.bullets + (role.bullets === 1 ? " bullet" : " bullets")));
          });
          out.appendChild(roles);
        }
        if (result.unplaced.length) {
          out.appendChild(el("p", null, "Lines it couldn't place, which a tracker may drop:"));
          var lines = el("ul");
          result.unplaced.forEach(function (line) { lines.appendChild(el("li", null, line)); });
          out.appendChild(lines);
        }
        out.appendChild(el("h2", null, result.findings.length ? "What to fix" : "Nothing to fix"));
        if (result.findings.length) {
          var list = el("ul", { class: "findings" });
          result.findings.forEach(function (f) { list.appendChild(el("li", { class: f.severity }, f.message)); });
          out.appendChild(list);
        } else {
          out.appendChild(el("p", null, "No missing numbers, weak openers, tense slips or unexplained gaps."));
        }
        saveNote(out, "Hired keeps every job you've had in your own words and builds each resume from that record, with these checks running as you type.");
      });
    });
  }

  var matcher = document.querySelector("[data-tool=keywords]");
  if (matcher) {
    wire(matcher, function (form, out) {
      return post("keywords", { posting: form.posting.value, resume: form.resume.value }).then(function (result) {
        out.innerHTML = "";
        out.appendChild(el("h2", null, result.coverage + "% of the posting's main terms are on your resume"));
        out.appendChild(el("p", null, "Most repeated first. Green ones are on your resume as written; grey ones aren't. Only add a missing term if it's true of you."));
        var list = el("ul", { class: "terms" });
        result.terms.forEach(function (t) {
          list.appendChild(el("li", { class: t.inResume ? "hit" : "miss", title: "Appears " + t.count + "x in the posting" }, t.term));
        });
        out.appendChild(list);
        saveNote(out, "Hired runs this against everything you've ever done, not just one page, and tells you which missing terms you have evidence for.");
      });
    });
  }

  var writer = document.querySelector("[data-tool=follow-up]");
  if (writer) {
    wire(writer, function (form, out) {
      var v = function (name) { return (form[name].value || "").trim(); };
      var name = v("name") || "there";
      var role = v("role") || "the role";
      var company = v("company");
      var when = v("when") || "recently";
      var topic = v("topic");
      var kind = form.kind.value;
      var at = company ? " at " + company : "";
      var lines;
      if (kind === "after-interview") {
        lines = [
          "Subject: Thank you, " + role + at,
          "",
          "Hi " + name + ",",
          "",
          "Thank you for the conversation " + when + " about the " + role + " role" + at + ".",
          topic ? "I've kept thinking about " + topic + ", and it made me more sure this is work I'd do well." : "It made me more sure this is work I'd do well.",
          "",
          "If anything would help you decide, I'm glad to send it.",
          "",
          "Best,",
        ];
      } else if (kind === "no-reply") {
        lines = [
          "Subject: Following up on " + role + at,
          "",
          "Hi " + name + ",",
          "",
          "I applied for the " + role + " role" + at + " " + when + " and wanted to check where things stand.",
          topic ? "I'm still very interested, particularly in " + topic + "." : "I'm still very interested.",
          "",
          "Is there anything else you need from me?",
          "",
          "Thanks,",
        ];
      } else {
        lines = [
          "Subject: Checking in on " + role + at,
          "",
          "Hi " + name + ",",
          "",
          "Thanks again for " + (when === "recently" ? "your time recently" : "your time " + when) + ". I wanted to check in on the timeline for the " + role + " role" + at + ".",
          topic ? "Since we spoke, " + topic + "." : "",
          "",
          "I'm happy to work around your schedule if there's a next step.",
          "",
          "Best,",
        ].filter(function (line, i, all) { return line !== "" || all[i - 1] !== ""; });
      }
      out.innerHTML = "";
      out.appendChild(el("h2", null, "Your draft"));
      out.appendChild(el("pre", { class: "draft" }, lines.join("\n")));
      out.appendChild(el("p", null, "Edit it before you send it. It should sound like you, not like a template."));
      saveNote(out, "Hired tells you when each follow-up is due, drafts it from what actually happened, and keeps the thread with the application.");
    });
  }
})();
