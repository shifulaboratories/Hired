<h1 align="center">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/readme/banner-dark.png">
  <img alt="Hired: an applicant tracking system, for applicants." src=".github/readme/banner-light.png">
</picture>
</h1>

<p align="center">
  <a href="https://hired.tools">hired.tools</a> ·
  <a href="https://docs.hired.tools">The manual</a> ·
  <a href="#get-it">Self-host it</a> ·
  <a href="#connect-your-ai">Connect your AI</a> ·
  <a href="https://docs.hired.tools/tools/overview">Every tool</a>
</p>

Every company you apply to runs one. Theirs keeps a record on you, scores what you sent and
decides what happens next. This one keeps the record on them — a record of your career, a
resume builder and a job-search CRM in one app you host yourself, wired into your AI
assistant so you can just *talk* to it.

> "Here's everything I did at Vertex last quarter — file it."
> "Tailor my resume to this posting."
> "What do I need to follow up on this week?"

The manual is at **[docs.hired.tools](https://docs.hired.tools)**: getting connected, filling
in Me, tailoring a resume, running the search, every tool with its arguments, and the deploy
guides in full. This page is the front door.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/readme/flip-dark.png">
  <img alt="Their ATS keeps a record on you: the one resume you sent, tracked through their stages. Hired keeps the record on them: everything you have done, every version you sent where, and who still owes you an answer." src=".github/readme/flip-light.png">
</picture>

## What's in it

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/readme/how-dark.png">
  <img alt="How it fits together: your AI assistant reads and writes Me, resumes and letters, and the pipeline. Me is the record of your career, resumes and letters are assembled from it, and the pipeline tracks where each one went. The web app and the tools share one data layer on your own Postgres." src=".github/readme/how-light.png">
</picture>

- **Me** — everything you know about every job you've had, with no length limit and no
  structure required. It's the raw material every document is built from, and it can carry
  your own rules about how a job may be described, which every assistant is told to obey.
- **Resumes** — tailored documents assembled from Me, Harvard OCS format by default, with
  seven other templates to compare side by side, live preview, real PDF export and an
  unlisted link for forms that want a URL. The editor reads its own PDF back the way an
  employer's tracking system does, and fits a page by tightening rather than cutting. Every
  tailored copy can show what it changed from its base, and which of its bullets nothing in
  Me backs up.
- **Letters** — cover letters, cold messages, referral asks, thank-yous and replies, drafted
  from the posting, your evidence and the letters you have already written yourself.
- **Pipeline** — a board, a table and a calendar of every application, with stages, a
  timeline, tasks, follow-up dates that set themselves, interview rounds, offers recorded as
  versions, and saved views you can share read-only. **Apply mode** puts the posting, the
  resume, the letter, the form's answers and a checklist on one screen. Today is one inbox of
  everything waiting on you, and on a phone the board is one swipeable stage at a time.
- **A jobs feed** — say once what you're looking for, and the company boards you watch bring
  you a short daily list of roles that fit, scored against your plan and your own history.
  What roles pay comes from the postings and offers you collected yourself.
- **The browser extension** — save postings from LinkedIn, Indeed, Greenhouse, Lever, Ashby
  and Workday, see who you know at the company, and fill application forms from an answers
  bank you wrote once. It never presses submit.
- **People** — the companies and contacts behind the search as records in their own right,
  with timelines, referrals and pings, plus your LinkedIn connections as an index that
  answers "who do I know at Acme", warmest first.
- **After the offer** — career mode keeps the job you got on the record: a 90-day plan, wins
  logged by voice, 1:1 notes, and a review or promotion packet written from what you logged.

Nothing on a resume is invented. Every connected assistant is told never to make up
experience, employers, dates or metrics, and to say so and ask when the evidence isn't there.

## See it

The screens below are the app itself, light and dark, filled with the sample workspace and an invented candidate.

<table>
<tr>
<td width="50%">
<picture>
<source media="(prefers-color-scheme: dark)" srcset=".github/readme/screen-board-dark.png">
<img alt="The pipeline board: applications in wishlist, applied, interviewing and offer columns, each card with its location, pay and next follow-up." src=".github/readme/screen-board-light.png">
</picture>
<p align="center"><sub><b>Pipeline</b>: every application, with follow-up dates that set themselves</sub></p>
</td>
<td width="50%">
<picture>
<source media="(prefers-color-scheme: dark)" srcset=".github/readme/screen-resume-dark.png">
<img alt="The resume editor: sections on the left, a live Harvard-format page on the right with PDF export and a share link." src=".github/readme/screen-resume-light.png">
</picture>
<p align="center"><sub><b>Resumes</b>: built from Me, with a live preview and real PDF export</sub></p>
</td>
</tr>
<tr>
<td width="50%">
<picture>
<source media="(prefers-color-scheme: dark)" srcset=".github/readme/screen-role-dark.png">
<img alt="A role open in Me: its free-form background, with places for rules, caveats and open questions, and the highlights distilled from it." src=".github/readme/screen-role-light.png">
</picture>
<p align="center"><sub><b>Me</b>: a role's raw background and the highlights drawn from it</sub></p>
</td>
<td width="50%">
<picture>
<source media="(prefers-color-scheme: dark)" srcset=".github/readme/screen-offer-dark.png">
<img alt="An application with an offer recorded as version 2, with the earlier version kept below it." src=".github/readme/screen-offer-light.png">
</picture>
<p align="center"><sub><b>Offers</b>: recorded as versions, so the first number stays on file</sub></p>
</td>
</tr>
</table>

## Get it

Free, AGPL, yours. There is no hosted version and nothing to pay: you run a copy, on a server
you rent or a machine at home, and you can invite your friends to it. `DATABASE_URL` is the
only variable you ever set; everything else is configured inside the app.

**New to this?** [hired.tools/start](https://hired.tools/start/) has a video and three steps. It comes
down to one line, pasted into Terminal on a Mac:

```bash
curl -fsSL https://hired.tools/install.sh | bash
```

or into PowerShell on Windows:

```powershell
irm https://hired.tools/install.ps1 | iex
```

It sets up the app and its database, gets the free Docker app it needs if you don't have one, and opens
your browser with the first sign-in filled in. A free Cloudflare tunnel gives it an https address if you
want one. [Mac →](https://docs.hired.tools/self-hosting/mac-mini) ·
[Windows →](https://docs.hired.tools/self-hosting/windows) ·
[Cloudflare →](https://docs.hired.tools/self-hosting/cloudflare)

With Docker, by hand:

```bash
curl -fsSLO https://raw.githubusercontent.com/shifulaboratories/Hired/main/docker-compose.yml
docker compose up -d
docker compose logs app   # your sign-in details are printed here, once
```

That pulls the published image, starts the app and a Postgres beside it, applies migrations
and creates your owner account. Sign in at http://localhost:3000 with the password from the
log; the first screen asks for your own email and a new password. PDF export works out of
the box, because the image carries the browser and fonts the renderer needs. Upgrade with
`docker compose pull && docker compose up -d`.

With Railway, no terminal: deploy this repository, add a Postgres, set `DATABASE_URL` to
`${{Postgres.DATABASE_URL}}`, generate a domain and open the sign-in link in the deploy log.
[The five steps in full →](https://docs.hired.tools/self-hosting/railway)

Render and Fly each deploy from one file in this repository, `render.yaml` and `fly.toml`.
[Render →](https://docs.hired.tools/self-hosting/render) ·
[Fly →](https://docs.hired.tools/self-hosting/fly)

Locked out? Set `RESET_OWNER_PASSWORD=1`, redeploy, read the new password from the log, and
remove the variable.

The digest emails and the background sweeps run inside the app on their own, and only one
copy of the app runs each even when you deploy several. [Scheduling →](https://docs.hired.tools/self-hosting/scheduling)

## Connect your AI

Open **Settings** in the app. It opens on **Connections**, and there is already one waiting:
pick the assistant you use — Claude, Claude Code, ChatGPT, Cursor, VS Code, Windsurf or
anything else that speaks MCP — and the steps appear with your URL filled in. Each client
gets its own URL, so one can be cut off without breaking the rest. Treat them like passwords.

A new connection starts on the starter set, the fifty-odd tools and eight workflows people
reach for first, and your assistant can widen it to everything when you ask: 217 tools, 243 if
you're an admin. Two hundred and one of them read and write your material; the other
sixteen are workflows — apply to a job, get started from nothing, tailor a resume, write a
letter, mine a background into highlights, review the pipeline, run a Friday retro against your plan, research a company, log your
week, build your answers bank, check your mail and bring the pipeline up to date, debrief after
an interview, practise for one, negotiate an offer, ask for a referral, and write a review or
promotion packet — each a plan the assistant follows using the tools. Admins get 25 more data
tools and a seventeenth workflow for inviting
someone. Members never see the admin tools at all.
[Every tool, written out →](https://docs.hired.tools/tools/overview)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/readme/talk-dark.png">
  <img alt="Four things you can say once connected, and the tools the assistant reaches for: filing last quarter appends to a role's background; tailoring a resume uses search_me, posting_keywords, tailor_resume and trace_resume_evidence; asking what to follow up on uses list_follow_ups and list_schedule; a better offer is recorded as a new version with record_offer." src=".github/readme/talk-light.png">
</picture>

There is also a chat built into the app for anyone who hasn't connected an assistant yet, if
an admin gives it an Anthropic API key or you save your own.

Not everything is a conversation. Every tool is also an HTTP endpoint at `/api/v1`, pipeline
changes can POST signed events to your webhooks, your phone can take a morning summary and
interview reminders as notifications, the whole workspace backs up to your own Drive or
Dropbox, the screens you've opened stay readable offline, and the menus speak English,
Spanish, French and German.
[REST API and webhooks →](https://docs.hired.tools/guides/rest-api) ·
[What's new →](https://docs.hired.tools/changelog)

## Your data

One person per workspace, many people per instance, and no code path from one workspace to
another: every data function takes the owner's id as its first argument and every query
filters on it. **Settings → Account → Download everything** saves your whole workspace as one
JSON file, and handing it back restores it, additively. Deleting a company, a person or an
application puts it in an archive for thirty days rather than destroying it.
Coming from a spreadsheet, Huntr, Teal or a LinkedIn export, it all comes in additively.
[Security and privacy →](https://docs.hired.tools/reference/security) ·
[Taking your data with you →](https://docs.hired.tools/reference/your-data) ·
[Moving your search in →](https://docs.hired.tools/guides/move-in) ·
[Privacy →](https://docs.hired.tools/legal/privacy)

## Running it locally

You need Node 20 or later (22.18 or later to run `npm run check`) and a Postgres database.

```bash
cp .env.example .env      # only DATABASE_URL is required
npm install
npx prisma migrate deploy
npm run dev
```

Open http://localhost:3000. Your owner password is printed in the terminal on first start.
`npm run dev` applies no migrations; `npm start` does.

## Contributing

Issues and pull requests are welcome. Read [CLAUDE.md](CLAUDE.md) first, whichever agent or
editor you use — it is the working agreement, and `AGENTS.md` points at the same file. The
gate before anything lands:

```bash
npm run typecheck   # tsc, no emit
npm run check       # the pure rules, no database
npm run probe       # the data layer against a database whose name contains "probe"
npm run build       # what the deploy runs
npm run smoke       # the main screens in a real browser, against that build
node tools/gen-tool-docs.mjs --check   # the generated tool pages are current
```

Two things are worth knowing before changing anything. Tenant isolation is a compile-time
property: a data function without the owner's id as its first argument does not belong in
`src/lib/data/`. And the MCP tools and the UI share that one data layer, so a rule is written
once and both use it.

## How it's built

Next.js 15 · React 19 · Tailwind v4 · shadcn/ui · Prisma · PostgreSQL.

The MCP server in `src/lib/mcp/` speaks Streamable HTTP directly and holds no session state,
so it survives restarts and replicas. Tools are defined once in `src/lib/mcp/tools.ts`. The
connection token lives in the URL path because that is the one shape every client can
express; `/api/mcp` also takes `Authorization: Bearer <token>`.

The pictures in this README are drawn in `.github/readme/art.html` and rendered with
`node .github/readme/render.cjs`. Change the words there, not the PNGs.

## License

AGPL-3.0 — see [LICENSE](LICENSE). Self-host it, modify it, run it for yourself and your
friends. If you run a modified copy as a service for other people, publish your changes.
