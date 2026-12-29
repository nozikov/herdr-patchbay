import { exec } from "herdr";
import { fileLines } from "./queue.js";

const FILES = "files", PICTURE = "picture";

const MAC = `ObjC.import("AppKit");
const missing = (value) => !value || value.isNil();
function fileUrls(board) {
  return ObjC.unwrap(board.pasteboardItems).map((item) => item.stringForType("public.file-url"))
    .filter((address) => !missing(address)).map((address) => $.NSURL.URLWithString(address).filePathURL)
    .filter((url) => !missing(url)).map((url) => url.absoluteString.js);
}
function asPng(board) {
  const ready = board.dataForType("public.png");
  if (!missing(ready)) return ready;
  const other = board.dataForType("public.tiff");
  return missing(other) ? null : $.NSBitmapImageRep.imageRepWithData(other).representationUsingTypeProperties($.NSBitmapImageFileTypePNG, $());
}
function run([folder, name]) {
  const board = $.NSPasteboard.generalPasteboard, urls = fileUrls(board);
  if (urls.length) return ["${FILES}", ...urls].join("\\n");
  const picture = asPng(board), path = folder + "/" + name + ".png";
  if (missing(picture)) return "";
  $.NSFileManager.defaultManager.createDirectoryAtPathWithIntermediateDirectoriesAttributesError(folder, true, $(), $());
  return picture.writeToFileAtomically(path, true) ? "${PICTURE}\\n" + path : "";
}`;

const WAYLAND = `types=$(wl-paste --list-types 2>/dev/null) || exit 0
if printf '%s\\n' "$types" | grep -qx 'text/uri-list'; then
  echo ${FILES}; exec wl-paste -n -t text/uri-list 2>/dev/null
fi
type=$(printf '%s\\n' "$types" | grep -m 1 -Ex 'image/(png|jpeg|gif|webp|bmp)') || exit 0
end=\${type#image/}; [ "$end" = jpeg ] && end=jpg
mkdir -p "$1" && wl-paste -n -t "$type" > "$1/$2.$end" && [ -s "$1/$2.$end" ] && printf '${PICTURE}\\n%s\\n' "$1/$2.$end"
true`;

const reading = (mac, folder, name) => (mac ? ["osascript", ["-l", "JavaScript", "-e", MAC, folder, name]] : ["sh", ["-c", WAYLAND, "clipboard", folder, name]]);

const withoutEndSlash = (path) => (path.length > 1 && path.endsWith("/") ? path.slice(0, -1) : path);

export async function readClipboard({ mac, folder, name }) {
  const got = await exec(...reading(mac, folder, name)).catch(() => null);
  const [kind, ...lines] = String(got?.stdout ?? "").split(/\r?\n/);
  const files = kind === FILES ? fileLines(lines.join("\n")).paths : [];
  return { files: files.map(withoutEndSlash), picture: (kind === PICTURE && lines[0]) || null };
}
