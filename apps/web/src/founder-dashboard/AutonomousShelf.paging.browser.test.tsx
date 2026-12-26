import { createMemoryHistory } from "@tanstack/react-router";
import { ORCHESTRATION_V2_WS_METHODS } from "@t3tools/contracts";
import { DEFAULT_CLIENT_SETTINGS } from "@t3tools/contracts/settings";
import type * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Stream from "effect/Stream";
import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import "~/index.css";

import { AppRoot } from "~/AppRoot";
import * as primaryAuth from "~/environments/primary/auth";
import { __setClientSettingsForTests } from "~/hooks/useSettings";
import { getRouter } from "~/router";
import {
  answerRpc,
  ENVIRONMENT_ID,
  installFakeEnvironment,
  PROJECT_ID,
  shellOf,
  threadWithHistory,
  type FakeDriver,
  type FakeThread,
} from "../../test/fakeEnvironment";
import { render } from "../../test/render";

// oxlint-disable-next-line t3code/no-mock-soup-in-tests -- the whole app on the fake environment, as the sidebar tests beside it
vi.mock("~/environments/primary/auth", { spy: true });
// oxlint-disable-next-line t3code/no-mock-soup-in-tests -- the whole app on the fake environment, as the sidebar tests beside it
vi.mock("~/components/ThreadRouteView", () => ({ ThreadRouteView: () => null }));

// oxlint-disable-next-line t3code/no-mock-soup-in-tests -- the whole app on the fake environment, as the sidebar tests beside it
vi.mock("../../../../packages/client-runtime/src/connection/driver.ts", async (importOriginal) => {
  const [actual, { fakeDriver }, Layer] = await Promise.all([
    importOriginal<{ readonly ConnectionDriver: Context.Key<unknown, FakeDriver> }>(),
    import("../../test/fakeEnvironment"),
    import("effect/Layer"),
  ]);
  return { ...actual, layer: Layer.succeed(actual.ConnectionDriver, fakeDriver) };
});

const AT = DateTime.makeUnsafe("2026-03-17T19:12:28.000Z");
const named = (title: string, shell: NonNullable<FakeThread["shell"]>): FakeThread => ({
  ...threadWithHistory(title.toLowerCase().replaceAll(" ", "-"), 1),
  title,
  shell,
});
const agents = {
  createdBy: "agent",
  creationSource: "mcp",
  latestUserAuthoredMessageAt: null,
} as const;
const settled = { settledOverride: "settled", settledAt: AT } as const;

const his = named("Website chatbot", {});
const nightly = named("Nightly run", agents);
const rows = () =>
  [...document.querySelectorAll<HTMLElement>("[data-thread-item]")].map((row) =>
    row.dataset.threadItem?.split(":").at(-1),
  );

// This server holds older threads back, so the test has a connection, and a file, of its own.
it("reads older finished runs from the server, and keeps his own under Settled", async () => {
  const older = [
    named("Old review", { ...agents, ...settled }),
    named("Older review", { ...agents, ...settled }),
    named("His older job", settled),
  ];
  const cut = "2026-03-18T00:00:00.000Z";
  const counts = [{ projectId: PROJECT_ID, count: older.length }];
  using _shell = answerRpc(ORCHESTRATION_V2_WS_METHODS.subscribeShell, () =>
    Stream.concat(
      Stream.fromIterable([
        {
          kind: "snapshot",
          snapshot: {
            schemaVersion: 1,
            snapshotSequence: 1,
            projects: [
              {
                id: PROJECT_ID,
                title: "render",
                workspaceRoot: "/workspace/render",
                repositoryIdentity: null,
                defaultModelSelection: null,
                scripts: [],
                createdAt: cut,
                updatedAt: cut,
              },
            ],
            threads: [his, nightly].map(shellOf),
            archivedThreads: [],
            olderSettled: { before: cut, asOfSequence: 1, counts },
          },
        },
        { kind: "synchronized" },
      ]),
      Stream.never,
    ),
  );
  const asked: number[] = [];
  using _pages = answerRpc(
    ORCHESTRATION_V2_WS_METHODS.getOlderSettledThreads,
    ({ limit }: { readonly limit: number }) => {
      asked.push(limit);
      return Effect.succeed({
        snapshotSequence: 1,
        threads: limit === 0 ? [] : older.map(shellOf),
        counts: limit === 0 ? counts : [],
      });
    },
  );
  using _environment = installFakeEnvironment([
    his,
    nightly,
    ...older.map((thread) => ({ ...thread, olderSettled: true as const })),
  ]);
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  using _auth = vi
    .spyOn(primaryAuth, "resolveInitialServerAuthGateState")
    .mockResolvedValue({ status: "authenticated" });
  await page.viewport(1400, 900);
  const router = getRouter(
    createMemoryHistory({ initialEntries: [`/${ENVIRONMENT_ID}/${his.id}`] }),
  );
  await router.load();
  await using _screen = await render(<AppRoot router={router} />, { router: false });
  // Whose the older ones are is not known yet, so Settled claims no number.
  await expect
    .element(page.getByTestId("sidebar-settled-shelf-toggle"))
    .toHaveTextContent("Settled");
  await page.getByTestId("sidebar-autonomous-shelf-toggle").click();
  expect(asked.filter((limit) => limit > 0)).toEqual([]);
  await page.getByRole("button", { name: /^Show \d+ finished$/ }).click();
  await vi.waitFor(() =>
    expect(rows()).toEqual(["website-chatbot", "nightly-run", "old-review", "older-review"]),
  );
  await expect.element(page.getByRole("button", { name: /finished$/ })).not.toBeInTheDocument();
  await page.getByTestId("sidebar-settled-shelf-toggle").click();
  await vi.waitFor(() => expect(rows()).toContain("his-older-job"));
  await expect
    .element(page.getByTestId("sidebar-settled-shelf-toggle"))
    .toHaveTextContent("Settled1");
  // One short page ends it, for both shelves.
  expect(asked.filter((limit) => limit > 0)).toHaveLength(1);
});
