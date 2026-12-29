export const KEPT_SENT = String.raw`
def shots_of(folder, said):
    if said.get("file"):
        return [pathlib.Path(said["file"])]
    return [folder / p["name"] for p in said.get("pics", [])]


def recalled(folder, note):
    try:
        kept = json.loads(note.read_bytes())
        if all(p.is_file() for p in shots_of(folder, kept["said"])):
            return kept
    except (OSError, ValueError, KeyError, TypeError, AttributeError):
        pass
    return None


def touched(folder, note, said):
    for p in [note, *shots_of(folder, said)]:
        os.utime(p)
    return said


def copied(folder, said):
    if not said.get("file"):
        return said
    copy = folder / (said["sha"] + ".html")
    if str(copy) != said["file"]:
        os.replace(put(folder, copy.name, read_file(said["file"], PAGE_MAX)), copy)
    return {**said, "file": str(copy)}


def sent(folder, job, machine, source):
    key = hashlib.sha1(job["of"].encode()).hexdigest()[:24]
    note = folder / ("sent-%s.json" % key)
    kept = recalled(folder, note)
    if kept and job["as"] != "page" and kept["side"] >= job["side"]:
        return touched(folder, note, kept["said"])
    said = answer(folder, {**job, "kind": job["as"]}, machine, source)
    if said["state"] != "ok":
        return touched(folder, note, kept["said"]) if kept else said
    try:
        body = json.dumps({"side": job["side"], "said": copied(folder, said)}).encode()
        os.replace(put(folder, note.name, body), note)
    except (Refused, OSError):
        pass
    return said
`;
