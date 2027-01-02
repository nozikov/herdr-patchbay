const NAP_MS = 300;
const LONGEST_NAP_MS = 3000;

export class NoAnswer extends Error {}

export async function whileWaiting(answer, { sleep, forMs, onNap = () => {}, isGivenUp = () => false }) {
  let isDone = false, wake = () => {}, waited = 0;
  const done = () => { isDone = true; wake(); };
  answer.then(done, done);
  const nap = () => new Promise((resolve, reject) => { wake = resolve; sleep(NAP_MS).then(resolve, reject); });
  while (!isDone) {
    const from = Date.now();
    await nap();
    if (isDone) break;
    waited += Math.min(Date.now() - from, LONGEST_NAP_MS);
    if (waited > forMs || isGivenUp()) throw new NoAnswer(isGivenUp() ? "given up for a new look" : `no answer in ${Math.round(forMs / 1000)} s`);
    onNap();
  }
  return answer;
}
