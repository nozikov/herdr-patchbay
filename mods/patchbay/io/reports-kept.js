import { readSafeDoc, writeSafeDoc } from "./safe-doc.js";

const FILE = "reports-waiting.json";

export const readReportsKept = () => readSafeDoc(FILE);
export const writeReportsKept = (text) => writeSafeDoc(FILE, text);
