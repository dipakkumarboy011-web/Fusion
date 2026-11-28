export const MAX_GPS_DETECTION_SECONDS = 28;

export const RESTAURANT_ORIGIN_COORDINATES = {
  name: 'Fusion Restaurant (Kitchen / Store Location)',
  nameHindi: 'फ्यूजन रेस्टोरेंट (किचन / एडमिन लोकेशन - जहां से खाना बनकर निकलेगा)',
  address: 'Fusion Restaurant, Main Market, Kuchaikote Bazaar, Gopalganj, Bihar 841501, India',
  plusCode: 'H85J+MF6, Kuchaikote, Bihar 841501, India',
  lat: 26.5591625,
  lng: 84.3311406,
} as const;

const GPS_PROGRESS_WIDTH_CLASSES = [
  'w-[100%]',
  'w-[96%]',
  'w-[92%]',
  'w-[88%]',
  'w-[84%]',
  'w-[80%]',
  'w-[76%]',
  'w-[72%]',
  'w-[68%]',
  'w-[64%]',
  'w-[60%]',
  'w-[56%]',
  'w-[52%]',
  'w-[48%]',
  'w-[44%]',
  'w-[40%]',
  'w-[36%]',
  'w-[32%]',
  'w-[28%]',
  'w-[24%]',
  'w-[20%]',
  'w-[16%]',
  'w-[12%]',
  'w-[8%]',
  'w-[5%]',
  'w-[4%]',
  'w-[3%]',
  'w-[2%]',
] as const;

export function getGpsProgressWidthClass(secondsLeft: number): string {
  const clampedIndex = Math.max(
    0,
    Math.min(GPS_PROGRESS_WIDTH_CLASSES.length - 1, Math.floor(secondsLeft) - 1)
  );
  return GPS_PROGRESS_WIDTH_CLASSES[clampedIndex];
}

export interface ResolvedGeoAddress {
  formattedAddress: string;
  houseDetails: string;
  streetLocality: string;
  city: string;
  pinCode: string;
  lat: number;
  lng: number;
  source: string;
}

export interface DetectedLocationResult extends ResolvedGeoAddress {
  ok: boolean;
  accuracyMeters?: number;
  locationSource: 'gps_high' | 'google_maps_link' | 'failed';
  isApproximate: boolean;
  permissionDenied?: boolean;
  permissionBlockedByIframe?: boolean;
  statusMessage: string;
  errorMessage?: string;
}

/**
 * Checks whether an address string contains a Google Maps link or raw "lat, lng" pair.
 */
export function isGoogleMapsLinkOrCoords(input: string): boolean {
  const trimmed = input.trim();
  if (!trimmed) return false;
  if (/^-?\d{1,2}\.\d{3,}\s*,\s*-?\d{1,3}\.\d{3,}$/.test(trimmed)) {
    return true;
  }
  return /(?:maps\.app\.goo\.gl|goo\.gl\/maps|google\.com\/maps|maps\.google\.)/i.test(
    trimmed
  );
}

/**
 * Resolves a pasted Google Maps Share Link or "lat, lng" coordinates via server proxy
 * and Google Maps Reverse Geocoding.
 */
export async function resolveGoogleMapsLink(
  input: string
): Promise<DetectedLocationResult> {
  const clean = input.trim();
  if (!clean) {
    return {
      ok: false,
      formattedAddress: '',
      houseDetails: '',
      streetLocality: '',
      city: '',
      pinCode: '',
      lat: 0,
      lng: 0,
      source: 'failed',
      locationSource: 'failed',
      isApproximate: false,
      statusMessage: '',
      errorMessage: 'Please paste a valid Google Maps link or coordinates.',
    };
  }

  try {
    const res = await fetch('/api/geocode/resolve-link', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ input: clean }),
    });
    const data = await res.json();
    if (!res.ok || !Number.isFinite(data?.lat) || !Number.isFinite(data?.lng)) {
      return {
        ok: false,
        formattedAddress: '',
        houseDetails: '',
        streetLocality: '',
        city: '',
        pinCode: '',
        lat: 0,
        lng: 0,
        source: 'failed',
        locationSource: 'failed',
        isApproximate: false,
        statusMessage: '',
        errorMessage:
          data?.error ||
          'Could not read coordinates from that Google Maps link. Please copy the Share link from Google Maps or drop the pin on the map.',
      };
    }

    return {
      ok: true,
      formattedAddress: data.formattedAddress || `${data.lat.toFixed(5)}, ${data.lng.toFixed(5)}`,
      houseDetails: data.houseDetails || '',
      streetLocality: data.streetLocality || data.formattedAddress || '',
      city: data.city || '',
      pinCode: data.pinCode || '',
      lat: Number(data.lat),
      lng: Number(data.lng),
      source: data.source || 'google_maps_link',
      locationSource: 'google_maps_link',
      isApproximate: false,
      statusMessage: `Google Maps location set: ${data.formattedAddress}`,
    };
  } catch {
    return {
      ok: false,
      formattedAddress: '',
      houseDetails: '',
      streetLocality: '',
      city: '',
      pinCode: '',
      lat: 0,
      lng: 0,
      source: 'failed',
      locationSource: 'failed',
      isApproximate: false,
      statusMessage: '',
      errorMessage:
        'Could not resolve that Google Maps link right now. Please select your pin on the map.',
    };
  }
}

export interface GpsCoordinatePoint {
  lat: number;
  lng: number;
  accuracyMeters?: number;
  address?: string;
}

/**
 * Validates that a lat/lng pair represents genuine non-zero Earth coordinates.
 */
export function isValidGpsCoordinates(
  lat: unknown,
  lng: unknown
): boolean {
  if (
    lat === null ||
    lat === undefined ||
    lng === null ||
    lng === undefined ||
    lat === '' ||
    lng === '' ||
    typeof lat === 'boolean' ||
    typeof lng === 'boolean'
  ) {
    return false;
  }
  const nLat = Number(lat);
  const nLng = Number(lng);
  return (
    Number.isFinite(nLat) &&
    Number.isFinite(nLng) &&
    nLat >= -90 &&
    nLat <= 90 &&
    nLng >= -180 &&
    nLng <= 180 &&
    !(Math.abs(nLat) < 1e-6 && Math.abs(nLng) < 1e-6)
  );
}

/**
 * Detects if a saved/cached customer address was accidentally polluted with the
 * private Admin restaurant Plus Code (H85J+MF6) or legacy Bengaluru placeholder coords (12.9716, 77.5946).
 * Customer addresses must NEVER default to the Admin restaurant location.
 */
export function isAdminRestaurantAddressPolluted(
  addressText?: string | null,
  lat?: number | null,
  lng?: number | null
): boolean {
  const lower = (addressText || '').trim().toLowerCase();
  if (lower.includes('h85j+mf6')) {
    return true;
  }
  if (
    lower.includes('fusion restaurant, main market, kuchaikote') ||
    (lower.includes('fusion restaurant') && lower.includes('kuchaikote'))
  ) {
    return true;
  }
  if (
    typeof lat === 'number' &&
    typeof lng === 'number' &&
    Math.abs(lat - 12.9716) < 0.002 &&
    Math.abs(lng - 77.5946) < 0.002 &&
    lower.length > 0 &&
    !lower.includes('bengaluru') &&
    !lower.includes('bangalore') &&
    !lower.includes('indiranagar')
  ) {
    return true;
  }
  return false;
}

/**
 * Stage 1: Direct High-Accuracy GPS acquisition via navigator.geolocation.getCurrentPosition().
 * Uses maximumAge: 0 and 28s timeout for precise satellite/fused acquisition.
 */
function requestHighAccuracyCurrentPosition(): Promise<GeolocationPosition> {
  return new Promise((resolve, reject) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      reject({ code: 2, message: 'Geolocation not supported by browser' });
      return;
    }

    navigator.geolocation.getCurrentPosition(
      (position) => resolve(position),
      (error) => reject(error),
      {
        enableHighAccuracy: true,
        timeout: 28000, // robust 28s satellite GPS acquisition timeout
        maximumAge: 0, // strict 0 maximumAge for fresh GPS coordinates
      }
    );
  });
}

function requestBalancedCurrentPosition(): Promise<GeolocationPosition> {
  return new Promise((resolve, reject) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      reject({ code: 2, message: 'Geolocation not supported by browser' });
      return;
    }

    navigator.geolocation.getCurrentPosition(
      (position) => resolve(position),
      (error) => reject(error),
      {
        enableHighAccuracy: false,
        timeout: 3500,
        maximumAge: 120000,
      }
    );
  });
}

export async function reverseGeocodeCoords(
  lat: number,
  lng: number
): Promise<ResolvedGeoAddress> {
  // 1. Primary: Client-side Google Maps Geocoder (when Google Maps JS API is loaded)
  const gMaps = (window as unknown as { google?: any }).google?.maps;
  if (gMaps?.Geocoder) {
    try {
      const geocoder = new gMaps.Geocoder();
      const response = await geocoder.geocode({ location: { lat, lng } });
      if (response?.results?.[0]) {
        const top = response.results[0];
        const comps = top.address_components || [];
        const findComp = (type: string) =>
          comps.find((c: any) => c.types?.includes(type))?.long_name || '';

        const city =
          findComp('locality') ||
          findComp('administrative_area_level_2') ||
          findComp('administrative_area_level_1') ||
          '';
        const pinCode = findComp('postal_code') || '';
        const houseDetails =
          findComp('premise') || findComp('street_number') || '';
        const streetLocality =
          findComp('sublocality_level_1') ||
          findComp('sublocality') ||
          findComp('neighborhood') ||
          findComp('route') ||
          top.formatted_address;

        return {
          formattedAddress: top.formatted_address,
          houseDetails,
          streetLocality,
          city,
          pinCode,
          lat,
          lng,
          source: 'google_client_geocoder',
        };
      }
    } catch {
      // Fall through to server-side Google Maps Geocoding proxy
    }
  }

  // 2. Server-side Google Maps Geocoding REST proxy (with OSM fallback)
  try {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 3500);
    const res = await fetch(
      `/api/geocode/reverse?lat=${encodeURIComponent(String(lat))}&lng=${encodeURIComponent(
        String(lng)
      )}`,
      { signal: controller.signal }
    );
    window.clearTimeout(timer);

    if (res.status === 429) {
      window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
    } else if (res.ok) {
      const data = await res.json();
      if (data?.formattedAddress || data?.streetLocality) {
        return {
          formattedAddress: data.formattedAddress || data.streetLocality,
          houseDetails: data.houseDetails || '',
          streetLocality: data.streetLocality || data.formattedAddress || '',
          city: data.city || '',
          pinCode: data.pinCode || '',
          lat,
          lng,
          source: data.source || 'google_geocoding',
        };
      }
    }
  } catch {
    // Fall through to coordinates
  }

  const coordLabel = `GPS Location (${lat.toFixed(5)}, ${lng.toFixed(5)})`;
  return {
    formattedAddress: coordLabel,
    houseDetails: '',
    streetLocality: coordLabel,
    city: '',
    pinCode: '',
    lat,
    lng,
    source: 'gps_coordinates',
  };
}

/**
 * Reliable 2-Stage Browser Geolocation Detector:
 * - Stage 1: High-Accuracy hardware/Fused GPS (`enableHighAccuracy: true`).
 * - Stage 2: Native OS/Google Fused Location (`enableHighAccuracy: false`) if indoor satellite GPS times out.
 * - NEVER injects inaccurate ISP IP addresses!
 * - Reverse-geocodes via Google Maps Geocoding API for exact street addresses.
 */
export async function detectDeliveryLocation(options?: {
  onProgress?: (message: string) => void;
}): Promise<DetectedLocationResult> {
  const report = (msg: string) => options?.onProgress?.(msg);

  let position: GeolocationPosition | null = null;
  let permissionDenied = false;
  let permissionBlockedByIframe = false;

  if (typeof navigator !== 'undefined' && navigator.geolocation) {
    report(
      `आपकी लाइव GPS लोकेशन खोजी जा रही है / Requesting your device GPS location (up to ${MAX_GPS_DETECTION_SECONDS}s)...`
    );
    try {
      position = await requestHighAccuracyCurrentPosition();
    } catch (err: any) {
      const code = Number(err?.code || 0);
      const msg = String(err?.message || '').toLowerCase();
      if (code === 1) {
        permissionDenied = true;
        if (
          msg.includes('permissions policy') ||
          msg.includes('feature policy') ||
          msg.includes('disabled in this document') ||
          window.self !== window.top
        ) {
          permissionBlockedByIframe = true;
        }
      } else {
        // Stage 2: Indoor GPS satellite timeout/unavailable -> fresh native Device Location (maximumAge: 0)
        report(
          'इंडोर GPS धीमा है — Device Location से फ्रेश लोकेशन ली जा रही है / Trying fresh Device Location...'
        );
        try {
          position = await requestBalancedCurrentPosition();
        } catch (err2: any) {
          const code2 = Number(err2?.code || 0);
          const msg2 = String(err2?.message || '').toLowerCase();
          if (code2 === 1) {
            permissionDenied = true;
            if (
              msg2.includes('permissions policy') ||
              msg2.includes('feature policy') ||
              msg2.includes('disabled in this document') ||
              window.self !== window.top
            ) {
              permissionBlockedByIframe = true;
            }
          }
        }
      }
    }
  }

  if (
    position &&
    isValidGpsCoordinates(position.coords.latitude, position.coords.longitude)
  ) {
    const lat = position.coords.latitude;
    const lng = position.coords.longitude;
    const accuracyMeters =
      typeof position.coords.accuracy === 'number' &&
      Number.isFinite(position.coords.accuracy)
        ? Math.round(position.coords.accuracy)
        : undefined;

    const isCoarseDesktopFix =
      typeof accuracyMeters === 'number' && accuracyMeters > 1500;

    report('GPS मिल गया! Google Maps पता और दूरी निकाली जा रही है...');
    const resolved = await reverseGeocodeCoords(lat, lng);

    const accuracyNote =
      typeof accuracyMeters === 'number' ? ` (±${accuracyMeters}m)` : '';

    return {
      ok: true,
      ...resolved,
      accuracyMeters,
      locationSource: 'gps_high',
      isApproximate: isCoarseDesktopFix,
      statusMessage: isCoarseDesktopFix
        ? `GPS लोकेशन मिली (±${(accuracyMeters! / 1000).toFixed(
            1
          )} km): ${resolved.formattedAddress} — सटीक दूरी के लिए मैप पर ऑरेंज पिन अपने घर पर सेट करें।`
        : `Your Current Location${accuracyNote}: ${resolved.formattedAddress}`,
    };
  }

  // Honest bilingual error — NEVER fall back to Admin restaurant location or ISP/IP city!
  const errorMessage = permissionBlockedByIframe
    ? 'इस प्रीव्यू बॉक्स में लाइव GPS ब्लॉक है। लाइव GPS के लिए नीचे "Open in Full Browser Tab" पर क्लिक करें, या Google Maps पर अपना घर चुनें / Google Maps लिंक पेस्ट करें। (Live GPS is blocked inside embedded preview — open in a full tab or pick your home on the map below.)'
    : permissionDenied
    ? 'ब्राउज़र में Location Permission बंद है। कृपया Location Allow करें या नीचे मैप पर अपना घर चुनें। (Location permission denied — please allow Location access or select your delivery location manually below.)'
    : 'आपके डिवाइस का GPS सिग्नल नहीं मिल रहा है (कृपया फोन का Location/GPS ऑन करें)। आप नीचे मैप पर अपना गांव/घर सर्च करके या पिन रखकर तुरंत दूरी देख सकते हैं। (Device GPS unavailable — turn on Location Services or select your location manually on the map below.)';

  return {
    ok: false,
    formattedAddress: '',
    houseDetails: '',
    streetLocality: '',
    city: '',
    pinCode: '',
    lat: 0,
    lng: 0,
    source: 'failed',
    locationSource: 'failed',
    isApproximate: false,
    permissionDenied,
    permissionBlockedByIframe,
    statusMessage: '',
    errorMessage,
  };
}

export const MAP_TILE_SIZE = 256;
const MAX_MERCATOR_LAT = 85.05112878;

export function clampMercatorLat(lat: number): number {
  if (!Number.isFinite(lat)) return 0;
  return Math.max(-MAX_MERCATOR_LAT, Math.min(MAX_MERCATOR_LAT, lat));
}

export function normalizeLongitude(lng: number): number {
  if (!Number.isFinite(lng)) return 0;
  return ((((lng + 180) % 360) + 360) % 360) - 180;
}

export function latLngToWorldPx(
  lat: number,
  lng: number,
  zoom: number
): { x: number; y: number } {
  const safeZoom = Math.max(0, Math.min(22, Number.isFinite(zoom) ? zoom : 12));
  const scale = MAP_TILE_SIZE * Math.pow(2, safeZoom);
  const clampedLat = clampMercatorLat(lat);
  const sinLat = Math.sin((clampedLat * Math.PI) / 180);
  const x = ((normalizeLongitude(lng) + 180) / 360) * scale;
  const y =
    (0.5 - Math.log((1 + sinLat) / (1 - sinLat)) / (4 * Math.PI)) * scale;
  return { x, y };
}

export function worldPxToLatLng(
  px: number,
  py: number,
  zoom: number
): { lat: number; lng: number } {
  const safeZoom = Math.max(0, Math.min(22, Number.isFinite(zoom) ? zoom : 12));
  const scale = MAP_TILE_SIZE * Math.pow(2, safeZoom);
  const clampedPy = Math.max(0, Math.min(scale, py));
  const lng = (px / scale) * 360 - 180;
  const n = Math.PI - (2 * Math.PI * clampedPy) / scale;
  const lat = (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
  return {
    lat: clampMercatorLat(lat),
    lng: normalizeLongitude(lng),
  };
}

/**
 * Computes a new lat/lng coordinate from a starting lat/lng and a screen pixel delta (dx, dy)
 * at the given zoom level. Storing startLat/startLng instead of cached world pixels ensures
 * zoom updates occurring mid-drag never warp the coordinate across projections.
 */
export function offsetLatLngByScreenDelta(
  startLat: number,
  startLng: number,
  dx: number,
  dy: number,
  zoom: number
): { lat: number; lng: number } {
  const startWorld = latLngToWorldPx(startLat, startLng, zoom);
  return worldPxToLatLng(startWorld.x + dx, startWorld.y + dy, zoom);
}

