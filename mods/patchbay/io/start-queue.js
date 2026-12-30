import { keepSpoiled, readSafeDoc, writeSafeDoc } from "./safe-doc.js";

const FILE = "start-queue.json";

export const readStartQueue = (onSpoiled) => readSafeDoc(FILE, onSpoiled);
export const writeStartQueue = (text) => writeSafeDoc(FILE, text);
export const keepSpoiledQueue = (text) => keepSpoiled(FILE, text);
