import { randomBytes } from "node:crypto";
import { EmbedBuilder, MessageFlags, SlashCommandBuilder } from "discord.js";
import { ApiError, searchDeals, searchProducts } from "./api.js";
import { renderSearchResponseWithImages } from "./render.js";
import { getSearchSession, saveSearchSession, updateSearchSession } from "./session-store.js";
import { listSavedProducts, removeSavedProduct, saveProduct } from "./wishlist.js";

const DEFAULT_PAGE_SIZE = 5;
const SESSION_TTL_MS = 2 * 60 * 60 * 1000;

export const CATEGORY_CHOICES = [
  { name: "RC Auto's", value: "rc-autos" },
  { name: "Vliegtuigen", value: "vliegtuigen" },
  { name: "Helicopters", value: "helicopters" },
  { name: "Drones", value: "drones" },
  { name: "Boten", value: "boten" },
  { name: "Werkvoertuigen", value: "werkvoertuigen" },
  { name: "Tanks & Militair", value: "tanks" },
  { name: "Zenders & Ontvangers", value: "zenders" },
  { name: "Elektronica", value: "elektronica" },
  { name: "Accu's & Laders", value: "accus-laders" },
  { name: "Onderdelen", value: "onderdelen" },
  { name: "Gereedschap", value: "gereedschap" },
  { name: "Overig", value: "overig" },
];

export const SORT_CHOICES = [
  { name: "Relevantie", value: "relevantie" },
  { name: "Prijs (laag → hoog)", value: "prijs-laag" },
  { name: "Prijs (hoog → laag)", value: "prijs-hoog" },
  { name: "Hoogste korting", value: "korting" },
  { name: "Nieuwste eerst", value: "nieuw" },
];

const DEAL_SORT_CHOICES = SORT_CHOICES.filter((c) => c.value !== "relevantie");
const DEAL_CATEGORY_CHOICES = [
  { name: "RC Auto's", value: "rc-autos" },
  { name: "Helikopters", value: "helicopter" },
  { name: "Drones", value: "drone" },
  ...CATEGORY_CHOICES.filter((choice) => !["rc-autos", "helicopters", "drones"].includes(choice.value)),
];

function addCategoryOption(opt) {
  return opt
    .setName("categorie")
    .setDescription("Filter op productcategorie")
    .addChoices(...CATEGORY_CHOICES);
}

function addDealsCategoryOption(opt) {
  return opt
    .setName("categorie")
    .setDescription("Filter deals op categorie")
    .addChoices(...DEAL_CATEGORY_CHOICES);
}

function addLimitOption(opt) {
  return opt
    .setName("aantal")
    .setDescription("Producten per pagina (1-10, standaard 5; 1 = grote afbeelding)")
    .setMinValue(1)
    .setMaxValue(10);
}

export const commandDefinitions = [
  new SlashCommandBuilder()
    .setName("zoek")
    .setDescription("Zoek RC-producten en aanbiedingen via Modelbouwkortingen.nl")
    .addStringOption((opt) =>
      opt
        .setName("zoekterm")
        .setDescription("Zoekwoord, model of artikelnummer (min. 3 tekens)")
        .setMaxLength(100),
    )
    .addStringOption(addCategoryOption)
    .addStringOption((opt) =>
      opt
        .setName("merk")
        .setDescription("Filter op merk (bijv. Traxxas, Arrma, Tamiya)")
        .setMaxLength(100),
    )
    .addStringOption((opt) =>
      opt
        .setName("webshop")
        .setDescription("Filter op webshop (bijv. toprc, toemen, wetronic)")
        .setMaxLength(60),
    )
    .addBooleanOption((opt) =>
      opt
        .setName("alleen_deals")
        .setDescription("Alleen afgeprijsde producten tonen"),
    )
    .addBooleanOption((opt) =>
      opt
        .setName("op_voorraad")
        .setDescription("Alleen producten op voorraad tonen"),
    )
    .addNumberOption((opt) =>
      opt
        .setName("max_prijs")
        .setDescription("Maximale prijs in euro's")
        .setMinValue(0.01),
    )
    .addStringOption((opt) =>
      opt
        .setName("sorteer")
        .setDescription("Sortering van de resultaten")
        .addChoices(...SORT_CHOICES),
    )
    .addIntegerOption(addLimitOption),

  new SlashCommandBuilder()
    .setName("deals")
    .setDescription("Bekijk actuele RC-kortingen op Modelbouwkortingen.nl")
    .addStringOption(addDealsCategoryOption)
    .addIntegerOption((opt) =>
      opt
        .setName("min_korting")
        .setDescription("Minimale korting in procenten (bijv. 20)")
        .setMinValue(1)
        .setMaxValue(99),
    )
    .addStringOption((opt) =>
      opt
        .setName("sorteer")
        .setDescription("Sortering van de deals (standaard hoogste korting)")
        .addChoices(...DEAL_SORT_CHOICES),
    )
    .addIntegerOption(addLimitOption),

  new SlashCommandBuilder()
    .setName("info")
    .setDescription("Informatie over de Modelbouwkortingen.nl bot"),

  new SlashCommandBuilder()
    .setName("bewaard")
    .setDescription("Bekijk je persoonlijk bewaarde producten")
    .addIntegerOption((opt) =>
      opt.setName("pagina").setDescription("Pagina van je lijst (10 producten per pagina)").setMinValue(1).setMaxValue(5),
    ),

  new SlashCommandBuilder()
    .setName("verwijder_bewaard")
    .setDescription("Verwijder een product uit je bewaarde lijst")
    .addIntegerOption((opt) =>
      opt.setName("nummer").setDescription("Nummer uit /bewaard").setRequired(true).setMinValue(1).setMaxValue(50),
    ),
];

export const commandsJson = commandDefinitions.map((cmd) => cmd.toJSON());

async function createSession(filePath, filters, data, dealsOnly) {
  const sessionId = randomBytes(6).toString("hex");
  await saveSearchSession(filePath, sessionId, {
    filters,
    dealsOnly,
    products: Array.isArray(data.products) ? data.products : [],
    page: Math.max(1, Number(data.page ?? 1)),
    totalPages: Math.max(1, Number(data.totalPages ?? 1)),
    updatedAt: Date.now(),
  }, SESSION_TTL_MS);
  return sessionId;
}

/**
 * Voert een zoek- of deals-opdracht uit en plaatst het resultaat met paginatie.
 * @param {import("discord.js").ChatInputCommandInteraction} interaction
 * @param {{ apiUrl: string; apiToken: string }} config
 * @param {import("./api.js").ProductFilters} filters
 * @param {{ dealsOnly?: boolean }} [opts]
 */
async function executeProductQuery(interaction, config, filters, opts = {}) {
  await interaction.deferReply();

  try {
    const data = opts.dealsOnly
      ? await searchDeals(config, filters)
      : await searchProducts(config, filters);
    const sessionId = await createSession(config.sessionFile, filters, data, Boolean(opts.dealsOnly));
    const payload = await renderSearchResponseWithImages(data, sessionId, opts);
    await interaction.editReply(payload);
  } catch (err) {
    const message =
      err instanceof ApiError
        ? err.message
        : "Er ging iets mis bij het ophalen van de producten.";
    if (!(err instanceof ApiError)) {
      console.error("[bot] Onverwachte fout bij zoeken:", err);
    }
    await interaction.editReply({
      content: `⚠️ ${message}`,
      embeds: [],
      components: [],
    });
  }
}

/**
 * Handelt slash commands af.
 * @param {import("discord.js").ChatInputCommandInteraction} interaction
 * @param {{ apiUrl: string; apiToken: string }} config
 */
export async function handleChatInputCommand(interaction, config) {
  if (interaction.commandName === "zoek") {
    const filters = {
      q: interaction.options.getString("zoekterm") ?? undefined,
      categorie: interaction.options.getString("categorie") ?? undefined,
      merk: interaction.options.getString("merk") ?? undefined,
      shop: interaction.options.getString("webshop") ?? undefined,
      deals: interaction.options.getBoolean("alleen_deals") ?? undefined,
      voorraad: interaction.options.getBoolean("op_voorraad") ?? undefined,
      max: interaction.options.getNumber("max_prijs") ?? undefined,
      sort: interaction.options.getString("sorteer") ?? undefined,
      limit: interaction.options.getInteger("aantal") ?? DEFAULT_PAGE_SIZE,
      pagina: 1,
    };

    await executeProductQuery(interaction, config, filters, {
      dealsOnly: Boolean(filters.deals),
    });
    return;
  }

  if (interaction.commandName === "deals") {
    const filters = {
      categorie: interaction.options.getString("categorie") ?? undefined,
      korting: interaction.options.getInteger("min_korting") ?? undefined,
      sort: interaction.options.getString("sorteer") ?? "korting",
      limit: interaction.options.getInteger("aantal") ?? DEFAULT_PAGE_SIZE,
      pagina: 1,
    };

    await executeProductQuery(interaction, config, filters, { dealsOnly: true });
    return;
  }

  if (interaction.commandName === "bewaard") {
    const items = await listSavedProducts(config.wishlistFile, interaction.user.id);
    if (items.length === 0) {
      await interaction.reply({
        content: "Je hebt nog geen producten bewaard. Zoek iets met `/zoek` of `/deals` en klik op 🔖 Bewaar.",
        ephemeral: true,
      });
      return;
    }
    const page = interaction.options.getInteger("pagina") ?? 1;
    const pageCount = Math.ceil(items.length / 10);
    const selectedPage = Math.min(page, pageCount);
    const start = (selectedPage - 1) * 10;
    const lines = items.slice(start, start + 10).map((item, index) => {
      const number = start + index + 1;
      const price = item.price === null ? "" : ` · € ${item.price.toFixed(2).replace(".", ",")}`;
      const link = item.url ? `([bekijk](${item.url}))` : "";
      return `**${number}. ${item.name}**${price} ${link}`;
    });
    const embed = new EmbedBuilder()
      .setColor(0xd2161e)
      .setTitle(`Jouw bewaarde producten (${items.length}/50)`)
      .setDescription(lines.join("\n"))
      .setFooter({ text: `Pagina ${selectedPage} / ${pageCount} · Verwijderen: /verwijder_bewaard nummer:<nummer>` });
    await interaction.reply({ embeds: [embed], ephemeral: true });
    return;
  }

  if (interaction.commandName === "verwijder_bewaard") {
    const result = await removeSavedProduct(
      config.wishlistFile,
      interaction.user.id,
      interaction.options.getInteger("nummer"),
    );
    await interaction.reply({
      content: result
        ? `Verwijderd: **${result.product.name}**. Je hebt nog ${result.count} bewaarde producten.`
        : "Dat nummer staat niet in je lijst. Bekijk de nummers met `/bewaard`.",
      ephemeral: true,
    });
    return;
  }

  if (interaction.commandName === "info") {
    const serverCount = interaction.client.guilds.cache.size;
    const embed = new EmbedBuilder()
      .setColor(0xd2161e)
      .setTitle("Modelbouwkortingen.nl Bot")
      .setURL("https://modelbouwkortingen.nl")
      .setDescription(
        [
          "Zoek direct RC-modellen, onderdelen en aanbiedingen vanuit Discord.",
          "",
          "**Commando's**",
          "• `/zoek` — Zoek op trefwoord, categorie, merk, webshop, prijs of voorraad",
          "• `/deals` — Zoek deals per categorie, bijvoorbeeld auto's, helikopters of drones",
          "• Klik op 🔖 bij een zoekresultaat om het product te bewaren; bekijk je lijst met `/bewaard`",
          "• `/verwijder_bewaard` — Verwijder een product uit je persoonlijke lijst",
          "• `/info` — Toon deze informatie",
          "• `@Modelbouwkortingen.nl deals drone` — Deals zoeken door de bot te taggen",
          "• `@Modelbouwkortingen.nl <productnaam>` — Direct producten zoeken door de bot te taggen",
        ].join("\n"),
      )
      .setFooter({
        text: `Actief op ${serverCount} ${serverCount === 1 ? "server" : "servers"}`,
      });

    await interaction.reply({
      embeds: [embed],
      flags: MessageFlags.Ephemeral,
    });
  }
}

/**
 * Handelt Vorige / Volgende paginatieknoppen af.
 * @param {import("discord.js").ButtonInteraction} interaction
 * @param {{ apiUrl: string; apiToken: string }} config
 */
export async function handleButtonInteraction(interaction, config) {
  if (interaction.customId.startsWith("save:")) {
    const [, sessionId, rawIndex] = interaction.customId.split(":");
    const index = Number(rawIndex);
    // Bevestig de Discord-interactie vóór filesystem-I/O; anders verloopt de knop na ~3s.
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    try {
      const session = await getSearchSession(config.sessionFile, sessionId, SESSION_TTL_MS);
      const product = session?.products?.[index];
      if (!product) {
        await interaction.editReply({
          content: "Deze zoekresultaten zijn verlopen. Zoek het product opnieuw om het te bewaren.",
        });
        return;
      }
      const result = await saveProduct(config.wishlistFile, interaction.user.id, product);
      const content = result.full
        ? "Je bewaarde lijst is vol (maximaal 50 producten). Verwijder eerst iets met `/verwijder_bewaard`."
        : result.updated
          ? `Bijgewerkt in je lijst: **${product.name}**.`
          : `Bewaard: **${product.name}**. Bekijk je lijst met /bewaard.`;
      await interaction.editReply({ content });
    } catch (err) {
      console.error("[bot] Kon product niet bewaren:", err);
      const storageHint = err?.code === "EACCES" || err?.code === "EPERM"
        ? "De opslagmap is niet schrijfbaar voor de bot. Gebruik in Coolify een Volume Mount op `/app/data`."
        : err?.code === "ENOENT"
          ? "De opslagmap bestaat niet of `WISHLIST_FILE` wijst naar een ongeldige locatie."
          : "Controleer de Coolify-logs voor de opslagfout.";
      await interaction.editReply({
        content: `Opslaan is mislukt. ${storageHint}`,
      });
    }
    return;
  }

  if (!interaction.customId.startsWith("page:")) return;

  const [, sessionId, action] = interaction.customId.split(":");
  if (!sessionId || (action !== "prev" && action !== "next")) return;

  await interaction.deferUpdate();

  try {
    const session = await getSearchSession(config.sessionFile, sessionId, SESSION_TTL_MS);
    if (!session) {
      await interaction.followUp({
        content: "Deze zoekresultaten zijn verlopen. Gebruik `/zoek` of `/deals` opnieuw.",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const targetPage =
      action === "prev"
        ? Math.max(1, session.page - 1)
        : Math.min(session.totalPages, session.page + 1);
    const data = await (session.dealsOnly ? searchDeals : searchProducts)(config, {
      ...session.filters,
      pagina: targetPage,
    });
    session.page = Math.max(1, Number(data.page ?? targetPage));
    session.totalPages = Math.max(1, Number(data.totalPages ?? session.totalPages));
    session.products = Array.isArray(data.products) ? data.products : [];
    session.updatedAt = Date.now();
    await updateSearchSession(config.sessionFile, sessionId, session, SESSION_TTL_MS);

    const payload = await renderSearchResponseWithImages(data, sessionId, {
      dealsOnly: session.dealsOnly,
    });
    await interaction.editReply(payload);
  } catch (err) {
    const message =
      err instanceof ApiError
        ? err.message
        : "Er ging iets mis bij het laden van de volgende pagina.";
    if (!(err instanceof ApiError)) {
      console.error("[bot] Onverwachte fout bij paginatie:", err);
    }
    await interaction.followUp({
      content: `⚠️ ${message}`,
      flags: MessageFlags.Ephemeral,
    });
  }
}

/**
 * Haalt de zoekterm uit een bericht waarin de bot getagd is, of null als er geen directe bot-tag in de tekst staat.
 * @param {string} content
 * @param {string} botId
 * @returns {string | null}
 */
export function extractMentionQuery(content, botId) {
  if (!content || !botId) return null;
  const escapedId = botId.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const mentionPattern = new RegExp(`<@!?${escapedId}>`, "g");
  if (!mentionPattern.test(content)) return null;
  return content.replace(mentionPattern, " ").replace(/\s+/g, " ").trim();
}

function parseDealsMentionQuery(query) {
  const match = /^deals(?:\s+(.+))?$/iu.exec(query.trim());
  if (!match) return null;

  const rawRemainder = (match[1] || "").trim();
  const remainder = rawRemainder.toLocaleLowerCase("nl-NL").replace(/\s+/g, " ");
  const aliases = new Map([
    ["auto", "rc-autos"], ["autos", "rc-autos"], ["auto's", "rc-autos"],
    ["rc auto", "rc-autos"], ["rc autos", "rc-autos"],
    ["helicopter", "helicopter"], ["helicopters", "helicopter"],
    ["helikopter", "helicopter"], ["helikopters", "helicopter"],
    ["drone", "drone"], ["drones", "drone"],
    ["vliegtuig", "vliegtuigen"], ["vliegtuigen", "vliegtuigen"],
    ["boot", "boten"], ["boten", "boten"],
  ]);
  const category = aliases.get(remainder) ?? remainder
    .split(/[\/|]+/)
    .map((part) => aliases.get(part.trim()))
    .find(Boolean);
  return {
    categorie: category,
    q: remainder && !category ? rawRemainder : undefined,
  };
}

/**
 * Handelt berichten af waarin de bot wordt getagd met een productnaam.
 * @param {import("discord.js").Message} message
 * @param {{ apiUrl: string; apiToken: string }} config
 */
export async function handleMentionMessage(message, config) {
  if (message.author.bot || message.system) return;
  const botId = message.client.user?.id;
  if (!botId || !message.mentions.users.has(botId)) return;

  const query = extractMentionQuery(message.content, botId);
  if (query === null) return;

  if (!query) {
    await message.reply({
      content:
        "Tag mij met een productnaam om te zoeken, bijvoorbeeld `@Modelbouwkortingen.nl Arrma Kraton`, of gebruik `/zoek`.",
      allowedMentions: { repliedUser: false },
    });
    return;
  }

  const dealsQuery = parseDealsMentionQuery(query);
  if (dealsQuery) {
    await message.channel.sendTyping().catch(() => {});
    const filters = {
      ...dealsQuery,
      sort: "korting",
      limit: DEFAULT_PAGE_SIZE,
      pagina: 1,
    };
    try {
      const data = await searchDeals(config, filters);
      const sessionId = await createSession(config.sessionFile, filters, data, true);
      const payload = await renderSearchResponseWithImages(data, sessionId, { dealsOnly: true });
      await message.reply({ ...payload, allowedMentions: { repliedUser: false } });
    } catch (err) {
      const errMessage = err instanceof ApiError
        ? err.message
        : "Er ging iets mis bij het ophalen van de deals.";
      if (!(err instanceof ApiError)) console.error("[bot] Onverwachte fout bij deals-mention:", err);
      await message.reply({
        content: `⚠️ ${errMessage}`,
        allowedMentions: { repliedUser: false },
      });
    }
    return;
  }

  await message.channel.sendTyping().catch(() => {});

  const filters = {
    q: query.slice(0, 100),
    limit: DEFAULT_PAGE_SIZE,
    pagina: 1,
  };

  try {
    const data = await searchProducts(config, filters);
    const sessionId = await createSession(config.sessionFile, filters, data, false);
    const payload = await renderSearchResponseWithImages(data, sessionId, { dealsOnly: false });
    await message.reply({
      ...payload,
      allowedMentions: { repliedUser: false },
    });
  } catch (err) {
    const errMessage =
      err instanceof ApiError
        ? err.message
        : "Er ging iets mis bij het ophalen van de producten.";
    if (!(err instanceof ApiError)) {
      console.error("[bot] Onverwachte fout bij mention-zoekopdracht:", err);
    }
    await message.reply({
      content: `⚠️ ${errMessage}`,
      allowedMentions: { repliedUser: false },
    });
  }
}
