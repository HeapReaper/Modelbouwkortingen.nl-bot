import { REST, Routes } from "discord.js";
import { commandsJson } from "./commands.js";
import { loadConfig } from "./config.js";

const config = loadConfig({ requireClientId: true });
const rest = new REST().setToken(config.discordToken);

async function deploy() {
  if (config.devGuildId) {
    await rest.put(
      Routes.applicationGuildCommands(config.discordClientId, config.devGuildId),
      { body: commandsJson },
    );
    console.log(
      `[deploy] ${commandsJson.length} slash commands geregistreerd voor dev-server ${config.devGuildId}.`,
    );
    return;
  }

  await rest.put(Routes.applicationCommands(config.discordClientId), {
    body: commandsJson,
  });
  console.log(
    `[deploy] ${commandsJson.length} globale slash commands geregistreerd voor alle servers.`,
  );
}

deploy().catch((err) => {
  console.error("[deploy] Registreren mislukt:", err);
  process.exitCode = 1;
});
