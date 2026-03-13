// GPX Healer — fixes GPS jumps, spoofing, and gaps

function haversine(lat1, lon1, lat2, lon2) {
  const R = 6371; // km
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

// Israel + nearby reasonable bounds
const BOUNDS = { minLat: 29.0, maxLat: 33.5, minLon: 34.0, maxLon: 36.0 };
const MAX_SPEED_KMH = 120; // impossible for MTB

function healGpx(gpxText) {
  const lines = gpxText.split("\n");
  const trkptRegex = /<trkpt\s+lat="([^"]+)"\s+lon="([^"]+)"/;
  const timeRegex = /<time>([^<]+)<\/time>/;

  // First pass: parse all track points
  const points = [];
  let currentPoint = null;
  let startLine = -1;

  for (let i = 0; i < lines.length; i++) {
    const trkptMatch = lines[i].match(trkptRegex);
    if (trkptMatch) {
      startLine = i;
      currentPoint = {
        startLine: i,
        endLine: i,
        lat: parseFloat(trkptMatch[1]),
        lon: parseFloat(trkptMatch[2]),
        time: null,
        remove: false,
        reason: null,
      };
    }
    if (currentPoint) {
      const timeMatch = lines[i].match(timeRegex);
      if (timeMatch) {
        currentPoint.time = new Date(timeMatch[1]).getTime();
      }
      if (lines[i].includes("</trkpt>")) {
        currentPoint.endLine = i;
        points.push(currentPoint);
        currentPoint = null;
      }
    }
  }

  let spoofedCount = 0;
  let speedCount = 0;

  // Mark spoofed points (way outside Israel)
  for (const p of points) {
    if (
      p.lat < BOUNDS.minLat - 1 ||
      p.lat > BOUNDS.maxLat + 1 ||
      p.lon < BOUNDS.minLon - 1 ||
      p.lon > BOUNDS.maxLon + 1
    ) {
      p.remove = true;
      p.reason = "spoof";
      spoofedCount++;
    }
  }

  // Mark impossible speed jumps
  for (let i = 1; i < points.length; i++) {
    const p = points[i];
    if (p.remove) continue;

    // Find previous non-removed point
    let prev = null;
    for (let j = i - 1; j >= 0; j--) {
      if (!points[j].remove) {
        prev = points[j];
        break;
      }
    }
    if (!prev) continue;

    if (p.time && prev.time) {
      const dist = haversine(prev.lat, prev.lon, p.lat, p.lon);
      const timeDiffH = (p.time - prev.time) / 3600000;
      if (timeDiffH > 0) {
        const speed = dist / timeDiffH;
        if (speed > MAX_SPEED_KMH) {
          p.remove = true;
          p.reason = "speed";
          speedCount++;
        }
      }
    }
  }

  // Second pass: also check for clusters of suspicious points
  // (e.g., 3+ consecutive points in a far location = sustained spoof)
  let consecutiveFar = 0;
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    if (p.remove) continue;

    // Check if point is suspiciously far from the median of surrounding valid points
    const nearby = points
      .filter((q, j) => !q.remove && Math.abs(j - i) <= 10 && j !== i)
      .slice(0, 8);

    if (nearby.length >= 4) {
      const medLat = median(nearby.map((q) => q.lat));
      const medLon = median(nearby.map((q) => q.lon));
      const distFromMedian = haversine(p.lat, p.lon, medLat, medLon);

      if (distFromMedian > 50) {
        // 50km from local median = almost certainly spoofed
        p.remove = true;
        p.reason = "spoof";
        spoofedCount++;
      }
    }
  }

  // Build output, removing marked lines
  const removeLines = new Set();
  for (const p of points) {
    if (p.remove) {
      for (let j = p.startLine; j <= p.endLine; j++) {
        removeLines.add(j);
      }
    }
  }

  const healedLines = lines.filter((_, i) => !removeLines.has(i));
  const removedCount = spoofedCount + speedCount;

  return {
    healedGpx: healedLines.join("\n"),
    totalPoints: points.length,
    removedCount,
    spoofedCount,
    speedCount,
  };
}

function median(arr) {
  const sorted = [...arr].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

module.exports = { healGpx };
