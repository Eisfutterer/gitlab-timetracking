# CLAUDE.md

Guidance for AI agents (Claude Code and similar) working in this repository.

## What this is

A self-hosted **Next.js 15 (App Router) + React 19 + TypeScript** dashboard that visualizes GitLab issue-based time-tracking data for a university software-engineering course group, but is configurable for any GitLab group. Data comes from the **GitLab GraphQL API** (timelogs, issues, epics, milestones, merge requests). Everything renders server-side on each request (`force-dynamic`), behind a lightweight session-cookie auth layer.

## Commands

```bash
npm run dev            # dev server on http://localhost:4823 (Turbopack)
npm run build          # production build
npm run start          # serve production build on :4823
npm run lint           # next lint
npm test               # Vitest, run once
npm run test:watch     # Vitest watch mode
npm run test:coverage  # Vitest + ENFORCED per-file coverage gate (fails below threshold)
npx tsc --noEmit       # type-check (do this after edits; CI-equivalent gate)
```

Node ≥ 18 (developed on 20+). Package manager: npm.

## Architecture & data flow

1. **`app/page.tsx`** — the root Server Component / Suspense boundary. **`components/Dashboard.tsx`** validates filters via `lib/dashboardFilters.ts`, loads a complete snapshot through **`lib/dashboardFetch.ts`**, runs **`processChartData()`**, and passes results to `components/DashboardShell.tsx`. The fetch layer starts issues, epic metadata and members in parallel; timelogs depend only on members. No group (or `group=all`) selects all discovered groups. Analytical issues/time are filtered to the selected period; `ganttIssues` retains the complete group's issue list. Direct membership is matched by GitLab username, never just display name. Only official timelogs are used; `/spend` comment parsing is not part of the dashboard data path.
2. **`components/DashboardShell.tsx`** — the sidebar + sections layout. `SECTIONS` array defines the sidebar entries; `sectionContent` maps each id to its rendered component. Add a new dashboard section here.
3. **`lib/processData.ts`** — the heart of the app. Pure(ish) transforms: leaderboard, sprint metrics, category distribution, heatmap, line/bar data, CFD, user-category matrix, person details, productivity patterns. Most helpers are now exported for testing.
4. **`lib/gitlab.ts`** — network I/O via a private `graphql()` helper using `process.env.GITLAB_TOKEN` and the shared read cache in `lib/gitlabCache.ts`. All group/member/issue/epic/timelog connections follow cursor pages. `fetchEpicsForGroup` reuses the fully paginated flat issue list via lightweight nested URL references, uses `fetchEpicIssues` as a fully paginated fallback for large/external epics, and rebuilds roots+children from `parent.id`. Pass the shared issue task to `fetchEpics` to avoid redundant flat issue requests.
5. **Auth**: `middleware.ts` gates all non-public routes, verifying the session cookie via `lib/auth-edge.ts` (Web Crypto, Edge runtime). `app/api/auth/route.ts` logs in (bcrypt compare + in-memory rate limiter), issues the cookie, and returns `redirectTo` from `getLoginRedirect(username)` in `lib/auth.ts`. **`app/login/page.tsx` must use that server-provided redirect** to apply `AUTH_USER_GROUPS`. The group mapping is a starting-view preference, not authorization. `lib/auth.ts` is the Node-crypto twin used server-side. **Tokens from the two are cross-compatible** (verified).

## Key conventions & non-obvious rules

- **Categories**: GitLab labels are mapped to four canonical buckets (Projektmanagement, Requirements Engineering, Implementierung, Architektur & Design). ALWAYS resolve a label via `resolveCategoryLabel()` (`config/dashboardConfig.ts`) — it handles exact match, `namespace::` prefixes, alias map, and regex fallback. Don't hand-roll label matching.
- For time aggregation, use `resolveCategoryLabels()` to deduplicate aliases and split time equally between distinct recognized categories. Do not count a timelog's full duration in every category. Uncategorized work still counts toward total hours.
- **Starting group**: `AUTH_USER_GROUPS` maps dashboard login usernames to full GitLab group paths. Missing/empty mappings and `all` mean all groups. Do not reintroduce a hardcoded Group 4 default or infer access restrictions from this preference. An explicit URL group overrides the general all-groups default.
- **Config lives in `config/dashboardConfig.ts`**: `GITLAB_CONFIG` (group paths, API URL), `TEAM_MEMBERS`, `CATEGORIES`, `COLORS`. This is the first place to look when adapting to another group.
- **GitLab returns duplicate issues** across group paths / `includeSubgroups`. When listing issues, dedupe by `webUrl` (globally unique) — `MilestoneGanttView.buildGroups` does this. React keys must be unique: prefix issue keys with the epic/milestone id (`issue-${epic.id}-${issue.iid}`), never the bare `iid`.
- **Gantt bars**: draw progress/fill as a plain capsule — do NOT reintroduce a partial-width rounded `<rect>` progress fill (its rounded cap bleeds outside the border at small widths; this was removed deliberately).
- **Dates**: German locale, **UTC** boundaries/bucketing. `lib/dashboardFilters.ts` validates inclusive end days and the explicit URL mode (`kw`, `vlw`, `custom`); never infer VLW just from a Tuesday start date. `components/DateFilterBar.tsx` builds ISO KW (Mon–Sun) and VLW (Tue–Mon) options; `PROJECT_START` there anchors VLW 01. Context weeks apply only to a single KW/VLW and must not inflate selected-period KPIs.
- **Activity heatmap**: Monday–Sunday rows. `DetailedActivity.buildActivityWeeks()` groups cells by their actual UTC dates, and tooltips derive weekday/full date from those same dates. Do not align rows solely by incoming array order or local-time date getters.
- **`force-dynamic`**: pages stay dynamically rendered/authenticated, but GitLab reads and complete snapshots have a 30-second data cache. Manual refresh must call authenticated, same-origin `POST /api/refresh` and invalidate that cache before `router.refresh()`. Do not replace this with page refresh alone.
- UI strings are **German by default**, with an English language switch in the bottom-left toolbar. `components/LanguageProvider.tsx` wraps the app, persists `dashboard-language` locally, and supplies `useLanguage()` (`t`, `locale`) / `UiText`. `lib/translations.ts` contains local UI translations; add English entries for new German UI labels. Use `locale` for displayed dates, but keep date bucketing UTC.
- **Translate display labels only**: never translate GitLab issue/epic/milestone titles, descriptions, group names, member names, canonical category keys, or data used for calculations. Do not mutate the DOM for translation or send private GitLab data to an external translation service. Language changes must preserve filters, loaded sections, and scroll behavior. HTML report wording remains German unless explicitly changed.

## Secrets & env

- `.env.local` (git-ignored, **never commit**) holds `GITLAB_TOKEN`, `AUTH_USERS` (JSON `{username: bcrypt-hash}`), `AUTH_SESSION_SECRET` (≥32 chars), and optional `AUTH_USER_GROUPS` / `AUTH_COOKIE_SECURE`. Use `.env.example` as the template.
- In `.env.local`, every `$` in a bcrypt hash must be escaped as `\$` (dotenv would otherwise expand `$2b` as a variable).
- `AUTH_USER_GROUPS={"alice":"your-org/your-course/your-group","bob":"all"}` sends `alice` to that group after login and `bob` to all groups. Keys must match `AUTH_USERS`, not `TEAM_MEMBERS`. `{}`, an omitted variable, a missing username, or an empty value means all groups. Values must be group paths, not URLs. The existing password-hash format is unchanged; never expose hashes to the client. Document changes in both README setup step 3 and `.env.example`.
- Restart the server after changing auth/group configuration. `AUTH_COOKIE_SECURE` defaults to true in production and false in development/test. Set true for public HTTPS/Cloudflare; use false only for a controlled local HTTP deployment.

## Performance and completeness guarantees

- `lib/gitlabCache.ts` shares in-flight reads and caches successful results for 30 seconds **from completion**, keyed by API/token configuration and the full query/snapshot arguments (including group/date scopes). A `globalThis` registry shares the cache across Next route bundles/HMR in one Node process. Restart clears it; multiple replicas need coordinated/shared invalidation.
- `lib/dashboardFetch.ts` caches **complete snapshots**, so early page expiry during a slow fetch does not defeat the warm-load cache. Errors are not cached. Invalidation clears current-scope entries, and old in-flight loads cannot overwrite refreshed entries. Bounded cache-entry eviction must never truncate response records.
- **Never cut records for performance.** Follow every cursor page, including group discovery, members and nested epic issues. Reject non-advancing cursors and connections disappearing mid-pagination. Preserve cross-group epic issues with the fallback fetch, all milestone/date fields, hierarchy, and the full analytical/report dataset. Group comparison fails visibly rather than omitting failed groups.
- `DateFilterBar` uses `/api/group-list` for directory options; `GroupComparison` uses `/api/groups` for fully paginated time-only totals. Both reload on the `dashboard:refresh` event after server invalidation. Auth and live status probes remain uncached.
- `LazySection` defers chart mounting until near the viewport or sidebar selection, then keeps content mounted. It must wrap dynamic children in a **local Suspense boundary** and preserve a minimum section height: otherwise module loading bubbles to the page fallback, hides the entire dashboard, and resets scroll position. Presentation mode also needs its own local boundary. Initial epic/overview sections render directly. Expensive chart modules use dynamic imports; export keeps all data. Do not restore the artificial 400 ms skeleton delay.
- Profile cold/warm network, processing and rendering separately. A cache speeds repeat reads, not the first uncached fetch; do not claim a measured speedup without timings and completeness checks.

## Testing

Vitest + Testing Library + jsdom. Config in `vitest.config.mts` (`.mts` so it loads as ESM; `@` alias → repo root; `css.postcss.plugins:[]` to skip Tailwind/PostCSS in tests). Shared setup in `test/setup.ts` (stubs auth/gitlab env), factories in `test/fixtures.ts` (`makeIssue`, `makeTimelog`, `makeEpic`, `makeEpicIssue`, `makeMilestone`, `makeMergeRequest`, `labels(...)`) — use these instead of building objects by hand.

- **Logic** files are tested at ~100% lines/functions with edge cases.
- **Component** logic helpers are exported and unit-tested; render/interaction tests use `// @vitest-environment jsdom` as the first line.
- `npm run test:coverage` enforces a **per-file threshold gate** (see `coverage.thresholds` in the config). If you add a tracked file or drop coverage, the run fails — add tests rather than lowering the gate.
- When you must mark genuinely unreachable defensive code, use a justified `/* v8 ignore */` comment — don't write coverage-gaming tests.

## Working style for this repo

- After code changes, run `npx tsc --noEmit` and the relevant tests before considering the task done. For UI/behavior changes, actually load the app (the dev server auth login is required) and verify in the browser — don't claim a visual fix works without looking.
- Private component helpers may be `export`ed solely to enable unit tests; that's an accepted pattern here (export-only, no behavior change).
- Prefer minimal, targeted diffs. Keep the four category buckets and German UI intact unless asked otherwise.
