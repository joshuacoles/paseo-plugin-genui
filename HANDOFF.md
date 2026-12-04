# Handoff: genui fork work, 2026-12-04

Where the `joshuacoles` customisation of paseo-plugin-genui stands, and what to pick up next.

## Setup

- **Remotes**: `origin` is the fork (`git@github.com:joshuacoles/paseo-plugin-genui.git`); `upstream` is `anh-chu/paseo-plugin-genui`. Local `main` tracks `upstream/main` (at `cd50b2a`, v0.3.3).
- **`joshuacoles`** is upstream main plus these customisations. It is checked out in the primary checkout, `/home/apps/checkouts/paseo-plugin-genui`, which is the folder Paseo loads the genui plugin from.
- **Work happens in a worktree branch** (this one: `findings-show-parsed` in `~/.paseo/worktrees/3rzp68f8/naive-lynx`). It reaches `joshuacoles` only through the ship script.
- **Shipping**: commit, then `npm run ship:local`. It refuses uncommitted work, runs `tsc --noEmit` and the whole vitest suite, checks the plugin checkout is clean and can fast-forward, fast-forwards it, reloads the plugin and waits for "Plugin ready". If it prints `SHIP STOPPED`, fix the cause and run it again. Don't chain test, commit and ship by hand.
- **Pushing to the fork** is a separate step, and only when asked: `git -C ~/checkouts/paseo-plugin-genui push origin joshuacoles`.
- **Versions**: the Paseo app is on 0.19.0; the daemon is on **0.18.2**, waiting until the other agents finish. genui still builds against plugin SDK 0.14 types and requires `paseo >= 0.14.0`; 0.19 APIs are reached through feature detection and casts.

## State of the branch

`joshuacoles` is 24 commits ahead of upstream main. The fork (`origin/joshuacoles`) has everything up to `293b2f6`. **Not pushed:** `a109ba1` (file references) and this handoff.

| Area | Commits | State |
|---|---|---|
| Table columns on native | `c1bf4b7` | Done |
| Findings: fix, status, verdict, sort, cap; select, comment, IDs; settled statuses lead | `6818c52` `6c097a3` `d787383` | Done, checked by the user |
| Changes / Commits / PullRequest: uncommitted work, no demo data, untracked files, upstream base, gh errors, full PR card, tests | `6e4a47e` | Done |
| jj workspaces and detached HEAD: revsets, change IDs, PR by bookmark, never snapshots (`@` read from disk), "unrecorded edits", graph drawn with paseo-jj's lane layout and canvas | `d787383` `2fdca45` `9d5fceb` `6e83f9f` | Done; tried on the auction repo, read-only |
| Charts on SVG: line, area, stacked, bar (signed, horizontal for long names), scatter, radar, funnel, heatmap, sparkline, gauge, table view, palette; tables sort and align | `412e7e2` … `293b2f6` | Done, checked on laptop and iPhone |
| File references through Paseo's own file viewer | `a109ba1` | **Shipped, but needs the daemon on 0.19 (see below)** |
| Ship script | `1996003` | Done |

## Pick up here: file references

What was built (`a109ba1`):

- **Opening.** A `File` chip, and every other file location (Findings, stack frames), opens Paseo's file viewer the way chat links do: `client.workspaceLayout(workspaceId).open({ panelId: "paseo/file", params: { path, lineStart } })`, or `paseo/files` with `reveal` for a folder. The opener is built in `index.client.tsx` (feature-detected) and used in `TimelineBlockItem.openFile` (`client/live-ui.tsx`).
- **Path resolution.** The daemon resolves the written path first: new RPC `genui.resolve_file`, implemented by `resolveFileTarget` in `server/data-source.ts`. It handles paths relative to the workspace root, `$BB_THREAD_STORAGE/…`, `~/…` and absolute paths. Inside the workspace it returns the path relative to the root; outside, absolute. This is Paseo's convention (`packages/app/src/assistant-file-links/path-open.ts`). It also reports file, directory or missing.
- **The chip** is a `Pressable` now, not an `<a href>`. The raw href is what blanked the app on click.
- **Apps before 0.19** show a toast that opening needs 0.19; a missing file shows a "doesn't exist" toast.

**Status:** the user found it needs the **daemon** on 0.19 as well, not only the app. Not diagnosed further.

**Next steps:**

1. Upgrade the daemon to 0.19.x once the other agents are done, then reload the plugin.
2. Re-run the test card from the last reply. It covers files inside the worktree (relative and absolute, with lines), outside it (main checkout, `~/src/paseo-jj`, `~/.claude/…`), `$BB_THREAD_STORAGE`, `/tmp`, a folder and a missing file. Check on the laptop and the iPhone; the phone should open a sheet.
3. Things to watch:
   - files outside the workspace (whether `paseo/file` reads them);
   - `lineStart` being honoured;
   - the toast when the app is on 0.19 but the daemon on 0.18. Today a 0.18 daemon probably makes `open()` throw or do nothing; if so, say "needs Paseo 0.19 on the server" in the toast.
4. Once both run 0.19, consider raising genui's devDependency `@getpaseo/plugin` to 0.19.x so `useWorkspaceLayout` / `workspaceLayout` are typed instead of cast, and decide whether to raise `requirements.paseo`.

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
- **Not yet reviewed**: Threads, Environments, Timeline, Calendar, Steps and the other content components.
- **No upstream PR** has been opened for any of this.

## Verifying charts without a device

The chart renderers are pure functions in `shared/logic/svg-chart.ts`, tested in `svg-chart.test.ts`, including against Paseo's `findSvgIconProblem`.

To look at them, the scripts used were in `/tmp/opencode` and won't survive a reboot:

- `render.mts` and `cases-*.mts`: render chart cases to SVG.
- `resvg/render.cjs`: turns the SVGs into PNGs with `@resvg/resvg-js`. ImageMagick ignores `fill-opacity`, so don't trust it for these.

Rebuild them if needed: an `npx tsx` script that calls the chart functions, plus resvg.

## Memory

Claude's project memory (`~/.claude/projects/-home-apps-checkouts-paseo-plugin-genui/memory/`) records the ship-only-when-green rule and this fork setup.
