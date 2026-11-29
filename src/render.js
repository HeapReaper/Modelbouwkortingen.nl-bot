import { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder } from "discord.js";

const BRAND_COLOR = 0xd2161e;
const euroFmt = new Intl.NumberFormat("nl-NL", {
  style: "currency",
  currency: "EUR",
});

/**
 * @param {string} value
 * @param {number} max
 */
function truncate(value, max) {
  return value.length > max ? `${value.slice(0, max - 1)}…` : value;
}

/**
 * Normaliseert een URL en geeft null terug als hij ongeldig of geen http(s) is.
 * @param {string | null | undefined} raw
 * @param {string | null | undefined} [fallbackBase]
 * @returns {string | null}
 */
export function normalizeHttpUrl(raw, fallbackBase) {
  if (!raw || typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  try {
    let candidate = trimmed;
    if (candidate.startsWith("//")) {
      candidate = `https:${candidate}`;
    } else if (candidate.startsWith("/") && fallbackBase) {
      candidate = new URL(candidate, fallbackBase).toString();
    }
    const parsed = new URL(candidate);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

/**
 * Bouwt één Discord embed voor een product uit /api/producten.
 * @param {Record<string, any>} product
 * @param {{ largeImage?: boolean }} [opts]
 */
export function buildProductEmbed(product, opts = {}) {
  const siteUrl = normalizeHttpUrl(product.siteUrl);
  const shopUrl = normalizeHttpUrl(product.url, siteUrl ?? undefined);
  const imageUrl = normalizeHttpUrl(product.imageUrl, siteUrl ?? undefined);

  const priceLineParts = [`**${euroFmt.format(product.price)}**`];
  const strikePrice =
    typeof product.referencePrice === "number" && product.referencePrice > product.price
      ? product.referencePrice
      : typeof product.oldPrice === "number" && product.oldPrice > product.price
        ? product.oldPrice
        : null;

  if (strikePrice !== null) {
    priceLineParts.push(`~~${euroFmt.format(strikePrice)}~~`);
  }
  if (typeof product.discountPercent === "number" && product.discountPercent > 0) {
    const amount =
      typeof product.discountAmount === "number" && product.discountAmount > 0
        ? ` (-${euroFmt.format(product.discountAmount)})`
        : "";
    priceLineParts.push(`**-${Math.round(product.discountPercent)}%**${amount}`);
  }

  const stockLabel =
    product.inStock === true
      ? "Op voorraad"
      : product.inStock === false
        ? "Niet op voorraad"
        : null;

  const metaParts = [
    product.supplier?.name,
    product.category?.name,
    product.brand,
    stockLabel,
  ].filter(Boolean);

  const linkParts = [];
  if (shopUrl) {
    linkParts.push(`[Naar ${product.supplier?.name || "webshop"}](${shopUrl})`);
  }
  if (siteUrl) {
    linkParts.push(`[Modelbouwkortingen.nl](${siteUrl})`);
  }

  const lines = [priceLineParts.join(" ")];
  if (metaParts.length > 0) lines.push(metaParts.join(" · "));
  if (linkParts.length > 0) lines.push(linkParts.join(" · "));

  const embed = new EmbedBuilder()
    .setColor(BRAND_COLOR)
    .setTitle(truncate(String(product.name || "Onbekend product"), 256))
    .setDescription(lines.join("\n"));

  const primaryUrl = shopUrl ?? siteUrl;
  if (primaryUrl) embed.setURL(primaryUrl);

  if (imageUrl) {
    if (opts.largeImage) {
      embed.setImage(imageUrl);
    } else {
      embed.setThumbnail(imageUrl);
    }
  }

  return embed;
}

/**
 * Bouwt het volledige bericht (content, embeds, paginatieknoppen) voor een API-resultaat.
 * @param {Record<string, any>} data
 * @param {string} sessionId
 * @param {{ dealsOnly?: boolean }} [opts]
 */
export function renderSearchResponse(data, sessionId, opts = {}) {
  const products = Array.isArray(data.products) ? data.products : [];
  const total = Number(data.total ?? products.length);
  const page = Math.max(1, Number(data.page ?? 1));
  const totalPages = Math.max(1, Number(data.totalPages ?? (total > 0 ? 1 : 0)));

  if (products.length === 0) {
    const emptyEmbed = new EmbedBuilder()
      .setColor(BRAND_COLOR)
      .setTitle("Geen producten gevonden")
      .setDescription(
        data.query
          ? `Geen resultaten gevonden voor **${truncate(String(data.query), 100)}**. Probeer een andere zoekterm of minder filters.`
          : "Geen resultaten gevonden voor deze filters.",
      );

    return {
      content: "",
      embeds: [emptyEmbed],
      components: [],
    };
  }

  const headerParts = [];
  if (data.query) {
    headerParts.push(`Resultaten voor **${truncate(String(data.query), 80)}**`);
  } else if (opts.dealsOnly) {
    headerParts.push("Actuele **RC-deals**");
  } else {
    headerParts.push("**Producten**");
  }
  headerParts.push(`${total} gevonden`);
  if (data.truncated) {
    headerParts.push("top-selectie");
  }

  const largeImage = products.length === 1;
  const embeds = products.slice(0, 10).map((product, index, arr) => {
    const embed = buildProductEmbed(product, { largeImage });
    embed.setFooter({ text: `Resultaat ${index + 1} · Modelbouwkortingen.nl` });
    if (index === arr.length - 1) {
      embed.setFooter({
        text: `Resultaat ${index + 1} · Pagina ${page} van ${totalPages}`,
      });
    }
    return embed;
  });

  const components = [];
  const saveButtons = products.slice(0, 10).map((_, index) =>
    new ButtonBuilder()
      .setCustomId(`save:${sessionId}:${index}`)
      .setLabel(`Bewaar ${index + 1}`)
      .setEmoji("🔖")
      .setStyle(ButtonStyle.Primary),
  );
  for (let i = 0; i < saveButtons.length; i += 5) {
    components.push(new ActionRowBuilder().addComponents(saveButtons.slice(i, i + 5)));
  }
  if (totalPages > 1) {
    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`page:${sessionId}:prev`)
        .setLabel("Vorige")
        .setEmoji("◀️")
        .setStyle(ButtonStyle.Secondary)
        .setDisabled(page <= 1),
      new ButtonBuilder()
        .setCustomId(`page:${sessionId}:status`)
        .setLabel(`Pagina ${page} / ${totalPages}`)
        .setStyle(ButtonStyle.Secondary)
        .setDisabled(true),
      new ButtonBuilder()
        .setCustomId(`page:${sessionId}:next`)
        .setLabel("Volgende")
        .setEmoji("▶️")
        .setStyle(ButtonStyle.Secondary)
        .setDisabled(page >= totalPages),
    );
    components.push(row);
  }

  return {
    content: headerParts.join(" · "),
    embeds,
    components,
  };
}
