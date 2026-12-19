export type DeviceType = "Desktop" | "Mobile" | "Tablet";

export interface UserAgentInfo {
  isBot: boolean;
  browser: string;
  os: string;
  device: DeviceType;
}

// Automated clients. Deliberately broad: analytics is for people, and a
// missing user agent is almost always a script or a scanner.
const BOT_PATTERN =
  /bot\b|bot[\/;)]|crawl|spider|slurp|facebookexternalhit|embedly|preview|monitor|uptime|pingdom|headless|lighthouse|pagespeed|curl\/|wget|python-requests|python-urllib|aiohttp|go-http-client|okhttp|java\/|libwww|httpclient|axios|node-fetch|undici|postman|insomnia|scrapy|nmap|zgrab|masscan|censys|nikto|sqlmap|expanse|netcraft|semrush|ahrefs|mj12|dotbot/i;

function detectBrowser(ua: string): string {
  // Order matters: most of these still say "Chrome" and "Safari" too.
  if (/\bEdg(e|A|iOS)?\//.test(ua)) return "Edge";
  if (/\bOPR\/|\bOpera\b/.test(ua)) return "Opera";
  if (/SamsungBrowser\//.test(ua)) return "Samsung Internet";
  if (/\bFirefox\/|\bFxiOS\//.test(ua)) return "Firefox";
  if (/\bCriOS\/|\bChrome\//.test(ua)) return "Chrome";
  if (/\bSafari\//.test(ua) && /\bVersion\//.test(ua)) return "Safari";
  return "Other";
}

function detectOs(ua: string): string {
  if (/Windows/.test(ua)) return "Windows";
  if (/iPhone|iPad|iPod/.test(ua)) return "iOS";
  if (/Android/.test(ua)) return "Android";
  if (/CrOS/.test(ua)) return "ChromeOS";
  if (/Macintosh|Mac OS X/.test(ua)) return "macOS";
  if (/Linux|X11/.test(ua)) return "Linux";
  return "Other";
}

function detectDevice(ua: string): DeviceType {
  if (/iPad|Tablet/.test(ua) || (/Android/.test(ua) && !/Mobile/.test(ua))) return "Tablet";
  if (/Mobi|iPhone|iPod|Android/.test(ua)) return "Mobile";
  return "Desktop";
}

export function classifyUserAgent(userAgent: string): UserAgentInfo {
  const ua = userAgent.trim();
  const isBot = ua === "" || BOT_PATTERN.test(ua);
  return { isBot, browser: detectBrowser(ua), os: detectOs(ua), device: detectDevice(ua) };
}
