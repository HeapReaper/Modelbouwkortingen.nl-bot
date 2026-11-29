import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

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

async function readSessions(filePath) {
  try {
    const data = JSON.parse(await readFile(filePath, "utf8"));
    return data && typeof data === "object" && !Array.isArray(data) ? data : {};
  } catch (err) {
    if (err.code === "ENOENT") return {};
    throw err;
  }
}

async function writeSessions(filePath, sessions) {
  await mkdir(dirname(filePath), { recursive: true });
  const tempPath = `${filePath}.${process.pid}.tmp`;
  await writeFile(tempPath, JSON.stringify(sessions), { mode: 0o600 });
  await rename(tempPath, filePath);
}

function removeExpired(sessions, now, ttlMs) {
  for (const [id, session] of Object.entries(sessions)) {
    if (!session || now - session.updatedAt > ttlMs) delete sessions[id];
  }
}

export async function saveSearchSession(filePath, sessionId, session, ttlMs) {
  return withWriteLock(async () => {
    const sessions = await readSessions(filePath);
    removeExpired(sessions, Date.now(), ttlMs);
    sessions[sessionId] = session;
    await writeSessions(filePath, sessions);
  });
}

export async function getSearchSession(filePath, sessionId, ttlMs) {
  return withWriteLock(async () => {
    const sessions = await readSessions(filePath);
    const session = sessions[sessionId];
    if (!session || Date.now() - session.updatedAt > ttlMs) {
      if (session) {
        delete sessions[sessionId];
        await writeSessions(filePath, sessions);
      }
      return null;
    }
    return session;
  });
}

export async function updateSearchSession(filePath, sessionId, session, ttlMs) {
  return withWriteLock(async () => {
    const sessions = await readSessions(filePath);
    const stored = sessions[sessionId];
    if (!stored || Date.now() - stored.updatedAt > ttlMs) {
      if (stored) {
        delete sessions[sessionId];
        await writeSessions(filePath, sessions);
      }
      return false;
    }
    sessions[sessionId] = session;
    await writeSessions(filePath, sessions);
    return true;
  });
}
