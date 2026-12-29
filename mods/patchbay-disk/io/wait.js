const NAP_MS = 300;

export async function whileWaiting(answer, sleep, onNap) {
  let isDone = false, wake = () => {};
  const done = () => { isDone = true; wake(); };
  answer.then(done, done);
  const nap = () => new Promise((resolve, reject) => { wake = resolve; sleep(NAP_MS).then(resolve, reject); });
  while (!isDone) {
    await nap();
    if (!isDone) onNap();
  }
  return answer;
}
