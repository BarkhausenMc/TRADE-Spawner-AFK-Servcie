import { MessageFlags } from "discord.js";
import { getSplit, getHoursPerDay, listSpawners, getPanelChannelId, getPanelMessageId } from "./db.js";
import { calculateEarnings, formatMoney } from "./context.js";

export const AFK_TICKET_BUTTON_ID = "spawner_afk_open_ticket";

function textDisplay(content) {
  return { type: 10, content };
}

function separator() {
  return { type: 14 };
}

function sectionWithButton(content, button) {
  return { type: 9, components: [textDisplay(content)], accessory: button };
}

function primaryButton(customId, label, emojiName) {
  return { type: 2, style: 1, label, custom_id: customId, emoji: { name: emojiName } };
}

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

  return {
    type: 17,
    components: [
      textDisplay(
        "## Spawner-AFK-Service\nDu hast Spawner, aber keine Zeit, sie abzubauen? Unser Team bedient deine Spawner rund um die Uhr und du erhältst deinen Anteil, ohne selbst online sein zu müssen."
      ),
      separator(),
      textDisplay(
        `**Gewinnsplit**\n> Kunde: **${split.customer} %** · Team: **${split.team} %**\n\n` +
          `**Berechnungsgrundlage**\n> ${hoursPerDay} Stunden pro Tag`
      ),
      separator(),
      textDisplay(`### Verdienst pro Spawner\n${buildSpawnerLines(spawners, split, hoursPerDay)}`),
      separator(),
      sectionWithButton(
        "**AFK-Ticket eröffnen**\nKlicke auf den Button, gib deinen Ingame-Namen, die Spawner-Art und die Anzahl an – wir kümmern uns um den Rest.",
        primaryButton(AFK_TICKET_BUTTON_ID, "AFK-Ticket öffnen", "🛏️")
      )
    ]
  };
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
