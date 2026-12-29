export const OPEN_FILE = String.raw`
import json, os, stat, subprocess, sys

RUNS = set("""app command tool sh bash zsh fish csh ksh pkg mpkg dmg iso scpt scptd applescript workflow action shortcut terminal
webloc inetloc fileloc url desktop jar jnlp exe msi bat cmd com ps1 vbs prefpane kext bundle osax saver plugin mobileconfig
service definition""".split())
PICTURES = set("png jpg jpeg gif webp svg".split())
PAGES = set("html htm".split())
DOCUMENTS = set("""pdf doc docx xls xlsx ppt pptx csv tsv rtf odt ods odp pages numbers key epub
heic heif tif tiff bmp ico psd ai eps sketch fig mp3 m4a wav aac flac aiff mp4 mov m4v avi mkv webm""".split())
HEAD = 8192
MAC = sys.platform == "darwin"


def is_text(path):
    with open(path, "rb") as f:
        head = f.read(HEAD)
    if b"\0" in head:
        return False
    try:
        head.decode("utf-8")
    except UnicodeDecodeError as e:
        return len(head) == HEAD and e.start > HEAD - 4
    return True


def kind_of(path):
    st = os.stat(path)
    ext = os.path.splitext(path)[1][1:].lower()
    if stat.S_ISDIR(st.st_mode):
        return "show" if ext or os.path.isdir(os.path.join(path, "Contents")) else "folder"
    if not stat.S_ISREG(st.st_mode) or st.st_mode & 0o111 or ext in RUNS:
        return "show"
    if ext in PICTURES:
        return "picture"
    if ext in PAGES:
        return "page"
    if ext in DOCUMENTS and not (ext == "key" and is_text(path)):
        return "document"
    return "code" if is_text(path) else "show"


def root_of(path):
    folder = at = os.path.dirname(path)
    while at != os.path.dirname(at):
        if os.path.exists(os.path.join(at, ".git")):
            return at
        at = os.path.dirname(at)
    return folder


def run(kind, path):
    if kind == "show":
        args = ["/usr/bin/open", "-R", path] if MAC else ["xdg-open", os.path.dirname(path)]
    elif kind == "folder":
        args = ["/usr/bin/open", "-a", "Finder", path] if MAC else ["xdg-open", path]
    else:
        args = ["/usr/bin/open", path] if MAC else ["xdg-open", path]
    subprocess.run(args, capture_output=True, timeout=15, check=True)


def main(asked):
    named = os.path.expanduser(asked["path"])
    if not os.path.isabs(named):
        return {"state": "gone"}
    path = os.path.realpath(named)
    if not os.path.exists(path):
        return {"state": "gone"}
    kind = "show" if asked["how"] == "show" else kind_of(path)
    if kind == "show" and asked["how"] == "show":
        path = os.path.join(os.path.realpath(os.path.dirname(named.rstrip("/"))), os.path.basename(named.rstrip("/")))
    if kind in ("show", "folder", "document"):
        run(kind, path)
    return {"state": "ok", "kind": kind, "path": path, "root": root_of(path)}


try:
    print(json.dumps(main(json.loads(sys.argv[1]))))
except (OSError, ValueError, KeyError, subprocess.SubprocessError):
    print(json.dumps({"state": "failed"}))
`;
