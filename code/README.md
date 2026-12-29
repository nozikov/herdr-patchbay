# Patchbay Code

A file viewer that opens in its own Herdr tab. Cmd-click a path in a terminal to read the file, see what changed since the last commit, jump to declarations and preview Markdown or HTML pages. It works with or without the rest of Patchbay.

![Patchbay Code](preview.png)

## What you get

- One tab per file and space, read-only, with syntax colours and a path line on top.
- Changes against Git `HEAD`: step through them, see the old lines, roll one back.
- Jumps to declarations and usages, found by text search (not a language server).
- Markdown preview, and a picture of an HTML page drawn in a sandbox.
- Reload when the file changes on disk. Files on a remote machine can be read, with fewer features.

## Install

Say this to a Herdr agent:

```
Add the Herdr mod github.com/nozikov/herdr-patchbay/tree/main/code
```

By hand:

1. Copy `code/mods/patchbay-code` to `~/.config/herdr-app/mods/`.
2. Shipped Herdr layouts are read-only, so duplicate one first: `herdr-app do layout.clone '{"name":"main","as":"my-layout"}'`.
3. At the root of `~/.config/herdr-app/layouts/my-layout.json`, add this line (or add the name to an existing list; the first handler that takes a link wins):

```json
"link_handlers": ["patchbay-code"]
```

Then Cmd-click an absolute or relative path in a local terminal. Folders, pictures, PDFs, archives, media, office files and compiled files are left to Herdr's usual opener.

## Keys

They work while the code tab has the keyboard. There are no settings.

| Key | Action |
|---|---|
| Cmd-click a name | Go to its declaration; on the declaration itself, list usages |
| ⌥⌘B | The same for the name at the cursor, declarations first |
| ⌥⌘U | List usages |
| ⌃- / ⌃⇧- | Back / forward through jumps |
| ⌃⌥⇧↓ / ⌃⌥⇧↑ | Next / previous change |
| ↑ ↓ Enter Esc | Move in the result list, open, close |
| Esc | Close the change window |
| Arrows, Page keys, Space, Home, End | Scroll an HTML preview |

## Before you use it

- Roll back writes to your file at once, with no question; for ten seconds **Undo** brings it back. A file that is new to git has no roll back.
- **Opening an `.html` file runs its scripts**, inside the sandbox described below.
- "Show diff" needs Patchbay's Git window. Without Patchbay the button only closes the change window.
- Without Patchbay the mod uses its own dark colours and English labels, also in a light theme.

## What it runs and reads

Programs:

- `git`: `rev-parse --show-toplevel` in the clicked terminal's folder; `status --porcelain` and `diff -U0 HEAD` for the open file, with `core.fsmonitor` and external diff tools off.
- `rg`: only on a jump. It searches the whole repository for the name, skipping `build`, `node_modules` and what Git ignores.
- `python3`: only for an HTML preview. It starts `/usr/bin/sandbox-exec`, `/usr/sbin/taskpolicy` and `/usr/bin/osascript`, which draw the page with WebKit.
- `/usr/bin/osascript` (and `xdg-open` if that fails): only when you press "Open in browser".

For a file on a remote machine, `git` and `rg` run on that machine.

Files outside its own folder:

- Reads the file you open and lists a clicked path to tell a folder from a file. It watches the open file's folder.
- Writes the open file only when you press roll back.
- Writes page pictures to `~/.config/herdr-app/data/patchbay/chat-pictures/`. Used alone, the mod does not delete old pictures there; you can empty the folder.
- Keeps your Source or Preview choice in Herdr's mod storage, and writes the clipboard when you press "Copy".

**The HTML sandbox.** The page is drawn to PNG pictures; you never get a live page. The sandbox denies everything except: system libraries and fonts; style, script, picture and font files in the page's folder and below (none if the page lies in your home folder or above); and one temporary folder to write to. File names and sizes can be looked up, but other contents cannot be read. No network, no other programs, no clipboard. It is limited to 8 s of processor time, 15 s in total and 700 MB; a page over 5 MiB is not drawn. "Open in browser" is different: the page then runs in your browser like any local page, with network.

Network: the mod's code makes no request. A web link in a Markdown preview opens in your browser when you click it. The preview is drawn by Herdr's Markdown element and picture addresses are not filtered, so a picture with an `http(s)` address may be fetched from its server.

## Requirements

- macOS and the Herdr app.
- `git`. Without it there are no change marks, and the search root is the file's folder.
- [ripgrep](https://github.com/BurntSushi/ripgrep) (`rg`) for jumps. Without it every search says "Nothing found".
- `python3` for HTML previews (the Command Line Tools have one). Without it the tab says the page could not be drawn.

## License

MIT. Parts began as Herdr's `files` mod, Apache-2.0: see NOTICE.
