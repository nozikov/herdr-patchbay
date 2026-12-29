export function compactMasks(body) {
  const urls = new Map();
  const html = body.replace(/url\(&quot;data:image\/svg\+xml;base64,[A-Za-z0-9+/=]+&quot;\)/g, (url) => {
    if (!urls.has(url)) urls.set(url, `--pb-mask-${urls.size}`);
    return `var(${urls.get(url)})`;
  });
  return { html, style: [...urls].map(([url, name]) => `${name}:${url}`).join(';') };
}
