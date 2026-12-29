export const CLEAN_SVG = String.raw`local = lambda name: name.rsplit("}", 1)[-1]
leads_out = lambda value: bool(re.search(r"(?i)url\(\s*['\"]?\s*(?!['\"]?\s*#)|@import|javascript:|\\", value))


def clean(node):
    for child in list(node):
        if local(child.tag) in UNSAFE if isinstance(child.tag, str) else True:
            node.remove(child)
        else:
            clean(child)
    if local(node.tag) == "style" and leads_out(node.text or ""):
        node.text = ""
    for name, value in list(node.attrib.items()):
        short = local(name).lower()
        if short.startswith("on") or (short in ("href", "src") and not value.strip().startswith("#")) or leads_out(value):
            del node.attrib[name]


def number(text):
    m = re.fullmatch(r"\s*([0-9]*\.?[0-9]+)\s*(px)?\s*", text or "")
    return float(m.group(1)) if m else 0


def clean_svg(b):
    if re.search(rb"<!ENTITY", b, re.I):
        raise Refused("bad")
    try:
        root = ET.fromstring(b)
    except ET.ParseError:
        raise Refused("bad")
    if local(root.tag) != "svg":
        raise Refused("bad")
    clean(root)
    box = [number(n) if not n.startswith("-") else 0 for n in re.split(r"[\s,]+", root.get("viewBox", "").strip())]
    w, h = number(root.get("width")), number(root.get("height"))
    if not (w and h) and len(box) == 4:
        w, h = box[2], box[3]
    if not (w and h):
        raise Refused("bad")
    ET.register_namespace("", SVG)
    return ET.tostring(root), (w, h)`;
