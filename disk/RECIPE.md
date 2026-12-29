# Disk space

A small disk button in a status row. It opens a popup that says how much disk is free, how much the folders under `~/.herdr` take, and which git working copies can be removed.

![Disk space](preview.png)

## What you see

**Button**, in a 28px wide block on the dark side colour `#2b2d30`: a 22px high plate, radius 7, with a 13px disk icon in `#8b8f97`. Under 30 GB free the icon and text are red `#f75464` and read "N GB free"; the block widens by 7px per character.

**Popup**, 422px wide, at most 720px high, rounded 10px with a `#393b40` border and a shadow, background `#2b2d30`, text Inter 13px `#dfe1e5`. Top to bottom:

1. Head, 36px: disk icon, "Disk space", on the right "Herdr 12 GB" (", counting" while measuring), 11px.
2. Summary block `#33353a`: "N GB free" bold, "of M GB" on the right; a 6px bar (other data grey `#8b8f97`, red when low; Herdr folders blue `#548af7`; the rest `#393b40`); a blue 8px square with "Herdr folders, N GB".
3. List, at most 440px, scrolling. A 30px group title (project name, or "Other Herdr folders") with its size, then a rounded block `#33353a` of 46px rows split by 1px lines: branch or folder icon, name, an 11px reason under it, a Remove button when ready, size in JetBrains Mono 12px. Groups and rows are largest first.
4. Foot, 30px: a fold "Smaller: N" (or "Still to measure: N") on the left, "Remove N ready, up to X" on the right.

Reasons and colours: "In main, session closed" green `#5fad65`; "Unsaved work: N files", "N commits not in main", "Not in git, may matter: name" yellow `#f2c55c`; "Checking", "Session is open", "Session is asleep", "In use by name", "Locked in git", "Could not be checked", "Not a working copy of git" grey `#9c9fa7`; "Not removed: …" red.

## How it behaves

- Agent status (working, blocked, done, idle) is not drawn. A session only matters as open or asleep.
- A click on the button opens the popup above it; a second click, a click outside or Esc closes it.
- Folders are listed on each opening, then checked and measured one at a time. Sizes are kept for 15 minutes. Closing stops a running measurement; queued removals continue.
- Rows under 500 MB are folded unless they are being removed or failed.
- Remove opens a confirmation inside the list, showing only that row: "Remove this working copy?", Cancel, a red Remove. The "all ready" button asks once for all.
- Free space is read at start and every 10 minutes while the window is active. On first dropping under 30 GB a warning notification is sent; a click on it opens the popup.
- Nothing animates.

## Built from

- Layout: one `block` with id `disk`, `"content": { "mod": "patchbay-disk" }`, `"size": { "px": 28 }`, in a 28px `row` at the bottom of the work column.
- Mod `patchbay-disk`; `mod.json` is `{ "place": "none", "title": "Patchbay disk space", "overlay": { "kind": "popup", "width": 1, "height": 1 } }`. One `View` with three roles: the block (button), `props.view = "popup"` (list), and a bare overlay from `mod.open` that asks the block to open the popup and closes itself.
- `herdr`: `exec`, `readTextFile`, `home`, `appHome`, `terminals`, `shared`, `setShared`, `props`, `settings`, `window`, `layout`, `openOverlay`, `closeOverlay`, `notify`, `checking`, `run("layout.resize")`.
- Programs: `df -k`, `lsof -n -P -w -d cwd -F pcn`, `sh` scripts around `find`, `du -kx`, `stat`, `awk` (under `taskpolicy -b nice -n 19`), and `git`.
- Listing: every folder with a `.git` up to five levels under `~/.herdr/worktrees`; non-empty folders there without one; folders of `~/.herdr/coordinators`; other top folders of `~/.herdr`.
- A copy is ready only if: two or more levels under `worktrees`; a listed, unlocked, linked worktree with no worktree inside; in no session's or process's folder; `git status --porcelain --untracked-files=all` empty; no `ls-files -v` hidden entries; HEAD in the main branch (ancestor, or for a branch: merging changes nothing, all commits cherry-picked, or the squashed change is there); no valuable ignored file; no inner `.git`.
- Removal checks again, then runs `git -C <repo> worktree remove <path>`.
- Art: `disk`, `branch`, `folder`, `chevron-down`, `chevron-right` SVGs.

## Watch out

- "Cannot tell" must mean "do not remove". If any source of sessions or processes is missing, a git command fails or times out, no button appears.
- The session list needs the Patchbay sidebar (shared `patchbay.sessions.board` and its `sessions.json`). **Without it nothing is ever ready**: the popup is a read-only report.
- `git worktree remove` also deletes ignored files. The name list protects only some of them, and not inside build or dependency folders.
- Never add `--force`.
- Without Patchbay the colours follow Herdr's theme (the ones above are the dark set) and the words are English.
- The block id must be `disk`, or the warning text is cut off.
- Icons are loaded by the path `mods/patchbay-disk/icons`; a renamed mod must rewrite it.

## Done when

- The button shows in the row and the popup opens and closes from it.
- The popup shows free and total space matching `df -k ~/.herdr`, and folders of `~/.herdr` with sizes.
- A copy with an untracked file reads "Unsaved work: 1 file" and has no Remove.
- Without the Patchbay sidebar no row has Remove.
- With it, a clean, merged copy with no session offers Remove; after confirming, the folder is gone and the branch is still there.
