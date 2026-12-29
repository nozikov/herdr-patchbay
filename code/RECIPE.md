# Patchbay Code

Cmd-click a path in a terminal and the file opens in a new Herdr tab: a path line on top, the text below with syntax colours. You can step through what changed since the last commit, jump from a name to its declaration or usages, and read Markdown and HTML as pages. It is for reading; the only thing it writes into a file is a rolled-back change.

![Patchbay Code](preview.png)

## What you see

One block that fills the tab. Background `#1e1f22`, text `#dfe1e5` at 13px. The colours are a fixed dark set unless another mod publishes a palette in `shared("patchbay.ui")`.

- **Head, 36px**, 12px side padding. Left: project name (`#a3a6ae`), 12px chevrons, folders (`#8b8f97`), a 14px file-kind icon, the file name in weight 500. The name is `#dfe1e5`, or by Git state: modified `#5e95fa`, added or untracked `#5fad65`, conflicted `#f75464`, deleted `#8b8f97`. `.java` is cut from names.
- **Head, right side**: for plain source with changes, "changes: N" and two 22px arrow buttons. For Markdown and HTML, a "Source / Preview" switch, the chosen one underlined 2px `#548af7`. In an HTML preview also "Refresh" and "Open in browser" (26px).
- **Source**: a read-only editor in the person's terminal font at 12px; syntax colours come from the theme's ANSI colours.
- **Markdown preview**: text with 12px padding; fenced code in boxes with a 28px bar (language, "Copy", "Copied" for 1.5 s) in JetBrains Mono 12.5 on `#1a1b1e`.
- **HTML preview**: pictures of the page, at most 1280px wide, on `#1a1b1e`, with a 28px note line when parts from the network are missing, scripts were left out, or the page was cut.
- **Change window**, 560px, 1px `#393b40` border, radius 10: toolbar (previous, next, roll back, "Show diff", "N of M") and the old lines in monospace, 18px each. For new lines it says they were not in the last commit.
- **Result window**, 680px: 36px head ("Choose a declaration of «x»", or the name and "in file"), 24px rows (icon and file name in 200px, line number, the line with the name in bold), list at most 400px, a 24px foot with the path of the selected row. Selected row `#2e436e`.
- Messages in place of the text: loading, no longer available, binary file, cannot preview.

The tab is named after the file.

## How it behaves

- It shows no agent status: working, blocked, done and idle change nothing here.
- **Cmd-click on a terminal path** opens a tab, or selects the tab that already holds the file in that space and moves to the line. A path with `:line` opens in Source on that line. Folders, remote terminals and files with picture, PDF, archive, audio, video, office, database or binary extensions are passed on.
- **Cmd-click a name in the source**: on a use, search declarations (one hit jumps at once, several list them); on a declaration, list usages. ⌥⌘B does the same at the cursor; ⌥⌘U lists usages.
- **Result list**: ↑ ↓ move, Enter opens, Esc or a click outside closes. Hits in the same file come first, then the same folder, then tests last.
- **⌃- and ⌃⇧-** walk back and forward through up to 50 jump places per space.
- **Changes**: the arrows or ⌃⌥⇧↓ / ⌃⌥⇧↑ select the change's lines and open the window. Roll back writes the file at once with those old lines; nothing is written if the file changed on disk meanwhile. Esc or a click outside closes.
- **Preview**: Markdown (up to 200,000 characters) and `.html`/`.htm` open in Preview; the choice is remembered per file. A relative link to a `.md` file opens another code tab; a web link opens the browser; other links do nothing.
- **HTML keys**: arrows scroll a step, Page Up/Down and Space a screen, Home/End and ⌘↑/⌘↓ the ends.
- The file reloads when it changes on disk and when the tab gets focus. Text over 400,000 characters is cut with a "truncated" line.
- Nothing is animated.

## Built from

- One mod, `patchbay-code`. `mod.json`: `{"place":"none","title":"Code","focusable":true,"link_handlers":[{"kind":"file","pattern":"."}]}`.
- The layout needs no block, only `"link_handlers": ["patchbay-code"]` at its root.
- `link.js` exports `handleLink(click)`, returning `"handled"` or `"pass"`. The project root is the Git top level of the terminal's folder, else the file's folder.
- Tab: `tab.new {mod: "patchbay-code", props: {path, root, on, line, token, at}, name, space, focus}`; an open one is chosen with `tab.select`. Open tabs are listed in `shared("patchbay.code.tabs")`, keyed by pane. A line to show goes through `shared("patchbay.code.goto")`; jump places through `shared("patchbay.code.places")`.
- `herdr` calls: `exec`, `readTextFile`, `writeTextFile(path, text, expected)`, `watchFolder`, `run`, `shared`, `setShared`, `panes`, `spaces`, `focused`, `layout`, `theme`, `settings`, `appHome`. Elements: `EditorState`/`Editor`, `TextView.markdown`, `v_virtual_list`, `svg`, `image`.
- Programs: `git rev-parse --show-toplevel`; `git --no-optional-locks -c core.fsmonitor=false status --porcelain -z -- <file>` and `... diff --no-color --no-ext-diff -U0 HEAD -- <file>`; `rg --vimgrep --no-heading --max-count 50 -g '!**/build/**' -g '!**/node_modules/**'` (3 s, 200 hits); `python3 -I -c <script> <json>` for HTML; `osascript` (else `xdg-open`) for "Open in browser".
- Declarations are a regular expression: `class|interface|enum|record`, `function|func|fun|def`, `const|let|var|val x =`, and typed methods and fields.
- HTML drawing: the Python script makes a temporary folder under `data/patchbay/chat-pictures`, then runs `sandbox-exec -p <deny-by-default profile> taskpolicy -m 700 osascript -l JavaScript`, which loads the page in the legacy `WebView` with a `default-src 'none'` content policy and saves PNG parts (2560px wide, 800 points each, at most 20,000). Results are cached by a hash of the page, theme and the local files it names.
- Art: 12–14px SVG icons for file kinds and the toolbar, in the mod's `icons/`.
- Without the sandbox exactly as strict (no network, no child processes, reads only beside the page), leave the HTML preview out.

## Watch out

- A file that is new to git (untracked, or added and not committed) has no roll back. After a roll back the change can be undone for ten seconds, unless the file was edited again.
- "Show diff" only sets `shared("patchbay.git.request")`. Without Patchbay's Git window nothing shows.
- The fallback palette is dark only. In a light theme the panel stays dark while the syntax colours follow the theme.
- The HTML box must use the old in-process `WebView`: `WKWebView` draws in other processes that the box does not hold.
- The `taskpolicy` memory limit goes inside `sandbox-exec`; set outside, it is lost.
- Herdr draws pictures only from its own folder, so page pictures live under `data/`. Nothing in this mod deletes old ones.
- The search root is the repository of the terminal's folder, even when the clicked file is outside it.
- Remote files: no change list, no reload on disk changes, no HTML preview.
- `rg` missing looks the same as no result.
- A Markdown picture with a web address is not filtered out.
- Assumes macOS (`sandbox-exec`, `taskpolicy`, `osascript`) and a layout that shows tab contents.

## Done when

- `herdr-app check` passes for `patchbay-code`.
- Cmd-click on `src/app.js:12` in a terminal opens a tab named `app.js` on line 12; a second click selects the same tab.
- Cmd-click on a folder or a `.png` does not open a code tab.
- Editing a committed file elsewhere reloads the tab and shows "changes: 1"; the window shows the old line, and roll back restores it.
- Cmd-click on a function call jumps to its single declaration; ⌃- returns.
- A `.md` file opens as a preview and stays in Source after you choose Source and reopen it.
- An `.html` file shows a picture of the page; a script in it that fetches a web address or reads a file from another folder gets nothing.
