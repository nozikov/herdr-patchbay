import { text, modImp, publishedUi } from "./kit.mjs";
import { editorFor } from "./code-tabs.mjs";
import { EN, DARK, shot } from "./shots-kit.mjs";

const TX = text("shots-code");
const CODE_MOD = "patchbay-code";
const { codeTabView } = await modImp(CODE_MOD, "ui/code-tab.js");
const { placeChange, CHANGES } = await modImp(CODE_MOD, "ui/changes.js");
const { uiOf } = await modImp(CODE_MOD, "lib.js");
const CODE_SIZE = { width: 620, height: 560 };
const EDITOR_PAD = 6, POPUP_HEAD = 36, POPUP_PAD = 8;

function openChange() {
  const change = TX.changes[TX.open];
  const top = DARK.size.head + EDITOR_PAD + (change.line - 1) * CHANGES.line;
  return { at: TX.open, ...placeChange(top, CODE_SIZE, POPUP_HEAD + change.old.length * CHANGES.line + POPUP_PAD) };
}

shot("code", CODE_SIZE, () => {
  const code = editorFor(DARK, true, { language: "javascript", value: TX.lines.join("\n") });
  return codeTabView({ rel: TX.file, project: TX.project, head: null, mark: "M", view: null, code, fileError: null, lookup: null,
    changes: TX.changes, lineCount: TX.lines.length, area: CODE_SIZE, change: openChange() }, uiOf(publishedUi(DARK, true, null, EN)));
});
