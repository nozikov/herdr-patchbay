# Patchbay tabs

Session tabs drawn as sheets, a 40px stripe of tool buttons, and the start of the status line. Part of [Patchbay](../../RECIPE.md): build it only together with the `patchbay` mod.

![Patchbay tabs](preview.png)

## What you see

A 36px tab row (folder label, tabs with a state mark and name, **+**, a list arrow on overflow); the stripe (Files and Changes on top; Tasks, Ideas, Git, History, Settings below); the status line's machine button and git branch.

## How it behaves

Tabs show the session's state (working yellow, blocked red, done green, idle grey). Click selects, double click renames, middle click or × settles, drag reorders, the wheel scrolls. A stripe button opens its panel or window; hovering shows its name and key.

## Built from

One mod; the layout chooses the part with `props`: none (tabs), `stripe: true`, `status: true`. It reads names and states that the `patchbay` mod puts in shared state, and uses icons of the shipped `files`, `changes`, `workspace-chrome` and the `menu` and `new-menu` mods.

## Watch out

Without `patchbay` the tabs have no session names and the Tasks, Ideas, Git, History and Settings buttons open nothing.

## Done when

The tabs follow the current space, and Files on the stripe shows and hides the right panel.
