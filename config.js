module.exports = {
    // Bot token — set in .env or replace here
    TOKEN: process.env.BOT_TOKEN || "YOUR_BOT_TOKEN_HERE",

    // Users allowed to use $ticket command
    ALLOWED_USERS: ["1204678526524067861", "1479365837499400334"],

    // Staff roles
    ROLES: {
        OWNER: "1490304588203425945",
        ADMIN: "1490305969828266024",
        STAFF: "1490306653495492608",
        CUSTOMER: "1490309997987631114",
    },

    // Categories
    CATEGORIES: {
        TICKETS: "1490680991805866094", // Active tickets go here
        CLOSED: "1491991925988004011", // Closed/done tickets go here
    },

    // Review submission channel
    REVIEW_CHANNEL: "1475418168796119173",

    // Embed colour
    EMBED_COLOR: 0x9d9d9e,

    // Ticket settings
    MAX_TICKETS_PER_USER: 2,
    INACTIVITY_HOURS: 12,
};
