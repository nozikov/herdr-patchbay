import { USUAL } from "../lib/priority.js";
import { icon } from "./icons.js";

const LOUD = new Set(["highest", "high"]);

export const priorityIcon = (level, tk) => icon(`priority-${level}`, LOUD.has(level) ? tk.color.fg : tk.color.fg3, tk);
export const priorityMarks = (level, tk) => (level && level !== USUAL ? [priorityIcon(level, tk)] : []);
