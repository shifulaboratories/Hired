/**
 * The rules that decide what reaches a document, pinned.
 *
 *   npm run check
 *
 * Plain node:test over the modules that have no imports worth mocking — Node
 * strips their types itself, so there is no build, no runner and no
 * dependency here. Needs Node 22.18 or later for that (package.json engines
 * says so).
 *
 * Every case is a bug that was real once, or the rule that stops one. When a
 * rule here changes on purpose, change the case in the same commit; when a
 * case fails and the rule was not meant to change, the change is the bug.
 *
 * What this cannot see: a CALLER that skips a correct rule. That needs a
 * database, and lives in tools/probe.mjs.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import {
  appendToBackground,
  parseBackground,
  resumeEvidence,
  sectionKind,
} from "../src/lib/background.ts";
import { POLICY_FLOOR, KEYWORD_POLICIES, policyInstruction, readPolicy } from "../src/lib/keyword-policy.ts";
import { STALE_AFTER, hasGoneQuiet } from "../src/lib/quiet.ts";
import { parseAmount } from "../src/lib/money.ts";
import { assertPublicUrl, blockedAddress } from "../src/lib/safe-fetch.ts";
import { parseResumeDocStrict, parseResumeDoc } from "../src/lib/resume-schema.ts";
import { attachmentDisposition, displayUrl, documentTitle } from "../src/lib/print-names.ts";
import { bragText, classifyPaste, pastedUrl } from "../src/lib/paste-kind.ts";
import { nextStep, readinessScore, readinessSummary } from "../src/lib/next-step.ts";
import { lintResume, monthIndex, roleTimeline } from "../src/lib/resume-lint.ts";
import { roleCompleteness } from "../src/lib/role-health.ts";
import { latestMilestone } from "../src/lib/milestones.ts";
import { nameFromLinkedInSlug, parseContactPaste } from "../src/lib/contact-parse.ts";
import { nextStepFor } from "../src/lib/mcp/next-steps.ts";
import { detectFormat, guessMapping, mapRows, parseCsv, stageFrom } from "../src/lib/csv-import.ts";
import { buildIcs, icsEscape, icsFold } from "../src/lib/ics.ts";
import { median, parseSalary, titleFamily } from "../src/lib/salary.ts";
import { locationMatch, matchesPlan, scoreRole, titleMatch } from "../src/lib/feed-score.ts";
import { matchKeywords, rankedTerms } from "../src/lib/posting-terms.ts";
import { wrappedHeadline, wrappedRows, wrappedSvg } from "../src/lib/wrapped-card.ts";
import { networkKey, rankPaths, warmthOf } from "../src/lib/network.ts";
import { NINETY_DAY_PLAN, addDays, dayNumber, isOneOnOne, phaseOf, startDay } from "../src/lib/career.ts";
import { recordOnPage } from "../src/lib/assistant/page-context.ts";
import { bestAnswer, jobUrlKey, questionSimilarity } from "../src/lib/answer-match.ts";
import { lintEval } from "./eval-lint.mjs";
import { ICON_SVG, SERVER_ICONS } from "../src/lib/mcp/icon.ts";
import { readFileSync } from "node:fs";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { onlyReachableNearby, relaySource } from "../src/lib/mcp/desktop-bundle.ts";
import { readSignInHash, signInLink } from "../src/lib/sign-in-link.ts";

// --- Background sections ---------------------------------------------------

test("an indented marker under a bullet ends at the next bullet", () => {
  const text = [
    "- Ran distribution for the label",
    "  FRAMING RULE: say engineered, never got him hired",
    "- Shipped the release calendar",
    "- Grew the list to 4,000",
  ].join("\n");
  const evidence = resumeEvidence(text);
  assert.match(evidence, /release calendar/);
  assert.match(evidence, /4,000/);
  assert.doesNotMatch(evidence, /FRAMING RULE/);
});

test("OPEN SOURCE is a phrase, not an open question", () => {
  const evidence = resumeEvidence("- Maintained an OPEN SOURCE plugin with 300 stars");
  assert.match(evidence, /300 stars/);
});

test("a reserved heading is matched by kind, whatever it is called", () => {
  assert.equal(sectionKind("Naming rule (resolved 2026-08-17)"), "rules");
  assert.equal(sectionKind("Caveats"), "caveats");
  assert.equal(sectionKind("Open questions"), "open");
  assert.equal(sectionKind("What I did"), "evidence");
});

test("appending under Rules joins the rules section that is already there", () => {
  const doc = "- Did a thing\n\n## Naming rule (resolved 2026-08-17)\n- Say label, not company\n";
  const next = appendToBackground(doc, "- Never say intern", "Rules");
  assert.equal((next.match(/^## /gm) ?? []).length, 1, "no second rules heading");
  assert.match(next, /Never say intern/);
});

test("appending with no heading is evidence, never inside a trailing reserved section", () => {
  const doc = "- Did a thing\n\n## Caveats\n- Tenure is short\n";
  const next = appendToBackground(doc, "- Led the migration");
  const caveats = parseBackground(next).filter((section) => section.kind === "caveats");
  assert.ok(caveats.every((section) => !section.body.includes("Led the migration")));
  assert.match(resumeEvidence(next), /Led the migration/);
});

test("appending splices; it does not rewrite what was there", () => {
  const doc = "Intro line   with  odd   spacing\n\n- First\n";
  const next = appendToBackground(doc, "- Second");
  assert.ok(next.startsWith(doc.trimEnd()), "the original text survives byte for byte");
});

// --- Keyword policy --------------------------------------------------------

test("every keyword policy carries the no-fabrication floor", () => {
  for (const policy of KEYWORD_POLICIES) assert.ok(policyInstruction(policy).includes(POLICY_FLOOR), policy);
});

test("an unknown keyword policy reads as the default", () => {
  assert.equal(readPolicy("nonsense"), "MATCH");
  assert.equal(readPolicy(null), "MATCH");
});

// --- Quiet -----------------------------------------------------------------

test("a wishlist row and a closed row are never quiet", () => {
  const terminal = ["ACCEPTED", "LOST"];
  assert.equal(hasGoneQuiet("WISHLIST", 400, terminal), false);
  assert.equal(hasGoneQuiet("LOST", 400, terminal), false);
  assert.equal(hasGoneQuiet("APPLIED", STALE_AFTER.APPLIED ?? 21, terminal), true);
});

// --- Money -----------------------------------------------------------------

test("offer amounts: the shapes people send, and the two that are refused", () => {
  assert.equal(parseAmount("215k", "Base"), 215000);
  assert.equal(parseAmount("$215,000", "Base"), 215000);
  assert.equal(parseAmount(215000, "Base"), 215000);
  assert.equal(parseAmount("", "Base"), undefined);
  assert.throws(() => parseAmount("€215.000", "Base"), /ambiguous/);
  assert.throws(() => parseAmount("$", "Base"), /not a number/);
});

// --- Outbound fetch guard --------------------------------------------------

test("addresses inside a network are blocked, public ones are not", () => {
  for (const inside of ["127.0.0.1", "10.1.2.3", "172.20.0.1", "192.168.1.1", "169.254.169.254", "100.64.0.1", "::1", "fd00::1", "::ffff:127.0.0.1"]) {
    assert.equal(blockedAddress(inside), true, inside);
  }
  for (const outside of ["8.8.8.8", "140.82.112.3", "2606:4700::1111"]) assert.equal(blockedAddress(outside), false, outside);
});

test("names that only resolve inside a network are refused before any lookup", () => {
  for (const url of ["http://localhost/x", "http://db:5432/", "https://169.254.169.254/", "https://[::1]/", "https://svc.internal/", "https://printer.local/"]) {
    assert.throws(() => assertPublicUrl(url), /inside a network/, url);
  }
  assert.throws(() => assertPublicUrl("http://example.com/cv.pdf", { httpsOnly: true }), /https/);
  assert.equal(assertPublicUrl("boards.greenhouse.io/acme").hostname, "boards.greenhouse.io");
});

// --- The resume document ---------------------------------------------------

test("a malformed resume is refused with the field, never saved as a blank one", () => {
  const bad = { sections: [{ kind: "experience", experience: [{ company: "Acme", isCurrent: "true" }] }] };
  assert.throws(() => parseResumeDocStrict(bad), /sections\[0\]\.experience\[0\]\.isCurrent/);
  assert.throws(() => parseResumeDocStrict({ sections: [{ kind: "nonsense" }] }), /sections\[0\]\.kind/);
});

test("a null in a resume means empty, not an error", () => {
  const doc = parseResumeDocStrict({
    header: { name: "Sam", phone: null },
    sections: [{ kind: "experience", experience: [{ company: "Acme", endDate: null, bullets: ["Led it", null] }] }],
  });
  assert.equal(doc.header.phone, "");
  assert.equal(doc.sections[0].experience[0].endDate, "");
  assert.deepEqual(doc.sections[0].experience[0].bullets, ["Led it"]);
});

test("reading a damaged stored row still opens, as an empty document", () => {
  assert.equal(parseResumeDoc({ sections: "nope" }).sections.length > 0, true);
});

test("a printed document is named for the person, never the private filing name", () => {
  assert.equal(documentTitle("Alex Rivera", "resume", "v10 — Stripe: PM"), "Alex Rivera Resume");
  assert.equal(documentTitle("Alex Rivera", "Cover letter", "Stripe draft"), "Alex Rivera Cover Letter");
  assert.equal(documentTitle("  ", "resume", "Master"), "Master");
  const header = attachmentDisposition("José Núñez Resume", "resume");
  assert.match(header, /filename="Jose-Nunez-Resume\.pdf"/);
  assert.match(header, /filename\*=UTF-8''Jos%C3%A9-N%C3%BA%C3%B1ez-Resume\.pdf/);
});

test("a link prints without its scheme, www. or trailing slash", () => {
  assert.equal(displayUrl("https://www.linkedin.com/in/alex/"), "linkedin.com/in/alex");
  assert.equal(displayUrl("http://alex.dev"), "alex.dev");
  assert.equal(displayUrl("github.com/alex"), "github.com/alex");
});

// --- The paste box on Today ----------------------------------------------

test("a bare link is a link, and a link inside a sentence is not", () => {
  assert.equal(classifyPaste("  https://boards.greenhouse.io/acme/jobs/123  "), "link");
  assert.equal(pastedUrl("https://jobs.lever.co/acme/1"), "https://jobs.lever.co/acme/1");
  assert.notEqual(classifyPaste("Applied to https://jobs.lever.co/acme/1 today"), "link");
  assert.equal(pastedUrl("see https://x.com"), null);
});

test("a posting is told from a resume by the words each cannot avoid", () => {
  const posting = [
    "About the role",
    "We're looking for a product designer to join the payments team.",
    "What you'll do",
    "- Own the checkout flow end to end",
    "- Work with engineering and research",
    "Requirements",
    "- 5+ years of product design experience",
    "- A portfolio that shows shipped work",
    "Benefits",
    "- Health, dental, 401k",
  ].join("\n");
  assert.equal(classifyPaste(posting), "posting");

  const resume = [
    "Dana Whitfield",
    "dana@example.com",
    "Experience",
    "Operations Lead, Northbeam Freight   Jan 2021 - Present",
    "- Cut carrier onboarding from 9 days to 3",
    "Analyst, Meridian Logistics   2017 - 2020",
    "- Built the weekly capacity report",
    "Education",
    "BA Economics, State University   2013 - 2017",
  ].join("\n");
  assert.equal(classifyPaste(resume), "resume");
});

test("an email with a greeting and a sign-off is an email; a first-person win is a brag", () => {
  assert.equal(
    classifyPaste("Hi Dana,\n\nThanks for applying. Could you do a call Thursday?\n\nBest,\nSam"),
    "email",
  );
  assert.equal(classifyPaste("Subject: Next steps\nFrom: sam@acme.com\nLet's talk"), "email");
  assert.equal(classifyPaste("I shipped the new onboarding flow and cut drop-off by 18%"), "brag");
  assert.equal(classifyPaste("Today I closed the Acme renewal"), "brag");
  assert.equal(classifyPaste("Win: got the team to weekly releases"), "brag");
  assert.equal(bragText("Win: got the team to weekly releases"), "got the team to weekly releases");
  // A line about the search is not a win, even in the first person.
  assert.equal(classifyPaste("I applied to Stripe yesterday"), "log");
  assert.equal(classifyPaste("Recruiter called about Stripe, wants a system design round"), "log");
});

// --- Next step and readiness ---------------------------------------------

test("an applied card that is due asks for a follow-up; a quiet one offers ghosted", () => {
  const now = new Date("2026-12-14T12:00:00Z");
  const due = nextStep({
    stage: "APPLIED",
    appliedAt: "2026-12-05T12:00:00Z",
    nextFollowUpAt: "2026-12-12T12:00:00Z",
    quietDays: 9,
    quiet: false,
    hasResume: true,
    now,
  });
  assert.equal(due?.action, "follow_up");
  assert.match(due?.text ?? "", /Applied 9 days ago/);

  const quiet = nextStep({ stage: "APPLIED", quietDays: 28, quiet: true, hasResume: true, now });
  assert.equal(quiet?.action, "ghosted");

  const waiting = nextStep({
    stage: "APPLIED",
    nextFollowUpAt: "2026-12-20T12:00:00Z",
    quietDays: 2,
    quiet: false,
    hasResume: true,
    now,
  });
  assert.equal(waiting?.action, null);
  assert.equal(nextStep({ stage: "LOST", quietDays: 0, quiet: false, hasResume: false }), null);
  assert.equal(nextStep({ stage: "WISHLIST", quietDays: 0, quiet: false, hasResume: true })?.action, "apply");
});

test("readiness counts four habits and names the missing ones", () => {
  const r = { tailored: true, letter: false, referral: false, followUp: true };
  assert.equal(readinessScore(r), 2);
  assert.equal(readinessSummary(r), "2 of 4. Still to do: letter written, referral asked");
  assert.equal(readinessSummary({ tailored: true, letter: true, referral: true, followUp: true }), "Ready: all four done");
});

// --- Resume lint ---------------------------------------------------------

test("resume dates parse the spellings people actually type", () => {
  assert.equal(monthIndex("2021-03"), 2021 * 12 + 3);
  assert.equal(monthIndex("03/2021"), 2021 * 12 + 3);
  assert.equal(monthIndex("Mar 2021"), 2021 * 12 + 3);
  assert.equal(monthIndex("September 2021"), 2021 * 12 + 9);
  assert.equal(monthIndex("2021"), 2021 * 12 + 1);
  assert.equal(monthIndex("2021", true), 2021 * 12 + 12);
  assert.equal(monthIndex("Present"), null);
});

test("lint flags weak openers, missing numbers, tense drift and gaps, and nothing on a clean resume", () => {
  const doc = {
    sections: [
      { id: "s1", kind: "summary", text: Array(90).fill("word").join(" ") },
      {
        id: "s2",
        kind: "experience",
        experience: [
          {
            id: "a",
            title: "Lead",
            company: "Northbeam",
            startDate: "2023-01",
            endDate: "",
            isCurrent: true,
            bullets: ["Cut onboarding from 9 days to 3", "Hired 4 analysts"],
          },
          {
            id: "b",
            title: "Analyst",
            company: "Meridian",
            startDate: "2019-01",
            endDate: "2021-06",
            bullets: ["Responsible for the weekly report", "Manages the carrier list"],
          },
        ],
      },
    ],
  };
  const rules = lintResume(doc, { pages: 3, now: new Date("2026-12-14") }).map((f) => f.rule).sort();
  assert.deepEqual(rules, ["date-gap", "long-summary", "no-numbers", "page-overflow", "tense-drift", "weak-opener"]);

  const clean = {
    sections: [
      {
        id: "s2",
        kind: "experience",
        experience: [
          { id: "a", title: "Lead", company: "Northbeam", startDate: "2021-07", isCurrent: true, bullets: ["Cut onboarding from 9 days to 3", "Led a team of 6"] },
          { id: "b", title: "Analyst", company: "Meridian", startDate: "2019-01", endDate: "2021-06", bullets: ["Built the weekly report for 40 carriers", "Marketing ops for two launches"] },
        ],
      },
    ],
  };
  assert.deepEqual(lintResume(clean, { pages: 1, now: new Date("2026-12-14") }), []);
});

test("overlapping jobs are not a gap, and a hidden section is not linted", () => {
  const doc = {
    sections: [
      {
        id: "s",
        kind: "experience",
        experience: [
          { id: "a", startDate: "2015-01", endDate: "2022-12", bullets: [] },
          { id: "b", startDate: "2018-01", endDate: "2019-01", bullets: [] },
          { id: "c", startDate: "2023-03", endDate: "2024-01", bullets: [] },
        ],
      },
      { id: "h", kind: "summary", visible: false, text: Array(200).fill("w").join(" ") },
    ],
  };
  assert.deepEqual(lintResume(doc), []);
});

// --- A contact from a paste ------------------------------------------------

test("a LinkedIn link becomes a profile URL and a name to confirm", () => {
  const parsed = parseContactPaste("https://www.linkedin.com/in/dana-whitfield-4b2a19/");
  assert.equal(parsed.name, "Dana Whitfield");
  assert.equal(parsed.linkedin, "https://www.linkedin.com/in/dana-whitfield-4b2a19");
  assert.equal(nameFromLinkedInSlug("sam_o-neill"), "Sam O Neill");
});

test("a signature gives a name, title, company, email and phone", () => {
  const parsed = parseContactPaste(
    [
      "Thanks for your time today, talk soon.",
      "",
      "Best,",
      "Sam Ortiz",
      "Senior Technical Recruiter | Northbeam Freight",
      "sam.ortiz@northbeam.com",
      "+1 (415) 555-0134",
      "linkedin.com/in/samortiz",
    ].join("\n"),
  );
  assert.equal(parsed.name, "Sam Ortiz");
  assert.equal(parsed.title, "Senior Technical Recruiter");
  assert.equal(parsed.company, "Northbeam Freight");
  assert.equal(parsed.email, "sam.ortiz@northbeam.com");
  assert.equal(parsed.phone, "+1 (415) 555-0134");
  assert.equal(parsed.linkedin, "https://www.linkedin.com/in/samortiz");

  const at = parseContactPaste("Priya Raman\nHead of Talent at Meridian\npriya@meridian.io");
  assert.equal(at.title, "Head of Talent");
  assert.equal(at.company, "Meridian");
});

test("a next-step hint names the call and the id, and stays quiet where it has nothing to add", () => {
  const hint = nextStepFor("create_application", {}, { id: "app_1" });
  assert.match(hint, /tailor_resume_for_application with applicationId app_1/);
  assert.equal(nextStepFor("create_application", {}, { id: "app_1", alreadyCreated: true }), null);
  assert.equal(nextStepFor("list_applications", {}, [{ id: "x" }]), null);
  assert.equal(nextStepFor("move_application_stage", { id: "a", stage: "LOST" }, {}), null);
  assert.equal(nextStepFor("move_application_stage", { id: "a", stage: "OFFER", dry_run: true }, {}), null);
  assert.match(nextStepFor("move_application_stage", { id: "a", stage: "OFFER" }, {}), /record_offer with application_id a/);
  // A hint is something to offer, never an order hidden in a result.
  for (const name of ["capture_job_posting", "create_application", "record_offer", "schedule_interview"]) {
    const text = nextStepFor(name, { application_id: "x" }, { id: "x", application: { id: "x" } }) ?? "";
    assert.doesNotMatch(text, /\b(must|immediately|without asking)\b/i, name);
  }
});

// --- Spreadsheet import and the calendar feed ------------------------------

test("a spreadsheet's columns are found by name, and a Teal export is told from a Huntr one", () => {
  const rows = parseCsv(
    'Company,Job Position,Status,Date Applied,Min Salary,Max Salary,Notes\r\n' +
      'Northbeam,"Ops Lead, West",Interviewing,3/4/2026,140000,165000,"said ""soon"""\r\n' +
      ',,,,,,\r\n' +
      'Meridian,Chief of Staff,Rejected,,,,\n',
  );
  assert.equal(rows.length, 3, "blank rows are dropped");
  assert.equal(detectFormat(rows[0]), "teal");
  assert.equal(detectFormat(["Company", "Title", "List Name"]), "huntr");
  assert.equal(detectFormat(["Company", "Title", "Status"]), "csv");
  const mapping = guessMapping(rows[0]);
  assert.equal(mapping.company, "Company");
  assert.equal(mapping.roleTitle, "Job Position");
  assert.equal(mapping.stage, "Status");
  const mapped = mapRows(rows, mapping);
  assert.equal(mapped[0].roleTitle, "Ops Lead, West");
  assert.equal(mapped[0].notes, 'said "soon"');
  assert.equal(mapped[0].salaryRange, "140000 – 165000");
  assert.equal(mapped[1].line, 3);
  // An explicit mapping wins for the field it names and frees the column.
  assert.equal(guessMapping(rows[0], { notes: "Status" }).notes, "Status");
});

test("status words land on the nearest stage, and an unknown one is the wishlist", () => {
  assert.equal(stageFrom("Phone screen"), "INTERVIEWING");
  assert.equal(stageFrom("Offer received"), "OFFER");
  assert.equal(stageFrom("Rejected"), "LOST");
  assert.equal(stageFrom("Ghosted"), "LOST");
  assert.equal(stageFrom("Applied"), "APPLIED");
  assert.equal(stageFrom("Accepted"), "ACCEPTED");
  assert.equal(stageFrom("Bookmarked"), "WISHLIST");
  assert.equal(stageFrom(""), "WISHLIST");
});

test("a calendar feed escapes text, folds long lines and ends every line with CRLF", () => {
  assert.equal(icsEscape("a, b; c\\d\ne"), "a\\, b\u005c; c\\\\d\\ne");
  const long = "SUMMARY:" + "x".repeat(200);
  const folded = icsFold(long);
  assert.ok(folded.split("\r\n").every((line) => new TextEncoder().encode(line).length <= 75));
  assert.equal(folded.replace(/\r\n /g, ""), long);
  const doc = buildIcs(
    "Job search",
    [
      { uid: "a@x", start: new Date("2026-12-15T17:00:00Z"), allDay: false, durationMinutes: 45, summary: "Interview, round 2" },
      { uid: "b@x", start: new Date("2026-12-16T12:00:00Z"), allDay: true, summary: "Follow up" },
    ],
    new Date("2026-12-14T00:00:00Z"),
  );
  assert.ok(doc.endsWith("\r\n"));
  assert.doesNotMatch(doc.replace(/\r\n/g, ""), /\n/);
  assert.match(doc, /DTSTART:20261215T170000Z\r\nDTEND:20261215T174500Z/);
  assert.match(doc, /DTSTART;VALUE=DATE:20261216\r\nDTEND;VALUE=DATE:20261217/);
  assert.match(doc, /SUMMARY:Interview\\, round 2/);
});


// ---------------------------------------------------------------------------
// The wrapped card and the free keyword matcher
// ---------------------------------------------------------------------------

test("wrapped: names no company unless asked, and drops a rate with too little behind it", () => {
  const base = {
    year: 2026, applied: 3, interviewed: 1, rounds: 2, offers: 0, responseRate: null,
    companies: 3, busiestMonth: "March", acceptedAt: "", accepted: false,
  };
  assert.equal(wrappedRows(base).some((row) => row.label === "got an interview"), false);
  assert.equal(wrappedHeadline(base), "1 company wanted to talk.");
  assert.equal(wrappedHeadline({ ...base, accepted: true }), "Signed an offer.");
  assert.equal(wrappedHeadline({ ...base, accepted: true, acceptedAt: "Acme" }), "Signed with Acme.");
  const svg = wrappedSvg({ ...base, applied: 40, responseRate: 15, accepted: true, acceptedAt: "A&B <Co>" });
  assert.match(svg, /15%/);
  assert.match(svg, /A&amp;B &lt;Co&gt;/);
  assert.doesNotMatch(svg, /<Co>/);
});

test("keywords: most repeated first, a repeated pair replaces its words, matched by exact token", () => {
  const posting = [
    "We use machine learning daily. Machine learning experience in Python.",
    "Python and Kubernetes. Python services.",
  ].join("\n");
  const terms = matchKeywords(posting, "Built Python services on Kubernetes.");
  const names = terms.map((t) => t.term);
  assert.equal(names[0], "python");
  assert.ok(names.includes("machine learning"));
  assert.ok(!names.includes("machine"));
  assert.equal(terms.find((t) => t.term === "kubernetes").inResume, true);
  assert.equal(terms.find((t) => t.term === "machine learning").inResume, false);
});

// ---------------------------------------------------------------------------
// ATS read-back: what came back out of the PDF, against what was written.
// ---------------------------------------------------------------------------
import { readBack, foldText } from "../src/lib/resume-readback.ts";

const readbackDoc = parseResumeDoc({
  header: { name: "Ada Lovelace", email: "ada@example.com", phone: "+1 415 555 0100" },
  sections: [
    {
      kind: "experience",
      heading: "Experience",
      experience: [
        { company: "Stripe", title: "Staff Engineer", startDate: "Jan 2021", endDate: "Present" },
        { company: "Acme", title: "Engineer", startDate: "2018", endDate: "2020" },
      ],
    },
    { kind: "education", heading: "Education", education: [{ school: "MIT" }] },
    { kind: "skills", heading: "Skills", skills: [{ name: "", skills: ["Go", "Postgres", "Kubernetes"] }] },
    { kind: "projects", heading: "Projects", visible: false, projects: [{ name: "Hidden thing" }] },
  ],
});

const readbackParsed = {
  draft: {
    profile: { fullName: "Ada Lovelace", email: "ada@example.com", phone: "+1 415 555 0100" },
    roles: [
      { company: "Stripe", title: "Staff Engineer", startDate: "2021-01" },
      { company: "Acme", title: "Engineer", startDate: "2018" },
    ],
    education: [{ school: "MIT" }],
    skillGroups: [{ name: "Skills", skills: ["Go", "Postgres", "Kubernetes"] }],
  },
  warnings: [],
  unparsed: [],
};
const readbackText =
  "Ada Lovelace\nada@example.com · +1 415 555 0100\nExperience\nStaff Engineer — Stripe Jan 2021 – Present\nEngineer — Acme 2018 – 2020\nEducation\nMIT\nSkills\nGo, Postgres, Kubernetes";

test("read-back: a document that came back whole is clean", () => {
  const report = readBack(readbackDoc, readbackText, readbackParsed);
  assert.equal(report.clean, true);
  assert.equal(report.issues.length, 0);
  assert.equal(report.score, 100);
});

test("read-back: a job missing from the PDF's text is DROPPED, with where it was", () => {
  const text = readbackText.replace("Engineer — Acme 2018 – 2020\n", "");
  const parsed = { ...readbackParsed, draft: { ...readbackParsed.draft, roles: readbackParsed.draft.roles.slice(0, 1) } };
  const report = readBack(readbackDoc, text, parsed);
  assert.equal(report.clean, false);
  const issue = report.issues.find((i) => i.where === "Experience › Acme");
  assert.equal(issue?.kind, "DROPPED");
});

test("read-back: swapped title and company is a MISREAD, not a drop", () => {
  const parsed = {
    ...readbackParsed,
    draft: {
      ...readbackParsed.draft,
      roles: [{ company: "Staff Engineer", title: "Stripe", startDate: "2021-01" }, readbackParsed.draft.roles[1]],
    },
  };
  const report = readBack(readbackDoc, readbackText, parsed);
  assert.equal(report.clean, true, "nothing dropped");
  const issue = report.issues.find((i) => i.where === "Experience › Stripe");
  assert.equal(issue?.kind, "MISREAD");
  assert.match(issue.message, /title/);
});

test("read-back: a start year read wrong is a MISREAD", () => {
  const parsed = {
    ...readbackParsed,
    draft: { ...readbackParsed.draft, roles: [{ company: "Stripe", title: "Staff Engineer", startDate: "2012" }, readbackParsed.draft.roles[1]] },
  };
  const report = readBack(readbackDoc, readbackText, parsed);
  assert.ok(report.issues.some((i) => i.kind === "MISREAD" && /start date/.test(i.message)));
});

test("read-back: hidden sections are not checked, and skills missing from the text drop", () => {
  const text = readbackText.replace("Go, Postgres, Kubernetes", "Go");
  const report = readBack(readbackDoc, text, readbackParsed);
  assert.ok(!report.issues.some((i) => /Hidden thing/.test(i.where)));
  const skills = report.issues.find((i) => i.where === "Skills" && i.kind === "DROPPED");
  assert.match(skills.message, /Postgres, Kubernetes/);
});

test("read-back: an email the PDF hid behind a link is DROPPED; a two-column page fails whole", () => {
  const text = readbackText.replace("ada@example.com", "Email me");
  const parsed = { ...readbackParsed, draft: { ...readbackParsed.draft, profile: { fullName: "Ada Lovelace" } } };
  const report = readBack(readbackDoc, text, parsed);
  assert.equal(report.issues.find((i) => i.where === "Header › email")?.kind, "DROPPED");

  const columns = readBack(readbackDoc, "", null, "columns");
  assert.equal(columns.clean, false);
  assert.equal(columns.layout, "columns");
  assert.match(columns.note, /one-column/);
});

test("read-back: folding ignores case, accents and dash styles", () => {
  assert.equal(foldText("Zürich — Café"), foldText("zurich - cafe"));
});

// ---------------------------------------------------------------------------
// One-page fitting: tighten in a fixed order, and stop at a readable floor.
// ---------------------------------------------------------------------------
import { nextTighterStyle, TIGHTEST } from "../src/lib/resume-tighten.ts";

test("tighten: margin first, then leading, then type, and never past the floor", () => {
  let style = { fontSize: 11, lineHeight: 1.3, pageMargin: 56 };
  const seen = [];
  for (let step = nextTighterStyle(style); step; step = nextTighterStyle(style)) {
    seen.push(step);
    style = step;
    assert.ok(seen.length < 30, "terminates");
  }
  assert.equal(seen[0].pageMargin, 48, "margin moves first");
  assert.equal(seen[0].fontSize, 11);
  assert.deepEqual(style, TIGHTEST);
  assert.equal(nextTighterStyle(TIGHTEST), null);
});

test("tighten: a page already tighter than a floor is left alone on that axis", () => {
  const step = nextTighterStyle({ fontSize: 8, lineHeight: 1.1, pageMargin: 24 });
  assert.equal(step, null);
});

test("a company key drops case, punctuation and a legal suffix, and nothing else", () => {
  assert.equal(networkKey("Acme, Inc."), "acme");
  assert.equal(networkKey("ACME"), "acme");
  assert.equal(networkKey("The Acme Corporation"), "acme");
  assert.equal(networkKey("Procter & Gamble Co."), "procter and gamble");
  assert.equal(networkKey("Nestlé S.A."), "nestle s a");
  // Different employers stay different: only a trailing legal suffix goes.
  assert.notEqual(networkKey("Acme Health"), networkKey("Acme"));
  // A name that is only a suffix is not emptied into a match on everything.
  assert.equal(networkKey("Co"), "co");
  assert.equal(networkKey("  "), "");
});

test("a LinkedIn connection is never warm, and a referrer always is", () => {
  assert.equal(warmthOf({ kind: "connection" }).warmth, "cold");
  assert.equal(warmthOf({ kind: "contact", referred: true, quietDays: 400 }).warmth, "warm");
  assert.equal(warmthOf({ kind: "contact", tags: ["Ex-colleague"] }).warmth, "warm");
  assert.equal(warmthOf({ kind: "contact", quietDays: 30 }).warmth, "warm");
  assert.equal(warmthOf({ kind: "contact", quietDays: 200 }).warmth, "known");
  assert.equal(warmthOf({ kind: "contact", quietDays: null }).warmth, "known");
  const ranked = rankPaths([
    { name: "C", warmth: "cold", quietDays: null },
    { name: "B", warmth: "known", quietDays: 100 },
    { name: "A2", warmth: "warm", quietDays: 40 },
    { name: "A1", warmth: "warm", quietDays: 3 },
  ]);
  assert.deepEqual(ranked.map((row) => row.name), ["A1", "A2", "B", "C"]);
});

test("career mode counts the first day as day 1 and reads typed start dates", () => {
  assert.equal(dayNumber("2026-12-01", "2026-12-01"), 1);
  assert.equal(dayNumber("2026-12-01", "2026-12-31"), 31);
  assert.equal(phaseOf(1), "first-30");
  assert.equal(phaseOf(30), "first-30");
  assert.equal(phaseOf(31), "first-60");
  assert.equal(phaseOf(90), "first-90");
  assert.equal(phaseOf(91), "settled");
  assert.equal(phaseOf(null), "settled");
  assert.equal(startDay("2026-11"), "2026-11-01");
  assert.equal(startDay("2026-11-03"), "2026-11-03");
  assert.equal(startDay("Nov 2026"), "2026-11-01");
  assert.equal(startDay("September 2025"), "2025-09-01");
  assert.equal(startDay("Present"), null);
  assert.equal(startDay(""), null);
  assert.equal(addDays("2026-12-30", 3), "2027-01-02");
  // Titles are the plan's identity, so two steps sharing one would collapse.
  assert.equal(new Set(NINETY_DAY_PLAN.map((item) => item.title)).size, NINETY_DAY_PLAN.length);
  assert.ok(NINETY_DAY_PLAN.every((item) => item.onDay >= 1 && item.onDay <= 90));
  assert.ok(isOneOnOne(["Work", " 1:1 "]));
  assert.ok(!isOneOnOne(["1-1 prep"]));
});

test("the assistant knows which record a page is about, and nothing else", () => {
  assert.deepEqual(recordOnPage("/applications/clx123abc"), { kind: "application", id: "clx123abc" });
  assert.deepEqual(recordOnPage("/applications/clx123abc/interview"), { kind: "interview-day", id: "clx123abc" });
  assert.deepEqual(recordOnPage("/crm/companies/cmp456def?tab=people"), { kind: "company", id: "cmp456def" });
  assert.deepEqual(recordOnPage("/me/role789xyz"), { kind: "role", id: "role789xyz" });
  assert.equal(recordOnPage("/applications"), null);
  assert.equal(recordOnPage("/settings"), null);
  assert.equal(recordOnPage("/applications/../../etc"), null);
});

// --- Salary ranges -----------------------------------------------------------

test("a k on the second number of a range carries back to the first", () => {
  const parsed = parseSalary("$120-150k");
  assert.equal(parsed.annualMin, 120_000);
  assert.equal(parsed.annualMax, 150_000);
  assert.equal(parsed.currency, "USD");
});

test("the Lever feed's own format parses, currency first", () => {
  const parsed = parseSalary("USD 120000–150000 / per-year-salary");
  assert.deepEqual([parsed.min, parsed.max, parsed.currency, parsed.period], [120000, 150000, "USD", "year"]);
});

test("pounds with thousands separators, and euros written the European way", () => {
  assert.equal(parseSalary("£45,000 - £55,000 a year").annualMax, 55_000);
  assert.equal(parseSalary("£45,000 - £55,000 a year").currency, "GBP");
  assert.equal(parseSalary("€60.000 – €75.000").annualMin, 60_000);
});

test("an hourly rate is annualized at 2,080 hours, and a bare small number is hourly", () => {
  assert.equal(parseSalary("$55/hr").annualMin, 55 * 2080);
  assert.equal(parseSalary("$50 - $70").period, "hour");
});

test("text with no pay in it is not a salary", () => {
  assert.equal(parseSalary(""), null);
  assert.equal(parseSalary("Competitive"), null);
  assert.equal(parseSalary("3 days a week in the office"), null);
});

test("no currency on the page means none, never an assumed dollar", () => {
  assert.equal(parseSalary("120,000 - 140,000").currency, "");
});

test("a title family drops levels and suffixes but keeps seniority", () => {
  assert.equal(titleFamily("Senior Software Engineer II - Payments"), "senior software engineer");
  assert.equal(titleFamily("Front-end Engineer"), "front end engineer");
  assert.notEqual(titleFamily("Staff Engineer"), titleFamily("Senior Engineer"));
});

test("median of an even list is the mean of the middle two", () => {
  assert.equal(median([1, 3, 5, 7]), 4);
  assert.equal(median([]), null);
});

// --- The jobs feed's score ----------------------------------------------------

const PLAN = {
  titles: ["product manager"],
  locations: ["remote"],
  companies: ["Acme"],
  salaryFloor: 150_000,
  salaryCurrency: "USD",
};

test("every word of a wanted title, in any order, is an exact match", () => {
  assert.equal(titleMatch("Senior Product Manager, Growth", ["product manager"]).kind, "exact");
  assert.equal(titleMatch("Manager, Product", ["product manager"]).kind, "exact");
  assert.equal(titleMatch("Product Designer", ["product manager"]).kind, "partial");
  // Words, not substrings: "engineer" is not in "engineering".
  assert.equal(titleMatch("Engineering Manager", ["engineer"]).kind, "none");
});

test("abbreviations in a title are read as the words they stand for", () => {
  assert.equal(titleMatch("Sr. PM, Payments", ["senior product manager"]).kind, "exact");
});

test("remote in the plan matches a remote work mode as well as a remote location", () => {
  assert.equal(locationMatch("San Francisco", "Remote", ["remote"]), "remote");
  assert.equal(locationMatch("London", "On-site", ["remote"]), "");
});

test("a role enters the feed only on an exact title and a planned place", () => {
  assert.equal(matchesPlan({ title: "Product Manager", location: "Remote, US", workMode: "" }, PLAN), true);
  assert.equal(matchesPlan({ title: "Product Manager", location: "Berlin", workMode: "On-site" }, PLAN), false);
  assert.equal(matchesPlan({ title: "Product Designer", location: "Remote", workMode: "" }, PLAN), false);
  // A plan with no titles has no opinion; the watch's own filter decides.
  assert.equal(matchesPlan({ title: "Anything", location: "", workMode: "" }, { titles: [], locations: [] }), false);
});

test("a role that fits on every count scores at the top and says why", () => {
  const scored = scoreRole(
    {
      title: "Senior Product Manager",
      location: "Remote",
      workMode: "Remote",
      company: "Acme",
      salary: { annualMin: 160_000, annualMax: 190_000, currency: "USD" },
      terms: ["roadmap", "sql", "experimentation"],
    },
    PLAN,
    new Set(["roadmap", "sql", "experimentation"]),
  );
  assert.equal(scored.score, 100);
  assert.equal(scored.belowFloor, false);
  assert.ok(scored.reasons.some((reason) => reason.includes("target companies")));
});

test("pay under the floor is marked, not hidden, and costs only the pay points", () => {
  const scored = scoreRole(
    {
      title: "Product Manager",
      location: "Remote",
      workMode: "",
      company: "Other",
      salary: { annualMin: 90_000, annualMax: 120_000, currency: "USD" },
      terms: [],
    },
    PLAN,
    new Set(),
  );
  assert.equal(scored.belowFloor, true);
  // Title 35 + no description 20 + place 15 + pay 0.
  assert.equal(scored.score, 70);
});

test("a range in another currency is never compared with the floor", () => {
  const scored = scoreRole(
    {
      title: "Product Manager",
      location: "Remote",
      workMode: "",
      company: "",
      salary: { annualMin: 50_000, annualMax: 60_000, currency: "GBP" },
      terms: [],
    },
    PLAN,
    new Set(),
  );
  assert.equal(scored.belowFloor, false);
});

test("skills score the share of the posting's top terms that Me already uses", () => {
  const scored = scoreRole(
    { title: "Product Manager", location: "Remote", workMode: "", company: "", salary: null, terms: ["a1", "b2", "c3", "d4"] },
    PLAN,
    new Set(["a1", "b2"]),
  );
  assert.deepEqual(scored.onFile, ["a1", "b2"]);
  assert.deepEqual(scored.missing, ["c3", "d4"]);
  // 35 + 20 (half of 40) + 15 + 5 (no range to compare).
  assert.equal(scored.score, 75);
});

test("a posting's terms rank by how often it repeats them", () => {
  const ranked = rankedTerms("Kubernetes. We run Kubernetes. Kubernetes and Postgres.", 3);
  assert.equal(ranked[0], "kubernetes");
  assert.ok(ranked.includes("postgres"));
});

test("contraction tails and link furniture are not posting terms", () => {
  const ranked = rankedTerms("You'll own it. We're hiring. You'll ship. We're remote. See anthropic.com and www.example.com", 20);
  for (const junk of ["ll", "re", "com", "www"]) assert.ok(!ranked.includes(junk), `${junk} in ${ranked.join(", ")}`);
  assert.ok(ranked.includes("hiring"));
});
// --- The answers bank and the extension ---------------------------------------

const bank = [
  { id: "visa", question: "Will you now or in the future require visa sponsorship?", aliases: [] },
  { id: "auth", question: "Are you legally authorized to work in the United States?", aliases: [] },
  { id: "notice", question: "What is your notice period?", aliases: ["When can you start?"] },
  { id: "salary", question: "What are your salary expectations?", aliases: [] },
  { id: "portfolio", question: "Portfolio URL", aliases: [] },
];

test("a form's phrasing of a banked question finds its answer", () => {
  assert.equal(bestAnswer("Do you require sponsorship for employment visa status?", bank)?.id, "visa");
  assert.equal(bestAnswer("Are you authorised to work in the US?", bank)?.id, "auth");
  assert.equal(bestAnswer("Earliest start date / availability", bank)?.id, "notice");
  assert.equal(bestAnswer("Desired compensation expectations", bank)?.id, "salary");
  assert.equal(bestAnswer("Website or portfolio", bank)?.id, "portfolio");
});

test("a field the bank does not cover stays empty rather than guessed at", () => {
  for (const label of ["First name", "Email", "Company name", "Resume/CV", "LinkedIn Profile", "Gender", "Phone"]) {
    assert.equal(bestAnswer(label, bank), null, label);
  }
});

test("sponsorship and authorisation never answer each other", () => {
  assert.equal(bestAnswer("Will you require sponsorship?", bank)?.id, "visa");
  assert.equal(bestAnswer("Are you legally authorized to work?", bank)?.id, "auth");
  assert.ok(questionSimilarity("Will you require sponsorship?", "Are you legally authorized to work?") < 0.6);
});

test("a posting URL compares equal however it was reached", () => {
  assert.equal(
    jobUrlKey("https://www.linkedin.com/jobs/search/?currentJobId=4012345678&keywords=pm"),
    jobUrlKey("https://linkedin.com/jobs/view/4012345678/?trk=abc"),
  );
  assert.equal(
    jobUrlKey("https://www.indeed.com/jobs?q=pm&vjk=ABCDEF123"),
    jobUrlKey("https://indeed.com/viewjob?jk=abcdef123&from=serp"),
  );
  assert.equal(
    jobUrlKey("https://job-boards.greenhouse.io/acme/jobs/123?utm_source=x"),
    jobUrlKey("https://job-boards.greenhouse.io/acme/jobs/123/"),
  );
  assert.notEqual(jobUrlKey("https://acme.com/careers?gh_jid=1"), jobUrlKey("https://acme.com/careers?gh_jid=2"));
  assert.equal(jobUrlKey("javascript:alert(1)"), "");
});


// --- The tool-choice eval, without a model ---------------------------------

test("eval cases can pass, and no description names a tool that does not exist", () => {
  // list_webhooks told assistants to call create_webhook and update_webhook for
  // months after both were merged into set_webhook. eval-lint.mjs says why each
  // check exists; `node tools/eval-tool-choice.mjs --lint` prints the full report.
  assert.deepEqual(lintEval().errors, []);
});

test("the MCP server's icon is the app's icon, as a data URI", () => {
  assert.equal(ICON_SVG, readFileSync(new URL("../src/app/icon.svg", import.meta.url), "utf8"));
  assert.match(SERVER_ICONS[0].src, /^data:image\/svg\+xml;base64,/);
});

// --- Email: the way out of a digest, and the templates ----------------------

import { readUnsubscribeToken, unsubscribeToken } from "../src/lib/email-links.ts";
import { cookiesAreSecure, loopbackUrl } from "../src/lib/request-url.ts";
import {
  EMAIL_COPY,
  EMAIL_TEMPLATES,
  digestEmail,
  digestLine,
  inviteEmail,
  say,
} from "../src/lib/email-templates.ts";

test("an unsubscribe token reads back as who and which mail, and nothing else does", () => {
  const secret = "s3cret";
  const token = unsubscribeToken(secret, "cmabc123", "weekly");
  assert.deepEqual(readUnsubscribeToken(secret, token), { userId: "cmabc123", kind: "weekly" });
  // Another instance's secret, a swapped kind, a swapped account: all refused.
  assert.equal(readUnsubscribeToken("other", token), null);
  const [who, , sig] = token.split(".");
  assert.equal(readUnsubscribeToken(secret, `${who}.nudge.${sig}`), null);
  const other = Buffer.from("cmxyz789").toString("base64url");
  assert.equal(readUnsubscribeToken(secret, `${other}.weekly.${sig}`), null);
  // No secret yet means no link can be valid, not that every link is.
  assert.equal(readUnsubscribeToken("", token), null);
  assert.equal(readUnsubscribeToken(secret, "sample-preview-link"), null);
});

test("every digest says how to stop it, in the footer, the text part and the headers", () => {
  const mail = digestEmail({
    instanceName: "Hired",
    name: "Sam Lee",
    appUrl: "https://app.example",
    links: {
      unsubscribe: "https://app.example/unsubscribe/t",
      oneClick: "https://app.example/api/unsubscribe/t",
      preferences: "https://app.example/settings?tab=account",
    },
    content: { subject: "Your week", intro: "Quiet.", sections: [{ heading: "This week", lines: ["One"] }] },
  });
  assert.match(mail.html, /href="https:\/\/app\.example\/unsubscribe\/t"/);
  assert.match(mail.html, /href="https:\/\/app\.example\/settings\?tab=account"/);
  assert.match(mail.text, /https:\/\/app\.example\/unsubscribe\/t/);
  assert.equal(mail.headers?.["List-Unsubscribe"], "<https://app.example/api/unsubscribe/t>");
  assert.equal(mail.headers?.["List-Unsubscribe-Post"], "List-Unsubscribe=One-Click");

  // Without a public URL there are no links, and the footer says where the switch is.
  const bare = digestEmail({
    instanceName: "Hired",
    name: "",
    appUrl: "",
    content: { subject: "Your week", intro: "Quiet.", sections: [] },
  });
  assert.equal(bare.headers, undefined);
  assert.match(bare.text, /Settings → Account/);
});

test("a feed line's address becomes a link, and what the reader typed stays escaped", () => {
  assert.deepEqual(digestLine("PM at Acme. Fit 80/100. https://x.test/j?a=1&b=2"), {
    text: "PM at Acme. Fit 80/100.",
    url: "https://x.test/j?a=1&b=2",
  });
  assert.deepEqual(digestLine("No address here"), { text: "No address here", url: null });

  const mail = inviteEmail({
    instanceName: "<b>Inst</b>",
    inviterName: 'Eve "<script>"',
    acceptUrl: "https://app.example/invite/x",
    expiresInDays: 7,
  });
  assert.doesNotMatch(mail.html, /<script>|<b>Inst/);
  assert.match(mail.html, /&lt;b&gt;Inst/);
});

test("the samples send no unsubscribe header, and every copy key fills", () => {
  for (const template of EMAIL_TEMPLATES) {
    const mail = template.render({ instanceName: "Hired", publicUrl: "https://app.example" });
    assert.equal(mail.headers, undefined, template.key);
    assert.ok(mail.text.length > 0 && mail.html.startsWith("<!doctype html>"), template.key);
    assert.doesNotMatch(mail.html + mail.text, /\{\w+\}/, `${template.key} left a placeholder`);
  }
  assert.equal(say("invite.subject", { inviter: "A", instance: "B" }), "A invited you to B");
  assert.ok(Object.keys(EMAIL_COPY).length > 40);
});

// ---------------------------------------------------------------------------
// Me: role completeness and the timeline of gaps and overlaps
// ---------------------------------------------------------------------------

test("role completeness counts material, and names the next thing only the person has", () => {
  const empty = {
    startDate: "", endDate: "", isCurrent: false, startUnconfirmed: false, endUnconfirmed: false,
    summary: "", evidence: "", highlightCount: 0,
  };
  const bare = roleCompleteness(empty);
  assert.equal(bare.score, 10); // only "no guessed months" holds
  assert.match(bare.next, /started and ended/);

  const dated = roleCompleteness({ ...empty, startDate: "2021-03", isCurrent: true });
  assert.match(dated.next, /in your own words/);

  const words = "Ran the support team and rebuilt how tickets were routed. ".repeat(8);
  const noFigure = roleCompleteness({ ...empty, startDate: "2021-03", isCurrent: true, evidence: words });
  assert.match(noFigure.next, /Add a number/);
  const figure = roleCompleteness({ ...empty, startDate: "2021-03", isCurrent: true, evidence: words + "Cut response time by 40%." });
  assert.equal(figure.score, 15 + 25 + 15 + 10);

  const full = roleCompleteness({
    ...empty, startDate: "2019-01", endDate: "2022-06", summary: "Led operations for the EU.",
    evidence: (words + "A team of 12 people. ").repeat(4), highlightCount: 3,
  });
  assert.deepEqual(full, { score: 100, next: "" });
  assert.match(roleCompleteness({ ...empty, startDate: "2019", endDate: "2020", startUnconfirmed: true }).next, /./);
  // A year alone in the text is not a figure; a team size is.
  assert.equal(roleCompleteness({ ...empty, evidence: "Joined in 2019 and stayed." }).score, 10);
});

test("the timeline names the same gaps as the lint, and overlaps only between main jobs", () => {
  const now = new Date(Date.UTC(2026, 11, 15));
  const roles = [
    { id: "a", title: "Analyst", company: "Acme", startDate: "2015-01", endDate: "2017-12", employmentType: "Full-time" },
    { id: "b", title: "Lead", company: "Beta", startDate: "2019-01", endDate: "2021-06", employmentType: "Full-time" },
    { id: "c", title: "Head", company: "Gamma", startDate: "2021-03", isCurrent: true, employmentType: "Full-time" },
    { id: "d", title: "Advisor", company: "Delta", startDate: "2020-01", endDate: "2023-01", employmentType: "Advisory" },
    { id: "e", title: "Volunteer", company: "Epsilon", startDate: "", endDate: "" },
  ];
  const main = (role) => role.employmentType === "Full-time";
  const line = roleTimeline(roles, { now, main });
  assert.equal(line.gaps.length, 1);
  assert.equal(line.gaps[0].months, 12);
  assert.equal(line.gaps[0].afterId, "b");
  assert.equal(line.overlaps.length, 1);
  assert.deepEqual(line.overlaps[0].ids, ["b", "c"]);
  assert.equal(line.overlaps[0].months, 4);
  assert.deepEqual(line.undated.map((role) => role.id), ["e"]);
  assert.equal(line.to, 2026 * 12 + 12);

  // The lint reads the same walk: one gap, after Acme.
  const lint = lintResume(
    { sections: [{ id: "x", kind: "experience", experience: roles.slice(0, 3) }] },
    { now },
  ).filter((finding) => finding.rule === "date-gap");
  assert.equal(lint.length, 1);
  assert.match(lint[0].message, /About 12 months between Analyst at Acme and Lead at Beta/);

  // One month shared at a handover is not an overlap.
  const handover = roleTimeline(
    [
      { id: "p", startDate: "2020-01", endDate: "2021-01" },
      { id: "q", startDate: "2021-01", endDate: "2022-01" },
    ],
    { now },
  );
  assert.equal(handover.overlaps.length, 0);
  assert.deepEqual(roleTimeline([], { now }), { from: null, to: null, bars: [], gaps: [], overlaps: [], undated: [] });
});

test("milestones: only the latest, quiet, and never before the first application", () => {
  const none = { applied: 0, interviews: 0, offers: 0, accepted: false };
  assert.equal(latestMilestone(none), null);
  assert.equal(latestMilestone({ ...none, applied: 1 }).id, "applied-1");
  assert.equal(latestMilestone({ ...none, applied: 9 }).id, "applied-1");
  assert.equal(latestMilestone({ ...none, applied: 12, interviews: 1 }).id, "interview-1");
  // Many out and nothing back points at the resumes, not at the person.
  assert.match(latestMilestone({ ...none, applied: 27 }).text, /25 applications out and no interview yet/);
  assert.equal(latestMilestone({ ...none, applied: 30, interviews: 3 }), null);
  assert.equal(latestMilestone({ ...none, applied: 30, interviews: 12 }).id, "interview-10");
  assert.equal(latestMilestone({ ...none, applied: 30, interviews: 3, offers: 1 }).id, "offer-1");
  assert.equal(latestMilestone({ ...none, applied: 30, interviews: 3, offers: 2, accepted: true }).id, "accepted");
  for (const counts of [{ ...none, applied: 1 }, { ...none, applied: 60 }, { ...none, applied: 5, interviews: 1 }, { ...none, offers: 2 }]) {
    const note = latestMilestone(counts);
    assert.ok(!/!/.test(note.text), `an exclamation mark in: ${note.text}`);
  }
});

// ---------------------------------------------------------------------------
// The string catalogs (src/lib/i18n/catalog/). The type of each file already
// rejects a key missing from a language; what types cannot see is pinned here.
// ---------------------------------------------------------------------------
import { readdirSync, statSync } from "node:fs";
import { join as joinPath } from "node:path";

const CATALOG_DIR = new URL("../src/lib/i18n/catalog/", import.meta.url);
const catalogFiles = readdirSync(CATALOG_DIR).filter((name) => name.endsWith(".ts") && name !== "index.ts");
const catalogs = await Promise.all(
  catalogFiles.map(async (name) => ({ name, messages: (await import(new URL(name, CATALOG_DIR).href)).default })),
);
const placeholders = (text) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(",");

test("i18n: every catalog file is wired into the index", () => {
  const index = readFileSync(new URL("index.ts", CATALOG_DIR), "utf8");
  for (const { name } of catalogs) {
    const area = name.replace(/\.ts$/, "");
    assert.match(index, new RegExp(`import ${area} from "\\./${area}"`), `${name} is not imported in catalog/index.ts`);
    assert.match(index, new RegExp(`AREAS = \\[[^\\]]*\\b${area}\\b`), `${name} is not in AREAS`);
  }
});

test("i18n: no key is claimed by two areas, and none is empty", () => {
  const owner = new Map();
  for (const { name, messages } of catalogs) {
    for (const [lang, strings] of Object.entries(messages)) {
      for (const [key, text] of Object.entries(strings)) {
        assert.ok(typeof text === "string" && text.trim() !== "", `${name} ${lang} ${key} is empty`);
      }
    }
    for (const key of Object.keys(messages.en)) {
      assert.ok(!owner.has(key), `${key} is in both ${owner.get(key)} and ${name}`);
      owner.set(key, name);
    }
  }
});

test("i18n: every language fills the same {placeholders} as English", () => {
  for (const { name, messages } of catalogs) {
    for (const [key, english] of Object.entries(messages.en)) {
      for (const lang of ["es", "fr", "de"]) {
        assert.equal(placeholders(messages[lang][key]), placeholders(english), `${name} ${lang} ${key}: {placeholders} differ from English`);
      }
    }
  }
});

test("i18n: plural keys come in pairs, and every key is used somewhere", () => {
  // Read the source once; a key counts as used when its literal appears in it.
  // Plural forms count through their base ("x.one" through t.n("x", …)), so
  // a key built at run time from parts is invisible here — map each value to
  // a literal key in a typed object instead, which is greppable and checked.
  const sources = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir)) {
      const path = joinPath(dir, entry);
      if (statSync(path).isDirectory()) walk(path);
      else if (/\.(ts|tsx)$/.test(entry) && !path.includes(`i18n${"/"}catalog`)) sources.push(readFileSync(path, "utf8"));
    }
  };
  walk(new URL("../src/", import.meta.url).pathname);
  const all = sources.join("\n");
  for (const { name, messages } of catalogs) {
    for (const key of Object.keys(messages.en)) {
      const plural = key.match(/^(.*)\.(one|other)$/);
      if (plural) {
        const pair = `${plural[1]}.${plural[2] === "one" ? "other" : "one"}`;
        assert.ok(pair in messages.en, `${name} ${key} has no ${pair}`);
      }
      const used = all.includes(`"${key}"`) || (plural && all.includes(`"${plural[1]}"`));
      assert.ok(used, `${name} ${key} is never used — delete it, or spell the key as a literal where it is used`);
    }
  }
});

// ---------------------------------------------------------------------------
// A home server on plain http
// ---------------------------------------------------------------------------

test("a cookie is Secure only when the browser really came over https", () => {
  const over = (proto) => cookiesAreSecure(new Headers(proto ? { "x-forwarded-proto": proto } : {}));
  // http://192.168.1.20:3000 from the next room: a Secure cookie is thrown away.
  assert.equal(over("http"), false);
  assert.equal(over("https"), true);
  assert.equal(over("https,http"), true);
  assert.equal(over("http, https"), false);
});

test("the PDF renderer reaches the app over loopback, whatever address the person used", () => {
  const before = process.env.PORT;
  try {
    delete process.env.PORT;
    assert.equal(loopbackUrl("http://localhost:3001/print/abc"), "http://127.0.0.1:3000/print/abc");
    process.env.PORT = "8080";
    assert.equal(
      loopbackUrl("https://hired.example.com/print/letter/abc?x=1"),
      "http://127.0.0.1:8080/print/letter/abc?x=1",
    );
  } finally {
    if (before === undefined) delete process.env.PORT;
    else process.env.PORT = before;
  }
});

test("the first sign-in link carries both halves back, and nothing else reads as one", () => {
  const link = signInLink("https://hired.example.com/", "me+x@example.com", "quartz-meadow-7391");
  assert.equal(new URL(link).search, "", "the password must stay after the #");
  assert.deepEqual(readSignInHash(new URL(link).hash), { email: "me+x@example.com", password: "quartz-meadow-7391" });
  for (const hash of ["", "#", "#signin:", "#signin:a", "#signin:%E0%A4%A:b", "#connections"]) {
    assert.equal(readSignInHash(hash), null, hash);
  }
});

test("a copy that only answers at home is told apart from a public one", () => {
  for (const url of ["http://localhost:3000/x", "http://mac-mini.local:3000", "http://192.168.1.20:3000", "https://localhost"]) {
    assert.equal(onlyReachableNearby(url), true, url);
  }
  for (const url of ["https://hired.example.com", "https://hired-production.up.railway.app/api/mcp/x", "nonsense"]) {
    assert.equal(onlyReachableNearby(url), false, url);
  }
});

test("the Claude bundle relays requests, keeps quiet on notifications, and explains a dead server", async () => {
  const seen = [];
  const server = createServer((request, response) => {
    let body = "";
    request.on("data", (chunk) => (body += chunk));
    request.on("end", () => {
      const message = JSON.parse(body);
      seen.push({ message, version: request.headers["mcp-protocol-version"] });
      if (message.id === undefined) return response.writeHead(202).end();
      response.end(JSON.stringify({ jsonrpc: "2.0", id: message.id, result: { protocolVersion: "2025-06-18" } }));
    });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const child = spawn(process.execPath, ["-e", relaySource(`http://127.0.0.1:${server.address().port}/api/mcp/t`)]);
  const lines = [];
  let wake = () => {};
  child.stdout.on("data", (chunk) => {
    lines.push(...String(chunk).trim().split("\n").map((line) => JSON.parse(line)));
    wake();
  });
  const ask = async (message) => {
    const answered = new Promise((resolve) => (wake = resolve));
    child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`);
    await answered;
    return lines.at(-1);
  };
  try {
    assert.equal((await ask({ id: 1, method: "initialize", params: {} })).id, 1);
    child.stdin.write('{"jsonrpc":"2.0","method":"notifications/initialized"}\n');
    assert.equal((await ask({ id: 2, method: "tools/list" })).id, 2);
    assert.equal(lines.length, 2, "a notification must not be answered");
    assert.equal(seen.find((entry) => entry.message.id === 2).version, "2025-06-18");
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    assert.match((await ask({ id: 3, method: "tools/list" })).error.message, /isn't answering/);
  } finally {
    child.kill();
    server.close();
  }
});
