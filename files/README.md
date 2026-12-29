# Patchbay Files

A file tree for the folder of the terminal you are in, with Git colours. Click a file to read it in its own tab. It comes as two mods, the tree (`patchbay-files`) and the viewer (`patchbay-code`), because without the viewer no file can open. It works with or without the rest of Patchbay.

![Patchbay Files](preview.png)

## What you get

- A tree that follows the focused pane's folder, local or remote.
- Modified, added, conflicted and deleted files coloured from `git status`; icons by file kind.
- Code tabs with syntax colours, changes against the last commit, jumps to declarations, Markdown and HTML preview.

## Install

Say this to a Herdr agent:

```
Add the Herdr mod github.com/nozikov/herdr-patchbay/tree/main/files
```

By hand:

1. Copy `files/mods/patchbay-files` and `files/mods/patchbay-code` to `~/.config/herdr-app/mods/`.
2. Shipped Herdr layouts are read-only, so duplicate one first: `herdr-app do layout.clone '{"name":"main","as":"my-layout"}'`.
3. In `~/.config/herdr-app/layouts/my-layout.json`, find the block with id `files` in the right panel and replace its `content`:

```json
{ "id": "files", "type": "block", "content": { "mod": "patchbay-files" } }
```

4. At the root of the same file, add (or extend) this list, so that Cmd-click on a path in a terminal opens it too:

```json
"link_handlers": ["patchbay-code"]
```

Keep the block's id `files`: inside a stack called `panel-body`, the tree stops refreshing when the shown child has another id.

## Keys

No settings. In the tree, click to open a folder or file; Esc goes to the pane on the left and hides the block with id `panel`. To focus the tree from the keyboard, bind `patchbay-files.focus` in `keys.json`; the tree has no arrow-key navigation.

In a code tab:

| Key | Action |
|---|---|
| Cmd-click a name | Go to its declaration; on the declaration itself, list usages |
| ⌥⌘B / ⌥⌘U | Declaration / usages for the name at the cursor |
| ⌃- / ⌃⇧- | Back / forward through jumps |
| ⌃⌥⇧↓ / ⌃⌥⇧↑ | Next / previous change |
| ↑ ↓ Enter Esc | Move in the result list, open, close |
| Arrows, Page keys, Space, Home, End | Scroll an HTML preview |

## Before you use it

- In a code tab: roll back writes to your file at once, with no question; for ten seconds **Undo** brings it back. A file that is new to git has no roll back.
- **Opening an `.html` file runs its scripts**, inside the sandbox described below.
- "Show diff" needs Patchbay's Git window. Without Patchbay the button only closes the change window.
- Without Patchbay both mods use their own dark colours and English labels, also in a light theme.

## What it runs and reads

The tree:

- `sh` (a fixed script that lists one folder); `powershell` instead on Windows, or on a remote machine without `sh`.
- `git rev-parse` and `git status --untracked-files=all`, with `core.fsmonitor` off.
- `stat` and `head` on up to 40 shown `.java` files per refresh, to pick the class, interface or enum icon.
- It lists the focused terminal's folder, whatever that is, and the folders you open, and watches it for changes. It refreshes every 10 s while shown. It writes no file.

The viewer:

- `git`: top level, status and diff of the open file.
- `rg`: only on a jump, over the whole repository.
- `python3`, `/usr/bin/sandbox-exec`, `/usr/sbin/taskpolicy`, `/usr/bin/osascript`: only for an HTML preview.
- `/usr/bin/osascript` (or `xdg-open`): only for "Open in browser".
- Reads the files you open and watches their folders; writes a file only on roll back.
- Writes page pictures to `~/.config/herdr-app/data/patchbay/chat-pictures/` and does not delete old ones there when used without Patchbay's chat.
- Keeps your Source or Preview choice in Herdr's mod storage; "Copy" writes the clipboard.

For a remote machine, the listing, `git` and `rg` run on that machine.

**The HTML sandbox.** The page is drawn to PNG pictures; you never get a live page. The sandbox denies everything except: system libraries and fonts; style, script, picture and font files in the page's folder and below (none if the page lies in your home folder or above); and one temporary folder to write to. File names and sizes can be looked up, but other contents cannot be read. No network, no other programs, no clipboard. It is limited to 8 s of processor time, 15 s in total and 700 MB. "Open in browser" runs the page in your browser like any local page, with network.

Network: the mods' code makes no request. A web link in a Markdown preview opens in your browser when you click it. Picture addresses in that preview are not filtered, so a picture with an `http(s)` address may be fetched from its server.

## Requirements

- macOS and the Herdr app.
- `git`: without it there are no colours and no change marks.
- [ripgrep](https://github.com/BurntSushi/ripgrep) (`rg`) for jumps: without it every search says "Nothing found".
- `python3` for HTML previews: without it the page is not drawn.

## License

MIT. The files began as Herdr's `files` mod, Apache-2.0: see NOTICE.
