import { Client, GatewayIntentBits, Events, REST, Routes } from "discord.js";
import "dotenv/config";
import { setClient, TEAM_ROLE_IDS } from "./context.js";
import { slashCommands, handleCommand } from "./commands.js";
import { handleComponent } from "./tickets.js";
import { guarded } from "./errors.js";

if (!process.env.DISCORD_TOKEN) {
  console.error("[spawner-afk] DISCORD_TOKEN fehlt in .env");
  process.exit(1);
}
if (!process.env.GUILD_ID) {
  console.error("[spawner-afk] GUILD_ID fehlt in .env");
  process.exit(1);
}

const client = new Client({
  intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMembers]
});

setClient(client);

async function registerCommands() {
  const rest = new REST({ version: "10" }).setToken(process.env.DISCORD_TOKEN);
  await rest.put(Routes.applicationGuildCommands(client.user.id, process.env.GUILD_ID), { body: slashCommands });
  console.log("[spawner-afk] Slash-Commands registriert.");
}

client.once(Events.ClientReady, async (readyClient) => {
  console.log(`[spawner-afk] eingeloggt als ${readyClient.user.tag}`);

  if (TEAM_ROLE_IDS.length === 0) {
    console.warn("[spawner-afk] ACHTUNG: Weder TRADE_LEADER_ROLE_ID noch SPAWNER_AFK_ROLE_ID sind gesetzt – Team-Checks werden fehlschlagen!");
  }

  try {
    await registerCommands();
  } catch (error) {
    console.error("[spawner-afk] Command-Registrierung fehlgeschlagen:", error);
  }
});

client.on(Events.InteractionCreate, (interaction) => {
  if (interaction.isChatInputCommand()) {
    return guarded(`command/${interaction.commandName}`, () => handleCommand(interaction));
  }

  if (interaction.isButton() || interaction.isModalSubmit()) {
    return guarded(`component/${interaction.customId}`, () => handleComponent(interaction));
  }
});

client.on(Events.Error, (error) => {
  console.error("[spawner-afk] client error:", error);
});

process.on("unhandledRejection", (error) => {
  console.error("[spawner-afk] unhandled rejection:", error);
});

process.on("uncaughtException", (error) => {
  console.error("[spawner-afk] uncaught exception:", error);
});

client.login(process.env.DISCORD_TOKEN);
