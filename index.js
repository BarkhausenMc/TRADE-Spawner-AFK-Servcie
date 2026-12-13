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
const SPAWNER_AFK_SERVICE_ROLE_ID = process.env.SPAWNER_AFK_SERVICE_ROLE_ID

const BONES_PER_MINUTE = 3.69;
const MINUTES_PER_HOUR = 60;
const AFK_HOURS = 22;

function getSpawnerPanel(guildId) {
    return db.prepare(`
        SELECT id, emoji, name
        FROM spawners
        WHERE guild_id = ?
        ORDER BY id ASC
    `).all(guildId);
}

function getAfkConfig(guildId) {
    let config = db.prepare(`
        SELECT customer_split, day_average
        FROM afk_config
        WHERE guild_id = ?
    `).get(guildId);

    if (!config) {
        db.prepare(`
            INSERT INTO afk_config (guild_id)
            VALUES (?)
        `).run(guildId);

        config = { customer_split: 0.8, day_average: null };
    }

    return config;
}

function formatNumber(number) {
    return number.toLocaleString('de-DE', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
    });
}

function hasAfkServiceAccess(member) {
    return !!SPAWNER_AFK_SERVICE_ROLE_ID && member.roles.cache.has(SPAWNER_AFK_SERVICE_ROLE_ID);
}

function getRequestByThread(guildId, threadId) {
    return db.prepare(`
        SELECT *
        FROM afk_requests
        WHERE guild_id = ? AND thread_id = ?
    `).get(guildId, threadId);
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

function buildAfkRequestPanel(request, config) {
    const spawner = db.prepare(`
        SELECT id, emoji, name
        FROM spawners
        WHERE id = ?
    `).get(request.spawner_id);

    const splitPercent = Math.round(config.customer_split * 100);

    let verdienstText;

    if (config.day_average === null) {
        verdienstText =
            `> **Verdienst:** ⚠️ Es wurde noch kein Tages-Durchschnitt festgelegt.\n` +
            `> Sobald ein Leader \`/afk-config set-day-average\` ausführt, erscheint hier die Rechnung.`;
    } else {
        const gesamt = request.amount * BONES_PER_MINUTE * MINUTES_PER_HOUR * AFK_HOURS * config.day_average;
        const kundenAnteil = gesamt * config.customer_split;
        const afkerAnteil = gesamt * (1 - config.customer_split);

        verdienstText =
            `> **Tages-Durchschnitt:** ${formatNumber(config.day_average)} Bones\n` +
            `> **Gesamt-Verdienst:** ${formatNumber(gesamt)} Bones\n` +
            `> **Kunde (${splitPercent}%):** ${formatNumber(kundenAnteil)} Bones\n` +
            `> **AFKer (${100 - splitPercent}%):** ${formatNumber(afkerAnteil)} Bones`;
    }

    const claimedText = request.claimed_by
        ? `> **Geclaimt von:** <@${request.claimed_by}>`
        : `> **Geclaimt von:** ❌ Noch nicht geclaimt`;

    const paymentText = request.paid
        ? `> **Payment:** ✅ Erhalten`
        : `> **Payment:** ⏳ Ausstehend`;

    const container = new ContainerBuilder()
        .addTextDisplayComponents(
            new TextDisplayBuilder().setContent(
                '# 💤 Spawner AFK Auftrag'
            )
        )
        .addSeparatorComponents(
            new SeparatorBuilder().setDivider(true)
        )
        .addTextDisplayComponents(
            new TextDisplayBuilder().setContent(
                `> **Ersteller:** <@${request.user_id}>\n` +
                `> **Minecraft-Name:** ${request.minecraft_name}\n` +
                `> **Spawner-Art:** ${spawner.emoji} ${spawner.name}\n` +
                `> **Anzahl:** ${request.amount}\n` +
                `> **Split:** Kunde ${splitPercent}% / AFKer ${100 - splitPercent}%\n` +
                claimedText + '\n' +
                paymentText
            )
        )
        .addSeparatorComponents(
            new SeparatorBuilder().setDivider(true)
        )
        .addTextDisplayComponents(
            new TextDisplayBuilder().setContent(verdienstText)
        )
        .addSeparatorComponents(
            new SeparatorBuilder().setDivider(true)
        );

    const actionRow1 = new ActionRowBuilder()
        .addComponents(
            new ButtonBuilder()
                .setCustomId('afk_claim')
                .setLabel('Claimen')
                .setEmoji('✅')
                .setStyle(ButtonStyle.Success),
            new ButtonBuilder()
                .setCustomId('afk_add_spawner')
                .setLabel('Spawner Hinzufügen')
                .setEmoji('📥')
                .setStyle(ButtonStyle.Primary),
            new ButtonBuilder()
                .setCustomId('afk_return_spawner')
                .setLabel('Spawner Zurückholen')
                .setEmoji('📤')
                .setStyle(ButtonStyle.Secondary)
        );

    const actionRow2 = new ActionRowBuilder()
        .addComponents(
            new ButtonBuilder()
                .setCustomId('afk_payment_received')
                .setLabel('Payment erhalten')
                .setEmoji('💰')
                .setStyle(request.paid ? ButtonStyle.Success : ButtonStyle.Primary),
            new ButtonBuilder()
                .setCustomId('afk_close_ticket')
                .setLabel('Ticket Schließen')
                .setEmoji('🔒')
                .setStyle(ButtonStyle.Danger)
        );

    return [container, actionRow1, actionRow2];
}

async function updateRequestPanel(request, config) {
    const thread = await client.channels.fetch(request.thread_id);
    const message = await thread.messages.fetch(request.panel_message_id);

    await message.edit({
        components: buildAfkRequestPanel(request, config)
    });
}

async function updateAllRequestPanels(guildId, config) {
    const requests = db.prepare(`
        SELECT *
        FROM afk_requests
        WHERE guild_id = ? AND panel_message_id IS NOT NULL
    `).all(guildId);

    let updatedCount = 0;

    for (const request of requests) {
        try {
            await updateRequestPanel(request, config);
            updatedCount++;
        } catch {}
    }

    return updatedCount;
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

            const result = db.prepare(`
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

            await interaction.deferReply({
                flags: MessageFlags.Ephemeral
            });

            const thread = await interaction.channel.threads.create({
                name: `💤 AFK Auftrag – ${minecraftName} (${spawner.name})`,
                autoArchiveDuration: 1440,
                type: ChannelType.PrivateThread,
                invitable: false,
                reason: 'Spawner AFK Service Auftrag'
            });

            try {
                await thread.members.add(interaction.user.id);
            } catch {}

            if (SPAWNER_AFK_SERVICE_ROLE_ID) {
                const guildMembers = await interaction.guild.members.fetch();

                const serviceMemberIds = guildMembers
                    .filter(member => member.roles.cache.has(SPAWNER_AFK_SERVICE_ROLE_ID))
                    .map(member => member.id);

                for (const memberId of serviceMemberIds) {
                    try {
                        await thread.members.add(memberId);
                    } catch {}
                }
            }

            const config = getAfkConfig(interaction.guildId);

            const request = db.prepare(`
                SELECT *
                FROM afk_requests
                WHERE id = ?
            `).get(result.lastInsertRowid);

            const panelMessage = await thread.send({
                components: buildAfkRequestPanel(request, config),
                flags: MessageFlags.IsComponentsV2
            });

            db.prepare(`
                UPDATE afk_requests
                SET thread_id = ?, panel_message_id = ?
                WHERE id = ?
            `).run(thread.id, panelMessage.id, request.id);

            return interaction.editReply({
                content: `✅ Deine AFK-Anfrage wurde erstellt! Dein privater Auftrag-Thread: <#${thread.id}>`
            });
        }

        if (
            interaction.isButton() &&
            interaction.customId === 'afk_claim'
        ) {
            if (!hasAfkServiceAccess(interaction.member)) {
                return interaction.reply({
                    content: '❌ Nur AFKer dürfen diesen Auftrag claimen!',
                    flags: MessageFlags.Ephemeral
                });
            }

            const request = getRequestByThread(interaction.guildId, interaction.channelId);

            if (!request) {
                return interaction.reply({
                    content: '❌ In diesem Channel wurde kein AFK-Auftrag gefunden!',
                    flags: MessageFlags.Ephemeral
                });
            }

            if (request.claimed_by) {
                if (request.claimed_by === interaction.user.id) {
                    return interaction.reply({
                        content: 'ℹ️ Du hast diesen Auftrag bereits geclaimt!',
                        flags: MessageFlags.Ephemeral
                    });
                }

                return interaction.reply({
                    content: `❌ Dieser Auftrag ist bereits von <@${request.claimed_by}> geclaimt!`,
                    flags: MessageFlags.Ephemeral
                });
            }

            db.prepare(`
                UPDATE afk_requests
                SET claimed_by = ?
                WHERE id = ?
            `).run(interaction.user.id, request.id);

            const updatedRequest = db.prepare(`
                SELECT *
                FROM afk_requests
                WHERE id = ?
            `).get(request.id);

            await updateRequestPanel(updatedRequest, getAfkConfig(interaction.guildId));

            await interaction.channel.send({
                content: `✅ <@${interaction.user.id}> hat diesen Auftrag geclaimt und afkt die Spawner!`
            });

            return interaction.reply({
                content: '✅ Du hast den Auftrag erfolgreich geclaimt!',
                flags: MessageFlags.Ephemeral
            });
        }

        if (
            interaction.isButton() &&
            (
                interaction.customId === 'afk_add_spawner' ||
                interaction.customId === 'afk_return_spawner'
            )
        ) {
            const isAdd = interaction.customId === 'afk_add_spawner';

            const modal = new ModalBuilder()
                .setCustomId(isAdd ? 'afk_change_amount_add' : 'afk_change_amount_return')
                .setTitle(isAdd ? 'Spawner Hinzufügen' : 'Spawner Zurückholen')

                .addLabelComponents(
                    new LabelBuilder()
                        .setLabel('Wie viele Spawner?')
                        .setTextInputComponent(
                            new TextInputBuilder()
                                .setCustomId('change_amount')
                                .setStyle(TextInputStyle.Short)
                                .setPlaceholder('z. B. 3')
                                .setMaxLength(4)
                                .setRequired(true)
                        )
                );

            return interaction.showModal(modal);
        }

        if (
            interaction.isModalSubmit() &&
            (
                interaction.customId === 'afk_change_amount_add' ||
                interaction.customId === 'afk_change_amount_return'
            )
        ) {
            const isAdd = interaction.customId === 'afk_change_amount_add';

            const request = getRequestByThread(interaction.guildId, interaction.channelId);

            if (!request) {
                return interaction.reply({
                    content: '❌ In diesem Channel wurde kein AFK-Auftrag gefunden!',
                    flags: MessageFlags.Ephemeral
                });
            }

            const changeInput = interaction.fields
                .getTextInputValue('change_amount')
                .trim();

            const change = Number(changeInput);

            if (!Number.isInteger(change) || change < 1 || change > 9999) {
                return interaction.reply({
                    content: '❌ Bitte gib eine gültige Anzahl ein!',
                    flags: MessageFlags.Ephemeral
                });
            }

            let newAmount;

            if (isAdd) {
                newAmount = request.amount + change;
            } else {
                newAmount = request.amount - change;

                if (newAmount < 1) {
                    return interaction.reply({
                        content: '❌ Es muss mindestens 1 Spawner im Auftrag bleiben!',
                        flags: MessageFlags.Ephemeral
                    });
                }
            }

            db.prepare(`
                UPDATE afk_requests
                SET amount = ?
                WHERE id = ?
            `).run(newAmount, request.id);

            const updatedRequest = db.prepare(`
                SELECT *
                FROM afk_requests
                WHERE id = ?
            `).get(request.id);

            await updateRequestPanel(updatedRequest, getAfkConfig(interaction.guildId));

            await interaction.channel.send({
                content:
                    (isAdd
                        ? `📥 <@${interaction.user.id}> hat **${change}** Spawner zum Auftrag hinzugefügt.`
                        : `📤 <@${interaction.user.id}> hat **${change}** Spawner zurückgeholt.`) +
                    ` Neue Anzahl: **${newAmount}**`
            });

            return interaction.reply({
                content: `✅ Die Anzahl wurde auf **${newAmount}** geändert!`,
                flags: MessageFlags.Ephemeral
            });
        }

        if (
            interaction.isButton() &&
            interaction.customId === 'afk_payment_received'
        ) {
            if (!hasAfkServiceAccess(interaction.member)) {
                return interaction.reply({
                    content: '❌ Nur AFKer dürfen diesen Button benutzen!',
                    flags: MessageFlags.Ephemeral
                });
            }

            const request = getRequestByThread(interaction.guildId, interaction.channelId);

            if (!request) {
                return interaction.reply({
                    content: '❌ In diesem Channel wurde kein AFK-Auftrag gefunden!',
                    flags: MessageFlags.Ephemeral
                });
            }

            if (request.claimed_by && request.claimed_by !== interaction.user.id) {
                return interaction.reply({
                    content: `❌ Nur der zugehörige AFKer (<@${request.claimed_by}>) kann das Payment bestätigen!`,
                    flags: MessageFlags.Ephemeral
                });
            }

            if (request.paid) {
                return interaction.reply({
                    content: 'ℹ️ Das Payment wurde bereits bestätigt!',
                    flags: MessageFlags.Ephemeral
                });
            }

            db.prepare(`
                UPDATE afk_requests
                SET paid = 1
                WHERE id = ?
            `).run(request.id);

            const updatedRequest = db.prepare(`
                SELECT *
                FROM afk_requests
                WHERE id = ?
            `).get(request.id);

            await updateRequestPanel(updatedRequest, getAfkConfig(interaction.guildId));

            await interaction.channel.send({
                content:
                    `💰 <@${request.user_id}> Du hast dein Payment für deinen AFK-Auftrag **erhalten**!\n` +
                    `> Minecraft-Name: ${request.minecraft_name}\n` +
                    `> Bestätigt von: <@${interaction.user.id}>`
            });

            return interaction.reply({
                content: '✅ Der Kunde wurde über sein Payment informiert!',
                flags: MessageFlags.Ephemeral
            });
        }

        if (
            interaction.isButton() &&
            interaction.customId === 'afk_close_ticket'
        ) {
            if (!hasAfkServiceAccess(interaction.member)) {
                return interaction.reply({
                    content: '❌ Nur AFKer dürfen dieses Ticket schließen!',
                    flags: MessageFlags.Ephemeral
                });
            }

            await interaction.reply({
                content: `🔒 Dieses Ticket wird von <@${interaction.user.id}> in **5 Sekunden** geschlossen...`
            });

            setTimeout(async () => {
                try {
                    const channel = await client.channels.fetch(interaction.channelId);
                    await channel.setArchived(true, 'Ticket geschlossen');
                } catch (error) {
                    console.error('Fehler beim Schließen des Tickets:', error);
                }
            }, 5000);

            return;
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

        if (
            interaction.isChatInputCommand() &&
            interaction.commandName === 'afk-config' &&
            interaction.options.getSubcommand() === 'set-afker-split'
        ) {
            if (!interaction.member.roles.cache.has(TRADE_LEADER_ROLE_ID)) {
                return interaction.reply({
                    content: '❌ Du hast keine Berechtigung dafür!',
                    flags: MessageFlags.Ephemeral
                });
            }

            const splitPercent = interaction.options.getNumber('split');

            db.prepare(`
                INSERT INTO afk_config (guild_id, customer_split)
                VALUES (?, ?)
                ON CONFLICT(guild_id) DO UPDATE SET
                    customer_split = excluded.customer_split
            `).run(interaction.guildId, splitPercent / 100);

            const config = getAfkConfig(interaction.guildId);
            const updatedCount = await updateAllRequestPanels(interaction.guildId, config);

            return interaction.reply({
                content:
                    `✅ Der Split wurde auf **${splitPercent}%** (Kunde) gesetzt.\n` +
                    `${updatedCount} laufende Tickets wurden aktualisiert.`,
                flags: MessageFlags.Ephemeral
            });
        }

        if (
            interaction.isChatInputCommand() &&
            interaction.commandName === 'afk-config' &&
            interaction.options.getSubcommand() === 'set-day-average'
        ) {
            if (!interaction.member.roles.cache.has(TRADE_LEADER_ROLE_ID)) {
                return interaction.reply({
                    content: '❌ Du hast keine Berechtigung dafür!',
                    flags: MessageFlags.Ephemeral
                });
            }

            const durchschnitt = interaction.options.getNumber('durchschnitt');

            db.prepare(`
                INSERT INTO afk_config (guild_id, day_average)
                VALUES (?, ?)
                ON CONFLICT(guild_id) DO UPDATE SET
                    day_average = excluded.day_average
            `).run(interaction.guildId, durchschnitt);

            const config = getAfkConfig(interaction.guildId);
            const updatedCount = await updateAllRequestPanels(interaction.guildId, config);

            return interaction.reply({
                content:
                    `✅ Tages-Durchschnitt (**${formatNumber(durchschnitt)}**) wurde gespeichert.\n` +
                    `${updatedCount} laufende Tickets wurden aktualisiert.`,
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
