import { terminals, panes, spaces } from "./now.js";
import { withPlaces } from "../lib/term-place.js";

export const placedTerminals = () => withPlaces(terminals(), panes, spaces());
