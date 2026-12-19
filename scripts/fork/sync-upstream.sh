#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
[[ $# == 0 || ( $# == 1 && $1 == --merge ) ]] || { echo "Usage: $0 [--merge]" >&2; exit 2; }
[[ $(git branch --show-current) == fork/founder-dashboard && -z $(git status --porcelain) ]] ||
  { echo "Start on a clean fork/founder-dashboard." >&2; exit 1; }
[[ $(git remote get-url upstream) =~ ^(https://github\.com/|git@github\.com:)pingdotgg/t3code(\.git)?$ ]] ||
  { echo "Expected upstream pingdotgg/t3code." >&2; exit 1; }

git fetch upstream main:refs/remotes/upstream/main
if [[ $# == 1 ]]; then
  git merge --no-edit upstream/main
else
  git rebase upstream/main
fi
echo "Changes to upstream files (+/-):"
git diff --numstat --diff-filter=MDTR upstream/main HEAD
vp i --frozen-lockfile
export PATH="$PWD/node_modules/.bin:$PATH"
vp run check:changed upstream/main --concurrency 2 --compact
(cd apps/web && node node_modules/gt/bin/main.js generate --config src/founder-dashboard/gt.config.json --check)
vp test run apps/web/src/founder-dashboard/dashboard.logic.test.ts apps/desktop/founder-dashboard/desktop.test.ts apps/desktop/src/updates/DesktopUpdates.test.ts
for script in scripts/fork/*.sh; do bash -n "$script"; done
