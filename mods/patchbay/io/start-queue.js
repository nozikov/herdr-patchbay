import { readSafeDoc, writeSafeDoc } from "./safe-doc.js";

const FILE = "start-queue.json";

export const readStartQueue = () => readSafeDoc(FILE);
export const writeStartQueue = (text) => writeSafeDoc(FILE, text);
