import 'dotenv/config';

import {
    Client,
    GatewayIntentBits,
    ContainerBuilder,
    TextDisplayBuilder,
    SeparatorBuilder,
    MessageFlags,
    ActionRowBuilder,
    ButtonBuilder,
    ModalBuilder,
    TextInputBuilder,
    TextInputStyle,
    ButtonStyle,
    Events,
    ChannelType,
    StringSelectMenuBuilder,
    StringSelectMenuOptionBuilder,
    LabelBuilder
} from 'discord.js';

import db from './database.js';

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMembers,
    GatewayIntentBits.GuildVoiceStates,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent
  ]
});

client.once(Events.ClientReady, () => {
  console.log(`Logged in as: ${client.user.tag}`);
});

const TRADE_LEADER_ROLE_ID = process.env.TRADE_LEADER_ROLE_ID

function getSpawnerPanel(guildId) {
    return db.prepare(`
        SELECT id, emoji, name
        FROM spawners
        WHERE guild_id = ?
        ORDER BY id ASC
    `).all(guildId);
}

function createSpawnerAFKPanel(guildId) {
    const spawners = getSpawnerPanel(guildId);

    const container = new ContainerBuilder()
        .addTextDisplayComponents(
            new TextDisplayBuilder().setContent(
                '# 💤 TRADE Spawner AFK Service 💤'
            )
        )
        .addSeparatorComponents(
            new SeparatorBuilder().setDivider(true)
        )
        .addTextDisplayComponents(
            new TextDisplayBuilder().setContent(
                'Wenn du deine Spawner sicher afkn lassen willst, dann klicke auf den `💤 Spawner AFKn` Button unten\n' +
                'Diese Spawner-Arten afkn wir für dich:\n' +
                (
                    spawners.length > 0
                        ? spawners.map(spawner =>
                            `> \`${spawner.emoji} ${spawner.name}\``
                        ).join('\n')
                        : '> Aktuell sind keine Spawner verfügbar.'
                )
            )
        )
        .addSeparatorComponents(
            new SeparatorBuilder().setDivider(true)
        )
        .addTextDisplayComponents(
            new TextDisplayBuilder().setContent(
                'Wie es funktioniert:\n'
            )
        );

    const button = new ActionRowBuilder()
        .addComponents(
            new ButtonBuilder()
                .setCustomId('afk_service_start')
                .setLabel('Spawner AFKn')
                .setEmoji('💤')
                .setStyle(ButtonStyle.Secondary)
        );

    return [container, button];
}

async function updateSpawnerAFKPanel(guildId) {
    const panelData = db.prepare(`
        SELECT channel_id, message_id
        FROM afk_panels
        WHERE guild_id = ?
    `).get(guildId);

    if (!panelData) {
        console.log('Kein AFK-Panel gespeichert.');
        return;
    }

    try {
        const channel = await client.channels.fetch(panelData.channel_id);

        if (!channel || !channel.isTextBased()) {
            console.log('AFK-Panel-Channel nicht gefunden.');
            return;
        }

        const message = await channel.messages.fetch(panelData.message_id);

        await message.edit({
            components: createSpawnerAFKPanel(guildId)
        });

        console.log('✅ AFK-Panel erfolgreich aktualisiert!');

    } catch (error) {
        if (error.code === 10008) {
            console.log('⚠️ AFK-Panel wurde gelöscht. Bitte erstelle es erneut.');
            return;
        }

        console.error('Fehler beim Aktualisieren des AFK-Panels:', error);
    }
}

client.on(Events.InteractionCreate, async (interaction) => {
    try {

        if (
            interaction.isChatInputCommand() &&
            interaction.commandName === 'setup-spawner-afk-service-panel'
        ) {
            if (!interaction.member.roles.cache.has(TRADE_LEADER_ROLE_ID)) {
                return interaction.reply({
                    content: '❌ Du hast keine Berechtigung dafür!',
                    flags: MessageFlags.Ephemeral
                });
            }

            const panelMessage = await interaction.channel.send({
                components: createSpawnerAFKPanel(interaction.guildId),
                flags: MessageFlags.IsComponentsV2
            });

            db.prepare(`
                INSERT INTO afk_panels (guild_id, channel_id, message_id)
                VALUES (?, ?, ?)
                ON CONFLICT(guild_id) DO UPDATE SET
                    channel_id = excluded.channel_id,
                    message_id = excluded.message_id
            `).run(
                interaction.guildId,
                interaction.channelId,
                panelMessage.id
            );

            await interaction.reply({
                content: '✅ AFK-Panel wurde erfolgreich erstellt!',
                flags: MessageFlags.Ephemeral
            });

            db.prepare(`
                INSERT INTO afk_panels (guild_id, channel_id, message_id)
                VALUES (?, ?, ?)
                ON CONFLICT(guild_id) DO UPDATE SET
                    channel_id = excluded.channel_id,
                    message_id = excluded.message_id
            `).run(
                interaction.guildId,
                interaction.channelId,
                panelMessage.id
            );

            return;
        }

        if (
            interaction.isButton() &&
            interaction.customId === 'afk_service_start'
        ) {
            const spawners = getSpawnerPanel(interaction.guildId);

            if (spawners.length === 0) {
                return interaction.reply({
                    content: '❌ Aktuell sind keine Spawner verfügbar!',
                    flags: MessageFlags.Ephemeral
                });
            }

            const modal = new ModalBuilder()
                .setCustomId('afk_service_request_modal')
                .setTitle('Spawner AFK Service')

                .addLabelComponents(
                    new LabelBuilder()
                        .setLabel('Minecraft Ingame-Name')
                        .setTextInputComponent(
                            new TextInputBuilder()
                                .setCustomId('minecraft_name')
                                .setStyle(TextInputStyle.Short)
                                .setPlaceholder('Dein Minecraft Name')
                                .setMinLength(3)
                                .setMaxLength(16)
                                .setRequired(true)
                        ),

                    new LabelBuilder()
                        .setLabel('Wie viele Spawner?')
                        .setTextInputComponent(
                            new TextInputBuilder()
                                .setCustomId('spawner_amount')
                                .setStyle(TextInputStyle.Short)
                                .setPlaceholder('z. B. 5')
                                .setMaxLength(4)
                                .setRequired(true)
                        ),

                    new LabelBuilder()
                        .setLabel('Spawner-Art')
                        .setDescription('Wähle die gewünschte Spawner-Art aus.')
                        .setStringSelectMenuComponent(
                            new StringSelectMenuBuilder()
                                .setCustomId('spawner_type')
                                .setPlaceholder('Spawner-Art auswählen')
                                .addOptions(
                                    spawners.slice(0, 25).map(spawner =>
                                        new StringSelectMenuOptionBuilder()
                                            .setLabel(spawner.name)
                                            .setValue(String(spawner.id))
                                            .setEmoji(spawner.emoji)
                                    )
                                )
                        )
                );

            return interaction.showModal(modal);
        }

        if (
            interaction.isModalSubmit() &&
            interaction.customId === 'afk_service_request_modal'
        ) {
            const minecraftName = interaction.fields
                .getTextInputValue('minecraft_name')
                .trim();

            const amountInput = interaction.fields
                .getTextInputValue('spawner_amount')
                .trim();

            const selectedSpawner = interaction.fields
                .getStringSelectValues('spawner_type');

            if (!/^[a-zA-Z0-9_]{3,16}$/.test(minecraftName)) {
                return interaction.reply({
                    content: '❌ Dein Minecraft-Name ist ungültig!',
                    flags: MessageFlags.Ephemeral
                });
            }

            const amount = Number(amountInput);

            if (
                !Number.isInteger(amount) ||
                amount < 1 ||
                amount > 9999
            ) {
                return interaction.reply({
                    content: '❌ Bitte gib eine gültige Spawner-Anzahl ein!',
                    flags: MessageFlags.Ephemeral
                });
            }

            if (selectedSpawner.length !== 1) {
                return interaction.reply({
                    content: '❌ Bitte wähle eine Spawner-Art aus!',
                    flags: MessageFlags.Ephemeral
                });
            }

            const spawnerId = Number(selectedSpawner[0]);

            const spawner = db.prepare(`
                SELECT id, emoji, name
                FROM spawners
                WHERE id = ? AND guild_id = ?
            `).get(spawnerId, interaction.guildId);

            if (!spawner) {
                return interaction.reply({
                    content: '❌ Diese Spawner-Art existiert nicht mehr!',
                    flags: MessageFlags.Ephemeral
                });
            }

            db.prepare(`
                INSERT INTO afk_requests (
                    guild_id,
                    user_id,
                    minecraft_name,
                    spawner_id,
                    amount
                )
                VALUES (?, ?, ?, ?, ?)
            `).run(
                interaction.guildId,
                interaction.user.id,
                minecraftName,
                spawner.id,
                amount
            );

            return interaction.reply({
                content:
                    '✅ Deine AFK-Anfrage wurde erfolgreich erstellt!\n\n' +
                    `**Minecraft-Name:** ${minecraftName}\n` +
                    `**Spawner-Anzahl:** ${amount}\n` +
                    `**Spawner-Art:** ${spawner.emoji} ${spawner.name}`,
                flags: MessageFlags.Ephemeral
            });
        }

        if (
            interaction.isChatInputCommand() &&
            interaction.commandName === 'afk-config' &&
            interaction.options.getSubcommand() === 'add-spawner'
        ) {
            if (!interaction.member.roles.cache.has(TRADE_LEADER_ROLE_ID)) {
                return interaction.reply({
                    content: '❌ Du hast keine Berechtigung dafür!',
                    flags: MessageFlags.Ephemeral
                });
            }

            const emoji = interaction.options.getString('emoji');
            const name = interaction.options.getString('name');

            try {
                db.prepare(`
                    INSERT INTO spawners (guild_id, emoji, name)
                    VALUES (?, ?, ?)
                `).run(interaction.guildId, emoji, name);
            } catch (error) {
                if (error.code === 'SQLITE_CONSTRAINT_UNIQUE') {
                    return interaction.reply({
                        content: '❌ Dieser Spawner existiert bereits!',
                        flags: MessageFlags.Ephemeral
                    });
                }

                throw error;
            }

            await updateSpawnerAFKPanel(interaction.guildId);

            return interaction.reply({
                content: `✅ ${emoji} **${name}** wurde hinzugefügt!`,
                flags: MessageFlags.Ephemeral
            });
        }

        if (
            interaction.isAutocomplete() &&
            interaction.commandName === 'afk-config' &&
            interaction.options.getSubcommand() === 'remove-spawner'
        ) {
            const focusedValue = interaction.options.getFocused().toLowerCase();

            const filtered = getSpawnerPanel(interaction.guildId)
                .filter(spawner =>
                    spawner.name.toLowerCase().includes(focusedValue)
                )
                .slice(0, 25);

            return interaction.respond(
                filtered.map(spawner => ({
                    name: `${spawner.emoji} ${spawner.name}`,
                    value: spawner.name
                }))
            );
        }

        if (
            interaction.isChatInputCommand() &&
            interaction.commandName === 'afk-config' &&
            interaction.options.getSubcommand() === 'remove-spawner'
        ) {
            if (!interaction.member.roles.cache.has(TRADE_LEADER_ROLE_ID)) {
                return interaction.reply({
                    content: '❌ Du hast keine Berechtigung dafür!',
                    flags: MessageFlags.Ephemeral
                });
            }

            const name = interaction.options.getString('spawner');

            const spawner = db.prepare(`
                SELECT id, emoji, name
                FROM spawners
                WHERE guild_id = ? AND name = ?
            `).get(interaction.guildId, name);

            if (!spawner) {
                return interaction.reply({
                    content: '❌ Dieser Spawner wurde nicht gefunden!',
                    flags: MessageFlags.Ephemeral
                });
            }

            db.prepare(`
                DELETE FROM spawners
                WHERE id = ?
            `).run(spawner.id);

            await updateSpawnerAFKPanel(interaction.guildId);

            return interaction.reply({
                content: `✅ ${spawner.emoji} **${spawner.name}** wurde entfernt!`,
                flags: MessageFlags.Ephemeral
            });
        }

    } catch (error) {
    console.error('Fehler bei der Bearbeitung einer Interaktion:', error);

    if (interaction.isRepliable()) {
      try {
        const fehlerAntwort = {
          content: '❌ Es ist ein unerwarteter Fehler aufgetreten. Bitte versuche es später erneut.',
          flags: MessageFlags.Ephemeral
        };

        if (interaction.deferred || interaction.replied) {
          await interaction.followUp(fehlerAntwort);
        } else {
          await interaction.reply(fehlerAntwort);
        }
      } catch (replyError) {
        console.error(
          'Auch die Fehlerantwort konnte nicht gesendet werden:',
          replyError
        );
      }
    }
  }
});
client.login(process.env.DISCORD_BOT_TOKEN);