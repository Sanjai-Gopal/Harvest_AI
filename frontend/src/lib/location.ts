export interface DetectedLocation {
  latitude: number;
  longitude: number;
  village: string;
  district: string;
  state: string;
  label: string;
}

const STORAGE_KEY = "harvestai_user_location";

export function loadSavedLocation(): Partial<DetectedLocation> | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as Partial<DetectedLocation>;
  } catch {
    return null;
  }
}

export function saveLocation(loc: Partial<DetectedLocation>): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(loc));
  } catch {
    // Ignore storage quota errors
  }
}

export async function detectCurrentLocation(): Promise<DetectedLocation> {
  if (!("geolocation" in navigator)) {
    throw new Error("Geolocation is not supported by your browser. Please enter your district manually.");
  }

  const pos = await new Promise<GeolocationPosition>((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(resolve, reject, {
      enableHighAccuracy: true,
      timeout: 10000,
      maximumAge: 60000,
    });
  }).catch((err: GeolocationPositionError) => {
    if (err.code === err.PERMISSION_DENIED) {
      throw new Error("Location permission denied. Allow location access or enter your district manually.");
    }
    throw new Error("Could not detect GPS location. Please enter your district manually.");
  });

  const latitude = Number(pos.coords.latitude.toFixed(6));
  const longitude = Number(pos.coords.longitude.toFixed(6));

  let village = "";
  let district = "";
  let state = "";

  try {
    const res = await fetch(
      `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${latitude}&lon=${longitude}`,
      { headers: { Accept: "application/json" } },
    );
    if (res.ok) {
      const data = (await res.json()) as {
        address?: Record<string, string | undefined>;
      };
      const addr = data.address ?? {};
      village = addr.village || addr.town || addr.suburb || addr.hamlet || "";
      district = addr.state_district || addr.county || addr.city || addr.town || "";
      // Clean common " District" suffix from Nominatim
      district = district.replace(/\s+District$/i, "").trim();
      state = addr.state || "";
    }
  } catch {
    // Reverse geocoding is best-effort; GPS coordinates still succeed.
  }

  const parts = [village, district, state].filter(Boolean);
  const label = parts.length > 0 ? parts.join(", ") : `${latitude}, ${longitude}`;
  const result: DetectedLocation = { latitude, longitude, village, district, state, label };
  saveLocation(result);
  return result;
}
