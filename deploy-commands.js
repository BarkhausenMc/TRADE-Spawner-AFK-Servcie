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
            .setName('set-spawner-price')
            .setDescription('Legt den Preis pro Spawner fest (Grundlage für das Pfand)')
            .addStringOption(option =>
                option
                    .setName('spawner')
                    .setDescription('Welchen Spawner möchtest du bepreisen?')
                    .setRequired(true)
                    .setAutocomplete(true)
            )
            .addNumberOption(option =>
                option
                    .setName('preis')
                    .setDescription('Preis pro Spawner in Bones')
                    .setRequired(true)
                    .setMinValue(0)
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
            .setDescription('Setzt den heutigen Bone-Durchschnittspreis von HugoMarket')
            .addNumberOption(option =>
                option
                    .setName('durchschnitt')
                    .setDescription('Durchschnittlicher Bone-Preis von HugoMarket (heute)')
                    .setRequired(true)
                    .setMinValue(0)
            )
    )

    .addSubcommand(subcommand =>
        subcommand
            .setName('set-log-channel')
            .setDescription('Setzt den Log-Channel für wichtige Ereignisse')
            .addChannelOption(option =>
                option
                    .setName('channel')
                    .setDescription('Der Log-Channel')
                    .setRequired(true)
                    .addChannelTypes(0)
            )
    )

    .addSubcommand(subcommand =>
        subcommand
            .setName('set-min-amount')
            .setDescription('Legt die Mindest-Anzahl für eine Spawner-Art fest')
            .addStringOption(option =>
                option
                    .setName('spawner')
                    .setDescription('Für welchen Spawner gilt die Mindest-Anzahl?')
                    .setRequired(true)
                    .setAutocomplete(true)
            )
            .addIntegerOption(option =>
                option
                    .setName('mindest_anzahl')
                    .setDescription('Mindest-Anzahl, die der Kunde angeben muss')
                    .setRequired(true)
                    .setMinValue(1)
                    .setMaxValue(9999)
            )
    )

  ,

  new SlashCommandBuilder()
    .setName('afk-admin')
    .setDescription('Admin-Bereich für den AFK Service')

    .addSubcommand(subcommand =>
        subcommand
            .setName('panel')
            .setDescription('Postet das Admin-Panel mit allen Kennzahlen')
    )

    .addSubcommand(subcommand =>
        subcommand
            .setName('stats')
            .setDescription('Zeigt die AFKer-Statistiken')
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
