# Disk space

A button in a status row that opens a list of what agents left on the disk: git working copies and other folders under `~/.herdr`, with their sizes. With the Patchbay sidebar running, working copies that can go have a Remove button.

![Disk space](preview.png)

The picture shows it next to the whole of Patchbay: the Remove buttons need its list of sessions. Alone it is a
report and removes nothing.

## What you get

- A disk icon. Under 30 GB free it turns red, shows the free space and sends one notification.
- A popup with free space, the size of the Herdr folders, and every folder by project.
- For each working copy, a reason: ready to remove, session open, unsaved work, and so on.

**Without Patchbay it only shows.** To remove a copy the mod must know which sessions are open or asleep, and the Patchbay sidebar tells it that. Without it, copies that are not in use read "Could not be checked" and no Remove button appears.

## Install

Say to a Herdr agent:

> Add the Herdr mod github.com/nozikov/herdr-patchbay/tree/main/disk

By hand:

Run these in a terminal inside Herdr (elsewhere, use `~/.local/bin/herdr-app` for `herdr-app`).

1. Copy the mod.

```sh
git clone https://github.com/nozikov/herdr-patchbay
mkdir -p ~/.config/herdr-app/mods
cp -R herdr-patchbay/disk/mods/patchbay-disk ~/.config/herdr-app/mods/
herdr-app check ~/.config/herdr-app/mods/patchbay-disk
```

2. Herdr's own layouts are replaced on every start, so make your own copy of `main`. The window switches to it.
If you already have a copy of your own, use that one.

```sh
herdr-app do layout.clone '{"name":"main","as":"mine"}'
```

3. Open `~/.config/herdr-app/layouts/mine.json`, find the object with `"id": "work"`, and add this row as the last item
of its `children` (put a comma after the item before it):

```json
{ "id": "tools", "type": "row", "size": { "px": 28 }, "children": [
  { "id": "disk", "type": "block", "content": { "mod": "patchbay-disk" }, "size": { "px": 28 } }
] }
```

Save: the window picks the change up at once. Keep the block id `disk`: the mod widens that block to fit the warning
text. To go back: `herdr-app do layout.switch '{"name":"main"}'`.

## What it runs and reads

Programs:

- `df`: free space of the disk that holds `~/.herdr` (your home folder until that exists).
- `sh` with `find`, `du`, `stat`, `awk`, `ps`, `kill`, `cat`, `rm`, `nice`, `taskpolicy`: lists folders and measures them at low priority. Closing the popup stops the measurement.
- `lsof`: the working folder of every process it can see.
- `git`: `rev-parse`, `worktree list`, `status`, `ls-files`, `symbolic-ref`, `for-each-ref`, `merge-base`, `rev-list`, `merge-tree`, `commit-tree`, `worktree remove`.

Reads:

- Folders under `~/.herdr` and the git repositories behind the working copies there.
- `~/.config/herdr-app/data/patchbay/config.json` and `sessions.json`, if Patchbay wrote them.
- Herdr's list of terminals and shared state published by Patchbay.

Writes outside its own folder:

- A short-lived file `/tmp/patchbay-disk-…` that holds the process id of a running measurement.
- While checking whether work was merged, `git merge-tree` and `git commit-tree` can add unreferenced objects to a repository. No branch or file changes.
- The width of the layout block `disk`, and two shared state keys.

Network: none. It never runs `git fetch`.

### What Remove deletes

Remove runs `git worktree remove <folder>`, without `--force`. It deletes **the whole working copy folder, including files git ignores**. There is no undo. The branch and its commits stay in the repository.

The button appears only when all of this is true:

- The folder is a linked working copy at least two levels under `~/.herdr/worktrees`. It is never the main checkout.
- No open or sleeping session is in it, and no running process has it as its working folder.
- It is not locked and holds no other working copy or git repository.
- There are no changed or untracked files, and no files hidden from `git status` (`assume-unchanged`, `skip-worktree`).
- Its work is in the main branch (the default branch of `origin`, else `main` or `master`, remote or local).
- No ignored file has a name that looks valuable: `.env*`, keys, certificates, credentials, databases, SQL dumps, Terraform state and similar.

All of it is checked again right before removal.

What this does **not** protect:

- Other ignored files are deleted, for example a local settings file with an unusual name, logs or scratch output.
- The name check skips build and dependency folders (`node_modules`, `build`, `dist`, `target`, `.venv` and the like), so anything in them is deleted.
- A program that uses files in the folder but has its working folder elsewhere is not noticed.
- "In the main branch" is judged from the refs you already have. A stale `origin` can change the answer.

## Requirements

- macOS.
- `git` 2.31 or newer (2.38 or newer recognises more merged work). Without `git` or `lsof`, nothing is offered for removal.
- `df`, `du`, `lsof` and `taskpolicy` come with macOS. If a measurement fails, sizes are wrong or show as 0 MB.

## License

MIT
