export interface RecentFile {
  id: string;
  name: string;
  type: "pdf" | "img";
  lastOpened: number;
  data: Blob;
}

const DB_NAME = "PatternProjectorDB";
const STORE_NAME = "files";

async function getDB() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () =>
      request.result.createObjectStore(STORE_NAME, { keyPath: "id" });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function saveFileToIDB(file: File): Promise<RecentFile> {
  const db = await getDB();
  const recentFile: RecentFile = {
    id: crypto.randomUUID(),
    name: file.name,
    type: file.type.includes("pdf") ? "pdf" : "img",
    lastOpened: Date.now(),
    data: file, // Store the blob directly
  };

  return new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE_NAME, "readwrite");
    transaction.objectStore(STORE_NAME).put(recentFile);
    transaction.oncomplete = () => resolve(recentFile);
    transaction.onerror = () => reject(transaction.error);
  });
}

export async function getAllRecentFiles(): Promise<RecentFile[]> {
  const db = await getDB();
  return new Promise((resolve) => {
    const transaction = db.transaction(STORE_NAME, "readonly");
    const request = transaction.objectStore(STORE_NAME).getAll();
    request.onsuccess = () => {
      const results = request.result as RecentFile[];
      resolve(results.sort((a, b) => b.lastOpened - a.lastOpened));
    };
  });
}
