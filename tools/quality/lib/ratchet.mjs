const SEP = ' / ';

export function ceilingIssues(ceilings, actual, label) {
  const issues = [];
  for (const [key, ceiling] of Object.entries(ceilings)) {
    const value = actual[key];
    if (value === undefined) issues.push(`${label}: ${key} is gone, remove the entry (npm run debt:shrink; it moves the entry of a file moved with git mv)`);
    else if (value > ceiling) issues.push(`${label}: ${key} grew: ${value} > ceiling ${ceiling}; fix the new violations instead of raising debt`);
    else if (value < ceiling) issues.push(`${label}: ${key} is down to ${value}, lower the ceiling to ${value} (npm run debt:shrink)`);
  }
  return issues;
}

function leaves(node, path = []) {
  if (typeof node === 'number') return [[path, node]];
  if (node === null || typeof node !== 'object') return [];
  return Object.entries(node).flatMap(([key, child]) => leaves(child, [...path, key]));
}

function valueAt(node, path) {
  return path.reduce((cursor, key) => (cursor !== null && typeof cursor === 'object' ? cursor[key] : undefined), node);
}

function allowedRules() {
  return (process.env.QUALITY_NEW_RULES ?? '').split(',').map((rule) => rule.trim()).filter(Boolean);
}

function admitted(path, before, known, allowed) {
  const rule = path[path.length - 1];
  if (!allowed.includes(rule)) return false;
  if (known !== undefined && before === undefined && !known.has(rule)) return true;
  const why = known === undefined ? `${path.join(SEP)} is not a rule` : `the base has ${rule}`;
  process.stderr.write(`quality: QUALITY_NEW_RULES=${rule} ignored: ${why}\n`);
  return false;
}

function baseValue(base, path, renames) {
  const before = valueAt(base, path);
  if (before !== undefined || !renames?.has(path[0])) return before;
  return valueAt(base, [renames.get(path[0]), ...path.slice(1)]);
}

export function growthIssues(base, current, label, { known, renames } = {}) {
  if (base === null) return [];
  const allowed = allowedRules();
  const issues = [];
  for (const [path, value] of leaves(current)) {
    const before = baseValue(base, path, renames);
    if (before !== undefined && value <= before) continue;
    const name = path.join(SEP);
    if (admitted(path, before, known, allowed)) {
      process.stderr.write(`quality: WARNING ${label}: ${name} is new debt of a new rule, let through by QUALITY_NEW_RULES\n`);
    } else {
      const was = before === undefined ? 'new entry' : `was ${before}`;
      issues.push(`${label}: ${name} is ${value} (${was}), debt can only shrink; fix the code (QUALITY_NEW_RULES only admits a rule or check the base does not have)`);
    }
  }
  return issues;
}

function group(findings) {
  const groups = new Map();
  for (const finding of findings) {
    const key = `${finding.file}${SEP}${finding.check}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(finding);
  }
  return groups;
}

export function findingIssues(findings, ceilings) {
  const groups = group(findings);
  const limits = {};
  const actual = {};
  for (const [file, checks] of Object.entries(ceilings)) {
    for (const [check, ceiling] of Object.entries(checks)) limits[`${file}${SEP}${check}`] = ceiling;
  }
  for (const [key, items] of groups) {
    actual[key] = items.length;
    limits[key] ??= 0;
  }
  const issues = ceilingIssues(limits, actual, 'findings');
  for (const [key, items] of groups) {
    if (items.length <= limits[key]) continue;
    for (const f of items) console.error(`${f.file}:${f.line}  ${f.check}: ${f.message} (fix: ${f.fix})`);
  }
  return issues;
}

export function suppressionCounts(suppressions) {
  if (suppressions === null) return null;
  return Object.fromEntries(Object.entries(suppressions).map(([file, rules]) => [file,
    Object.fromEntries(Object.entries(rules).map(([rule, entry]) => [rule, entry.count]))]));
}
