import { exec, appHome } from "herdr";
import { BROWSERS } from "../lib/link-browsers.js";

const ICONS_AT = "data/patchbay/browser-icons";
const FIND_MS = 10000;
const FIND_APPS = `function run(argv) {
  ObjC.import("AppKit");
  const [folder, ...ids] = argv, side = 64, files = $.NSFileManager.defaultManager, ws = $.NSWorkspace.sharedWorkspace;
  files.createDirectoryAtPathWithIntermediateDirectoriesAttributesError(folder, true, $(), $());
  const drawn = (app, file) => {
    const rep = $.NSBitmapImageRep.alloc.initWithBitmapDataPlanesPixelsWidePixelsHighBitsPerSampleSamplesPerPixelHasAlphaIsPlanarColorSpaceNameBytesPerRowBitsPerPixel(null, side, side, 8, 4, true, false, $.NSDeviceRGBColorSpace, 0, 0);
    $.NSGraphicsContext.saveGraphicsState;
    $.NSGraphicsContext.setCurrentContext($.NSGraphicsContext.graphicsContextWithBitmapImageRep(rep));
    ws.iconForFile(app).drawInRect($.NSMakeRect(0, 0, side, side));
    $.NSGraphicsContext.restoreGraphicsState;
    return rep.representationUsingTypeProperties($.NSBitmapImageFileTypePNG, $.NSDictionary.dictionary).writeToFileAtomically(file, true);
  };
  return JSON.stringify(ids.flatMap((id) => {
    const at = ws.URLForApplicationWithBundleIdentifier(id);
    if (at.isNil()) return [];
    const app = ObjC.unwrap(at.path), info = files.attributesOfItemAtPathError(app + "/Contents/Info.plist", $());
    const name = id + "-" + (info.isNil() ? 0 : Math.round(info.fileModificationDate.timeIntervalSince1970)) + ".png";
    const file = folder + "/" + name;
    return [{ id, icon: files.fileExistsAtPath(file) || drawn(app, file) ? name : null }];
  }));
}`;

export async function installedBrowsers() {
  const r = await exec("/usr/bin/osascript", ["-l", "JavaScript", "-e", FIND_APPS, `${appHome()}/${ICONS_AT}`, ...BROWSERS.map((b) => b.id)], { timeout: FIND_MS }).catch(() => null);
  let found = [];
  try { found = JSON.parse(r?.stdout ?? "[]"); } catch {}
  return BROWSERS.flatMap((b) => {
    const app = found.find((f) => f.id === b.id);
    return app ? [{ ...b, icon: app.icon ? `${ICONS_AT}/${app.icon}` : null }] : [];
  });
}
