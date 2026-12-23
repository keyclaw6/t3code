// @ts-nocheck -- a bench outside every tsconfig: it borrows the web app's packages at run time.
/* oxlint-disable */
import "~/i18n/initializeI18n";
import "@fontsource-variable/inter";
import "~/index.css";
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { GTProvider, setLocale } from "gt-react";
import { createRoot } from "react-dom/client";
import Dashboard from "~/founder-dashboard/Dashboard";
import { applyThemeCss } from "~/themeCss";
import { applyThemePalette, installCustomTheme, parseThemeFile } from "~/themePalette";
import { loadFixture } from "./mocks/fixture";
import "./mocks/state";

const params = new URLSearchParams(location.search);
const themeFile = params.get("theme");
document.documentElement.classList.toggle("dark", params.get("mode") !== "light");
if (themeFile) {
  localStorage.removeItem("t3code:themes:v1");
  const raw = await (await fetch(`/theme?name=${encodeURIComponent(themeFile)}`)).json();
  if (params.get("accent")) {
    raw.accent = `#${params.get("accent")}`;
    delete raw.colors.focus;
  }
  const theme = installCustomTheme(parseThemeFile({ version: 1, id: "preview", ...raw }));
  applyThemePalette(theme.id, "dark");
  applyThemeCss(theme.css);
}
if (params.get("company") !== null) {
  localStorage.setItem("founder.company", JSON.stringify(params.get("company")));
}
await loadFixture();
setLocale("en");

const router = createRouter({
  routeTree: createRootRoute({ component: Dashboard }),
  history: createMemoryHistory({ initialEntries: ["/"] }),
});
createRoot(document.getElementById("root")!).render(
  <GTProvider>
    <RouterProvider router={router as never} />
  </GTProvider>,
);
