# The disk window (`mods/patchbay-disk`)

What takes the space under `~/.herdr`, and which working copies can go. The look is in `docs/design-system.md`
(«Место на диске»); this file holds the rules of removal and the load.

## Why a mod of its own

As the ports: it needs nothing of the sidebar's code, reads the look from `patchbay.ui`, and a fault in it touches no
session. The two pieces that must judge as Finish… does are copies held by `quality/copies.json`: `landed` (what proves
that a squashed or rebased branch is in the main one) and `git-worktree-list`.

## When a copy is ready

`checkCopy` (`io/check.js`) stops at the first thing that speaks against it. Whatever could not be asked is `unknown`,
and `unknown` has no button.

1. The path is plain, at least two folders under `~/.herdr/worktrees`.
2. Nobody is there (`lib/places.js`): the cards of `patchbay.sessions.board` that are open or asleep; the sleeping and
   the blocked sessions of `sessions.json` (the board does not give a blocked session's folder); live terminals; every
   program of the owner by its working folder (`lsof -d cwd`). All four must have answered. Folders are compared
   without regard to case. Programs of other users of the computer are not seen.
3. git places the folder as a worktree that is not the project's own folder, is not locked and holds no other worktree.
4. `git status` with every untracked file and submodule is empty, whatever the owner's git settings hide, and no file is
   marked `assume-unchanged` or `skip-worktree` (git would not tell of its changes).
5. Its work is in the main branch: the one `origin/HEAD` names, else `main`, else `master`; the remote's or the local
   one, either is enough. The branch checked out in the project's folder is not taken for the main one. A branch
   may be there by content (squash, rebase), by itself or as part of `origin/<the same name>`; a detached commit must itself be there, as nothing else keeps it.
   Nothing is fetched: a merge this computer has not heard of yet reads as "commits not in main".
6. Among the files git ignores nothing looks valuable (`lib/valuable.js`: `.env`, keys, databases, dumps, another
   repository), except inside folders a build makes again (`node_modules`, `build`, `dist`, …).

A removal asks for all of it again, for each copy just before it, then runs `git worktree remove` without `--force`:
git refuses by itself what changed in the last instant. The branch stays. Nothing is ever deleted by `rm`. A
confirmed removal is finished though the window closes.

## Sizes

- `du` counts blocks that copies share on APFS in each of them: a copy of 528 MB was seen to own 13 MB. So the window
  says "up to" and never promises a number.
- A coordinator's folder is told by its folders three levels down (`notes/design/<name>`), each with the day of its
  newest file; what lies beside them is one "Files" row.

## Load

- Without the window: one `df` at the start and every 10 minutes while Herdr is in front.
- With it: one process at a time, folder after folder, `taskpolicy -b nice -n 19`; sizes are kept for 15 minutes in
  memory, reasons are asked anew at every opening.
- The work belongs to the button's view, as Herdr answers no call of a closed one. The window only stamps the time it
  was last alive (`seen`); when it closes, or its stamp is 10 s old, the measurement is stopped by its process group,
  whose number the script notes in `/tmp`, after a look that it is still that script.
- `patchbay.disk.low` is shared: the warning comes once for each fall under 30 GB, not at each start.
  The warning opens the window by `mod.open`: that copy of the mod closes at once and rings the button through
  `patchbay.disk.closed`, the time below zero (a new value each time, or Herdr redraws nothing). So no command loop is
  needed.

## The window and the button may be of different builds

Copies of a mod share what its modules hold (`disk` in `main.js`), but only within one build. When a mod is replaced while
the computer is short of processor time, Herdr can leave the button's copy on the old build and open every new window from
the new one; `herdr-app status` shows no error, and it stays so until the next reload. Seen on 2 January 2027 in a trial
Herdr, six times of six, by replacing ten mods at once as the installer does while the app got little time to run. The
window then drew a `disk` nobody worked for: "Free space could not be read" and "Looking for folders" for good.

So the window relies on nobody: at each beat (0.5 s) it looks whether somebody works in its own `disk`, and if not it works
itself. The same helps when the mod is reloaded with the window open. What was confirmed but not yet removed when such a
window closes goes to the button through `patchbay.disk.left` (younger than a minute, taken once), and the button asks
everything about each copy again, as always. An old button goes on working for its own `disk` for some 10 s after a press.

## An answer that never comes

`limitedHost` (`io/host-calls.js`) gives every call its own limit, 5 s over the one `exec` has (`df` 10 s, the list and
`lsof` 60 s, one git question 30 s, one folder's size and a removal 10 min; the two files 10 s). Time the computer slept is
not counted.

- `df` is asked beside the rest, and the folders are shown before `lsof` has answered.
- A new opening and "Try again" give up at once what the last look still waits for, except a removal under way.
- What failed is named in the window. A failed list keeps the folders known before, without their reasons; without `lsof`
  every copy is `unknown`; a size that failed is "?". None of it can be removed.
- A removal without an answer says that it is not known whether the copy is gone; the next look tells.
- A worker cut short in the middle of a removal leaves its copy in `going`; the next worker asks everything about it again.
- Every failure, and every window that had to work by itself, is written to `data/patchbay/disk-errors.json` (the last 50:
  when, by the window or the button, which command, why; no folder names of ours).
