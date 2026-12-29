import { CLEAN_SVG } from "./svg-clean-script.js";
import { KEPT_SENT } from "./sent-script.js";

export const PICTURE_DIR = "data/patchbay/chat-pictures";

export const PICTURES = String.raw`
import base64, hashlib, json, os, pathlib, re, stat, struct, subprocess, sys, tempfile, time
import xml.etree.ElementTree as ET

PICTURE_MAX, PAGE_MAX, LINE_MAX, SVG_MAX = 25 << 20, 5 << 20, 64 << 20, 2 << 20
PIXELS_MAX = 80_000_000
KEEP_BYTES, KEEP_SECONDS = 200 << 20, 7 * 86400
SIPS = "/usr/bin/sips"
SVG = "http://www.w3.org/2000/svg"
UNSAFE = {"script", "image", "foreignObject", "iframe", "audio", "video", "feImage", "animate", "set"}


class Refused(Exception):
    pass


def data_of(block):
    if not isinstance(block, dict):
        return None
    source = block.get("source")
    if isinstance(source, dict) and isinstance(source.get("data"), str):
        return source["data"]
    if block.get("type") == "image" and isinstance(block.get("data"), str):
        return block["data"]
    url = block.get("image_url")
    if isinstance(url, dict):
        url = url.get("url")
    if isinstance(url, str) and url.startswith("data:image/") and ";base64," in url[:80]:
        return url.split(",", 1)[1]
    return None


def blocks_of(record, call):
    content = (record.get("message") or record.get("payload") or {}).get("content")
    if isinstance(content, list):
        for b in content:
            if isinstance(b, dict) and b.get("type") == "tool_result":
                if b.get("tool_use_id") == call and isinstance(b.get("content"), list):
                    yield from b["content"]
            else:
                yield b
    prompt = (record.get("attachment") or {}).get("prompt")
    if isinstance(prompt, list):
        yield from prompt
    output = (record.get("payload") or {}).get("output")
    if isinstance(output, list):
        yield from output


def read_file(path, limit):
    fd = os.open(path, os.O_RDONLY | os.O_NONBLOCK)
    with os.fdopen(fd, "rb") as f:
        st = os.fstat(fd)
        if not stat.S_ISREG(st.st_mode):
            raise Refused("bad")
        if st.st_size > limit:
            raise Refused("big")
        return f.read(limit + 1)


def from_log(job):
    with open(job["log"], "rb") as f:
        f.seek(job["off"])
        line = f.readline(LINE_MAX + 1)
    if len(line) > LINE_MAX:
        raise Refused("big")
    record = json.loads(line)
    out = [base64.b64decode(d) for d in map(data_of, blocks_of(record, job["id"])) if d]
    for m in record.get("media") or []:
        if isinstance(m, dict) and isinstance(m.get("uri"), str) and m["uri"].startswith("/"):
            out.append(read_file(m["uri"], PICTURE_MAX))
    if not out:
        raise Refused("bad")
    return {}, out


def from_record_or_paths(job):
    try:
        if job.get("off") is None:
            raise Refused("gone")
        return from_log(job)
    except (Refused, OSError, ValueError, KeyError, TypeError):
        found = []
        for path in job.get("paths") or []:
            try:
                found += from_file({"kind": "file", "path": path})[1]
            except (Refused, OSError):
                continue
        if not found:
            raise
        return {}, found


def from_file(job):
    path = os.path.expanduser(job["path"])
    path = os.path.realpath(os.path.join(job.get("cwd") or "/", path))
    data = read_file(path, PAGE_MAX if job["kind"] == "page" else PICTURE_MAX)
    return {"real": path}, [data]


def there(job):
    found = {}
    for path in job["paths"]:
        try:
            found[path] = {"dir": stat.S_ISDIR(os.stat(os.path.expanduser(path)).st_mode)}
        except (OSError, ValueError):
            found[path] = None
    return {"found": found}, []


def fetch(job):
    try:
        if job["kind"] == "there":
            return there(job)
        return from_record_or_paths(job) if job["kind"] == "log" else from_file(job)
    except FileNotFoundError:
        raise Refused("gone")
    except (OSError, ValueError, KeyError, TypeError):
        raise Refused("bad")


def serve(job):
    out = sys.stdout.buffer
    try:
        info, parts = fetch(job)
    except Refused as e:
        info, parts = {"state": str(e)}, []
    info["sizes"] = [len(p) for p in parts]
    out.write(json.dumps(info).encode() + b"\n")
    for p in parts:
        out.write(p)


def fetch_far(job, machine, source):
    asked = json.dumps({"serve": job})
    r = subprocess.run(["hc", "exec", "--on", machine, "--timeout", "25", "--", "python3", "-I", "-c", source, asked], capture_output=True, timeout=30)
    head, _, body = r.stdout.partition(b"\n")
    try:
        info = json.loads(head)
        sizes = info["sizes"]
    except (ValueError, KeyError, TypeError):
        raise Refused("bad")
    if info.get("state"):
        raise Refused(info["state"])
    if sum(sizes) != len(body):
        raise Refused("big")
    parts, at = [], 0
    for n in sizes:
        parts.append(body[at:at + n])
        at += n
    return info, parts


def jpeg_size(b):
    at = 2
    while at + 9 < len(b) and b[at] == 0xFF:
        mark, n = b[at + 1], struct.unpack(">H", b[at + 2:at + 4])[0]
        if 0xC0 <= mark <= 0xCF and mark not in (0xC4, 0xC8, 0xCC):
            h, w = struct.unpack(">HH", b[at + 5:at + 9])
            return w, h
        at += 2 + n
    return None


def kind_of(b):
    if b[:8] == b"\x89PNG\r\n\x1a\n":
        return "png", struct.unpack(">II", b[16:24])
    if b[:3] == b"\xff\xd8\xff":
        return "jpg", jpeg_size(b)
    if b[:4] == b"GIF8":
        return "gif", struct.unpack("<HH", b[6:10])
    if b[:4] == b"RIFF" and b[8:12] == b"WEBP":
        return "webp", None
    if b[:4] in (b"II*\x00", b"MM\x00*"):
        return "tiff", None
    if b[4:8] == b"ftyp" and b[8:12] in (b"heic", b"heix", b"mif1", b"msf1"):
        return "heic", None
    if b[:2] == b"BM" and b[14:18] in (b"\x28\x00\x00\x00", b"\x6c\x00\x00\x00", b"\x7c\x00\x00\x00"):
        return "bmp", None
    if len(b) <= SVG_MAX and re.search(rb"<svg[\s>]", b[:4096]):
        return "svg", None
    raise Refused("bad")


${CLEAN_SVG}


def sips(*args):
    r = subprocess.run([SIPS, *args], capture_output=True, text=True, timeout=20)
    if r.returncode != 0:
        raise Refused("bad")
    return r.stdout


def measured(path):
    said = dict(re.findall(r"pixel(Width|Height): (\d+)", sips("-g", "pixelWidth", "-g", "pixelHeight", path)))
    return int(said.get("Width", 0)), int(said.get("Height", 0))


def put(folder, name, data):
    fd, tmp = tempfile.mkstemp(dir=folder, prefix=".new-", suffix=pathlib.Path(name).suffix)
    with os.fdopen(fd, "wb") as f:
        f.write(data)
    return tmp


def store(folder, data, side):
    ext, size = kind_of(data)
    sha = hashlib.sha1(data).hexdigest()[:24]
    if ext == "svg":
        data, (w, h) = clean_svg(data)
        name = sha + ".svg"
        if not (folder / name).exists():
            os.replace(put(folder, name, data), folder / name)
        os.utime(folder / name)
        return {"name": name, "w": w, "h": h}
    tmp = None
    try:
        if size is None:
            tmp = put(folder, "a." + ext, data)
            size = measured(tmp)
        w, h = size
        if not (w and h):
            raise Refused("bad")
        if w * h > PIXELS_MAX:
            raise Refused("big")
        scale = min(1, side / max(w, h))
        kept = "jpg" if ext == "jpg" else "png"
        name = "%s-%d.%s" % (sha, side, kept)
        if not (folder / name).exists():
            tmp = tmp or put(folder, "a." + ext, data)
            out = tmp + "." + kept
            sized = ["-Z", str(side)] if scale < 1 else []
            sips(*sized, "-s", "format", "jpeg" if kept == "jpg" else "png", tmp, "--out", out)
            os.replace(out, folder / name)
        os.utime(folder / name)
        return {"name": name, "w": max(1, round(w * scale)), "h": max(1, round(h * scale))}
    finally:
        if tmp and os.path.exists(tmp):
            os.unlink(tmp)


def page(folder, info, data, far):
    sha = hashlib.sha1(data + info["real"].encode()).hexdigest()[:24]
    if far:
        copy = folder / (sha + ".html")
        if not copy.exists():
            os.replace(put(folder, copy.name, data), copy)
        os.utime(copy)
        return {"state": "ok", "file": str(copy), "sha": sha}
    return {"state": "ok", "file": info["real"], "sha": sha}


def answer(folder, job, machine, source):
    if job["kind"] == "kept":
        kept = folder / os.path.basename(job["name"])
        if not kept.is_file():
            return {"state": "gone"}
        os.utime(kept)
        return {"state": "ok"}
    try:
        info, parts = fetch_far(job, machine, source) if machine else fetch(job)
        if job["kind"] == "there":
            return {"state": "ok" if all(info["found"].values()) else "part", "found": info["found"]}
        if job["kind"] == "page":
            return page(folder, info, parts[0], bool(machine))
        return {"state": "ok", "pics": [store(folder, p, job["side"]) for p in parts]}
    except Refused as e:
        return {"state": str(e)}
    except (OSError, subprocess.SubprocessError, ValueError, struct.error):
        return {"state": "bad"}


${KEPT_SENT}

def prune(folder):
    files = sorted(((e.stat().st_mtime, e.stat().st_size, e.path) for e in os.scandir(folder) if e.is_file(follow_symlinks=False)), reverse=True)
    total, now = 0, time.time()
    for at, size, path in files:
        total += size
        if total > KEEP_BYTES or now - at > KEEP_SECONDS:
            os.unlink(path)


asked = json.loads(sys.argv[1])
if "serve" in asked:
    serve(asked["serve"])
else:
    folder = pathlib.Path(asked["folder"])
    folder.mkdir(parents=True, exist_ok=True)
    source = sys.argv[2] if len(sys.argv) > 2 else ""
    print(json.dumps([(sent if job["kind"] == "sent" else answer)(folder, job, asked.get("machine"), source) for job in asked["jobs"]]))
    prune(folder)
`;
