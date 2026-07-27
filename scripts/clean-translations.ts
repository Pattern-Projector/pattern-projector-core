import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const SRC_DIR = path.resolve(__dirname, "../src");
const MESSAGES_DIR = path.resolve(__dirname, "../messages");

// Whitelisted prefixes for dynamic translation keys
const WHITELIST = [
  "Header.",
  "Core.",
  "StitchMenu.fillLine.",
  "ScaleMenu.", // Let's keep scale menu just in case
  "MovementPad."
];

function getFiles(dir: string, ext: string): string[] {
  let results: string[] = [];
  const list = fs.readdirSync(dir);
  for (const file of list) {
    const filePath = path.join(dir, file);
    const stat = fs.statSync(filePath);
    if (stat && stat.isDirectory()) {
      results = results.concat(getFiles(filePath, ext));
    } else if (file.endsWith(ext)) {
      results.push(filePath);
    }
  }
  return results;
}

const EXTRACT_REGEX = /t(?:Node)?\(['"]([^'"]+)['"]\)/g;

function extractUsedKeys(): Set<string> {
  const files = [...getFiles(SRC_DIR, ".ts"), ...getFiles(SRC_DIR, ".tsx")];
  const keys = new Set<string>();

  for (const file of files) {
    const content = fs.readFileSync(file, "utf-8");
    let match;
    while ((match = EXTRACT_REGEX.exec(content)) !== null) {
      keys.add(match[1]);
    }
  }
  return keys;
}

function cleanObject(obj: any, usedKeys: Set<string>, currentPath: string = "") {
  let removedCount = 0;
  for (const key in obj) {
    const fullPath = currentPath ? `${currentPath}.${key}` : key;
    
    if (typeof obj[key] === "object" && obj[key] !== null) {
      removedCount += cleanObject(obj[key], usedKeys, fullPath);
      if (Object.keys(obj[key]).length === 0) {
        delete obj[key];
      }
    } else {
      const isUsed = usedKeys.has(fullPath);
      const isWhitelisted = WHITELIST.some(prefix => fullPath.startsWith(prefix));
      
      if (!isUsed && !isWhitelisted) {
        console.log(`Removing unused key: ${fullPath}`);
        delete obj[key];
        removedCount++;
      }
    }
  }
  return removedCount;
}

const usedKeys = extractUsedKeys();
console.log(`Found ${usedKeys.size} explicit translation keys in src/`);

const isDryRun = process.argv.includes("--dry-run");

const messageFiles = fs.readdirSync(MESSAGES_DIR).filter(f => f.endsWith(".json"));

for (const file of messageFiles) {
  const filePath = path.join(MESSAGES_DIR, file);
  const data = JSON.parse(fs.readFileSync(filePath, "utf-8"));
  
  const removed = cleanObject(data, usedKeys);
  
  if (!isDryRun) {
    fs.writeFileSync(filePath, JSON.stringify(data, null, 2) + "\n", "utf-8");
    console.log(`Cleaned ${file} (removed ${removed} keys)`);
  } else {
    console.log(`[DRY RUN] Would clean ${file} (remove ${removed} keys)`);
  }
}
