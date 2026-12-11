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

    .addSubcommand(subcommand =>
        subcommand
            .setName('set-afker-split')
            .setDescription('Legt fest, wie viel der Kunde vom Verdienst bekommt (Standard: 80%)')
            .addNumberOption(option =>
                option
                    .setName('split')
                    .setDescription('Split des Kunden in Prozent (z. B. 80)')
                    .setRequired(true)
                    .setMinValue(0)
                    .setMaxValue(100)
            )
    )

    .addSubcommand(subcommand =>
        subcommand
            .setName('set-day-average')
            .setDescription('Setzt den Tages-Durchschnitt und berechnet den Verdienst')
            .addNumberOption(option =>
                option
                    .setName('durchschnitt')
                    .setDescription('Durchschnittlicher Bone-Preis von HugoMarket (heute)')
                    .setRequired(true)
                    .setMinValue(0)
            )
            .addIntegerOption(option =>
                option
                    .setName('menge')
                    .setDescription('Anzahl der Spawner')
                    .setRequired(true)
                    .setMinValue(1)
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
