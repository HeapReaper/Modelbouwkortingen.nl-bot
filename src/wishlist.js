import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

const MAX_ITEMS = 50;
let writeQueue = Promise.resolve();

async function withWriteLock(operation) {
  const previous = writeQueue;
  let release;
  writeQueue = new Promise((resolve) => { release = resolve; });
  await previous;
  try {
    return await operation();
  } finally {
    release();
  }
}

async function readStore(filePath) {
  try {
    const parsed = JSON.parse(await readFile(filePath, "utf8"));
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch (err) {
    if (err.code === "ENOENT") return {};
    throw err;
  }
}

async function writeStore(filePath, store) {
  await mkdir(dirname(filePath), { recursive: true });
  const tempPath = `${filePath}.${process.pid}.tmp`;
  await writeFile(tempPath, JSON.stringify(store, null, 2), { mode: 0o600 });
  await rename(tempPath, filePath);
}

function compactProduct(product) {
  return {
    name: String(product.name || "Onbekend product").slice(0, 256),
    url: product.url || product.siteUrl || null,
    imageUrl: product.imageUrl || null,
    price: typeof product.price === "number" && Number.isFinite(product.price) ? product.price : null,
    supplier: product.supplier?.name || null,
    savedAt: new Date().toISOString(),
  };
}

export async function listSavedProducts(filePath, userId) {
  const store = await readStore(filePath);
  return Array.isArray(store[userId]) ? store[userId] : [];
}

export async function saveProduct(filePath, userId, product) {
  return withWriteLock(async () => {
    const store = await readStore(filePath);
    const items = Array.isArray(store[userId]) ? store[userId] : [];
    const compact = compactProduct(product);
    const identity = compact.url || compact.name;
    const existingIndex = items.findIndex((item) => (item.url || item.name) === identity);
    if (existingIndex >= 0) {
      items[existingIndex] = compact;
      store[userId] = items;
      await writeStore(filePath, store);
      return { saved: true, updated: true, count: items.length };
    }
    if (items.length >= MAX_ITEMS) return { saved: false, full: true, count: items.length };
    items.push(compact);
    store[userId] = items;
    await writeStore(filePath, store);
    return { saved: true, updated: false, count: items.length };
  });
}

export async function removeSavedProduct(filePath, userId, oneBasedIndex) {
  return withWriteLock(async () => {
    const store = await readStore(filePath);
    const items = Array.isArray(store[userId]) ? store[userId] : [];
    if (!Number.isInteger(oneBasedIndex) || oneBasedIndex < 1 || oneBasedIndex > items.length) {
      return null;
    }
    const [removed] = items.splice(oneBasedIndex - 1, 1);
    store[userId] = items;
    await writeStore(filePath, store);
    return { product: removed, count: items.length };
  });
}
