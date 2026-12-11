require('dotenv').config();

const {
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
} = require('discord.js');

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

const SPAWNER_PANEL = [];

client.on(Events.InteractionCreate, async (interaction) => {
    try {

        if (
            interaction.isChatInputCommand() &&
            interaction.commandName === 'setup-spawner-afk-service-panel'
        ) {
            if (!interaction.member.roles.cache.has(TRADE_LEADER_ROLE_ID)) {
                return interaction.reply({
                    content: '❌ Du hast keine Berechtigung dafür!',
                    ephemeral: true
                });
            }
            
            const setupSapwnerAFKServicePanelContainer = new ContainerBuilder()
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
                        'Wenn du deine Spawne sicher afkn lassen willst dann klicke auf den `💤 Spawner AFKn` button unten\n' +
                        'Diese Spawner arten afkn wir für dich:\n' +
                        SPAWNER_PANEL.map(spawner => `> \`${spawner.emoji} ${spawner.name}\``).join('\n')
                    )
                )
                .addSeparatorComponents(
                    new SeparatorBuilder().setDivider(true)
                )
                .addTextDisplayComponents(
                    new TextDisplayBuilder().setContent(
                        'Wie es funktionirt:\n' +
                        ''
                    )
                );

            const setupSapwnerAFKServiceButton = new ActionRowBuilder()
                .addComponents(
                    new ButtonBuilder()
                        .setCustomId('afk_service_start')
                        .setLabel('Spawner AFKn')
                        .setEmoji('💤')
                        .setStyle(ButtonStyle.Secondary)
                );

            await interaction.reply({
                components: [
                    setupSapwnerAFKServicePanelContainer,
                    setupSapwnerAFKServiceButton
                ],
                flags: MessageFlags.IsComponentsV2 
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
                    ephemeral: true
                });
            }

            const emoji = interaction.options.getString('emoji');
            const name = interaction.options.getString('name');

            SPAWNER_PANEL.push({
                emoji: emoji,
                name: name
            });

            return interaction.reply({
                content: `✅ ${emoji} **${name}** wurde zu den Spawnern hinzugefügt!`,
                flags: MessageFlags.Ephemeral
            });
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

            const name = interaction.options.getString('name');

            const spawnerIndex = SPAWNER_PANEL.findIndex(
                spawner => spawner.name.toLowerCase() === name.toLowerCase()
            );

            if (spawnerIndex === -1) {
                return interaction.reply({
                    content: `❌ Der Spawner **${name}** wurde nicht gefunden!`,
                    flags: MessageFlags.Ephemeral
                });
            }

            const removedSpawner = SPAWNER_PANEL.splice(spawnerIndex, 1)[0];

            return interaction.reply({
                content: `✅ ${removedSpawner.emoji} **${removedSpawner.name}** wurde erfolgreich entfernt!`,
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