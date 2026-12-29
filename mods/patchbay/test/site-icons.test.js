import { test } from "node:test";
import assert from "node:assert/strict";
import { manifestIcons, pageIcons, worthTrying } from "../lib/site-icons.js";
import { asText, pictureKind, safeSvg, wholePng } from "../lib/picture-bytes.js";

const PAGE = "https://example.com/shop/";
const paths = (icons) => icons.map((x) => x.url.pathname);
const ordered = (html) => paths(worthTrying(pageIcons(html, PAGE).icons, "example.com"));

test("icons are found whatever the quotes, the case and the order of attributes; a mask icon is not one", () => {
  const { icons, manifest } = pageIcons(`<LINK HREF='/a.png' REL="shortcut icon"><link rel=apple-touch-icon href=/b.png><link rel="mask-icon" href="/m.svg">
    <link rel="manifest" href="app.webmanifest"><link rel="stylesheet" href="/s.css"><link rel="icon">`, PAGE);
  assert.deepEqual(paths(icons), ["/a.png", "/b.png"]);
  assert.equal(manifest.href, "https://example.com/shop/app.webmanifest");
});

test("links are read against the page's base; &amp; is a plain &", () => {
  const { icons } = pageIcons('<base href="/static/"><link rel="icon" href="i.png?a=1&amp;b=2">', PAGE);
  assert.equal(icons[0].url.href, "https://example.com/static/i.png?a=1&b=2");
});

test("the sharpest goes first; from 128 px on the touch icon wins, then a linked one", () => {
  assert.deepEqual(ordered('<link rel="icon" sizes="16x16" href="/16.png"><link rel="icon" sizes="32x32 96x96" href="/96.png">'), ["/96.png", "/16.png"]);
  assert.deepEqual(ordered('<link rel="icon" type="image/svg+xml" href="/v.svg"><link rel="icon" sizes="512x512" href="/512.png"><link rel="apple-touch-icon" href="/touch.png">'), ["/touch.png", "/v.svg", "/512.png"]);
  assert.deepEqual(ordered('<link rel="icon" sizes="192x192" media="(prefers-color-scheme: dark)" href="/dark.png"><link rel="icon" sizes="192x192" href="/day.png">'), ["/day.png", "/dark.png"]);
});

test("a picture on a foreign host is not tried, the same one is tried once, and at most six are", () => {
  assert.deepEqual(ordered('<link rel="icon" href="https://www.google.com/s2/favicons?domain=example.com"><link rel="icon" href="/a.png"><link rel="icon" href="/a.png">'), ["/a.png"]);
  assert.equal(ordered(Array.from({ length: 40 }, (_, i) => `<link rel="icon" href="/${i}.png">`).join("")).length, 6);
});

test("manifest icons: a monochrome one is left out, a broken manifest gives none", () => {
  const text = JSON.stringify({ icons: [{ src: "m.png", sizes: "512x512", purpose: "monochrome" }, { src: "k.png", sizes: "512x512", purpose: "maskable" }, { src: "a.png", sizes: "192x192" }, {}, null] });
  assert.deepEqual(paths(worthTrying(manifestIcons(text, "https://example.com/pwa/app.json"), "example.com")), ["/pwa/a.png", "/pwa/k.png"]);
  for (const bad of ["", "{", "null", '{"icons":5}']) assert.deepEqual(manifestIcons(bad, PAGE), []);
});

test("a page made of unfinished tags is read in no time", () => {
  const from = Date.now();
  pageIcons("<link rel=icon ".repeat(30000), PAGE);
  pageIcons(`<link ${"a=".repeat(200000)}`, PAGE);
  assert.ok(Date.now() - from < 1000);
});

const bytes = (text) => Uint8Array.from(text, (x) => x.charCodeAt(0));

test("the kind of a picture is read from its bytes", () => {
  assert.equal(pictureKind(bytes("\x89PNG\r\n\x1a\n....")), "png");
  assert.equal(pictureKind(bytes("\xff\xd8\xff\xe0")), "jpg");
  assert.equal(pictureKind(bytes("RIFF....WEBPVP8 ")), "webp");
  assert.equal(pictureKind(bytes("\0\0\x01\0\x01")), "ico");
  assert.equal(pictureKind(bytes("GIF89a")), "gif");
  assert.equal(pictureKind(bytes('<?xml version="1.0"?>\n<!-- x --><svg viewBox="0 0 1 1"/>')), "svg");
  for (const not of ["", "<!doctype html><html><svg></svg>", "%PDF-1.7", "plain"]) assert.equal(pictureKind(bytes(not)), null, not);
});

test("an SVG that could run, grow or fetch something is refused; inner references are fine", () => {
  assert.ok(safeSvg('<svg xmlns="http://www.w3.org/2000/svg"><use href="#a"/><path fill="url(#g)"/></svg>'));
  for (const bad of ['<!DOCTYPE svg [<!ENTITY a "b">]><svg/>', "<svg><script>1</script></svg>", "<svg><foreignObject/></svg>", '<svg><image href="#x"/></svg>',
    '<svg><use xlink:href="https://evil.net/a.svg#x"/></svg>', "<svg><use href='file:///etc/passwd'/></svg>", "<svg><style>@import 'x'</style></svg>", '<svg><path fill="url(https://evil.net/x)"/></svg>']) assert.ok(!safeSvg(bad), bad);
});

test("a cut PNG is not a whole one", () => {
  const png = bytes("\x89PNG\r\n\x1a\n....IEND\xaeB\x60\x82");
  assert.ok(wholePng(png));
  assert.ok(!wholePng(png.slice(0, -3)));
  for (const not of [null, new Uint8Array(), bytes("junk")]) assert.ok(!wholePng(not));
});

test("bytes become text up to the limit", () => {
  const long = bytes("a".repeat(20000));
  assert.equal(asText(long).length, 20000);
  assert.equal(asText(long, 9000).length, 9000);
});
