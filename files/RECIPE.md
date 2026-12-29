# Patchbay Files

A file tree in the right panel that shows the folder of the focused terminal, coloured by Git. Click a folder to open it and a file to read it in a new tab, with its changes since the last commit, jumps to declarations, and Markdown and HTML preview.

![Patchbay Files](preview.png)

## What you see

A panel (368px in the shipped layout), background `#1e1f22`, text `#dfe1e5` at 13px. The colours are a fixed dark set unless another mod publishes a palette in `shared("patchbay.ui")`.

- **Head, 36px**, bottom line `#393b40`: "Files" in semibold, and on the right the folder's name in JetBrains Mono 12, `#8b8f97`.
- **Tree**, 6px padding, rows 30px with radius 8: indent 8px plus 18px per level, a 12px chevron for folders, a 14px icon, the name. Folders come first, then by name; `.git` is hidden.
- **Colours**: name by Git state (modified `#5e95fa`, added or untracked `#5fad65`, conflicted `#f75464`, deleted `#8b8f97`). Icons by kind: class and Markdown blue, interface green, enum and data yellow. Under `src/main` or `src/test`, source folders are blue, test folders green, `resources` yellow. `.java` is cut from names.
- **The open file** (the focused code tab) has a `#2e436e` row.
- **Below the rows** when needed: "Loading files…", "No files", "No folder", the listing error, or the limit note.
- **The code tab**: a 36px head (project, folders, file name; "changes: N" arrows or a Source/Preview switch) over a read-only editor, a Markdown page or pictures of an HTML page. A 560px change window shows old lines; a 680px result window lists jump targets. `patchbay-code` is described fully in the recipe of the `code` entry of the same repository.

## How it behaves

- It shows no agent status: working, blocked, done and idle change nothing here.
- The tree follows the focused pane's folder, or the space's folder; on a code tab, that file's project. Opened folders are remembered for each such context until the mod reloads.
- Click a folder: open or close. Click a file: a new code tab, or the tab that already has it in this space. Hover: row `#393b40`.
- Esc with the tree focused: the pane to the left gets focus (the chat, if the `work-view` stack shows it) and `panel` is hidden.
- It refreshes on changes on disk (local only) and every 10 s; it does nothing while the panel is hidden or another panel child is shown, and catches up when shown.
- In the code tab: Cmd-click a name or ⌥⌘B for declarations, ⌥⌘U for usages, ⌃- / ⌃⇧- back and forward, ⌃⌥⇧↓/↑ through changes. Roll back writes the file at once.
- Nothing is animated.

## Built from

- Layout: in a personal copy of a shipped layout, the block `{"id":"files","type":"block","content":{"mod":"patchbay-files"}}` in the `panel-body` stack of `panel`, and `"link_handlers": ["patchbay-code"]` at the root. No `props` roles.
- `patchbay-files`: `{"place":"none","title":"Patchbay files","focusable":true}`, cloned from the shipped `files` mod. Commands from `nextCommand()`: `focus`, `take-open` (opens the path in `shared("patchbay.files.open")`).
- `patchbay-code`: `{"place":"none","title":"Code","focusable":true,"link_handlers":[{"kind":"file","pattern":"."}]}`, with `link.js` exporting `handleLink`.
- The two share `shared("patchbay.code.tabs")` (open tabs by pane) and `shared("patchbay.code.goto")`.
- `herdr` calls: `exec`, `spaces`, `panes`, `focused`, `layout`, `shared`, `setShared`, `run`, `watchFolder`, `nextCommand`, `window`, `readTextFile`, `writeTextFile`. Commands: `tab.new`, `tab.select`, `pane.go`, `layout.hide`.
- Programs, tree: `sh -c` listing (PowerShell `Get-ChildItem` on Windows), `git rev-parse --show-toplevel`, `git status --porcelain=v1 -z --no-renames --untracked-files=all`, `stat -f` and `head -n 60` for `.java` icons.
- Programs, viewer: `git status` and `git diff -U0 HEAD`, `rg --vimgrep`, `python3 -I` with `sandbox-exec`, `taskpolicy` and `osascript` for HTML, `osascript` or `xdg-open` for the browser.
- Art: SVG icons for folders, chevrons and file kinds in each mod's `icons/`.

## Watch out

- Keep the ids `panel`, `panel-body` and `files`, or change the hidden check and Esc with them. Without a `panel` node, Esc has nothing to hide.
- Limits: 500 entries per folder, 5,000 in all, 40 levels.
- Ignored files are listed too. A large repository makes `git status --untracked-files=all` slow.
- From the tree, a picture or other binary file opens a tab that only says it cannot be previewed.
- `stat -f` is the macOS form; on a remote machine no `.java` heads are read.
- Without Patchbay the palette is dark only, also in a light theme.
- A file that is new to git has no roll back; a roll back can be undone for ten seconds.
- "Show diff" does nothing visible without Patchbay's Git window.
- The HTML preview must stay boxed: deny by default, no network, no child processes, only page assets beside the file readable.
- Page pictures pile up in `data/patchbay/chat-pictures`; these two mods never delete them.
- Assumes macOS and a layout that shows tab contents.

## Done when

- `herdr-app check` passes for both mods.
- The panel lists the focused terminal's folder; focusing a terminal elsewhere changes the tree.
- A new file appears within 10 s in the added colour; an edited one turns the modified colour.
- A folder opens and closes on click; `.git` is not listed.
- Clicking a file opens one code tab; clicking it again selects that tab, and its row is highlighted.
- Cmd-click on a path in a terminal opens the same kind of tab.
- Esc in the tree hides the panel.
