const { REST, Routes, SlashCommandBuilder } = require('discord.js');
require('dotenv').config();

const TOKEN = process.env.BOT_TOKEN || 'YOUR_BOT_TOKEN_HERE';
const CLIENT_ID = process.env.CLIENT_ID || 'YOUR_CLIENT_ID_HERE';

const commands = [
  // Purchase category management
  new SlashCommandBuilder()
    .setName('tcc')
    .setDescription('Manage purchase categories')
    .addStringOption(o => o.setName('name').setDescription('Category name to create'))
    .addStringOption(o => o.setName('delete').setDescription('Category name to delete')),

  // Product management
  new SlashCommandBuilder()
    .setName('tcp')
    .setDescription('Manage products in purchase categories')
    .addStringOption(o => o.setName('add').setDescription('Product name to add'))
    .addIntegerOption(o => o.setName('stock').setDescription('Initial stock amount'))
    .addStringOption(o => o.setName('remove').setDescription('Product name to remove'))
    .addStringOption(o => o.setName('category').setDescription('Category name (for stockset)'))
    .addStringOption(o => o.setName('product').setDescription('Product name (for stockset)'))
    .addIntegerOption(o => o.setName('stockset').setDescription('New stock amount')),

  // Help
  new SlashCommandBuilder()
    .setName('help')
    .setDescription('Show all bot commands (admin only)'),
].map(c => c.toJSON());

const rest = new REST({ version: '10' }).setToken(TOKEN);

(async () => {
  try {
    console.log('Deploying slash commands...');
    await rest.put(Routes.applicationCommands(CLIENT_ID), { body: commands });
    console.log('✅ Slash commands deployed globally.');
  } catch (err) {
    console.error('Failed to deploy commands:', err);
  }
})();
