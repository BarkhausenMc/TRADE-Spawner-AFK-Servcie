import {
  ModalBuilder,
  LabelBuilder,
  TextInputBuilder,
  TextInputStyle,
  StringSelectMenuBuilder,
  ContainerBuilder,
  TextDisplayBuilder,
  SeparatorBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  MessageFlags
} from "discord.js";
import {
  listSpawners,
  getSpawner,
  getHoursPerDay,
  getSplit,
  createTicket,
  getOpenTicketByCustomerAndSpawner,
  getTicketByThreadId,
  claimTicket,
  closeTicket
} from "./db.js";
import { TEAM_ROLE_IDS, isTeamMember, formatMoney } from "./context.js";
import { handleInteractionError } from "./errors.js";

export const OPEN_TICKET_BUTTON_ID = "spawner_afk_open_ticket";
export const TICKET_MODAL_ID = "spawner_afk_ticket_modal";
export const CLAIM_BUTTON_ID = "spawner_afk_claim";
export const CLOSE_BUTTON_ID = "spawner_afk_close";
export const CLOSE_MODAL_ID = "spawner_afk_close_modal";
export const TICKET_SELECT_ID = "spawner_afk_spawner_select";
export const INGAME_NAME_INPUT_ID = "spawner_afk_ingame_name";
export const AMOUNT_INPUT_ID = "spawner_afk_amount";
export const CLOSE_REASON_INPUT_ID = "spawner_afk_close_reason";

export async function handleOpenTicketButton(interaction) {
  try {
    const spawners = listSpawners();
    if (spawners.length === 0) {
      await interaction.reply({ content: "Aktuell sind keine Spawner-Arten hinterlegt. Bitte kontaktiere das Team.", flags: MessageFlags.Ephemeral });
      return;
    }

    const modal = new ModalBuilder().setCustomId(TICKET_MODAL_ID).setTitle("AFK-Ticket eröffnen");

    modal.addLabelComponents(
      new LabelBuilder()
        .setLabel("Ingame-Name")
        .setTextInputComponent(
          new TextInputBuilder()
            .setCustomId(INGAME_NAME_INPUT_ID)
            .setStyle(TextInputStyle.Short)
            .setMinLength(2)
            .setMaxLength(32)
            .setPlaceholder("Dein Minecraft-Name")
            .setRequired(true)
        )
    );

    modal.addLabelComponents(
      new LabelBuilder()
        .setLabel("Anzahl")
        .setTextInputComponent(
          new TextInputBuilder()
            .setCustomId(AMOUNT_INPUT_ID)
            .setStyle(TextInputStyle.Short)
            .setMinLength(1)
            .setMaxLength(4)
            .setPlaceholder("z. B. 3")
            .setRequired(true)
        )
    );

    const select = new StringSelectMenuBuilder()
      .setCustomId(TICKET_SELECT_ID)
      .setPlaceholder("Spawner-Art auswählen")
      .setRequired(true)
      .addOptions(
        spawners.map((s) => ({
          label: s.name,
          description: `Umsatz: ${formatMoney(s.revenuePerHour)} pro Stunde`,
          value: s.name
        }))
      );

    modal.addLabelComponents(
      new LabelBuilder().setLabel("Spawner-Art").setStringSelectMenuComponent(select)
    );

    await interaction.showModal(modal);
  } catch (error) {
    await handleInteractionError(interaction, error, "handleOpenTicketButton");
  }
}

function buildTicketContainer(ticket) {
  const claimed = ticket.status === "claimed";
  const hoursPerDay = getHoursPerDay();

  const statusLine = claimed
    ? `📌 **Geclaimt** von <@${ticket.claimed_by}>`
    : "🔓 **Offen** – wartet auf ein Team-Mitglied";

  const container = new ContainerBuilder();

  container.addTextDisplayComponents(
    new TextDisplayBuilder().setContent(`## AFK-Ticket — ${ticket.spawner_name}\n${statusLine}`)
  );

  container.addSeparatorComponents(new SeparatorBuilder());

  container.addTextDisplayComponents(
    new TextDisplayBuilder().setContent(
      `**Kunde:** <@${ticket.customer_id}> (\`${ticket.customer_id}\`)\n` +
      `**Ingame-Name:** \`${ticket.ingame_name}\`\n` +
      `**Spawner-Art:** ${ticket.spawner_name} · **Anzahl:** ${ticket.amount}\n\n` +
      `**Angewandter Split:** ${getSplitForTicket(ticket)}\n\n` +
      `**Verdienst pro Stunde**\n> Kunde: ${formatMoney(ticket.customer_share)} · Team: ${formatMoney(ticket.team_share)}\n\n` +
      `**Verdienst pro Tag**\n> Kunde: ${formatMoney(ticket.customer_share * hoursPerDay)} · Team: ${formatMoney(ticket.team_share * hoursPerDay)}`
    )
  );

  container.addSeparatorComponents(new SeparatorBuilder());

  container.addActionRowComponents(
    new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(CLAIM_BUTTON_ID).setLabel("Claimen").setStyle(ButtonStyle.Success).setEmoji("✅"),
      new ButtonBuilder().setCustomId(CLOSE_BUTTON_ID).setLabel("Schließen").setStyle(ButtonStyle.Danger).setEmoji("🔒")
    )
  );

  return container;
}

function getSplitForTicket(ticket) {
  const total = ticket.customer_share + ticket.team_share;
  if (total <= 0) return "unbekannt";
  const customerPct = Math.round((ticket.customer_share / total) * 100);
  const teamPct = 100 - customerPct;
  return `Kunde ${customerPct} % · Team ${teamPct} %`;
}

export async function handleTicketModalSubmit(interaction) {
  try {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    const ingameName = interaction.fields.getTextInputValue(INGAME_NAME_INPUT_ID).trim();
    const amountRaw = interaction.fields.getTextInputValue(AMOUNT_INPUT_ID).trim();
    const selected = interaction.fields.getSelectMenuValues(TICKET_SELECT_ID)[0];

    const amount = Number.parseInt(amountRaw, 10);
    if (!selected) {
      await interaction.editReply({ content: "Bitte wähle eine Spawner-Art aus." });
      return;
    }
    if (!Number.isInteger(amount) || amount <= 0) {
      await interaction.editReply({ content: "Die Anzahl muss eine positive ganze Zahl sein." });
      return;
    }

    const spawner = getSpawner(selected);
    if (!spawner) {
      await interaction.editReply({ content: "Diese Spawner-Art existiert nicht mehr. Bitte wähle eine andere." });
      return;
    }

    const existing = getOpenTicketByCustomerAndSpawner(interaction.user.id, spawner.name);
    if (existing) {
      await interaction.editReply({
        content: `Du hast bereits ein offenes AFK-Ticket für **${spawner.name}** (<#${existing.thread_id}>). Pro Spawner-Art ist nur ein Ticket möglich.`
      });
      return;
    }

    const ticketChannelId = process.env.TICKET_CHANNEL_ID;
    const channel = await interaction.client.channels.fetch(ticketChannelId);
    if (!channel || typeof channel.threads.create !== "function") {
      await interaction.editReply({ content: "Der Ticket-Kanal ist nicht erreichbar. Bitte kontaktiere das Team." });
      return;
    }

    const thread = await channel.threads.create({
      name: `AFK · ${ingameName} · ${spawner.name}`,
      autoArchiveDuration: 1440,
      type: 12,
      invitable: false,
      reason: `AFK-Ticket von ${interaction.user.tag} für ${amount}x ${spawner.name}`
    });

    const split = getSplit();
    const totalHour = spawner.revenuePerHour * amount;
    const customerHour = (totalHour * split.customer) / 100;
    const teamHour = (totalHour * split.team) / 100;

    const ticket = createTicket({
      customerId: interaction.user.id,
      ingameName,
      spawnerName: spawner.name,
      amount,
      customerShare: customerHour,
      teamShare: teamHour,
      threadId: thread.id
    });

    try {
      await thread.members.add(interaction.user.id);
    } catch (error) {
      console.error("[spawner-afk] could not add customer to thread:", error);
    }

    await addTeamMembers(thread);

    await thread.send({
      flags: MessageFlags.IsComponentsV2,
      components: [buildTicketContainer(ticket)],
      content: `<@${interaction.user.id}>`
    });

    await interaction.editReply({ content: `Dein AFK-Ticket wurde erstellt: <#${thread.id}>` });
  } catch (error) {
    await handleInteractionError(interaction, error, "handleTicketModalSubmit");
  }
}

async function addTeamMembers(thread) {
  try {
    const guild = thread.guild;
    const members = await guild.members.fetch();
    const teamMembers = members.filter((member) => member.roles.cache.some((role) => TEAM_ROLE_IDS.includes(role.id)));
    for (const [, member] of teamMembers) {
      try {
        await thread.members.add(member.id);
      } catch (error) {
        console.error(`[spawner-afk] could not add team member ${member.id}:`, error);
      }
    }
  } catch (error) {
    console.error("[spawner-afk] could not fetch team members:", error);
  }
}

export async function handleClaimButton(interaction) {
  try {
    if (!isTeamMember(interaction.member)) {
      await interaction.reply({ content: "Nur Team-Mitglieder können Tickets claimen.", flags: MessageFlags.Ephemeral });
      return;
    }

    const thread = interaction.channel;
    const ticket = getTicketByThreadId(thread.id);
    if (!ticket || ticket.status !== "open") {
      await interaction.reply({ content: "Dieses Ticket ist bereits geclaimt oder geschlossen.", flags: MessageFlags.Ephemeral });
      return;
    }

    const updated = claimTicket(thread.id, interaction.user.id);
    await interaction.message.edit({
      flags: MessageFlags.IsComponentsV2,
      components: [buildTicketContainer(updated)]
    });
    await interaction.reply({ content: `Du hast dieses Ticket geclaimt. <@${ticket.customer_id}>`, flags: MessageFlags.Ephemeral });
  } catch (error) {
    await handleInteractionError(interaction, error, "handleClaimButton");
  }
}

export async function handleCloseButton(interaction) {
  try {
    if (!isTeamMember(interaction.member)) {
      await interaction.reply({ content: "Nur Team-Mitglieder können Tickets schließen.", flags: MessageFlags.Ephemeral });
      return;
    }

    const ticket = getTicketByThreadId(interaction.channel.id);
    if (!ticket || ticket.status === "closed") {
      await interaction.reply({ content: "Dieses Ticket ist bereits geschlossen.", flags: MessageFlags.Ephemeral });
      return;
    }

    const modal = new ModalBuilder().setCustomId(CLOSE_MODAL_ID).setTitle("Ticket schließen");
    modal.addLabelComponents(
      new LabelBuilder()
        .setLabel("Grund")
        .setTextInputComponent(
          new TextInputBuilder()
            .setCustomId(CLOSE_REASON_INPUT_ID)
            .setStyle(TextInputStyle.Paragraph)
            .setMinLength(3)
            .setMaxLength(300)
            .setPlaceholder("Warum wird das Ticket geschlossen?")
            .setRequired(true)
        )
    );
    await interaction.showModal(modal);
  } catch (error) {
    await handleInteractionError(interaction, error, "handleCloseButton");
  }
}

export async function handleCloseModalSubmit(interaction) {
  try {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    const thread = interaction.channel;
    const ticket = getTicketByThreadId(thread.id);
    if (!ticket || ticket.status === "closed") {
      await interaction.editReply({ content: "Dieses Ticket ist bereits geschlossen." });
      return;
    }

    const reason = interaction.fields.getTextInputValue(CLOSE_REASON_INPUT_ID).trim();
    closeTicket(thread.id, interaction.user.id, reason);

    await thread.send({
      content: `🔒 Ticket wurde von <@${interaction.user.id}> geschlossen.\n**Grund:** ${reason}\nDer Thread wird in wenigen Sekunden gelöscht. Der Vorgang wurde in der Historie dokumentiert.`
    });

    await interaction.editReply({ content: "Ticket geschlossen. Der Thread wird gelöscht." });

    setTimeout(() => {
      thread.delete().catch((error) => console.error("[spawner-afk] thread delete failed:", error));
    }, 5000);
  } catch (error) {
    await handleInteractionError(interaction, error, "handleCloseModalSubmit");
  }
}

export async function handleComponent(interaction) {
  if (interaction.isButton()) {
    switch (interaction.customId) {
      case OPEN_TICKET_BUTTON_ID:
        await handleOpenTicketButton(interaction);
        return;
      case CLAIM_BUTTON_ID:
        await handleClaimButton(interaction);
        return;
      case CLOSE_BUTTON_ID:
        await handleCloseButton(interaction);
        return;
    }
  }

  if (interaction.isModalSubmit()) {
    switch (interaction.customId) {
      case TICKET_MODAL_ID:
        await handleTicketModalSubmit(interaction);
        return;
      case CLOSE_MODAL_ID:
        await handleCloseModalSubmit(interaction);
        return;
    }
  }
}
