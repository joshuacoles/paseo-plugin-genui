#!/usr/bin/env bash
# Ship this branch to the genui checkout Paseo runs, only if it is green.
#
#   1. this checkout must be fully committed
#   2. typecheck and the whole test suite must pass
#   3. the plugin checkout must be clean and fast-forwardable to this branch
#   4. fast-forward it, reload the plugin, and wait for "Plugin ready"
#
# Any failure stops the script before anything is shipped; nothing here
# continues past a failed step. Usage: npm run ship:local
set -euo pipefail

say() { printf '\n== %s\n' "$*"; }
fail() { printf '\nSHIP STOPPED: %s\n' "$*" >&2; exit 1; }

src="$(git rev-parse --show-toplevel)"
cd "$src"
branch="$(git branch --show-current)"
[ -n "$branch" ] || fail "this checkout has no branch checked out"

say "1/4 committed?"
if [ -n "$(git status --porcelain)" ]; then
  git status --short
  fail "uncommitted changes in $src; commit them first"
fi
head="$(git rev-parse --short HEAD)"
echo "$branch at $head"

say "2/4 typecheck and tests"
npx tsc --noEmit || fail "typecheck failed"
npx vitest run || fail "tests failed"

say "3/4 plugin checkout"
plugin_id="$(node -p 'require("./paseo-plugin.json").id')"
target="$(paseo plugin ls "$plugin_id" --json | node -e '
  let s = ""; process.stdin.on("data", (d) => (s += d)).on("end", () => {
    const [p] = JSON.parse(s); if (!p?.path) process.exit(1); console.log(p.path);
  });')" || fail "Paseo has no plugin $plugin_id installed"
[ "$(realpath "$target")" != "$(realpath "$src")" ] || fail "this checkout is the plugin checkout; nothing to ship to"
[ -z "$(git -C "$target" status --porcelain)" ] || fail "the plugin checkout $target has uncommitted changes"
target_branch="$(git -C "$target" branch --show-current)"
echo "$target on ${target_branch:-detached HEAD}"
git -C "$target" fetch -q "$src" "$branch"
git -C "$target" merge-base --is-ancestor HEAD FETCH_HEAD \
  || fail "$target (${target_branch:-HEAD}) has commits $branch doesn't; can't fast-forward"

say "4/4 ship and reload"
git -C "$target" merge --ff-only -q FETCH_HEAD
echo "$target now at $(git -C "$target" rev-parse --short HEAD)"
since="$(date -u +%Y-%m-%dT%H:%M:%S)"
paseo plugin reload "$plugin_id" >/dev/null || fail "paseo plugin reload $plugin_id failed (the checkout was already fast-forwarded)"
for _ in $(seq 1 20); do
  if paseo plugin logs "$plugin_id" 2>/dev/null | awk -v since="$since" '$1 >= since' | grep -q "Plugin ready"; then
    say "shipped $head to $target and the plugin is ready"
    exit 0
  fi
  sleep 1
done
paseo plugin logs "$plugin_id" | tail -20 >&2
fail "the plugin didn't report ready within 20 s after reloading (the checkout was already fast-forwarded)"
