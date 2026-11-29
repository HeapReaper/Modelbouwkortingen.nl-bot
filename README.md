# Modelbouwkortingen.nl Discord bot

> **Dit is een AI-project.** De code (website en crawler) is grotendeels geschreven met AI, en daarna door een mens nagekeken, getest en
> uitgerold.

Minimalistische multi-server Discord.js bot die producten en deals ophaalt via de API van Modelbouwkortingen.nl.

## Commando's

- `/zoek` — Zoek op trefwoord, categorie, merk, webshop, voorraad, maximale prijs en sortering, met afbeeldingen en **Vorige / Volgende** paginatieknoppen.
- `/deals` — Zoek actuele RC-deals, met categorie-, kortings- en sorteerfilters.
- `/info` — Overzicht van de bot en het aantal actieve servers.
- `@Modelbouwkortingen.nl <productnaam>` — Tag de bot met een productnaam om direct dezelfde zoekresultaten met afbeeldingen en paginatieknoppen te krijgen.
- `@Modelbouwkortingen.nl deals auto` — Zoek deals per categorie (ook `deals helicopter/helikopter`, `deals drone`, enz.).
- 🔖 **Bewaar** onder zoekresultaten — Sla een product op in je persoonlijke lijst.
- `/bewaard` — Bekijk je opgeslagen producten (maximaal 50; 10 per pagina).
- `/verwijder_bewaard nummer:<nummer>` — Verwijder een product uit je lijst.

## Installatie

1. Installeer dependencies:
   ```bash
   npm install
   ```

2. Maak een `.env` bestand aan op basis van `.env.example`:
   ```bash
   cp .env.example .env
   ```
   Vul in:
   - `DISCORD_TOKEN`: Je Discord bot token
   - `DISCORD_CLIENT_ID`: Application / Client ID van je Discord bot
   - `API_URL`: URL naar het producten-endpoint (bijv. `https://modelbouwkortingen.nl/api/producten`)
   - `API_TOKEN`: Bearer token (`INTERNAL_API_TOKEN` uit Modelbouwkortingen.nl)

3. Registreer de globale slash commands (voor alle servers):
   ```bash
   npm run deploy
   ```

4. Start de bot:
   ```bash
   npm start
   ```

De lijst wordt lokaal opgeslagen als `data/wishlists.json`. Zoekresultaatsessies worden opgeslagen als `data/search-sessions.json` en verlopen na twee uur. Stel `WISHLIST_FILE` of `SESSION_FILE` in om een ander pad te gebruiken. In Coolify kies je **Volume Mount** met destination `/app/data` om deze bestanden na herdeploy te behouden. Een **Directory Mount** kan ook, maar de bronmap op de server moet schrijfbaar zijn voor containergebruiker `node` (UID 1000).

## Multi-server uitnodiging

Gebruik in het Discord Developer Portal onder **OAuth2 → URL Generator** de scopes `bot` en `applications.commands`. De bot heeft geen geprivilegieerde Gateway Intents nodig (alleen `Guilds` en `GuildMessages`; bij een directe `@mention` levert Discord de berichttekst zonder `Message Content Intent`).

## Docker / Coolify

De repository bevat een [Dockerfile](Dockerfile). Voor Coolify:

1. Kies **Dockerfile** als build pack (geen poort nodig; dit is een Discord Gateway bot zonder HTTP-server).
2. Zet de environment variables in Coolify:
   - `DISCORD_TOKEN`
   - `API_URL` (bijv. `https://modelbouwkortingen.nl/api/producten`)
   - `API_TOKEN`
   - Voeg onder Persistent Storage een **Volume Mount** toe met destination `/app/data` zodat bewaarde producten een herdeploy overleven.
3. Start de container: globale slash commands worden bij opstarten automatisch gesynchroniseerd.

