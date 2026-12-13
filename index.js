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

const TRADE_LEADER_ROLE_ID = process.env.TRADE_LEADER_ROLE_ID
const SPAWNER_AFK_SERVICE_ROLE_ID = process.env.SPAWNER_AFK_SERVICE_ROLE_ID

const BONES_PER_MINUTE = 3.69;
const MINUTES_PER_HOUR = 60;
const AFK_HOURS = 22;

const RESET_HOUR = 18;

function getSpawnerPanel(guildId) {
    return db.prepare(`
        SELECT id, emoji, name, price, min_amount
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

function spawnerPriceFor(spawnerId) {
    const spawner = db.prepare(`
        SELECT price
        FROM spawners
        WHERE id = ?
    `).get(spawnerId);

    if (!spawner || spawner.price === null || spawner.price === undefined) {
        return null;
    }

    return spawner.price;
}

function calculatePfand(amount, price) {
    if (price === null) {
        return null;
    }

    return amount * price;
}

function simpleContainer(text) {
    return new ContainerBuilder()
        .addTextDisplayComponents(
            new TextDisplayBuilder().setContent(text)
        );
}

function replyInfo(interaction, text) {
    return interaction.reply({
        components: [simpleContainer(text)],
        flags: MessageFlags.Ephemeral | MessageFlags.IsComponentsV2
    });
}

function sendMessage(channel, text) {
    return channel.send({
        components: [simpleContainer(text)],
        flags: MessageFlags.IsComponentsV2
    });
}

async function sendLog(guildId, text) {
    const logChannelData = db.prepare(`
        SELECT channel_id
        FROM log_channels
        WHERE guild_id = ?
    `).get(guildId);

    if (!logChannelData) {
        return;
    }

    try {
        const logChannel = await client.channels.fetch(logChannelData.channel_id);
        await sendMessage(logChannel, text);
    } catch (error) {
        console.error('Fehler beim Senden des Logs:', error);
    }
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
        SELECT id, emoji, name, price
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
            `> **Tages-Durchschnitt:** ${formatNumber(config.day_average)} $/Bone\n` +
            `> **Bones produziert:** ${formatNumber(request.amount * BONES_PER_MINUTE * MINUTES_PER_HOUR * AFK_HOURS)} Bones\n` +
            `> **Gesamt-Verdienst:** ${formatNumber(gesamt)} $\n` +
            `> **Kunde (${splitPercent}%):** ${formatNumber(kundenAnteil)} $\n` +
            `> **AFKer (${100 - splitPercent}%):** ${formatNumber(afkerAnteil)} $`;
    }

    let pfandText;

    if (request.pfand_amount === null || request.pfand_amount === undefined) {
        pfandText = `> **Pfand:** ⚠️ Kein Preis für diese Spawner-Art festgelegt.\n`;
    } else {
        pfandText =
            `> **Pfand:** ${formatNumber(request.pfand_amount)} Bones (${request.amount} × ${formatNumber(spawner.price)})\n`;
    }

    const claimedText = request.claimed_by
        ? `> **Geclaimt von:** <@${request.claimed_by}>`
        : `> **Geclaimt von:** ❌ Noch nicht geclaimt`;

    const paymentText = request.paid
        ? `> **Payment heute:** ✅ Erhalten`
        : `> **Payment heute:** ⏳ Ausstehend`;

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
                pfandText +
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

    const claimButton = request.claimed_by
        ? new ButtonBuilder()
            .setCustomId('afk_claim')
            .setLabel('Freigeben')
            .setEmoji('🔓')
            .setStyle(ButtonStyle.Secondary)
        : new ButtonBuilder()
            .setCustomId('afk_claim')
            .setLabel('Claimen')
            .setEmoji('✅')
            .setStyle(ButtonStyle.Success);

    const actionRow1 = new ActionRowBuilder()
        .addComponents(
            claimButton,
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

function buildAdminPanel(guildId) {
    const config = getAfkConfig(guildId);

    const stats = db.prepare(`
        SELECT
            COUNT(*) AS total,
            SUM(CASE WHEN claimed_by IS NULL THEN 1 ELSE 0 END) AS offen,
            SUM(CASE WHEN claimed_by IS NOT NULL THEN 1 ELSE 0 END) AS claimed,
            SUM(paid) AS payments_heute,
            COALESCE(SUM(amount), 0) AS spawner_total
        FROM afk_requests
        WHERE guild_id = ?
    `).get(guildId);

    const pfandStats = db.prepare(`
        SELECT COALESCE(SUM(pfand_amount), 0) AS pfand_gesamt
        FROM afk_requests
        WHERE guild_id = ? AND pfand_amount IS NOT NULL
    `).get(guildId);

    const paymentStats = db.prepare(`
        SELECT
            COUNT(*) AS anzahl,
            COALESCE(SUM(customer_amount), 0) AS kunden_ausgezahlt,
            COALESCE(SUM(afker_amount), 0) AS afker_verdienst
        FROM payment_log
        WHERE guild_id = ?
    `).get(guildId);

    const splitPercent = Math.round(config.customer_split * 100);

    const container = new ContainerBuilder()
        .addTextDisplayComponents(
            new TextDisplayBuilder().setContent(
                '# 🛠️ AFK Service Admin Panel'
            )
        )
        .addSeparatorComponents(
            new SeparatorBuilder().setDivider(true)
        )
        .addTextDisplayComponents(
            new TextDisplayBuilder().setContent(
                '**Aktuelle Konfiguration**\n' +
                `> **Split (Kunde):** ${splitPercent}% / ${100 - splitPercent}% (AFKer)\n` +
                `> **Tages-Durchschnitt:** ${config.day_average === null ? '⚠️ Nicht gesetzt' : formatNumber(config.day_average) + ' Bones'}\n` +
                `> **Spawner-Arten:** ${getSpawnerPanel(guildId).length}`
            )
        )
        .addSeparatorComponents(
            new SeparatorBuilder().setDivider(true)
        )
        .addTextDisplayComponents(
            new TextDisplayBuilder().setContent(
                '**Aufträge**\n' +
                `> **Offen (ungeclaimt):** ${stats.offen || 0}\n` +
                `> **Aktiv (geclaimt):** ${stats.claimed || 0}\n` +
                `> **Gesamt:** ${stats.total || 0}\n` +
                `> **Spawner in Aufträgen:** ${stats.spawner_total}`
            )
        )
        .addSeparatorComponents(
            new SeparatorBuilder().setDivider(true)
        )
        .addTextDisplayComponents(
            new TextDisplayBuilder().setContent(
                '**Pfand & Payments**\n' +
                `> **Pfand-Guthaben (alle Aufträge):** ${formatNumber(pfandStats.pfand_gesamt)} Bones\n` +
                `> **Payments bestätigt:** ${paymentStats.anzahl}\n` +
                `> **Ausgezahlt an Kunden:** ${formatNumber(paymentStats.kunden_ausgezahlt)} Bones\n` +
                `> **AFKer-Verdienst:** ${formatNumber(paymentStats.afker_verdienst)} Bones`
            )
        );

    const actionRow = new ActionRowBuilder()
        .addComponents(
            new ButtonBuilder()
                .setCustomId('admin_refresh')
                .setLabel('Refresh')
                .setEmoji('🔄')
                .setStyle(ButtonStyle.Primary)
        );

    return [container, actionRow];
}

function buildAfkStats(guildId) {
    const afkerStats = db.prepare(`
        SELECT
            afker_id,
            COUNT(*) AS payments,
            COALESCE(SUM(afker_amount), 0) AS verdienst
        FROM payment_log
        WHERE guild_id = ?
        GROUP BY afker_id
        ORDER BY verdienst DESC
    `).all(guildId);

    const aktiveClaims = db.prepare(`
        SELECT
            claimed_by,
            COUNT(*) AS offene_claims,
            COALESCE(SUM(amount), 0) AS spawner_total
        FROM afk_requests
        WHERE guild_id = ? AND claimed_by IS NOT NULL
        GROUP BY claimed_by
        ORDER BY spawner_total DESC
    `).all(guildId);

    let afkerText = '';

    if (afkerStats.length === 0) {
        afkerText = '> Noch keine AFKer mit bestätigten Payments.';
    } else {
        afkerText = afkerStats.map((entry, index) =>
            `> **${index + 1}.** <@${entry.afker_id}> — ${entry.payments} Payments · ${formatNumber(entry.verdienst)} Bones`
        ).join('\n');
    }

    let claimText = '';

    if (aktiveClaims.length === 0) {
        claimText = '> Aktuell keine aktiven Claims.';
    } else {
        claimText = aktiveClaims.map(entry =>
            `> <@${entry.claimed_by}> — ${entry.offene_claims} Aufträge · ${entry.spawner_total} Spawner`
        ).join('\n');
    }

    const container = new ContainerBuilder()
        .addTextDisplayComponents(
            new TextDisplayBuilder().setContent(
                '# 📊 AFKer-Statistiken'
            )
        )
        .addSeparatorComponents(
            new SeparatorBuilder().setDivider(true)
        )
        .addTextDisplayComponents(
            new TextDisplayBuilder().setContent(
                '**Verdienst-Ranking (aus Payment-Log)**\n' + afkerText
            )
        )
        .addSeparatorComponents(
            new SeparatorBuilder().setDivider(true)
        )
        .addTextDisplayComponents(
            new TextDisplayBuilder().setContent(
                '**Aktive Aufträge pro AFKer (aktuell geclaimt)**\n' + claimText
            )
        );

    return [container];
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

async function updateAdminPanel(guildId) {
    const panelData = db.prepare(`
        SELECT channel_id, message_id
        FROM admin_panels
        WHERE guild_id = ?
    `).get(guildId);

    if (!panelData) {
        return;
    }

    try {
        const channel = await client.channels.fetch(panelData.channel_id);
        const message = await channel.messages.fetch(panelData.message_id);

        await message.edit({
            components: buildAdminPanel(guildId)
        });
    } catch (error) {
        if (error.code !== 10008) {
            console.error('Fehler beim Aktualisieren des Admin-Panels:', error);
        }
    }
}

async function resetDailyPayments() {
    try {
        db.prepare(`
            UPDATE afk_requests
            SET paid = 0
            WHERE paid = 1
        `).run();

        const guilds = db.prepare(`
            SELECT DISTINCT guild_id
            FROM afk_requests
            WHERE panel_message_id IS NOT NULL
        `).all();

        for (const guild of guilds) {
            const config = getAfkConfig(guild.guild_id);
            const updatedCount = await updateAllRequestPanels(guild.guild_id, config);

            console.log(`✅ Daily Reset: ${updatedCount} Tickets in Guild ${guild.guild_id} aktualisiert.`);
        }

        console.log('✅ Daily Reset um 18:00 abgeschlossen.');
    } catch (error) {
        console.error('Fehler beim Daily Reset:', error);
    }
}

function scheduleDailyPaymentReset() {
    const now = new Date();
    const target = new Date(now);
    target.setHours(RESET_HOUR, 0, 0, 0);

    if (target <= now) {
        target.setDate(target.getDate() + 1);
    }

    setTimeout(async () => {
        await resetDailyPayments();
        scheduleDailyPaymentReset();
    }, target - now);

    console.log(`⏰ Daily Payment-Reset geplant für: ${target.toLocaleString('de-DE')}`);
}

client.once(Events.ClientReady, () => {
    console.log(`Logged in as: ${client.user.tag}`);
    scheduleDailyPaymentReset();
});

client.on(Events.InteractionCreate, async (interaction) => {
    try {

        if (
            interaction.isChatInputCommand() &&
            interaction.commandName === 'setup-spawner-afk-service-panel'
        ) {
            if (!interaction.member.roles.cache.has(TRADE_LEADER_ROLE_ID)) {
                return replyInfo(interaction, '❌ Du hast keine Berechtigung dafür!');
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

            await sendLog(interaction.guildId,
                `📋 AFK-Service-Panel wurde von <@${interaction.user.id}> neu erstellt in <#${interaction.channelId}>.`
            );

            return replyInfo(interaction, '✅ AFK-Panel wurde erfolgreich erstellt!');
        }

        if (
            interaction.isButton() &&
            interaction.customId === 'afk_service_start'
        ) {
            const spawners = getSpawnerPanel(interaction.guildId);

            if (spawners.length === 0) {
                return replyInfo(interaction, '❌ Aktuell sind keine Spawner verfügbar!');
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
                return replyInfo(interaction, '❌ Dein Minecraft-Name ist ungültig!');
            }

            const amount = Number(amountInput);

            if (
                !Number.isInteger(amount) ||
                amount < 1 ||
                amount > 9999
            ) {
                return replyInfo(interaction, '❌ Bitte gib eine gültige Spawner-Anzahl ein!');
            }

            if (selectedSpawner.length !== 1) {
                return replyInfo(interaction, '❌ Bitte wähle eine Spawner-Art aus!');
            }

            const spawnerId = Number(selectedSpawner[0]);

            const spawner = db.prepare(`
                SELECT id, emoji, name, price, min_amount
                FROM spawners
                WHERE id = ? AND guild_id = ?
            `).get(spawnerId, interaction.guildId);

            if (!spawner) {
                return replyInfo(interaction, '❌ Diese Spawner-Art existiert nicht mehr!');
            }

            if (spawner.min_amount !== null && spawner.min_amount !== undefined && amount < spawner.min_amount) {
                return replyInfo(interaction,
                    `❌ Für diese Spawner-Art gilt eine Mindest-Anzahl von **${spawner.min_amount}**!`
                );
            }

            const pfandAmount = calculatePfand(amount, spawner.price);

            const result = db.prepare(`
                INSERT INTO afk_requests (
                    guild_id,
                    user_id,
                    minecraft_name,
                    spawner_id,
                    amount,
                    pfand_amount
                )
                VALUES (?, ?, ?, ?, ?, ?)
            `).run(
                interaction.guildId,
                interaction.user.id,
                minecraftName,
                spawner.id,
                amount,
                pfandAmount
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

            await sendLog(interaction.guildId,
                `💤 **Neuer AFK-Auftrag #${request.id}**\n` +
                `> **Kunde:** <@${interaction.user.id}> (${minecraftName})\n` +
                `> **Spawner:** ${spawner.emoji} ${spawner.name} × ${amount}\n` +
                (pfandAmount !== null
                    ? `> **Pfand:** ${formatNumber(pfandAmount)} Bones`
                    : `> **Pfand:** ⚠️ Kein Preis festgelegt`) +
                `\n> **Thread:** <#${thread.id}>`
            );

            await updateAdminPanel(interaction.guildId);

            return interaction.editReply({
                content: `✅ Deine AFK-Anfrage wurde erstellt! Dein privater Auftrag-Thread: <#${thread.id}>`
            });
        }

                if (
            interaction.isButton() &&
            interaction.customId === 'afk_claim'
        ) {
            if (!hasAfkServiceAccess(interaction.member)) {
                return replyInfo(interaction, '❌ Nur AFKer dürfen diesen Button benutzen!');
            }

            const request = getRequestByThread(interaction.guildId, interaction.channelId);

            if (!request) {
                return replyInfo(interaction, '❌ In diesem Channel wurde kein AFK-Auftrag gefunden!');
            }

            await interaction.deferReply({
                flags: MessageFlags.Ephemeral
            });

            if (request.claimed_by === interaction.user.id) {
                db.prepare(`
                    UPDATE afk_requests
                    SET claimed_by = NULL
                    WHERE id = ?
                `).run(request.id);

                const releasedRequest = db.prepare(`
                    SELECT *
                    FROM afk_requests
                    WHERE id = ?
                `).get(request.id);

                await updateRequestPanel(releasedRequest, getAfkConfig(interaction.guildId));

                await sendMessage(interaction.channel,
                    `🔓 <@${interaction.user.id}> hat den Auftrag wieder **freigegeben**. Jeder AFKer kann ihn jetzt neu claimen.`
                );

                await sendLog(interaction.guildId,
                    `🔓 Auftrag **#${request.id}** wurde von <@${interaction.user.id}> wieder freigegeben.`
                );

                return interaction.editReply({
                    content: '✅ Du hast den Auftrag freigegeben!'
                });
            }

            if (request.claimed_by) {
                return interaction.editReply({
                    content: `❌ Dieser Auftrag ist bereits von <@${request.claimed_by}> geclaimt!`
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

            await sendMessage(interaction.channel,
                `✅ <@${interaction.user.id}> hat diesen Auftrag geclaimt und afkt die Spawner!`
            );

            await sendLog(interaction.guildId,
                `✅ Auftrag **#${request.id}** wurde von <@${interaction.user.id}> geclaimt.`
            );

            return interaction.editReply({
                content: '✅ Du hast den Auftrag erfolgreich geclaimt!'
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
                return replyInfo(interaction, '❌ In diesem Channel wurde kein AFK-Auftrag gefunden!');
            }

            const changeInput = interaction.fields
                .getTextInputValue('change_amount')
                .trim();

            const change = Number(changeInput);

            if (!Number.isInteger(change) || change < 1 || change > 9999) {
                return replyInfo(interaction, '❌ Bitte gib eine gültige Anzahl ein!');
            }

            let newAmount;

            if (isAdd) {
                newAmount = request.amount + change;
            } else {
                newAmount = request.amount - change;

                if (newAmount < 1) {
                    return replyInfo(interaction, '❌ Es muss mindestens 1 Spawner im Auftrag bleiben!');
                }
            }

            const price = spawnerPriceFor(request.spawner_id);
            const newPfand = calculatePfand(newAmount, price);

            db.prepare(`
                UPDATE afk_requests
                SET amount = ?, pfand_amount = ?
                WHERE id = ?
            `).run(newAmount, newPfand, request.id);

            const updatedRequest = db.prepare(`
                SELECT *
                FROM afk_requests
                WHERE id = ?
            `).get(request.id);

            await updateRequestPanel(updatedRequest, getAfkConfig(interaction.guildId));

            await sendMessage(interaction.channel,
                (isAdd
                    ? `📥 <@${interaction.user.id}> hat **${change}** Spawner zum Auftrag hinzugefügt.`
                    : `📤 <@${interaction.user.id}> hat **${change}** Spawner zurückgeholt.`) +
                ` Neue Anzahl: **${newAmount}**` +
                (newPfand !== null
                    ? `\n> Neuer Pfand: **${formatNumber(newPfand)} Bones**`
                    : '')
            );

            await sendLog(interaction.guildId,
                `${isAdd ? '📥' : '📤'} Auftrag **#${request.id}**: ${isAdd ? '+' : '-'}${change} Spawner durch <@${interaction.user.id}> → neue Anzahl **${newAmount}**` +
                (newPfand !== null ? ` · neuer Pfand **${formatNumber(newPfand)} Bones**` : '') +
                `.`
            );

            await updateAdminPanel(interaction.guildId);

            return interaction.editReply({
                content: `✅ Die Anzahl wurde auf **${newAmount}** geändert!`
            });
        }

                if (
            interaction.isButton() &&
            interaction.customId === 'afk_payment_received'
        ) {
            if (!hasAfkServiceAccess(interaction.member)) {
                return replyInfo(interaction, '❌ Nur AFKer dürfen diesen Button benutzen!');
            }

            const request = getRequestByThread(interaction.guildId, interaction.channelId);

            if (!request) {
                return replyInfo(interaction, '❌ In diesem Channel wurde kein AFK-Auftrag gefunden!');
            }

            await interaction.deferReply({
                flags: MessageFlags.Ephemeral
            });

            if (request.claimed_by && request.claimed_by !== interaction.user.id) {
                return interaction.editReply({
                    content: `❌ Nur der zugehörige AFKer (<@${request.claimed_by}>) kann das Payment bestätigen!`
                });
            }

            if (request.paid) {
                return interaction.editReply({
                    content: 'ℹ️ Das heutige Payment wurde bereits bestätigt!'
                });
            }

            const config = getAfkConfig(interaction.guildId);

            const spawner = db.prepare(`
                SELECT emoji, name, price
                FROM spawners
                WHERE id = ?
            `).get(request.spawner_id);

            let customerAmount = null;
            let afkerAmount = null;

            if (config.day_average !== null) {
                const gesamt = request.amount * BONES_PER_MINUTE * MINUTES_PER_HOUR * AFK_HOURS * config.day_average;
                customerAmount = gesamt * config.customer_split;
                afkerAmount = gesamt * (1 - config.customer_split);
            }

            db.prepare(`
                UPDATE afk_requests
                SET paid = 1
                WHERE id = ?
            `).run(request.id);

            db.prepare(`
                INSERT INTO payment_log (
                    guild_id,
                    request_id,
                    afker_id,
                    customer_id,
                    customer_amount,
                    afker_amount
                )
                VALUES (?, ?, ?, ?, ?, ?)
            `).run(
                interaction.guildId,
                request.id,
                interaction.user.id,
                request.user_id,
                customerAmount,
                afkerAmount
            );

            const updatedRequest = db.prepare(`
                SELECT *
                FROM afk_requests
                WHERE id = ?
            `).get(request.id);

            await updateRequestPanel(updatedRequest, config);

            let paymentInfo = '';

            if (customerAmount !== null) {
                paymentInfo = `> **Bekommen:** ${formatNumber(customerAmount)} $\n`;
            }

            await sendMessage(interaction.channel,
                `💰 <@${request.user_id}> Du hast dein heutiges Payment für deinen AFK-Auftrag **erhalten**!\n` +
                `> **Spawner:** ${spawner.emoji} ${spawner.name} × ${request.amount}\n` +
                paymentInfo +
                `> **Bestätigt von:** <@${interaction.user.id}>`
            );

            await sendLog(interaction.guildId,
                `💰 **Payment bestätigt – Auftrag #${request.id}**\n` +
                `> **AFKer:** <@${interaction.user.id}>\n` +
                `> **Kunde:** <@${request.user_id}>\n` +
                (customerAmount !== null
                    ? `> **Kunden-Betrag:** ${formatNumber(customerAmount)} $\n` +
                      `> **AFKer-Betrag:** ${formatNumber(afkerAmount)} $`
                    : `> ⚠️ Kein Tages-Durchschnitt gesetzt — kein Betrag geloggt.`)
            );

            return interaction.editReply({
                content: '✅ Der Kunde wurde über sein Payment informiert!'
            });
        }

        if (
            interaction.isButton() &&
            interaction.customId === 'afk_close_ticket'
        ) {
            if (!hasAfkServiceAccess(interaction.member)) {
                return replyInfo(interaction, '❌ Nur AFKer dürfen dieses Ticket schließen!');
            }

            await interaction.reply({
                components: [simpleContainer(
                    `🔒 Dieses Ticket wird von <@${interaction.user.id}> in **5 Sekunden** geschlossen...`
                )],
                flags: MessageFlags.IsComponentsV2
            });

            const request = getRequestByThread(interaction.guildId, interaction.channelId);

            if (request) {
                await sendLog(interaction.guildId,
                    `🔒 Auftrag **#${request.id}** (${request.minecraft_name}) — Ticket wurde von <@${interaction.user.id}> geschlossen.`
                );
            }

            await updateAdminPanel(interaction.guildId);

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
            interaction.isButton() &&
            interaction.customId === 'admin_refresh'
        ) {
            if (!interaction.member.roles.cache.has(TRADE_LEADER_ROLE_ID)) {
                return replyInfo(interaction, '❌ Nur Leader dürfen das Admin-Panel bedienen!');
            }

            await updateAdminPanel(interaction.guildId);

            return interaction.reply({
                components: buildAdminPanel(interaction.guildId),
                flags: MessageFlags.Ephemeral | MessageFlags.IsComponentsV2
            });
        }

        if (
            interaction.isChatInputCommand() &&
            interaction.commandName === 'afk-config' &&
            interaction.options.getSubcommand() === 'add-spawner'
        ) {
            if (!interaction.member.roles.cache.has(TRADE_LEADER_ROLE_ID)) {
                return replyInfo(interaction, '❌ Du hast keine Berechtigung dafür!');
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
                    return replyInfo(interaction, '❌ Dieser Spawner existiert bereits!');
                }

                throw error;
            }

            await updateSpawnerAFKPanel(interaction.guildId);

            await sendLog(interaction.guildId,
                `➕ Spawner **${emoji} ${name}** wurde von <@${interaction.user.id}> hinzugefügt.`
            );

            return replyInfo(interaction, `✅ ${emoji} **${name}** wurde hinzugefügt!`);
        }

        if (
            interaction.isAutocomplete() &&
            interaction.commandName === 'afk-config' &&
                (
                    interaction.options.getSubcommand() === 'remove-spawner' ||
                    interaction.options.getSubcommand() === 'set-spawner-price' ||
                    interaction.options.getSubcommand() === 'set-min-amount'
                )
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
                return replyInfo(interaction, '❌ Du hast keine Berechtigung dafür!');
            }

            const name = interaction.options.getString('spawner');

            const spawner = db.prepare(`
                SELECT id, emoji, name
                FROM spawners
                WHERE guild_id = ? AND name = ?
            `).get(interaction.guildId, name);

            if (!spawner) {
                return replyInfo(interaction, '❌ Dieser Spawner wurde nicht gefunden!');
            }

            db.prepare(`
                DELETE FROM spawners
                WHERE id = ?
            `).run(spawner.id);

            await updateSpawnerAFKPanel(interaction.guildId);

            await sendLog(interaction.guildId,
                `➖ Spawner **${spawner.emoji} ${spawner.name}** wurde von <@${interaction.user.id}> entfernt.`
            );

            return replyInfo(interaction, `✅ ${spawner.emoji} **${spawner.name}** wurde entfernt!`);
        }

        if (
            interaction.isChatInputCommand() &&
            interaction.commandName === 'afk-config' &&
            interaction.options.getSubcommand() === 'set-spawner-price'
        ) {
            if (!interaction.member.roles.cache.has(TRADE_LEADER_ROLE_ID)) {
                return replyInfo(interaction, '❌ Du hast keine Berechtigung dafür!');
            }

            const name = interaction.options.getString('spawner');
            const preis = interaction.options.getNumber('preis');

            const spawner = db.prepare(`
                SELECT id, emoji, name
                FROM spawners
                WHERE guild_id = ? AND name = ?
            `).get(interaction.guildId, name);

            if (!spawner) {
                return replyInfo(interaction, '❌ Dieser Spawner wurde nicht gefunden!');
            }

            db.prepare(`
                UPDATE spawners
                SET price = ?
                WHERE id = ?
            `).run(preis, spawner.id);

            db.prepare(`
                UPDATE afk_requests
                SET pfand_amount = amount * ?
                WHERE spawner_id = ?
            `).run(preis, spawner.id);

            await interaction.reply({
                content:
                    `✅ Preis für ${spawner.emoji} **${spawner.name}** auf **${formatNumber(preis)} Bones** gesetzt!\n` +
                    `Laufende Tickets werden aktualisiert...`,
                flags: MessageFlags.Ephemeral
            });

            const updatedCount = await updateAllRequestPanels(
                interaction.guildId,
                getAfkConfig(interaction.guildId)
            );

            await sendLog(interaction.guildId,
                `🏷️ Preis für **${spawner.emoji} ${spawner.name}** auf **${formatNumber(preis)} Bones** gesetzt (durch <@${interaction.user.id}>).\n` +
                `> Betroffene laufende Aufträge (Pfand aktualisiert): ${updatedCount}`
            );
        }

        if (
            interaction.isChatInputCommand() &&
            interaction.commandName === 'afk-config' &&
            interaction.options.getSubcommand() === 'set-min-amount'
        ) {
            if (!interaction.member.roles.cache.has(TRADE_LEADER_ROLE_ID)) {
                return replyInfo(interaction, '❌ Du hast keine Berechtigung dafür!');
            }

            const name = interaction.options.getString('spawner');
            const minAmount = interaction.options.getInteger('mindest_anzahl');

            const spawner = db.prepare(`
                SELECT id, emoji, name
                FROM spawners
                WHERE guild_id = ? AND name = ?
            `).get(interaction.guildId, name);

            if (!spawner) {
                return replyInfo(interaction, '❌ Dieser Spawner wurde nicht gefunden!');
            }

            db.prepare(`
                UPDATE spawners
                SET min_amount = ?
                WHERE id = ?
            `).run(minAmount, spawner.id);

            await sendLog(interaction.guildId,
                `📏 Mindest-Anzahl für **${spawner.emoji} ${spawner.name}** auf **${minAmount}** gesetzt (durch <@${interaction.user.id}>).`
            );

            return replyInfo(interaction,
                `✅ Mindest-Anzahl für ${spawner.emoji} **${spawner.name}** auf **${minAmount}** gesetzt!`
            );
        }

        if (
            interaction.isChatInputCommand() &&
            interaction.commandName === 'afk-config' &&
            interaction.options.getSubcommand() === 'set-afker-split'
        ) {
            if (!interaction.member.roles.cache.has(TRADE_LEADER_ROLE_ID)) {
                return replyInfo(interaction, '❌ Du hast keine Berechtigung dafür!');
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

            await sendLog(interaction.guildId,
                `⚖️ Split geändert durch <@${interaction.user.id}>: **${splitPercent}%** (Kunde) / **${100 - splitPercent}%** (AFKer).`
            );

            return replyInfo(interaction,
                `✅ Der Split wurde auf **${splitPercent}%** (Kunde) gesetzt.\n` +
                `${updatedCount} laufende Tickets wurden aktualisiert.`
            );
        }

        if (
            interaction.isChatInputCommand() &&
            interaction.commandName === 'afk-config' &&
            interaction.options.getSubcommand() === 'set-day-average'
        ) {
            if (!interaction.member.roles.cache.has(TRADE_LEADER_ROLE_ID)) {
                return replyInfo(interaction, '❌ Du hast keine Berechtigung dafür!');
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

            await sendLog(interaction.guildId,
                `📈 Tages-Durchschnitt auf **${formatNumber(durchschnitt)} Bones** gesetzt (durch <@${interaction.user.id}>).`
            );

            return replyInfo(interaction,
                `✅ Tages-Durchschnitt (**${formatNumber(durchschnitt)}**) wurde gespeichert.\n` +
                `${updatedCount} laufende Tickets wurden aktualisiert.`
            );
        }

        if (
            interaction.isChatInputCommand() &&
            interaction.commandName === 'afk-config' &&
            interaction.options.getSubcommand() === 'set-log-channel'
        ) {
            if (!interaction.member.roles.cache.has(TRADE_LEADER_ROLE_ID)) {
                return replyInfo(interaction, '❌ Du hast keine Berechtigung dafür!');
            }

            const channel = interaction.options.getChannel('channel');

            db.prepare(`
                INSERT INTO log_channels (guild_id, channel_id)
                VALUES (?, ?)
                ON CONFLICT(guild_id) DO UPDATE SET
                    channel_id = excluded.channel_id
            `).run(interaction.guildId, channel.id);

            await sendLog(interaction.guildId,
                `📝 Log-Channel wurde von <@${interaction.user.id}> auf <#${channel.id}> gesetzt.`
            );

            return replyInfo(interaction, `✅ Log-Channel auf <#${channel.id}> gesetzt!`);
        }

        if (
            interaction.isChatInputCommand() &&
            interaction.commandName === 'afk-admin' &&
            interaction.options.getSubcommand() === 'panel'
        ) {
            if (!interaction.member.roles.cache.has(TRADE_LEADER_ROLE_ID)) {
                return replyInfo(interaction, '❌ Du hast keine Berechtigung dafür!');
            }

            const panelMessage = await interaction.channel.send({
                components: buildAdminPanel(interaction.guildId),
                flags: MessageFlags.IsComponentsV2 | MessageFlags.IsComponentsV2
            });

            db.prepare(`
                INSERT INTO admin_panels (guild_id, channel_id, message_id)
                VALUES (?, ?, ?)
                ON CONFLICT(guild_id) DO UPDATE SET
                    channel_id = excluded.channel_id,
                    message_id = excluded.message_id
            `).run(
                interaction.guildId,
                interaction.channelId,
                panelMessage.id
            );

            await sendLog(interaction.guildId,
                `🛠️ Admin-Panel wurde von <@${interaction.user.id}> neu erstellt in <#${interaction.channelId}>.`
            );

            return replyInfo(interaction, '✅ Admin-Panel wurde erfolgreich erstellt!');
        }

        if (
            interaction.isChatInputCommand() &&
            interaction.commandName === 'afk-admin' &&
            interaction.options.getSubcommand() === 'stats'
        ) {
            if (!interaction.member.roles.cache.has(TRADE_LEADER_ROLE_ID)) {
                return replyInfo(interaction, '❌ Du hast keine Berechtigung dafür!');
            }

            await interaction.channel.send({
                components: buildAfkStats(interaction.guildId),
                flags: MessageFlags.IsComponentsV2 | MessageFlags.IsComponentsV2
            });

            return replyInfo(interaction, '✅ AFKer-Statistiken wurden gepostet!');
        }

    } catch (error) {
    console.error('Fehler bei der Bearbeitung einer Interaktion:', error);

    if (interaction.isRepliable()) {
      try {
        const fehlerAntwort = {
          components: [simpleContainer('❌ Es ist ein unerwarteter Fehler aufgetreten. Bitte versuche es später erneut.')],
          flags: MessageFlags.Ephemeral | MessageFlags.IsComponentsV2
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

process.on('unhandledRejection', (error) => {
    console.error('Unhandled Promise Rejection:', error);
});

client.login(process.env.DISCORD_BOT_TOKEN);
