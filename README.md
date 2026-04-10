# 🎫 Ticket Bot — Setup Guide

## Requirements

- Node.js v18 or higher
- A Discord bot application with the following Privileged Gateway Intents enabled:
    - **Message Content Intent**
    - **Server Members Intent**

---

## Setup Steps

### 1. Install dependencies

```bash
npm install
```

### 2. Configure the bot

Copy `.env.example` to `.env` and fill in:

```
BOT_TOKEN=your_bot_token_here
CLIENT_ID=your_application_client_id_here
```

> **CLIENT_ID** is found on your application page at https://discord.com/developers/applications

### 3. Deploy slash commands

```bash
npm run deploy
```

This registers `/tcc`, `/tcp`, and `/help` globally (takes up to 1 hour to propagate).

### 4. Start the bot

```bash
npm start
```

---

## Customising the Ticket Panel Embed

Edit `messages/ticket.json`:

```json
{
    "title": "🎫 Support Ticket",
    "description": "Select a category to open a ticket.",
    "color": "#9d9d9e",
    "thumbnail": "",
    "image": "",
    "footer": "Support System"
}
```

---

## Commands

### Prefix Commands (only the 2 authorised user IDs can send `$ticket`)

| Command   | Description                                   | Who Can Use |
| --------- | --------------------------------------------- | ----------- |
| `$ticket` | Posts the ticket panel with dropdown          | Owner users |
| `$done`   | Archives ticket, sends transcript + DM rating | Staff+      |
| `$close`  | Permanently deletes the ticket channel        | Staff+      |

### Slash Commands (Staff/Admin/Owner only)

| Command                                           | Description                |
| ------------------------------------------------- | -------------------------- |
| `/tcc name:<n>`                                   | Create a purchase category |
| `/tcc delete:<n>`                                 | Delete a purchase category |
| `/tcp add:<product> stock:<n>`                    | Add product to a category  |
| `/tcp remove:<product>`                           | Remove a product           |
| `/tcp category:<cat> product:<prod> stockset:<n>` | Update stock               |
| `/help`                                           | Show all commands          |

---

## Features

- ✅ 3 ticket types: **Report**, **Issue**, **Purchase**
- ✅ Modal forms for Report & Issue details
- ✅ Multi-step dropdown for Purchase (category → product)
- ✅ Per-user ticket limit (max 2 open at once)
- ✅ Ticket panel embed configurable via `messages/ticket.json`
- ✅ Auto customer role on Purchase tickets
- ✅ `$done` archives ticket to closed category & syncs permissions
- ✅ `$close` permanently deletes ticket channel
- ✅ HTML transcript generated on close (matching Discord style)
- ✅ DM notification on close with transcript attached
- ✅ DM rating request (1–5 stars + review message) after close
- ✅ Rating posted to review channel
- ✅ 12-hour inactivity warning (pings staff + user)
- ✅ All data persisted in JSON files (`tickets/save.json`, `data/`)
