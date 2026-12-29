const EXACT = new Map([
  ["Yes", "permit.yes"], ["No", "permit.no"], ["No, and tell Claude what to do differently", "permit.noTell"],
  ["Yes, and switch to accept edits (auto-approve file edits and common file commands) for this session (shift+tab)", "permit.edits"],
  ["Yes, and switch to auto mode · auto mode handles these prompts for you", "permit.auto"],
  ["Claude Code can't be sure it read this command the way the shell will, so it can't rule out a dangerous removal. Read the command, and don't go ahead if you can't tell what it does.", "permit.unsure"],
  ["Yes, and don't ask again for this tool in this project", "permit.thisTool"],
  ["Bash command", "permit.command"], ["Edit file", "permit.edit"], ["Create file", "permit.create"], ["Overwrite file", "permit.overwrite"], ["Tool use", "permit.tool"],
]);
const PAGE = /^Fetch(?: · from the \S+ agent)?$/;
const FILLED = [
  [/^Yes, and don['’]t ask again for (.+) commands in (\S.*)$/, "permit.always"],
  [/^Yes, and don['’]t ask again for:? (.+)$/, "permit.always"],
  [/^Yes, and always allow access to (.+) from this project$/, "permit.access"],
];

export function wordsFor(said) {
  if (EXACT.has(said)) return { key: EXACT.get(said) };
  if (PAGE.test(said)) return { key: "permit.page" };
  for (const [form, key] of FILLED) {
    const m = form.exec(said);
    if (m) return { key, params: { what: m[1] + (m[2] ? ` (${m[2]})` : "") } };
  }
  return null;
}
