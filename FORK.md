# Founder Dashboard · private T3 Code build

The fork is **just the Linux x64 desktop client** for this deployment. Keep `main`
upstream-only. Work and push on `keyclaw6/t3code:fork/founder-dashboard`, not the
upstream project. Do not copy a server to the other machines.

Open **Founder Dashboard** in the bottom-left utility strip to reopen the last
scope. With **Settings → Labs → Boring sidebar (group by project)** enabled,
right-click a project folder and choose **Founder Dashboard** to focus that
project. Back returns to T3. The badge counts live
waiting threads across projects, not files: opening the dashboard adds any
file-based requests to the selected scope's Approvals count. No demo records
or public hosting are built in.

## Audit and attachment points

Audited `upstream/main` at `777a0bd410fb` against stock `v0.1.16` (`64fe9a63cd58`).
Both declare orchestration protocol 2 in `packages/contracts/src/environment.ts`.
A matching protocol alone is not proof: test each release against a stock server.
The installed app loads its own client assets through
`apps/desktop/src/app/DesktopApp.ts` and `apps/desktop/src/electron/ElectronProtocol.ts`.
Leave T3's **default frontend** selected. A custom frontend or a browser pointed
at a stock server still shows that other frontend.

- **Chrome:** `apps/web/src/components/Sidebar.tsx` owns the project menu.
  `components/sidebar/SidebarChrome.tsx` owns `SidebarUtilityMenu` and
  `SidebarUtilityItem`. Under `apps/web/src/routes/` see `_chat.tsx`,
  `_chat.settings.tsx`, `_chat.pull-requests.tsx`, `_chat.usage.tsx` and
  `_chat.settings.scheduled-tasks.tsx`. Scheduled Tasks lives under Settings
  on this revision. The fork uses `/?founder=true` in the existing index,
  not a new generated route.
- **Connections:** `packages/client-runtime/src/connection/{registry,layer,compatibility}.ts`
  already manage sessions, transport and compatibility. `apps/web/src/hooks/useSidebarProjectGroups.ts`
  supplies logical groups and their physical members. `apps/web/src/state/{entities,projects,shell,threads}.ts`
  supply live environment IDs, quiet thread shells, runtime, waits, scoped
  details and the RPC atoms. A title never routes a write. Thread and file
  operations use the originating environment, project and thread ID or root.
  Keep T3's profile, saved pairings, grants and normal Connect sign-in.
- **Commands:** `packages/client-runtime/src/state/{threadRequests,pendingUserInput}.ts`
  derive open requests and provider answer values. `operations/commands.ts`
  in that package sends `respondToUserInput` / `respondToApproval` as
  `runtime-request.respond`, and `startTurn` as `message.dispatch`. A single
  choice answers immediately. Multi-question forms require a complete reply.
  For choice-only requests a note queues separately, never impersonating a
  provider answer. Secret and link requests stay in the thread. `apps/web/src/threadRoutes.ts`
  and `lib/sideChatPane.ts` resolve the normal thread jump.
- **Workspace:** `packages/contracts/src/{project,rpc}.ts`, `packages/client-runtime/src/state/projectCommands.ts`,
  `apps/server/src/ws.ts` and `apps/server/src/workspace/{WorkspaceEntries,WorkspaceFileSystem}.ts`
  already support `projects.readFile` (including `allowMissing`), `projects.listEntries`
  and `projects.writeFile`. No shell, Git clone or local mirror is needed.
  `apps/web/src/assets/assetUrls.ts` signs `draft-workspace-file` previews
  through `assets.createUrl`. Git diffs alone would miss untracked operation logs.
- **Automation:** `packages/contracts/src/orchestrationV2.ts` already has
  scheduled-task IDs, creation source, workflow runs and thread lineage.
  `scheduledTasks.subscribe` and `scheduledTasks.setEnabled` operate on schedules,
  not company permissions. A scheduled start does not prove that a later
  outbound action was autonomous. Only explicit outbound flags qualify.
- **Desktop:** `scripts/build-desktop-artifact.ts` already stages the renderer,
  Electron and bundled runtime and validates Linux output. The fork reuses
  T3's public Connect deployment defaults from the Nitro client when no
  desktop overrides are provided. No sign-in material is bundled. An explicit
  custom deployment must supply all its public settings.

All implementation, tests and translations live in `apps/web/src/founder-dashboard/`,
`apps/desktop/founder-dashboard/` and `scripts/fork/`. The **entire upstream patch**
at introduction is 25 added and 4 deleted lines:

| Upstream file                                           | Added / removed | Purpose                                              |
| ------------------------------------------------------- | --------------: | ---------------------------------------------------- |
| `apps/web/src/components/sidebar/SidebarChrome.tsx`     |           2 / 0 | Native footer item                                   |
| `apps/web/src/components/Sidebar.tsx`                   |           5 / 0 | Existing project-folder menu                         |
| `apps/web/src/routes/_chat.index.tsx`                   |           5 / 0 | Lazy main-pane view                                  |
| `apps/web/src/components/chat/ChildThreadApprovals.tsx` |           1 / 1 | Export the native approval card                      |
| `apps/web/gt.config.json`                               |           1 / 0 | Keep fork strings out of generated upstream catalogs |
| `apps/web/src/i18n/initializeI18n.ts`                   |           4 / 1 | Merge fork catalogs; upstream wins collisions        |
| `apps/desktop/vite.config.ts`                           |           2 / 1 | Public Connect defaults for a local build            |
| `apps/desktop/src/updates/DesktopUpdatePolicy.ts`       |           5 / 1 | Set the fork's update policy to off                  |

`DesktopUpdates.getAutoUpdateDisabledReason` honors that policy before checking
or installing stock releases. This also covers remote desktop-update requests.
Do not rely on or change `update.lock`. This is a manual-update build, not a
block on external package managers or on updates to unrelated servers. No
server, RPC, provider, generated route, dependency, lockfile or service edits.

## What is live

T3 streams thread state. While visible, the dashboard reads the selected
workspaces on entry, refresh, visibility return and every minute. Scope and
per-scope `lastVisitedAt` are local to the client. Movement counts threads whose
latest run completed after the baseline and loaded outbound records updated
since then, not all historical turns or verified sends. Offline, unreadable,
invalid, truncated and missing are not zero-valued business results.

Paths below are relative to each physical checkout. Producers are optional;
the dashboard does not install collectors, write approvals into the repo or
modify authority. A thread response is delivery to T3, not proof of board
authorization, execution, or delivery to a customer.

| Source                                              | Accepted data                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| --------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `core/always-on.md`, `state/company-state.json`     | Lightweight active core-company discovery probe. Only active companies carrying `agent-company-core` (excluding personal routers with `registry.toml` and inactive companies with `live_business_authority_activated: false`) appear in the switcher and **All Companies**.                                                                                                                                                                                                                                                                    |
| `decisions/*.md`                                    | v2 / v2.2 fenced ` ```json decision ` block (`status`, `version`/`presented`/`prepared`, `origin`, `quick`, `urgent`, `lane`, `reversibility`, `readyAt`, `publishAt`, `task`, `commit`, `artifact` with typed `post`/`email`/`page`/`choices`/`diff` preview, `reviews[]`, `preview`, `copy`, `images`, `choices`, `items`) plus Layer 0 body, `## Depth 1`, `## Depth 2`; also parses legacy Klarkladde bullet-header decision records safely without confusing unsent replacement drafts for open asks. Reads newest 60 files per checkout. |
| `departments/*/STATE.md`                            | Live department status cards (auto-discovered subdirectories) plus inbox and queue counts. Shown in the **Teams** tab alongside top-level live running threads (with collapsed sub-agent counts) and scheduled routines.                                                                                                                                                                                                                                                                                                                       |
| `lead/PLAN.md`, `VISION.md`, `lead/go-to-market.md` | 3-horizon company plan (Pulse, Bottlenecks, 2-Week Plan, 2-Month Plan, Overall Direction), vision, and go-to-market positioning rendered via `FounderMarkdown` (inline AST renderer supporting ` ```visual ` SVG/HTML diagrams, ` ```mermaid ` diagrams, `[x/y]` progress bars, and signed local workspace images) in the **Plan** tab; ClickUp business-plan pointers open externally.                                                                                                                                                        |
| `lead/NON-GOALS.md`, `AUTHORITY.md`                 | Authority guardrails in a 3-column comparison (**Agents decide** / **Waits for you** with spending allowance and reserved items / **Goes out on its own**), board attribution, optional `## Timed auto-approve lanes` (lines inside code fences ignored), and standing non-goals shown in the **Authority** tab with inline lead-thread steering.                                                                                                                                                                                              |
| `lead/missions/*.md`                                | Active mission cards (`# <title>`, status, owner, optional thread binding, `## Outcome`, `## Now`, `## Next`). Shown in the **Plan** tab.                                                                                                                                                                                                                                                                                                                                                                                                      |
| `DECISIONS.md`, `docs/DECISIONS.md`                 | Company decision log (both Markdown table and dated `##` section formats). Shown in the **Catalog** tab alongside visual past-decision cards, unchanged-approval delegation streaks (open and partial decisions excluded), outbound receipts, and recently completed runs.                                                                                                                                                                                                                                                                     |
| `lead/STATE.md`                                     | Optional executive lead state (`## Lead thread` explicit `origin` pointer for silent reply routing without relying on thread titles).                                                                                                                                                                                                                                                                                                                                                                                                          |
| `board/pending/*.json`                              | Legacy pending records: `ref`, a `question`, `title`, `material` or `work`; optional `body`, `version`, `choices` (strings), `kind: "errand"`, `urgent`, `deadline`, images and thread binding. Only open/pending/waiting records or records without a status.                                                                                                                                                                                                                                                                                 |
| `board/outbound.jsonl`                              | One object per line: `type`, `ref`, `at` (timestamp), `lane`, `state`. Last line per ref wins. Optional `receipt`, `title`, `subject`, `from`, `to`, `body`, `autonomous: true` or `mode: "autonomous"`. A verified badge requires a receipt.                                                                                                                                                                                                                                                                                                  |
| `state/operations/*.json`                           | Existing operations.py `id`, `target`, `updated_at`, `status`, optional provider result, log ID, authorization, fingerprint and history. No invented message body, thread, lane or autonomy.                                                                                                                                                                                                                                                                                                                                                   |
| `board/metrics.json`                                | Array or `{ "metrics": [...] }`. Each reading has `label` and numeric `value`; optional `unit`, `previous`, `quality`, `asOf` and `source`. Separate definition and reading rows (also JSON lines) join on `id` inside one file only. No cross-company totals.                                                                                                                                                                                                                                                                                 |

Bind a row with `origin: { environmentId, projectId, threadId }` or a local
`threadId` / `thread`. Missing, mismatched and unavailable thread bindings
never fall back to another project. Decision replies are **prefill -> explicit Send**
(never 1-click blind dispatch), support native T3 voice dictation, attach Git SHA-1
`Seen: <path>@<blob>` receipts for the exact fetched image, artifact media, and copy-section bytes shown,
and render pinned 40-char `commit` SHAs via stock `reviewEnvironment.diffPreview`
("Single-commit diff (vs first parent)"). Live timers read `scheduledTasks.subscribe`
and **Stop timer** only disables verified dedicated one-time (`once`) tasks bound to the
decision's thread while sending a contextual stop message to the thread (no Resume button).
Multi-checkout decision copies merge using live VCS provenance (`isDefaultRef`,
`hasWorkingTreeChanges`, `aheadCount`, `behindCount`) and surface conflicts instead of guessing.
The dashboard performs **zero workspace file writes**.

Stock directory listings have no modification times. To avoid thousands of
round trips on entry, the first page reads 24 records per checkout, four at a
time. Newly seen files take priority, then dates in names. **Load more operations**
adds 48. Loaded cards sort by the timestamps inside the records. The partial
history notice matters: this is not a complete audit until all pages are loaded.

**Stop or correct** in Catalog sends a thread message to the lane's originating thread
(or tells you to ask the lane owner directly when no thread is bound); it never
writes `board/holds.json` or mutates workspace files.

## Attach to a new release

Use the repository's pinned Node and pnpm (initially 26.14.0 / 12.26.0),
Vite+ and the upstream Linux build prerequisites. On a fresh checkout, configure
`origin` as the private fork and `upstream` as `https://github.com/pingdotgg/t3code.git`.

```sh
git switch fork/founder-dashboard
scripts/fork/sync-upstream.sh --merge
```

Use `--merge` for a shared branch to keep a normal push. Omit it for a local
rebase; that rewrites history. The script refuses dirty trees or other branches,
fetches `upstream/main`, prints changes to upstream files, installs frozen
dependencies and runs changed-file checks, both catalogs, targeted tests and
shell syntax checks. It never switches `main`, pushes or opens a PR. If needed
use `git merge --abort` or `git rebase --abort`. After resolving a conflict,
repeat verification. Check protocol, grants, sidebar, asset URLs, updater and
public Connect configuration on every update. Push only the reviewed branch
to `origin`; coordinate any rewritten history before using a lease.

## Build and verify

If the pinned tools are missing, a project-external bootstrap (no global install):

```sh
tools="$HOME/.cache/t3code-founder-tools"
npm install --prefix "$tools" --no-audit --no-fund node@26.14.0 pnpm@12.26.0 vite-plus@1.9.0
export PATH="$tools/node_modules/.bin:$PATH"
```

From the repository root:

```sh
vp i --frozen-lockfile
export PATH="$PWD/node_modules/.bin:$PATH"
(cd apps/web && pnpm exec playwright install --only-shell chromium)
vp run check:changed upstream/main --concurrency 2 --compact
(cd apps/web && node node_modules/gt/bin/main.js generate --config src/founder-dashboard/gt.config.json --check)
vp test run apps/web/src/founder-dashboard/dashboard.logic.test.ts apps/desktop/founder-dashboard/desktop.test.ts apps/desktop/src/updates/DesktopUpdates.test.ts
scripts/fork/build-linux.sh
```

For new strings run the catalog command without `--check` and translate the
new entries in the fork directory. `build-linux.sh` calls `pnpm dist:desktop:linux`.
On rolling Arch with glibc newer than 2.39 it uses `curl`, `sha256sum` and
`dpkg-deb` to stage two pinned Ubuntu 24.04 packages in a disposable compiler
sysroot. Nothing is installed system-wide. This keeps the upstream ELF ceiling
intact for rebuilt node-pty. If the mirror rotates the packages, refresh the
pins and hashes together or build on Ubuntu 24.04. Upstream's build can
regenerate `apps/desktop/src/preview/AnnotationStyles.generated.ts`; inspect
that change and keep unrelated generated drift out of the fork.

Smoke-test the **packaged** renderer against stock T3 on loopback with isolated
homes and a free Replay provider, never the active T3 data directory. Use two
environments: answer one question, check the other is still pending, verify
steering and file read-back, inspect light/dark layouts and check the console.
Test an empty project too. Direct WebSocket tests do not test a real Connect
account, the relay or the MacBook's graphical session.

## MacBook only · after review

The target is `kbmac16@macbook-pro`, Arch Linux x86_64, not macOS. The scripts
expect Bash, SSH, one Hyprland session, `jq`, `flock` and a normal executable at
`/home/kbmac16/.local/share/t3code/T3-Code.AppImage`. Close extra T3 windows.
Keep the existing desktop profile and local-environment preference: when
`t3 serve` owns the same T3 home, use T3's existing service connection, **not**
a second local backend. Neither script touches the service, pairings or T3 home.

```sh
image=release/T3-Code-0.1.17-x86_64.AppImage  # use the reviewed release's actual name
scripts/fork/deploy-macbook.sh --dry-run "$image"
scripts/fork/rollback-macbook.sh --dry-run
# After review only:
scripts/fork/deploy-macbook.sh "$image"
```

Dry runs are local, without SSH. Omit the image on a live deploy to build first.
The installer checks host/account/architecture, locks the installation directory,
streams to `T3-Code.AppImage.new` and checks SHA-256. It preserves the original
inode once as `T3-Code.AppImage.stock-backup` without replacing any backup.
Hyprland closes the matching desktop window normally, waits for exit, atomically
renames the new file and relaunches on Wayland. Check the dashboard and existing
connections after restart; detecting a window does not prove authentication.

**Rollback in one command** (no build or upload; actual restart time varies):

```sh
scripts/fork/rollback-macbook.sh
```

This restores the stock backup through the same atomic swap and restart, keeping
the backup. It does not roll back profile or workspace changes. If SSH drops or
the window check fails, inspect the installed image and desktop before retrying;
the swap may have succeeded. Do not stop a server to fix a desktop launch.
