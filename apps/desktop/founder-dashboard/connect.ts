import {
  CLERK_PUBLISHABLE_KEY,
  CLERK_RELAY_JWT_TEMPLATE,
  RELAY_URL,
} from "../../mobile-nitro/src/cloud/config.ts";

// Source builds lack release CI's public Connect settings. Never mix two deployments.
export function withConnectDefaults(env: Record<string, string | undefined>) {
  if (env.T3CODE_RELAY_URL || env.T3CODE_CLERK_PUBLISHABLE_KEY || env.T3CODE_CLERK_JWT_TEMPLATE)
    return env;
  return {
    ...env,
    T3CODE_CLERK_PUBLISHABLE_KEY: CLERK_PUBLISHABLE_KEY,
    T3CODE_CLERK_JWT_TEMPLATE: CLERK_RELAY_JWT_TEMPLATE,
    T3CODE_RELAY_URL: RELAY_URL,
  };
}
