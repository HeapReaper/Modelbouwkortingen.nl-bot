import assert from "node:assert/strict";
import test from "node:test";
import { ApiError, searchProducts } from "../src/api.js";
import { commandsJson, extractMentionQuery, handleMentionMessage } from "../src/commands.js";
import { normalizeApiUrl } from "../src/config.js";
import { normalizeHttpUrl, renderSearchResponse } from "../src/render.js";

test("normalizeApiUrl vult /api/producten aan bij basis-URL en verwijdert trailing slash", () => {
  assert.equal(
    normalizeApiUrl("https://modelbouwkortingen.nl"),
    "https://modelbouwkortingen.nl/api/producten",
  );
  assert.equal(
    normalizeApiUrl("https://modelbouwkortingen.nl/api/producten/"),
    "https://modelbouwkortingen.nl/api/producten",
  );
});

test("normalizeHttpUrl normaliseert protocol-relatieve en relatieve afbeeldingen", () => {
  assert.equal(
    normalizeHttpUrl("//cdn.example.com/img.jpg"),
    "https://cdn.example.com/img.jpg",
  );
  assert.equal(
    normalizeHttpUrl("/images/auto.png", "https://modelbouwkortingen.nl/product/1"),
    "https://modelbouwkortingen.nl/images/auto.png",
  );
  assert.equal(normalizeHttpUrl("javascript:alert(1)"), null);
});

test("searchProducts stuurt Bearer token en query-parameters naar /api/producten", async () => {
  let capturedUrl = null;
  let capturedAuth = null;

  const mockFetch = async (url, init) => {
    capturedUrl = new URL(url.toString());
    capturedAuth = init.headers.Authorization;
    return new Response(
      JSON.stringify({
        query: "arrma",
        page: 2,
        limit: 5,
        total: 12,
        totalPages: 3,
        truncated: false,
        products: [],
      }),
      { status: 200, headers: { "content-type": "application/json" } },
    );
  };

  const result = await searchProducts(
    { apiUrl: "https://modelbouwkortingen.nl/api/producten", apiToken: "secret-123" },
    { q: "arrma", categorie: "rc-autos", deals: true, pagina: 2, limit: 5 },
    mockFetch,
  );

  assert.equal(capturedAuth, "Bearer secret-123");
  assert.equal(capturedUrl.searchParams.get("q"), "arrma");
  assert.equal(capturedUrl.searchParams.get("categorie"), "rc-autos");
  assert.equal(capturedUrl.searchParams.get("deals"), "true");
  assert.equal(capturedUrl.searchParams.get("pagina"), "2");
  assert.equal(capturedUrl.searchParams.get("limit"), "5");
  assert.equal(capturedUrl.searchParams.get("lang"), "nl");
  assert.equal(result.totalPages, 3);
});

test("searchProducts geeft ApiError bij 401 en 400", async () => {
  await assert.rejects(
    () =>
      searchProducts(
        { apiUrl: "https://modelbouwkortingen.nl/api/producten", apiToken: "bad" },
        {},
        async () => new Response(JSON.stringify({ error: "unauthorized" }), { status: 401 }),
      ),
    (err) => err instanceof ApiError && err.status === 401,
  );

  await assert.rejects(
    () =>
      searchProducts(
        { apiUrl: "https://modelbouwkortingen.nl/api/producten", apiToken: "ok" },
        { q: "ab" },
        async () =>
          new Response(
            JSON.stringify({
              error: "query_too_short",
              message: "Zoekterm moet minstens 3 tekens bevatten.",
            }),
            { status: 400 },
          ),
      ),
    (err) =>
      err instanceof ApiError &&
      err.status === 400 &&
      err.message.includes("minstens 3 tekens"),
  );
});

test("renderSearchResponse bouwt embeds met afbeeldingen en next/back knoppen", () => {
  const sampleProducts = [
    {
      id: 1,
      name: "Arrma Kraton 6S BLX",
      brand: "Arrma",
      price: 499.95,
      oldPrice: 599.95,
      referencePrice: 599.95,
      discountAmount: 100,
      discountPercent: 17,
      isDeal: true,
      inStock: true,
      imageUrl: "https://cdn.example.com/kraton.jpg",
      url: "https://www.toprc.nl/arrma-kraton",
      siteUrl: "https://modelbouwkortingen.nl/product/1",
      category: { slug: "rc-autos", name: "RC Auto's" },
      supplier: { slug: "toprc", name: "TopRC" },
    },
    {
      id: 2,
      name: "Traxxas Slash 4x4",
      brand: "Traxxas",
      price: 349,
      oldPrice: null,
      referencePrice: null,
      discountAmount: 0,
      discountPercent: 0,
      isDeal: false,
      inStock: false,
      imageUrl: "https://cdn.example.com/slash.jpg",
      url: "https://www.toemen.nl/slash",
      siteUrl: "https://modelbouwkortingen.nl/product/2",
      category: { slug: "rc-autos", name: "RC Auto's" },
      supplier: { slug: "toemen", name: "Toemen" },
    },
  ];

  const page1 = renderSearchResponse(
    { query: "rc", page: 1, total: 10, totalPages: 5, products: sampleProducts },
    "abc123",
  );

  assert.equal(page1.embeds.length, 2);
  assert.equal(page1.embeds[0].data.thumbnail?.url, "https://cdn.example.com/kraton.jpg");
  assert.match(page1.embeds[0].data.description, /-17%/);
  assert.equal(page1.components.length, 1);

  const buttonsPage1 = page1.components[0].components.map((b) => b.data);
  assert.equal(buttonsPage1[0].custom_id, "page:abc123:prev");
  assert.equal(buttonsPage1[0].disabled, true);
  assert.equal(buttonsPage1[1].label, "Pagina 1 / 5");
  assert.equal(buttonsPage1[1].disabled, true);
  assert.equal(buttonsPage1[2].custom_id, "page:abc123:next");
  assert.equal(buttonsPage1[2].disabled, false);

  const singleResult = renderSearchResponse(
    { query: "kraton", page: 5, total: 5, totalPages: 5, products: [sampleProducts[0]] },
    "abc123",
  );
  assert.equal(singleResult.embeds[0].data.image?.url, "https://cdn.example.com/kraton.jpg");
  const buttonsLast = singleResult.components[0].components.map((b) => b.data);
  assert.equal(buttonsLast[0].disabled, false);
  assert.equal(buttonsLast[2].disabled, true);
});

test("slash commands bevatten /zoek, /deals en /info", () => {
  const names = commandsJson.map((c) => c.name);
  assert.deepEqual(names, ["zoek", "deals", "info"]);
});

test("extractMentionQuery haalt productnaam uit bot-tag en negeert replies zonder tag", () => {
  assert.equal(extractMentionQuery("<@123456> Arrma Kraton", "123456"), "Arrma Kraton");
  assert.equal(extractMentionQuery("<@!123456>   LiPo   4S ", "123456"), "LiPo 4S");
  assert.equal(extractMentionQuery("<@123456>", "123456"), "");
  assert.equal(extractMentionQuery("gewoon een antwoord zonder tag", "123456"), null);
});

test("handleMentionMessage zoekt producten en antwoordt met embeds en knoppen", async () => {
  const originalFetch = globalThis.fetch;
  let replyPayload = null;
  let typingCalled = false;

  globalThis.fetch = async (url) => {
    const parsed = new URL(url.toString());
    assert.equal(parsed.searchParams.get("q"), "Traxxas Maxx");
    return new Response(
      JSON.stringify({
        query: "Traxxas Maxx",
        page: 1,
        limit: 5,
        total: 8,
        totalPages: 2,
        truncated: false,
        products: [
          {
            id: 10,
            name: "Traxxas Maxx V2",
            brand: "Traxxas",
            price: 549,
            oldPrice: 629,
            referencePrice: 629,
            discountAmount: 80,
            discountPercent: 13,
            isDeal: true,
            inStock: true,
            imageUrl: "https://cdn.example.com/maxx.jpg",
            url: "https://www.toprc.nl/maxx",
            siteUrl: "https://modelbouwkortingen.nl/product/10",
            category: { slug: "rc-autos", name: "RC Auto's" },
            supplier: { slug: "toprc", name: "TopRC" },
          },
        ],
      }),
      { status: 200, headers: { "content-type": "application/json" } },
    );
  };

  try {
    await handleMentionMessage(
      {
        author: { bot: false },
        system: false,
        content: "<@999> Traxxas Maxx",
        client: { user: { id: "999" } },
        mentions: { users: new Map([["999", {}]]) },
        channel: {
          sendTyping: async () => {
            typingCalled = true;
          },
        },
        reply: async (payload) => {
          replyPayload = payload;
        },
      },
      { apiUrl: "https://modelbouwkortingen.nl/api/producten", apiToken: "tok" },
    );
  } finally {
    globalThis.fetch = originalFetch;
  }

  assert.equal(typingCalled, true);
  assert.equal(replyPayload.embeds.length, 1);
  assert.equal(replyPayload.embeds[0].data.title, "Traxxas Maxx V2");
  assert.equal(replyPayload.embeds[0].data.image?.url, "https://cdn.example.com/maxx.jpg");
  assert.equal(replyPayload.components.length, 1);
});
