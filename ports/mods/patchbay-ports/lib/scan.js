export const LSOF_LISTEN_ARGS = ["-nP", "-iTCP", "-sTCP:LISTEN", "-F", "pcn"];

export const lsofCwdArgs = (pids) => ["-a", "-d", "cwd", "-F", "n", "-p", pids.join(",")];

export const psArgs = (pids) => (pids?.length ? ["-p", pids.join(","), "-o", "pid=,ppid=,args="] : ["-axo", "pid=,ppid=,args="]);

const pidOf = (text) => {
  const pid = Number(text);
  return Number.isInteger(pid) && text !== "" ? pid : null;
};

const portOf = (name) => {
  const match = /:(\d+)$/.exec(name);
  return match ? Number(match[1]) : null;
};

export function parseListeners(text) {
  const seen = new Set();
  const found = [];
  let pid = null;
  let command = "";
  for (const line of text.split("\n")) {
    const value = line.slice(1);
    if (line[0] === "p") {
      pid = pidOf(value);
      command = "";
    } else if (line[0] === "c") command = value;
    else if (line[0] === "n" && pid !== null) {
      const port = portOf(value);
      if (port !== null && !seen.has(`${pid}:${port}`)) {
        seen.add(`${pid}:${port}`);
        found.push({ pid, port, command });
      }
    }
  }
  return found.sort((a, b) => a.port - b.port);
}

export function parseCwds(text) {
  const map = new Map();
  let pid = null;
  for (const line of text.split("\n")) {
    if (line[0] === "p") pid = pidOf(line.slice(1));
    else if (line[0] === "n" && pid !== null) map.set(pid, line.slice(1));
  }
  return map;
}

export function parseProcs(text) {
  const map = new Map();
  for (const line of text.split("\n")) {
    const match = /^\s*(\d+)\s+(\d+)\s+(.*\S)\s*$/.exec(line);
    if (match) map.set(Number(match[1]), { ppid: Number(match[2]), args: match[3] });
  }
  return map;
}
