import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import cookieParser from 'cookie-parser';
import crypto from 'crypto';
import dotenv from 'dotenv';
import type {
  CustomerUser,
  OrderRecord,
  SavedAddress,
} from '../src/types/fusion.ts';
import {
  FOOD_CATEGORIES,
  DEMO_CUSTOMER_REVIEWS,
  IMG_CHEESE_NAAN,
} from '../src/data/initialData.ts';
import {
  buildWhatsAppClickToChatUrl,
  calculateItemUnitPrice,
  formatCustomizationSummary,
  generateWhatsAppOrderMessage,
  normalizeWhatsAppNumber,
  parseDeliveryMinutes,
  pruneExpired24HourOrders,
  selectNextAlternatingWhatsAppNumber,
  validateIndianAddress,
} from '../src/utils/ordering.ts';
import {
  evaluateDeliveryEligibility,
} from '../src/utils/deliveryRules.ts';
import { getRestaurantOperatingStatus } from '../src/utils/restaurantHours.ts';
import {
  SESSION_DURATION_MS,
  createSignedSessionToken,
  db,
  isServerlessRuntime,
  pruneExpiredDataFromDb,
  pruneExpiredOrdersFromDb,
  recordAuditLog,
  resolveUserFromSessionToken,
  revokeSessionToken,
  saveDatabase,
  saveDatabaseAsync,
  syncDatabaseFromRemoteIfConfigured,
} from './db.ts';
import {
  appendSetCookieHeader,
  clearCookieHeader,
  createOAuthStateToken,
  createRateLimiter,
  createSignedVisitorToken,
  normalizeEmail,
  sanitizeUserForClient,
  timingSafeCompareStrings,
  verifyOAuthStateToken,
  verifySameOriginMutation,
  verifySignedVisitorToken,
} from './security.ts';

dotenv.config();

const SESSION_COOKIE_NAME = 'fusion_session_token';
const VISITOR_TOKEN_COOKIE_NAME = 'fusion_visitor_token';
const OAUTH_STATE_COOKIE_NAME = 'fusion_oauth_state';
const COOKIE_CONSENT_NAME = 'fusion_cookie_consent';

const SERVER_SPECIAL_ITEMS: Record<
  string,
  { id: string; name: string; price: number; isVeg: boolean; image: string }
> = {
  'extra-cheese-naan': {
    id: 'extra-cheese-naan',
    name: 'Extra Cheese Naan',
    price: 99,
    isVeg: true,
    image: IMG_CHEESE_NAAN,
  },
};

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getAuthenticatedUser(req: Request): CustomerUser | null {
  const bearerHeader = req.headers.authorization || '';
  const bearerToken = bearerHeader.startsWith('Bearer ')
    ? bearerHeader.slice(7).trim()
    : '';
  const token = bearerToken || req.cookies?.[SESSION_COOKIE_NAME];
  if (!token) return null;
  return resolveUserFromSessionToken(token);
}

function getVerifiedVisitorId(req: Request): string {
  const fromTokenHeader =
    typeof req.headers['x-visitor-token'] === 'string'
      ? req.headers['x-visitor-token'].trim()
      : '';
  const fromTokenCookie =
    typeof req.cookies?.[VISITOR_TOKEN_COOKIE_NAME] === 'string'
      ? req.cookies[VISITOR_TOKEN_COOKIE_NAME].trim()
      : '';

  if (fromTokenHeader) {
    const verified = verifySignedVisitorToken(fromTokenHeader);
    if (verified) return verified;
  }
  if (fromTokenCookie) {
    const verified = verifySignedVisitorToken(fromTokenCookie);
    if (verified) return verified;
  }
  return '';
}

function getEffectiveOwnerId(req: Request, user: CustomerUser | null): string {
  if (user) return user.id;
  const visitorId = getVerifiedVisitorId(req);
  if (visitorId) return `visitor_${visitorId}`;
  return '';
}

function setSessionCookie(res: Response, token: string, req?: Request) {
  appendSetCookieHeader(res, SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    maxAgeMs: SESSION_DURATION_MS,
    req,
  });
}

function setVisitorCookies(res: Response, visitorId: string, req?: Request): string {
  const signedVisitorToken = createSignedVisitorToken(visitorId);
  appendSetCookieHeader(res, VISITOR_TOKEN_COOKIE_NAME, signedVisitorToken, {
    httpOnly: true,
    maxAgeMs: SESSION_DURATION_MS,
    req,
  });
  appendSetCookieHeader(res, COOKIE_CONSENT_NAME, 'accepted', {
    httpOnly: false,
    maxAgeMs: SESSION_DURATION_MS,
    req,
  });
  return signedVisitorToken;
}

function clearSessionCookie(res: Response, req?: Request) {
  clearCookieHeader(res, SESSION_COOKIE_NAME, {
    httpOnly: true,
    req,
  });
}

function canAccessOrder(
  order: OrderRecord,
  user: CustomerUser | null,
  verifiedVisitorId: string
): boolean {
  if (user) {
    if (order.userId === user.id) return true;
    if (
      order.customerEmail &&
      normalizeEmail(order.customerEmail) === normalizeEmail(user.email)
    ) {
      return true;
    }
  }
  if (verifiedVisitorId) {
    if (
      order.visitorId === verifiedVisitorId ||
      order.userId === `visitor_${verifiedVisitorId}`
    ) {
      return true;
    }
  }
  return false;
}

function getMapsApiKey(): string {
  return (
    process.env.GOOGLE_MAPS_PLATFORM_KEY ||
    process.env.GOOGLE_MAPS_API_KEY ||
    process.env.VITE_GOOGLE_MAPS_API_KEY ||
    ''
  );
}

function getClientPublicMapsApiKey(): string {
  return (process.env.VITE_GOOGLE_MAPS_API_KEY || '').trim();
}

function isValidLatLng(lat: unknown, lng: unknown): boolean {
  const nLat = typeof lat === 'number' ? lat : parseFloat(String(lat ?? 'NaN'));
  const nLng = typeof lng === 'number' ? lng : parseFloat(String(lng ?? 'NaN'));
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

function haversineDistanceKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

function isLegacyBengaluruPlaceholder(
  lat: unknown,
  lng: unknown,
  addressText?: string
): boolean {
  const nLat = typeof lat === 'number' ? lat : parseFloat(String(lat ?? 'NaN'));
  const nLng = typeof lng === 'number' ? lng : parseFloat(String(lng ?? 'NaN'));
  if (!Number.isFinite(nLat) || !Number.isFinite(nLng)) return false;
  const nearPlaceholder =
    Math.abs(nLat - 12.9716) < 0.0005 && Math.abs(nLng - 77.5946) < 0.0005;
  if (!nearPlaceholder) return false;
  const lower = (addressText || '').toLowerCase();
  return !(
    lower.includes('bengaluru') ||
    lower.includes('bangalore') ||
    lower.includes('indiranagar') ||
    lower.includes('karnataka')
  );
}

const ALLOWED_GMAPS_HOSTS = new Set([
  'maps.app.goo.gl',
  'goo.gl',
  'maps.google.com',
  'maps.google.co.in',
  'www.google.com',
  'google.com',
  'www.google.co.in',
  'google.co.in',
]);

function extractCoordsFromMapsString(
  raw: string
): { lat: number; lng: number } | null {
  const text = raw.trim();
  if (!text) return null;

  const direct = text.match(/^\s*(-?\d{1,2}\.\d{3,})\s*,\s*(-?\d{1,3}\.\d{3,})\s*$/);
  if (direct) {
    const lat = parseFloat(direct[1]);
    const lng = parseFloat(direct[2]);
    if (isValidLatLng(lat, lng)) return { lat, lng };
  }

  const pinMatch = text.match(/!3d(-?\d{1,2}\.\d+)!4d(-?\d{1,3}\.\d+)/);
  if (pinMatch) {
    const lat = parseFloat(pinMatch[1]);
    const lng = parseFloat(pinMatch[2]);
    if (isValidLatLng(lat, lng)) return { lat, lng };
  }

  const queryMatch = text.match(
    /(?:[?&](?:q|query|ll|center)=|\/(?:place|search)\/)(-?\d{1,2}\.\d+)(?:,|%2C)(-?\d{1,3}\.\d+)/i
  );
  if (queryMatch) {
    const lat = parseFloat(queryMatch[1]);
    const lng = parseFloat(queryMatch[2]);
    if (isValidLatLng(lat, lng)) return { lat, lng };
  }

  const atMatch = text.match(/@(-?\d{1,2}\.\d+),(-?\d{1,3}\.\d+)/);
  if (atMatch) {
    const lat = parseFloat(atMatch[1]);
    const lng = parseFloat(atMatch[2]);
    if (isValidLatLng(lat, lng)) return { lat, lng };
  }

  return null;
}

async function resolveGoogleMapsLinkServer(input: string): Promise<{
  lat: number;
  lng: number;
  formattedAddress: string;
  streetLocality: string;
  city: string;
  pinCode: string;
  houseDetails: string;
  source: string;
} | null> {
  const trimmed = input.trim();
  if (!trimmed) return null;

  let coords = extractCoordsFromMapsString(trimmed);

  if (!coords) {
    const urlMatch = trimmed.match(/https?:\/\/[^\s]+/i);
    if (urlMatch) {
      try {
        const parsed = new URL(urlMatch[0]);
        if (
          (parsed.protocol === 'https:' || parsed.protocol === 'http:') &&
          ALLOWED_GMAPS_HOSTS.has(parsed.hostname.toLowerCase())
        ) {
          const resp = await fetch(parsed.toString(), {
            method: 'GET',
            redirect: 'follow',
            headers: {
              'User-Agent':
                'Mozilla/5.0 (compatible; FusionFoodDeliveryApp/1.0)',
            },
            signal: AbortSignal.timeout(5000),
          });
          const finalUrl = resp.url || '';
          coords = extractCoordsFromMapsString(finalUrl);
          if (!coords) {
            const placeNameMatch = finalUrl.match(/\/maps\/place\/([^/@?]+)/i);
            if (placeNameMatch?.[1]) {
              const decodedPlace = decodeURIComponent(
                placeNameMatch[1].replace(/\+/g, ' ')
              );
              const geocoded = await geocodeAddressServer(
                decodedPlace,
                db.deliveryOrigin
              );
              if (geocoded) {
                coords = { lat: geocoded.lat, lng: geocoded.lng };
              }
            }
          }
        }
      } catch (err) {
        console.warn('Google Maps link resolve warning:', err);
      }
    }
  }

  if (!coords) return null;

  const reversed = await reverseGeocodeServerCoords(coords.lat, coords.lng);
  return {
    ...reversed,
    lat: coords.lat,
    lng: coords.lng,
    source: 'google_maps_link',
  };
}

async function reverseGeocodeServerCoords(
  lat: number,
  lng: number
): Promise<{
  formattedAddress: string;
  houseDetails: string;
  streetLocality: string;
  city: string;
  pinCode: string;
  source: string;
}> {
  const apiKey = getMapsApiKey();
  if (apiKey) {
    try {
      const url = `https://maps.googleapis.com/maps/api/geocode/json?latlng=${lat},${lng}&key=${encodeURIComponent(
        apiKey
      )}`;
      const geoRes = await fetch(url, { signal: AbortSignal.timeout(5000) });
      const data = (await geoRes.json()) as {
        status?: string;
        results?: {
          formatted_address: string;
          address_components: { long_name: string; types: string[] }[];
        }[];
      };
      if (data.status === 'OK' && data.results && data.results.length > 0) {
        const top = data.results[0];
        const comps = top.address_components || [];
        const findComp = (type: string) =>
          comps.find((c) => c.types.includes(type))?.long_name || '';
        const sublocality =
          findComp('sublocality_level_1') ||
          findComp('sublocality') ||
          findComp('neighborhood') ||
          findComp('route');
        const city =
          findComp('locality') ||
          findComp('administrative_area_level_2') ||
          findComp('administrative_area_level_1') ||
          '';
        return {
          formattedAddress: top.formatted_address,
          houseDetails: findComp('premise') || findComp('street_number') || '',
          streetLocality: sublocality || top.formatted_address.split(',')[0],
          city,
          pinCode: findComp('postal_code') || '',
          source: 'google_geocoding',
        };
      }
    } catch (err) {
      console.warn('Google reverse geocoding warning:', err);
    }
  }

  const label = `Google Maps Location (${lat.toFixed(5)}, ${lng.toFixed(5)})`;
  return {
    formattedAddress: label,
    houseDetails: '',
    streetLocality: label,
    city: '',
    pinCode: '',
    source: 'gps_coordinates',
  };
}

async function geocodeAddressServer(
  addressText: string,
  biasOrigin?: { lat: number; lng: number }
): Promise<{
  lat: number;
  lng: number;
  formattedAddress: string;
  source: 'google_geocoding' | 'osm_nominatim' | 'google_maps_link';
} | null> {
  const cleanQuery = addressText.trim();
  if (cleanQuery.length < 3) return null;

  if (
    /^-?\d{1,2}\.\d{3,}\s*,\s*-?\d{1,3}\.\d{3,}$/.test(cleanQuery) ||
    /(?:maps\.app\.goo\.gl|goo\.gl\/maps|google\.com\/maps|maps\.google\.)/i.test(
      cleanQuery
    )
  ) {
    const resolvedLink = await resolveGoogleMapsLinkServer(cleanQuery);
    if (resolvedLink) {
      return {
        lat: resolvedLink.lat,
        lng: resolvedLink.lng,
        formattedAddress: resolvedLink.formattedAddress,
        source: 'google_maps_link',
      };
    }
  }

  const apiKey = getMapsApiKey();
  if (apiKey) {
    try {
      const boundsParam =
        biasOrigin && isValidLatLng(biasOrigin.lat, biasOrigin.lng)
          ? `&bounds=${encodeURIComponent(
              `${biasOrigin.lat - 0.25},${biasOrigin.lng - 0.25}|${
                biasOrigin.lat + 0.25
              },${biasOrigin.lng + 0.25}`
            )}`
          : '';
      const url = `https://maps.googleapis.com/maps/api/geocode/json?address=${encodeURIComponent(
        cleanQuery
      )}&region=in${boundsParam}&key=${encodeURIComponent(apiKey)}`;
      const geoRes = await fetch(url, { signal: AbortSignal.timeout(5000) });
      if (geoRes.ok) {
        const data = (await geoRes.json()) as {
          status?: string;
          results?: {
            formatted_address?: string;
            geometry?: { location?: { lat?: number; lng?: number } };
          }[];
        };
        const top = data.results?.[0];
        const lat = top?.geometry?.location?.lat;
        const lng = top?.geometry?.location?.lng;
        if (data.status === 'OK' && isValidLatLng(lat, lng)) {
          return {
            lat: lat!,
            lng: lng!,
            formattedAddress: top?.formatted_address || cleanQuery,
            source: 'google_geocoding',
          };
        }
      }
    } catch (err) {
      console.warn('Google forward geocoding warning:', err);
    }
  }

  try {
    const viewboxParam =
      biasOrigin && isValidLatLng(biasOrigin.lat, biasOrigin.lng)
        ? `&viewbox=${biasOrigin.lng - 0.25},${biasOrigin.lat + 0.25},${
            biasOrigin.lng + 0.25
          },${biasOrigin.lat - 0.25}`
        : '';
    const osmUrl = `https://nominatim.openstreetmap.org/search?format=jsonv2&q=${encodeURIComponent(
      cleanQuery
    )}&countrycodes=in${viewboxParam}&limit=1`;
    const osmRes = await fetch(osmUrl, {
      headers: {
        'User-Agent': 'FusionFoodDeliveryApp/1.0 (care@fusionfood.in)',
      },
      signal: AbortSignal.timeout(5000),
    });
    if (osmRes.ok) {
      const results = (await osmRes.json()) as {
        lat?: string;
        lon?: string;
        display_name?: string;
      }[];
      const top = results?.[0];
      const lat = parseFloat(String(top?.lat ?? 'NaN'));
      const lng = parseFloat(String(top?.lon ?? 'NaN'));
      if (isValidLatLng(lat, lng)) {
        return {
          lat,
          lng,
          formattedAddress: top?.display_name || cleanQuery,
          source: 'osm_nominatim',
        };
      }
    }
  } catch (err) {
    console.warn('Nominatim forward geocoding warning:', err);
  }

  return null;
}

interface PlaceSearchCandidate {
  lat: number;
  lng: number;
  formattedAddress: string;
  streetLocality: string;
  city: string;
  pinCode: string;
  source: 'google_geocoding' | 'osm_nominatim' | 'google_maps_link';
}

async function searchPlacesServer(
  queryText: string,
  biasOrigin?: { lat: number; lng: number }
): Promise<PlaceSearchCandidate[]> {
  const cleanQuery = queryText.trim();
  if (cleanQuery.length < 2) return [];

  if (
    /^-?\d{1,2}\.\d{3,}\s*,\s*-?\d{1,3}\.\d{3,}$/.test(cleanQuery) ||
    /(?:maps\.app\.goo\.gl|goo\.gl\/maps|google\.com\/maps|maps\.google\.)/i.test(
      cleanQuery
    )
  ) {
    const resolvedLink = await resolveGoogleMapsLinkServer(cleanQuery);
    if (resolvedLink) {
      return [
        {
          lat: resolvedLink.lat,
          lng: resolvedLink.lng,
          formattedAddress: resolvedLink.formattedAddress,
          streetLocality: resolvedLink.streetLocality,
          city: resolvedLink.city,
          pinCode: resolvedLink.pinCode,
          source: 'google_maps_link',
        },
      ];
    }
  }

  const apiKey = getMapsApiKey();
  if (apiKey) {
    try {
      const boundsParam =
        biasOrigin && isValidLatLng(biasOrigin.lat, biasOrigin.lng)
          ? `&bounds=${encodeURIComponent(
              `${biasOrigin.lat - 0.35},${biasOrigin.lng - 0.35}|${
                biasOrigin.lat + 0.35
              },${biasOrigin.lng + 0.35}`
            )}`
          : '';
      const url = `https://maps.googleapis.com/maps/api/geocode/json?address=${encodeURIComponent(
        cleanQuery
      )}&region=in${boundsParam}&key=${encodeURIComponent(apiKey)}`;
      const geoRes = await fetch(url, { signal: AbortSignal.timeout(5000) });
      if (geoRes.ok) {
        const data = (await geoRes.json()) as {
          status?: string;
          results?: {
            formatted_address?: string;
            address_components?: { long_name: string; types: string[] }[];
            geometry?: { location?: { lat?: number; lng?: number } };
          }[];
        };
        if (data.status === 'OK' && Array.isArray(data.results)) {
          const candidates: PlaceSearchCandidate[] = [];
          for (const item of data.results.slice(0, 5)) {
            const lat = item.geometry?.location?.lat;
            const lng = item.geometry?.location?.lng;
            if (!isValidLatLng(lat, lng)) continue;
            const comps = item.address_components || [];
            const findComp = (type: string) =>
              comps.find((c) => c.types.includes(type))?.long_name || '';
            const formattedAddress = item.formatted_address || cleanQuery;
            candidates.push({
              lat: Number(lat),
              lng: Number(lng),
              formattedAddress,
              streetLocality:
                findComp('sublocality_level_1') ||
                findComp('neighborhood') ||
                findComp('route') ||
                formattedAddress.split(',')[0] ||
                cleanQuery,
              city:
                findComp('locality') ||
                findComp('administrative_area_level_2') ||
                '',
              pinCode: findComp('postal_code') || '',
              source: 'google_geocoding',
            });
          }
          if (candidates.length > 0) return candidates;
        }
      }
    } catch (err) {
      console.warn('Google place search warning:', err);
    }
  }

  const runNominatimSearch = async (bounded: boolean): Promise<PlaceSearchCandidate[]> => {
    try {
      const viewboxParam =
        bounded && biasOrigin && isValidLatLng(biasOrigin.lat, biasOrigin.lng)
          ? `&viewbox=${biasOrigin.lng - 0.35},${biasOrigin.lat + 0.35},${
              biasOrigin.lng + 0.35
            },${biasOrigin.lat - 0.35}&bounded=1`
          : biasOrigin && isValidLatLng(biasOrigin.lat, biasOrigin.lng)
          ? `&viewbox=${biasOrigin.lng - 0.35},${biasOrigin.lat + 0.35},${
              biasOrigin.lng + 0.35
            },${biasOrigin.lat - 0.35}`
          : '';
      const osmUrl = `https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&q=${encodeURIComponent(
        cleanQuery
      )}&countrycodes=in${viewboxParam}&limit=5`;
      const osmRes = await fetch(osmUrl, {
        headers: {
          'User-Agent': 'FusionFoodDeliveryApp/1.0 (care@fusionfood.in)',
        },
        signal: AbortSignal.timeout(5000),
      });
      if (!osmRes.ok) return [];
      const rows = (await osmRes.json()) as {
        lat?: string;
        lon?: string;
        display_name?: string;
        address?: {
          road?: string;
          neighbourhood?: string;
          suburb?: string;
          village?: string;
          town?: string;
          city?: string;
          state_district?: string;
          state?: string;
          postcode?: string;
        };
      }[];
      const candidates: PlaceSearchCandidate[] = [];
      for (const row of rows || []) {
        const lat = parseFloat(String(row.lat ?? 'NaN'));
        const lng = parseFloat(String(row.lon ?? 'NaN'));
        if (!isValidLatLng(lat, lng)) continue;
        const addr = row.address || {};
        const formattedAddress = row.display_name || cleanQuery;
        const streetLocality =
          addr.road ||
          addr.neighbourhood ||
          addr.suburb ||
          addr.village ||
          formattedAddress.split(',').slice(0, 2).join(', ');
        const city =
          addr.city ||
          addr.town ||
          addr.village ||
          addr.state_district ||
          addr.state ||
          '';
        candidates.push({
          lat,
          lng,
          formattedAddress,
          streetLocality,
          city,
          pinCode: addr.postcode || '',
          source: 'osm_nominatim',
        });
      }
      return candidates;
    } catch (err) {
      console.warn('Nominatim place search warning:', err);
      return [];
    }
  };

  const localResults = await runNominatimSearch(true);
  if (localResults.length > 0) return localResults;
  return await runNominatimSearch(false);
}

async function calculateRoadDistanceKm(
  origin: { lat: number; lng: number },
  destination: { lat: number; lng: number }
): Promise<{ distanceKm: number; source: 'google_routes' | 'osrm_road' | 'estimated_road' }> {
  const straightKm = haversineDistanceKm(
    origin.lat,
    origin.lng,
    destination.lat,
    destination.lng
  );
  if (straightKm < 0.05) {
    return { distanceKm: 0.1, source: 'google_routes' };
  }

  const apiKey = getMapsApiKey();
  if (apiKey) {
    try {
      const routesRes = await fetch(
        'https://routes.googleapis.com/directions/v2:computeRoutes',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Goog-Api-Key': apiKey,
            'X-Goog-FieldMask': 'routes.distanceMeters,routes.duration',
          },
          body: JSON.stringify({
            origin: {
              location: {
                latLng: { latitude: origin.lat, longitude: origin.lng },
              },
            },
            destination: {
              location: {
                latLng: {
                  latitude: destination.lat,
                  longitude: destination.lng,
                },
              },
            },
            travelMode: 'DRIVE',
            routingPreference: 'TRAFFIC_UNAWARE',
          }),
          signal: AbortSignal.timeout(5000),
        }
      );

      if (routesRes.ok) {
        const data = (await routesRes.json()) as {
          routes?: { distanceMeters?: number }[];
        };
        const meters = data.routes?.[0]?.distanceMeters;
        if (typeof meters === 'number' && Number.isFinite(meters) && meters > 0) {
          return {
            distanceKm: Math.round((meters / 1000) * 100) / 100,
            source: 'google_routes',
          };
        }
      }
    } catch (err) {
      console.warn('Google Routes API warning:', err);
    }
  }

  try {
    const osrmUrl = `https://router.project-osrm.org/route/v1/driving/${origin.lng},${origin.lat};${destination.lng},${destination.lat}?overview=false`;
    const osrmRes = await fetch(osrmUrl, {
      headers: {
        'User-Agent': 'FusionFoodDeliveryApp/1.0 (care@fusionfood.in)',
      },
      signal: AbortSignal.timeout(4500),
    });
    if (osrmRes.ok) {
      const data = (await osrmRes.json()) as {
        code?: string;
        routes?: { distance?: number }[];
      };
      const meters = data.routes?.[0]?.distance;
      if (
        data.code === 'Ok' &&
        typeof meters === 'number' &&
        Number.isFinite(meters) &&
        meters > 0
      ) {
        return {
          distanceKm: Math.round((meters / 1000) * 100) / 100,
          source: 'osrm_road',
        };
      }
    }
  } catch (err) {
    console.warn('OSRM road distance fallback warning:', err);
  }

  return {
    distanceKm: Math.round(straightKm * 1.25 * 100) / 100,
    source: 'estimated_road',
  };
}

function getGoogleOAuthConfig() {
  const clientId = (process.env.GOOGLE_CLIENT_ID || process.env.CLIENT_ID || '').trim();
  const clientSecret = (
    process.env.GOOGLE_CLIENT_SECRET ||
    process.env.CLIENT_SECRET ||
    ''
  ).trim();
  const isConfigured = Boolean(
    clientId &&
      clientSecret &&
      clientId !== 'YOUR_GOOGLE_OAUTH_CLIENT_ID' &&
      clientSecret !== 'YOUR_GOOGLE_OAUTH_CLIENT_SECRET'
  );
  return { clientId, clientSecret, isConfigured };
}

function getRedirectUri(req: Request): string {
  const protoHeader = req.headers['x-forwarded-proto'];
  const hostHeader = req.headers['x-forwarded-host'] || req.headers.host;
  const proto = Array.isArray(protoHeader)
    ? protoHeader[0]
    : protoHeader?.split(',')[0]?.trim() ||
      (req.hostname === 'localhost' ? 'http' : 'https');
  const host = Array.isArray(hostHeader)
    ? hostHeader[0]
    : hostHeader?.split(',')[0]?.trim();

  if (host) {
    return `${proto}://${host}/auth/callback`;
  }
  const vercelUrl = process.env.VERCEL_URL
    ? `https://${process.env.VERCEL_URL}`
    : '';
  const appUrl = (
    process.env.APP_URL ||
    vercelUrl ||
    'http://localhost:3000'
  ).replace(/\/$/, '');
  return `${appUrl}/auth/callback`;
}

export function createFusionApp() {
  if (process.env.NODE_ENV === 'production' || isServerlessRuntime()) {
    const missingProdSecrets: string[] = [];
    if (!(process.env.SESSION_SECRET || '').trim()) missingProdSecrets.push('SESSION_SECRET');
    if (!(process.env.CRON_SECRET || '').trim()) missingProdSecrets.push('CRON_SECRET');
    if (missingProdSecrets.length > 0) {
      console.warn(
        `[Fusion Security] Missing production env vars: ${missingProdSecrets.join(', ')}. Configure them before public launch.`
      );
    }
  }

  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '2mb' }));
  app.use(cookieParser());

  // Security headers compatible with iframe preview
  app.use((req: Request, res: Response, next: NextFunction) => {
    res.setHeader('Permissions-Policy', 'geolocation=*, microphone=(self)');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    if (req.path.startsWith('/api') || req.path.startsWith('/auth')) {
      res.setHeader('Cache-Control', 'no-store, max-age=0');
    }
    next();
  });

  // CSRF check for cookie-authenticated API mutations
  app.use('/api', (req: Request, res: Response, next: NextFunction) => {
    if (req.path === '/cron/cleanup') {
      next();
      return;
    }
    if (!verifySameOriginMutation(req)) {
      recordAuditLog({
        actorId: 'anonymous',
        actorEmail: '',
        actorRole: 'anonymous',
        action: 'CSRF_ORIGIN_BLOCKED',
        targetType: 'security',
        outcome: 'denied',
        details: `Blocked cross-origin ${req.method} ${req.path}`,
      });
      saveDatabase();
      res.status(403).json({ error: 'Cross-origin request rejected.' });
      return;
    }
    next();
  });

  // Sync from remote KV store on API / auth requests when configured (serverless persistence)
  app.use(['/api', '/auth/callback'], async (_req: Request, _res: Response, next: NextFunction) => {
    await syncDatabaseFromRemoteIfConfigured();
    next();
  });

  if (!isServerlessRuntime()) {
    // Run automatic 72h retention cleanup periodically in persistent Node deployments
    const timer = setInterval(pruneExpiredOrdersFromDb, 5 * 60 * 1000);
    timer.unref();
  }

  const authRateLimiter = createRateLimiter({
    windowMs: 60 * 1000,
    maxRequests: 30,
    keyPrefix: 'auth',
    message: 'Too many authentication attempts. Please wait a minute.',
  });
  const orderRateLimiter = createRateLimiter({
    windowMs: 60 * 1000,
    maxRequests: 30,
    keyPrefix: 'order',
    message: 'Too many order submissions. Please wait a moment.',
  });
  const geoRateLimiter = createRateLimiter({
    windowMs: 60 * 1000,
    maxRequests: 50,
    keyPrefix: 'geo',
  });

  // --- HEALTH CHECK ---
  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      runtime: isServerlessRuntime() ? 'vercel-serverless' : 'node-server',
      serverNowMs: Date.now(),
    });
  });

  // --- BOOTSTRAP & PUBLIC CONFIG ---
  app.get('/api/bootstrap', (req: Request, res: Response) => {
    pruneExpiredOrdersFromDb();
    const user = getAuthenticatedUser(req);
    let visitorId = getVerifiedVisitorId(req);
    let issuedVisitorToken: string | undefined;

    if (!user && !visitorId) {
      visitorId = `vis_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
      issuedVisitorToken = setVisitorCookies(res, visitorId, req);
    }

    const ownerId = user
      ? user.id
      : visitorId
      ? `visitor_${visitorId}`
      : '';

    const userAddresses = ownerId
      ? db.addresses.filter((a) => a.userId === ownerId)
      : [];

    const userOrders = pruneExpired24HourOrders(
      db.orders.filter((o) => {
        if (user) {
          return (
            o.userId === user.id ||
            (Boolean(o.customerEmail) &&
              normalizeEmail(o.customerEmail) === normalizeEmail(user.email))
          );
        }
        if (visitorId) {
          return (
            o.userId === `visitor_${visitorId}` || o.visitorId === visitorId
          );
        }
        return false;
      })
    );

    const { isConfigured, clientId } = getGoogleOAuthConfig();
    const serverNowMs = Date.now();
    const operatingStatus = getRestaurantOperatingStatus(serverNowMs);

    res.json({
      serverNowMs,
      operatingStatus,
      categories: FOOD_CATEGORIES,
      dishes: db.dishes,
      restaurants: db.restaurants,
      reviews: DEMO_CUSTOMER_REVIEWS,
      settings: db.settings,
      user: user ? sanitizeUserForClient(user) : null,
      visitorId: visitorId || undefined,
      visitorToken: issuedVisitorToken,
      addresses: userAddresses,
      orders: userOrders,
      authConfig: {
        firebaseConfigured: true,
        googleOAuthConfigured: isConfigured,
        googleClientId: isConfigured ? clientId : '',
        callbackUrl: getRedirectUri(req),
      },
      mapsConfig: {
        apiKey: getClientPublicMapsApiKey(),
      },
    });
  });

  // Authoritative IST Server Clock & Automatic Operating-Hours Status
  app.get('/api/time', (_req: Request, res: Response) => {
    const serverNowMs = Date.now();
    const operatingStatus = getRestaurantOperatingStatus(serverNowMs);
    res.json({
      serverNowMs,
      operatingStatus,
    });
  });

  // --- GOOGLE OAUTH 2.0 AUTHENTICATION ---
  app.get('/api/auth/google/url', authRateLimiter, (req: Request, res: Response) => {
    const { clientId, isConfigured } = getGoogleOAuthConfig();
    const redirectUri = getRedirectUri(req);

    if (!isConfigured) {
      res.status(400).json({
        error: 'GOOGLE_OAUTH_NOT_CONFIGURED',
        message:
          'Google OAuth Client ID and Client Secret are not yet configured in environment variables (GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET). You can sign in below with your name & Google email or place a Direct Order immediately without logging in.',
        redirectUri,
      });
      return;
    }

    const stateToken = createOAuthStateToken();
    appendSetCookieHeader(res, OAUTH_STATE_COOKIE_NAME, stateToken, {
      httpOnly: true,
      maxAgeMs: 10 * 60 * 1000,
      req,
    });

    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: 'openid email profile',
      access_type: 'offline',
      prompt: 'select_account',
      state: stateToken,
    });

    res.json({
      url: `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`,
      redirectUri,
    });
  });

  const oauthCallbackHandler = async (req: Request, res: Response) => {
    const code = typeof req.query.code === 'string' ? req.query.code : '';
    const state = typeof req.query.state === 'string' ? req.query.state : '';
    const cookieState =
      typeof req.cookies?.[OAUTH_STATE_COOKIE_NAME] === 'string'
        ? req.cookies[OAUTH_STATE_COOKIE_NAME]
        : '';

    clearCookieHeader(res, OAUTH_STATE_COOKIE_NAME, { httpOnly: true, req });

    const { clientId, clientSecret, isConfigured } = getGoogleOAuthConfig();
    const redirectUri = getRedirectUri(req);

    if (!code || !isConfigured) {
      res.status(400).send(`
        <html>
          <body style="background:#0D0907;color:#F9F4EF;font-family:sans-serif;padding:2rem;text-align:center;">
            <h3>Google OAuth Configuration Required</h3>
            <p>Please configure GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in your environment variables, or return to Fusion to order directly without signing in.</p>
            <a href="/" style="color:#F26522;font-weight:bold;">Return to Fusion</a>
          </body>
        </html>
      `);
      return;
    }

    if (
      !state ||
      !cookieState ||
      !timingSafeCompareStrings(state, cookieState) ||
      !verifyOAuthStateToken(state)
    ) {
      recordAuditLog({
        actorId: 'anonymous',
        actorEmail: '',
        actorRole: 'anonymous',
        action: 'OAUTH_STATE_MISMATCH',
        targetType: 'auth',
        outcome: 'denied',
        details: 'Rejected OAuth callback with missing or mismatched state token.',
      });
      await saveDatabaseAsync();
      res.status(403).send(`
        <html>
          <body style="background:#0D0907;color:#F9F4EF;font-family:sans-serif;padding:2rem;text-align:center;">
            <h3 style="color:#EF4444;">Invalid Sign-In State</h3>
            <p>Your sign-in session could not be verified. Please return to Fusion and try again.</p>
            <a href="/" style="color:#F26522;font-weight:bold;">Return to Fusion</a>
          </body>
        </html>
      `);
      return;
    }

    try {
      const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          code,
          client_id: clientId,
          client_secret: clientSecret,
          redirect_uri: redirectUri,
          grant_type: 'authorization_code',
        }),
      });

      if (!tokenRes.ok) {
        const errText = await tokenRes.text();
        throw new Error(`Token exchange failed: ${errText}`);
      }

      const tokenData = (await tokenRes.json()) as { access_token: string };
      const profileRes = await fetch(
        'https://www.googleapis.com/oauth2/v3/userinfo',
        {
          headers: { Authorization: `Bearer ${tokenData.access_token}` },
        }
      );

      if (!profileRes.ok) {
        throw new Error('Failed to fetch Google user profile');
      }

      const profile = (await profileRes.json()) as {
        sub: string;
        name: string;
        email: string;
        picture?: string;
      };

      const normalizedEmail = normalizeEmail(profile.email);
      let user = db.users.find((u) => normalizeEmail(u.email) === normalizedEmail);
      const nowIso = new Date().toISOString();

      if (user?.disabled) {
        await saveDatabaseAsync();
        res.status(403).send(`
          <html>
            <body style="background:#0D0907;color:#F9F4EF;font-family:sans-serif;padding:2rem;text-align:center;">
              <h3 style="color:#EF4444;">Account Disabled</h3>
              <p>This account is currently disabled.</p>
              <a href="/" style="color:#F26522;font-weight:bold;">Return to Fusion</a>
            </body>
          </html>
        `);
        return;
      }

      if (!user) {
        user = {
          id: `usr_${profile.sub || crypto.randomUUID().slice(0, 8)}`,
          name: profile.name || normalizedEmail.split('@')[0],
          email: normalizedEmail,
          phone: '',
          avatar: profile.picture || '',
          role: 'customer',
          authProvider: 'google',
          favouriteDishIds: [],
          createdAt: nowIso,
          lastActiveAt: nowIso,
        };
        db.users.push(user);
      } else {
        user.name = profile.name || user.name;
        user.avatar = profile.picture || user.avatar;
        user.role = 'customer';
        user.permissions = undefined;
        user.lastActiveAt = nowIso;
      }

      const sessionToken = createSignedSessionToken(user);
      db.sessions.push({
        token: sessionToken,
        userId: user.id,
        createdAt: nowIso,
        expiresAt: Date.now() + SESSION_DURATION_MS,
      });

      await saveDatabaseAsync();
      setSessionCookie(res, sessionToken, req);

      const safeTokenJson = JSON.stringify(sessionToken);

      res.send(`
        <html>
          <body style="background:#0D0907;color:#F9F4EF;font-family:sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;margin:0;">
            <script>
              var token = ${safeTokenJson};
              if (window.opener && !window.opener.closed) {
                window.opener.postMessage({ type: 'OAUTH_AUTH_SUCCESS', token: token }, window.location.origin);
                window.close();
              } else {
                window.location.href = '/';
              }
            </script>
            <div style="text-align:center;">
              <h2 style="color:#F26522;">Signed in to Fusion</h2>
              <p>Redirecting you back to Fusion...</p>
            </div>
          </body>
        </html>
      `);
    } catch (error) {
      console.error('OAuth callback error:', error);
      const msg = escapeHtml(
        error instanceof Error ? error.message : 'Unable to complete sign-in'
      );
      res.status(500).send(`
        <html>
          <body style="background:#0D0907;color:#F9F4EF;font-family:sans-serif;padding:2rem;text-align:center;">
            <h3 style="color:#EF4444;">Authentication Failed</h3>
            <p>${msg}</p>
            <a href="/" style="color:#F26522;font-weight:bold;">Return to Fusion</a>
          </body>
        </html>
      `);
    }
  };

  app.get(['/auth/callback', '/auth/callback/'], oauthCallbackHandler);

  // Customer-only Session Sign-In (supports Firebase Google Sign-In & Customer Name/Email Sign-In; zero admin/owner roles)
  app.post(
    '/api/auth/session-signin',
    authRateLimiter,
    async (req: Request, res: Response) => {
      const { email, name, phone, avatar, authProvider } = req.body as {
        email?: string;
        name?: string;
        phone?: string;
        avatar?: string;
        authProvider?: string;
      };

      const cleanEmail = normalizeEmail(email);
      if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
        res.status(400).json({ error: 'Please enter a valid Google email address.' });
        return;
      }

      const cleanName =
        (name || '').trim() ||
        cleanEmail
          .split('@')[0]
          .replace(/[._0-9]+/g, ' ')
          .replace(/\b\w/g, (l) => l.toUpperCase()) ||
        'Fusion Guest';

      const cleanAvatar =
        typeof avatar === 'string' && avatar.startsWith('https://')
          ? avatar.slice(0, 1000)
          : '';
      const resolvedAuthProvider =
        authProvider === 'google' ? 'google' : 'google_workspace_session';

      const nowIso = new Date().toISOString();
      let user = db.users.find((u) => normalizeEmail(u.email) === cleanEmail);
      if (user?.disabled) {
        res.status(403).json({ error: 'This customer account is disabled.' });
        return;
      }

      if (!user) {
        user = {
          id: `usr_${crypto.randomUUID().slice(0, 8)}`,
          name: cleanName.slice(0, 100),
          email: cleanEmail,
          phone: (phone || '').trim().slice(0, 30),
          avatar: cleanAvatar,
          role: 'customer',
          authProvider: resolvedAuthProvider,
          favouriteDishIds: [],
          createdAt: nowIso,
          lastActiveAt: nowIso,
        };
        db.users.push(user);
      } else {
        if (name && name.trim()) user.name = name.trim().slice(0, 100);
        if (phone && phone.trim()) user.phone = phone.trim().slice(0, 30);
        if (cleanAvatar) user.avatar = cleanAvatar;
        user.role = 'customer';
        user.permissions = undefined;
        user.lastActiveAt = nowIso;
      }

      const sessionToken = createSignedSessionToken(user);
      db.sessions.push({
        token: sessionToken,
        userId: user.id,
        createdAt: nowIso,
        expiresAt: Date.now() + SESSION_DURATION_MS,
      });
      await saveDatabaseAsync();
      setSessionCookie(res, sessionToken, req);

      const addresses = db.addresses.filter((a) => a.userId === user!.id);
      const orders = pruneExpired24HourOrders(
        db.orders.filter(
          (o) =>
            o.userId === user!.id ||
            (Boolean(o.customerEmail) &&
              normalizeEmail(o.customerEmail) === cleanEmail)
        )
      );

      res.json({
        user: sanitizeUserForClient(user),
        token: sessionToken,
        addresses,
        orders,
      });
    }
  );

  // Cookie Consent & Signed Anonymous Visitor Token Endpoint
  app.post('/api/auth/cookie-consent', (req: Request, res: Response) => {
    const existingVerifiedId = getVerifiedVisitorId(req);
    const finalVisitorId =
      existingVerifiedId ||
      `vis_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;

    const visitorToken = setVisitorCookies(res, finalVisitorId, req);
    res.json({
      cookieAccepted: true,
      visitorId: finalVisitorId,
      visitorToken,
    });
  });

  app.get('/api/auth/me', (req: Request, res: Response) => {
    const user = getAuthenticatedUser(req);
    if (!user) {
      res.status(401).json({ error: 'Not authenticated' });
      return;
    }
    const addresses = db.addresses.filter((a) => a.userId === user.id);
    const orders = pruneExpired24HourOrders(
      db.orders.filter(
        (o) =>
          o.userId === user.id ||
          (Boolean(o.customerEmail) &&
            normalizeEmail(o.customerEmail) === normalizeEmail(user.email))
      )
    );
    res.json({ user: sanitizeUserForClient(user), addresses, orders });
  });

  app.put('/api/auth/profile', async (req: Request, res: Response) => {
    const user = getAuthenticatedUser(req);
    if (!user) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    const { name, phone, favouriteDishIds } = req.body as {
      name?: string;
      phone?: string;
      favouriteDishIds?: string[];
    };
    if (typeof name === 'string' && name.trim().length >= 1) {
      user.name = name.trim().slice(0, 100);
    }
    if (typeof phone === 'string') {
      user.phone = phone.trim().slice(0, 30);
    }
    if (Array.isArray(favouriteDishIds)) {
      user.favouriteDishIds = favouriteDishIds
        .filter((id): id is string => typeof id === 'string')
        .slice(0, 100);
    }
    user.lastActiveAt = new Date().toISOString();
    await saveDatabaseAsync();
    res.json({ user: sanitizeUserForClient(user) });
  });

  app.post('/api/auth/logout', async (req: Request, res: Response) => {
    const bearerHeader = req.headers.authorization || '';
    const bearerToken = bearerHeader.startsWith('Bearer ')
      ? bearerHeader.slice(7).trim()
      : '';
    const token = bearerToken || req.cookies?.[SESSION_COOKIE_NAME];
    if (token) {
      revokeSessionToken(token);
      await saveDatabaseAsync();
    }
    clearSessionCookie(res, req);
    res.json({ success: true });
  });

  // --- SAVED ADDRESSES API (strictly isolated per user or HMAC-signed visitor) ---
  app.get('/api/addresses', (req: Request, res: Response) => {
    const user = getAuthenticatedUser(req);
    const ownerId = getEffectiveOwnerId(req, user);
    const addresses = ownerId
      ? db.addresses.filter((a) => a.userId === ownerId)
      : [];
    res.json({ addresses });
  });

  app.post('/api/addresses', async (req: Request, res: Response) => {
    const user = getAuthenticatedUser(req);
    let visitorId = getVerifiedVisitorId(req);
    let issuedVisitorToken: string | undefined;

    if (!user && !visitorId) {
      visitorId = `vis_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
      issuedVisitorToken = setVisitorCookies(res, visitorId, req);
    }

    const ownerId = user ? user.id : `visitor_${visitorId}`;

    const {
      label = 'Home',
      recipientName,
      phone = '',
      houseDetails = '',
      streetLocality = '',
      landmark = '',
      city = '',
      pinCode = '',
      formattedAddress: rawFormatted = '',
      lat = 0,
      lng = 0,
      isDefault = true,
    } = req.body;

    const finalRecipient = String(recipientName || user?.name || 'Customer').trim().slice(0, 100);
    const validation = validateIndianAddress({
      recipientName: finalRecipient,
      phone: typeof phone === 'string' ? phone : '',
      houseDetails: typeof houseDetails === 'string' ? houseDetails : '',
      streetLocality: String(streetLocality || rawFormatted || ''),
      city: typeof city === 'string' ? city : '',
      pinCode: typeof pinCode === 'string' ? pinCode : '',
      formattedAddress: typeof rawFormatted === 'string' ? rawFormatted : '',
    });

    if (!validation.valid) {
      res.status(400).json({ error: 'Invalid address fields', details: validation.errors });
      return;
    }

    if (isDefault) {
      db.addresses.forEach((a) => {
        if (a.userId === ownerId) a.isDefault = false;
      });
    }

    const formattedAddress =
      String(rawFormatted || '').trim() ||
      [
        String(houseDetails || '').trim(),
        String(streetLocality || '').trim(),
        String(city || '').trim()
          ? `${String(city || '').trim()}${
              String(pinCode || '').trim() ? ` - ${String(pinCode || '').trim()}` : ''
            }`
          : String(pinCode || '').trim(),
      ]
        .filter(Boolean)
        .join(', ');

    const parsedLat = Number(lat);
    const parsedLng = Number(lng);
    const hasValidCoords =
      Number.isFinite(parsedLat) &&
      Number.isFinite(parsedLng) &&
      !(Math.abs(parsedLat) < 1e-6 && Math.abs(parsedLng) < 1e-6);

    const nowIso = new Date().toISOString();
    const newAddr: SavedAddress = {
      id: `addr_${crypto.randomUUID().slice(0, 8)}`,
      userId: ownerId,
      visitorId: !user ? visitorId : undefined,
      label: ['Home', 'Work', 'Other'].includes(label) ? label : 'Home',
      recipientName: finalRecipient,
      phone: String(phone || user?.phone || '').trim().slice(0, 30),
      houseDetails: String(houseDetails || '').trim().slice(0, 200),
      streetLocality: String(streetLocality || formattedAddress).trim().slice(0, 300),
      landmark: String(landmark || '').trim().slice(0, 200),
      city: String(city || '').trim().slice(0, 100),
      pinCode: String(pinCode || '').trim().slice(0, 20),
      formattedAddress: formattedAddress.slice(0, 500),
      lat: hasValidCoords ? parsedLat : 0,
      lng: hasValidCoords ? parsedLng : 0,
      isDefault: Boolean(isDefault),
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    if (user) {
      user.lastActiveAt = nowIso;
      if (!user.phone && newAddr.phone) {
        user.phone = newAddr.phone;
      }
    }

    db.addresses.push(newAddr);
    await saveDatabaseAsync();
    res.status(201).json({
      address: newAddr,
      addresses: db.addresses.filter((a) => a.userId === ownerId),
      visitorId: !user ? visitorId : undefined,
      visitorToken: issuedVisitorToken,
    });
  });

  app.put('/api/addresses/:id', async (req: Request, res: Response) => {
    const user = getAuthenticatedUser(req);
    const ownerId = getEffectiveOwnerId(req, user);
    if (!ownerId) {
      res.status(401).json({ error: 'Authentication or active visitor session required.' });
      return;
    }

    const existing = db.addresses.find((a) => a.id === req.params.id);
    if (!existing) {
      res.status(404).json({ error: 'Address not found' });
      return;
    }
    if (existing.userId !== ownerId) {
      res.status(403).json({ error: 'Access Denied: You can only update your own address.' });
      return;
    }

    const {
      label = existing.label,
      recipientName = existing.recipientName,
      phone = existing.phone,
      houseDetails = existing.houseDetails,
      streetLocality = existing.streetLocality,
      landmark = existing.landmark,
      city = existing.city,
      pinCode = existing.pinCode,
      formattedAddress = existing.formattedAddress,
      lat = existing.lat,
      lng = existing.lng,
      isDefault = existing.isDefault,
    } = req.body;

    if (isDefault) {
      db.addresses.forEach((a) => {
        if (a.userId === ownerId) a.isDefault = false;
      });
    }

    existing.label = ['Home', 'Work', 'Other'].includes(label) ? label : existing.label;
    existing.recipientName = String(recipientName).trim().slice(0, 100);
    existing.phone = String(phone || '').trim().slice(0, 30);
    existing.houseDetails = String(houseDetails).trim().slice(0, 200);
    existing.streetLocality = String(streetLocality).trim().slice(0, 300);
    existing.landmark = String(landmark).trim().slice(0, 200);
    existing.city = String(city).trim().slice(0, 100);
    existing.pinCode = String(pinCode).trim().slice(0, 20);
    existing.formattedAddress =
      String(formattedAddress).trim().slice(0, 500) ||
      [existing.houseDetails, existing.streetLocality, existing.city, existing.pinCode]
        .filter(Boolean)
        .join(', ');
    existing.lat = Number(lat) || existing.lat;
    existing.lng = Number(lng) || existing.lng;
    existing.isDefault = Boolean(isDefault);
    existing.updatedAt = new Date().toISOString();

    await saveDatabaseAsync();
    res.json({
      address: existing,
      addresses: db.addresses.filter((a) => a.userId === ownerId),
    });
  });

  app.delete('/api/addresses/:id', async (req: Request, res: Response) => {
    const user = getAuthenticatedUser(req);
    const ownerId = getEffectiveOwnerId(req, user);
    if (!ownerId) {
      res.status(401).json({ error: 'Authentication or active visitor session required.' });
      return;
    }
    const existing = db.addresses.find((a) => a.id === req.params.id);
    if (existing && existing.userId !== ownerId) {
      res.status(403).json({ error: 'Access Denied: You can only delete your own address.' });
      return;
    }

    db.addresses = db.addresses.filter(
      (a) => !(a.id === req.params.id && a.userId === ownerId)
    );
    await saveDatabaseAsync();
    res.json({
      addresses: db.addresses.filter((a) => a.userId === ownerId),
    });
  });

  // --- SMART REVERSE GEOCODING PROXY ---
  app.get('/api/geocode/reverse', geoRateLimiter, async (req: Request, res: Response) => {
    const lat = parseFloat(String(req.query.lat ?? 'NaN'));
    const lng = parseFloat(String(req.query.lng ?? 'NaN'));
    const apiKey = getMapsApiKey();

    if (!Number.isFinite(lat) || !Number.isFinite(lng) || (lat === 0 && lng === 0)) {
      res.status(400).json({ error: 'Invalid GPS coordinates' });
      return;
    }

    if (apiKey) {
      try {
        const url = `https://maps.googleapis.com/maps/api/geocode/json?latlng=${lat},${lng}&key=${encodeURIComponent(
          apiKey
        )}`;
        const geoRes = await fetch(url, { signal: AbortSignal.timeout(5000) });
        const data = (await geoRes.json()) as {
          status: string;
          error_message?: string;
          results?: {
            formatted_address: string;
            address_components: {
              long_name: string;
              types: string[];
            }[];
          }[];
        };

        if (data.status === 'OK' && data.results && data.results.length > 0) {
          const top = data.results[0];
          const comps = top.address_components || [];
          const findComp = (type: string) =>
            comps.find((c) => c.types.includes(type))?.long_name || '';

          const sublocality =
            findComp('sublocality_level_1') ||
            findComp('sublocality') ||
            findComp('neighborhood') ||
            findComp('route');
          const city =
            findComp('locality') ||
            findComp('administrative_area_level_2') ||
            findComp('administrative_area_level_1') ||
            '';
          const pinCode = findComp('postal_code') || '';
          const premise = findComp('premise') || findComp('street_number') || '';

          res.json({
            formattedAddress: top.formatted_address,
            houseDetails: premise,
            streetLocality: sublocality || top.formatted_address.split(',')[0],
            city,
            pinCode,
            lat,
            lng,
            source: 'google_geocoding',
          });
          return;
        }
      } catch (err) {
        console.warn('Google reverse geocoding proxy warning:', err);
      }
    }

    try {
      const osmUrl = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(
        String(lat)
      )}&lon=${encodeURIComponent(String(lng))}&accept-language=en,hi`;
      const osmRes = await fetch(osmUrl, {
        headers: {
          'User-Agent': 'FusionFoodDeliveryApp/1.0 (care@fusionfood.in)',
        },
        signal: AbortSignal.timeout(5000),
      });
      if (osmRes.ok) {
        const osmData = (await osmRes.json()) as {
          display_name?: string;
          address?: {
            house_number?: string;
            building?: string;
            road?: string;
            neighbourhood?: string;
            suburb?: string;
            city_district?: string;
            city?: string;
            town?: string;
            village?: string;
            state_district?: string;
            state?: string;
            postcode?: string;
          };
        };
        if (osmData.display_name) {
          const addr = osmData.address || {};
          const houseDetails = [addr.building, addr.house_number]
            .filter(Boolean)
            .join(', ');
          const streetLocality = [
            addr.road,
            addr.neighbourhood,
            addr.suburb,
            addr.city_district,
          ]
            .filter(Boolean)
            .join(', ');
          const city =
            addr.city ||
            addr.town ||
            addr.village ||
            addr.state_district ||
            addr.state ||
            '';
          const pinCode = addr.postcode || '';

          res.json({
            formattedAddress: osmData.display_name,
            houseDetails,
            streetLocality:
              streetLocality || osmData.display_name.split(',').slice(0, 2).join(', '),
            city,
            pinCode,
            lat,
            lng,
            source: 'osm_nominatim',
          });
          return;
        }
      }
    } catch (osmErr) {
      console.warn('Nominatim reverse geocoding fallback warning:', osmErr);
    }

    try {
      const bdcUrl = `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${encodeURIComponent(
        String(lat)
      )}&longitude=${encodeURIComponent(String(lng))}&localityLanguage=en`;
      const bdcRes = await fetch(bdcUrl, { signal: AbortSignal.timeout(4500) });
      if (bdcRes.ok) {
        const bdc = (await bdcRes.json()) as {
          locality?: string;
          city?: string;
          principalSubdivision?: string;
          postcode?: string;
          countryName?: string;
        };
        const parts = [
          bdc.locality,
          bdc.city && bdc.city !== bdc.locality ? bdc.city : '',
          bdc.principalSubdivision,
          bdc.postcode,
        ].filter(Boolean);
        if (parts.length > 0) {
          const formatted = parts.join(', ');
          res.json({
            formattedAddress: formatted,
            houseDetails: '',
            streetLocality: bdc.locality || parts[0],
            city: bdc.city || bdc.principalSubdivision || '',
            pinCode: bdc.postcode || '',
            lat,
            lng,
            source: 'bigdatacloud',
          });
          return;
        }
      }
    } catch (bdcErr) {
      console.warn('BigDataCloud reverse geocoding fallback warning:', bdcErr);
    }

    const coordLabel = `GPS Location (${lat.toFixed(5)}, ${lng.toFixed(5)})`;
    res.json({
      formattedAddress: coordLabel,
      houseDetails: '',
      streetLocality: coordLabel,
      city: '',
      pinCode: '',
      lat,
      lng,
      source: 'gps_coordinates',
    });
  });

  // --- APPROXIMATE IP LOCATION FALLBACK ---
  app.get('/api/geocode/ip-location', geoRateLimiter, async (req: Request, res: Response) => {
    const rawForwarded = String(req.headers['x-forwarded-for'] || '');
    const candidateIps = [
      ...rawForwarded.split(',').map((s) => s.trim()),
      String(req.ip || '').replace(/^::ffff:/, ''),
    ].filter(Boolean);

    const isPrivateIp = (ip: string) =>
      ip === '127.0.0.1' ||
      ip === '::1' ||
      ip.startsWith('10.') ||
      ip.startsWith('192.168.') ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(ip);

    const clientIp = candidateIps.find((ip) => !isPrivateIp(ip)) || '';

    try {
      const targetUrl = clientIp
        ? `https://ipwho.is/${encodeURIComponent(clientIp)}`
        : 'https://ipwho.is/';
      const ipRes = await fetch(targetUrl, { signal: AbortSignal.timeout(4000) });
      if (ipRes.ok) {
        const data = (await ipRes.json()) as {
          success?: boolean;
          latitude?: number;
          longitude?: number;
          city?: string;
          region?: string;
          postal?: string;
          country?: string;
        };
        if (
          data.success !== false &&
          typeof data.latitude === 'number' &&
          typeof data.longitude === 'number'
        ) {
          const formatted = [data.city, data.region, data.postal, data.country]
            .filter(Boolean)
            .join(', ');
          res.json({
            lat: data.latitude,
            lng: data.longitude,
            city: data.city || '',
            pinCode: data.postal || '',
            formattedAddress: formatted,
            source: 'ipwhois',
          });
          return;
        }
      }
    } catch {
      // Fall through to geojs
    }

    try {
      const geoJsUrl = clientIp
        ? `https://get.geojs.io/v1/ip/geo/${encodeURIComponent(clientIp)}.json`
        : 'https://get.geojs.io/v1/ip/geo.json';
      const geoRes = await fetch(geoJsUrl, { signal: AbortSignal.timeout(4000) });
      if (geoRes.ok) {
        const data = (await geoRes.json()) as {
          latitude?: string;
          longitude?: string;
          city?: string;
          region?: string;
          country?: string;
        };
        const lat = parseFloat(String(data.latitude || 'NaN'));
        const lng = parseFloat(String(data.longitude || 'NaN'));
        if (Number.isFinite(lat) && Number.isFinite(lng)) {
          res.json({
            lat,
            lng,
            city: data.city || '',
            pinCode: '',
            formattedAddress: [data.city, data.region, data.country]
              .filter(Boolean)
              .join(', '),
            source: 'geojs',
          });
          return;
        }
      }
    } catch {
      // Unavailable
    }

    res.status(503).json({ error: 'Could not determine approximate network location' });
  });

  // --- FORWARD PLACE SEARCH (Google Geocoding / OSM Nominatim) ---
  app.get('/api/geocode/search', geoRateLimiter, async (req: Request, res: Response) => {
    const queryText = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    if (queryText.length < 2 || queryText.length > 200) {
      res.status(400).json({ error: 'Search query must be between 2 and 200 characters.', results: [] });
      return;
    }
    const results = await searchPlacesServer(queryText, db.deliveryOrigin);
    res.json({ results });
  });

  // --- GOOGLE MAPS SHARE LINK / COORDINATES RESOLVER ---
  app.post('/api/geocode/resolve-link', geoRateLimiter, async (req: Request, res: Response) => {
    const input = typeof req.body?.input === 'string' ? req.body.input.trim() : '';
    if (!input || input.length > 1000) {
      res.status(400).json({ error: 'Please paste a valid Google Maps link or coordinates.' });
      return;
    }
    const resolved = await resolveGoogleMapsLinkServer(input);
    if (!resolved) {
      res.status(400).json({
        error:
          'Could not extract exact coordinates from that Google Maps link. Please copy the Share link from Google Maps or tap directly on the map.',
      });
      return;
    }
    res.json(resolved);
  });

  // --- SMART DELIVERY DISTANCE & MINIMUM ORDER CHECK ---
  app.post('/api/delivery/check', geoRateLimiter, async (req: Request, res: Response) => {
    const rawSubtotal = Number(req.body?.subtotal ?? 0);
    const subtotal = Number.isFinite(rawSubtotal) ? Math.max(0, rawSubtotal) : 0;
    const rawLat = req.body?.lat;
    const rawLng = req.body?.lng;
    const addressText =
      typeof req.body?.addressText === 'string'
        ? req.body.addressText.trim()
        : '';

    let destLat: number | null = null;
    let destLng: number | null = null;
    let resolvedAddress = addressText;
    let coordSource:
      | 'gps'
      | 'google_geocoding'
      | 'osm_nominatim'
      | 'google_maps_link'
      | 'none' = 'none';

    const usableIncomingCoords =
      isValidLatLng(rawLat, rawLng) &&
      !isLegacyBengaluruPlaceholder(rawLat, rawLng, addressText);

    if (usableIncomingCoords) {
      destLat = Number(rawLat);
      destLng = Number(rawLng);
      coordSource = 'gps';
    } else if (addressText.length >= 3) {
      const geocoded = await geocodeAddressServer(addressText, db.deliveryOrigin);
      if (geocoded) {
        destLat = geocoded.lat;
        destLng = geocoded.lng;
        resolvedAddress = geocoded.formattedAddress;
        coordSource = geocoded.source;
      }
    }

    if (destLat === null || destLng === null) {
      const evaluation = evaluateDeliveryEligibility({
        subtotal,
        distanceKm: null,
        config: db.settings.deliveryDistanceConfig,
      });
      res.json({
        ...evaluation,
        distanceSource: null,
        coordSource,
        resolvedCoords: null,
        resolvedAddress: resolvedAddress || null,
        locationError:
          addressText.length >= 3
            ? 'Could not locate that address on Google Maps. Please select your pin on the map or use "Use My Current Location".'
            : null,
      });
      return;
    }

    const road = await calculateRoadDistanceKm(db.deliveryOrigin, {
      lat: destLat,
      lng: destLng,
    });
    const evaluation = evaluateDeliveryEligibility({
      subtotal,
      distanceKm: road.distanceKm,
      config: db.settings.deliveryDistanceConfig,
    });

    res.json({
      ...evaluation,
      distanceSource: road.source,
      coordSource,
      resolvedCoords: { lat: destLat, lng: destLng },
      resolvedAddress: resolvedAddress || null,
      locationError: null,
    });
  });

  const recentOrderSubmissionKeys = new Map<
    string,
    { orderId: string; createdAtMs: number }
  >();

  // --- ORDERS API ---
  app.post('/api/orders', orderRateLimiter, async (req: Request, res: Response) => {
    pruneExpiredOrdersFromDb();

    if (!db.settings.isAcceptingOrders) {
      res.status(403).json({
        code: 'ORDERING_PAUSED',
        error: 'Online ordering is temporarily paused by Fusion Restaurant.',
      });
      return;
    }

    const serverNowMs = Date.now();
    const operatingStatus = getRestaurantOperatingStatus(serverNowMs);
    if (!operatingStatus.isOpen) {
      res.status(403).json({
        code: 'RESTAURANT_CLOSED',
        error: operatingStatus.bannerSubtext,
        headline: operatingStatus.bannerHeadline,
        operatingStatus,
      });
      return;
    }

    const user = getAuthenticatedUser(req);
    let visitorId = getVerifiedVisitorId(req);
    let issuedVisitorToken: string | undefined;

    if (!user && !visitorId) {
      visitorId = `vis_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
      issuedVisitorToken = setVisitorCookies(res, visitorId, req);
    }

    const ownerId = user ? user.id : `visitor_${visitorId}`;

    const {
      customerName: rawCustomerName,
      customerPhone: rawCustomerPhone = '',
      adminWhatsappNumber: rawAdminWhatsappNumber,
      items,
      addressId,
      addressText: rawAddressText,
      addressPayload,
      specialInstructions = '',
      paymentMethod = 'Cash on Delivery',
      isDirectOrder = false,
      estimatedDeliveryMinutes: requestedDeliveryMins,
      clientOrderKey: rawClientOrderKey = '',
    } = req.body;

    // Never allow client requests to overwrite or redirect the official WhatsApp dispatch numbers
    if (
      rawAdminWhatsappNumber !== undefined &&
      String(rawAdminWhatsappNumber || '').trim() !== ''
    ) {
      const attempted = normalizeWhatsAppNumber(String(rawAdminWhatsappNumber));
      const allowedPrimary = normalizeWhatsAppNumber(db.settings.whatsappNumber);
      const allowedSecondary = normalizeWhatsAppNumber(
        db.settings.secondaryWhatsappNumber || ''
      );
      if (
        attempted &&
        attempted !== allowedPrimary &&
        attempted !== allowedSecondary
      ) {
        recordAuditLog({
          actorId: user?.id || ownerId,
          actorEmail: user?.email || '',
          actorRole: user?.role || 'anonymous',
          action: 'WHATSAPP_REDIRECT_OVERRIDE_IGNORED',
          targetType: 'security',
          outcome: 'denied',
          details: `Blocked attempt in /api/orders to supply WhatsApp number ${attempted}; enforced server setting.`,
        });
      }
    }

    const cleanClientOrderKey =
      typeof rawClientOrderKey === 'string'
        ? rawClientOrderKey.trim().slice(0, 120)
        : '';
    if (cleanClientOrderKey) {
      for (const [k, entry] of recentOrderSubmissionKeys.entries()) {
        if (serverNowMs - entry.createdAtMs > 5 * 60 * 1000) {
          recentOrderSubmissionKeys.delete(k);
        }
      }
      const scopedDedupKey = `${ownerId}::${cleanClientOrderKey}`;
      const existingEntry = recentOrderSubmissionKeys.get(scopedDedupKey);
      if (existingEntry) {
        const existingOrder = db.orders.find(
          (o) => o.id === existingEntry.orderId && o.userId === ownerId
        );
        if (existingOrder) {
          res.status(200).json({
            order: existingOrder,
            whatsappUrl: existingOrder.whatsappUrl,
            assignedWhatsappNumber:
              existingOrder.assignedWhatsappNumber || db.settings.whatsappNumber,
            whatsappMessage: existingOrder.whatsappMessage,
            visitorId: !user ? visitorId : undefined,
            visitorToken: issuedVisitorToken,
            duplicatePrevented: true,
            whatsappConfigured:
              Boolean(db.settings.whatsappNumber) &&
              db.settings.whatsappNumber !== 'YOUR_PRIVATE_NUMBER',
          });
          return;
        }
      }
    }

    if (!Array.isArray(items) || items.length === 0 || items.length > 50) {
      res.status(400).json({ error: 'Please select at least one food item.' });
      return;
    }

    const customerName = String(
      rawCustomerName || addressPayload?.recipientName || user?.name || ''
    )
      .trim()
      .slice(0, 100);

    if (!customerName) {
      res.status(400).json({
        error: 'Please enter your name.',
      });
      return;
    }

    let deliveryAddress: SavedAddress | undefined = addressId
      ? db.addresses.find((a) => a.id === addressId && a.userId === ownerId)
      : undefined;

    if (addressId && !deliveryAddress) {
      const foreignAddr = db.addresses.find((a) => a.id === addressId);
      if (foreignAddr) {
        res.status(403).json({ error: 'Access Denied: Address does not belong to you.' });
        return;
      }
    }

    const candidateAddressText =
      String(rawAddressText || '').trim() ||
      String(addressPayload?.formattedAddress || '').trim() ||
      [
        addressPayload?.houseDetails,
        addressPayload?.streetLocality,
        addressPayload?.city,
        addressPayload?.pinCode,
      ]
        .filter(Boolean)
        .join(', ')
        .trim() ||
      deliveryAddress?.formattedAddress ||
      deliveryAddress?.streetLocality ||
      '';

    const incomingValidCoords =
      isValidLatLng(addressPayload?.lat, addressPayload?.lng) &&
      !isLegacyBengaluruPlaceholder(
        addressPayload?.lat,
        addressPayload?.lng,
        candidateAddressText
      )
        ? {
            lat: Number(addressPayload.lat),
            lng: Number(addressPayload.lng),
          }
        : null;

    let resolvedCustomerCoords: { lat: number; lng: number } | null =
      incomingValidCoords ||
      (deliveryAddress &&
      isValidLatLng(deliveryAddress.lat, deliveryAddress.lng) &&
      !isLegacyBengaluruPlaceholder(
        deliveryAddress.lat,
        deliveryAddress.lng,
        candidateAddressText
      )
        ? { lat: deliveryAddress.lat, lng: deliveryAddress.lng }
        : null);

    if (!resolvedCustomerCoords && candidateAddressText.length >= 3) {
      const geocoded = await geocodeAddressServer(
        candidateAddressText,
        db.deliveryOrigin
      );
      if (geocoded) {
        resolvedCustomerCoords = { lat: geocoded.lat, lng: geocoded.lng };
      }
    }

    const nowIso = new Date().toISOString();

    if (!deliveryAddress && rawAddressText && String(rawAddressText).trim().length >= 3) {
      const cleanAddressText = String(rawAddressText).trim().slice(0, 500);
      deliveryAddress = {
        id: `addr_${crypto.randomUUID().slice(0, 8)}`,
        userId: ownerId,
        visitorId: !user ? visitorId : undefined,
        label: 'Home',
        recipientName: customerName,
        phone: String(rawCustomerPhone || user?.phone || '').trim().slice(0, 30),
        houseDetails: '',
        streetLocality: cleanAddressText,
        landmark: '',
        city: '',
        pinCode: '',
        formattedAddress: cleanAddressText,
        lat: resolvedCustomerCoords?.lat ?? 0,
        lng: resolvedCustomerCoords?.lng ?? 0,
        isDefault: true,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      db.addresses.push(deliveryAddress);
    } else if (!deliveryAddress && addressPayload) {
      const validation = validateIndianAddress({
        recipientName: customerName,
        phone: typeof addressPayload.phone === 'string' ? addressPayload.phone : '',
        houseDetails: typeof addressPayload.houseDetails === 'string' ? addressPayload.houseDetails : '',
        streetLocality: typeof addressPayload.streetLocality === 'string' ? addressPayload.streetLocality : '',
        city: typeof addressPayload.city === 'string' ? addressPayload.city : '',
        pinCode: typeof addressPayload.pinCode === 'string' ? addressPayload.pinCode : '',
        formattedAddress: typeof addressPayload.formattedAddress === 'string' ? addressPayload.formattedAddress : '',
      });
      if (!validation.valid) {
        res.status(400).json({
          error: 'Please enter your delivery address.',
          details: validation.errors,
        });
        return;
      }
      const formattedAddr =
        String(addressPayload.formattedAddress || '').trim() ||
        [
          String(addressPayload.houseDetails || '').trim(),
          String(addressPayload.streetLocality || '').trim(),
          String(addressPayload.city || '').trim(),
          String(addressPayload.pinCode || '').trim(),
        ]
          .filter(Boolean)
          .join(', ');

      deliveryAddress = {
        id: `addr_${crypto.randomUUID().slice(0, 8)}`,
        userId: ownerId,
        visitorId: !user ? visitorId : undefined,
        label: ['Home', 'Work', 'Other'].includes(addressPayload.label)
          ? addressPayload.label
          : 'Home',
        recipientName: customerName,
        phone: String(addressPayload.phone || rawCustomerPhone || user?.phone || '')
          .trim()
          .slice(0, 30),
        houseDetails: String(addressPayload.houseDetails || '').trim().slice(0, 200),
        streetLocality: String(addressPayload.streetLocality || formattedAddr)
          .trim()
          .slice(0, 300),
        landmark: String(addressPayload.landmark || '').trim().slice(0, 200),
        city: String(addressPayload.city || '').trim().slice(0, 100),
        pinCode: String(addressPayload.pinCode || '').trim().slice(0, 20),
        formattedAddress: formattedAddr.slice(0, 500),
        lat: resolvedCustomerCoords?.lat ?? 0,
        lng: resolvedCustomerCoords?.lng ?? 0,
        isDefault: true,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      db.addresses.push(deliveryAddress);
    }

    if (!deliveryAddress) {
      res.status(400).json({
        error: 'Please provide a delivery address.',
      });
      return;
    }

    // Authoritative server-side pricing validation — ignores client-supplied unitPrice/totals
    let computedDeliveryMinutes = Number(requestedDeliveryMins) || 0;
    const validatedOrderItems: OrderRecord['items'] = [];

    for (const rawItem of items) {
      if (!rawItem || typeof rawItem !== 'object') {
        res.status(400).json({ error: 'Invalid order item entry.' });
        return;
      }
      const dishId = String(rawItem.dishId || '').trim();
      const rawQty = Number(rawItem.quantity);
      if (!Number.isFinite(rawQty) || rawQty < 1 || rawQty > 50 || Math.floor(rawQty) !== rawQty) {
        res.status(400).json({ error: 'Item quantity must be between 1 and 50.' });
        return;
      }
      const quantity = rawQty;

      const specialItem = SERVER_SPECIAL_ITEMS[dishId];
      if (specialItem) {
        validatedOrderItems.push({
          dishId: specialItem.id,
          dishName: specialItem.name,
          isVeg: specialItem.isVeg,
          quantity,
          unitPrice: specialItem.price,
          lineTotal: specialItem.price * quantity,
          image: specialItem.image,
          customizationSummary: String(rawItem.customizationSummary || '').slice(0, 200),
        });
        continue;
      }

      const dish = db.dishes.find((d) => d.id === dishId);
      if (!dish) {
        res.status(400).json({ error: `Unknown menu item: ${dishId || 'empty'}` });
        return;
      }
      if (!dish.available) {
        res.status(400).json({ error: `${dish.name} is currently unavailable.` });
        return;
      }

      const restaurant = db.restaurants.find((r) => r.id === dish.restaurantId);
      if (!computedDeliveryMinutes) {
        computedDeliveryMinutes = parseDeliveryMinutes(
          dish.prepTimeMinutes || restaurant?.deliveryEstimate,
          30
        );
      }

      const requestedPortion =
        rawItem.portion === 'Half' || rawItem.portion === 'Full'
          ? (rawItem.portion as 'Half' | 'Full')
          : undefined;
      const portion =
        requestedPortion ||
        (typeof dish.halfPrice === 'number' && typeof dish.fullPrice === 'number'
          ? ('Half' as const)
          : undefined);

      const extraCheese = Boolean(
        rawItem.extraCheese && dish.customizationConfig?.allowExtraCheese
      );

      const requestedAddonIds: string[] = Array.isArray(rawItem.selectedAddonIds)
        ? rawItem.selectedAddonIds.filter((id: unknown): id is string => typeof id === 'string')
        : [];
      const availableAddons = dish.customizationConfig?.availableAddons || [];
      const selectedAddons = availableAddons.filter((addon) =>
        requestedAddonIds.includes(addon.id)
      );

      const spiceLevel =
        rawItem.spiceLevel &&
        ['Mild', 'Medium', 'Spicy', 'Extra Fiery'].includes(String(rawItem.spiceLevel))
          ? rawItem.spiceLevel
          : undefined;

      const customization = {
        portion,
        spiceLevel,
        extraCheese,
        selectedAddons,
        specialInstructions:
          typeof rawItem.itemInstructions === 'string'
            ? rawItem.itemInstructions.trim().slice(0, 140)
            : undefined,
      };

      const unitPrice = calculateItemUnitPrice(dish, customization);
      const summary =
        formatCustomizationSummary(customization) ||
        String(rawItem.customizationSummary || '').slice(0, 200);

      validatedOrderItems.push({
        dishId: dish.id,
        dishName: dish.name,
        isVeg: Boolean(dish.isVeg),
        quantity,
        unitPrice,
        lineTotal: unitPrice * quantity,
        image: dish.image,
        customizationSummary: summary.slice(0, 200),
        portion,
        extraCheese: extraCheese || undefined,
        selectedAddonIds:
          selectedAddons.length > 0 ? selectedAddons.map((a) => a.id) : undefined,
      });
    }

    if (!computedDeliveryMinutes) {
      computedDeliveryMinutes = 30;
    }

    const subtotal = validatedOrderItems.reduce((sum, i) => sum + i.lineTotal, 0);

    let verifiedDistanceKm: number | null = null;
    let verifiedDistanceSource: string | undefined;

    if (resolvedCustomerCoords) {
      const road = await calculateRoadDistanceKm(
        db.deliveryOrigin,
        resolvedCustomerCoords
      );
      verifiedDistanceKm = road.distanceKm;
      verifiedDistanceSource = road.source;
      deliveryAddress.lat = resolvedCustomerCoords.lat;
      deliveryAddress.lng = resolvedCustomerCoords.lng;
      deliveryAddress.updatedAt = nowIso;
    }

    const eligibility = evaluateDeliveryEligibility({
      subtotal,
      distanceKm: verifiedDistanceKm,
      config: db.settings.deliveryDistanceConfig,
    });

    if (!eligibility.eligible) {
      res.status(400).json({
        error: eligibility.messageEn,
        code: eligibility.reason.toUpperCase(),
        eligibility,
      });
      return;
    }

    // Delivery charges & taxes are permanently disabled — total equals food subtotal
    const deliveryFee = 0;
    const tax = 0;
    const discount = 0;
    const total = Math.max(0, subtotal - discount);

    const isOnlineUpiPayment =
      paymentMethod === 'Online Payment (UPI)' ||
      paymentMethod === 'UPI Instant Pay';
    if (isOnlineUpiPayment && !db.settings.upiEnabled) {
      res.status(400).json({ error: 'Online UPI payment is currently disabled.' });
      return;
    }
    if (!isOnlineUpiPayment && !db.settings.codEnabled) {
      res.status(400).json({ error: 'Cash on Delivery is currently disabled.' });
      return;
    }

    let orderId = `FSN-${crypto.randomInt(100000, 999999)}`;
    while (db.orders.some((o) => o.id === orderId)) {
      orderId = `FSN-${crypto.randomInt(100000, 999999)}`;
    }
    const customerPhone = String(
      rawCustomerPhone || deliveryAddress.phone || user?.phone || ''
    )
      .trim()
      .slice(0, 30);

    const normalizedPaymentMethod = isOnlineUpiPayment
      ? 'Online Payment (UPI)'
      : 'Cash on Delivery';

    const cleanSpecialInstructions = String(specialInstructions || '')
      .trim()
      .slice(0, 400);

    const whatsappMessage = generateWhatsAppOrderMessage({
      orderId,
      customerName,
      customerPhone,
      items: validatedOrderItems.map((i) => ({
        name: i.dishName,
        quantity: i.quantity,
        unitPrice: i.unitPrice,
        customizationSummary: i.customizationSummary,
      })),
      address: deliveryAddress,
      deliveryDistanceKm: verifiedDistanceKm,
      specialInstructions: cleanSpecialInstructions,
      subtotal,
      deliveryFee,
      tax,
      discount,
      total,
      paymentMethod: normalizedPaymentMethod,
      estimatedDeliveryMinutes: computedDeliveryMinutes,
      orderDate: nowIso,
    });

    // Alternate consecutive orders cleanly between official primary (919664253541)
    // and secondary (918678819788) restaurant WhatsApp numbers.
    const currentSequence =
      typeof db.whatsappDispatchSequence === 'number' &&
      Number.isFinite(db.whatsappDispatchSequence) &&
      db.whatsappDispatchSequence >= 0
        ? Math.floor(db.whatsappDispatchSequence)
        : 0;
    const whatsappDispatch = selectNextAlternatingWhatsAppNumber(
      currentSequence,
      db.settings.whatsappNumber,
      db.settings.secondaryWhatsappNumber
    );
    db.whatsappDispatchSequence = whatsappDispatch.nextSequenceIndex;
    const assignedWhatsappNumber = whatsappDispatch.whatsappNumber;

    const whatsappUrl = buildWhatsAppClickToChatUrl(
      assignedWhatsappNumber,
      whatsappMessage
    );

    const newOrder: OrderRecord = {
      id: orderId,
      userId: ownerId,
      visitorId: !user ? visitorId : undefined,
      hiddenFromHistory: false,
      customerName,
      customerEmail: user?.email || '',
      customerPhone: customerPhone || 'Not required (Direct Order)',
      items: validatedOrderItems,
      address: deliveryAddress,
      specialInstructions: cleanSpecialInstructions,
      subtotal,
      deliveryFee,
      tax,
      discount,
      total,
      paymentMethod: normalizedPaymentMethod,
      // Payment verification strictly controlled by authorized staff/owner
      paymentStatus: 'Pending Collection',
      paymentVerificationStatus: isOnlineUpiPayment
        ? 'Awaiting Payment Screenshot'
        : undefined,
      deliveryDistanceKm: verifiedDistanceKm ?? undefined,
      eligibleDistanceKm: eligibility.maxEligibleDistanceKm,
      distanceSource: verifiedDistanceSource,
      deliveryEligibilityStatus: 'Eligible',
      confirmationStatus: isOnlineUpiPayment
        ? 'Pending WhatsApp Confirmation'
        : 'Confirmed by Restaurant',
      stage: 'Order Placed',
      estimatedDeliveryMinutes: computedDeliveryMinutes,
      whatsappMessage,
      whatsappUrl,
      assignedWhatsappNumber,
      createdAt: nowIso,
      updatedAt: nowIso,
      statusHistory: [
        {
          stage: 'Order Placed',
          timestamp: nowIso,
          note: isOnlineUpiPayment
            ? 'Online Payment (UPI) order placed. Awaiting payment screenshot verification on WhatsApp.'
            : 'Your order is confirmed. Wait for delivery.',
        },
      ],
    };

    if (user) {
      user.lastActiveAt = nowIso;
    }

    db.orders.unshift(newOrder);
    if (cleanClientOrderKey) {
      recentOrderSubmissionKeys.set(`${ownerId}::${cleanClientOrderKey}`, {
        orderId: newOrder.id,
        createdAtMs: serverNowMs,
      });
    }
    await saveDatabaseAsync();

    res.status(201).json({
      order: newOrder,
      whatsappUrl,
      assignedWhatsappNumber,
      whatsappSlot: whatsappDispatch.slot,
      whatsappMessage,
      visitorId: !user ? visitorId : undefined,
      visitorToken: issuedVisitorToken,
      eligibility,
      whatsappConfigured:
        Boolean(assignedWhatsappNumber) &&
        assignedWhatsappNumber !== 'YOUR_PRIVATE_NUMBER',
    });
  });

  app.delete('/api/orders/:id/history', async (req: Request, res: Response) => {
    const user = getAuthenticatedUser(req);
    const verifiedVisitorId = getVerifiedVisitorId(req);

    if (!user && !verifiedVisitorId) {
      res.status(401).json({ error: 'Authentication or active visitor session required.' });
      return;
    }

    const order = db.orders.find(
      (o) => o.id.toLowerCase() === req.params.id.toLowerCase()
    );
    if (!order) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }

    if (!canAccessOrder(order, user, verifiedVisitorId)) {
      recordAuditLog({
        actorId: user?.id || `visitor_${verifiedVisitorId}`,
        actorEmail: user?.email || '',
        actorRole: user?.role || 'anonymous',
        action: 'CROSS_CUSTOMER_ORDER_HIDE_BLOCKED',
        targetType: 'order',
        targetId: order.id,
        outcome: 'denied',
        details: `Blocked attempt to hide order ${order.id} owned by another customer.`,
      });
      await saveDatabaseAsync();
      res.status(403).json({
        error: 'Access Denied: You can only manage your own order history.',
      });
      return;
    }

    order.hiddenFromHistory = true;
    await saveDatabaseAsync();
    res.json({
      success: true,
      orderId: req.params.id,
      message:
        'Order permanently deleted from History while the order remains active.',
    });
  });

  app.get('/api/orders/:id', async (req: Request, res: Response) => {
    const user = getAuthenticatedUser(req);
    const verifiedVisitorId = getVerifiedVisitorId(req);

    const order = db.orders.find(
      (o) => o.id.toLowerCase() === req.params.id.toLowerCase()
    );
    if (!order) {
      if (!user && !verifiedVisitorId) {
        res.status(401).json({
          error: 'Please sign in or use the browser you ordered from to track orders.',
        });
        return;
      }
      res.status(404).json({ error: 'Order not found. Please check your Order ID.' });
      return;
    }

    if (!canAccessOrder(order, user, verifiedVisitorId)) {
      recordAuditLog({
        actorId: user?.id || (verifiedVisitorId ? `visitor_${verifiedVisitorId}` : 'anonymous'),
        actorEmail: user?.email || '',
        actorRole: user?.role || 'anonymous',
        action: 'CROSS_CUSTOMER_ORDER_READ_BLOCKED',
        targetType: 'order',
        targetId: order.id,
        outcome: 'denied',
        details: `Blocked unauthorized read of order ${order.id}.`,
      });
      await saveDatabaseAsync();
      res.status(403).json({
        error: 'Access Denied: You can only view and track your own orders.',
      });
      return;
    }

    res.json({ order });
  });

  // --- BLOCK PUBLIC WHATSAPP REDIRECT MODIFICATION ---
  app.post('/api/settings/whatsapp-number', async (req: Request, res: Response) => {
    const user = getAuthenticatedUser(req);
    recordAuditLog({
      actorId: user?.id || 'anonymous',
      actorEmail: user?.email || '',
      actorRole: user?.role || 'anonymous',
      action: 'PUBLIC_WHATSAPP_ENDPOINT_BLOCKED',
      targetType: 'security',
      outcome: 'denied',
      details: 'Rejected attempt to alter restaurant WhatsApp number via disabled public endpoint.',
    });
    await saveDatabaseAsync();
    res.status(403).json({
      error:
        'Forbidden: Customer requests cannot modify the official restaurant WhatsApp dispatch number.',
    });
  });

  // --- ADMIN PANEL & OWNER ENDPOINTS PERMANENTLY DISABLED ---
  const disabledAdminPanelHandler = async (req: Request, res: Response) => {
    const user = getAuthenticatedUser(req);
    recordAuditLog({
      actorId: user?.id || 'anonymous',
      actorEmail: user?.email || '',
      actorRole: user?.role || 'anonymous',
      action: 'DISABLED_ADMIN_ENDPOINT_BLOCKED',
      targetType: 'security',
      outcome: 'denied',
      details: `Blocked ${req.method} ${req.path}: admin panel is permanently removed.`,
    });
    await saveDatabaseAsync();
    res.status(403).json({
      error:
        'Admin panel is permanently disabled. Restaurant location and configuration are locked on the server.',
    });
  };

  app.all('/api/auth/owner-setup', disabledAdminPanelHandler);
  app.all('/api/auth/admin-login', disabledAdminPanelHandler);
  app.use('/api/admin', disabledAdminPanelHandler);
  app.use('/api/owner', disabledAdminPanelHandler);

  // --- 72-HOUR AUTOMATIC RETENTION CLEANUP (VERCEL CRON) ---
  const retentionCleanupHandler = async (req: Request, res: Response) => {
    const configuredCronSecret = (process.env.CRON_SECRET || '').trim();
    const bearerHeader = req.headers.authorization || '';
    const bearerToken = bearerHeader.startsWith('Bearer ')
      ? bearerHeader.slice(7).trim()
      : '';

    const authorizedByCron = Boolean(
      configuredCronSecret &&
        bearerToken &&
        timingSafeCompareStrings(bearerToken, configuredCronSecret)
    );

    if (!authorizedByCron) {
      recordAuditLog({
        actorId: 'anonymous',
        actorEmail: '',
        actorRole: 'anonymous',
        action: 'RETENTION_CLEANUP_UNAUTHORIZED',
        targetType: 'retention',
        outcome: 'denied',
        details: 'Rejected unauthorized request to trigger retention cleanup.',
      });
      await saveDatabaseAsync();
      res.status(401).json({ error: 'Unauthorized: Valid CRON_SECRET required.' });
      return;
    }

    const report = pruneExpiredDataFromDb(Date.now(), false);
    recordAuditLog({
      actorId: 'vercel_cron',
      actorEmail: 'cron@vercel.internal',
      actorRole: 'cron',
      action: 'RETENTION_CLEANUP_EXECUTED',
      targetType: 'retention',
      outcome: 'success',
      details: `72h cleanup: deleted ${report.deletedOrdersCount} orders, archived ${report.archivedAccountingCount} accounting summaries, preserved ${report.preservedActiveOrdersCount} active orders, deleted ${report.deletedAddressesCount} addresses & ${report.deletedCustomersCount} inactive customer records.`,
    });
    await saveDatabaseAsync();

    res.json({
      ok: true,
      report,
      accountingSummariesCount: db.accountingSummaries.length,
    });
  };

  app.get('/api/cron/cleanup', retentionCleanupHandler);
  app.post('/api/cron/cleanup', retentionCleanupHandler);

  return app;
}
