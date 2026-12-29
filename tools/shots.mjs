import { spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync, copyFileSync, readFileSync, rmSync, existsSync } from "node:fs";
import { resolve, join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, "..");
const CHROME = process.env.CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const SIZE = { width: 880, height: 460 };
const FONTS = ["Inter-Regular.ttf", "Inter-Medium.ttf", "Inter-SemiBold.ttf"];
const POSTERS = JSON.parse(readFileSync(join(HERE, "shots.json"), "utf8"));

const given = process.argv.slice(2);
const publish = given.includes("--publish");
const [out, wanted] = given.filter((arg) => arg !== "--publish");
if (!out || (wanted && !Object.hasOwn(POSTERS, wanted))) {
  console.error(`usage: node tools/shots.mjs <work folder> [${Object.keys(POSTERS).join("|")}] [--publish]`);
  process.exit(2);
}
const OUT = resolve(out);
const work = join(OUT, ".work");
const chosen = Object.entries(POSTERS).filter(([name]) => !wanted || name === wanted);
const PRIVATE_TREE = join(REPO, "public/tree");
const TREE = existsSync(PRIVATE_TREE) ? PRIVATE_TREE : REPO;
const SIBLINGS = process.env.SIBLINGS ?? join(process.env.HOME, "IdeaProjects");
const PNG_WIDTH_AT = 16;

function run(command, args) {
  const result = spawnSync(command, args, { stdio: "inherit", timeout: 300000 });
  if (result.status !== 0) throw new Error(`${command} ${args[0]} failed`);
}

const fontFace = (file, weight) => `@font-face{font-family:Inter;font-weight:${weight};src:url("${file}")}`;

const TEXT = { left: 45, width: 345 };
const EDGE = 45;

function assetPath({ package: name, file }) {
  const found = [join(REPO, name, file), join(SIBLINGS, `herdr-${name}`, file)].find((path) => existsSync(path));
  if (!found) throw new Error(`no ${file} of ${name}: set SIBLINGS to the folder that holds herdr-${name}`);
  return found;
}

function takePanel(name, { asset }) {
  const file = `shot-${name}-dark.png`;
  if (asset) copyFileSync(assetPath(asset), join(work, file));
  return file;
}

function panelHtml(file, { asset, window: box }) {
  if (!asset) return `<div class="panel"><img src="${file}" style="width:100%"></div>`;
  const [left, top, width, height] = asset.crop, scale = box.width / width;
  const natural = readFileSync(join(work, file)).readUInt32BE(PNG_WIDTH_AT);
  return `<div class="panel" style="height:${height * scale}px"><img src="${file}" `
    + `style="width:${natural * scale}px;margin:${-top * scale}px 0 0 ${-left * scale}px"></div>`;
}

const textHtml = ({ title, muted, lead }) => (title ? `<div class="text"><h1>${title}<span>${muted}</span></h1><p>${lead}</p></div>` : "");

function posterHtml(poster, file) {
  const { window: box, textWidth = TEXT.width } = poster;
  const right = box.right ?? EDGE;
  const style = [
    fontFace(FONTS[0], 400), fontFace(FONTS[1], 500), fontFace(FONTS[2], "600 800"),
    "body{margin:0;font:13px/1.45 Inter;-webkit-font-smoothing:antialiased}",
    `.art{width:${SIZE.width}px;height:${SIZE.height}px;position:relative;overflow:hidden;background:radial-gradient(75% 70% at 50% -5%,#2b3557 0,#1a2033 48%,#0f1015 100%)}`,
    `.text{position:absolute;left:${TEXT.left}px;top:140px;width:${textWidth}px}`,
    "h1{font:700 32px/1.1 Inter;letter-spacing:-.035em;margin:0;color:#fff}h1 span{color:#a4a9bd;display:block}",
    "p{font-size:15px;line-height:1.38;color:#a4a9bd;margin:15px 0 0}",
    `.panel{position:absolute;right:${right}px;top:50%;transform:translateY(-50%);width:${box.width}px;overflow:hidden;border-radius:10px;box-shadow:0 0 0 1px #46494f,0 18px 50px #0009}`,
    "img{display:block}",
  ].join("");
  return `<!doctype html><meta charset="utf-8"><style>${style}</style><div class="art">${textHtml(poster)}${panelHtml(file, poster)}</div>`;
}

function compose(name, poster) {
  const page = join(work, `${name}.html`), png = join(OUT, `${name}.png`);
  writeFileSync(page, posterHtml(poster, takePanel(name, poster)));
  run(CHROME, ["--headless=new", "--disable-gpu", "--no-first-run", "--hide-scrollbars", "--allow-file-access-from-files",
    `--user-data-dir=${join(work, ".profile")}`, "--force-device-scale-factor=2", "--force-color-profile=srgb",
    "--virtual-time-budget=3000", `--window-size=${SIZE.width},${SIZE.height}`,
    `--screenshot=${png}`, pathToFileURL(page).href]);
  if (publish) publishTo(join(TREE, poster.target), png);
}

function publishTo(target, png) {
  mkdirSync(dirname(target), { recursive: true });
  copyFileSync(png, target);
  console.log(`published ${target}`);
}

mkdirSync(work, { recursive: true });
const drawn = chosen.filter(([, poster]) => !poster.asset).map(([name]) => name);
if (drawn.length) run(process.execPath, [join(HERE, "preview", "render.mjs"), work, `/^shot-(${drawn.join("|")})-dark$/`]);
for (const file of FONTS) copyFileSync(join(REPO, "mods/patchbay/fonts", file), join(work, file));
for (const [name, poster] of chosen) compose(name, poster);
rmSync(work, { recursive: true, force: true });
