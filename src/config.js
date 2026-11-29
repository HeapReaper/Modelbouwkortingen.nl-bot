import "dotenv/config";

/**
 * Normaliseert de API URL naar het /api/producten endpoint.
 * @param {string} rawUrl
 * @returns {string}
 */
export function normalizeApiUrl(rawUrl) {
  const url = new URL(rawUrl.trim());
  if (url.pathname === "/" || url.pathname === "") {
    url.pathname = "/api/producten";
  } else {
    url.pathname = url.pathname.replace(/\/+$/, "");
  }
  return url.toString();
}

/**
 * Leest en valideert de verplichte omgevingsvariabelen.
 * @param {{ requireClientId?: boolean }} [opts]
 */
export function loadConfig(opts = {}) {
  const discordToken = process.env.DISCORD_TOKEN?.trim();
  const discordClientId = process.env.DISCORD_CLIENT_ID?.trim() || null;
  const rawApiUrl = process.env.API_URL?.trim();
  const apiToken = process.env.API_TOKEN?.trim();
  const devGuildId = process.env.DISCORD_DEV_GUILD_ID?.trim() || null;

  const missing = [];
  if (!discordToken) missing.push("DISCORD_TOKEN");
  if (opts.requireClientId && !discordClientId) missing.push("DISCORD_CLIENT_ID");
  if (!rawApiUrl) missing.push("API_URL");
  if (!apiToken) missing.push("API_TOKEN");

  if (missing.length > 0) {
    throw new Error(
      `Ontbrekende omgevingsvariabelen in .env: ${missing.join(", ")}`,
    );
  }

  return {
    discordToken,
    discordClientId,
    apiUrl: normalizeApiUrl(rawApiUrl),
    apiToken,
    devGuildId,
    wishlistFile: process.env.WISHLIST_FILE?.trim() || "./data/wishlists.json",
    sessionFile: process.env.SESSION_FILE?.trim() || "./data/search-sessions.json",
  };
}
