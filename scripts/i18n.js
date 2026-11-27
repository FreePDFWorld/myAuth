"use strict";

// Synchronizes all non-English _locales/*/messages.json files against _locales/en/messages.json:
// - Keeps extName, extShortName, and extDesc aligned (within Chrome Web Store 132-char limit)
// - Adds missing English fallback keys for new myAuth features
// - Removes obsolete keys that no longer exist in _locales/en/messages.json
// - Cleans legacy product naming in delete_all_warning

const fs = require("fs");
const path = require("path");

const localesDir = path.resolve(__dirname, "..", "_locales");

function readLocaleFile(filename) {
  const raw = fs.readFileSync(filename, "utf8").replace(/^\uFEFF/, "");
  return JSON.parse(raw);
}

function syncLocales() {
  const enMessages = readLocaleFile(path.join(localesDir, "en", "messages.json"));
  const enExtDesc = enMessages.extDesc?.message || "";
  if (!enExtDesc || enExtDesc.length > 132) {
    throw new Error(
      `Invalid _locales/en extDesc length (${enExtDesc.length}); Chrome Web Store requires <= 132 characters.`
    );
  }

  const enKeys = Object.keys(enMessages);
  const dirs = fs.readdirSync(localesDir).sort();
  let updatedCount = 0;

  for (const locale of dirs) {
    if (locale === "en") continue;
    const filePath = path.join(localesDir, locale, "messages.json");
    if (!fs.existsSync(filePath)) continue;

    const current = readLocaleFile(filePath);
    const next = {};

    for (const key of enKeys) {
      if (key === "extName" || key === "extShortName" || key === "extDesc") {
        next[key] = { ...enMessages[key] };
        continue;
      }

      if (Object.prototype.hasOwnProperty.call(current, key)) {
        const entry = { ...current[key] };
        if (key === "delete_all_warning" && typeof entry.message === "string") {
          entry.message = entry.message.replace(/\bAuthentificator\b|\bAuthenticator\b/g, "myAuth");
        }
        next[key] = entry;
      } else {
        next[key] = { ...enMessages[key] };
      }
    }

    fs.writeFileSync(filePath, `${JSON.stringify(next, null, 2)}\n`, "utf8");
    updatedCount += 1;
  }

  console.log(
    `Synchronized ${updatedCount} non-English locale files (${enKeys.length} keys each, extDesc=${enExtDesc.length}/132 chars).`
  );
}

syncLocales();
