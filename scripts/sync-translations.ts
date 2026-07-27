import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const CORE_MESSAGES_DIR = path.resolve(__dirname, "../messages");
const OLD_MESSAGES_DIR = path.resolve(__dirname, "../../pattern-projector/messages");

// Helper to flatten an object to key-value pairs
function flattenObject(obj: any, prefix = ""): Record<string, string> {
  let result: Record<string, string> = {};
  for (const key in obj) {
    const fullPath = prefix ? `${prefix}.${key}` : key;
    if (typeof obj[key] === "object" && obj[key] !== null) {
      result = { ...result, ...flattenObject(obj[key], fullPath) };
    } else {
      result[fullPath] = obj[key];
    }
  }
  return result;
}

// Helper to set a nested value in an object
function setNestedValue(obj: any, path: string, value: string) {
  const keys = path.split(".");
  let current = obj;
  for (let i = 0; i < keys.length - 1; i++) {
    const key = keys[i];
    if (!current[key]) {
      current[key] = {};
    }
    current = current[key];
  }
  current[keys[keys.length - 1]] = value;
}

// Check if a nested key exists and is a string
function getNestedValue(obj: any, path: string): string | undefined {
  const keys = path.split(".");
  let current = obj;
  for (const key of keys) {
    if (current && typeof current === "object" && key in current) {
      current = current[key];
    } else {
      return undefined;
    }
  }
  return typeof current === "string" ? current : undefined;
}

function main() {
  if (!fs.existsSync(OLD_MESSAGES_DIR)) {
    console.error(`Old messages directory not found at ${OLD_MESSAGES_DIR}`);
    console.error("Please make sure the pattern-projector repository is adjacent to pattern-projector-core.");
    process.exit(1);
  }

  // 1. Read core en.json
  const coreEnPath = path.join(CORE_MESSAGES_DIR, "en.json");
  const coreEn = JSON.parse(fs.readFileSync(coreEnPath, "utf-8"));
  const coreEnFlat = flattenObject(coreEn);

  // 2. Read old en.json and build reverse map (English text -> Old Key Path)
  const oldEnPath = path.join(OLD_MESSAGES_DIR, "en.json");
  const oldEn = JSON.parse(fs.readFileSync(oldEnPath, "utf-8"));
  const oldEnFlat = flattenObject(oldEn);
  
  const oldEnReverseMap: Record<string, string> = {};
  for (const [key, value] of Object.entries(oldEnFlat)) {
    oldEnReverseMap[value] = key;
  }

  // 3. For each language, find missing translations and port them over
  const langs = fs.readdirSync(CORE_MESSAGES_DIR)
    .filter(f => f.endsWith(".json") && f !== "en.json")
    .map(f => f.replace(".json", ""));

  for (const lang of langs) {
    const coreLangPath = path.join(CORE_MESSAGES_DIR, `${lang}.json`);
    const coreLang = JSON.parse(fs.readFileSync(coreLangPath, "utf-8"));
    
    let oldLangFlat: Record<string, string> = {};
    const oldLangPath = path.join(OLD_MESSAGES_DIR, `${lang}.json`);
    if (fs.existsSync(oldLangPath)) {
      const oldLang = JSON.parse(fs.readFileSync(oldLangPath, "utf-8"));
      oldLangFlat = flattenObject(oldLang);
    } else {
      console.log(`Language ${lang} not found in old pattern-projector. Skipping.`);
      continue;
    }

    let addedCount = 0;

    for (const [coreKey, englishText] of Object.entries(coreEnFlat)) {
      const existingTranslation = getNestedValue(coreLang, coreKey);
      
      // If translation is missing or equals the English text (which might mean untranslated)
      if (!existingTranslation || existingTranslation === englishText) {
        const oldKey = oldEnReverseMap[englishText];
        if (oldKey && oldLangFlat[oldKey]) {
          // We found a translation in the old repo!
          const translation = oldLangFlat[oldKey];
          // Only copy if it's actually translated (different from English, or if it's the exact translation)
          // Wait, sometimes English and target language are the same (e.g. brand names), but if it's in old repo, we trust it.
          if (translation !== existingTranslation) {
            setNestedValue(coreLang, coreKey, translation);
            addedCount++;
            // console.log(`[${lang}] Synced '${coreKey}' from old key '${oldKey}'`);
          }
        }
      }
    }

    if (addedCount > 0) {
      fs.writeFileSync(coreLangPath, JSON.stringify(coreLang, null, 2) + "\n", "utf-8");
      console.log(`Synced ${addedCount} translations for ${lang}.json`);
    } else {
      console.log(`No new translations to sync for ${lang}.json`);
    }
  }
}

main();
