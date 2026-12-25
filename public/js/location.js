const DZONGKHAG_BOUNDS = [
  { name: "Thimphu", lat: 27.4728, lng: 89.6393 },
  { name: "Paro", lat: 27.4287, lng: 89.4164 },
  { name: "Punakha", lat: 27.5914, lng: 89.8774 },
  { name: "Wangdue Phodrang", lat: 27.4862, lng: 89.8992 },
  { name: "Trongsa", lat: 27.5026, lng: 90.5072 },
  { name: "Bumthang", lat: 27.5476, lng: 90.7510 },
  { name: "Trashigang", lat: 27.3331, lng: 91.5542 },
  { name: "Mongar", lat: 27.2747, lng: 91.2396 },
  { name: "Chukha", lat: 27.0586, lng: 89.5757 },
  { name: "Samtse", lat: 26.8990, lng: 89.0995 },
  { name: "Sarpang", lat: 26.8639, lng: 90.2675 },
  { name: "Samdrup Jongkhar", lat: 26.8007, lng: 91.5052 },
];

function nearestDzongkhag(lat, lng) {
  let best = DZONGKHAG_BOUNDS[0];
  let minD = Infinity;
  for (const d of DZONGKHAG_BOUNDS) {
    const dist = Math.hypot(lat - d.lat, lng - d.lng);
    if (dist < minD) { minD = dist; best = d; }
  }
  return best.name;
}

async function reverseGeocode(lat, lng) {
  try {
    const res = await fetch(
      `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}&zoom=16`
    );
    if (!res.ok) return "";
    const data = await res.json();
    const a = data.address || {};
    return [a.road || a.neighbourhood || a.suburb, a.town || a.city || a.village]
      .filter(Boolean)
      .join(", ");
  } catch {
    return "";
  }
}

export async function detectLocation() {
  // 1. Try High-Accuracy GPS first
  if ("geolocation" in navigator) {
    try {
      const pos = await new Promise((resolve, reject) =>
        navigator.geolocation.getCurrentPosition(resolve, reject, {
          enableHighAccuracy: true,
          timeout: 15000,
          maximumAge: 0,
        })
      );
      const lat = Number(pos.coords.latitude.toFixed(6));
      const lng = Number(pos.coords.longitude.toFixed(6));
      const accuracy = Math.round(pos.coords.accuracy);
      const dzongkhag = nearestDzongkhag(lat, lng);
      const place = await reverseGeocode(lat, lng);
      return {
        source: `GPS ±${accuracy}m`,
        lat,
        lng,
        accuracy,
        dzongkhag,
        place,
      };
    } catch (err) {
      console.warn("GPS unavailable/denied:", err.message);
    }
  }

  // 2. Fallback to IP geolocation (approximate)
  try {
    const res = await fetch("https://ipapi.co/json/");
    const data = await res.json();
    if (data.latitude && data.longitude) {
      return {
        source: "IP (approximate)",
        lat: Number(data.latitude.toFixed(5)),
        lng: Number(data.longitude.toFixed(5)),
        dzongkhag: nearestDzongkhag(data.latitude, data.longitude),
        place: data.city || "",
      };
    }
  } catch {}

  return { source: "Manual", lat: null, lng: null, dzongkhag: "Thimphu", place: "" };
}
