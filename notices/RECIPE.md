# Notices

A stack of rounded cards at the top right of the window, in place of Herdr's toast.

![Notices](preview.png)

## What you see

A column of up to three 380px cards, 8px apart, newest first, 88px from the top and 56px from the right edge. Each card: `#33353a` under a see-through blue tint (`#548af7` at 20%), a 1px border of the same tint, radius 10, padding 12px by 10px.

From left to right:

- A 16px sign: the status light, or the icon the notification names from a mod's `icons` folder.
- The title, 13px semibold (the agent's tab name for an agent card), with a `×N` chip for repeats. Under it, 12px `#a3a6ae`: "needs you" (red) or "finished" for an agent, else the message on one line. With Patchbay also the project with its world mark, and what the agent said: up to two lines and 70 characters for a question, one line when finished.
- The time `HH:MM` in JetBrains Mono 11px `#8b8f97`, or a "Show" chip when the card has its own icon and an action.
- A 22px × button.

With two or more cards, a 24px "Close all" button sits under them, right aligned.

A body "name needs login; run hc machine login name" becomes the command in mono with a Copy button that changes to "Copied".

## How it behaves

- Agent status: **blocked** ("needs you"): red `#f75464` dot with a halo, pulsing; the card stays. **done** ("finished"): green `#5fad65` ring; 10 seconds. **working** and **idle** make no card by themselves. Other notices: error shows the red light and stays; warning a yellow `#f2c55c` arc with a hopping dot; success the green ring; info no light. Motion stops after 10 seconds.
- A notification's own `timeout` sets how long it stays, except for "needs you" and errors.
- While the pointer is over the stack nothing expires; after it leaves, each timed card has at least 3 seconds left.
- A click on a card runs its action and removes it. × removes it only.
- A "needs you" card goes by itself once its agent is no longer blocked (not in its first 2 seconds).
- A fourth card pushes out the oldest, even one that needs you.

## Built from

- Layout: no block; `"toast": "patchbay-notices"` at the root.
- Mod `patchbay-notices`; `mod.json` is `{ "place": "none", "title": "Patchbay notices" }`. One view: opened by Herdr with a notification in `props()`, it files the card and closes itself at once; with `props.view = "stack"` it draws the stack in an overlay of kind `window`, `frame: "none"`, and checks expiry every 500 ms.
- `herdr`: `props`, `shared`, `setShared`, `openOverlay`, `closeOverlay`, `agents`, `settings`, `layout`, `run`; `cx.write_to_clipboard`.
- Cards live in shared `patchbay.notices.live`, marked with the running copy of the mod so a restart starts empty.
- An agent card is one whose action is `agent.focus` with a known terminal. Its kind comes from a title ending "needs you" or "finished", else the agent's status, else the notification level.
- With Patchbay: shared `patchbay.tabs` gives name, glyph, project and the quoted line; `patchbay.ui` gives colours, language, how long cards stay and whether repeats merge. The stack selects the right view before going to a tab.
- No programs. Art: `arc` and `x` SVGs.

## Watch out

- The instance Herdr opens for each notification must close itself, or blank overlays pile up.
- The position is fixed from the window size when the stack opens; 56px on the right and 88px on top leave room for Patchbay's rail and tabs.
- Long messages are cut to one line, with no way to read the rest.
- Without Patchbay: dark colours, English, 10 seconds, repeats merged.
- Icons are loaded by the path `mods/patchbay-notices/icons`; a renamed mod must rewrite it.

## Done when

- An agent that stops to ask shows a red "needs you" card that stays, and a click goes to it.
- Answering the agent removes that card.
- A finished agent shows a card that leaves after about 10 seconds, but not while the pointer is over it.
- The same notification twice is one card with `×2`.
- With two cards, "Close all" empties the stack.
