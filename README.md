# GitLab Time Tracking Dashboard

A self-hosted web dashboard for visualizing GitLab issue-based time tracking data — built for the Software Engineering I course at DHBW Karlsruhe (TINF25B6, Group 4 — MergeConflict), but adaptable to any GitLab group.

![Dashboard Demo](public/demo.gif)

> *The actual appearance in the browser is significantly sharper — the GIF format limits color depth and frame rate.*

## What it shows

| Section | Description |
|---|---|
| **Epics & Issues** | Five views of the epic/issue hierarchy: collapsible cards, interactive SVG tree, issue Gantt timeline, a **Gantt v2** (falls back to the assigned milestone's dates when an issue has no own start/due date, so epics propagate a real span up from their children; epic & issue bars link to GitLab), and a milestone Gantt (milestone bars with nested issues, packed milestone overview strip, collapsible per-milestone rows, links to the GitLab milestone pages) |
| **Project Overview** | KPI tiles: total hours, sprints, average velocity, category distribution |
| **Activity** | GitHub-style contribution heatmap |
| **Timeline** | Weekly hours per person (line chart) + category trend (stacked area) |
| **Team & Categories** | Focus card per person (last/current cycle), pie chart, per-person radar, user–category matrix |
| **Productivity** | Peak hour and peak weekday charts |
| **Collaboration** | Team collaboration graph, average team size per category |
| **Issues** | Complexity scatter, time estimate vs. actual, cumulative flow diagram (CFD) |
| **Leaderboard** | Ranked team members with modal detail view |
| **Group Comparison** | Cross-group comparison chart |
| **Presentation Mode** | Fullscreen slide-through with keyboard navigation |
| **Report Export** | Self-contained HTML report download |
| **System Status** | Toolkit popup (wrench button, bottom-left) showing live GitLab API reachability, response time, token validity, and issue/epic/member counts for the currently selected group scope; auto-refreshes every 30s |
| **Per-user starting group** | Optional `AUTH_USER_GROUPS` mapping in `.env.local`: open a specific GitLab group after login; users without a mapping start with all groups. See setup step 3. |
| **Language switch** | Language icon in the bottom-left toolbar toggles the dashboard between German and English; the choice is saved locally in the browser. |

### Date filter modes

- **KW** — ISO calendar week (Mon–Sun). Current week is marked `← aktuell`. Single-week selection shows the previous, selected and following week in time-series charts.
- **VLW** — Lecture week (Tue–Mon), numbered from the first Tuesday of the project. Same ±1 context logic.
- **Zeitraum** — custom date range, without context weeks.

All date boundaries, day/week buckets and productivity statistics use **UTC**. The final selected day is included in full. The explicit filter mode is saved in the URL (`mode=kw|vlw|custom`) and restored on reload. Older URLs with dates but no mode are treated as custom ranges.

The default scope is **all discovered course groups**. Optionally configure a per-user landing group with `AUTH_USER_GROUPS` in `.env.local`; after login that group is selected via the URL. Missing/empty entries or `all` open all groups. This is a starting view, not an access restriction: other groups remain selectable. Only official GitLab timelogs from direct, non-bot group members count; membership is matched by username, not display name. Issue identities use their globally unique URLs, and overlapping timelog results are deduplicated by GitLab ID.

Epic/Gantt views always retain the complete issue hierarchy for the selected group. With a date filter, analytical issue lists include only issues with time booked in that range, and their booked-time values reflect that range. Context weeks do not inflate selected-period KPIs.

Multiple labels resolving to the same category count once. Time is split equally between distinct recognized categories in category charts, sprint statistics and person details. Uncategorized time remains in total hours but does not appear in the four canonical category buckets.

### Interface language

Click the **language/translation icon** in the bottom-left toolbar to switch **Deutsch ↔ English**. German is the default. The preference is stored in browser local storage and restored after reload; if storage is disabled, switching still works for the current visit. No server setup or translation API is required.

Translations are local and apply to navigation, controls, cards, chart/category labels, and activity dates. GitLab issue/epic/milestone titles, descriptions, group names, and member names remain unchanged. Switching does not reset filters or alter category data keys/calculations. Generated HTML reports currently retain their German wording.

### Loading performance and freshness

- GitLab responses and **complete data tracks** are cached server-side for **30 seconds**. Epic/issue data is cached independently of date-filtered statistics, so changing a date range can reuse the full Gantt data. Each track's TTL starts after its complete fetch finishes. Errors are not cached; identical in-flight reads share a request. Cache keys isolate GitLab API/token configuration, group scopes, and date ranges.
- **Jetzt aktualisieren** invalidates the current configuration's cache before reloading the dashboard and notifying mounted group selectors/comparisons. Authentication and the live system-status probe remain uncached.
- **Server streaming:** the sidebar, date controls, language button and loading placeholders render without waiting for GitLab group discovery. Complete epic/Gantt data and complete statistics arrive independently through local Suspense boundaries; neither track waits for the other. A loading badge identifies ongoing work, and errors remain local to the failed track. No provisional zero-valued statistics are shown.
- Issues, epic metadata, and group members start loading in parallel. **Each group's timelog pipeline starts as soon as that group's complete membership is known**, without waiting for the other groups. Overlapping timelogs are deduplicated globally by ID. Epics normally reuse full issue records via lightweight URL references; large/external epics use a fully paginated fallback.
- Dropdown options use the lightweight `/api/group-list` endpoint. `/api/groups` calculates comparison totals only when the comparison section is mounted, fetching only the fields needed for those totals.
- Chart sections mount when approaching the viewport or when selected in the sidebar; once mounted, they remain available. Automatic mounting waits until the initial epic view has actually committed its layout (or shown an error), so a temporarily short streaming layout does not eagerly load every chart. The primary epic-view code preloads while data is fetching. Sidebar selection still works immediately. Memoized section renderers avoid rerendering expensive charts just because sidebar state changes.
- Scroll tracking is scoped to the mounted dashboard, ignoring hidden duplicate DOM nodes created during SSR streaming. Layout changes update navigation through a throttled resize/scroll observer; automatic sidebar scrolling never scrolls the document.
- Chart series render without introductory animations, so users see the available values immediately rather than watching initially empty plots fill in.
- Local Suspense/error boundaries keep a pending data track or chart module from replacing the whole dashboard and resetting its scroll position. Section placeholders reserve a minimum height. Presentation controls work while slide data is loading. **Report export stays disabled until the complete statistics for the selected scope are available**; changing filters resets the report boundary, preventing export of old data with new date labels. There is no artificial 400 ms loading delay.

**No record limits are introduced:** group discovery, members, issues, epics, nested epic issues, and timelogs follow all cursor pages. Cache eviction removes cached entries, never records from a dataset. Failed or non-advancing pagination is surfaced as an error instead of silently showing partial data. The first uncached load still depends on GitLab latency.

The cache is in memory in the self-hosted Node process. A restart clears it; multiple replicas would require a shared cache/invalidation mechanism for coordinated refreshes. Pages remain `force-dynamic`; this is a data cache, not a shared authenticated-page cache.

---

## Setup

### Prerequisites

- Node.js ≥ 18 **or** Docker
- A GitLab personal access token with `read_api` scope

---

### 1. Clone the repository

```bash
git clone https://github.com/Eisfutterer/gitlab-timetracking.git
cd gitlab-timetracking
```

---

### 2. Configure the GitLab group and team

Edit `config/dashboardConfig.ts`:

```ts
export const GITLAB_CONFIG = {
    API_URL: 'https://gitlab.com/api/graphql',

    // Full path of your main project group
    GROUP_PATH: 'your-org/your-course/your-group',

    // List of groups whose issues are fetched (usually the same as GROUP_PATH)
    GROUP_PATHS: [
        'your-org/your-course/your-group',
    ],

    // Parent group used for the cross-group comparison chart
    PARENT_GROUP_PATH: 'your-org/your-course',

    ISSUE_BASE_URL: 'https://gitlab.com/your-org/your-course/your-group/-/issues',
};

export const TEAM_MEMBERS = [
    "GitLab Username 1",
    "GitLab Username 2",
    // ...
] as const;
```

**Categories** map GitLab labels to chart buckets. Adjust names and colors to match your label scheme:

```ts
export const CATEGORIES = {
    PROJEKTMANAGEMENT:        "Projektmanagement",
    REQUIREMENTS_ENGINEERING: "Requirements Engineering",
    IMPLEMENTIERUNG:          "Implementierung",
    ARCHITEKTUR_DESIGN:       "Architektur & Design",
} as const;
```

Add label aliases (e.g. English label → German display name) in `CATEGORY_ALIASES`, and regex fallbacks in `CATEGORY_PATTERNS`.

**VLW start date** — if you use the lecture week (LW) filter, set the project start date in `components/DateFilterBar.tsx`:

```ts
const PROJECT_START = new Date('2026-09-14'); // first day of the project
```

The dashboard automatically finds the first Tuesday on or after this date as VLW 01.

---

### 3. Create the environment file

Create a file called `.env.local` in the project root (use `.env.example` as a template). **Never commit this file.**

```env
# GitLab personal access token (read_api scope)
GITLAB_TOKEN=glpat-xxxxxxxxxxxxxxxxxxxx

# User accounts — JSON object: { "username": "bcrypt-hash" }
# Escape every $ in bcrypt hashes as \$  (dotenv would expand $2b as a variable otherwise)
AUTH_USERS={"alice":"\$2b\$12\$<hash>","bob":"\$2b\$12\$<hash>"}

# Optional starting group after login (keys are dashboard login usernames)
# Leave {} for all groups; add full GitLab group paths to choose a user's start view
AUTH_USER_GROUPS={}
# Example: AUTH_USER_GROUPS={"alice":"your-org/your-course/your-group","bob":"all"}

# Random secret for signing session cookies — generate with:
# node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
AUTH_SESSION_SECRET=your_64_char_hex_secret
```

#### Generating a bcrypt password hash

```bash
node -e "const b = require('bcryptjs'); b.hash('yourpassword', 12).then(h => console.log(h))"
```

Copy the output and replace every `$` with `\$` before pasting into `AUTH_USERS`.

**Example** — for a user `alice` with password `hunter2`:

```bash
$ node -e "const b = require('bcryptjs'); b.hash('hunter2', 12).then(h => console.log(h))"
$2b$12$abc...xyz
```

In `.env.local`:

```env
AUTH_USERS={"alice":"\$2b\$12\$abc...xyz"}
```

To add more users, extend the JSON object:

```env
AUTH_USERS={"alice":"\$2b\$12\$...", "bob":"\$2b\$12\$..."}
```

#### Per-user starting group

In the **same `.env.local` file**, add an optional JSON mapping using the login usernames from `AUTH_USERS`:

```env
AUTH_USER_GROUPS={"alice":"dhbw-se/software-engineering-i-tinf25b6/g4-mergeconflict","bob":"all"}
```

| Configuration | Starting view after login |
|---|---|
| `"alice":"dhbw-se/software-engineering-i-tinf25b6/g4-mergeconflict"` | The specified GitLab group |
| `"bob":"all"` or `"bob":""` | All groups |
| Username missing, `AUTH_USER_GROUPS={}`, or variable omitted | All groups |

Keys are **dashboard login usernames from `AUTH_USERS`**, not GitLab member names. Use full GitLab group paths, not URLs or display names. The existing `AUTH_USERS` password-hash format is unchanged. **Restart the server after changing the configuration.** Users can still switch groups manually; this setting does not grant or restrict access. Opening `/` without an explicit group also shows all groups; the preference is applied by the login redirect.

---

### 4a. Run locally (Node.js)

```bash
npm install
npm run dev
```

Open [http://localhost:4823](http://localhost:4823) and log in.

---

### 4b. Run with Docker

```bash
docker compose up --build
```

The app is available at [http://localhost:4823](http://localhost:4823).

To run in the background:

```bash
docker compose up --build -d
docker compose logs -f   # follow logs
docker compose down      # stop
```

The container reads `.env.local` automatically via `env_file` in `docker-compose.yml`.

---

### 5. Expose publicly (optional)

The simplest zero-config option is [Cloudflare Tunnel](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/):

```bash
# Install cloudflared, then:
cloudflared tunnel --url http://localhost:4823
```

Cloudflare handles HTTPS. Set `AUTH_COOKIE_SECURE=true` in `.env.local` for public HTTPS access, including when using the development server behind the tunnel. Session cookies default to `Secure` in production and permit local HTTP in development. For a strictly local HTTP production/Docker deployment, explicitly set `AUTH_COOKIE_SECURE=false`. Never use that override for a publicly accessible deployment.

---

## Testing

The logic layer and the core components are covered by a [Vitest](https://vitest.dev/) suite (Testing Library + jsdom for component render/interaction tests).

```bash
npm test              # run the full suite once
npm run test:watch    # watch mode
npm run test:coverage # run with coverage + enforced per-file gate
```

What is covered:

- **Data-processing / logic** (`lib/processData.ts`, `lib/gamification.ts`, `lib/auth*.ts`, `lib/gitlab.ts`, `lib/generateReport.ts`, `lib/utils.ts`, `config/dashboardConfig.ts`, `app/api/status/route.ts`) — unit-tested at ~100% lines/functions, including edge cases (empty inputs, null dates, division-by-zero guards, `/spend` note parsing, category resolution, sprint/week bucketing, token round-trips, rate limiting, GraphQL pagination + fetch mocking, status probe online/offline/401 handling).
- **Core components** (`MilestoneGanttView`, `GanttView`, `GanttViewV2`, `EpicGraph`, `DateFilterBar`, `SystemStatus`) — their internal helpers are unit-tested, plus render/interaction tests (view toggles, collapse, filters, milestone links, milestone date fallback + epic span propagation, no duplicate-key warnings, status modal open/close/refresh).
- **Dashboard orchestration and date filters** (`components/Dashboard.tsx`, `lib/dashboardFilters.ts`) — default/explicit group scopes, username-based membership, full Gantt vs. filtered analytical issues, UTC end-day inclusion, explicit week modes, context-only chart data and German validation errors.

`npm run test:coverage` enforces a **per-file coverage gate** (configured in `vitest.config.mts`) — the run fails if a tracked file drops below its threshold. Test fixtures live in `test/fixtures.ts`; shared setup in `test/setup.ts`.

---

## Troubleshooting

| Symptom | Fix |
|---|---|
| `GitLab API 401: Invalid token` | Token expired or wrong scope — create a new one with `read_api` |
| `Wrong username or password` | Check that every `$` in `AUTH_USERS` is escaped as `\$` in `.env.local` |
| `429 Too many attempts` | Rate limiter triggered — wait ~1 min or restart the server (in-memory, resets on restart) |
| Charts show no data | Verify `GROUP_PATH` in `dashboardConfig.ts` matches the exact GitLab group path |
| LW 01 starts on wrong date | Set `PROJECT_START` in `DateFilterBar.tsx` to your actual project start date |

---

## Tech Stack

- [Next.js 15](https://nextjs.org/) — App Router, async Server Components, `force-dynamic` rendering
- [Recharts](https://recharts.org/) — all charts
- [Tailwind CSS](https://tailwindcss.com/) + [shadcn/ui](https://ui.shadcn.com/)
- [date-fns](https://date-fns.org/) — ISO week + VLW calculations
- [bcryptjs](https://github.com/dcodeIO/bcrypt.js) — password hashing
- [Vitest](https://vitest.dev/) + [Testing Library](https://testing-library.com/) — unit + component tests with coverage gate
- GitLab GraphQL API — timelogs, issues, epics, milestones

---

## Disclaimer

This project was created independently by Group 4 — MergeConflict as part of the Software Engineering I course at DHBW Karlsruhe (TINF25B6). It is not affiliated with, endorsed by, or officially associated with DHBW Karlsruhe or any of its faculty.

The majority of this codebase was developed with the assistance of [Claude Code](https://claude.ai/code) (Anthropic's AI coding assistant). As such, no guarantees are made regarding correctness, security, or fitness for any particular purpose.

The software is provided "as is", without warranty of any kind. The authors accept no liability for any damages, data loss, security issues, or other consequences arising from the use or misuse of this software.

---

© 2026 G4 MergeConflict · Software Engineering I · TINF25B6
