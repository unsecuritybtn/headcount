const DZONGKHAG_COORDS = [
  ["Thimphu", 27.4728, 89.639], ["Paro", 27.4305, 89.4133],
  ["Punakha", 27.5914, 89.8774], ["Wangdue Phodrang", 27.4862, 89.8992],
  ["Chhukha", 26.8542, 89.3894], ["Haa", 27.3875, 89.2807],
  ["Samtse", 26.899, 89.0995], ["Gasa", 27.9037, 89.7269],
  ["Dagana", 27.0753, 89.8769], ["Tsirang", 27.0196, 90.1235],
  ["Sarpang", 26.8639, 90.2675], ["Trongsa", 27.5026, 90.5072],
  ["Bumthang", 27.5492, 90.7536], ["Zhemgang", 27.2169, 90.6579],
  ["Lhuentse", 27.6679, 91.1839], ["Mongar", 27.2747, 91.2396],
  ["Trashigang", 27.3331, 91.5542], ["Trashiyangtse", 27.6116, 91.498],
  ["Pemagatshel", 27.0379, 91.4031], ["Samdrup Jongkhar", 26.8007, 91.5052],
];

function nearestDzongkhag(lat, lng) {
  let best = "Thimphu", minDist = Infinity;
  for (const [name, dLat, dLng] of DZONGKHAG_COORDS) {
    const d = Math.hypot(lat - dLat, lng - dLng);
    if (d < minDist) { minDist = d; best = name; }
  }
  return best;
}

export async function detectLocation() {
  // 1. Try high-accuracy Device GPS
  try {
    const pos = await new Promise((res, rej) =>
      navigator.geolocation.getCurrentPosition(res, rej, {
        enableHighAccuracy: true,
        timeout: 8000,
        maximumAge: 0,
      })
    );
    const { latitude, longitude, accuracy } = pos.coords;
    return {
      source: "GPS",
      lat: Number(latitude.toFixed(6)),
      lng: Number(longitude.toFixed(6)),
      accuracy: Math.round(accuracy),
      dzongkhag: nearestDzongkhag(latitude, longitude),
    };
  } catch {
    // 2. Fallback to IP Geolocation
    try {
      const r = await fetch("https://ipapi.co/json/");
      const ip = await r.json();
      return {
        source: "IP",
        lat: Number(Number(ip.latitude).toFixed(6)),
        lng: Number(Number(ip.longitude).toFixed(6)),
        accuracy: null,
        dzongkhag: nearestDzongkhag(ip.latitude, ip.longitude),
      };
    } catch {
      return { source: "Manual", lat: null, lng: null, accuracy: null, dzongkhag: "Thimphu" };
    }
  }
}
