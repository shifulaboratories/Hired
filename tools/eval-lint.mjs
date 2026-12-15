/**
 * The tool-choice eval's free half: everything about the cases and the
 * descriptions that can be checked without asking a model.
 *
 *   node tools/eval-tool-choice.mjs --lint      # the report, with the lexical table
 *   npm run check                               # the errors, as one test
 *
 * eval-tool-choice.mjs needs an API key to score anything, and build sessions
 * have never had one, so for most of this project's life the eval has been a
 * file nobody ran. A large share of what goes wrong with it does not need a
 * model to see, though: a case that names a tool which was renamed, a case
 * that expects and avoids the same tool and so can never pass, a prompt that
 * contains the tool's own name and so tests nothing, a description that tells
 * the assistant to call a tool that does not exist. Those are checked here, and
 * the errors fail `npm run check`.
 *
 * The one thing printed that is NOT a check is the lexical table: for each
 * case, where its expected tool ranks among all tools by plain word overlap
 * with the prompt. A model routes on far more than shared words, so a low rank
 * is not a failure. It is a cheap before-and-after for a description edit —
 * a case that drops from 2nd to 40th after a rewrite is worth paying to score —
 * and the cases where an `avoid` tool outranks every expected one are the ones
 * to run first when a key is available.
 */

import { tools, promptEntries } from "./tool-source.mjs";
import { CASES, NO_TOOL_CASES } from "./eval-cases.mjs";

/**
 * Claude Code cuts tool descriptions at 2KB and says so in its docs. Past that,
 * the end of a description — often the "read first, then write back whole"
 * sentence — is simply gone on that client.
 */
export const DESCRIPTION_LIMIT = 2048;

const TOOL_NAMES = new Set(tools.map((tool) => tool.name));
const WORKFLOW_NAMES = new Set(promptEntries.map((prompt) => prompt.name));
const CALLABLE = new Set([...TOOL_NAMES, ...WORKFLOW_NAMES]);

/** Every argument name anywhere in a schema, at any depth. */
function argumentNames() {
  const names = new Set();
  const walk = (schema) => {
    if (!schema || typeof schema !== "object") return;
    for (const [key, value] of Object.entries(schema.properties ?? {})) {
      names.add(key);
      walk(value);
    }
    if (schema.items) walk(schema.items);
  };
  for (const tool of tools) walk(tool.schema);
  for (const prompt of promptEntries) for (const argument of prompt.arguments) names.add(argument.name);
  return names;
}

/**
 * The verbs tool names start with. A snake_case word that starts with one of
 * these and is not a tool reads to an assistant as a tool to call — which is
 * exactly how `list_webhooks` came to tell it to call `create_webhook` and
 * `update_webhook`, two tools that were merged into `set_webhook` and never
 * existed under those names. Words that start with anything else (`start_date`,
 * `redirect_uri_mismatch`) are field names and settings, and are left alone.
 */
const VERBS = new Set([...CALLABLE].map((name) => name.split("_")[0]));

function phantomTools(text, known) {
  const found = new Set();
  for (const match of text.matchAll(/\b([a-z]+(?:_[a-z]+)+)\b/g)) {
    const word = match[1];
    if (CALLABLE.has(word) || known.has(word)) continue;
    if (VERBS.has(word.split("_")[0])) found.add(word);
  }
  return [...found];
}

/** Every finding, split by whether it should fail the gate. */
export function lintEval() {
  const errors = [];
  const warnings = [];
  const args = argumentNames();
  const all = [...CASES, ...NO_TOOL_CASES.map((c) => ({ ...c, noTool: true }))];

  // --- The cases -----------------------------------------------------------
  const seen = new Map();
  for (const testCase of all) {
    const label = `"${testCase.prompt}"`;
    for (const name of [...(testCase.expect ?? []), ...(testCase.avoid ?? [])]) {
      if (!CALLABLE.has(name)) errors.push(`case names ${name}, which is not a tool or workflow — ${label}`);
    }
    const both = (testCase.expect ?? []).filter((name) => testCase.avoid?.includes(name));
    if (both.length) errors.push(`case both expects and avoids ${both.join(", ")}, so it can never pass — ${label}`);
    if (!testCase.noTool && !(testCase.expect ?? []).length) errors.push(`case expects nothing — ${label}`);
    if (!testCase.why?.trim()) errors.push(`case has no why — ${label}`);
    const lower = testCase.prompt.toLowerCase();
    for (const name of testCase.expect ?? []) {
      if (lower.includes(name)) errors.push(`prompt contains ${name}, the answer it is testing for — ${label}`);
    }
    const key = lower.replace(/\s+/g, " ").trim();
    if (seen.has(key)) errors.push(`prompt appears twice — ${label}`);
    seen.set(key, true);
  }

  // --- The descriptions ----------------------------------------------------
  for (const tool of tools) {
    if (tool.description.length > DESCRIPTION_LIMIT) {
      errors.push(`${tool.name}'s description is ${tool.description.length} characters; Claude Code cuts at ${DESCRIPTION_LIMIT}`);
    }
    for (const word of phantomTools(tool.description, args)) {
      errors.push(`${tool.name}'s description names ${word}, which is not a tool`);
    }
  }
  for (const prompt of promptEntries) {
    for (const word of phantomTools(`${prompt.description}\n${prompt.body}`, args)) {
      errors.push(`workflow ${prompt.name} names ${word}, which is not a tool`);
    }
  }

  // --- Coverage, which is a fact rather than a fault -----------------------
  const covered = new Set(all.flatMap((testCase) => testCase.expect ?? []));
  const uncovered = tools.filter((tool) => !tool.adminOnly && !covered.has(tool.name)).map((tool) => tool.name);
  warnings.push(
    `${uncovered.length} member tools have no case expecting them. Not a bug: a case must come from a real misroute.`,
  );

  return { errors, warnings, uncovered };
}

// ---------------------------------------------------------------------------
// The lexical table
// ---------------------------------------------------------------------------

const STOP = new Set(
  "a an and are as at be but by can do for from has have i if in is it its me my of on or so that the their them this to was what when where which who will with you your not no one all any".split(
    " ",
  ),
);

function words(text) {
  return text
    .toLowerCase()
    .replace(/[_`'"]/g, " ")
    .split(/[^a-z0-9]+/)
    .filter((word) => word.length > 2 && !STOP.has(word))
    .map((word) => word.replace(/(ing|ed|es|s)$/, ""));
}

/**
 * Rank every tool against a prompt by TF-IDF over name and description.
 * Deliberately crude: it is a ruler for change, not a model of routing.
 */
export function lexicalRanks() {
  const docs = [...tools.map((tool) => ({ name: tool.name, text: `${tool.name} ${tool.title} ${tool.description}` }))];
  for (const prompt of promptEntries) docs.push({ name: prompt.name, text: `${prompt.name} ${prompt.description}` });
  const bags = docs.map((doc) => {
    const counts = new Map();
    for (const word of words(doc.text)) counts.set(word, (counts.get(word) ?? 0) + 1);
    return counts;
  });
  const df = new Map();
  for (const bag of bags) for (const word of bag.keys()) df.set(word, (df.get(word) ?? 0) + 1);
  const idf = (word) => Math.log((docs.length + 1) / ((df.get(word) ?? 0) + 1));

  return CASES.map((testCase) => {
    const query = [...new Set(words(testCase.prompt))];
    const scored = docs
      .map((doc, index) => {
        const bag = bags[index];
        const length = [...bag.values()].reduce((sum, n) => sum + n, 0) || 1;
        let score = 0;
        for (const word of query) {
          const tf = bag.get(word) ?? 0;
          if (tf) score += (1 + Math.log(tf)) * idf(word) / Math.sqrt(length / 50);
        }
        return { name: doc.name, score };
      })
      .sort((a, b) => b.score - a.score);
    const rank = (name) => scored.findIndex((entry) => entry.name === name) + 1 || null;
    const expectRank = Math.min(...(testCase.expect ?? []).map((name) => rank(name) ?? Infinity));
    const avoidRank = Math.min(...(testCase.avoid ?? []).map((name) => rank(name) ?? Infinity));
    return {
      prompt: testCase.prompt,
      expect: testCase.expect,
      expectRank,
      avoid: testCase.avoid ?? [],
      avoidRank: Number.isFinite(avoidRank) ? avoidRank : null,
      top: scored[0]?.name ?? null,
    };
  });
}

/** The report `--lint` prints. Returns the number of errors. */
export function printLint({ verbose = false } = {}) {
  const { errors, warnings, uncovered } = lintEval();
  console.log(`${tools.length} tools, ${promptEntries.length} workflows, ${CASES.length + NO_TOOL_CASES.length} cases. Free: nothing is sent anywhere.\n`);
  if (errors.length) {
    console.log(`${errors.length} error(s):`);
    for (const line of errors) console.log(`  ${line}`);
  } else {
    console.log("No errors in the cases or the descriptions.");
  }
  for (const line of warnings) console.log(`\n${line}`);
  if (verbose) for (const name of uncovered) console.log(`  ${name}`);

  const ranks = lexicalRanks();
  const risky = ranks.filter((row) => row.avoidRank !== null && row.avoidRank < row.expectRank);
  const median = [...ranks.map((row) => row.expectRank)].sort((a, b) => a - b)[Math.floor(ranks.length / 2)];
  console.log(
    `\nLexical overlap only, not routing: the expected tool's median rank is ${median} of ${tools.length + promptEntries.length}.`,
  );
  if (risky.length) {
    console.log(`${risky.length} case(s) where an avoided tool shares more words with the prompt than any expected one.`);
    console.log("Score these first when a key is available:");
    for (const row of risky) {
      console.log(`  ${row.avoid.join("|")} #${row.avoidRank} over ${row.expect.join("|")} #${row.expectRank} — "${row.prompt}"`);
    }
  }
  if (verbose) {
    console.log("\nEvery case, expected tool's rank first:");
    for (const row of ranks) console.log(`  #${String(row.expectRank).padEnd(4)} ${row.expect.join("|").padEnd(30)} "${row.prompt}"`);
  }
  return errors.length;
}
