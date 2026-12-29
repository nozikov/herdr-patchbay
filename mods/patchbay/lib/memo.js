const KEPT = 300;

export function remembered(compute, kept = KEPT) {
  const answers = new Map();
  return (text) => {
    if (answers.has(text)) return answers.get(text);
    if (answers.size >= kept) answers.clear();
    const answer = compute(text);
    answers.set(text, answer);
    return answer;
  };
}

export function rememberedPer(compute) {
  const byConfig = new WeakMap();
  return (config, key) => {
    if (!byConfig.has(config)) byConfig.set(config, remembered((k) => compute(config, k)));
    return byConfig.get(config)(key);
  };
}
