import 'dotenv/config';

import {
  REST,
  Routes,
  SlashCommandBuilder,
  PermissionFlagsBits
} from 'discord.js';


const commands = [
  new SlashCommandBuilder()
    .setName('setup-spawner-afk-service-panel')
    .setDescription('Postet das Spawner-AFK-Service-Panel'),

  new SlashCommandBuilder()
    .setName('afk-config')
    .setDescription('Hauptbefehl für die Einstellungen des AFK Service')

    .addSubcommand(subcommand =>
        subcommand
            .setName('add-spawner')
            .setDescription('Fügt einen neuen Spawner hinzu')
            .addStringOption(option =>
                option
                    .setName('emoji')
                    .setDescription('Emoji des Spawners')
                    .setRequired(true)
            )
            .addStringOption(option =>
                option
                    .setName('name')
                    .setDescription('Name des Spawners')
                    .setRequired(true)
            )
    )

    .addSubcommand(subcommand =>
        subcommand
            .setName('remove-spawner')
            .setDescription('Entfernt einen Spawner')
            .addStringOption(option =>
                option
                    .setName('spawner')
                    .setDescription('Welchen Spawner möchtest du entfernen?')
                    .setRequired(true)
                    .setAutocomplete(true)
            )
    )

].map(command => (command.toJSON ? command.toJSON() : command));

const rest = new REST({ version: '10' }).setToken(process.env.DISCORD_BOT_TOKEN);

try {
  await rest.put(
    Routes.applicationGuildCommands(process.env.CLIENT_ID, process.env.GUILD_ID),
    { body: commands }
  );

  console.log('Alle Guild Slash Commands registriert.');
} catch (error) {
  console.error(error);
}
