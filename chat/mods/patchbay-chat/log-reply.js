const KIND = new Map([["=", "line"], ["<", "result"], ["~", "long"]]);

function recordOf(row) {
  const kind = KIND.get(row[0]), space = row.indexOf(" ");
  return kind && space > 1 ? { off: Number(row.slice(1, space)), kind, data: row.slice(space + 1) } : null;
}

function blocksOf(rows) {
  const blocks = [];
  let records = [];
  for (const row of rows) {
    if (row[0] === "@") {
      const [from, to] = row.slice(1).split(" ").map(Number);
      blocks.push({ from, to, records });
      records = [];
      continue;
    }
    const record = recordOf(row);
    if (record) records.push(record);
  }
  return blocks;
}

const NOTHING = Object.freeze({ state: "none", records: [] });

export function readReply(stdout) {
  const [first, ...rows] = String(stdout ?? "").split("\n");
  if (first === "gone") return { ...NOTHING, state: "gone" };
  if (!first.startsWith("log ")) return NOTHING;
  if (rows[0] === "again") return { ...NOTHING, state: "again" };
  const newestFirst = blocksOf(rows);
  if (!newestFirst.length) return NOTHING;
  return { state: "read", from: newestFirst.at(-1).from, to: newestFirst[0].to, records: newestFirst.reverse().flatMap((b) => b.records) };
}

export function linesOf(stdout) {
  const [first, ...rows] = String(stdout ?? "").split("\n"), lines = new Map();
  if (!first.startsWith("log ")) return lines;
  for (let i = 0; i + 1 < rows.length; i += 2) lines.set(Number(rows[i]), rows[i + 1]);
  return lines;
}
