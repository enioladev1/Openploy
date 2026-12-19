const ASSET_EXTENSION =
  /\.(?:js|mjs|css|map|png|jpe?g|gif|svg|webp|avif|ico|bmp|woff2?|ttf|otf|eot|mp4|webm|mp3|ogg|wav|pdf|zip|gz|json|xml|txt|wasm)$/i;

/**
 * A "page view" is a person opening a page: a GET for an HTML document that
 * succeeded (or redirected). Images, scripts, API calls and the like still
 * count as requests, but not as pages - otherwise one page load would look
 * like thirty visits.
 */
export function isPageView(method: string, path: string, accept: string, status: number): boolean {
  if (method !== "GET" || status >= 400) return false;
  if (ASSET_EXTENSION.test(path)) return false;
  return accept.toLowerCase().includes("text/html");
}

const MAX_PAGE_KEY = 200;

/** The page key shown in "Top pages": no trailing slash (so /about and /about/ are one page), capped in length. */
export function pageKey(path: string): string {
  const withoutTrailingSlash = path.length > 1 ? path.replace(/\/+$/, "") : path;
  return (withoutTrailingSlash || "/").slice(0, MAX_PAGE_KEY);
}

export const DIRECT_REFERRER = "Direct / none";

/** The referring site's hostname, or "Direct / none" - including when the visitor just clicked around inside the site itself. */
export function referrerKey(referer: string, ownHost: string): string {
  if (referer === "") return DIRECT_REFERRER;
  let hostname: string;
  try {
    const url = new URL(referer);
    if (url.protocol !== "http:" && url.protocol !== "https:") return DIRECT_REFERRER;
    hostname = url.hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return DIRECT_REFERRER;
  }
  if (hostname === "" || hostname === ownHost.replace(/^www\./, "")) return DIRECT_REFERRER;
  return hostname.slice(0, 100);
}
