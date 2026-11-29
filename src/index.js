import { ActivityType, Client, Events, GatewayIntentBits } from "discord.js";
import {
  commandsJson,
  handleButtonInteraction,
  handleChatInputCommand,
  handleMentionMessage,
} from "./commands.js";
import { loadConfig } from "./config.js";

const config = loadConfig();

function commandSchema(command) {
  return JSON.stringify({
    name: command.name,
    description: command.description,
    options: command.options ?? [],
  });
}

const client = new Client({
  intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages],
});

client.once(Events.ClientReady, async (readyClient) => {
  console.log(
    `[bot] Ingelogd als ${readyClient.user.tag} (${readyClient.guilds.cache.size} servers)`,
  );

  readyClient.user.setActivity("modelbouwkortingen.nl", {
    type: ActivityType.Watching,
  });

  try {
    const existing = await readyClient.application.commands.fetch();
    const expectedCommands = new Map(commandsJson.map((command) => [command.name, command]));
    const inSync =
      existing.size === expectedCommands.size &&
      existing.every((command) => {
        const expected = expectedCommands.get(command.name);
        return expected && commandSchema(command) === commandSchema(expected);
      });

    if (!inSync) {
      await readyClient.application.commands.set(commandsJson);
      console.log(
        `[bot] ${commandsJson.length} globale slash commands automatisch gesynchroniseerd.`,
      );
    }
  } catch (err) {
    console.error("[bot] Kon slash commands niet controleren/synchroniseren:", err);
  }
});

client.on(Events.GuildCreate, (guild) => {
  console.log(
    `[bot] Toegevoegd aan server: ${guild.name} (${guild.id}) · totaal: ${client.guilds.cache.size}`,
  );
});

client.on(Events.GuildDelete, (guild) => {
  console.log(
    `[bot] Verwijderd uit server: ${guild.name ?? guild.id} · totaal: ${client.guilds.cache.size}`,
  );
});

client.on(Events.InteractionCreate, async (interaction) => {
  try {
    if (interaction.isChatInputCommand()) {
      await handleChatInputCommand(interaction, config);
    } else if (interaction.isButton()) {
      await handleButtonInteraction(interaction, config);
    }
  } catch (err) {
    console.error("[bot] Fout bij verwerken van interaction:", err);
  }
});

client.on(Events.MessageCreate, async (message) => {
  try {
    await handleMentionMessage(message, config);
  } catch (err) {
    console.error("[bot] Fout bij verwerken van mention-bericht:", err);
  }
});

function shutdown(signal) {
  console.log(`[bot] Afsluiten (${signal})...`);
  client.destroy();
  process.exit(0);
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));

client.login(config.discordToken);
