# Handoff: genui fork work, 2026-12-05

Where the `joshuacoles` customisation of paseo-plugin-genui stands, and what to pick up next.

## Setup

- **Remotes**: `origin` is the fork (`git@github.com:joshuacoles/paseo-plugin-genui.git`); `upstream` is `anh-chu/paseo-plugin-genui`. Local `main` tracks `upstream/main` (at `cd50b2a`, v0.3.3).
- **`joshuacoles`** is upstream main plus these customisations. It is checked out in the primary checkout, `/home/apps/checkouts/paseo-plugin-genui`, which is the folder Paseo loads the genui plugin from.
- **Work happens in a worktree branch** (this one: `findings-show-parsed` in `~/.paseo/worktrees/3rzp68f8/naive-lynx`). It reaches `joshuacoles` only through the ship script.
- **Shipping**: commit, then `npm run ship:local`. It refuses uncommitted work, runs `tsc --noEmit` and the whole vitest suite, checks the plugin checkout is clean and can fast-forward, fast-forwards it, reloads the plugin and waits for "Plugin ready". If it prints `SHIP STOPPED`, fix the cause and run it again. Don't chain test, commit and ship by hand.
- **Pushing to the fork** is a separate step, and only when asked: `git -C ~/checkouts/paseo-plugin-genui push origin joshuacoles`.
- **Versions**: the Paseo app and daemon are on 0.19.x. genui builds against plugin SDK 0.19.1 types and declares `paseo >= 0.19.0` (the fork isn't upstreamed whole; any upstream work would be patches cut from it).

## State of the branch

`joshuacoles` is 50 commits ahead of upstream main (counting this handoff), and the fork (`origin/joshuacoles`) has all of it.

| Area | Commits | State |
|---|---|---|
| Table columns on native | `c1bf4b7` | Done |
| Findings: fix, status, verdict, sort, cap; select, comment, IDs; settled statuses lead | `6818c52` `6c097a3` `d787383` | Done, checked by the user |
| Changes / Commits / PullRequest: uncommitted work, no demo data, untracked files, upstream base, gh errors, full PR card, tests | `6e4a47e` | Done |
| jj workspaces and detached HEAD: revsets, change IDs, PR by bookmark, never snapshots (`@` read from disk), "unrecorded edits", graph drawn with paseo-jj's lane layout and canvas | `d787383` `2fdca45` `9d5fceb` `6e83f9f` | Done; tried on the auction repo, read-only |
| Charts on SVG: line, area, stacked, bar (signed, horizontal for long names), scatter, radar, funnel, heatmap, sparkline, gauge, table view, palette; tables sort and align | `412e7e2` … `293b2f6` | Done, checked on laptop and iPhone |
| File references through Paseo's own file viewer, inside and outside the workspace, at their line | `a109ba1` `4efe9b2` | Done, checked on laptop and iPhone (needs app and daemon on 0.19) |
| Built against plugin SDK 0.19.1; `requirements.paseo >= 0.19.0`; pre-0.19 fallback removed | `f6e274e` `c538837` | Done |
| Review of the remaining components: 52 findings fixed in 19 tickets (see below) | `fc7d20c` … `9e2940b` | Done, checked on iPhone |
| Syntax colouring in Code and Snippet; Steps alignment; Map tile loading | `18e5f54` | Done, checked on iPhone |
| Ship script | `1996003` | Done |

## File references

A `File` chip, and every other file location (Findings, stack frames, Acceptance evidence), opens Paseo's file viewer the way chat links do: `client.workspaceLayout(workspaceId).open({ panelId: "paseo/file", params: { path, lineStart } })`, or `paseo/files` with `reveal` for a folder (`TimelineBlockItem.openFile` in `client/live-ui.tsx`). The daemon resolves the written path first (`genui.resolve_file`, `resolveFileTarget` in `server/data-source.ts`): relative to the workspace root, `$BB_THREAD_STORAGE/…`, `~/…` or absolute; relative inside the workspace, absolute outside, as Paseo expects.

The "needs 0.19" popup after upgrading was not a version problem: a fresh agent handle on the daemon has no snapshot until `refresh()`, so the workspace ID read as null (`resolveAgentPlace` now refreshes and caches).

## Component review (2026-12-05)

Four parallel reviews of the components not looked at before found 52 defects. They were filed as tk tickets under epic `ppg-68e3b` (`TICKETS_DIR=~/.tickets`, run tk from the primary checkout so IDs get the `ppg-` prefix), all closed, each shipped on its own commit. The themes:

- **State seeded from a streaming reply** (`da19c0a`): a block stays mounted while its reply streams, so state read once took the half-written spec's value. `usePersistedState` and the new `useSeededState` (`client/runtime.ts`) follow their starting value until the user changes it. Prefer them to `useState(propsDerived)` in components.
- **iOS two-label rows** (`049ae99`): React Native doesn't shrink text by default; the first label in a `space-between` row needs `flexShrink: 1`.
- **Lists cut short** (`761b479`): `MoreRow` (`client/node-renderer.tsx`) is the shared "Show N more" row; Tests puts failures first, Coverage the worst files.
- **Cards that dropped what their parsers computed**: Provenance verdict, Acceptance proof, Roadmap/Status lateness, StackTrace causes, Decision issues, Plan risk.
- **Inputs**: Slider measures its track; Form sends what fields show (`shared/core/form.ts`), once, and only its own submit marks it Submitted; queued entries survive a send; EditableTable cells are controlled.
- **Media**: Map measures its width, draws routes, keeps pin numbers, and loads tiles two at a time with retries (an error shows in the map's corner if tiles still fail); Hotspots draws pins on the picture (`containRect`); Diagram details work in full screen and on sequence participants.
- **Syntax colouring** (`18e5f54`): `shared/logic/highlight.ts` is a dependency-free tokenizer (genui ships its sources without runtime dependencies) for JS/TS, Python, Ruby, Rust, Go, shell, SQL, the C family, JSON, YAML/TOML and CSS, with GitHub's light and dark colours.

There are still no component tests in this repo: renderer changes are checked by `tsc` and on a device; logic pulled into `shared/` has unit tests.

## Parked work

- **The `soft-ferret` worktree** (`fix-mobile-table-text-alignment`) holds uncommitted work the user found less effective: genui's own file-viewer modal, and loading files from the main checkout of a git worktree. Kept on purpose; don't delete it without asking. Paseo's file viewer may make it unnecessary.
- **Upstream branch** `feat/task-cards-via-tasks-renderer` (anh-chu): not merged. It depends on a Paseo change (discussion #8822).

## Known limits and ideas

- **Commits in jj** shows `@`'s last recorded commit ID and "empty" flag; disk edits are flagged as "unrecorded edits". Same behaviour as paseo-jj.
- **Opening a commit in a jj graph** goes by change ID, so a divergent change errors in the card.
- **Charts**:
  - pie stays a list of share bars (on purpose);
  - phone interaction is tap-and-drag through a transparent SDK horizontal scroller (`TouchScrubber` in `client/components/data.tsx`), which keeps Paseo's sidebar swipe off the chart;
  - on the web, charts are DOM SVG; on phones, SVG through the plugin `Icon` in a clipped square (`squareSvg`);
  - interactive phone charts could later move to PR #11943 (`HtmlFrame`) or #4749 (`SvgXml`) if either lands.
- **Inline UI blocks**: the compiler rejects `Chart` series given as `{values, tone}` objects, although the renderer and catalog support them. Worth aligning.
- **Not built**: Compare's wipe/blink/pixel diff and Transcript's word-seeking were promised by the catalog but never existed; the catalog now describes side-by-side images and per-track WER. Environments shows no changes or PR.
- **The Map's tile failure on the phone** was fixed by restructuring the loader, but the root cause was never seen directly; if tiles go missing again, the map now prints the error.
- **No upstream PR** has been opened for any of this.

## Verifying charts without a device

The chart renderers are pure functions in `shared/logic/svg-chart.ts`, tested in `svg-chart.test.ts`, including against Paseo's `findSvgIconProblem`.

To look at them, the scripts used were in `/tmp/opencode` and won't survive a reboot:

- `render.mts` and `cases-*.mts`: render chart cases to SVG.
- `resvg/render.cjs`: turns the SVGs into PNGs with `@resvg/resvg-js`. ImageMagick ignores `fill-opacity`, so don't trust it for these.

Rebuild them if needed: an `npx tsx` script that calls the chart functions, plus resvg.

## Memory

Claude's project memory (`~/.claude/projects/-home-apps-checkouts-paseo-plugin-genui/memory/`) records the ship-only-when-green rule, this fork setup and the tk `ppg-` prefix.
