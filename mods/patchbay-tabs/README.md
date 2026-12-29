# Patchbay tabs

Part of the Patchbay layout, not a mod to add on its own: it has no gallery entry. It draws the row of session tabs, the tool stripe at the right edge and the machine and branch part of the status line. Alone, the tab row shows numbers where names should be, and it lacks what makes the buttons useful: the names, states and windows come from the `patchbay` mod.

![Patchbay tabs](preview.png)

Add the whole layout instead: [recipe](../../RECIPE.md).

## What it runs and reads

`hc machine ls` to list your machines. It keeps which side panel each space had open in the mod's local storage. No network requests of its own.

## Requirements

The Patchbay layout on macOS.

## License

MIT; see NOTICE.
