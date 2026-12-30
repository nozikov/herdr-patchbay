import { readSafeDoc, writeSafeDoc } from "./safe-doc.js";

const FILE = "owner-asks.json";

export const readOwnerAsks = () => readSafeDoc(FILE);
export const writeOwnerAsks = (text) => writeSafeDoc(FILE, text);
