const RECOMMENDED = /\s*\(recommended\)\s*$/i;

function offeredFor(asked, questions) {
  const options = questions.find((q) => q?.question === asked)?.options ?? [];
  const labels = options.map((o) => String(o?.label ?? o).trim());
  return new Set([...labels, ...labels.map((label) => label.replace(RECOMMENDED, ""))]);
}

function onlyPicked(answer, offered) {
  const parts = answer.split(",").map((part) => part.trim()).filter(Boolean);
  return parts.length > 0 && parts.every((part) => offered.has(part));
}

export function typedAnswers(result) {
  const answers = result?.answers;
  if (!answers || typeof answers !== "object") return [];
  const questions = Array.isArray(result.questions) ? result.questions : [];
  return Object.entries(answers).filter(([asked, answer]) => answer && !onlyPicked(String(answer), offeredFor(asked, questions)))
    .map(([, answer]) => String(answer).trim());
}
