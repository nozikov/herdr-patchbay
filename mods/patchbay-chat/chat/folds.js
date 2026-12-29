import { COLUMN, FOLD, FOLD_TALL, NOTE_FOLD, NOTE_WHOLE_CHARS, LINE_H, CARD_CHROME, CARD_INSETS, fitPicture, diagramRoom } from "../ui/look.js";
import { wrapped } from "./parts.js";

const HEAD_H = 34, DIAGRAM_SIDES = 24, CODE_SIDES = 16, CODE_LINE_H = 19;
const NARROWEST_WORDS = 240, WORDS_SIDES = 24;
const LEAST_SHOWN = 3 * LINE_H;

const codeHeight = ({ code }) => CODE_SIDES + code.split("\n").length * CODE_LINE_H;

function whereRoomEnds(heights, room) {
  let part = 0, left = room;
  while (part < heights.length - 1 && heights[part] < left) {
    left -= heights[part];
    part++;
  }
  return { part, left };
}

export const foldMethods = {
  foldOf(x, parts) {
    const width = Math.max(NARROWEST_WORDS, Math.min(this.width, COLUMN)) - WORDS_SIDES;
    const heights = parts.map((part, n) => this.partHeight(x, part, n, width));
    if (!this.tooTall(x, heights)) return null;
    if (this.unfolded.has(x.id)) return { open: true, last: parts.length - 1 };
    const { part, left } = whereRoomEnds(heights, (x.note ? NOTE_FOLD : FOLD) * LINE_H);
    return { open: false, last: part, clip: Math.max(LEAST_SHOWN, parts[part].type === "md" ? left : left - HEAD_H) };
  },

  tooTall(x, heights) {
    if (x.note) return x.text.length > NOTE_WHOLE_CHARS;
    const measured = heights.length === 1 ? this.natural.get(x.id) : undefined;
    return (measured ?? heights.reduce((all, height) => all + height, 0)) > FOLD_TALL * LINE_H;
  },

  partHeight(x, part, n, width) {
    switch (part.type) {
      case "pics": return 0;
      case "md": return wrapped(x, part, n, width) * LINE_H;
      case "quote": return CARD_CHROME + wrapped(x, part, n, width - CARD_INSETS) * LINE_H;
      case "diagram": return HEAD_H + (this.drawnDiagramHeight(`${x.id}:d${n}`) ?? codeHeight(part));
      default: return HEAD_H + codeHeight(part);
    }
  },

  drawnDiagramHeight(id) {
    const picture = this.opened.has(id) ? null : this.diagrams?.get(id);
    return picture ? DIAGRAM_SIDES + fitPicture(picture, diagramRoom(this)).h : null;
  },

  toggleFold({ of }, rows) {
    const wasWhole = this.unfolded.delete(of);
    this.pinned = false;
    if (!wasWhole) { this.unfolded.add(of); return; }
    const top = rows.findIndex((row) => row.blk === of);
    if (top >= 0 && top <= (this.range?.start ?? 0)) this.placeRow(rows[top].id);
  },
};
