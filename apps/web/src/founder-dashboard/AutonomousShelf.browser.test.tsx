import { createMemoryHistory } from "@tanstack/react-router";
import { RuntimeRequestId } from "@t3tools/contracts";
import { DEFAULT_CLIENT_SETTINGS } from "@t3tools/contracts/settings";
import type * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "~/index.css";

import { AppRoot } from "~/AppRoot";
import * as primaryAuth from "~/environments/primary/auth";
import { __setClientSettingsForTests } from "~/hooks/useSettings";
import { getRouter } from "~/router";
import {
  ENVIRONMENT_ID,
  installFakeEnvironment,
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
const threads = [
  his,
  named("His old job", settled),
  nightly,
  named("Session he asked for", { ...agents, pinnedAt: AT }),
  named("Finished review", { ...agents, ...settled }),
];

async function openApp(route: FakeThread, given = threads, boring = false) {
  await using stack = new AsyncDisposableStack();
  localStorage.removeItem("t3code:sidebar:autonomous-expanded");
  stack.use(installFakeEnvironment(given));
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
    boringSidebarEnabled: boring,
  });
  stack.use(
    vi
      .spyOn(primaryAuth, "resolveInitialServerAuthGateState")
      .mockResolvedValue({ status: "authenticated" }),
  );
  await page.viewport(1400, 900);
  const router = getRouter(
    createMemoryHistory({ initialEntries: [`/${ENVIRONMENT_ID}/${route.id}`] }),
  );
  await router.load();
  stack.use(await render(<AppRoot router={router} />, { router: false }));
  await expect.element(page.getByTestId("sidebar-autonomous-shelf-toggle")).toBeVisible();
  return { app: stack.move(), router };
}

const rows = () =>
  [...document.querySelectorAll<HTMLElement>("[data-thread-item]")].map((row) =>
    row.dataset.threadItem?.split(":").at(-1),
  );
const toggle = () => page.getByTestId("sidebar-autonomous-shelf-toggle");

it.each([false, true])(
  "keeps the agents' own threads under one closed line (boring: %s)",
  async (boring) => {
    const { app } = await openApp(his, threads, boring);
    await using _app = app;
    expect(rows()).toEqual(["session-he-asked-for", "website-chatbot"]);
    await expect.element(toggle()).toHaveTextContent("Autonomous1");
    await expect
      .element(page.getByTestId("sidebar-settled-shelf-toggle"))
      .toHaveTextContent("Settled1");

    await toggle().click();
    await vi.waitFor(() =>
      expect(rows()).toEqual(["session-he-asked-for", "website-chatbot", "nightly-run"]),
    );
    await page.getByRole("button", { name: "Show 1 finished" }).click();
    await vi.waitFor(() => expect(rows().at(-1)).toBe("finished-review"));
  },
);

it("shows the open one, and one that has stopped for him, while closed", async () => {
  const asks = named("Agent asks", {
    ...agents,
    status: "waiting",
    pendingRuntimeRequest: {
      id: RuntimeRequestId.make("request-1"),
      kind: "user_input",
      createdAt: AT,
    },
  });
  const { app } = await openApp(nightly, [...threads, asks]);
  await using _app = app;
  await expect.element(toggle()).toHaveTextContent("Autonomous1 waiting for you");
  expect(rows()).toEqual(["session-he-asked-for", "website-chatbot", "agent-asks", "nightly-run"]);
});

it("still finds them in search and opens them from the shelf", async () => {
  const { app, router } = await openApp(his);
  await using _app = app;
  await toggle().click();
  await page.getByText("Nightly run").click();
  await vi.waitFor(() =>
    expect(router.state.location.pathname).toBe(`/${ENVIRONMENT_ID}/${nightly.id}`),
  );
  await userEvent.fill(page.getByRole("combobox", { name: "Search threads" }), "finished");
  await expect
    .element(page.getByRole("listbox", { name: "Thread search results" }).getByRole("option"))
    .toHaveLength(1);
});
