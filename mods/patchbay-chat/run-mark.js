export const newRun = (ms) => ({ until: Date.now() + ms });
export const held = (run) => Boolean(run) && Date.now() < run.until;
