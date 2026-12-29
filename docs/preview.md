# Preview: design notes

CLAUDE.md ("Looking at a UI change", "Designing something new") says how to use the preview. This file keeps what
its code and tests cannot say by themselves: why a part exists, how the parts fit, and the facts about headless
Chrome the numbers in `render.mjs` come from. The behaviour is pinned by `test/preview-*.test.js` and
`test/design-system.test.js`; a test's name gives the reason for what it pins.

## How the parts fit

- `hooks.mjs` maps the bare `gpui-kit`, `gpui-base` and `herdr` imports to `dom-stub.mjs`, in this process only
  (as `mods/patchbay/test/stubs/hooks.mjs` does for the tests). So the mods' real view code runs unchanged and
  builds an element tree instead of a GPUI window.
- `dom-stub.mjs` is the whole surface the mods can import; its parts live in `dom/` by concern: `assets` (the files
  read: `gpui-kit.d.ts` and the mods' icons and images), `style` (builder methods to CSS), `node` (the tree), `base`
  (gpui-base: inputs, text views, editors, virtual lists, scroll handles, all drawn whole and never scrolled), `host`
  (herdr, answered from `H`, which a scene sets with `resetHost(over)`), `markdown`, `html` (the tree as flexbox
  HTML, and the page CSS).
- `scenes.mjs` is the registry. The scenes live in `scenes/*.mjs` by screen (their sample text in `text/*.json`);
  it loads them one after another in the order of its `await import` lines, none starting before the one above it
  has ended. The order is load-bearing: `S()` in `scenes/fixtures.mjs` and `tMr()` in `scenes/tasks.mjs` number
  their ids (`s1`, tab `t1`, `gl:1`, ...) in call order, and the ids show in the pictures' HTML. A new part goes at
  the end, and imports only from the kit, the fixtures and the parts above it.
- `scenes/kit.mjs` is what every part shares, and every part imports it first: it pins `Date.now` to `NOW` before
  any scene is made, so ages, the chat's clock and a tab bar's boot are the same on every run.
- `scenes-chat-states.mjs` adds more states the chat already draws (composer list, conversation picker, restart
  line, notices, opened rows, loading earlier, the side copy's actions in flight), so a refactor of the chat is
  compared on them too. Only `render.mjs` loads it; it adds no new look, so it has no design-system card.
- `outcome.mjs` holds what a run produced against what it was asked for, apart from Chrome so it can be tested.

## A scene

Each screen and state is drawn by the mods' real view code over `dom-stub.mjs`, with fixture data built through the
real model builders (`lib/`). The UI is in Russian, every scene comes in both themes (dark, and light in its warm and
neutral palettes), and the sidebar in both densities.


A scene is `{ name, width, build }` plus, as needed: `height` (none: fitted to its content, as Herdr sizes a popup
without a height; `maxHeight` caps the fit), `bg` (the frame), `backdrop` (around it), `hover` (ids whose hover
style is forced on), `measure` (an id prefix: see below), `density`, `estimate` (a card height guess for the
design system), `about` and `note` (the design-system card's words). `name` is `<screen>-<state>-<theme>`, the theme
`dark`, `light` or `neutral` for the render and `vars` for the design system.

A few scenes are set up in a way that looks odd on its own:

- `tasks.mjs` takes `freshOptions` as a function, because each picture needs its own fresh `Set` of expanded columns:
  one shared `Set` would carry the folds of one picture into the next.
- `ChatQuote` forces the quote band on (`barAlways`): the band shows only under the pointer, and a picture has none.
- `new-nogit` is the popup for a folder that is not a git repository, which is also a repository with no commit yet.
- `sidebar-status_rename` renames a row in the Status view: the row keeps its height while the input is in it.
- The `chat-comfort.mjs` scenes name their parts (`quote`, `row_stopped`, ...) so that a card's text finds its
  picture.

## The scene parts

- `scenes/fixtures.mjs` holds the sample config and sessions every screen draws from (built by the real `lib/`
  builders). The first two sessions share one worktree of patrons: the branch icon, the folded project's count and
  the tab bar's folder show it.
- `scenes/chat-log.mjs` is data only: a Claude Code log in its JSONL format, as the chat's `log.js` reads it (a
  question, tool calls, a long reply, the agent's own question, a second turn), plus subagents and the side
  branch's own exchanges. The side branch's log repeats the parent's conversation, all before the branch started;
  the chat draws only the branch's own records after it.
- `scenes/chat.mjs` exports `chatView` and `sideView`, which `scenes-chat-states.mjs` draws its states from.
- `scenes/chat-comfort.mjs` draws the «Чат» cards (`CARDS` in `design-system.mjs`). The form's and the queue's scenes keep only the
  conversation's last three items, so six (or three) states fit one card. Sent pictures and diagrams are files the
  chat draws by path (the app has them in the Herdr home; here a temp folder). A file cannot hold CSS variables, so
  in the `vars` theme they take the concrete dark or warm light palette.
- `scenes/tabs.mjs`: the tab bar and the terminal's header are View classes driven by host functions (`props()`,
  `shared()`, `spaces()`, `panes()`, `agents()`). A scene makes the instance without `init()`, which starts timers,
  loops and file work, gives it the fields `init()` would have set, and runs `render()` over the stub host.

### Scenes that rebuild a mod's setup

A scene that cannot run a mod's own wiring rebuilds it; when the original changes, its copy here must follow
(no test compares them):

- `sidebarHost` (kit) and `sidebar` (fixtures): `roles/sidebar-render.js` `render()`; the root is the real
  `sidebarRoot`, and `sidebarView` is drawn inside it;
- `chatOpenModelsProps` (models): the props the chat's `openModels` gives, its height counted the same way;
- `settingsCtx` (settings): `roles/settings.js` `stCtx` (the window's own state per section; nothing is written);
- `newPlan`, `newHint`, `newModel` (popups): `roles/new-create.js` (planSession over what is typed, `renderNew`'s
  model); `GIT_LOCAL_BRANCHES_STALE` is what `io.js` `gitInfo` gives; `fromCard`: `lib/tasks-start.js`
  `prefillFor` as the keys copy builds it; `createModel`: `roles/new-project.js` `createModel` / `createHint`;
- `tasksModel` (tasks): `renderTasks`'s model in `roles/tasks-window.js`;
- `stepRow` (chat-comfort): a step as the chat's `log.js` makes it;
- `chatView`, `sideView` (chat), `tabsHost`, `paneHead` (tabs): the fields each View's `init()` sets.

## What the stub keeps of GPUI

Modelled on `mods/patchbay/test/stubs/ui.mjs`: only builder methods that `gpui-kit.d.ts` declares exist, and of
those only the ones mapped to CSS or listed as having no visual meaning (handlers, ids, tooltips, focus); anything
else throws, so a misspelt or unmapped method never silently disappears. GPUI's (taffy's) defaults kept:

- `div()` is `display:block` (GPUI's `Style` default), `h_flex()` a row with centred items, `v_flex()` a column;
- sizes are logical px, boxes border-box, `flex_1` is `1 1 0%`, `flex_none` is `0 0 auto`;
- a text child is a leaf of its own (block-level in a block parent, a flex item in a flex parent);
- text style (colour, size, weight, family, line height, white-space, truncation) is inherited down the tree,
  truncation too: GPUI's `text_overflow` is part of the inherited text style, CSS's is not, so the text leaves carry
  it;
- `svg()` is a mask painted in the text colour; the default line height is `LINE_HEIGHT` (phi, GPUI's).

## A measured scene

A scene with `measure` (an id prefix) is drawn as Herdr's list draws with its measurer's reports: drawn once,
measured in Chrome (the page reports every element whose id has the prefix, as base64 JSON in `data-m`), then drawn
with those heights, again until no new id comes, at most `MAX_MEASURE_PASSES` times; the page is then drawn with
them.

## Headless Chrome

The facts behind `render.mjs`'s numbers and switches, measured on macOS:

- A good Chrome takes 1–2 s, at most about 9 s with 12 at once on a loaded machine; a hung one never ends. So a
  Chrome that runs past `CHROME_HANG_MS` (20 s) is killed and counted as failed, never waited for.
- `--disable-renderer-backgrounding`: Chrome treats a very short window (under about 90 px tall: a tab bar, a menu,
  a block) as one to run in the background, and on a loaded machine its page then never finishes: the shot hangs
  with no picture (24 of 24 at 232×38 with 12 at once; 3 of 72 with the switch).
- `--run-all-compositor-stages-before-draw`: under load a shot could capture a frame whose bottom band was not
  painted yet (about 3 % of shots at 16 at once); with every compositor stage run before the frame is drawn, the
  picture is the same on every run.
- A scene that failed gets up to `RETRY_ROUNDS` (4) more tries, one Chrome at a time, after the rest are done: a
  short window can still hang now and then on a loaded machine (1 scene in 3 runs kept failing after two).
- `index.html` lists every PNG in the folder, earlier runs' too, so a filtered run keeps the rest.
- The run ends with `process.exit`: a straggling Chrome handle, or a mod module's pending work, must not keep it
  open.

## The design-system artifact

`node tools/preview/design-system.mjs <out>` writes `<out>/project/`: `tokens.json` (from `lib/tokens.js`), the
fonts, `README.md` (the brand book, `tools/preview/design-system/README.md`), `rules.md` (`docs/design-system.md`
itself), `components/bundle.css` (the page CSS of `dom/html.mjs` scoped to a card's frame), one
`components/<Comp>/{preview.html, README.md}` per card of `CARDS` (drawn by the scenes in the `vars` theme, whose
colours are CSS variables of the tokens, so a card follows the page's theme), the cover
(`components/Cover/preview.html`, from `cover.html` with its `@dsCard` header) and `assets/Icons/*`. The index
(`design-system.json`) and the icons' upload records belong to the artifact and are written when publishing.

In the `vars` theme a colour is `var(--x)`, and the mods' fallbacks append a hex alpha to a colour (`24`, `33`); so
a card's `var(--x)24` and `var(--x)33` are rewritten as `color-mix(…)` at 14 % and 20 %, which is real CSS.

A scene named `proposal-<Comp>[_state]` is a design not built yet, drawn with the same blocks; it gets a card in
the «Предложения» group with its `about` (or a default line).

### The cover

The cover is drawn from the system's own parts: blocks `btn` 288×92, `sel` 240×92, `acc` 144×46, `raise` 336×46
and 192×46, status discs wait/run/done at `led` ×2. Arrangement: a staggered stack of list rows bleeding off the
right edge, as the sidebar composes rows. Pattern: the patch bay itself, a grid of jack dots at a 24 px pitch (6 ×
the grid step), in `fg3`, between the rows. Scales: row heights 46 (`row2`) and 92 (2 × `row2`), radius `r` (8),
`led` 8 so discs 16, world marks 16 with `r-mark` ×2.
