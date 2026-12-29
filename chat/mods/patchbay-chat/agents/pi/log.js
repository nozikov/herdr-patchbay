import { messageLog } from "../message-log.js";
import { toolStep } from "../steps.js";
import { madeFile } from "../../pictures.js";

export const { read, isPrompt } = messageLog((name, input) => ({ ...toolStep(name, input), ...(name === "write" ? madeFile(input.path ?? input.file_path) : {}) }));