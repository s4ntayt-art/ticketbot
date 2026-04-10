/**
 * ╔══════════════════════════════════════════════════════╗
 * ║           FULL TICKET BOT — index.js                ║
 * ╚══════════════════════════════════════════════════════╝
 */

require('dotenv').config();
const fs = require('fs');
const path = require('path');
const {
  Client, GatewayIntentBits, Partials, EmbedBuilder,
  ActionRowBuilder, StringSelectMenuBuilder, ButtonBuilder, ButtonStyle,
  ModalBuilder, TextInputBuilder, TextInputStyle,
  ChannelType, PermissionFlagsBits, AttachmentBuilder,
  ComponentType,
} = require('discord.js');

const config = require('./config');
const store = require('./data/store');
const { generateTranscript } = require('./utils/transcript');

// ─── Client setup ────────────────────────────────────────────────────────────
const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
    GatewayIntentBits.GuildMembers,
    GatewayIntentBits.DirectMessages,
  ],
  partials: [Partials.Channel, Partials.Message],
});

// ─── Helpers ─────────────────────────────────────────────────────────────────
function isAuthorized(userId) {
  return config.ALLOWED_USERS.includes(userId);
}

function isStaff(member) {
  if (!member) return false;
  return (
    member.roles.cache.has(config.ROLES.OWNER) ||
    member.roles.cache.has(config.ROLES.ADMIN) ||
    member.roles.cache.has(config.ROLES.STAFF)
  );
}

function ticketEmbed(title, description, extra = {}) {
  const embed = new EmbedBuilder()
    .setColor(config.EMBED_COLOR)
    .setTitle(title)
    .setDescription(description);
  if (extra.footer) embed.setFooter({ text: extra.footer });
  if (extra.fields) embed.addFields(extra.fields);
  if (extra.thumbnail) embed.setThumbnail(extra.thumbnail);
  if (extra.image) embed.setImage(extra.image);
  return embed;
}

async function fetchAllMessages(channel) {
  const messages = [];
  let lastId;
  while (true) {
    const options = { limit: 100 };
    if (lastId) options.before = lastId;
    const batch = await channel.messages.fetch(options);
    if (batch.size === 0) break;
    messages.unshift(...batch.values());
    lastId = batch.last().id;
    if (batch.size < 100) break;
  }
  return messages.sort((a, b) => a.createdTimestamp - b.createdTimestamp);
}

async function sendTranscript(channel, ticketData, closedBy) {
  const messages = await fetchAllMessages(channel);
  ticketData.closedBy = closedBy.tag || closedBy.username;
  ticketData.closedAt = new Date().toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' });
  const html = generateTranscript(channel, messages, ticketData);
  const tmpPath = path.join(__dirname, `transcript-${ticketData.number}.html`);
  fs.writeFileSync(tmpPath, html);
  const attachment = new AttachmentBuilder(tmpPath, { name: `transcript-ticket-${ticketData.number}.html` });
  return { attachment, tmpPath };
}

async function dmUser(guild, userId, embed, attachment) {
  try {
    const user = await client.users.fetch(userId);
    const options = { embeds: [embed] };
    if (attachment) options.files = [attachment];
    await user.send(options);
  } catch {
    // DMs disabled — silently ignore
  }
}

async function setTicketPermissions(channel, userId) {
  await channel.permissionOverwrites.create(userId, {
    SendMessages: true,
    ReadMessageHistory: true,
    AttachFiles: true,
    AddReactions: true,
    UseExternalEmojis: true,
    MentionEveryone: false,
    ViewChannel: true,
  });
}

// ─── READY ───────────────────────────────────────────────────────────────────
client.once('ready', () => {
  console.log(`✅ Logged in as ${client.user.tag}`);
  startInactivityChecker();
});

// ─── MESSAGE CREATE ───────────────────────────────────────────────────────────
client.on('messageCreate', async (message) => {
  if (message.author.bot) return;

  // Update last message time on ticket channels
  const ticket = store.getTicketByChannel(message.channel.id);
  if (ticket && ticket.status === 'open') {
    store.updateTicketLastMessage(message.channel.id);
  }

  // ── $ticket ──────────────────────────────────────────────────────────────
  if (message.content.trim() === '$ticket') {
    if (!isAuthorized(message.author.id)) return;

    const msgConfig = JSON.parse(fs.readFileSync(path.join(__dirname, 'messages/ticket.json'), 'utf8'));

    const embed = new EmbedBuilder()
      .setColor(parseInt(msgConfig.color.replace('#', ''), 16) || config.EMBED_COLOR)
      .setTitle(msgConfig.title)
      .setDescription(msgConfig.description);
    if (msgConfig.footer) embed.setFooter({ text: msgConfig.footer });
    if (msgConfig.thumbnail) embed.setThumbnail(msgConfig.thumbnail);
    if (msgConfig.image) embed.setImage(msgConfig.image);

    const row = new ActionRowBuilder().addComponents(
      new StringSelectMenuBuilder()
        .setCustomId('ticket_type_select')
        .setPlaceholder('📂 Select a support category...')
        .addOptions([
          { label: 'Purchase', value: 'purchase', emoji: '🛒', description: 'Purchase a product or service' },
          { label: 'Report', value: 'report', emoji: '🚨', description: 'Report a user or staff member' },
          { label: 'Issue', value: 'issue', emoji: '⚠️', description: 'Report a bug or technical issue' },
        ])
    );

    await message.channel.send({ embeds: [embed], components: [row] });
    return;
  }

  // ── $done ────────────────────────────────────────────────────────────────
  if (message.content.trim() === '$done') {
    if (!isStaff(message.member)) {
      return message.reply({ content: '❌ You do not have permission to use this command.', ephemeral: true });
    }

    const t = store.getTicketByChannel(message.channel.id);
    if (!t) return message.reply('❌ This is not a ticket channel.');
    if (t.status !== 'open') return message.reply('❌ This ticket is already closed/done.');

    try {
      // Move channel to closed category and sync perms
      await message.channel.setParent(config.CATEGORIES.CLOSED, { lockPermissions: true });
      await message.channel.permissionOverwrites.delete(t.userId).catch(() => {});
      store.updateTicketStatus(message.channel.id, 'done');

      await message.channel.send({
        embeds: [ticketEmbed('🔒 Ticket Closed', `This ticket has been marked as **done** by ${message.author}.`)],
      });

      // Build transcript
      const { attachment, tmpPath } = await sendTranscript(message.channel, { ...t }, message.author);

      // DM user with close notification + transcript
      const closeEmbed = new EmbedBuilder()
        .setColor(config.EMBED_COLOR)
        .setTitle('🔒 Your Ticket Was Closed')
        .setDescription(
          `Your support ticket in **${message.guild.name}** has been closed by **${message.author.tag}**.\n` +
          `📅 \`${new Date().toLocaleString('en-US', { dateStyle: 'full', timeStyle: 'short' })}\``
        )
        .setFooter({ text: message.guild.name });

      await dmUser(message.guild, t.userId, closeEmbed, attachment);

      // Send transcript to channel too
      await message.channel.send({
        embeds: [ticketEmbed('📄 Transcript', 'Here is the full transcript for this ticket:')],
        files: [attachment],
      });

      // Ask for rating via DM
      setTimeout(() => sendRatingRequest(message.guild, t.userId, t.number, message.author.tag), 3000);

      // Cleanup tmp file
      setTimeout(() => { try { fs.unlinkSync(tmpPath); } catch {} }, 10000);

    } catch (err) {
      console.error('$done error:', err);
      message.reply('❌ An error occurred while closing the ticket.');
    }
    return;
  }

  // ── $close ───────────────────────────────────────────────────────────────
  if (message.content.trim() === '$close') {
    if (!isStaff(message.member)) {
      return message.reply({ content: '❌ You do not have permission to use this command.' });
    }

    const t = store.getTicketByChannel(message.channel.id);
    if (!t) return message.reply('❌ This is not a ticket channel.');

    await message.channel.send({
      embeds: [ticketEmbed('🗑️ Deleting Ticket', 'This ticket will be permanently deleted in **5 seconds**...')],
    });

    store.deleteTicket(message.channel.id);

    setTimeout(async () => {
      try { await message.channel.delete('Ticket closed by ' + message.author.tag); } catch {}
    }, 5000);
    return;
  }
});

// ─── INTERACTION CREATE ───────────────────────────────────────────────────────
client.on('interactionCreate', async (interaction) => {

  // ── Ticket type select ───────────────────────────────────────────────────
  if (interaction.isStringSelectMenu() && interaction.customId === 'ticket_type_select') {
    const type = interaction.values[0];
    const userTickets = store.getUserTickets(interaction.user.id);
    if (userTickets.length >= config.MAX_TICKETS_PER_USER) {
      return interaction.reply({
        embeds: [ticketEmbed('❌ Ticket Limit Reached', `You already have **${userTickets.length}** open ticket(s). Max is **${config.MAX_TICKETS_PER_USER}**.`)],
        ephemeral: true,
      });
    }

    if (type === 'report') {
      const modal = new ModalBuilder()
        .setCustomId('modal_report')
        .setTitle('📋 Report Ticket Details');
      modal.addComponents(
        new ActionRowBuilder().addComponents(
          new TextInputBuilder().setCustomId('report_who').setLabel('Who are you Reporting?').setPlaceholder('Staff / Admin / User / Discord username').setStyle(TextInputStyle.Short).setRequired(true)
        ),
        new ActionRowBuilder().addComponents(
          new TextInputBuilder().setCustomId('report_reason').setLabel('Reason').setPlaceholder('Explain the reason for your report...').setStyle(TextInputStyle.Paragraph).setRequired(true)
        )
      );
      return interaction.showModal(modal);
    }

    if (type === 'issue') {
      const modal = new ModalBuilder()
        .setCustomId('modal_issue')
        .setTitle('⚠️ Issue Ticket Details');
      modal.addComponents(
        new ActionRowBuilder().addComponents(
          new TextInputBuilder().setCustomId('issue_type').setLabel('Which Related Issue are you Facing?').setPlaceholder('Minecraft / Discord / Games / Topup / Others').setStyle(TextInputStyle.Short).setRequired(true)
        ),
        new ActionRowBuilder().addComponents(
          new TextInputBuilder().setCustomId('issue_desc').setLabel('What is the Issue?').setPlaceholder('Describe the issue in detail...').setStyle(TextInputStyle.Paragraph).setRequired(true)
        )
      );
      return interaction.showModal(modal);
    }

    if (type === 'purchase') {
      const categories = store.getCategories();
      const catKeys = Object.keys(categories);
      if (catKeys.length === 0) {
        return interaction.reply({
          embeds: [ticketEmbed('❌ No Categories', 'No purchase categories have been set up yet. Please contact an admin.')],
          ephemeral: true,
        });
      }

      const row = new ActionRowBuilder().addComponents(
        new StringSelectMenuBuilder()
          .setCustomId('purchase_category_select')
          .setPlaceholder('📦 Which Category Are you Looking for?')
          .addOptions(catKeys.slice(0, 25).map(k => ({ label: categories[k].name, value: categories[k].name })))
      );

      return interaction.reply({
        embeds: [ticketEmbed('🛒 Purchase', 'Which Category Are you Looking for?')],
        components: [row],
        ephemeral: true,
      });
    }
  }

  // ── Purchase category → product select ───────────────────────────────────
  if (interaction.isStringSelectMenu() && interaction.customId === 'purchase_category_select') {
    const catName = interaction.values[0];
    const products = store.getProductsByCategory(catName);
    if (products.length === 0) {
      return interaction.update({
        embeds: [ticketEmbed('❌ No Products', `No products found in **${catName}**. Please contact an admin.`)],
        components: [],
      });
    }

    const row = new ActionRowBuilder().addComponents(
      new StringSelectMenuBuilder()
        .setCustomId(`purchase_product_select::${catName}`)
        .setPlaceholder('🎁 Choose which product You Need.')
        .addOptions(products.slice(0, 25).map(p => ({
          label: p.name,
          value: p.name,
          description: `Stock: ${p.stock}`,
        })))
    );

    return interaction.update({
      embeds: [ticketEmbed('🛒 Purchase', `Choose which product you need from **${catName}**:`)],
      components: [row],
    });
  }

  // ── Purchase product selected → create ticket ─────────────────────────────
  if (interaction.isStringSelectMenu() && interaction.customId.startsWith('purchase_product_select::')) {
    const catName = interaction.customId.split('::')[1];
    const productName = interaction.values[0];
    await interaction.deferUpdate();
    await createTicketChannel(interaction, 'Purchase', { category: catName, product: productName });
    return;
  }

  // ── Modal: Report ─────────────────────────────────────────────────────────
  if (interaction.isModalSubmit() && interaction.customId === 'modal_report') {
    const who = interaction.fields.getTextInputValue('report_who');
    const reason = interaction.fields.getTextInputValue('report_reason');
    await interaction.deferReply({ ephemeral: true });
    await createTicketChannel(interaction, 'Report', { reportedUser: who, reason });
    return;
  }

  // ── Modal: Issue ──────────────────────────────────────────────────────────
  if (interaction.isModalSubmit() && interaction.customId === 'modal_issue') {
    const issueType = interaction.fields.getTextInputValue('issue_type');
    const issueDesc = interaction.fields.getTextInputValue('issue_desc');
    await interaction.deferReply({ ephemeral: true });
    await createTicketChannel(interaction, 'Issue', { issueType, issueDesc });
    return;
  }

  // ── Rating buttons ────────────────────────────────────────────────────────
  if (interaction.isStringSelectMenu() && interaction.customId.startsWith('rating_select::')) {
    const parts = interaction.customId.split('::');
    const ticketNum = parts[1];
    const stars = interaction.values[0];

    const modal = new ModalBuilder()
      .setCustomId(`rating_message::${ticketNum}::${stars}`)
      .setTitle('💬 Leave a Review');
    modal.addComponents(
      new ActionRowBuilder().addComponents(
        new TextInputBuilder()
          .setCustomId('review_msg')
          .setLabel('Your review message (optional)')
          .setStyle(TextInputStyle.Paragraph)
          .setRequired(false)
          .setPlaceholder('Share your experience...')
      )
    );
    return interaction.showModal(modal);
  }

  if (interaction.isModalSubmit() && interaction.customId.startsWith('rating_message::')) {
    const parts = interaction.customId.split('::');
    const ticketNum = parts[1];
    const stars = parseInt(parts[2]);
    const reviewMsg = interaction.fields.getTextInputValue('review_msg') || 'No message provided.';

    await interaction.reply({ content: '✅ Thank you for your review!', ephemeral: true });

    // Submit to review channel
    try {
      const reviewChannel = await client.channels.fetch(config.REVIEW_CHANNEL);
      const starStr = '⭐'.repeat(stars) + '☆'.repeat(5 - stars);
      await reviewChannel.send({
        embeds: [
          new EmbedBuilder()
            .setColor(config.EMBED_COLOR)
            .setTitle('📝 New Ticket Review')
            .addFields(
              { name: 'Ticket', value: `#${ticketNum}`, inline: true },
              { name: 'Rating', value: starStr, inline: true },
              { name: 'User', value: `<@${interaction.user.id}>`, inline: true },
              { name: 'Review', value: reviewMsg }
            )
            .setTimestamp()
            .setFooter({ text: interaction.user.tag }),
        ],
      });
    } catch (err) {
      console.error('Rating submit error:', err);
    }
    return;
  }

  // ── Slash commands ────────────────────────────────────────────────────────
  if (!interaction.isChatInputCommand()) return;

  // /tcc
  if (interaction.commandName === 'tcc') {
    if (!isStaff(interaction.member)) return interaction.reply({ content: '❌ No permission.', ephemeral: true });
    const name = interaction.options.getString('name');
    const del = interaction.options.getString('delete');
    if (name) {
      store.addCategory(name);
      return interaction.reply({ embeds: [ticketEmbed('✅ Category Created', `Category **${name}** has been added.`)], ephemeral: true });
    }
    if (del) {
      store.deleteCategory(del);
      return interaction.reply({ embeds: [ticketEmbed('✅ Category Deleted', `Category **${del}** has been removed.`)], ephemeral: true });
    }
    return interaction.reply({ content: 'Usage: `/tcc name:<name>` or `/tcc delete:<name>`', ephemeral: true });
  }

  // /tcp
  if (interaction.commandName === 'tcp') {
    if (!isStaff(interaction.member)) return interaction.reply({ content: '❌ No permission.', ephemeral: true });
    const addName = interaction.options.getString('add');
    const removeName = interaction.options.getString('remove');
    const category = interaction.options.getString('category');
    const product = interaction.options.getString('product');
    const stockset = interaction.options.getInteger('stockset');
    const stock = interaction.options.getInteger('stock');

    if (addName) {
      // Need a category context — prompt for it or assume first category
      const cats = store.getCategories();
      const catKeys = Object.keys(cats);
      if (catKeys.length === 0) return interaction.reply({ content: '❌ Create a category first with `/tcc`.', ephemeral: true });
      // Use `category` option if provided, else reply with prompt
      const catName = category || catKeys[0];
      store.addProduct(catName, addName, stock || 0);
      return interaction.reply({ embeds: [ticketEmbed('✅ Product Added', `**${addName}** added to **${catName}** with stock **${stock || 0}**.`)], ephemeral: true });
    }
    if (removeName) {
      store.removeProduct(removeName);
      return interaction.reply({ embeds: [ticketEmbed('✅ Product Removed', `**${removeName}** has been removed.`)], ephemeral: true });
    }
    if (category && product && stockset !== null) {
      const ok = store.setStock(category, product, stockset);
      if (ok) return interaction.reply({ embeds: [ticketEmbed('✅ Stock Updated', `**${product}** in **${category}** stock set to **${stockset}**.`)], ephemeral: true });
      return interaction.reply({ content: '❌ Product not found.', ephemeral: true });
    }
    return interaction.reply({ content: 'Usage: `/tcp add:<name> stock:<amount>` or `/tcp remove:<name>` or `/tcp category:<cat> product:<prod> stockset:<n>`', ephemeral: true });
  }

  // /help
  if (interaction.commandName === 'help') {
    if (!isStaff(interaction.member)) return interaction.reply({ content: '❌ No permission.', ephemeral: true });
    const embed = new EmbedBuilder()
      .setColor(config.EMBED_COLOR)
      .setTitle('📖 Bot Commands')
      .addFields(
        { name: '💬 Prefix Commands', value: [
          '`$ticket` — Send the ticket panel (authorized users only)',
          '`$done` — Close ticket & move to archive (staff only)',
          '`$close` — Permanently delete ticket channel (staff only)',
        ].join('\n') },
        { name: '⚙️ Slash Commands', value: [
          '`/tcc name:<name>` — Create a purchase category',
          '`/tcc delete:<name>` — Delete a purchase category',
          '`/tcp add:<product> stock:<n>` — Add a product',
          '`/tcp remove:<product>` — Remove a product',
          '`/tcp category:<cat> product:<prod> stockset:<n>` — Update stock',
          '`/help` — Show this help menu',
        ].join('\n') },
        { name: '🎟️ Ticket Types', value: '`Purchase` · `Report` · `Issue`' },
      )
      .setFooter({ text: 'Only staff/admin/owner can use management commands.' });
    return interaction.reply({ embeds: [embed], ephemeral: true });
  }
});

// ─── Create Ticket Channel ────────────────────────────────────────────────────
async function createTicketChannel(interaction, type, details) {
  const guild = interaction.guild;
  const user = interaction.user;
  const member = interaction.member;

  const ticketNum = store.getNextTicketNumber();
  const prefixes = { Report: 'Report-Ticket', Issue: 'Issue-Ticket', Purchase: 'Purchase-Ticket' };
  const channelName = `${prefixes[type]}-${ticketNum}`;

  let channel;
  try {
    channel = await guild.channels.create({
      name: channelName,
      type: ChannelType.GuildText,
      parent: config.CATEGORIES.TICKETS,
      permissionOverwrites: [
        {
          id: guild.roles.everyone.id,
          deny: [PermissionFlagsBits.ViewChannel],
        },
        {
          id: user.id,
          allow: [
            PermissionFlagsBits.ViewChannel,
            PermissionFlagsBits.SendMessages,
            PermissionFlagsBits.ReadMessageHistory,
            PermissionFlagsBits.AttachFiles,
            PermissionFlagsBits.AddReactions,
            PermissionFlagsBits.UseExternalEmojis,
          ],
          deny: [PermissionFlagsBits.MentionEveryone],
        },
        {
          id: config.ROLES.OWNER,
          allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory],
        },
        {
          id: config.ROLES.ADMIN,
          allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory],
        },
        {
          id: config.ROLES.STAFF,
          allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory],
        },
      ],
    });
  } catch (err) {
    console.error('Channel create error:', err);
    try {
      await interaction.editReply({ content: '❌ Failed to create ticket channel. Check bot permissions.' });
    } catch {}
    return;
  }

  // Build detail fields for embed
  let detailFields = [
    { name: '👤 Opened By', value: `<@${user.id}>`, inline: true },
    { name: '🎟️ Type', value: type, inline: true },
    { name: '🔢 Ticket #', value: String(ticketNum), inline: true },
  ];

  if (type === 'Report') {
    detailFields.push(
      { name: '🚨 Reported User', value: details.reportedUser },
      { name: '📝 Reason', value: details.reason }
    );
  } else if (type === 'Issue') {
    detailFields.push(
      { name: '⚠️ Issue Type', value: details.issueType },
      { name: '📝 Description', value: details.issueDesc }
    );
  } else if (type === 'Purchase') {
    detailFields.push(
      { name: '📦 Category', value: details.category, inline: true },
      { name: '🎁 Product', value: details.product, inline: true }
    );
  }

  const pingLine = `<@&${config.ROLES.OWNER}> <@&${config.ROLES.ADMIN}> <@&${config.ROLES.STAFF}> <@${user.id}>`;
  await channel.send({
    content: pingLine,
    embeds: [
      new EmbedBuilder()
        .setColor(config.EMBED_COLOR)
        .setTitle(`🎟️ ${type} Ticket #${ticketNum}`)
        .addFields(detailFields)
        .setFooter({ text: `Use $done to close and archive • $close to permanently delete` })
        .setTimestamp(),
    ],
  });

  // Grant customer role for Purchase tickets
  if (type === 'Purchase') {
    try {
      await member.roles.add(config.ROLES.CUSTOMER);
    } catch {}
  }

  // Save ticket data
  const ticketInfo = {
    number: ticketNum,
    type,
    userId: user.id,
    channelId: channel.id,
    channelName: channel.name,
    status: 'open',
    details,
    openedBy: member?.displayName || user.username,
    openedAt: new Date().toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' }),
    lastMessageAt: new Date().toISOString(),
    inactivityWarned: false,
  };
  store.saveTicket(channel.id, ticketInfo);

  // Notify user
  const notifyEmbed = ticketEmbed(
    '✅ Ticket Created!',
    `Your **${type}** ticket has been created!\n\nChannel: <#${channel.id}>`
  );

  try {
    await interaction.editReply({ embeds: [notifyEmbed] });
  } catch {
    try {
      await interaction.followUp({ embeds: [notifyEmbed], ephemeral: true });
    } catch {}
  }
}

// ─── Rating request via DM ────────────────────────────────────────────────────
async function sendRatingRequest(guild, userId, ticketNum, closedBy) {
  try {
    const user = await client.users.fetch(userId);
    const row = new ActionRowBuilder().addComponents(
      new StringSelectMenuBuilder()
        .setCustomId(`rating_select::${ticketNum}`)
        .setPlaceholder('⭐ Rate your experience (1–5 stars)')
        .addOptions([
          { label: '⭐ 1 Star — Very Poor', value: '1' },
          { label: '⭐⭐ 2 Stars — Poor', value: '2' },
          { label: '⭐⭐⭐ 3 Stars — Average', value: '3' },
          { label: '⭐⭐⭐⭐ 4 Stars — Good', value: '4' },
          { label: '⭐⭐⭐⭐⭐ 5 Stars — Excellent', value: '5' },
        ])
    );

    await user.send({
      embeds: [
        new EmbedBuilder()
          .setColor(config.EMBED_COLOR)
          .setTitle('⭐ How was your support experience?')
          .setDescription(
            `Your ticket **#${ticketNum}** in **${guild.name}** was closed by **${closedBy}**.\n\n` +
            `Please rate your experience below!`
          )
          .setFooter({ text: 'Your feedback helps us improve!' }),
      ],
      components: [row],
    });
  } catch {
    // User has DMs disabled
  }
}

// ─── Inactivity checker ───────────────────────────────────────────────────────
function startInactivityChecker() {
  setInterval(async () => {
    const tickets = store.getTickets();
    const now = Date.now();
    const threshold = config.INACTIVITY_HOURS * 60 * 60 * 1000;

    for (const [channelId, ticket] of Object.entries(tickets)) {
      if (ticket.status !== 'open') continue;
      if (ticket.inactivityWarned) continue;

      const lastMsg = new Date(ticket.lastMessageAt).getTime();
      if (now - lastMsg < threshold) continue;

      try {
        const channel = await client.channels.fetch(channelId).catch(() => null);
        if (!channel) continue;

        await channel.send(
          `<@&${config.ROLES.STAFF}> <@${ticket.userId}> ⚠️ This ticket has been inactive for **${config.INACTIVITY_HOURS} hours**. ` +
          `Please send a message within the next hour or the ticket will be closed automatically.`
        );
        store.markInactivityWarned(channelId);
      } catch (err) {
        console.error('Inactivity check error:', err);
      }
    }
  }, 30 * 60 * 1000); // check every 30 minutes
}

// ─── Login ────────────────────────────────────────────────────────────────────
client.login(config.TOKEN);
