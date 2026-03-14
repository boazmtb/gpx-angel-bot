require("dotenv").config();
const express = require("express");
const cors = require("cors");
const TelegramBot = require("node-telegram-bot-api");
const { detectService, fetchGpxFromLink } = require("./services");
const { healGpx } = require("./healer");

const app = express();
app.use(cors());
app.use(express.json());

const BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN;
const ADMIN_CHAT_ID = process.env.ADMIN_CHAT_ID || "447625074";
const PORT = process.env.PORT || 3001;
const GPX_HEAVEN_URL = "https://gpsheaven.yoffe.net";

if (!BOT_TOKEN || BOT_TOKEN === "your_bot_token_here") {
  console.error("Set TELEGRAM_BOT_TOKEN in .env");
  process.exit(1);
}

const bot = new TelegramBot(BOT_TOKEN, { polling: true });
console.log("GPX Angel Bot started!");

// --- /start command ---
bot.onText(/\/start/, (msg) => {
  const chatId = msg.chat.id;
  bot.sendMessage(chatId,
    `📍 *GPS Heaven - המלאך השומר שלך לקבצי GPX*\n\n` +
    `שלח לי קישור מ:\n` +
    `🟠 Strava  🔵 Garmin Connect\n` +
    `🟢 Komoot  🟡 Wikiloc\n` +
    `🗺️ Israel Hiking  ⛰️ Mapeak\n` +
    `🧭 TwoNav Cloud  📱 Horux\n\n` +
    `ואחזיר לך קובץ GPX! 🎉\n\n` +
    `📂 *שלח קובץ GPX שבור* ← אתקן אותו\n` +
    `🔍 /search שם ← חיפוש בספרייה\n` +
    `📄 /gpx שם ← חיפוש GPX בקבוצות\n` +
    `🌲 /kkl ← מסלולי קק"ל\n` +
    `❓ /help ← עזרה`,
    { parse_mode: "Markdown" }
  );
});

// --- /help command ---
bot.onText(/\/help/, (msg) => {
  bot.sendMessage(msg.chat.id,
    `🤖 *פקודות:*\n\n` +
    `📎 *שלח קישור* — מסטרבה/גרמין/קומוט/ויקילוק ← מקבל GPX\n` +
    `📂 *שלח קובץ GPX* — שבור/עם קפיצות ← מקבל מרופא\n` +
    `🔍 /search שם ← חיפוש מסלול בספרייה\n` +
    `📄 /gpx שם ← חיפוש GPX בקבוצות טלגרם\n` +
    `📥 /getgpx שם ← הורדת GPX שנמצא\n` +
    `🌲 /kkl ← מסלולי קק"ל רשמיים\n` +
    `📊 /stats ← סטטיסטיקות (אדמין)\n` +
    `🌐 ${GPX_HEAVEN_URL} ← אתר מלא\n\n` +
    `💡 *טיפ:* הוסף אותי לקבוצת טלגרם ואאנדקס קבצי GPX שמשותפים שם!`,
    { parse_mode: "Markdown" }
  );
});

// --- /search command ---
bot.onText(/\/search\s+(.+)/, async (msg, match) => {
  const chatId = msg.chat.id;
  const query = match[1].trim();

  bot.sendMessage(chatId, `🔍 מחפש: *${query}*...`, { parse_mode: "Markdown" });

  const results = [];

  // Search admin DB
  try {
    const res = await fetch(`https://admin.weather.yoffe.net/api/gpx/search?q=${encodeURIComponent(query)}`);
    if (res.ok) {
      const data = await res.json();
      for (const r of (data.results || []).slice(0, 5)) {
        results.push({ name: r.name, source: r.source || "ספרייה", dbId: r.id });
      }
    }
  } catch (e) {}

  // Search Israel Hiking Map
  try {
    const res = await fetch(`https://israelhiking.osm.org.il/api/search/${encodeURIComponent(query)}`);
    if (res.ok) {
      const data = await res.json();
      for (const r of (data || []).slice(0, 5)) {
        if (r.displayName) {
          results.push({
            name: r.displayName,
            source: "Israel Hiking Map",
            osmId: r.source ? `${r.source.type}_${r.source.id}` : null,
          });
        }
      }
    }
  } catch (e) {}

  if (results.length === 0) {
    bot.sendMessage(chatId, `😕 לא נמצאו מסלולים עבור: *${query}*\n\nנסה מילות חיפוש אחרות.`, { parse_mode: "Markdown" });
    return;
  }

  let reply = `📍 נמצאו ${results.length} תוצאות עבור: *${query}*\n\n`;
  for (let i = 0; i < results.length; i++) {
    const r = results[i];
    reply += `${i + 1}. *${r.name}* (${r.source})`;
    if (r.osmId) reply += `\n   /trail\\_${r.osmId}`;
    if (r.dbId) reply += `\n   /getgpx ${r.name}`;
    reply += "\n\n";
  }
  reply += `🌐 חיפוש מלא: ${GPX_HEAVEN_URL}`;

  bot.sendMessage(chatId, reply, { parse_mode: "Markdown" });
});

// --- /trail_ command - download trail GPX by OSM ID ---
bot.onText(/\/trail_(.+)/, async (msg, match) => {
  const chatId = msg.chat.id;
  const osmId = match[1].trim();

  bot.sendMessage(chatId, `⏳ מוריד GPX עבור: *${osmId}*...`, { parse_mode: "Markdown" });

  try {
    const res = await fetch(`https://gpsheaven.yoffe.net/api/trail-gpx?id=${osmId}`);
    if (res.ok) {
      const gpx = await res.text();
      if (gpx.includes("<gpx")) {
        const gpxBuffer = Buffer.from(gpx, "utf-8");
        const filename = `${osmId.replace("_", "")}.gpx`;
        await bot.sendDocument(chatId, gpxBuffer, {
          caption: `✅ *${osmId}* — הנה ה-GPX!\n📁 ${filename}\n🗺️ מקור: Israel Hiking Map`,
          parse_mode: "Markdown",
        }, {
          filename,
          contentType: "application/gpx+xml",
        });
        return;
      }
    }
    const err = await res.json().catch(() => ({}));
    bot.sendMessage(chatId, `❌ ${err.error || "לא הצלחתי להוריד את המסלול."}`, { parse_mode: "Markdown" });
  } catch (e) {
    bot.sendMessage(chatId, `❌ שגיאה בהורדת המסלול. נסה שוב.`);
  }
});

// --- /kkl command ---
bot.onText(/\/kkl/, (msg) => {
  bot.sendMessage(msg.chat.id,
    `🌲 *מסלולי קק"ל*\n\n` +
    `⏳ הספרייה עדיין בבנייה.\n` +
    `מסלולי קק"ל רשמיים יתווספו בקרוב!`,
    { parse_mode: "Markdown" }
  );
});

// --- Handle GPX file uploads (healing) ---
bot.on("document", async (msg) => {
  const chatId = msg.chat.id;
  const doc = msg.document;

  if (!doc.file_name || (!doc.file_name.endsWith(".gpx") && !doc.file_name.endsWith(".xml"))) {
    bot.sendMessage(chatId, "📄 אני מקבל רק קבצי GPX או XML. נסה שוב עם קובץ מתאים.");
    return;
  }

  bot.sendMessage(chatId, "⚕️ מקבל את הקובץ ומתחיל לרפא...");

  try {
    const fileLink = await bot.getFileLink(doc.file_id);
    const response = await fetch(fileLink);
    const gpxText = await response.text();

    const result = healGpx(gpxText);

    if (result.removedCount === 0) {
      bot.sendMessage(chatId,
        `✅ הקובץ נראה תקין! לא נמצאו קפיצות GPS או ספופינג.\n` +
        `📊 ${result.totalPoints} נקודות נבדקו.`
      );
      return;
    }

    // Send healed file back
    const healedBuffer = Buffer.from(result.healedGpx, "utf-8");
    const healedFilename = "healed_" + doc.file_name;

    await bot.sendDocument(chatId, healedBuffer, {
      caption:
        `🩹 *הקובץ רופא בהצלחה!*\n\n` +
        `📊 נקודות שנבדקו: ${result.totalPoints}\n` +
        `❌ נקודות שהוסרו: ${result.removedCount}\n` +
        `🌍 ספופינג: ${result.spoofedCount} נקודות\n` +
        `🚀 מהירות מוגזמת: ${result.speedCount} נקודות\n\n` +
        `💡 צפה ב-GPX Studio: https://gpx.studio`,
      parse_mode: "Markdown",
    }, {
      filename: healedFilename,
      contentType: "application/gpx+xml",
    });
  } catch (err) {
    console.error("Heal error:", err);
    bot.sendMessage(chatId, "❌ שגיאה בריפוי הקובץ. נסה שוב או שלח קובץ אחר.");
  }
});

// --- Handle links (auto-detect service) ---
bot.on("message", async (msg) => {
  if (!msg.text) return;
  if (msg.text.startsWith("/")) return; // skip commands

  const chatId = msg.chat.id;
  const text = msg.text.trim();

  // Check if it contains a URL
  const urlMatch = text.match(/https?:\/\/[^\s]+/);
  if (!urlMatch) return; // not a link, ignore

  const link = urlMatch[0].replace(/\/flyover\/?$/, '').replace(/[.,;!?)]+$/, '');
  const service = detectService(link);

  if (!service) {
    bot.sendMessage(chatId,
      `🤔 לא הצלחתי לזהות את השירות מהקישור.\n\n` +
      `שירותים נתמכים: Strava, Garmin, Komoot, Wikiloc, Israel Hiking, Mapeak, TwoNav, Horux\n\n` +
      `💡 שלח קישור מלא, למשל:\n` +
      `\`https://www.strava.com/activities/12345\``,
      { parse_mode: "Markdown" }
    );
    return;
  }

  bot.sendMessage(chatId, `${service.icon} זוהה: *${service.name}*\n⏳ מנסה להוריד GPX...`, { parse_mode: "Markdown" });

  try {
    const result = await fetchGpxFromLink(link, service);

    if (result.gpx) {
      const gpxBuffer = Buffer.from(result.gpx, "utf-8");
      const filename = result.filename || `${service.id}_track.gpx`;

      await bot.sendDocument(chatId, gpxBuffer, {
        caption: `✅ *${service.name}* — הנה הקובץ!\n📁 ${filename}`,
        parse_mode: "Markdown",
      }, {
        filename,
        contentType: "application/gpx+xml",
      });
    } else {
      bot.sendMessage(chatId,
        `⚠️ *${service.name}*: ${result.message || 'לא הצלחתי להוריד את ה-GPX.'}\n\n` +
        `💡 טיפ: ודא שהפעילות/מסלול ציבוריים.`,
        { parse_mode: "Markdown" }
      );
    }
  } catch (err) {
    console.error("Fetch error:", err);
    bot.sendMessage(chatId, `❌ שגיאה בהורדה מ-${service.name}. נסה שוב מאוחר יותר.`);
  }
});

// --- Group GPX file indexing ---
// When bot is added to a group, it indexes GPX files shared there
const groupGpxIndex = new Map(); // groupId -> [{ fileId, fileName, caption, date, fromUser }]

bot.on("document", async (msg) => {
  // Handle group GPX file indexing (separate from private chat healing)
  if (msg.chat.type === "group" || msg.chat.type === "supergroup") {
    const doc = msg.document;
    if (doc.file_name && (doc.file_name.endsWith(".gpx") || doc.file_name.endsWith(".GPX"))) {
      const groupId = msg.chat.id;
      if (!groupGpxIndex.has(groupId)) groupGpxIndex.set(groupId, []);
      groupGpxIndex.get(groupId).push({
        fileId: doc.file_id,
        fileName: doc.file_name,
        caption: msg.caption || "",
        date: msg.date,
        fromUser: msg.from?.first_name || "unknown",
      });
      console.log(`Indexed GPX in group ${groupId}: ${doc.file_name}`);
    }
    return; // don't process group messages as heal requests
  }
});

// --- /gpx search in groups ---
bot.onText(/\/gpx\s+(.+)/, async (msg, match) => {
  const chatId = msg.chat.id;
  const query = match[1].trim().toLowerCase();

  // Search across all indexed groups
  const results = [];
  for (const [groupId, files] of groupGpxIndex) {
    for (const f of files) {
      if (f.fileName.toLowerCase().includes(query) || f.caption.toLowerCase().includes(query)) {
        results.push(f);
      }
    }
  }

  // Also search admin backend
  try {
    const res = await fetch(`https://admin.weather.yoffe.net/api/gpx/search?q=${encodeURIComponent(query)}`);
    if (res.ok) {
      const data = await res.json();
      if (data.results && data.results.length > 0) {
        for (const r of data.results.slice(0, 5)) {
          results.push({
            fileId: null,
            fileName: r.filename || r.name,
            caption: r.description || "",
            date: null,
            fromUser: r.source || "ספרייה",
            dbId: r.id,
          });
        }
      }
    }
  } catch (e) {}

  if (results.length === 0) {
    bot.sendMessage(chatId, `🔍 לא נמצאו קבצי GPX עבור: *${query}*\n\nנסה מילות חיפוש אחרות.`, { parse_mode: "Markdown" });
    return;
  }

  let reply = `🔍 נמצאו ${results.length} תוצאות עבור: *${query}*\n\n`;
  for (const r of results.slice(0, 10)) {
    reply += `📄 *${r.fileName}*`;
    if (r.caption) reply += ` — ${r.caption}`;
    if (r.fromUser) reply += ` (${r.fromUser})`;
    reply += "\n";
  }
  reply += "\nשלח /getgpx שם\\_קובץ לקבלת הקובץ";

  bot.sendMessage(chatId, reply, { parse_mode: "Markdown" });
});

// --- /getgpx - retrieve a specific GPX from index ---
bot.onText(/\/getgpx\s+(.+)/, async (msg, match) => {
  const chatId = msg.chat.id;
  const query = match[1].trim().toLowerCase();

  // Search groups
  for (const [groupId, files] of groupGpxIndex) {
    const found = files.find((f) => f.fileName.toLowerCase().includes(query));
    if (found && found.fileId) {
      try {
        await bot.sendDocument(chatId, found.fileId, {
          caption: `📄 ${found.fileName}\n👤 שותף ע"י: ${found.fromUser}`,
        });
        return;
      } catch (e) {}
    }
  }

  // Search admin backend
  try {
    const res = await fetch(`https://admin.weather.yoffe.net/api/gpx/search?q=${encodeURIComponent(query)}`);
    if (res.ok) {
      const data = await res.json();
      if (data.results && data.results.length > 0) {
        const r = data.results[0];
        const dlRes = await fetch(`https://admin.weather.yoffe.net/api/gpx/${r.id}/download`);
        if (dlRes.ok) {
          const gpxText = await dlRes.text();
          const gpxBuffer = Buffer.from(gpxText, "utf-8");
          await bot.sendDocument(chatId, gpxBuffer, {
            caption: `📄 *${r.name}*\n📂 מקור: ${r.source || "ספרייה"}`,
            parse_mode: "Markdown",
          }, {
            filename: r.filename || `${r.name}.gpx`,
            contentType: "application/gpx+xml",
          });
          return;
        }
      }
    }
  } catch (e) {}

  bot.sendMessage(chatId, `❌ לא נמצא קובץ GPX עבור: *${query}*`, { parse_mode: "Markdown" });
});

// --- /stats - bot stats for admin ---
bot.onText(/\/stats/, (msg) => {
  if (String(msg.chat.id) !== ADMIN_CHAT_ID) return;
  let totalFiles = 0;
  let totalGroups = groupGpxIndex.size;
  for (const files of groupGpxIndex.values()) totalFiles += files.length;
  bot.sendMessage(msg.chat.id,
    `📊 *סטטיסטיקות GPX Angel*\n\n` +
    `👥 קבוצות מאונדקסות: ${totalGroups}\n` +
    `📄 קבצי GPX מאונדקסים: ${totalFiles}\n` +
    `🤖 גרסה: 1.1.0`,
    { parse_mode: "Markdown" }
  );
});

// --- Health check endpoint ---
app.get("/", (req, res) => {
  res.json({ status: "ok", bot: "gpx_angel_bot", version: "1.1.0" });
});

app.get("/health", (req, res) => {
  res.json({ status: "ok" });
});

app.listen(PORT, () => {
  console.log(`GPX Angel Bot server running on port ${PORT}`);
});
