# Preview fixture text

The JSON files here are sample data for the preview's scenes (`tools/preview/scenes/*.mjs`): session names,
questions and outcomes, task and merge-request titles, what is typed into a popup; `fixtures.json` also holds the
sample config (world and project ids, hues, folders), not only text. They are fixture data in Russian, drawn only by `tools/preview/render.mjs` and `tools/preview/design-system.mjs`, never by the app.
The app's labels live in the locales (`mods/patchbay/lib/locales/`), and no code path reads these files.

One file per part (`fixtures.json` for `scenes/fixtures.mjs`, and so on), including the `about` and `note` prose of
a scene, a `proposal-*` scene's too. A part reads its file with `text(name)`
from `scenes/kit.mjs`, which puts in `{home}` (the sample home folder) and `{root}` (the sample project's folder)
before parsing.

The gate allows Cyrillic in a `.json` file only here, in test fixtures and in `quality/text-data.json`
(`cyrillic-literal`).
