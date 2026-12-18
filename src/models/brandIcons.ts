import {
  si1password,
  siApple,
  siAtlassian,
  siAuth0,
  siBinance,
  siBitbucket,
  siBitwarden,
  siCloudflare,
  siCoinbase,
  siDigitalocean,
  siDiscord,
  siDocker,
  siDropbox,
  siEpicgames,
  siFacebook,
  siFigma,
  siFirebase,
  siGithub,
  siGitlab,
  siGoogle,
  siInstagram,
  siMongodb,
  siNetlify,
  siNotion,
  siNpm,
  siNvidia,
  siOkta,
  siPaypal,
  siProton,
  siReddit,
  siShopify,
  siSteam,
  siStripe,
  siTailscale,
  siTwitch,
  siVercel,
  siWordpress,
  siX,
  siZoom,
} from "simple-icons";

export interface BrandIconSpec {
  path?: string;
  imageUrl?: string;
  bg: string;
  fg: string;
}

interface BrandRule {
  keywords: string[];
  icon: BrandIconSpec;
}

function fromSimpleIcon(
  si: { path: string; hex: string },
  bg = "#F1F3F4"
): BrandIconSpec {
  return {
    path: si.path,
    bg,
    fg: `#${si.hex}`,
  };
}

const BRAND_RULES: BrandRule[] = [
  {
    keywords: ["freepdfworld", "freepdf", "fpw"],
    icon: {
      imageUrl: "../images/freepdfworld.png",
      bg: "#E8F0FE",
      fg: "#1967D2",
    },
  },
  {
    keywords: ["google", "gmail", "gcp", "google cloud", "youtube"],
    icon: fromSimpleIcon(siGoogle, "#E8F0FE"),
  },
  { keywords: ["github"], icon: fromSimpleIcon(siGithub, "#F1F3F4") },
  { keywords: ["gitlab"], icon: fromSimpleIcon(siGitlab, "#FCE8E6") },
  { keywords: ["bitbucket"], icon: fromSimpleIcon(siBitbucket, "#E8F0FE") },
  {
    keywords: ["amazon web services", "aws", "amazon"],
    icon: {
      path: "M18.7 13.2c-2.2 1.6-5.4 2.5-8.1 2.5-3.8 0-7.2-1.4-9.8-3.7-.2-.2 0-.5.2-.3 2.8 1.6 6.2 2.6 9.8 2.6 2.4 0 5.1-.5 7.5-1.5.4-.2.7.2.4.4zm1-1.1c-.3-.4-1.9-.2-2.6-.1-.2 0-.2-.2-.1-.3 1.3-.9 3.4-.6 3.6-.3.3.3-.1 2.4-1.3 3.4-.2.2-.4.1-.3-.1.3-.6.9-2.2.7-2.6z",
      bg: "#FEF7E0",
      fg: "#FF9900",
    },
  },
  {
    keywords: ["microsoft", "azure", "office 365", "outlook", "live.com", "xbox"],
    icon: {
      path: "M3 3h8.5v8.5H3V3zm9.5 0H21v8.5h-8.5V3zM3 12.5h8.5V21H3v-8.5zm9.5 0H21V21h-8.5v-8.5z",
      bg: "#E8F0FE",
      fg: "#0078D4",
    },
  },
  { keywords: ["cloudflare"], icon: fromSimpleIcon(siCloudflare, "#FEF7E0") },
  { keywords: ["apple", "icloud"], icon: fromSimpleIcon(siApple, "#F1F3F4") },
  { keywords: ["discord"], icon: fromSimpleIcon(siDiscord, "#EDE7F6") },
  {
    keywords: ["slack"],
    icon: {
      path: "M6.5 14.5a2 2 0 1 1-2-2h2v2zm1 0a2 2 0 1 1 4 0v5a2 2 0 1 1-4 0v-5zm2-8a2 2 0 1 1 2-2v2h-2zm0 1a2 2 0 1 1 0 4h-5a2 2 0 1 1 0-4h5zm8 2a2 2 0 1 1 2 2h-2v-2zm-1 0a2 2 0 1 1-4 0v-5a2 2 0 1 1 4 0v5zm-2 8a2 2 0 1 1-2 2v-2h2zm0-1a2 2 0 1 1 0-4h5a2 2 0 1 1 0 4h-5z",
      bg: "#F3E8FD",
      fg: "#4A154B",
    },
  },
  { keywords: ["stripe"], icon: fromSimpleIcon(siStripe, "#EDE7F6") },
  { keywords: ["steam"], icon: fromSimpleIcon(siSteam, "#E8EAF6") },
  { keywords: ["dropbox"], icon: fromSimpleIcon(siDropbox, "#E8F0FE") },
  { keywords: ["digitalocean"], icon: fromSimpleIcon(siDigitalocean, "#E8F0FE") },
  { keywords: ["vercel"], icon: fromSimpleIcon(siVercel, "#F1F3F4") },
  { keywords: ["netlify"], icon: fromSimpleIcon(siNetlify, "#E4F7FB") },
  { keywords: ["docker"], icon: fromSimpleIcon(siDocker, "#E8F0FE") },
  { keywords: ["npm"], icon: fromSimpleIcon(siNpm, "#FCE8E6") },
  { keywords: ["proton", "protonmail", "protonpass"], icon: fromSimpleIcon(siProton, "#EDE7F6") },
  { keywords: ["bitwarden", "vaultwarden"], icon: fromSimpleIcon(siBitwarden, "#E8F0FE") },
  { keywords: ["1password"], icon: fromSimpleIcon(si1password, "#E8F0FE") },
  { keywords: ["okta"], icon: fromSimpleIcon(siOkta, "#E8F0FE") },
  { keywords: ["auth0"], icon: fromSimpleIcon(siAuth0, "#FCE8E6") },
  { keywords: ["paypal"], icon: fromSimpleIcon(siPaypal, "#E8F0FE") },
  { keywords: ["coinbase"], icon: fromSimpleIcon(siCoinbase, "#E8F0FE") },
  { keywords: ["binance"], icon: fromSimpleIcon(siBinance, "#FEF7E0") },
  { keywords: ["facebook", "meta"], icon: fromSimpleIcon(siFacebook, "#E8F0FE") },
  { keywords: ["instagram"], icon: fromSimpleIcon(siInstagram, "#FCE8E6") },
  { keywords: ["twitter", "x.com"], icon: fromSimpleIcon(siX, "#F1F3F4") },
  {
    keywords: ["linkedin"],
    icon: {
      path: "M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zm3.2 6.5H5.8V18h2.4V9.5zM7 6a1.4 1.4 0 1 0 0 2.8A1.4 1.4 0 0 0 7 6zm11 6.7c0-2.1-1.1-3.4-3-3.4-1.3 0-2.1.7-2.4 1.3V9.5h-2.4V18h2.4v-4.4c0-1.2.4-2 1.6-2 1 0 1.4.8 1.4 2V18H18v-5.3z",
      bg: "#E8F0FE",
      fg: "#0A66C2",
    },
  },
  { keywords: ["reddit"], icon: fromSimpleIcon(siReddit, "#FCE8E6") },
  { keywords: ["twitch"], icon: fromSimpleIcon(siTwitch, "#F3E8FD") },
  { keywords: ["shopify"], icon: fromSimpleIcon(siShopify, "#E6F4EA") },
  { keywords: ["wordpress"], icon: fromSimpleIcon(siWordpress, "#E8F0FE") },
  { keywords: ["atlassian", "jira", "confluence"], icon: fromSimpleIcon(siAtlassian, "#E8F0FE") },
  { keywords: ["zoom"], icon: fromSimpleIcon(siZoom, "#E8F0FE") },
  { keywords: ["notion"], icon: fromSimpleIcon(siNotion, "#F1F3F4") },
  { keywords: ["figma"], icon: fromSimpleIcon(siFigma, "#FCE8E6") },
  {
    keywords: ["heroku"],
    icon: {
      path: "M6 3h12a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1zm3 4v10h2v-4.5c1.5-.8 3-1 3 1V17h2v-3.5c0-2.8-2.5-3.2-5-1.8V7H9z",
      bg: "#EDE7F6",
      fg: "#430098",
    },
  },
  { keywords: ["mongodb"], icon: fromSimpleIcon(siMongodb, "#E6F4EA") },
  { keywords: ["firebase"], icon: fromSimpleIcon(siFirebase, "#FEF7E0") },
  { keywords: ["nvidia"], icon: fromSimpleIcon(siNvidia, "#E6F4EA") },
  { keywords: ["epic games"], icon: fromSimpleIcon(siEpicgames, "#F1F3F4") },
  { keywords: ["tailscale"], icon: fromSimpleIcon(siTailscale, "#F1F3F4") },
  {
    keywords: ["oracle"],
    icon: {
      path: "M8 7h8a5 5 0 0 1 0 10H8A5 5 0 0 1 8 7zm0 2.5a2.5 2.5 0 0 0 0 5h8a2.5 2.5 0 0 0 0-5H8z",
      bg: "#FCE8E6",
      fg: "#C74634",
    },
  },
];

export function matchBrandIcon(
  issuer: string,
  account = ""
): BrandIconSpec | null {
  const cleanIssuer = (issuer || "").split("::")[0].trim().toLowerCase();
  if (cleanIssuer) {
    for (const rule of BRAND_RULES) {
      for (const kw of rule.keywords) {
        if (cleanIssuer === kw || cleanIssuer.includes(kw)) {
          return rule.icon;
        }
      }
    }
    return null;
  }

  const cleanAccount = (account || "").trim().toLowerCase();
  if (cleanAccount.includes("@")) {
    const domain = cleanAccount.split("@")[1] || "";
    for (const rule of BRAND_RULES) {
      for (const kw of rule.keywords) {
        if (kw.length >= 4 && domain.includes(kw)) {
          return rule.icon;
        }
      }
    }
  }

  return null;
}
