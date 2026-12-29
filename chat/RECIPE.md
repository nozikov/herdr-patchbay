# Patchbay chat

A column beside the terminal that shows the focused coding agent's session as a chat: a header with the session name, the conversation, and a message box at the bottom with the model menu and, under it, the context used. What you type goes into the agent's terminal. Pictures and HTML pages from the conversation open full size in a dialog.

![Patchbay chat](preview.png)

## What you see

Dark panel `#1e1f22`, text `#dfe1e5`, secondary `#a3a6ae` and `#8b8f97`, lines `#393b40`, accent `#548af7`, buttons `#316dea`, needs-you `#f75464`, working `#f2c55c`, done `#5fad65`. Inter 13px; code in JetBrains Mono. The conversation column is at most 672px wide, centred, with 18px at the sides.

Top to bottom:

1. **Header**, 36px, line below: the session name, semibold, truncated. For agents whose conversation may need choosing, a quiet "Choose conversation".
2. **Conversation**, a virtual list.
   - Your messages: a bubble on the right, `#393b40`, radius 10, padding 12×8, at most 80% of the column. A long paste or attached files show as tiles and picture thumbnails (72px).
   - Agent answers: plain Markdown, full width. Code blocks have the language, Copy and a wrap toggle. `mermaid` blocks are drawn as diagrams with a Diagram/Source toggle. Quoted text is a card with Copy. A long answer folds with "Show more".
   - Work: lines such as "read 2 files, ran a command", or what the agent is doing now; a click opens the steps and their output (first 8 lines, 160 characters each). A finished turn folds under "Worked for 2m 5s".
   - Files named in an answer: chips 28px high with a type icon and a folder button that shows the file in Finder. Links: chips with a globe.
   - Pictures as thumbnails; an HTML page as a card with its drawn preview, name and "Open".
   - Day headings, times, and a mark where new messages begin.
   - On the left edge, a column of dots, one for each of your messages; hovering one shows a 300px card with the question and the start of the answer.
   - Round 28px buttons: up (your previous message) at the top, down (latest) at the bottom when you have scrolled away.
3. **Status row**, 24px, while the agent works: a yellow light (a ring with a dot that hops for 10s, then rests), the current activity ("Running npm test", "Thinking…"), a Stop button, the elapsed time.
4. **Above the box**, only when there is something: a strip of subagents (Claude Code) that opens into rows with state, model and time; queued messages (30px rows with Send now and ✕); a question or permission form; a red "Needs you · Open terminal" strip.
5. **Message box**, radius 10, border `#393b40`, accent when focused. It grows to 8 rows. Placeholder "Write a message…". Bottom bar, 36px: paperclip on the left; the model button ("Opus 5.6 · High" with a chevron) and a Send button on the right.
6. **Info line**, 11.5px: "Context 42%" and the permission mode ("Asks", "Auto", "Plan", "Edits free", "No checks"; red when nothing is checked).

With no conversation the middle holds one centred card: "No agent in this tab", "Opening the conversation…", "This agent has ended", "No chat for this agent", "Can't find this conversation". When the chat cannot tell which conversation a terminal holds, it lists recent ones for that folder to choose from, with "Refresh conversations" and "Write the first message instead".

**Model menu** (`patchbay-models`), a 300px popup above the model button: "Model", a list of up to 11 rows with a check on the chosen one, grouped by provider where there is one; "Reasoning", a row of level chips; after a change, one blue button, "Switch to …" or "Restart with …".

**Viewer** (`patchbay-picture`), a dialog: a 36px bar with the name and ✕, then the picture fitted to at most 92% of the window. For a page the bar also has "Refresh" and "Open in browser", and the page scrolls.

## How it behaves

- It follows focus: the agent in the focused pane, else one in the same tab.
- **Working:** the status row shows; a message you send is queued and goes when the agent is free; "Send now" (or ⌘Enter) steers it in at once. Esc or Stop interrupts.
- **Blocked:** a question form, Allow/Deny, or "Needs you · Open terminal". Send is off and queued messages wait.
- **Done and idle:** no status row; a message goes at once. Background commands still running are counted in a quiet line.
- Enter sends, Shift+Enter makes a new line. Enter that sends nothing says why next to the box, and the words stay.
- `/` suggests up to 8 commands; arrows move, Tab takes, Esc closes. A command that opens a menu focuses the terminal.
- When the agent offers a suggested prompt in its input box, the chat shows it as the placeholder: Enter sends it, Tab edits it.
- Drop files on the chat or paste a picture. A paste over 8192 characters or 200 lines becomes a text file.
- Drafts are kept per conversation; the queue survives a reload.
- ⌘F opens a find bar (top right, 340×36): Enter next, Shift+Enter previous, Esc closes. ⌥↑ and ⌥⌘↓ move as the round buttons do.
- "Open terminal" focuses the agent's pane (`pane.focus`).
- A file chip: pictures and pages open in the viewer; documents open in their app; folders open in Finder; anything executable is only shown in Finder.
- Hovering a link for 300ms shows its address with buttons to copy it or open it in an installed browser.
- Click a picture or ✕ to close the viewer. In a page, arrows, Page Up/Down, Space, Home and End scroll.
- It reads the log about every 0.6s while the agent works and every 4s when idle, and also wakes when the log's folder changes.

## Built from

- Layout: one block with `"content": {"mod": "patchbay-chat"}` next to the terminal. All three mods have `"place": "none"` in `mod.json`.
- `patchbay-chat`: a `View`. One adapter per agent under `agents/` (Claude Code, Codex, OpenCode, Pi, Antigravity): how to find the session log, read its records, list models and slash commands, read the screen, switch the model. The rest of the chat asks the adapter.
- The log is read with `sh` and `awk` in pages from the end, so a log of 100 MB opens fast.
- `herdr`: `focused`, `agents`, `terminals`, `panes`, `layout`, `shared`/`setShared`, `hc` (`get`, `read`, `send`, `keys`, `put`), `exec`, `watchFolder`, `openOverlay`, `closeOverlay`, `pickFiles`, `appHome`, `nextCommand`, `writeTextFile`, and the command `pane.focus`.
- Programs: `python3` (files, pictures, pages, conversation lists, OpenCode sync, the Codex and OpenCode helpers), `osascript` with AppKit and WebKit (clipboard, page drawing, browsers), `sips`, `open`, `sandbox-exec`, `ps`, `lsof`, `pgrep`, `sqlite3`, `jq`, `opencode`, `agy`.
- The model menu gets its models, colours and words as overlay `props` and answers through `setShared`; the chat does the switch. The viewer gets the picture path or the page path, size, colours and words as `props`.
- Art: its own 16px stroke icons. Diagrams are drawn by a vendored copy of Pele (MIT).

## Watch out

- Never guess which log belongs to a terminal. Showing another session's conversation, or sending to the wrong one, is worse than showing none.
- Before typing into a terminal, check that the agent is in front and that its input box is empty.
- A command cut off by a timeout has an unknown result: look for the message in the log before offering to send it again.
- Treat paths, links, HTML and SVG from a conversation as untrusted. Never run a file on click. Clean SVG, allow only web addresses as links, and draw pages in a sandbox with no network and reads limited to the page's own folder.
- A virtual list needs row heights: measure them, and do not trust a Markdown view that has not laid out yet.
- Window zoom scales measured sizes and pointer positions; divide by it.
- Tests on stubs do not show how Herdr treats list handlers, text area keys and heights; check in the app.
- Agents' screens and log formats change between versions; screen reading is the fragile part.
- Without the rest of Patchbay: colours are the dark set or, on a light Herdr theme, the light one, words are English, there is no Terminal/Chat switch, no side branches, and code file chips need `patchbay-code`.
- Restarting an agent to change the model works only when the terminal's shell is sh, bash, zsh, dash or ksh.
- macOS only.

## Done when

- With Claude Code focused, the chat shows its conversation, and focusing another agent's pane shows that one.
- A message typed in the chat appears in the terminal and the answer appears in the chat.
- A message sent while the agent works waits in a queued row and goes when the turn ends.
- Stop interrupts a working agent.
- A permission request from Claude Code can be allowed from the chat.
- The model button opens the menu; choosing a model and pressing the button changes what the agent runs.
- The info line shows the context percent for Claude Code.
- A picture in the conversation opens full size, and an HTML page opens without loading anything from the network.
- ⌘F finds a word from early in a long conversation.
- A tab with no agent says "No agent in this tab".
