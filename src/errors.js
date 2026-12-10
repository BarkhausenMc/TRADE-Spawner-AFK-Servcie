export async function safeReply(interaction, payload) {
  try {
    if (interaction.deferred || interaction.replied) {
      await interaction.followUp(payload);
    } else {
      await interaction.reply(payload);
    }
  } catch (error) {
    console.error("[spawner-afk] reply failed:", error);
  }
}

export async function safeDefer(interaction, options = {}) {
  try {
    if (!interaction.deferred && !interaction.replied) {
      await interaction.deferReply(options);
    }
  } catch (error) {
    console.error("[spawner-afk] defer failed:", error);
  }
}

export async function handleInteractionError(interaction, error, contextLabel) {
  console.error(`[spawner-afk] error in ${contextLabel}:`, error);
  await safeReply(interaction, {
    content: "Es ist ein unerwarteter Fehler aufgetreten. Bitte versuche es erneut.",
    flags: 64
  });
}

export async function guarded(label, fn) {
  try {
    await fn();
  } catch (error) {
    console.error(`[spawner-afk] error in ${label}:`, error);
  }
}
