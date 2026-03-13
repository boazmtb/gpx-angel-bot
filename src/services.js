// GPX fetching from various services

const SERVICES = [
  { id: "strava", name: "Strava", icon: "🟠", patterns: ["strava.com"] },
  { id: "garmin", name: "Garmin Connect", icon: "🔵", patterns: ["garmin.com", "connect.garmin"] },
  { id: "komoot", name: "Komoot", icon: "🟢", patterns: ["komoot.com", "komoot.de"] },
  { id: "wikiloc", name: "Wikiloc", icon: "🟡", patterns: ["wikiloc.com"] },
  { id: "israelhiking", name: "Israel Hiking Map", icon: "🗺️", patterns: ["israelhiking.osm", "hiking.osm.org.il"] },
  { id: "mapeak", name: "Mapeak", icon: "⛰️", patterns: ["mapeak.com"] },
  { id: "twonav", name: "TwoNav Cloud", icon: "🧭", patterns: ["twonav.com", "land.twonav"] },
  { id: "horux", name: "Horux", icon: "📱", patterns: ["horux"] },
];

function detectService(link) {
  if (!link) return null;
  const lower = link.toLowerCase();
  return SERVICES.find((s) => s.patterns.some((p) => lower.includes(p))) || null;
}

// Extract route/activity ID from URL
function extractId(link, service) {
  const url = new URL(link);
  const parts = url.pathname.split("/").filter(Boolean);

  switch (service.id) {
    case "strava":
      // strava.com/activities/12345 or strava.com/routes/12345
      return { type: parts[0], id: parts[1] };
    case "garmin":
      // connect.garmin.com/modern/activity/12345
      return { type: "activity", id: parts.find((p) => /^\d+$/.test(p)) };
    case "komoot":
      // komoot.com/tour/12345 or komoot.com/collection/12345
      return { type: parts[0], id: parts[1] };
    case "wikiloc":
      // wikiloc.com/mountain-biking-trails/trail-name-12345
      const wikiMatch = parts[parts.length - 1]?.match(/-(\d+)$/);
      return { type: "trail", id: wikiMatch?.[1] };
    case "israelhiking":
      // israelhiking.osm.org.il/share/XXXXX
      return { type: "share", id: parts[parts.length - 1] };
    case "mapeak":
      return { type: "route", id: parts[parts.length - 1] };
    default:
      return { type: "unknown", id: parts[parts.length - 1] };
  }
}

async function fetchGpxFromLink(link, service) {
  const info = extractId(link, service);

  switch (service.id) {
    case "strava":
      return await fetchStrava(link, info);
    case "garmin":
      return await fetchGarmin(link, info);
    case "komoot":
      return await fetchKomoot(link, info);
    case "wikiloc":
      return await fetchWikiloc(link, info);
    case "israelhiking":
      return await fetchIsraelHiking(link, info);
    case "mapeak":
      return await fetchMapeak(link, info);
    default:
      return { gpx: null, message: "שירות זה עדיין לא נתמך. בקרוב!" };
  }
}

// --- Strava ---
async function fetchStrava(link, info) {
  if (!info.id) return { gpx: null, message: "לא הצלחתי לחלץ מזהה פעילות מהקישור" };

  // Strava route GPX export (public routes only)
  if (info.type === "routes") {
    try {
      const gpxUrl = `https://www.strava.com/routes/${info.id}/export_gpx`;
      const res = await fetch(gpxUrl, { redirect: "follow" });
      if (res.ok) {
        const gpx = await res.text();
        if (gpx.includes("<gpx")) {
          return { gpx, filename: `strava_route_${info.id}.gpx` };
        }
      }
    } catch (e) {}
  }

  return {
    gpx: null,
    message: "פעילויות סטרבה דורשות הרשאה. נסה לשתף כ-Route ציבורי, או הורד GPX מהאפליקציה ושלח לי לריפוי.",
  };
}

// --- Garmin ---
async function fetchGarmin(link, info) {
  if (!info.id) return { gpx: null, message: "לא הצלחתי לחלץ מזהה פעילות מהקישור" };

  // Garmin public activity GPX export
  try {
    const gpxUrl = `https://connect.garmin.com/modern/proxy/download-service/export/gpx/activity/${info.id}`;
    const res = await fetch(gpxUrl, {
      headers: { "User-Agent": "Mozilla/5.0" },
      redirect: "follow",
    });
    if (res.ok) {
      const gpx = await res.text();
      if (gpx.includes("<gpx")) {
        return { gpx, filename: `garmin_${info.id}.gpx` };
      }
    }
  } catch (e) {}

  return {
    gpx: null,
    message: "לא הצלחתי להוריד מגרמין. ודא שהפעילות ציבורית, או הורד GPX ושלח לי.",
  };
}

// --- Komoot ---
async function fetchKomoot(link, info) {
  if (!info.id) return { gpx: null, message: "לא הצלחתי לחלץ מזהה מהקישור" };

  // Komoot public tour GPX
  try {
    const gpxUrl = `https://www.komoot.com/api/v007/tours/${info.id}.gpx`;
    const res = await fetch(gpxUrl, {
      headers: { "User-Agent": "Mozilla/5.0" },
      redirect: "follow",
    });
    if (res.ok) {
      const gpx = await res.text();
      if (gpx.includes("<gpx")) {
        return { gpx, filename: `komoot_${info.id}.gpx` };
      }
    }
  } catch (e) {}

  // Try alternative endpoint
  try {
    const pageRes = await fetch(link, {
      headers: { "User-Agent": "Mozilla/5.0" },
      redirect: "follow",
    });
    const html = await pageRes.text();
    const coordsMatch = html.match(/"coordinates":\s*(\[[\s\S]*?\]\])/);
    if (coordsMatch) {
      const coords = JSON.parse(coordsMatch[1]);
      const gpx = coordsToGpx(coords, `Komoot Tour ${info.id}`);
      return { gpx, filename: `komoot_${info.id}.gpx` };
    }
  } catch (e) {}

  return {
    gpx: null,
    message: "לא הצלחתי להוריד מקומוט. ודא שהסיור ציבורי.",
  };
}

// --- Wikiloc ---
async function fetchWikiloc(link, info) {
  if (!info.id) return { gpx: null, message: "לא הצלחתי לחלץ מזהה מהקישור" };

  try {
    const gpxUrl = `https://www.wikiloc.com/wikiloc/download.do?id=${info.id}`;
    const res = await fetch(gpxUrl, {
      headers: { "User-Agent": "Mozilla/5.0" },
      redirect: "follow",
    });
    if (res.ok) {
      const gpx = await res.text();
      if (gpx.includes("<gpx")) {
        return { gpx, filename: `wikiloc_${info.id}.gpx` };
      }
    }
  } catch (e) {}

  return {
    gpx: null,
    message: "לא הצלחתי להוריד מויקילוק. ייתכן שהמסלול דורש חשבון פרימיום.",
  };
}

// --- Israel Hiking Map ---
async function fetchIsraelHiking(link, info) {
  if (!info.id) return { gpx: null, message: "לא הצלחתי לחלץ מזהה מהקישור" };

  try {
    // Israel Hiking Map share API
    const apiUrl = `https://israelhiking.osm.org.il/api/urls/${info.id}`;
    const res = await fetch(apiUrl, {
      headers: { "User-Agent": "Mozilla/5.0" },
    });
    if (res.ok) {
      const data = await res.json();
      if (data.dataContainer?.routes) {
        const gpx = israelHikingToGpx(data);
        return { gpx, filename: `israelhiking_${info.id}.gpx` };
      }
    }
  } catch (e) {}

  return {
    gpx: null,
    message: "לא הצלחתי להוריד מ-Israel Hiking Map. ודא שהקישור תקין.",
  };
}

// --- Mapeak ---
async function fetchMapeak(link, info) {
  return {
    gpx: null,
    message: "תמיכה ב-Mapeak בפיתוח. בינתיים, הורד GPX מהאתר ושלח לי.",
  };
}

// --- Helpers ---

function coordsToGpx(coords, name) {
  const points = coords
    .map((c) => {
      const [lon, lat, ele] = c;
      return `    <trkpt lat="${lat}" lon="${lon}">${ele ? `\n      <ele>${ele}</ele>` : ""}\n    </trkpt>`;
    })
    .join("\n");

  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="GPS Heaven">
  <trk>
    <name>${name}</name>
    <trkseg>
${points}
    </trkseg>
  </trk>
</gpx>`;
}

function israelHikingToGpx(data) {
  const routes = data.dataContainer?.routes || [];
  const name = data.title || "Israel Hiking Route";

  const segments = routes
    .map((route) => {
      const points = (route.segments || [])
        .flatMap((seg) => seg.latlngs || [])
        .map(
          (p) =>
            `    <trkpt lat="${p.lat}" lon="${p.lng}">${p.alt ? `\n      <ele>${p.alt}</ele>` : ""}\n    </trkpt>`
        )
        .join("\n");
      return `  <trk>\n    <name>${route.name || name}</name>\n    <trkseg>\n${points}\n    </trkseg>\n  </trk>`;
    })
    .join("\n");

  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="GPS Heaven">
${segments}
</gpx>`;
}

module.exports = { detectService, fetchGpxFromLink, SERVICES };
