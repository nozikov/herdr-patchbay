# Performance: the load budget and how to measure

Patchbay must stay light. The load of an idle Patchbay is therefore counted and held: new load cannot slip in unseen,
and a gain is locked in by the commit that made it.

## What the load budget test holds

`test/quality/load-budget.test.js` runs with `npm test`. It starts `tools/perf/measure.mjs` over 30 and over 10 quiet
sessions, and a short third run with sessions at work, and holds the numbers to `quality/load-budget.json`.

The stand in `tools/perf/` raises the views of the layout from the mods' real code on a counting stand-in for Herdr:
`host.mjs` stands in for the `herdr` module and counts every call under the view that made it, `world.mjs` is the made-up
set of sessions, and `stage.mjs` moves a fake clock, fires timers and redraws views as Herdr does.

| Counter | What it is |
|---|---|
| `timers per second` | `cx.timer.every` / `after` callbacks run, for all views and for each view |
| `sleep wakes per second` | `cx.sleep` returns (loops that nap instead of a timer) |
| `redraws per second` | `render()` calls |
| `animation frames per second` | frames the window has to draw for animations, in quiet sessions and with sessions at work |
| `host calls per second` | `layout`, `terminals`, `spaces`, `focused`, `shared`, `agents`, `settings`, `window` and the other reads, by name |
| `processes per minute` | `exec`, `hc` and `knownAgents` (it runs a login shell) |
| `processes per minute for each session more` | (processes at 30 sessions − at 10) / 20 |
| `file operations per minute` | reads, writes, `readdir`, `exists` |
| `setShared per minute` | every `setShared` call |
| `shared kilobytes published per minute` | the bytes of every `setShared` value as JSON, in the run with sessions at work |
| `shared keys written`, `shared kilobytes` | the keys the run wrote, and their largest values as JSON in UTF-8: all keys and the largest one |

`node tools/perf/report.mjs` prints the same run in full: every counter by view, processes by program, shared keys by
size.

The stand does not see CPU, memory or the frames a window really draws, a hidden or an active window, open Patchbay
windows and code tabs, or other mods of the layout. Measure those live.

## Changing a ceiling

The numbers only go down.

- A counter above its ceiling fails `npm test`, and so does a counter with no ceiling (new load). Make the code
  quieter.
- A counter below its ceiling fails too, until `npm run debt:shrink` lowers the ceiling.
- A ceiling above its value at the merge base with `main` fails (`QUALITY_BASE_REF` names another base, as in
  `docs/quality-gate.md`).
- A raise that is meant is named by the counter, exactly as the failure prints it:

  ```
  QUALITY_ALLOW='load:shared kilobytes / all keys' npm run debt:shrink
  QUALITY_ALLOW='load:shared kilobytes / all keys' npm test
  ```

  Run the tests that way until the raise is in `main`, and give the reason with the change.
- `shared kilobytes / all keys` went from 77 to 79 on 2 January 2027: the words of the chat travel in `patchbay.ui`, and the
  request to lift a block and the messages passed between sessions brought about fifty short ones in the owner's language.

## Facts about Herdr that decide the load

- Herdr stops a script that runs too long at a stretch, by the wall clock: a render has about 50 ms, a task a few
  hundred. A busy computer reaches the limit with far less work. A stopped script runs no `catch` and no `finally`, so
  nothing may be freed only there.
- All mods share one script memory of about 254 MB.
- A runtime may have 1024 outstanding host tasks (sleeps, spawns); past that `cx.sleep` and `cx.spawn` throw. Do not
  race a long sleep against something that finishes much sooner, over and over.
- `setShared` redraws every mod and rewrites `shared.json`. Publish only what changed.
- A hidden copy of a view keeps its timers. A hidden stack child is not redrawn.
- A smooth `loop` or `spin` makes Herdr draw the whole window about 30 times a second, however many there are. Native
  `frames(list, ms)` draws one frame each `ms`, on one clock for all views. A minimized or covered window draws nothing.
- `fs/promises` has no `stat` and no read of a range: looking at a log costs a process.

So a light moves only for a short time after its state changes, a working one in steps (`test/motion.test.js`), and
work that waits for an event uses a redraw or a folder watch with a slow safety timer, not a fast poll.

## Measuring live

Read only: nothing is restarted or closed. Note how many sessions there are and how many of them work, since the numbers
move with both. Measure with the window in front and with it hidden, and reload the mods as little as possible while
comparing.

1. CPU and wake-ups, one minute: `top -l 13 -s 5 -pid "$(pgrep -x Herdr)" -stats pid,cpu,mem,threads,idlew,csw`. Drop the
   first sample (it is always 0).
2. Where the CPU goes: `sample "$(pgrep -x Herdr)" 10 -file herdr.sample`. In the main thread's tree count the samples
   under `quickjs::scheduler` (the mods' scripts), under `into_js` (answers of the host turned into JS objects) and
   under `Window::draw` / `display_link_frame` (frames).
3. Processes: `sudo eslogger exec`, filtered by Herdr's pid as the parent, for a minute, gives the exact count.
4. Shared state: `node tools/perf/shared-keys.mjs` reads `~/.config/herdr-app/shared.json` (another path as the
   argument) and prints Patchbay's keys by size, and which of them no code names any more. How often the file is
   rewritten: watch its modification time for a minute.
5. File watchers: `grep -c 'notify-rs fsevents loop' herdr.sample`, twice ten minutes apart; it must not grow.
6. Frames of the window:

   ```
   xcrun xctrace record --template "Metal System Trace" --attach "$(pgrep -x Herdr)" --time-limit 15s --output f.trace
   xcrun xctrace export --input f.trace --xpath '/trace-toc/run[@number="1"]/data/table[@schema="metal-application-command-buffer-submissions"]'
   ```

   One command buffer is one frame. The window must be in front and untouched.

The memory of an agent is its whole process tree (its MCP servers are its children): sum `top -l 1 -stats pid,mem` over
the descendants. `ps` resident size shows much less, since compressed pages are not resident.
