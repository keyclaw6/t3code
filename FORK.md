# Founder Dashboard · private T3 Code build

The fork is **just the Linux x64 desktop client** for this deployment. Keep `main`
upstream-only. Work and push on `keyclaw6/t3code:fork/founder-dashboard`, not the
upstream project. Do not copy a server to the other machines.

Open **Founder Dashboard** in the bottom-left utility strip to reopen the last
scope. With **Settings → Labs → Boring sidebar (group by project)** enabled,
right-click a project folder and choose **Founder Dashboard** to focus that
project. Back returns to T3. The badge counts live
waiting threads across projects, not files: opening the dashboard adds
questions recorded in files to **Needs you**. No demo records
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

The Autonomous shelf (26 December 2026) added these hooks: `Sidebar.tsx` (split the list, share the older
pages, draw the shelf), one condition in `sidebar/SidebarThreadRow.tsx`, one in
`ThreadNotificationCoordinator.tsx`, a header count that may be empty in `sidebar/SidebarListMarkers.tsx`,
and a `shell` override in `apps/web/test/fakeEnvironment.ts` for its test.

`DesktopUpdates.getAutoUpdateDisabledReason` honors that policy before checking
or installing stock releases. This also covers remote desktop-update requests.
Do not rely on or change `update.lock`. This is a manual-update build, not a
block on external package managers or on updates to unrelated servers. No
server, RPC, provider, generated route, dependency, lockfile or service edits.

## The Autonomous shelf

The last line of the sidebar, `Autonomous`, holds the threads agents run between themselves, so his own
list is only his. `autonomous.ts` has the rule, `AutonomousShelf.tsx` the drawing.

- His are the threads he started, the ones he pinned, and the ones he wrote in with the thread open. T3 does
  not say where a message was written, so "open" is an open in the twelve hours before it; an answer from
  the board records none. When agents reopen a conversation he was done with, it is theirs again until he
  writes. Everything else is autonomous, in every project: much of the companies' work runs in
  repositories without the core, and in none.
- No tag and nothing for agents to remember, except one thing the core tells them: pin a session he asked
  for (`collaboration`), or it stands here until he writes in it.
- Closed, it shows the number not finished, the thread he has open, and any thread that has stopped for
  his answer, with **1 waiting for you** in the line. Open, it lists what is not finished; finished ones wait
  behind **Show 25 finished**, read from the same older pages as Settled. Settled lists only his own, and shows
  no number while servers hold back older threads, since they do not say whose those are.
- The shortcuts for the next thread, and the numbered ones, stay among his own threads.
- Their finished and failed runs send no notification from this app. A question still does. The phone app
  is T3's own and knows none of this.
- One he snoozes waits under Snoozed and comes back to his list when it wakes, until he has looked at it.
- One list item outside the sorted list, last by CSS order, so T3's drag code is untouched. In the page it
  stands before **Show more** under Settled, so the arrow keys reach that button last.
- The servers send the 25 newest settled threads and pages of 25 after that, without saying whose they
  are, so filling Settled with his own can read many pages. If that gets slow, the split belongs in
  the server (upstream).

## The four pages

Each page answers one question of the founder's, and nothing else gets a page:

- **Overview** (`Overview.tsx`): what to begin with, as at most a few cards, and the rest by kind.
  Then where the company stands: its numbers, goals, what is in the way and whose move it is, the next
  two weeks and what just finished. With several companies: one card each, side by side.
- **Needs you** (`NeedsYou.tsx`, `DecisionCard.tsx`, `Batch.tsx`): the list on the left, which scrolls on
  its own, one question on the right. Read from the top: what it is about, the reason in one line that
  opens for more, the exact mail, post or picture, and his answer beside it.
- **Past** (`Past.tsx`): what happened, by day: his answers, results, what went out. A series from one
  team in a day is one line that opens. Routine bookkeeping is counted, not listed.
- **Company** (`Company.tsx`, once one company is picked): plan, teams, rules.

How he answers:

- Every text can be changed where it stands (`Editable` in `DecisionArtifact.tsx`), also a mail's To, Cc
  and Subject. The message carries the whole text as he left it, a mail's fields included, so no agent
  has to apply a change.
- A question with several `items` is one answer (`readBatch` in `board.ts`). Each piece has its own Yes,
  Edit, Comment and No (`PieceAnswer` in `Batch.tsx`), and a yes or no to all covers the pieces without
  one. A comment alone sends the piece back to him changed; with a yes it goes out once that is done. What
  he has not come to stays open. All of it is one message with a line for each piece.
- Choosing never sends. Send says what will be sent. His changes to a text go with every answer but a
  no, and only a yes or a change makes them approved.
- A mail, message, invitation or call stands under what came before it (`Before.tsx`, from the question's
  `## Before this`): a summary, then the one or two earlier messages that matter, ours to the right.
- What he has begun is kept on the device until it is sent (`readDrafts` in `local.ts`). When a text he
  answered comes back, "What is new since you answered" compares it with what he last saw (`Changes.tsx`).

One way to talk back (`Feedback.tsx`): select any text and comment, or write in the bar under the
page. Comments go to the company's recorded lead thread, else its newest conversation, one message
per company (`formatFeedback` in `board.ts`). On Needs you, selected text joins the answer instead,
with the name of the piece it stands in.

Pictures, so he sees the state instead of reading about it:

- `Pictures.tsx` draws the plan's `visual units`, `trend`, `funnel` and `budget`, `FounderMarkdown.tsx`
  the other blocks, Mermaid and `![](…)` pictures, everywhere a text is shown. The agents' guide to them
  is the core's `skills/lead/assets/visuals.md`.
- The sentence above a drawing is its headline. What a section says besides its drawings stands under them,
  and Company ends with the whole plan, so nothing an agent wrote is lost.
- A result in `board/happened.md` may carry a small picture, and the question whose answer led to it.
- What the timer released because he had not answered (`autoApproved` in the decision file) stands under Past
  with its own **Without you** button, and on Overview as "Released without you". The record is not proof
  that anything went out.
- What a decision was `expected` to lead to stands beside the question, and comes back with what happened
  (`turnedOut`) on the day the agents looked: on **Overview** for 14 days, and under **Past**.

What agents write is checked where they write it: the core's `tools/board.py` reads the files as this
board does, and each project's check runs it. A change to what the board reads changes that tool too.
Both read the same golden cases (`core/tools/fixtures/decisions-fixtures.json`).

`board.ts` holds the reading rules without React (tests: `board.test.ts`); `scope.ts` the queue.
Rules worth keeping:

- He is the blocker (`findStandstill` in `scope.ts`) when work stands still until he acts: after 3 days
  where the plan names him and links the question, after 14 where only the question's `blocks` says so,
  never while agents hold a newer unsent version or a timer runs. These come before everything but what
  is due by tomorrow: a panel on Overview, a group in Needs you, a strip on the question, and their
  number in red on the sidebar button. Keep it rare, or he learns to look past it. The core's
  `tools/board.py --due` has the same rule, for the one message the lead sends about each (`told`).
- He has waited since the last time a piece came before him without his answer (`waitsSince`): the latest
  of `readyAt`, his last answer to it and an optional day `since`. `board.py` counts the same way, and
  both test files hold the same cases; the days on a card, the order by age and the red count follow it.
- What to begin with (`buildAttentionQueue`): a date within seven days, then an agent that has stopped,
  then the company's own ranking, then other dates, then age. Only a long list needs a beginning.
- The reason is the question's `## Why`. Evidence, numbers and the raw record are the agents' notes.
- A conversation an agent finished and left open is his turn (`isOpenTurn`): agents settle theirs
  when nothing is left. Pinned, snoozed, scheduled and lead conversations do not count.
- A question file nobody can act on (unreadable, or different on two machines) is the agents' to
  repair. It sits under the list with one click to ask for it, not in his queue.
- A routine that is switched off is a choice, not a warning. Only a failed one is shown as a fault.

### Not decided, and not tried

Ideas he has seen and not answered (25 December 2026); build none of them unasked: handing a question to
Søren with one click, the board on his phone, a picture attached to a comment. He rejected a page for each
meeting. The microphone has not been tried on the MacBook, and the board there has been started, not
clicked through.

### Preview the board

The real components on this machine's company files and thread lists, with every send recorded on
`window.sent` instead of delivered:

```sh
python3 scripts/fork/preview/fixture.py ~/Projects/klarkladde ~/zynexbot  # company roots, once a day
(cd apps/web && node ../../scripts/fork/preview/serve.bench.mjs)
# http://127.0.0.1:5799/board?theme=<name in ~/.t3/userdata/themes>&accent=<hex>&company=<project id>
# &open=<thread title> shows that conversation as waiting for him, &fail makes every send fail,
# &button draws the sidebar button in the corner.
```

## What is live

T3 streams thread state. While visible, the dashboard reads the selected
workspaces on entry, refresh, visibility return and every minute. While it is closed, its
button counts the waiting questions every five minutes (`QuestionWatch`), from the same files. Scope and
the time of the last visit are local to the client, as is the list of what he
sent from the board (the latest 100, shown under Past). Offline, unreadable,
invalid, truncated and missing are not zero-valued business results.

Paths below are relative to each physical checkout. Producers are optional;
the dashboard does not install collectors, write approvals into the repo or
modify authority. A thread response is delivery to T3, not proof of board
authorization, execution, or delivery to a customer.

| Source                                              | Accepted data                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| --------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `core/always-on.md`, `state/company-state.json`     | Lightweight active core-company discovery probe. Only active companies carrying `agent-company-core` (excluding personal routers with `registry.toml` and inactive companies with `live_business_authority_activated: false`) appear in the switcher and **All Companies**.                                                                                                                                                                                                                                                                     |
| `decisions/*.md`                                    | v2 / v2.2 fenced ` ```json decision ` block (`status`, `version`/`presented`/`prepared`, `origin`, `quick`, `urgent`, `lane`, `reversibility`, `readyAt`, `publishAt`, `task`, `commit`, `artifact` with typed `post`/`email`/`page`/`choices`/`diff` preview, `reviews[]`, `preview`, `copy`, `images`, `choices`, `items`) plus Layer 0 body, `## Depth 1`, `## Depth 2`; also parses legacy Klarkladde bullet-header decision records safely without confusing unsent replacement drafts for open asks. Reads newest 400 files per checkout. |
| `departments/*/STATE.md`                            | The department and its own notes (**Company**, Teams). What it achieved comes from `board/happened.md`, matched on its name.                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `lead/PLAN.md`, `VISION.md`, `lead/go-to-market.md` | 3-horizon plan. **Overview** draws its `visual` blocks and reads bottlenecks written as `1. **Title:** text. *Unblocks:* text` ("your" in the last part makes it his move). Key numbers a goal already shows are left out. **Company** shows the full text through `FounderMarkdown`.                                                                                                                                                                                                                                                           |
| `board/rules.md`                                    | The rules in one plain line each, under `## Agents decide`, `## Goes out without you` and `## Waits for you` (**Company**, Rules).                                                                                                                                                                                                                                                                                                                                                                                                              |
| `lead/NON-GOALS.md`, `AUTHORITY.md`                 | The full rules word for word, the spending limit and what he said never to do (**Company**, Rules).                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `lead/missions/*.md`                                | Big jobs under way (`# <title>`, `## Now`, optional thread binding), in **Company**, Plan.                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `DECISIONS.md`, `docs/DECISIONS.md`                 | Standing decisions (Markdown table or dated `##` sections), folded at the end of **Past**.                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `lead/STATE.md`                                     | Optional executive lead state (`## Lead thread` explicit `origin` pointer for silent reply routing without relying on thread titles).                                                                                                                                                                                                                                                                                                                                                                                                           |
| `board/pending/*.json`                              | Legacy pending records: `ref`, a `question`, `title`, `material` or `work`; optional `body`, `version`, `choices` (strings), `kind: "errand"`, `urgent`, `deadline`, images and thread binding. Only open/pending/waiting records or records without a status.                                                                                                                                                                                                                                                                                  |
| `board/outbound.jsonl`                              | One object per line: `type`, `ref`, `at` (timestamp), `lane`, `state`. Last line per ref wins. Optional `receipt`, `title`, `subject`, `from`, `to`, `body`, `autonomous: true` or `mode: "autonomous"`. A verified badge requires a receipt.                                                                                                                                                                                                                                                                                                   |
| `state/operations/*.json`                           | Existing operations.py `id`, `target`, `updated_at`, `status`, optional provider result, log ID, authorization, fingerprint and history. No invented message body, thread, lane or autonomy.                                                                                                                                                                                                                                                                                                                                                    |
| `board/happened.md`                                 | `- 2026-12-23 11:11 \| Marketing \| Guide 18 is live. \| https://…`: one plain line per result, added by the run that achieved it. The source of **Past** and "Just finished". On a day told this way, bare agent runs are only counted.                                                                                                                                                                                                                                                                                                        |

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

Every comment, correction and answer is a thread message; the board never writes `board/holds.json`
or any other workspace file.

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
intact for rebuilt node-pty. They come from Launchpad, which keeps every version. To move on, refresh the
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
