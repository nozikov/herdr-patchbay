export const PAGE_DIR = "data/patchbay/chat-pictures";

export const PAGE_BOX = `(version 1)
(deny default)
(allow process-exec (literal "/usr/sbin/taskpolicy") (literal "/usr/bin/osascript"))
(allow sysctl-read)
(allow file-read-metadata)
(allow file-read* (literal "/") (subpath "/System") (subpath "/usr/lib") (subpath "/usr/share") (subpath "/Library/Fonts")
  (literal "/usr/sbin/taskpolicy") (literal "/usr/bin/osascript") (literal "/dev/null") (literal "/dev/random") (literal "/dev/urandom")
  (literal "/private/etc/localtime") (subpath "/private/var/db/timezone"))
(allow file-read* file-write* (subpath (param "OUT")))
(allow file-read-data (require-all (subpath (param "BESIDE")) (regex #"\\.([cC][sS][sS]|[mM]?[jJ][sS]|[pP][nN][gG]|[jJ][pP][eE]?[gG]|[gG][iI][fF]|[wW][eE][bB][pP]|[aA][vV][iI][fF]|[iI][cC][oO]|[sS][vV][gG]|[wW][oO][fF][fF]2?|[tT][tT][fF]|[oO][tT][fF])$")))`;

export const PAGE_DRAW = `function run(argv) {
  ObjC.import("AppKit"); ObjC.import("WebKit");
  const [out, address, dark, scripts, tallest] = argv;
  const WIDE = 1280, SCREEN = 800, WIDEST = 2400, PIXELS = 2560, PART = 800, LOAD_MS = 6000, SCROLL_S = 0.03, CALM_S = 1.2;
  const said = (words) => { $.NSString.alloc.initWithUTF8String(JSON.stringify(words)).writeToFileAtomicallyEncodingError(out + "/said.json", false, 4, $()); };
  $.NSApplication.sharedApplication.setActivationPolicy(2);
  $.NSApp.setAppearance($.NSAppearance.appearanceNamed(dark === "1" ? "NSAppearanceNameDarkAqua" : "NSAppearanceNameAqua"));
  const win = $.NSWindow.alloc.initWithContentRectStyleMaskBackingDefer($.NSMakeRect(0, 0, WIDE, SCREEN), 0, 2, false);
  const view = $.WebView.alloc.initWithFrame($.NSMakeRect(0, 0, WIDE, SCREEN));
  try { view._setUseSystemAppearance(true); } catch (e) {}
  view.preferences.setJavaScriptEnabled(scripts === "1");
  view.preferences.setJavaScriptCanOpenWindowsAutomatically(false);
  view.preferences.setPlugInsEnabled(false);
  view.preferences.setPrivateBrowsingEnabled(true);
  win.setContentView(view);
  const html = $.NSString.stringWithContentsOfFileEncodingError(out + "/page.html", 4, $()).js;
  const policy = "<meta http-equiv=\\"Content-Security-Policy\\" content=\\"default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' file: data: blob:; style-src 'unsafe-inline' file: data:; img-src file: data: blob:; font-src file: data:\\">";
  const frames = "<script>(()=>{const later=window.setTimeout.bind(window),now=performance.now.bind(performance);window.requestAnimationFrame=(f)=>later(()=>f(now()),16);window.cancelAnimationFrame=(n)=>window.clearTimeout(n)})()</script>";
  const atRest = "<style>*,*::before,*::after{animation-duration:0s!important;animation-delay:0s!important;transition:none!important}</style>";
  const doctype = (/^\\s*<!doctype[^>]*>/i.exec(html) || [""])[0];
  const quiet = html.slice(doctype.length).replace(/<link\\b[^>]*(?:https?:)?\\/\\/[^>]*>/gi, "").replace(/@import[^;]*\\/\\/[^;]*;/gi, "");
  view.mainFrame.loadHTMLStringBaseURL(doctype + policy + (scripts === "1" ? frames : atRest) + quiet, $.NSURL.fileURLWithPath(address));
  const pause = (s) => $.NSRunLoop.currentRunLoop.runUntilDate($.NSDate.dateWithTimeIntervalSinceNow(s));
  const until = Date.now() + LOAD_MS;
  do pause(0.05); while (view.isLoading && Date.now() < until);
  const sizeNow = () => { const s = view.mainFrame.frameView.documentView.frame.size; return { w: Math.ceil(Number(s.width)), h: Math.ceil(Number(s.height)) }; };
  const scrolled = (y) => view.mainFrame.frameView.documentView.scrollPoint($.NSMakePoint(0, y));
  for (let y = SCREEN; y < Math.min(Number(tallest), sizeNow().h); y += SCREEN) { scrolled(y); pause(SCROLL_S); }
  scrolled(0);
  const finished = () => view.stringByEvaluatingJavaScriptFromString("document.getAnimations().forEach((a)=>{try{a.finish()}catch(e){a.cancel()}})");
  finished();
  pause(CALM_S);
  finished();
  pause(SCROLL_S);
  const full = sizeNow(), wide = Math.min(WIDEST, Math.max(WIDE, full.w)), high = Math.min(Number(tallest), Math.max(1, full.h));
  const doc = view.mainFrame.frameView.documentView, parts = [];
  const paper = (h, tall) => {
    const rep = $.NSBitmapImageRep.alloc.initWithBitmapDataPlanesPixelsWidePixelsHighBitsPerSampleSamplesPerPixelHasAlphaIsPlanarColorSpaceNameBytesPerRowBitsPerPixel(null, PIXELS, tall, 8, 4, true, false, $.NSDeviceRGBColorSpace, 0, 0);
    rep.setSize($.NSMakeSize(wide, h));
    return rep;
  };
  let whole = null;
  for (let y = 0; y < high; y += PART) {
    const h = Math.min(PART, high - y), tall = Math.max(1, Math.round(h * PIXELS / wide));
    if (h === PART) whole ??= paper(h, tall);
    const rep = h === PART ? whole : paper(h, tall);
    doc.cacheDisplayInRectToBitmapImageRep($.NSMakeRect(0, y, wide, h), rep);
    if (!rep.representationUsingTypeProperties(4, $()).writeToFileAtomically(out + "/" + parts.length + ".png", false)) return;
    parts.push(h);
  }
  said({ w: wide, parts, cut: full.h > high });
}`;

export const PAGE_RUN = String.raw`
import codecs, ctypes, hashlib, json, os, pathlib, re, resource, shutil, signal, stat, struct, subprocess, sys, tempfile, time, zlib

PAGE_MAX, PART_MAX = 5 << 20, 64 << 20
PIXELS_WIDE, PARTS_MAX = 2560, 40
STALE_SECONDS = 600
NEAR_FILES_MAX = 200
LOOK_SECONDS = 0.05
FROM_THE_NET = re.compile(r"""<(?:script|img|link)\b[^>]*?\b(?:src|href)\s*=\s*["']?\s*(?:https?:)?//|@import[^;]*//|\bimport\b[^;\n]*["']https?://""", re.I)
LOCAL = re.compile(r"""\b(?:src|href)\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s"'>]+))""", re.I)
CHARSET = re.compile(rb"""<meta[^>]+charset\s*=\s*["']?\s*([\w-]+)""", re.I)


class Refused(Exception):
    pass


def read_page(path):
    fd = os.open(path, os.O_RDONLY | os.O_NONBLOCK)
    with os.fdopen(fd, "rb") as f:
        if not stat.S_ISREG(os.fstat(fd).st_mode):
            raise Refused("bad")
        data = f.read(PAGE_MAX + 1)
    if len(data) > PAGE_MAX:
        raise Refused("big")
    if not data.strip():
        raise Refused("empty")
    return data


def words_of(data):
    for mark, name in ((codecs.BOM_UTF8, "utf-8-sig"), (codecs.BOM_UTF16_LE, "utf-16"), (codecs.BOM_UTF16_BE, "utf-16")):
        if data.startswith(mark):
            return data.decode(name, "replace")
    said = CHARSET.search(data[:4096])
    for name in ("utf-8", said and said[1].decode("ascii", "replace")):
        try:
            return data.decode(name or "latin-1")
        except (UnicodeDecodeError, LookupError):
            continue
    return data.decode("utf-8", "replace")


def near(html, folder):
    out = []
    for one in LOCAL.findall(html)[:NEAR_FILES_MAX]:
        name = next((n for n in one if n), "").split("?")[0].split("#")[0]
        try:
            st = os.stat(os.path.join(folder, name))
            out.append([name, st.st_mtime_ns, st.st_size])
        except (OSError, ValueError):
            continue
    return out


def beside(real, tmp):
    folder, home = os.path.dirname(real), os.path.realpath(os.path.expanduser("~"))
    return tmp if (home + "/").startswith(folder.rstrip("/") + "/") else folder


def limits(asked):
    def put():
        for what, most in ((resource.RLIMIT_CPU, asked["cpu"]), (resource.RLIMIT_FSIZE, PART_MAX), (resource.RLIMIT_CORE, 0)):
            resource.setrlimit(what, (most, most))
    return put


def memory_of(pid):
    usage = (ctypes.c_uint64 * 64)()
    if ctypes.CDLL("/usr/lib/libproc.dylib").proc_pid_rusage(pid, 2, ctypes.byref(usage)) != 0:
        return 0
    return usage[9] >> 20


def over(child, asked):
    end = time.monotonic() + asked["seconds"]
    while child.poll() is None:
        if time.monotonic() > end or memory_of(child.pid) > asked["memory"]:
            return
        time.sleep(LOOK_SECONDS)


def drawn(asked, html, real, folder, scripts):
    tmp = pathlib.Path(tempfile.mkdtemp(dir=folder))
    (tmp / "page.html").write_text(html, "utf-8", "replace", "")
    argv = ["/usr/bin/sandbox-exec", "-D", "OUT=" + str(tmp), "-D", "BESIDE=" + beside(real, str(tmp)), "-p", asked["box"],
            "/usr/sbin/taskpolicy", "-m", str(asked["memory"]), "/usr/bin/osascript", "-l", "JavaScript", "-e", asked["draw"], str(tmp), real, "1" if asked["dark"] else "0", "1" if scripts else "0", str(asked["tallest"])]
    quiet = subprocess.DEVNULL
    child = subprocess.Popen(argv, stdin=quiet, stdout=quiet, stderr=quiet, cwd="/", env={"HOME": str(tmp), "TMPDIR": str(tmp)}, preexec_fn=limits(asked))
    stop = lambda *_: (child.kill(), child.wait(), shutil.rmtree(folder, ignore_errors=True), os._exit(1))
    signal.signal(signal.SIGTERM, stop)
    try:
        over(child, asked)
    finally:
        if child.poll() is None:
            child.kill()
            child.wait()
    got = told(tmp) if child.returncode == 0 else None
    return got and {**got, "at": tmp}


def plain(path, most):
    fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    with os.fdopen(fd, "rb") as f:
        st = os.fstat(fd)
        if not stat.S_ISREG(st.st_mode) or st.st_nlink != 1 or st.st_size > most:
            raise ValueError("not a file of its own")
        return f.read(most)


def told(tmp):
    try:
        said = json.loads(plain(tmp / "said.json", 1 << 16))
        w, parts = int(said["w"]), [int(h) for h in said["parts"]]
        if not (0 < w <= 10000 and 0 < len(parts) <= PARTS_MAX and all(0 < h <= 10000 for h in parts)):
            return None
        flat = True
        for n in range(len(parts)):
            data = plain(tmp / ("%d.png" % n), PART_MAX)
            size = struct.unpack(">II", data[16:24])
            if data[:8] != b"\x89PNG\r\n\x1a\n" or size[0] != PIXELS_WIDE or size[1] > 2 * PIXELS_WIDE:
                return None
            flat = flat and one_colour(data, *size)
        return {"w": w, "parts": parts, "cut": bool(said["cut"]), "flat": flat}
    except (OSError, ValueError, KeyError, TypeError, struct.error, zlib.error):
        return None


def one_colour(data, w, h):
    at, packed = 8, b""
    while at + 8 <= len(data):
        n = struct.unpack(">I", data[at:at + 4])[0]
        if data[at + 4:at + 8] == b"IDAT":
            packed += data[at + 8:at + 8 + n]
        at += 12 + n
    row = w * 4 + 1
    raw = zlib.decompressobj().decompress(packed, row * h)
    rows = {raw[i:i + row] for i in range(0, len(raw), row)}
    return len(rows) <= 2 and all(len({r[i:i + 4] for i in range(5, row, 4)}) <= 1 for r in rows)


def kept(folder, key):
    try:
        had = json.loads((folder / (key + ".json")).read_text())
        for name in [key + ".json"] + [p["name"] for p in had["parts"]]:
            os.utime(folder / name)
        return had
    except (OSError, ValueError, KeyError, TypeError):
        return None


def keep(folder, key, got, notes):
    run, tmp = "%x" % time.time_ns(), got["at"]
    parts = []
    for n, h in enumerate(got["parts"]):
        name = "%s-%s-%d.png" % (key, run, n)
        os.replace(tmp / ("%d.png" % n), folder / name)
        parts.append({"name": name, "h": h})
    view = {"state": "ok", "w": got["w"], "parts": parts, "cut": got["cut"], **notes}
    (tmp / "view.json").write_text(json.dumps(view))
    os.replace(tmp / "view.json", folder / (key + ".json"))
    return view


def sweep(folder):
    for old in folder.glob(".page-*"):
        if time.time() - old.lstat().st_mtime > STALE_SECONDS:
            shutil.rmtree(old, ignore_errors=True)


def view(asked):
    folder = pathlib.Path(asked["folder"])
    folder.mkdir(parents=True, exist_ok=True)
    folder = folder.resolve()
    real = os.path.realpath(asked["page"])
    data = read_page(real)
    html = words_of(data)
    what = [real, asked["dark"], asked["draw"], asked["box"], asked["tallest"], near(html, os.path.dirname(real))]
    key = "view-" + hashlib.sha1(data + json.dumps(what).encode()).hexdigest()[:24]
    had = None if asked.get("fresh") else kept(folder, key)
    if had:
        return had
    sweep(folder)
    tmp = pathlib.Path(tempfile.mkdtemp(dir=folder, prefix=".page-"))
    try:
        got, still = drawn(asked, html, real, tmp, True), False
        if got is None:
            got, still = drawn(asked, html, real, tmp, False), True
        if got is None:
            raise Refused("bad")
        net = bool(FROM_THE_NET.search(html))
        if got["flat"]:
            return {"state": "blank", "net": net, "still": still}
        return keep(folder, key, got, {"net": net, "still": still})
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


try:
    said = view(json.loads(sys.argv[1]))
except Refused as e:
    said = {"state": str(e)}
except FileNotFoundError:
    said = {"state": "gone"}
except (OSError, ValueError):
    said = {"state": "bad"}
print(json.dumps(said))
`;
