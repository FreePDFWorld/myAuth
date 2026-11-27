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
