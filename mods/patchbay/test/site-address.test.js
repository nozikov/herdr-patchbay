import { test } from "node:test";
import assert from "node:assert/strict";
import { ipInHost, isPublicIp, pinned, resolvedIps, sameSite, siteUrl, webUrl } from "../lib/site-address.js";

test("a typed address without a scheme is https; http stays only when the owner typed it", () => {
  assert.equal(siteUrl(" example.com ").href, "https://example.com/");
  assert.equal(siteUrl("example.com:8443/a?b=1").href, "https://example.com:8443/a?b=1");
  assert.equal(siteUrl("http://example.com").href, "http://example.com/");
  assert.equal(siteUrl("пример.рф").hostname, "xn--e1afmkfd.xn--p1ai");
});

test("what is not a web address is refused: other schemes, spaces, a user or password, nothing, too long", () => {
  for (const bad of ["", "  ", null, "file:///etc/passwd", "ftp://example.com", "a b.com", "https://me:pw@example.com", "https://me@example.com", `example.com/${"a".repeat(3000)}`]) {
    assert.equal(siteUrl(bad), null, String(bad));
  }
});

test("a redirect or a link never falls from https to http, nor to another scheme", () => {
  assert.equal(webUrl("http://example.com/"), null);
  assert.equal(webUrl("http://example.com/", { http: true }).href, "http://example.com/");
  for (const bad of ["file:///etc/passwd", "data:image/png;base64,AA", "javascript:1"]) assert.equal(webUrl(bad, { base: "https://example.com", http: true }), null);
});

test("only addresses of the open internet are public", () => {
  for (const ip of ["93.184.216.34", "8.8.8.8", "172.15.0.1", "172.32.0.1", "100.63.0.1", "100.128.0.1", "2606:4700:10::ac42:93f3", "2a02:6b8:a::a"]) assert.ok(isPublicIp(ip), ip);
  for (const ip of ["0.0.0.0", "10.1.2.3", "100.64.0.1", "127.0.0.1", "127.9.9.9", "169.254.169.254", "172.16.0.1", "172.31.255.255", "192.168.1.1", "198.18.0.1", "224.0.0.1", "255.255.255.255",
    "1.2.3", "300.1.1.1", "", "::", "::1", "::ffff:127.0.0.1", "::ffff:8.8.8.8", "fe80::1", "fc00::1", "fd12::1", "ff02::1", "64:ff9b::7f00:1", "2002:7f00:1::", "2001::1", "2001:db8::1", "fe80::1%en0"]) assert.ok(!isPublicIp(ip), ip);
});

test("an address written as numbers in any form is seen as the IP it is", () => {
  for (const host of ["2130706433", "0x7f.1", "0177.0.0.1", "127.1"]) assert.equal(ipInHost(siteUrl(`http://${host}/`).hostname), "127.0.0.1", host);
  assert.equal(ipInHost(siteUrl("http://[::1]/").hostname), "::1");
  assert.equal(ipInHost("example.com"), null);
});

test("the resolver's answer gives every address, IPv4 first, and curl is pinned to them", () => {
  const ips = resolvedIps("name: example.com\nipv6_address: 2606:4700::1\n\nname: example.com\nip_address: 1.2.3.4\nip_address: 1.2.3.5\n\n");
  assert.deepEqual(ips, ["1.2.3.4", "1.2.3.5", "2606:4700::1"]);
  assert.equal(pinned(new URL("https://example.com/x"), ips), "example.com:443:1.2.3.4,1.2.3.5,[2606:4700::1]");
  assert.equal(pinned(new URL("http://example.com:8080/x"), ["1.2.3.4"]), "example.com:8080:1.2.3.4");
  assert.deepEqual(resolvedIps(""), []);
});

test("the site itself is its host, its parent and its subdomains, never a foreign host that only looks alike", () => {
  for (const [host, page] of [["example.com", "www.example.com"], ["static.example.com", "example.com"], ["static.example.com", "www.example.com"], ["example.com", "app.example.com"]]) assert.ok(sameSite(host, page), host);
  for (const [host, page] of [["badexample.com", "example.com"], ["example.com.evil.net", "example.com"], ["www.google.com", "example.com"], ["com", "example.com"]]) assert.ok(!sameSite(host, page), host);
});
