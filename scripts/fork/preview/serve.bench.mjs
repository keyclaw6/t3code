/* oxlint-disable */
// Board preview: the real Founder Dashboard on this machine's company files, with sends recorded
// instead of delivered. See FORK.md, "Preview the board".
import { execFileSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { createRequire } from "node:module";

const here = import.meta.dirname;
const web = path.resolve(here, "../../../apps/web");
const board = path.join(web, "src/founder-dashboard");
const require = createRequire(path.join(web, "package.json"));
const { createServer, loadConfigFromFile, mergeConfig } = await import(require.resolve("vite"));

// Another port shows two versions side by side.
const port = Number(process.env.PORT) || 5799;
const fixturePath = path.join(os.homedir(), ".cache/t3code-founder-preview/fixture.json");
const roots = JSON.parse(fs.readFileSync(fixturePath, "utf8")).projects.map(
  (p) => p.workspace_root,
);

const MOCKED = new Set([
  "~/hooks/useSidebarProjectGroups",
  "~/state/entities",
  "~/state/environments",
  "~/state/shell",
  "~/state/projects",
  "~/state/session",
  "~/state/server",
  "~/state/vcs",
  "~/state/review",
  "~/state/query",
  "~/state/threads",
  "~/state/use-orchestration-command",
  "~/state/use-atom-command",
  "~/assets/assetUrls",
  "~/speech/useTextFieldSpeech",
  "~/components/ui/sidebar",
  "~/components/chat/ChildThreadApprovals",
  "~/lib/sideChatPane",
]);

function inRoot(cwd, relative) {
  if (!roots.includes(cwd)) throw new Error("Not a previewed company");
  const file = path.resolve(cwd, relative);
  if (file !== cwd && !file.startsWith(cwd + path.sep)) throw new Error("Outside the company");
  if (
    /(?:^|\/)\.env|credential|secret|password|token|\.key$|\.pem$/i.test(path.relative(cwd, file))
  )
    throw new Error("Not previewed");
  return file;
}

function dataPlugin() {
  const routes = {
    "/fixture": () => fs.readFileSync(fixturePath, "utf8"),
    "/theme": (q) =>
      fs.readFileSync(
        path.join(os.homedir(), ".t3/userdata/themes", path.basename(q.get("name")) + ".json"),
        "utf8",
      ),
    "/file": (q) => {
      const file = inRoot(q.get("cwd"), q.get("path"));
      if (!fs.existsSync(file)) return JSON.stringify({ exists: false, contents: "" });
      return JSON.stringify({ exists: true, contents: fs.readFileSync(file, "utf8") });
    },
    "/list": (q) => {
      const dir = inRoot(q.get("cwd"), q.get("path"));
      return JSON.stringify({
        entries: fs.readdirSync(dir, { withFileTypes: true }).map((entry) => ({
          path: path.relative(q.get("cwd"), path.join(dir, entry.name)),
          kind: entry.isDirectory() ? "directory" : "file",
        })),
      });
    },
    "/vcs": (q) => {
      const cwd = inRoot(q.get("cwd"), "");
      const git = (...args) =>
        execFileSync("git", ["-C", cwd, ...args], { encoding: "utf8" }).trim();
      const refName = git("branch", "--show-current");
      return JSON.stringify({
        isRepo: true,
        isDefaultRef: refName === "main",
        hasWorkingTreeChanges: false,
        aheadCount: 0,
        behindCount: 0,
        headSha: git("rev-parse", "HEAD"),
        refName,
        hasUpstream: true,
      });
    },
    "/asset": (q) => fs.readFileSync(inRoot(q.get("cwd"), q.get("path"))),
  };
  return {
    name: "founder-preview-data",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = new URL(req.url, "http://preview");
        if (url.pathname === "/board") {
          const html = fs
            .readFileSync(path.join(here, "index.html"), "utf8")
            .replace("/__HERE__", here);
          void server.transformIndexHtml(req.url, html).then((page) => res.end(page), next);
          return;
        }
        const route = routes[url.pathname];
        if (!route) return next();
        try {
          res.end(route(url.searchParams));
        } catch (error) {
          res.statusCode = 500;
          res.end(String(error));
        }
      });
    },
  };
}

function resolvePlugin() {
  return {
    name: "founder-preview-resolve",
    enforce: "pre",
    async resolveId(source, importer) {
      if (!importer) return;
      if (MOCKED.has(source) && importer.startsWith(board))
        return path.join(here, "mocks/state.tsx");
      // This folder has no packages of its own; borrow the web app's.
      if (importer.startsWith(here) && !/^[./]/.test(source))
        return this.resolve(source, path.join(web, "src/main.tsx"), { skipSelf: true });
    },
  };
}

const app = await loadConfigFromFile(
  { command: "serve", mode: "development" },
  path.join(web, "vite.config.ts"),
);
delete app.config.server.proxy;
const server = await createServer(
  mergeConfig(app.config, {
    root: web,
    configFile: false,
    cacheDir: path.join(os.homedir(), ".cache/t3code-founder-preview/vite"),
    plugins: [resolvePlugin(), dataPlugin()],
    optimizeDeps: { entries: [path.join(here, "main.bench.tsx")] },
    server: {
      host: "127.0.0.1",
      port,
      strictPort: true,
      open: false,
      fs: { strict: false },
    },
  }),
);
await server.listen();
console.log(`http://127.0.0.1:${port}/board`);
