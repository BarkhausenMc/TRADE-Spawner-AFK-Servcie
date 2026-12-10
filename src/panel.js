import {
  ContainerBuilder,
  TextDisplayBuilder,
  SeparatorBuilder,
  SectionBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  MessageFlags
} from "discord.js";
import { getSplit, getHoursPerDay, listSpawners, getPanelChannelId, getPanelMessageId } from "./db.js";
import { calculateEarnings, formatMoney } from "./context.js";

export const AFK_TICKET_BUTTON_ID = "spawner_afk_open_ticket";

function buildSpawnerLines(spawners, split, hoursPerDay) {
  if (spawners.length === 0) {
    return "-# Aktuell sind keine Spawner-Arten hinterlegt.";
  }
  return spawners
    .map((s) => {
      const e = calculateEarnings(s.revenuePerHour, split, hoursPerDay);
      return (
        `**${s.name}** — Umsatz: ${formatMoney(e.revenueHour)}/h · ${formatMoney(e.revenueDay)}/Tag\n` +
        `> Kunde: ${formatMoney(e.customerHour)}/h · ${formatMoney(e.customerDay)}/Tag` +
        ` | Team: ${formatMoney(e.teamHour)}/h · ${formatMoney(e.teamDay)}/Tag`
      );
    })
    .join("\n");
}

export function buildPanelComponents() {
  const split = getSplit();
  const hoursPerDay = getHoursPerDay();
  const spawners = listSpawners();

  const container = new ContainerBuilder();

  container.addTextDisplayComponents(
    new TextDisplayBuilder().setContent("## Spawner-AFK-Service\nDu hast Spawner, aber keine Zeit, sie abzubauen? Unser Team bedient deine Spawner rund um die Uhr und du erhältst deinen Anteil, ohne selbst online sein zu müssen.")
  );

  container.addSeparatorComponents(new SeparatorBuilder());

  container.addTextDisplayComponents(
    new TextDisplayBuilder().setContent(
      `**Gewinnsplit**\n> Kunde: **${split.customer} %** · Team: **${split.team} %**\n\n` +
      `**Berechnungsgrundlage**\n> ${hoursPerDay} Stunden pro Tag`
    )
  );

  container.addSeparatorComponents(new SeparatorBuilder());

  container.addTextDisplayComponents(
    new TextDisplayBuilder().setContent(`### Verdienst pro Spawner\n${buildSpawnerLines(spawners, split, hoursPerDay)}`)
  );

  container.addSeparatorComponents(new SeparatorBuilder());

  container.addSectionComponents(
    new SectionBuilder()
      .addTextDisplayComponents(
        new TextDisplayBuilder().setContent(
          "**AFK-Ticket eröffnen**\nKlicke auf den Button, gib deinen Ingame-Namen, die Spawner-Art und die Anzahl an – wir kümmern uns um den Rest."
        )
      )
      .setPrimaryAccessoryComponent(
        new ActionRowBuilder().addComponents(
          new ButtonBuilder().setCustomId(AFK_TICKET_BUTTON_ID).setLabel("AFK-Ticket öffnen").setStyle(ButtonStyle.Primary).setEmoji("🛏️")
        )
      )
  );

  return container;
}

export function getPanelMessagePayload() {
  return {
    flags: MessageFlags.IsComponentsV2,
    components: [buildPanelComponents()]
  };
}

export async function updatePanel(client) {
  const channelId = getPanelChannelId();
  const messageId = getPanelMessageId();
  if (!channelId || !messageId) return false;

  try {
    const channel = await client.channels.fetch(channelId);
    if (!channel) return false;
    const message = await channel.messages.fetch(messageId);
    await message.edit(getPanelMessagePayload());
    return true;
  } catch (error) {
    console.error("[spawner-afk] panel update failed:", error);
    return false;
  }
}
