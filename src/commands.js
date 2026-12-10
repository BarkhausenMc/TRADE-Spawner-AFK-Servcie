import {
  SlashCommandBuilder,
  PermissionFlagsBits,
  ChannelType,
  MessageFlags,
  ContainerBuilder,
  TextDisplayBuilder,
  SeparatorBuilder
} from "discord.js";
import {
  setSplit,
  setHoursPerDay,
  getSplit,
  getHoursPerDay,
  listSpawners,
  getSpawner,
  upsertSpawner,
  removeSpawner,
  setPanelMessageId,
  getHistory,
  getSetting
} from "./db.js";
import { isTeamMember, formatMoney, TEAM_ROLE_IDS } from "./context.js";
import { getPanelMessagePayload, updatePanel } from "./panel.js";
import { handleInteractionError } from "./errors.js";

export const SETUP_COMMAND = "setup-spawner-afk-panel";
export const CONFIG_COMMAND = "afk-config";

export const slashCommands = [
  new SlashCommandBuilder()
    .setName(SETUP_COMMAND)
    .setDescription("Postet oder aktualisiert das AFK-Panel")
    .addChannelOption((option) =>
      option.setName("kanal").setDescription("Kanal für das Panel").addChannelTypes(ChannelType.GuildText).setRequired(true)
    ),
  new SlashCommandBuilder()
    .setName(CONFIG_COMMAND)
    .setDescription("Konfiguration des Spawner-AFK-Service")
    .addSubcommand((sub) =>
      sub
        .setName("split")
        .setDescription("Gewinnsplit ändern (Kunde/Team)")
        .addIntegerOption((o) => o.setName("kunde").setDescription("Kundenanteil in %").setMinValue(0).setMaxValue(100).setRequired(true))
        .addIntegerOption((o) => o.setName("team").setDescription("Teamanteil in %").setMinValue(0).setMaxValue(100).setRequired(true))
    )
    .addSubcommand((sub) =>
      sub
        .setName("hours")
        .setDescription("Berechnungsstunden pro Tag ändern")
        .addNumberOption((o) => o.setName("stunden").setDescription("Stunden pro Tag").setMinValue(1).setMaxValue(24).setRequired(true))
    )
    .addSubcommand((sub) =>
      sub
        .setName("spawner-add")
        .setDescription("Spawner-Art hinzufügen")
        .addStringOption((o) => o.setName("name").setDescription("Spawner-Name").setRequired(true))
    )
    .addSubcommand((sub) =>
      sub
        .setName("spawner-remove")
        .setDescription("Spawner-Art entfernen")
        .addStringOption((o) => o.setName("name").setDescription("Spawner-Name").setRequired(true))
    )
    .addSubcommand((sub) => sub.setName("spawner-list").setDescription("Alle Spawner-Arten auflisten"))
    .addSubcommand((sub) =>
      sub
        .setName("umsatz")
        .setDescription("Umsatz pro Spawner pro Stunde setzen")
        .addStringOption((o) => o.setName("name").setDescription("Spawner-Name").setRequired(true))
        .addNumberOption((o) => o.setName("betrag").setDescription("Umsatz pro Stunde").setMinValue(0).setRequired(true))
    )
    .addSubcommand((sub) => sub.setName("show").setDescription("Aktuelle Konfiguration anzeigen"))
    .addSubcommand((sub) =>
      sub
        .setName("historie")
        .setDescription("Historie geschlossener AFK-Tickets")
        .addIntegerOption((o) => o.setName("anzahl").setDescription("Max. Einträge (Standard 10)").setMinValue(1).setMaxValue(25).setRequired(false))
    )
    .toJSON()
];

export function handleSetupCommand(interaction) {
  return _guardedCommand(interaction, "setup-spawner-afk-panel", async () => {
    const channel = interaction.options.getChannel("kanal", true);

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    const existingMessageId = getSetting("panel_message_id", null);
    const existingChannelId = getSetting("panel_channel_id", null);

    if (existingMessageId && existingChannelId === channel.id) {
      const ok = await updatePanel(interaction.client);
      if (ok) {
        await interaction.editReply({ content: `Panel im Kanal <#${channel.id}> wurde aktualisiert.` });
        return;
      }
    }

    const message = await channel.send(getPanelMessagePayload());
    setPanelMessageId(message.id, channel.id);
    await interaction.editReply({ content: `AFK-Panel gepostet in <#${channel.id}>. Künftige Änderungen editieren dieses Panel automatisch.` });
  });
}

export function handleConfigCommand(interaction) {
  return _guardedCommand(interaction, "afk-config", async () => {
    const sub = interaction.options.getSubcommand();

    switch (sub) {
      case "split":
        return _subSplit(interaction);
      case "hours":
        return _subHours(interaction);
      case "spawner-add":
        return _subSpawnerAdd(interaction);
      case "spawner-remove":
        return _subSpawnerRemove(interaction);
      case "spawner-list":
        return _subSpawnerList(interaction);
      case "umsatz":
        return _subRevenue(interaction);
      case "show":
        return _subShow(interaction);
      case "historie":
        return _subHistory(interaction);
      default:
        await interaction.reply({ content: "Unbekannter Subcommand.", flags: MessageFlags.Ephemeral });
    }
  });
}

async function _subSplit(interaction) {
  const customer = interaction.options.getInteger("kunde", true);
  const team = interaction.options.getInteger("team", true);
  if (customer + team !== 100) {
    await interaction.reply({ content: `Split muss zusammen 100 % ergeben (aktuell: ${customer + team} %).`, flags: MessageFlags.Ephemeral });
    return;
  }
  setSplit(customer, team);
  await interaction.reply({ content: `Gewinnsplit gesetzt: Kunde **${customer} %** · Team **${team} %**.`, flags: MessageFlags.Ephemeral });
  await updatePanel(interaction.client);
}

async function _subHours(interaction) {
  const hours = interaction.options.getNumber("stunden", true);
  setHoursPerDay(hours);
  await interaction.reply({ content: `Berechnungsgrundlage gesetzt: **${hours} Stunden pro Tag**.`, flags: MessageFlags.Ephemeral });
  await updatePanel(interaction.client);
}

async function _subSpawnerAdd(interaction) {
  const name = interaction.options.getString("name", true).trim();
  if (getSpawner(name)) {
    await interaction.reply({ content: `Spawner **${name}** existiert bereits. Nutze \`/afk-config umsatz\`, um den Umsatz zu ändern.`, flags: MessageFlags.Ephemeral });
    return;
  }
  upsertSpawner(name, 0);
  await interaction.reply({ content: `Spawner **${name}** hinzugefügt (Umsatz aktuell 0 $/h). Setze den Umsatz mit \`/afk-config umsatz\`.`, flags: MessageFlags.Ephemeral });
  await updatePanel(interaction.client);
}

async function _subSpawnerRemove(interaction) {
  const name = interaction.options.getString("name", true).trim();
  const removed = removeSpawner(name);
  if (!removed) {
    await interaction.reply({ content: `Spawner **${name}** wurde nicht gefunden.`, flags: MessageFlags.Ephemeral });
    return;
  }
  await interaction.reply({ content: `Spawner **${name}** entfernt.`, flags: MessageFlags.Ephemeral });
  await updatePanel(interaction.client);
}

async function _subSpawnerList(interaction) {
  const spawners = listSpawners();
  if (spawners.length === 0) {
    await interaction.reply({ content: "Keine Spawner-Arten hinterlegt.", flags: MessageFlags.Ephemeral });
    return;
  }
  const lines = spawners.map((s) => `- **${s.name}** — ${formatMoney(s.revenuePerHour)}/h`).join("\n");
  await interaction.reply({ content: `**Hinterlegte Spawner-Arten:**\n${lines}`, flags: MessageFlags.Ephemeral });
}

async function _subRevenue(interaction) {
  const name = interaction.options.getString("name", true).trim();
  const betrag = interaction.options.getNumber("betrag", true);
  upsertSpawner(name, betrag);
  await interaction.reply({ content: `Umsatz für **${name}** gesetzt: **${formatMoney(betrag)} pro Stunde**.`, flags: MessageFlags.Ephemeral });
  await updatePanel(interaction.client);
}

async function _subShow(interaction) {
  const split = getSplit();
  const hours = getHoursPerDay();
  const spawners = listSpawners();
  const panelId = getSetting("panel_message_id", null);
  const panelChannel = getSetting("panel_channel_id", null);
  const spawnerLines =
    spawners.length === 0
      ? "> Keine hinterlegt"
      : spawners.map((s) => `> **${s.name}** — ${formatMoney(s.revenuePerHour)}/h`).join("\n");

  const container = new ContainerBuilder();
  container.addTextDisplayComponents(
    new TextDisplayBuilder().setContent(
      "## Aktuelle AFK-Konfiguration\n" +
      `**Gewinnsplit:** Kunde ${split.customer} % · Team ${split.team} %\n` +
      `**Berechnungsgrundlage:** ${hours} Stunden/Tag\n` +
      `**Panel:** ${panelId && panelChannel ? `<#${panelChannel}> (\`${panelId}\`)` : "noch nicht eingerichtet"}\n\n` +
      `**Spawner-Arten:**\n${spawnerLines}\n\n` +
      `**Team-Rollen:** ${TEAM_ROLE_IDS.map((id) => `<@&${id}>`).join(", ") || "nicht konfiguriert"}`
    )
  );
  await interaction.reply({ flags: MessageFlags.Ephemeral | MessageFlags.IsComponentsV2, components: [container] });
}

async function _subHistory(interaction) {
  const limit = interaction.options.getInteger("anzahl", false) ?? 10;
  const history = getHistory(limit);
  if (history.length === 0) {
    await interaction.reply({ content: "Noch keine geschlossenen AFK-Tickets in der Historie.", flags: MessageFlags.Ephemeral });
    return;
  }

  const lines = history
    .map((t) => {
      const claimedBy = t.claimed_by ? `<@${t.claimed_by}>` : "–";
      const claimedAt = t.claimed_at ? new Date(t.claimed_at).toLocaleString("de-DE") : "–";
      const closedAt = new Date(t.closed_at).toLocaleString("de-DE");
      return (
        `### ${t.spawner_name} · ${t.amount}x · <@${t.customer_id}>\n` +
        `> Ingame: \`${t.ingame_name}\`\n` +
        `> Claim von: ${claimedBy} (${claimedAt})\n` +
        `> Closed von: <@${t.closed_by}> (${closedAt})\n` +
        `> Grund: ${t.close_reason}\n` +
        `> Split: ${getSplitForTicket(t)} · Kunde ${formatMoney(t.customer_share)}/h · Team ${formatMoney(t.team_share)}/h\n` +
        `> Erstellt: ${new Date(t.created_at).toLocaleString("de-DE")}`
      );
    })
    .join("\n\n");

  const container = new ContainerBuilder();
  container.addTextDisplayComponents(new TextDisplayBuilder().setContent(`## AFK-Ticket-Historie\n${lines}`));
  await interaction.reply({ flags: MessageFlags.Ephemeral | MessageFlags.IsComponentsV2, components: [container] });
}

function getSplitForTicket(ticket) {
  const total = ticket.customer_share + ticket.team_share;
  if (total <= 0) return "unbekannt";
  const customerPct = Math.round((ticket.customer_share / total) * 100);
  return `Kunde ${customerPct} % · Team ${100 - customerPct} %`;
}

async function _guardedCommand(interaction, label, fn) {
  try {
    if (!isTeamMember(interaction.member)) {
      await interaction.reply({ content: "Du hast keine Berechtigung für diesen Befehl.", flags: MessageFlags.Ephemeral });
      return;
    }
    await fn();
  } catch (error) {
    await handleInteractionError(interaction, error, label);
  }
}

export function handleCommand(interaction) {
  switch (interaction.commandName) {
    case SETUP_COMMAND:
      return handleSetupCommand(interaction);
    case CONFIG_COMMAND:
      return handleConfigCommand(interaction);
    default:
      return Promise.resolve();
  }
}
