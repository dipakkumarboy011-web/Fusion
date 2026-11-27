import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import cookieParser from 'cookie-parser';
import crypto from 'crypto';
import dotenv from 'dotenv';
import type {
  CustomerUser,
  Dish,
  OrderRecord,
  OrderStage,
  PaymentVerificationStatus,
  SavedAddress,
} from '../src/types/fusion.ts';
import {
  FOOD_CATEGORIES,
  INITIAL_DISHES,
  DEMO_CUSTOMER_REVIEWS,
} from '../src/data/initialData.ts';
import {
  buildWhatsAppClickToChatUrl,
  generateWhatsAppOrderMessage,
  normalizeWhatsAppNumber,
  parseDeliveryMinutes,
  pruneExpired24HourOrders,
  validateIndianAddress,
} from '../src/utils/ordering.ts';
import {
  evaluateDeliveryEligibility,
  normalizeDeliveryDistanceConfig,
} from '../src/utils/deliveryRules.ts';
import { getRestaurantOperatingStatus } from '../src/utils/restaurantHours.ts';
import {
  ADMIN_EMAIL,
  FIXED_ORIGIN_PLUS_CODE,
  SESSION_DURATION_MS,
  createSignedSessionToken,
  db,
  isServerlessRuntime,
  pruneExpiredOrdersFromDb,
  resolveUserFromSessionToken,
  revokeSessionToken,
  saveDatabase,
  syncDatabaseFromRemoteIfConfigured,
} from './db.ts';

dotenv.config();

const SESSION_COOKIE_NAME = 'fusion_session_token';
const VISITOR_COOKIE_NAME = 'fusion_visitor_id';
const COOKIE_CONSENT_NAME = 'fusion_cookie_consent';

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getAuthenticatedUser(req: Request): CustomerUser | null {
  const token =
    req.headers.authorization?.replace('Bearer ', '').trim() ||
    req.cookies?.[SESSION_COOKIE_NAME];
  if (!token) return null;
  return resolveUserFromSessionToken(token);
}

function getVisitorId(req: Request): string {
  const fromHeader =
    typeof req.headers['x-visitor-id'] === 'string'
      ? req.headers['x-visitor-id'].trim()
      : '';
  const fromQuery =
    typeof req.query.visitorId === 'string' ? req.query.visitorId.trim() : '';
  const fromCookie =
    typeof req.cookies?.[VISITOR_COOKIE_NAME] === 'string'
      ? req.cookies[VISITOR_COOKIE_NAME].trim()
      : '';
  return fromHeader || fromQuery || fromCookie || '';
}

function getEffectiveOwnerId(req: Request, user: CustomerUser | null): string {
  if (user) return user.id;
  const visitorId = getVisitorId(req);
  if (visitorId) return `visitor_${visitorId}`;
  return '';
}

function setSessionCookie(res: Response, token: string, req?: Request) {
  const isLocalhost =
    req?.hostname === 'localhost' || req?.hostname === '127.0.0.1';
  res.cookie(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    secure: !isLocalhost,
    sameSite: isLocalhost ? 'lax' : 'none',
    maxAge: SESSION_DURATION_MS,
    path: '/',
  });
}

function setVisitorCookies(res: Response, visitorId: string, req?: Request) {
  const isLocalhost =
    req?.hostname === 'localhost' || req?.hostname === '127.0.0.1';
  res.cookie(VISITOR_COOKIE_NAME, visitorId, {
    httpOnly: false,
    secure: !isLocalhost,
    sameSite: isLocalhost ? 'lax' : 'none',
    maxAge: SESSION_DURATION_MS,
    path: '/',
  });
  res.cookie(COOKIE_CONSENT_NAME, 'accepted', {
    httpOnly: false,
    secure: !isLocalhost,
    sameSite: isLocalhost ? 'lax' : 'none',
    maxAge: SESSION_DURATION_MS,
    path: '/',
  });
}

function clearSessionCookie(res: Response, req?: Request) {
  const isLocalhost =
    req?.hostname === 'localhost' || req?.hostname === '127.0.0.1';
  res.clearCookie(SESSION_COOKIE_NAME, {
    httpOnly: true,
    secure: !isLocalhost,
    sameSite: isLocalhost ? 'lax' : 'none',
    path: '/',
  });
}

function getMapsApiKey(): string {
  return (
    process.env.GOOGLE_MAPS_PLATFORM_KEY ||
    process.env.GOOGLE_MAPS_API_KEY ||
    process.env.VITE_GOOGLE_MAPS_API_KEY ||
    ''
  );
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
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '2mb' }));
  app.use(cookieParser());
  app.use((_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('Permissions-Policy', 'geolocation=*, microphone=(self)');
    next();
  });

  // Sync from remote KV store on API / auth requests when configured (serverless persistence)
  app.use(['/api', '/auth/callback'], async (_req: Request, _res: Response, next: NextFunction) => {
    await syncDatabaseFromRemoteIfConfigured();
    next();
  });

  if (!isServerlessRuntime()) {
    setInterval(pruneExpiredOrdersFromDb, 60 * 1000);
  }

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
    const visitorId = getVisitorId(req);
    const ownerId = getEffectiveOwnerId(req, user);

    const userAddresses = ownerId
      ? db.addresses.filter((a) => a.userId === ownerId)
      : [];

    const userOrders = pruneExpired24HourOrders(
      db.orders.filter((o) => {
        if (user) {
          return (
            o.userId === user.id ||
            (Boolean(o.customerEmail) &&
              o.customerEmail.toLowerCase() === user.email.toLowerCase())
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
      user,
      addresses: userAddresses,
      orders: userOrders,
      authConfig: {
        googleOAuthConfigured: isConfigured,
        googleClientId: isConfigured ? clientId : '',
        adminEmailHint: ADMIN_EMAIL,
        callbackUrl: getRedirectUri(req),
      },
      mapsConfig: {
        apiKey: getMapsApiKey(),
      },
    });
  });

  // Authoritative IST Server Clock & Automatic Operating-Hours Status
  app.get('/api/time', (_req: Request, res: Response) => {
    const serverNowMs = Date.now();
    const operatingStatus = getRestaurantOperatingStatus(serverNowMs);
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      serverNowMs,
      operatingStatus,
    });
  });

  // --- GOOGLE OAUTH 2.0 AUTHENTICATION ---
  app.get('/api/auth/google/url', (req: Request, res: Response) => {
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

    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: 'openid email profile',
      access_type: 'offline',
      prompt: 'select_account',
    });

    res.json({
      url: `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`,
      redirectUri,
    });
  });

  const oauthCallbackHandler = async (req: Request, res: Response) => {
    const code = typeof req.query.code === 'string' ? req.query.code : '';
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

      const normalizedEmail = profile.email.toLowerCase();
      let user = db.users.find((u) => u.email.toLowerCase() === normalizedEmail);
      const role: 'customer' | 'admin' =
        normalizedEmail === ADMIN_EMAIL ? 'admin' : 'customer';

      if (!user) {
        user = {
          id: `usr_${profile.sub || crypto.randomUUID().slice(0, 8)}`,
          name: profile.name || normalizedEmail.split('@')[0],
          email: normalizedEmail,
          phone: '',
          avatar: profile.picture || '',
          role,
          authProvider: 'google',
          favouriteDishIds: [],
          createdAt: new Date().toISOString(),
        };
        db.users.push(user);
      } else {
        user.name = profile.name || user.name;
        user.avatar = profile.picture || user.avatar;
        user.role = role;
      }

      const sessionToken = createSignedSessionToken(user);
      db.sessions.push({
        token: sessionToken,
        userId: user.id,
        createdAt: new Date().toISOString(),
        expiresAt: Date.now() + SESSION_DURATION_MS,
      });
      saveDatabase();
      setSessionCookie(res, sessionToken, req);

      const safeTokenJson = JSON.stringify(sessionToken);
      const safeRedirectHref = JSON.stringify(`/?auth_token=${encodeURIComponent(sessionToken)}`);

      res.send(`
        <html>
          <body style="background:#0D0907;color:#F9F4EF;font-family:sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;margin:0;">
            <script>
              var token = ${safeTokenJson};
              try {
                localStorage.setItem('fusion_auth_token_v1', token);
              } catch (e) {}
              if (window.opener) {
                window.opener.postMessage({ type: 'OAUTH_AUTH_SUCCESS', token: token }, '*');
                window.close();
              } else {
                window.location.href = ${safeRedirectHref};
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

  // Persistent 75-day Google Email Session Sign-In
  app.post('/api/auth/session-signin', (req: Request, res: Response) => {
    const { email, name, phone } = req.body as {
      email?: string;
      name?: string;
      phone?: string;
    };

    const cleanEmail = (email || '').trim().toLowerCase();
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

    const role: 'customer' | 'admin' =
      cleanEmail === ADMIN_EMAIL ? 'admin' : 'customer';

    let user = db.users.find((u) => u.email.toLowerCase() === cleanEmail);
    if (!user) {
      user = {
        id: `usr_${crypto.randomUUID().slice(0, 8)}`,
        name: cleanName,
        email: cleanEmail,
        phone: (phone || '').trim(),
        avatar: '',
        role,
        authProvider: 'google_workspace_session',
        favouriteDishIds: [],
        createdAt: new Date().toISOString(),
      };
      db.users.push(user);
    } else {
      if (name && name.trim()) user.name = name.trim();
      if (phone && phone.trim()) user.phone = phone.trim();
      user.role = role;
    }

    const sessionToken = createSignedSessionToken(user);
    db.sessions.push({
      token: sessionToken,
      userId: user.id,
      createdAt: new Date().toISOString(),
      expiresAt: Date.now() + SESSION_DURATION_MS,
    });
    saveDatabase();
    setSessionCookie(res, sessionToken, req);

    const addresses = db.addresses.filter((a) => a.userId === user!.id);
    const orders = pruneExpired24HourOrders(
      db.orders.filter(
        (o) =>
          o.userId === user!.id ||
          (Boolean(o.customerEmail) &&
            o.customerEmail.toLowerCase() === user!.email.toLowerCase())
      )
    );

    res.json({
      user,
      token: sessionToken,
      addresses,
      orders,
    });
  });

  // Cookie Consent & Remember Visitor Endpoint
  app.post('/api/auth/cookie-consent', (req: Request, res: Response) => {
    const requestedVisitorId =
      typeof req.body?.visitorId === 'string' ? req.body.visitorId.trim() : '';
    const existingCookieVisitorId = getVisitorId(req);
    const finalVisitorId =
      requestedVisitorId ||
      existingCookieVisitorId ||
      `vis_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;

    setVisitorCookies(res, finalVisitorId, req);
    res.json({
      cookieAccepted: true,
      visitorId: finalVisitorId,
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
            o.customerEmail.toLowerCase() === user.email.toLowerCase())
      )
    );
    res.json({ user, addresses, orders });
  });

  app.put('/api/auth/profile', (req: Request, res: Response) => {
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
      user.name = name.trim();
    }
    if (typeof phone === 'string') {
      user.phone = phone.trim();
    }
    if (Array.isArray(favouriteDishIds)) {
      user.favouriteDishIds = favouriteDishIds;
    }
    saveDatabase();
    res.json({ user });
  });

  app.post('/api/auth/logout', (req: Request, res: Response) => {
    const token =
      req.headers.authorization?.replace('Bearer ', '').trim() ||
      req.cookies?.[SESSION_COOKIE_NAME];
    if (token) {
      revokeSessionToken(token);
    }
    clearSessionCookie(res, req);
    res.json({ success: true });
  });

  // --- SAVED ADDRESSES API ---
  app.get('/api/addresses', (req: Request, res: Response) => {
    const user = getAuthenticatedUser(req);
    const ownerId = getEffectiveOwnerId(req, user);
    const addresses = ownerId
      ? db.addresses.filter((a) => a.userId === ownerId)
      : [];
    res.json({ addresses });
  });

  app.post('/api/addresses', (req: Request, res: Response) => {
    const user = getAuthenticatedUser(req);
    const ownerId =
      getEffectiveOwnerId(req, user) ||
      `visitor_${crypto.randomUUID().slice(0, 8)}`;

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

    const finalRecipient = (recipientName || user?.name || 'Customer').trim();
    const validation = validateIndianAddress({
      recipientName: finalRecipient,
      phone,
      houseDetails,
      streetLocality: streetLocality || rawFormatted,
      city,
      pinCode,
      formattedAddress: rawFormatted,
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
      rawFormatted.trim() ||
      [
        houseDetails.trim(),
        streetLocality.trim(),
        city.trim()
          ? `${city.trim()}${pinCode.trim() ? ` - ${pinCode.trim()}` : ''}`
          : pinCode.trim(),
      ]
        .filter(Boolean)
        .join(', ');

    const parsedLat = Number(lat);
    const parsedLng = Number(lng);
    const hasValidCoords =
      Number.isFinite(parsedLat) &&
      Number.isFinite(parsedLng) &&
      !(Math.abs(parsedLat) < 1e-6 && Math.abs(parsedLng) < 1e-6);

    const newAddr: SavedAddress = {
      id: `addr_${crypto.randomUUID().slice(0, 8)}`,
      userId: ownerId,
      label: ['Home', 'Work', 'Other'].includes(label) ? label : 'Home',
      recipientName: finalRecipient,
      phone: (phone || user?.phone || '').trim(),
      houseDetails: houseDetails.trim(),
      streetLocality: (streetLocality || formattedAddress).trim(),
      landmark: landmark.trim(),
      city: city.trim(),
      pinCode: pinCode.trim(),
      formattedAddress,
      lat: hasValidCoords ? parsedLat : 0,
      lng: hasValidCoords ? parsedLng : 0,
      isDefault: Boolean(isDefault),
    };

    if (user && !user.phone && newAddr.phone) {
      user.phone = newAddr.phone;
    }

    db.addresses.push(newAddr);
    saveDatabase();
    res.status(201).json({
      address: newAddr,
      addresses: db.addresses.filter((a) => a.userId === ownerId),
    });
  });

  app.put('/api/addresses/:id', (req: Request, res: Response) => {
    const user = getAuthenticatedUser(req);
    const ownerId = getEffectiveOwnerId(req, user);
    const addr = db.addresses.find(
      (a) => a.id === req.params.id && Boolean(ownerId) && a.userId === ownerId
    );
    if (!addr) {
      res.status(404).json({ error: 'Address not found' });
      return;
    }

    const {
      label = addr.label,
      recipientName = addr.recipientName,
      phone = addr.phone,
      houseDetails = addr.houseDetails,
      streetLocality = addr.streetLocality,
      landmark = addr.landmark,
      city = addr.city,
      pinCode = addr.pinCode,
      formattedAddress = addr.formattedAddress,
      lat = addr.lat,
      lng = addr.lng,
      isDefault = addr.isDefault,
    } = req.body;

    if (isDefault) {
      db.addresses.forEach((a) => {
        if (a.userId === ownerId) a.isDefault = false;
      });
    }

    addr.label = label;
    addr.recipientName = recipientName.trim();
    addr.phone = (phone || '').trim();
    addr.houseDetails = houseDetails.trim();
    addr.streetLocality = streetLocality.trim();
    addr.landmark = landmark.trim();
    addr.city = city.trim();
    addr.pinCode = pinCode.trim();
    addr.formattedAddress =
      formattedAddress.trim() ||
      [addr.houseDetails, addr.streetLocality, addr.city, addr.pinCode]
        .filter(Boolean)
        .join(', ');
    addr.lat = Number(lat) || addr.lat;
    addr.lng = Number(lng) || addr.lng;
    addr.isDefault = Boolean(isDefault);

    saveDatabase();
    res.json({
      address: addr,
      addresses: db.addresses.filter((a) => a.userId === ownerId),
    });
  });

  app.delete('/api/addresses/:id', (req: Request, res: Response) => {
    const user = getAuthenticatedUser(req);
    const ownerId = getEffectiveOwnerId(req, user);
    db.addresses = db.addresses.filter(
      (a) => !(a.id === req.params.id && Boolean(ownerId) && a.userId === ownerId)
    );
    saveDatabase();
    res.json({
      addresses: ownerId
        ? db.addresses.filter((a) => a.userId === ownerId)
        : [],
    });
  });

  // --- SMART REVERSE GEOCODING PROXY ---
  app.get('/api/geocode/reverse', async (req: Request, res: Response) => {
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
  app.get('/api/geocode/ip-location', async (req: Request, res: Response) => {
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

  // --- GOOGLE MAPS SHARE LINK / COORDINATES RESOLVER ---
  app.post('/api/geocode/resolve-link', async (req: Request, res: Response) => {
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
  app.post('/api/delivery/check', async (req: Request, res: Response) => {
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
  app.post('/api/orders', async (req: Request, res: Response) => {
    pruneExpiredOrdersFromDb();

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
    const visitorId =
      (typeof req.body?.visitorId === 'string' && req.body.visitorId.trim()) ||
      getVisitorId(req);
    const ownerId = user
      ? user.id
      : visitorId
      ? `visitor_${visitorId}`
      : `anon_${crypto.randomUUID().slice(0, 8)}`;

    const {
      customerName: rawCustomerName,
      customerPhone: rawCustomerPhone = '',
      adminWhatsappNumber: rawAdminWhatsappNumber = '',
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
            whatsappMessage: existingOrder.whatsappMessage,
            duplicatePrevented: true,
            whatsappConfigured:
              Boolean(db.settings.whatsappNumber) &&
              db.settings.whatsappNumber !== 'YOUR_PRIVATE_NUMBER',
          });
          return;
        }
      }
    }

    const normalizedIncomingAdminNumber = normalizeWhatsAppNumber(
      String(rawAdminWhatsappNumber || '')
    );
    if (normalizedIncomingAdminNumber) {
      db.settings.whatsappNumber = normalizedIncomingAdminNumber;
    }

    if (!Array.isArray(items) || items.length === 0) {
      res.status(400).json({ error: 'Please select at least one food item.' });
      return;
    }

    const customerName = (
      rawCustomerName ||
      addressPayload?.recipientName ||
      user?.name ||
      ''
    ).trim();

    if (!customerName) {
      res.status(400).json({
        error: 'Please enter your name.',
      });
      return;
    }

    let deliveryAddress: SavedAddress | undefined = addressId
      ? db.addresses.find((a) => a.id === addressId && a.userId === ownerId)
      : undefined;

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

    if (!deliveryAddress && rawAddressText && String(rawAddressText).trim().length >= 3) {
      const cleanAddressText = String(rawAddressText).trim();
      deliveryAddress = {
        id: `addr_${crypto.randomUUID().slice(0, 8)}`,
        userId: ownerId,
        visitorId: visitorId || undefined,
        label: 'Home',
        recipientName: customerName,
        phone: String(rawCustomerPhone || user?.phone || '').trim(),
        houseDetails: '',
        streetLocality: cleanAddressText,
        landmark: '',
        city: '',
        pinCode: '',
        formattedAddress: cleanAddressText,
        lat: resolvedCustomerCoords?.lat ?? 0,
        lng: resolvedCustomerCoords?.lng ?? 0,
        isDefault: true,
      };
      db.addresses.push(deliveryAddress);
    } else if (!deliveryAddress && addressPayload) {
      const validation = validateIndianAddress({
        recipientName: customerName,
        phone: addressPayload.phone,
        houseDetails: addressPayload.houseDetails,
        streetLocality: addressPayload.streetLocality,
        city: addressPayload.city,
        pinCode: addressPayload.pinCode,
        formattedAddress: addressPayload.formattedAddress,
      });
      if (!validation.valid) {
        res.status(400).json({
          error: 'Please enter your delivery address.',
          details: validation.errors,
        });
        return;
      }
      const formattedAddr =
        addressPayload.formattedAddress?.trim() ||
        [
          addressPayload.houseDetails?.trim(),
          addressPayload.streetLocality?.trim(),
          addressPayload.city?.trim(),
          addressPayload.pinCode?.trim(),
        ]
          .filter(Boolean)
          .join(', ');

      deliveryAddress = {
        id: `addr_${crypto.randomUUID().slice(0, 8)}`,
        userId: ownerId,
        visitorId: visitorId || undefined,
        label: addressPayload.label || 'Home',
        recipientName: customerName,
        phone: (addressPayload.phone || rawCustomerPhone || user?.phone || '').trim(),
        houseDetails: (addressPayload.houseDetails || '').trim(),
        streetLocality: (addressPayload.streetLocality || formattedAddr).trim(),
        landmark: (addressPayload.landmark || '').trim(),
        city: (addressPayload.city || '').trim(),
        pinCode: (addressPayload.pinCode || '').trim(),
        formattedAddress: formattedAddr,
        lat: resolvedCustomerCoords?.lat ?? 0,
        lng: resolvedCustomerCoords?.lng ?? 0,
        isDefault: true,
      };
      db.addresses.push(deliveryAddress);
    }

    if (!deliveryAddress) {
      res.status(400).json({
        error: 'Please provide a delivery address.',
      });
      return;
    }

    let computedDeliveryMinutes = Number(requestedDeliveryMins) || 0;

    const orderItems = items.map((item: any) => {
      const dish = db.dishes.find((d) => d.id === item.dishId);
      const restaurant = dish
        ? db.restaurants.find((r) => r.id === dish.restaurantId)
        : undefined;
      if (!computedDeliveryMinutes) {
        computedDeliveryMinutes = parseDeliveryMinutes(
          dish?.prepTimeMinutes || restaurant?.deliveryEstimate,
          30
        );
      }

      const requestedPrice = Number(item.unitPrice);
      let unitPrice: number;
      if (dish) {
        const baseMin = Math.min(
          dish.price,
          typeof dish.halfPrice === 'number' && dish.halfPrice > 0
            ? dish.halfPrice
            : dish.price
        );
        const baseMax = Math.max(
          dish.price,
          typeof dish.fullPrice === 'number' && dish.fullPrice > 0
            ? dish.fullPrice
            : dish.price
        );
        const maxExtraCheese = dish.customizationConfig?.allowExtraCheese
          ? dish.customizationConfig.extraCheesePrice || 40
          : 0;
        const maxAddons = (dish.customizationConfig?.availableAddons || []).reduce(
          (acc, addon) => acc + Math.max(0, Number(addon.price) || 0),
          0
        );
        const canonicalUpperBound = baseMax + maxExtraCheese + maxAddons;

        if (
          Number.isFinite(requestedPrice) &&
          requestedPrice >= baseMin &&
          requestedPrice <= canonicalUpperBound
        ) {
          unitPrice = Math.round(requestedPrice);
        } else {
          unitPrice = dish.price;
        }
      } else if (item.dishId === 'extra-cheese-naan') {
        unitPrice = 99;
      } else {
        unitPrice = Math.max(1, Math.round(Number(item.unitPrice) || 199));
      }

      const quantity = Math.min(
        50,
        Math.max(1, Math.floor(Number(item.quantity) || 1))
      );
      return {
        dishId: dish?.id || item.dishId || 'custom-dish',
        dishName: dish?.name || item.dishName || 'Fusion Dish',
        isVeg: Boolean(dish?.isVeg ?? item.isVeg ?? true),
        quantity,
        unitPrice,
        lineTotal: unitPrice * quantity,
        image: dish?.image || item.image || INITIAL_DISHES[0].image,
        customizationSummary: String(item.customizationSummary || '').slice(
          0,
          200
        ),
      };
    });

    if (!computedDeliveryMinutes) {
      computedDeliveryMinutes = 30;
    }

    const subtotal = orderItems.reduce((sum, i) => sum + i.lineTotal, 0);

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

    const deliveryFee = isDirectOrder
      ? 0
      : subtotal >= db.settings.freeDeliveryThreshold
      ? 0
      : db.settings.defaultDeliveryFee;
    const tax = isDirectOrder
      ? 0
      : Math.round((subtotal * db.settings.taxRatePercent) / 100);
    const discount = 0;
    const total = subtotal + deliveryFee + tax - discount;

    let orderId = `FSN-${crypto.randomInt(100000, 999999)}`;
    while (db.orders.some((o) => o.id === orderId)) {
      orderId = `FSN-${crypto.randomInt(100000, 999999)}`;
    }
    const customerPhone = (
      rawCustomerPhone ||
      deliveryAddress.phone ||
      user?.phone ||
      ''
    ).trim();

    const isOnlineUpiPayment =
      paymentMethod === 'Online Payment (UPI)' ||
      paymentMethod === 'UPI Instant Pay';
    const normalizedPaymentMethod = isOnlineUpiPayment
      ? 'Online Payment (UPI)'
      : 'Cash on Delivery';

    const nowIso = new Date().toISOString();
    const whatsappMessage = generateWhatsAppOrderMessage({
      orderId,
      customerName,
      customerPhone,
      items: orderItems.map((i) => ({
        name: i.dishName,
        quantity: i.quantity,
        unitPrice: i.unitPrice,
        customizationSummary: i.customizationSummary,
      })),
      address: deliveryAddress,
      deliveryDistanceKm: verifiedDistanceKm,
      specialInstructions,
      subtotal,
      deliveryFee,
      tax,
      discount,
      total,
      paymentMethod: normalizedPaymentMethod,
      estimatedDeliveryMinutes: computedDeliveryMinutes,
      orderDate: nowIso,
    });

    const whatsappUrl = buildWhatsAppClickToChatUrl(
      db.settings.whatsappNumber,
      whatsappMessage
    );
    const newOrder: OrderRecord = {
      id: orderId,
      userId: ownerId,
      visitorId: visitorId || undefined,
      hiddenFromHistory: false,
      customerName,
      customerEmail: user?.email || '',
      customerPhone: customerPhone || 'Not required (Direct Order)',
      items: orderItems,
      address: deliveryAddress,
      specialInstructions: specialInstructions.trim(),
      subtotal,
      deliveryFee,
      tax,
      discount,
      total,
      paymentMethod: normalizedPaymentMethod,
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

    db.orders.unshift(newOrder);
    if (cleanClientOrderKey) {
      recentOrderSubmissionKeys.set(`${ownerId}::${cleanClientOrderKey}`, {
        orderId: newOrder.id,
        createdAtMs: serverNowMs,
      });
    }
    saveDatabase();

    res.status(201).json({
      order: newOrder,
      whatsappUrl,
      whatsappMessage,
      eligibility,
      whatsappConfigured:
        Boolean(db.settings.whatsappNumber) &&
        db.settings.whatsappNumber !== 'YOUR_PRIVATE_NUMBER',
    });
  });

  app.delete('/api/orders/:id/history', (req: Request, res: Response) => {
    const order = db.orders.find(
      (o) => o.id.toLowerCase() === req.params.id.toLowerCase()
    );
    if (order) {
      order.hiddenFromHistory = true;
      saveDatabase();
    }
    res.json({
      success: true,
      orderId: req.params.id,
      message:
        'Order permanently deleted from History while the order remains active.',
    });
  });

  app.get('/api/orders/:id', (req: Request, res: Response) => {
    const order = db.orders.find(
      (o) => o.id.toLowerCase() === req.params.id.toLowerCase()
    );
    if (!order) {
      res.status(404).json({ error: 'Order not found. Please check your Order ID.' });
      return;
    }
    res.json({ order });
  });

  // --- ADMIN RBAC MIDDLEWARE ---
  const requireAdmin = (req: Request, res: Response, next: NextFunction) => {
    const user = getAuthenticatedUser(req);
    if (!user || user.role !== 'admin') {
      res.status(403).json({
        error: 'Access Denied: Administrator privileges required.',
      });
      return;
    }
    next();
  };

  app.get('/api/admin/overview', requireAdmin, (_req: Request, res: Response) => {
    const totalOrders = db.orders.length;
    const confirmedOrders = db.orders.filter(
      (o) => o.stage !== 'Rejected'
    );
    const totalRevenue = confirmedOrders.reduce((acc, o) => acc + o.total, 0);
    const deliveredCount = db.orders.filter((o) => o.stage === 'Delivered').length;
    const pendingCount = db.orders.filter(
      (o) => o.stage === 'Order Placed' || o.stage === 'Order Accepted'
    ).length;

    res.json({
      orders: db.orders,
      customers: db.users,
      dishes: db.dishes,
      settings: db.settings,
      deliveryOrigin: db.deliveryOrigin,
      analytics: {
        totalOrders,
        totalRevenue,
        deliveredCount,
        pendingCount,
        averageOrderValue:
          confirmedOrders.length > 0
            ? Math.round(totalRevenue / confirmedOrders.length)
            : 0,
      },
    });
  });

  app.put(
    '/api/admin/delivery-origin',
    requireAdmin,
    async (req: Request, res: Response) => {
      let lat = Number(req.body?.lat);
      let lng = Number(req.body?.lng);
      const plusCode =
        typeof req.body?.plusCode === 'string'
          ? req.body.plusCode.trim().slice(0, 180)
          : '';
      const resolvePlusCode = Boolean(req.body?.resolvePlusCode);
      let addressLabel =
        typeof req.body?.addressLabel === 'string'
          ? req.body.addressLabel.trim().slice(0, 240)
          : '';

      if (plusCode && (resolvePlusCode || !isValidLatLng(lat, lng))) {
        const geocoded = await geocodeAddressServer(plusCode);
        if (!geocoded) {
          res.status(400).json({
            error:
              'Could not verify that Plus Code or address via Google Maps Geocoding. Please check the Plus Code or coordinates.',
          });
          return;
        }
        lat = geocoded.lat;
        lng = geocoded.lng;
        if (!addressLabel) {
          addressLabel = `Fusion Restaurant — ${plusCode}`;
        }
      }

      if (!isValidLatLng(lat, lng)) {
        res.status(400).json({
          error:
            'Please provide valid restaurant coordinates (latitude & longitude) or a valid Plus Code.',
        });
        return;
      }

      db.deliveryOrigin = {
        plusCode: plusCode || db.deliveryOrigin.plusCode || FIXED_ORIGIN_PLUS_CODE,
        lat,
        lng,
        addressLabel:
          addressLabel || `Restaurant Location (${lat.toFixed(5)}, ${lng.toFixed(5)})`,
        updatedAt: new Date().toISOString(),
        isConfigured: true,
      };
      saveDatabase();
      res.json({ deliveryOrigin: db.deliveryOrigin });
    }
  );

  app.patch(
    '/api/admin/orders/:id/status',
    requireAdmin,
    (req: Request, res: Response) => {
      const order = db.orders.find((o) => o.id === req.params.id);
      if (!order) {
        res.status(404).json({ error: 'Order not found' });
        return;
      }

      const { stage, note, paymentStatus, paymentVerificationStatus } =
        req.body as {
          stage?: OrderStage;
          note?: string;
          paymentStatus?: 'Pending Collection' | 'Paid Verified';
          paymentVerificationStatus?: PaymentVerificationStatus;
        };

      const ALLOWED_PAYMENT_VERIFICATION: PaymentVerificationStatus[] = [
        'Awaiting Payment Screenshot',
        'Payment Under Verification',
        'Payment Verified',
        'Payment Rejected',
      ];

      const nowIso = new Date().toISOString();
      if (stage) {
        order.stage = stage;
        if (stage === 'Rejected') {
          order.confirmationStatus = 'Cancelled';
        } else if (stage !== 'Order Placed') {
          order.confirmationStatus = 'Confirmed by Restaurant';
        }
        order.statusHistory.push({
          stage,
          timestamp: nowIso,
          note:
            note ||
            `Order status updated to ${stage} by Fusion Kitchen Admin.`,
        });
      }

      if (
        paymentVerificationStatus &&
        ALLOWED_PAYMENT_VERIFICATION.includes(paymentVerificationStatus)
      ) {
        order.paymentVerificationStatus = paymentVerificationStatus;
        order.paymentStatus =
          paymentVerificationStatus === 'Payment Verified'
            ? 'Paid Verified'
            : 'Pending Collection';
        if (paymentVerificationStatus === 'Payment Verified') {
          order.confirmationStatus = 'Confirmed by Restaurant';
        } else if (paymentVerificationStatus === 'Payment Rejected') {
          order.confirmationStatus = 'Cancelled';
        }
        order.statusHistory.push({
          stage: order.stage,
          timestamp: nowIso,
          note: `Admin updated payment verification status to: ${paymentVerificationStatus}.`,
        });
      } else if (paymentStatus) {
        order.paymentStatus = paymentStatus;
      }

      order.updatedAt = nowIso;
      saveDatabase();
      res.json({ order });
    }
  );

  app.post('/api/admin/dishes', requireAdmin, (req: Request, res: Response) => {
    const {
      name,
      description,
      price,
      categoryId = 'indian-veg',
      restaurantId = 'fusion-kitchen',
      image,
      isVeg = true,
      prepTimeMinutes = '25-30 min',
      featured = false,
      allowSpiceLevel = true,
      allowExtraCheese = false,
    } = req.body;

    if (!name || !price) {
      res.status(400).json({ error: 'Dish name and price are required.' });
      return;
    }

    const restaurant =
      db.restaurants.find((r) => r.id === restaurantId) || db.restaurants[0];

    const newDish: Dish = {
      id: `dish_${crypto.randomUUID().slice(0, 8)}`,
      name: String(name).trim(),
      description: String(description || 'Freshly prepared authentic Indian delicacy.').trim(),
      price: Math.max(1, Number(price)),
      categoryId,
      restaurantId: restaurant.id,
      restaurantName: restaurant.name,
      image:
        image && String(image).trim()
          ? String(image).trim()
          : INITIAL_DISHES[0].image,
      isVeg: Boolean(isVeg),
      rating: 4.7,
      reviewCount: 1,
      prepTimeMinutes,
      featured: Boolean(featured),
      available: true,
      isSampleInventory: false,
      customizationConfig: {
        allowSpiceLevel: Boolean(allowSpiceLevel),
        allowExtraCheese: Boolean(allowExtraCheese),
        extraCheesePrice: 40,
        availableAddons: [
          { id: 'amul-butter', name: 'Extra White Makhan', price: 30, isVeg: true },
        ],
      },
    };

    db.dishes.unshift(newDish);
    saveDatabase();
    res.status(201).json({ dish: newDish, dishes: db.dishes });
  });

  app.put('/api/admin/dishes/:id', requireAdmin, (req: Request, res: Response) => {
    const dish = db.dishes.find((d) => d.id === req.params.id);
    if (!dish) {
      res.status(404).json({ error: 'Dish not found' });
      return;
    }

    const { name, description, price, available, featured, image, isVeg, categoryId, prepTimeMinutes } =
      req.body;
    if (typeof name === 'string' && name.trim()) dish.name = name.trim();
    if (typeof description === 'string') dish.description = description.trim();
    if (price !== undefined) dish.price = Math.max(1, Number(price));
    if (typeof available === 'boolean') dish.available = available;
    if (typeof featured === 'boolean') dish.featured = featured;
    if (typeof image === 'string' && image.trim()) dish.image = image.trim();
    if (typeof isVeg === 'boolean') dish.isVeg = isVeg;
    if (categoryId) dish.categoryId = categoryId;
    if (typeof prepTimeMinutes === 'string' && prepTimeMinutes.trim()) {
      dish.prepTimeMinutes = prepTimeMinutes.trim();
    }

    saveDatabase();
    res.json({ dish, dishes: db.dishes });
  });

  app.post('/api/settings/whatsapp-number', (req: Request, res: Response) => {
    const { whatsappNumber } = req.body as { whatsappNumber?: string };
    const normalized = normalizeWhatsAppNumber(String(whatsappNumber || ''));
    if (!normalized) {
      res.status(400).json({
        error:
          'कृपया सही 10 अंकों का WhatsApp नंबर लिखें / Please enter a valid 10-digit WhatsApp number.',
      });
      return;
    }

    db.settings.whatsappNumber = normalized;
    saveDatabase();
    res.json({
      whatsappNumber: db.settings.whatsappNumber,
      settings: db.settings,
    });
  });

  app.put('/api/admin/settings', requireAdmin, (req: Request, res: Response) => {
    const {
      whatsappNumber,
      defaultDeliveryFee,
      freeDeliveryThreshold,
      taxRatePercent,
      codEnabled,
      upiEnabled,
      upiId,
      isAcceptingOrders,
      deliveryDistanceConfig,
    } = req.body;

    if (typeof whatsappNumber === 'string') {
      const normalized = normalizeWhatsAppNumber(whatsappNumber);
      db.settings.whatsappNumber = normalized || whatsappNumber.trim();
    }
    if (defaultDeliveryFee !== undefined) {
      db.settings.defaultDeliveryFee = Math.max(0, Number(defaultDeliveryFee));
    }
    if (freeDeliveryThreshold !== undefined) {
      db.settings.freeDeliveryThreshold = Math.max(0, Number(freeDeliveryThreshold));
    }
    if (taxRatePercent !== undefined) {
      db.settings.taxRatePercent = Math.max(0, Number(taxRatePercent));
    }
    if (typeof codEnabled === 'boolean') db.settings.codEnabled = codEnabled;
    if (typeof upiEnabled === 'boolean') db.settings.upiEnabled = upiEnabled;
    if (typeof upiId === 'string') db.settings.upiId = upiId.trim();
    if (typeof isAcceptingOrders === 'boolean') {
      db.settings.isAcceptingOrders = isAcceptingOrders;
    }
    if (deliveryDistanceConfig && typeof deliveryDistanceConfig === 'object') {
      db.settings.deliveryDistanceConfig = normalizeDeliveryDistanceConfig(
        deliveryDistanceConfig
      );
    }

    saveDatabase();
    res.json({ settings: db.settings });
  });

  return app;
}
