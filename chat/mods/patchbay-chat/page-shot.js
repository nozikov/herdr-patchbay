import { exec } from "herdr";

const SHOT_TIMEOUT_MS = 12000;

const ONLY_THE_PAGE = `(version 1)
(allow default)
(deny network*)
(deny lsopen)
(deny process-fork)
(deny file-write*)
(deny file-read-data)
(allow file-read-data (literal "/") (subpath "/System") (subpath "/usr") (subpath "/dev") (subpath "/Library/Fonts") (subpath "/Library/Preferences") (subpath "/private/var/db") (subpath "/private/var/folders"))
(allow file-read-data (literal (param "PAGE")))
(allow file-read-data (require-all (subpath (param "FOLDER")) (regex #"\\.([cC][sS][sS]|[pP][nN][gG]|[jJ][pP][eE]?[gG]|[gG][iI][fF]|[wW][eE][bB][pP]|[sS][vV][gG]|[wW][oO][fF][fF]2?|[tT][tT][fF]|[oO][tT][fF])$")))
(allow file-write* (literal (param "OUT")) (subpath "/dev") (subpath "/private/var/folders"))`;

const DRAW = `function run(argv) {
  ObjC.import("AppKit"); ObjC.import("WebKit");
  const src = argv[0], out = argv[1], pixels = Number(argv[2]), tallest = Number(argv[3]);
  const W = 1280, H = 800;
  const raw = $.NSString.stringWithContentsOfFileEncodingError(src, 4, $());
  if (raw.isNil()) return "unreadable";
  $.NSApplication.sharedApplication.setActivationPolicy(2);
  const win = $.NSWindow.alloc.initWithContentRectStyleMaskBackingDefer($.NSMakeRect(0, 0, W, H), 0, 2, false);
  const view = $.WebView.alloc.initWithFrame($.NSMakeRect(0, 0, W, H));
  view.preferences.setJavaScriptEnabled(false);
  view.preferences.setPlugInsEnabled(false);
  win.setContentView(view);
  const policy = "<meta http-equiv=\\"Content-Security-Policy\\" content=\\"default-src 'none'; style-src 'unsafe-inline' file:; img-src data: file:; font-src data: file:\\">";
  const html = raw.js.replace(/<link\\b[^>]*(?:https?:)?\\/\\/[^>]*>/gi, "").replace(/@import[^;]*\\/\\/[^;]*;/gi, "");
  const doctype = (/^\\s*<!doctype[^>]*>/i.exec(html) || [""])[0];
  view.mainFrame.loadHTMLStringBaseURL(doctype + policy + html.slice(doctype.length), $.NSURL.fileURLWithPath(src));
  const pause = (s) => $.NSRunLoop.currentRunLoop.runUntilDate($.NSDate.dateWithTimeIntervalSinceNow(s));
  const until = Date.now() + 6000;
  const loaded = () => { do pause(0.05); while (view.isLoading && Date.now() < until); };
  const settled = () => { loaded(); view.display; pause(0.2); loaded(); };
  settled();
  const full = Number(view.mainFrame.frameView.documentView.frame.size.height);
  const height = Math.max(H, Math.min(tallest, Math.ceil(full)));
  if (height > H) { view.setFrameSize($.NSMakeSize(W, height)); settled(); }
  const high = Math.round(pixels * height / W);
  const rep = $.NSBitmapImageRep.alloc.initWithBitmapDataPlanesPixelsWidePixelsHighBitsPerSampleSamplesPerPixelHasAlphaIsPlanarColorSpaceNameBytesPerRowBitsPerPixel(null, pixels, high, 8, 4, true, false, $.NSDeviceRGBColorSpace, 0, 0);
  rep.setSize($.NSMakeSize(W, height));
  view.cacheDisplayInRectToBitmapImageRep($.NSMakeRect(0, 0, W, height), rep);
  const seen = new Set();
  for (let i = 1; i < 40; i++) for (let j = 1; j < 25; j++) {
    const c = rep.colorAtXY(Math.floor(pixels * i / 40), Math.floor(high * j / 25));
    seen.add([c.redComponent, c.greenComponent, c.blueComponent].map((v) => Math.round(v * 32)).join());
  }
  if (seen.size < 2) return "blank";
  return rep.representationUsingTypeProperties(4, $()).writeToFileAtomically(out, false) ? "ok " + pixels + " " + high : "unwritten";
}`;

const folderOf = (path) => path.slice(0, path.lastIndexOf("/")) || "/";

export async function pageShot(page, out, { pixels, tallest }) {
  const r = await exec("/usr/bin/sandbox-exec", ["-D", `PAGE=${page}`, "-D", `FOLDER=${folderOf(page)}`, "-D", `OUT=${out}`, "-p", ONLY_THE_PAGE,
    "/usr/bin/osascript", "-l", "JavaScript", "-e", DRAW, page, out, String(pixels), String(tallest)], { timeout: SHOT_TIMEOUT_MS }).catch(() => null);
  const said = /^ok (\d+) (\d+)$/m.exec(r?.stdout ?? "");
  return said ? { w: Number(said[1]), h: Number(said[2]) } : null;
}
