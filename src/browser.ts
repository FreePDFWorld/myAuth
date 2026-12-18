export const isFirefox = navigator.userAgent.indexOf("Firefox") >= 0;
export const isWebKit = navigator.userAgent.indexOf("AppleWebKit") >= 0;
export const isEdge =
  /\bEdg\//.test(navigator.userAgent) ||
  /\bEdgA?\//.test(navigator.userAgent) ||
  navigator.userAgent.indexOf("Edg") >= 0;
export const isOpera = /\bOPR\//.test(navigator.userAgent);
export const isVivaldi = /\bVivaldi\//.test(navigator.userAgent);
export const isChromium = navigator.userAgent.indexOf("Chrome") >= 0;
export const isSafari =
  !isChromium && navigator.userAgent.indexOf("Safari") >= 0;
export const isChrome =
  isChromium && !isEdge && !isOpera && !isVivaldi;

export function isChromeBrowser(): boolean {
  const ua = typeof navigator !== "undefined" ? navigator.userAgent : "";
  const chromium = ua.indexOf("Chrome") >= 0;
  const edge =
    /\bEdg\//.test(ua) || /\bEdgA?\//.test(ua) || ua.indexOf("Edg") >= 0;
  const opera = /\bOPR\//.test(ua);
  const vivaldi = /\bVivaldi\//.test(ua);
  return chromium && !edge && !opera && !vivaldi;
}

export async function isBraveBrowser(): Promise<boolean> {
  try {
    const nav = navigator as Navigator & {
      brave?: { isBrave?: () => Promise<boolean> };
    };
    return Boolean(await nav.brave?.isBrave?.());
  } catch {
    return false;
  }
}
