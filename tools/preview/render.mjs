import "./hooks.mjs";
import { mkdirSync, writeFileSync, copyFileSync, statSync, rmSync, existsSync, readdirSync } from "node:fs";
import { spawn } from "node:child_process";
import { resolve, join } from "node:path";
import { pathToFileURL } from "node:url";
import { toHtml, pageCss, REPO } from "./dom-stub.mjs";
import { duplicateNames, missingPictures, runVerdict } from "./outcome.mjs";

const CHROME = process.env.CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const POOL = Number(process.env.POOL ?? 4);
const CHROME_HANG_MS = 20000;
const MAX_MEASURE_PASSES = 5;
const RETRY_ROUNDS = 4;

const out = process.argv[2];
if (!out) {
  console.error("usage: node tools/preview/render.mjs <output folder> [filter]");
  process.exit(2);
}
const OUT = resolve(out);
const filterArg = process.argv[3];
function sceneNameFilter(arg) {
  if (!arg) return () => true;
  if (arg.startsWith("/")) {
    const re = new RegExp(arg.slice(1, -1));
    return (n) => re.test(n);
  }
  return (n) => n.includes(arg);
}
const filter = sceneNameFilter(filterArg);

const { scenes } = await import("./scenes.mjs");
await import("./scenes-chat-states.mjs");
const HTML = join(OUT, "html");
mkdirSync(join(HTML, "fonts"), { recursive: true });
for (const f of ["Inter-Regular.ttf", "Inter-Medium.ttf", "Inter-SemiBold.ttf"]) {
  copyFileSync(join(REPO, "mods/patchbay/fonts", f), join(HTML, "fonts", f));
}

function scenePage(s, body, measuredIdPrefix = null) {
  const h = s.height ? `height:${s.height}px;` : "";
  return `<!doctype html><html><head><meta charset="utf-8"><title>${s.name}</title>
<style>${pageCss("fonts")}
html,body{background:${s.backdrop ?? s.bg ?? "#000"}}
#frame{position:relative;width:${s.width}px;${h}overflow:hidden;background:${s.bg ?? "transparent"};display:flex;flex-direction:column}
#frame>.n{flex:none}
</style></head><body><div id="frame">${body}</div>
<script>document.fonts.ready.then(()=>{const r=document.documentElement;r.setAttribute("data-h",Math.ceil(document.getElementById("frame").getBoundingClientRect().height));
${measuredIdPrefix ? `const m={};for(const e of document.querySelectorAll('[data-id^="${measuredIdPrefix}"]'))m[e.dataset.id]=e.getBoundingClientRect().height;r.setAttribute("data-m",btoa(unescape(encodeURIComponent(JSON.stringify(m)))));` : ""}})</script>
</body></html>`;
}

function chrome(args) {
  return new Promise((settle) => {
    let stdout = "", over = false;
    const done = (code) => { if (over) return; over = true; clearTimeout(timer); settle({ code, stdout }); };
    const p = spawn(CHROME, args, { stdio: ["ignore", "pipe", "pipe"] });
    p.stdout.on("data", (d) => { stdout += d; });
    p.stderr.on("data", () => {});
    const timer = setTimeout(() => { p.kill("SIGKILL"); done(null); }, CHROME_HANG_MS);
    p.on("error", () => done(null));
    p.on("close", (code) => done(code));
  });
}
const base = (worker) => ["--headless=new", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--hide-scrollbars",
  "--allow-file-access-from-files", `--user-data-dir=${join(OUT, ".profiles", `w${worker}`)}`, "--force-device-scale-factor=2",
  "--virtual-time-budget=3000", "--force-color-profile=srgb", "--disable-renderer-backgrounding"];

const draw = (s, els) => [].concat(els).map((e) => toHtml(e, { hover: s.hover })).join("");
const twice = duplicateNames(scenes.map((s) => s.name));
if (twice.length) {
  console.error(`scene names used more than once (their pictures would overwrite each other, and two workers would race on one file): ${twice.join(", ")}`);
  process.exit(1);
}
const chosen = scenes.filter((x) => filter(x.name));
function writeScenePages(list) {
  const jobs = [];
  const failed = [];
  for (const s of list) {
    try {
      const file = join(HTML, `${s.name}.html`);
      writeFileSync(file, scenePage(s, draw(s, s.build(null)), s.measure ?? null));
      jobs.push({ s, file });
    } catch (e) {
      failed.push([s.name, e.message]);
      console.error(`✗ ${s.name}: ${e.stack}`);
    }
  }
  return { jobs, failed };
}
const { jobs, failed } = writeScenePages(chosen);

async function measureRows({ s, file }, w, url) {
  const heights = {};
  for (let pass = 0; pass < MAX_MEASURE_PASSES; pass++) {
    writeFileSync(file, scenePage(s, draw(s, s.build(pass ? { ...heights } : null)), s.measure));
    const r = await chrome([...base(w), `--window-size=${s.width},${s.height ?? 2000}`, "--dump-dom", url]);
    const m = r.stdout.match(/data-m="([^"]*)"/)?.[1];
    if (!m) return "could not measure its rows";
    const got = JSON.parse(Buffer.from(m, "base64").toString("utf8"));
    const fresh = Object.keys(got).filter((k) => !(k in heights));
    Object.assign(heights, got);
    if (!fresh.length) break;
  }
  writeFileSync(file, scenePage(s, draw(s, s.build(heights))));
  return null;
}

async function fittedHeight(s, w, url) {
  const r = await chrome([...base(w), `--window-size=${s.width},2000`, "--dump-dom", url]);
  const height = Number(r.stdout.match(/data-h="(\d+)"/)?.[1]);
  return height ? Math.min(height, s.maxHeight ?? 2000) : null;
}

async function renderJob(job, w) {
  const { s, file } = job;
  const url = pathToFileURL(file).href;
  if (s.measure) {
    const why = await measureRows(job, w, url).catch((e) => { console.error(`✗ ${s.name}: ${e.stack}`); return e.message; });
    if (why) return { why };
  }
  const height = s.height ?? await fittedHeight(s, w, url);
  if (!height) return { why: "could not measure its height" };
  const png = join(OUT, `${s.name}.png`);
  rmSync(png, { force: true });
  await chrome([...base(w), "--run-all-compositor-stages-before-draw", `--window-size=${s.width},${height}`,
    `--screenshot=${png}`, url]);
  const size = existsSync(png) ? statSync(png).size : 0;
  return size ? { s, png: `${s.name}.png`, width: s.width, height, size } : { why: "no PNG", height };
}

const done = [];
async function runAll(list, pool) {
  let next = 0;
  const left = [];
  async function worker(w) {
    while (next < list.length) {
      const job = list[next++];
      const r = await renderJob(job, w);
      if (r.why) left.push({ ...job, why: r.why });
      else done.push(r);
      process.stdout.write(`${r.why ? "✗" : "✓"} ${job.s.name} ${job.s.width}×${r.height ?? "?"}\n`);
    }
  }
  await Promise.all(Array.from({ length: pool }, (_, i) => worker(i)));
  return left;
}
let left = await runAll(jobs, POOL);
for (let round = 0; round < RETRY_ROUNDS && left.length; round++) {
  console.log(`retrying ${left.length}: ${left.map((j) => j.s.name).join(", ")}`);
  left = await runAll(left, 1);
}
failed.push(...left.map((j) => [j.s.name, j.why]));
rmSync(join(OUT, ".profiles"), { recursive: true, force: true });

const pngs = readdirSync(OUT).filter((f) => f.endsWith(".png")).sort();
const groups = new Map();
for (const f of pngs) {
  const screen = f.split("-")[0];
  if (!groups.has(screen)) groups.set(screen, []);
  groups.get(screen).push(f);
}
const order = scenes.map((s) => `${s.name}.png`);
const rank = (f) => { const i = order.indexOf(f); return i < 0 ? 1e9 : i; };
const index = `<!doctype html><html><head><meta charset="utf-8"><title>Patchbay preview</title><style>
body{margin:0;padding:24px;background:#777;font:13px -apple-system,sans-serif;color:#111}
h2{margin:32px 0 12px;font-size:18px}
.g{display:flex;flex-wrap:wrap;gap:24px;align-items:flex-start}
figure{margin:0;background:#fff;padding:8px;border-radius:6px}
figcaption{font-family:Menlo,monospace;font-size:12px;margin-bottom:6px}
img{display:block}
</style></head><body><h1>Patchbay preview</h1><p>${pngs.length} pictures, drawn ${new Date().toISOString()} by tools/preview/render.mjs (device scale 2, shown at 1×).</p>
${[...groups].map(([g, fs]) => `<h2>${g}</h2><div class="g">${fs.sort((a, b) => rank(a) - rank(b)).map((f) => {
    const s = scenes.find((x) => `${x.name}.png` === f);
    const w = s?.width ? ` width="${s.width}"` : "";
    return `<figure><figcaption>${f}</figcaption><a href="${f}"><img src="${f}"${w}></a></figure>`;
  }).join("")}</div>`).join("\n")}
</body></html>`;
writeFileSync(join(OUT, "index.html"), index);

const verdict = runVerdict(failed, missingPictures(chosen.map((s) => s.name), pngs));
console.log(`\n${done.length} PNG written to ${OUT}${verdict.code ? "; NOT COMPLETE, no picture for:" : ""}`);
for (const line of verdict.lines) console.log(line);
process.exit(verdict.code);
