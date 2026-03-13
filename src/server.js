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
    `🟠 Strava\n` +
    `🔵 Garmin Connect\n` +
    `🟢 Komoot\n` +
    `🟡 Wikiloc\n` +
    `🗺️ Israel Hiking Map\n` +
    `⛰️ Mapeak\n` +
    `🧭 TwoNav Cloud\n` +
    `📱 Horux\n\n` +
    `ואחזיר לך קובץ GPX! 🎉\n\n` +
    `📂 שלח קובץ GPX שבור ← אתקן אותו\n` +
    `🔍 /search שם\\_מסלול ← חיפוש בספרייה\n` +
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
    `🌲 /kkl ← מסלולי קק"ל רשמיים\n` +
    `🌐 ${GPX_HEAVEN_URL} ← אתר מלא\n\n` +
    `💡 *טיפ:* אפשר גם לשתף ישירות מהאפליקציה (Share → Telegram)`,
    { parse_mode: "Markdown" }
  );
});

// --- /search command ---
bot.onText(/\/search\s+(.+)/, (msg, match) => {
  const chatId = msg.chat.id;
  const query = match[1].trim();
  // TODO: search D1 database via admin API
  bot.sendMessage(chatId,
    `🔍 מחפש: *${query}*\n\n` +
    `⏳ הספרייה עדיין בבנייה. בקרוב תוכל לחפש מסלולים כאן!\n` +
    `בינתיים, נסה באתר: ${GPX_HEAVEN_URL}`,
    { parse_mode: "Markdown" }
  );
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

  const link = urlMatch[0];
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

// --- Health check endpoint ---
app.get("/", (req, res) => {
  res.json({ status: "ok", bot: "gpx_angel_bot", version: "1.0.0" });
});

app.get("/health", (req, res) => {
  res.json({ status: "ok" });
});

app.listen(PORT, () => {
  console.log(`GPX Angel Bot server running on port ${PORT}`);
});
