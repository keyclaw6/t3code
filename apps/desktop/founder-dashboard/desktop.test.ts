import { assert, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import { DesktopManagedPolicy } from "../src/app/DesktopManagedPolicy.ts";
import { DesktopUpdatePolicy, layer } from "../src/updates/DesktopUpdatePolicy.ts";
import { withConnectDefaults } from "./connect.ts";

it.effect("disables the release updater even on an unmanaged desktop", () =>
  Effect.gen(function* () {
    const policy = yield* DesktopUpdatePolicy;
    assert.equal(policy.mode, "off");
    assert.include(policy.message ?? "", "Founder Dashboard");
  }).pipe(
    Effect.provide(layer),
    Effect.provideService(DesktopManagedPolicy, { read: Effect.undefined }),
  ),
);

it("uses the built-in public Connect deployment without mixing in custom settings", () => {
  const defaults = withConnectDefaults({});
  assert.isTrue(
    Boolean(
      defaults.T3CODE_RELAY_URL &&
      defaults.T3CODE_CLERK_JWT_TEMPLATE &&
      defaults.T3CODE_CLERK_PUBLISHABLE_KEY,
    ),
  );
  const custom = { T3CODE_RELAY_URL: "https://example.invalid" };
  assert.strictEqual(withConnectDefaults(custom), custom);
});
