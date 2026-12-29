const NOT_A_PROMISE = 'then';
const ENDLESS = new Set(['loop', 'spin']);
const STEPPED = 'frames';
export const motion = { drawn: false, stepMs: Infinity };

function element() {
  const self = new Proxy(function drawn() {}, {
    get(_target, name) {
      if (typeof name !== 'string' || name === NOT_A_PROMISE) return undefined;
      if (name === 'when') return (condition, build) => (condition ? build(self) : self);
      if (ENDLESS.has(name)) motion.drawn = true;
      if (name === STEPPED) return (_list, ms) => { motion.stepMs = Math.min(motion.stepMs, ms); return self; };
      return () => self;
    },
  });
  return self;
}

export function handle(known = {}) {
  return new Proxy(known, {
    get(target, name) {
      if (typeof name !== 'string' || name === NOT_A_PROMISE) return undefined;
      return name in target ? target[name] : () => undefined;
    },
  });
}

function textState(options = {}) {
  let text = options.value ?? '';
  return handle({ value: () => text, set_value(next) { text = next; }, on: () => true, release: () => true });
}

function drawnList(_id, count, _sizes, _key, items) {
  if (typeof items === 'function') items({ start: 0, end: count });
  return element();
}

export class View {}
export const div = element, v_flex = element, h_flex = element, svg = element, image = element;
export const Input = { new: element }, Textarea = { new: element }, Editor = { new: element };
export const Popup = { new: element }, TextView = { markdown: element }, Scrollbar = { vertical: element };
export const InputState = { new: textState }, TextareaState = { new: textState }, EditorState = { new: textState };
export const VirtualListScrollHandle = { new: () => handle() }, ScrollHandle = { new: () => handle() };
export const v_virtual_list = drawnList;
