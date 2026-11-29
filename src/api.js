export class ApiError extends Error {
  /**
   * @param {string} message
   * @param {{ status?: number; code?: string }} [details]
   */
  constructor(message, details = {}) {
    super(message);
    this.name = "ApiError";
    this.status = details.status ?? null;
    this.code = details.code ?? null;
  }
}

/**
 * @typedef {Object} ProductFilters
 * @property {string} [q]
 * @property {string} [categorie]
 * @property {string} [shop]
 * @property {string} [merk]
 * @property {boolean} [voorraad]
 * @property {boolean} [deals]
 * @property {number} [korting]
 * @property {number} [min]
 * @property {number} [max]
 * @property {string} [sort]
 * @property {number} [pagina]
 * @property {number} [limit]
 */

/**
 * Roept GET /api/producten aan met Bearer-authenticatie.
 * @param {{ apiUrl: string; apiToken: string }} config
 * @param {ProductFilters} filters
 * @param {typeof fetch} [fetchImpl]
 */
async function requestProducts(config, endpoint, filters, fetchImpl) {
  const url = new URL(config.apiUrl);
  url.pathname = endpoint;
  url.search = "";

  const entries = [
    ["q", filters.q],
    ["categorie", filters.categorie],
    ["shop", filters.shop],
    ["merk", filters.merk],
    ["voorraad", filters.voorraad],
    ["deals", filters.deals],
    ["korting", filters.korting],
    ["min", filters.min],
    ["max", filters.max],
    ["sort", filters.sort],
    ["pagina", filters.pagina],
    ["limit", filters.limit],
    ["lang", "nl"],
  ];

  for (const [key, value] of entries) {
    if (value !== undefined && value !== null && value !== "") {
      url.searchParams.set(key, String(value));
    }
  }

  let res;
  try {
    res = await fetchImpl(url, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${config.apiToken}`,
        Accept: "application/json",
      },
      signal: AbortSignal.timeout(10_000),
    });
  } catch (err) {
    if (err instanceof Error && err.name === "TimeoutError") {
      throw new ApiError("De API reageerde niet op tijd. Probeer het later opnieuw.");
    }
    throw new ApiError("Kan geen verbinding maken met de producten-API.");
  }

  const data = await res.json().catch(() => null);

  if (!res.ok) {
    if (res.status === 401) {
      throw new ApiError("API-authenticatie mislukt (controleer API_TOKEN).", {
        status: 401,
        code: "unauthorized",
      });
    }
    const message =
      data && typeof data.message === "string"
        ? data.message
        : `API-fout (HTTP ${res.status}).`;
    const code = data && typeof data.error === "string" ? data.error : undefined;
    throw new ApiError(message, { status: res.status, code });
  }

  if (endpoint === "/api/deals" && data && !Array.isArray(data.products) && Array.isArray(data.deals)) {
    data.products = data.deals;
  }

  if (!data || !Array.isArray(data.products)) {
    throw new ApiError("Ongeldig antwoord ontvangen van de producten-API.");
  }

  return data;
}

export function searchProducts(config, filters = {}, fetchImpl = fetch) {
  return requestProducts(config, "/api/producten", filters, fetchImpl);
}

/** Roept GET /api/deals aan. */
export function searchDeals(config, filters = {}, fetchImpl = fetch) {
  const { deals, ...dealFilters } = filters;
  return requestProducts(config, "/api/deals", dealFilters, fetchImpl);
}
