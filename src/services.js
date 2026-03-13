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

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36";

function detectService(link) {
  if (!link) return null;
  const lower = link.toLowerCase();
  return SERVICES.find((s) => s.patterns.some((p) => lower.includes(p))) || null;
}

function extractId(link) {
  try {
    const url = new URL(link);
    const parts = url.pathname.split("/").filter(Boolean);
    const numericId = parts.find((p) => /^\d+$/.test(p));
    return { parts, numericId, url };
  } catch (e) {
    return { parts: [], numericId: null, url: null };
  }
}

async function fetchGpxFromLink(link, service) {
  const { parts, numericId } = extractId(link);

  switch (service.id) {
    case "strava":
      return await fetchStrava(link, parts, numericId);
    case "garmin":
      return await fetchGarmin(link, parts, numericId);
    case "komoot":
      return await fetchKomoot(link, parts, numericId);
    case "wikiloc":
      return await fetchWikiloc(link, parts, numericId);
    case "israelhiking":
      return await fetchIsraelHiking(link, parts, numericId);
    case "mapeak":
      return await fetchMapeak(link, parts, numericId);
    default:
      return { gpx: null, message: `תמיכה ב-${service.name} בפיתוח. בינתיים, הורד GPX ושלח לי לריפוי.` };
  }
}

// --- Strava ---
async function fetchStrava(link, parts, id) {
  if (!id) return { gpx: null, message: "לא הצלחתי לחלץ מזהה מהקישור" };

  const isRoute = parts.includes("routes");
  if (isRoute) {
    try {
      const res = await fetch(`https://www.strava.com/routes/${id}/export_gpx`, { redirect: "follow" });
      if (res.ok) {
        const gpx = await res.text();
        if (gpx.includes("<gpx")) return { gpx, filename: `strava_route_${id}.gpx` };
      }
    } catch (e) {}
  }

  // Try scraping page for polyline
  try {
    const pageRes = await fetch(link, { headers: { "User-Agent": UA }, redirect: "follow" });
    const html = await pageRes.text();
    const polyMatch = html.match(/"polyline"\s*:\s*"([^"]+)"/);
    if (polyMatch) {
      const coords = decodePolyline(polyMatch[1]);
      return { gpx: coordsToGpx(coords, `Strava ${isRoute ? "Route" : "Activity"} ${id}`), filename: `strava_${id}.gpx` };
    }
  } catch (e) {}

  return {
    gpx: null,
    message: "פעילות סטרבה לא ציבורית או לא זמינה. נסה: הגדרות פרטיות → Everyone, או הורד GPX מהאפליקציה ושלח לי.",
  };
}

// --- Garmin ---
async function fetchGarmin(link, parts, id) {
  if (!id) return { gpx: null, message: "לא הצלחתי לחלץ מזהה מהקישור" };

  const isCourse = link.includes("/course/");

  // Try course endpoints
  if (isCourse) {
    for (const endpoint of [
      `https://connect.garmin.com/modern/proxy/course-service/course/gpx/${id}`,
      `https://connect.garmin.com/proxy/course-service/course/gpx/${id}`,
    ]) {
      try {
        const res = await fetch(endpoint, {
          headers: { "User-Agent": UA, NK: "NT" },
          redirect: "follow",
        });
        if (res.ok) {
          const gpx = await res.text();
          if (gpx.includes("<gpx")) return { gpx, filename: `garmin_course_${id}.gpx` };
        }
      } catch (e) {}
    }
  }

  // Try activity export
  if (!isCourse) {
    try {
      const res = await fetch(
        `https://connect.garmin.com/modern/proxy/download-service/export/gpx/activity/${id}`,
        { headers: { "User-Agent": UA, NK: "NT" }, redirect: "follow" }
      );
      if (res.ok) {
        const gpx = await res.text();
        if (gpx.includes("<gpx")) return { gpx, filename: `garmin_activity_${id}.gpx` };
      }
    } catch (e) {}
  }

  // Try scraping page
  try {
    const pageRes = await fetch(link, { headers: { "User-Agent": UA }, redirect: "follow" });
    const html = await pageRes.text();

    const polyMatch = html.match(/"encodedPolyline"\s*:\s*"([^"]+)"/);
    if (polyMatch) {
      const coords = decodePolyline(polyMatch[1]);
      return { gpx: coordsToGpx(coords, `Garmin ${isCourse ? "Course" : "Activity"} ${id}`), filename: `garmin_${id}.gpx` };
    }

    const geoMatch = html.match(/"coordinates"\s*:\s*(\[\[[\s\S]*?\]\])/);
    if (geoMatch) {
      const raw = JSON.parse(geoMatch[1]);
      const coords = raw.map((c) => ({ lat: c[1], lon: c[0], ele: c[2] }));
      return { gpx: coordsToGpx(coords, `Garmin ${isCourse ? "Course" : "Activity"} ${id}`), filename: `garmin_${id}.gpx` };
    }
  } catch (e) {}

  return {
    gpx: null,
    message: "גרמין דורש התחברות. נסה: פתח בדפדפן → התחבר → הורד GPX → שלח לי לריפוי.",
  };
}

// --- Komoot ---
async function fetchKomoot(link, parts, id) {
  if (!id) return { gpx: null, message: "לא הצלחתי לחלץ מזהה מהקישור" };

  // Direct GPX API
  try {
    const res = await fetch(`https://www.komoot.com/api/v007/tours/${id}.gpx`, {
      headers: { "User-Agent": UA },
      redirect: "follow",
    });
    if (res.ok) {
      const gpx = await res.text();
      if (gpx.includes("<gpx")) return { gpx, filename: `komoot_${id}.gpx` };
    }
  } catch (e) {}

  // Scrape page for coordinates
  try {
    const pageRes = await fetch(link, { headers: { "User-Agent": UA }, redirect: "follow" });
    const html = await pageRes.text();
    const coordsMatch = html.match(/"coordinates"\s*:\s*(\[[\s\S]*?\]\])/);
    if (coordsMatch) {
      const raw = JSON.parse(coordsMatch[1]);
      const coords = raw.map((c) => ({ lat: c[1], lon: c[0], ele: c[2] }));
      return { gpx: coordsToGpx(coords, `Komoot Tour ${id}`), filename: `komoot_${id}.gpx` };
    }
  } catch (e) {}

  return { gpx: null, message: "לא הצלחתי להוריד מקומוט. ודא שהסיור ציבורי." };
}

// --- Wikiloc ---
async function fetchWikiloc(link, parts, id) {
  // Wikiloc IDs are at end of slug: trail-name-12345
  const lastPart = parts[parts.length - 1] || "";
  const wikiMatch = lastPart.match(/-(\d+)$/);
  const trailId = id || wikiMatch?.[1];
  if (!trailId) return { gpx: null, message: "לא הצלחתי לחלץ מזהה מהקישור" };

  try {
    const res = await fetch(`https://www.wikiloc.com/wikiloc/download.do?id=${trailId}`, {
      headers: { "User-Agent": UA },
      redirect: "follow",
    });
    if (res.ok) {
      const gpx = await res.text();
      if (gpx.includes("<gpx")) return { gpx, filename: `wikiloc_${trailId}.gpx` };
    }
  } catch (e) {}

  return { gpx: null, message: "לא הצלחתי להוריד מויקילוק. ייתכן שנדרש חשבון פרימיום." };
}

// --- Israel Hiking Map ---
async function fetchIsraelHiking(link, parts, id) {
  const shareId = parts[parts.length - 1];
  if (!shareId) return { gpx: null, message: "לא הצלחתי לחלץ מזהה מהקישור" };

  try {
    const res = await fetch(`https://israelhiking.osm.org.il/api/urls/${shareId}`, {
      headers: { "User-Agent": UA },
    });
    if (res.ok) {
      const data = await res.json();
      if (data.dataContainer?.routes) {
        const gpx = israelHikingToGpx(data);
        return { gpx, filename: `israelhiking_${shareId}.gpx` };
      }
    }
  } catch (e) {}

  return { gpx: null, message: "לא הצלחתי להוריד מ-Israel Hiking Map. ודא שהקישור תקין." };
}

// --- Mapeak ---
async function fetchMapeak(link, parts, id) {
  // Try scraping the page for route data
  try {
    const pageRes = await fetch(link, { headers: { "User-Agent": UA }, redirect: "follow" });
    const html = await pageRes.text();
    const coordsMatch = html.match(/"coordinates"\s*:\s*(\[[\s\S]*?\]\])/);
    if (coordsMatch) {
      const raw = JSON.parse(coordsMatch[1]);
      const coords = raw.map((c) => ({ lat: c[1], lon: c[0], ele: c[2] }));
      return { gpx: coordsToGpx(coords, `Mapeak Route`), filename: `mapeak_route.gpx` };
    }
  } catch (e) {}

  return { gpx: null, message: "תמיכה ב-Mapeak בפיתוח. הורד GPX מהאתר ושלח לי." };
}

// --- Helpers ---

function coordsToGpx(coords, name) {
  const points = coords
    .map((c) => {
      const lat = c.lat;
      const lon = c.lon;
      const ele = c.ele;
      return `    <trkpt lat="${lat}" lon="${lon}">${ele ? `\n      <ele>${ele}</ele>` : ""}\n    </trkpt>`;
    })
    .join("\n");

  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="GPS Heaven - gpsheaven.yoffe.net" xmlns="http://www.topografix.com/GPX/1/1">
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
<gpx version="1.1" creator="GPS Heaven - gpsheaven.yoffe.net" xmlns="http://www.topografix.com/GPX/1/1">
${segments}
</gpx>`;
}

// Decode Google-encoded polyline
function decodePolyline(encoded) {
  const coords = [];
  let index = 0, lat = 0, lon = 0;
  while (index < encoded.length) {
    let b, shift = 0, result = 0;
    do { b = encoded.charCodeAt(index++) - 63; result |= (b & 0x1f) << shift; shift += 5; } while (b >= 0x20);
    lat += (result & 1) ? ~(result >> 1) : (result >> 1);
    shift = 0; result = 0;
    do { b = encoded.charCodeAt(index++) - 63; result |= (b & 0x1f) << shift; shift += 5; } while (b >= 0x20);
    lon += (result & 1) ? ~(result >> 1) : (result >> 1);
    coords.push({ lat: lat / 1e5, lon: lon / 1e5 });
  }
  return coords;
}

module.exports = { detectService, fetchGpxFromLink, SERVICES };
