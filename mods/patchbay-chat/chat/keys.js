const TEXT_FIELDS = ["Input", "TextArea", "Textarea"];

export const inFieldsOf = (context) => TEXT_FIELDS.map((field) => `${context} > ${field}`);

export const keysIn = (contexts, actions) => contexts.flatMap((context) => actions.map(([keystroke, action]) => ({ keystroke, action, context })));

export function boundOnce(keys) {
  let bound = false;
  return (cx) => {
    if (bound) return;
    bound = true;
    try { cx.bind_keys(keys); } catch {}
  };
}
