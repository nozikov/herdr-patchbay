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
- One shared value is kept, `patchbay.disk.low`: the warning comes once for each fall under 30 GB, not at each start.
  The warning opens the window by `mod.open`: that copy of the mod closes at once and rings the button through
  `patchbay.disk.closed` (a new value each time, or Herdr redraws nothing). So no command loop is needed.
