import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import type {
  AdminDeliveryOrigin,
  CustomerUser,
  Dish,
  FusionSettings,
  OrderRecord,
  Restaurant,
  SavedAddress,
} from '../src/types/fusion.ts';
import {
  INITIAL_DISHES,
  INITIAL_RESTAURANTS,
  INITIAL_SETTINGS,
  MENU_VERSION,
} from '../src/data/initialData.ts';
import { isOrderWithin24Hours, normalizeWhatsAppNumber } from '../src/utils/ordering.ts';
import {
  DEFAULT_DELIVERY_DISTANCE_CONFIG,
  normalizeDeliveryDistanceConfig,
} from '../src/utils/deliveryRules.ts';

export const SESSION_DURATION_MS = 75 * 24 * 60 * 60 * 1000; // 75 days
export const ADMIN_EMAIL = (process.env.ADMIN_EMAIL || 'biswasmurari63@gmail.com').toLowerCase();

export interface SessionRecord {
  token: string;
  userId: string;
  createdAt: string;
  expiresAt: number;
}

export interface DatabaseSchema {
  menuVersion?: string;
  users: CustomerUser[];
  sessions: SessionRecord[];
  revokedTokens?: string[];
  addresses: SavedAddress[];
  orders: OrderRecord[];
  dishes: Dish[];
  restaurants: Restaurant[];
  settings: FusionSettings;
  deliveryOrigin: AdminDeliveryOrigin;
}

export const FIXED_ORIGIN_PLUS_CODE = 'H85J+MF6, Kuchaikote, Bihar 841501, India';

export const DEFAULT_DELIVERY_ORIGIN: AdminDeliveryOrigin = {
  plusCode: FIXED_ORIGIN_PLUS_CODE,
  lat: 26.5591625,
  lng: 84.3311406,
  addressLabel: 'Fusion Restaurant — H85J+MF6, Kuchaikote, Bihar 841501, India',
  updatedAt: new Date().toISOString(),
  isConfigured: true,
};

const BUNDLED_DATA_DIR = path.resolve(process.cwd(), 'data');
const BUNDLED_DB_PATH = path.join(BUNDLED_DATA_DIR, 'fusion-db.json');
const IS_VERCEL = Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME);
const RUNTIME_DATA_DIR = IS_VERCEL
  ? path.join(os.tmpdir(), 'fusion-data')
  : BUNDLED_DATA_DIR;
const RUNTIME_DB_PATH = path.join(RUNTIME_DATA_DIR, 'fusion-db.json');

const KV_STORAGE_KEY = 'fusion:db:v1';

// Signing secret for stateless cross-invocation serverless sessions
const EPHEMERAL_SESSION_SECRET = crypto.randomBytes(32).toString('hex');
function getSessionSigningSecret(): string {
  const configured = (process.env.SESSION_SECRET || '').trim();
  if (
    configured &&
    configured !== 'fusion_super_secret_session_key_change_in_prod'
  ) {
    return configured;
  }
  return configured || EPHEMERAL_SESSION_SECRET;
}

function getKvConfig(): { url: string; token: string } | null {
  const url = (
    process.env.KV_REST_API_URL ||
    process.env.UPSTASH_REDIS_REST_URL ||
    ''
  )
    .trim()
    .replace(/\/$/, '');
  const token = (
    process.env.KV_REST_API_TOKEN ||
    process.env.UPSTASH_REDIS_REST_TOKEN ||
    ''
  ).trim();
  if (url && token) {
    return { url, token };
  }
  return null;
}

function createInitialDb(): DatabaseSchema {
  return {
    menuVersion: MENU_VERSION,
    users: [],
    sessions: [],
    revokedTokens: [],
    addresses: [],
    orders: [],
    dishes: INITIAL_DISHES,
    restaurants: INITIAL_RESTAURANTS,
    settings: {
      ...INITIAL_SETTINGS,
      deliveryDistanceConfig: { ...DEFAULT_DELIVERY_DISTANCE_CONFIG },
      whatsappNumber:
        process.env.FUSION_WHATSAPP_NUMBER &&
        process.env.FUSION_WHATSAPP_NUMBER !== 'YOUR_PRIVATE_NUMBER'
          ? normalizeWhatsAppNumber(process.env.FUSION_WHATSAPP_NUMBER) ||
            INITIAL_SETTINGS.whatsappNumber
          : INITIAL_SETTINGS.whatsappNumber,
    },
    deliveryOrigin: { ...DEFAULT_DELIVERY_ORIGIN },
  };
}

function hydrateAndUpgradeDb(parsed: Partial<DatabaseSchema>): {
  db: DatabaseSchema;
  changed: boolean;
} {
  const needsMenuUpgrade = parsed.menuVersion !== MENU_VERSION;

  let syncedDishes: Dish[];
  if (needsMenuUpgrade || !parsed.dishes || parsed.dishes.length === 0) {
    const customAdminDishes = (parsed.dishes || []).filter(
      (d) => d.isSampleInventory === false
    );
    syncedDishes = [...customAdminDishes, ...INITIAL_DISHES];
  } else {
    syncedDishes = parsed.dishes.map((d) => {
      const canonical = INITIAL_DISHES.find((init) => init.id === d.id);
      if (canonical && d.isSampleInventory !== false) {
        return {
          ...canonical,
          available: d.available,
        };
      }
      return d;
    });
  }

  const rawAddresses = parsed.addresses || [];
  const cleanedAddresses = rawAddresses.filter((addr) => {
    const combined = `${addr.formattedAddress || ''} ${addr.streetLocality || ''}`.toLowerCase();
    if (combined.includes('h85j+mf6')) {
      return false;
    }
    if (
      typeof addr.lat === 'number' &&
      typeof addr.lng === 'number' &&
      Math.abs(addr.lat - 12.9716) < 0.002 &&
      Math.abs(addr.lng - 77.5946) < 0.002 &&
      !combined.includes('bengaluru') &&
      !combined.includes('bangalore') &&
      !combined.includes('indiranagar')
    ) {
      return false;
    }
    return true;
  });
  const needsAddressCleanup = cleanedAddresses.length !== rawAddresses.length;

  const envWhatsapp =
    process.env.FUSION_WHATSAPP_NUMBER &&
    process.env.FUSION_WHATSAPP_NUMBER !== 'YOUR_PRIVATE_NUMBER'
      ? normalizeWhatsAppNumber(process.env.FUSION_WHATSAPP_NUMBER)
      : '';

  const loadedDb: DatabaseSchema = {
    menuVersion: MENU_VERSION,
    users: parsed.users || [],
    sessions: (parsed.sessions || []).filter((s) => s.expiresAt > Date.now()),
    revokedTokens: (parsed.revokedTokens || []).slice(-200),
    addresses: cleanedAddresses,
    orders: (parsed.orders || []).filter((o) => isOrderWithin24Hours(o)),
    dishes: syncedDishes,
    restaurants: needsMenuUpgrade
      ? INITIAL_RESTAURANTS
      : parsed.restaurants && parsed.restaurants.length > 0
        ? parsed.restaurants
        : INITIAL_RESTAURANTS,
    settings: {
      ...INITIAL_SETTINGS,
      ...(parsed.settings || {}),
      deliveryDistanceConfig: normalizeDeliveryDistanceConfig(
        parsed.settings?.deliveryDistanceConfig
      ),
      upiId:
        parsed.settings?.upiId && parsed.settings.upiId !== 'fusionkitchen@upi'
          ? parsed.settings.upiId
          : INITIAL_SETTINGS.upiId,
      whatsappNumber:
        normalizeWhatsAppNumber(
          envWhatsapp ||
            parsed.settings?.whatsappNumber ||
            INITIAL_SETTINGS.whatsappNumber
        ) || INITIAL_SETTINGS.whatsappNumber,
    },
    deliveryOrigin:
      parsed.deliveryOrigin &&
      parsed.deliveryOrigin.isConfigured === true &&
      Number.isFinite(parsed.deliveryOrigin.lat) &&
      Number.isFinite(parsed.deliveryOrigin.lng) &&
      !(
        Math.abs(parsed.deliveryOrigin.lat - 24.5854) < 0.001 &&
        Math.abs(parsed.deliveryOrigin.lng - 73.7125) < 0.001
      )
        ? {
            ...parsed.deliveryOrigin,
            plusCode: parsed.deliveryOrigin.plusCode || FIXED_ORIGIN_PLUS_CODE,
          }
        : { ...DEFAULT_DELIVERY_ORIGIN },
  };

  const needsOriginUpgrade =
    !parsed.deliveryOrigin ||
    parsed.deliveryOrigin.isConfigured !== true ||
    (Math.abs(parsed.deliveryOrigin.lat - 24.5854) < 0.001 &&
      Math.abs(parsed.deliveryOrigin.lng - 73.7125) < 0.001);

  return {
    db: loadedDb,
    changed: needsMenuUpgrade || needsOriginUpgrade || needsAddressCleanup,
  };
}

function writeLocalDbFile(data: DatabaseSchema): void {
  try {
    if (!fs.existsSync(RUNTIME_DATA_DIR)) {
      fs.mkdirSync(RUNTIME_DATA_DIR, { recursive: true });
    }
    fs.writeFileSync(RUNTIME_DB_PATH, JSON.stringify(data, null, 2), 'utf-8');
  } catch (err) {
    // Never crash on read-only serverless filesystems
    console.warn('Local DB write skipped:', err instanceof Error ? err.message : err);
  }
}

function loadInitialLocalDatabase(): DatabaseSchema {
  const sourcePath = fs.existsSync(RUNTIME_DB_PATH)
    ? RUNTIME_DB_PATH
    : fs.existsSync(BUNDLED_DB_PATH)
      ? BUNDLED_DB_PATH
      : null;

  if (!sourcePath) {
    const initial = createInitialDb();
    writeLocalDbFile(initial);
    return initial;
  }

  try {
    const raw = fs.readFileSync(sourcePath, 'utf-8');
    const parsed = JSON.parse(raw) as Partial<DatabaseSchema>;
    const { db: hydrated, changed } = hydrateAndUpgradeDb(parsed);
    if (changed || (!IS_VERCEL && !fs.existsSync(RUNTIME_DB_PATH))) {
      writeLocalDbFile(hydrated);
    }
    return hydrated;
  } catch (err) {
    console.error('Error loading database, reinitializing:', err);
    return createInitialDb();
  }
}

export let db: DatabaseSchema = loadInitialLocalDatabase();
let lastKvSyncMs = 0;
const KV_SYNC_TTL_MS = 2000;

export async function syncDatabaseFromRemoteIfConfigured(): Promise<void> {
  const kv = getKvConfig();
  if (!kv) return;

  const now = Date.now();
  if (now - lastKvSyncMs < KV_SYNC_TTL_MS) return;

  try {
    const res = await fetch(`${kv.url}/get/${encodeURIComponent(KV_STORAGE_KEY)}`, {
      headers: { Authorization: `Bearer ${kv.token}` },
      signal: AbortSignal.timeout(3000),
    });
    if (!res.ok) return;
    const data = (await res.json()) as { result?: string | null };
    lastKvSyncMs = now;
    if (data.result) {
      const parsed = JSON.parse(data.result) as Partial<DatabaseSchema>;
      const { db: hydrated } = hydrateAndUpgradeDb(parsed);
      db = hydrated;
    } else {
      await persistDatabaseToRemote();
    }
  } catch (err) {
    console.warn('Remote KV sync skipped:', err instanceof Error ? err.message : err);
  }
}

async function persistDatabaseToRemote(): Promise<void> {
  const kv = getKvConfig();
  if (!kv) return;
  try {
    await fetch(`${kv.url}/set/${encodeURIComponent(KV_STORAGE_KEY)}`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${kv.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(JSON.stringify(db)),
      signal: AbortSignal.timeout(3000),
    });
    lastKvSyncMs = Date.now();
  } catch (err) {
    console.warn('Remote KV write skipped:', err instanceof Error ? err.message : err);
  }
}

export function saveDatabase(): void {
  writeLocalDbFile(db);
  if (getKvConfig()) {
    void persistDatabaseToRemote();
  }
}

export function pruneExpiredOrdersFromDb(): void {
  const beforeCount = db.orders.length;
  db.orders = db.orders.filter((o) => isOrderWithin24Hours(o));
  if (db.orders.length !== beforeCount) {
    saveDatabase();
  }
}

interface SignedSessionPayload {
  uid: string;
  email: string;
  name: string;
  role: 'customer' | 'admin';
  exp: number;
  jti: string;
}

export function createSignedSessionToken(user: CustomerUser): string {
  const payload: SignedSessionPayload = {
    uid: user.id,
    email: user.email.toLowerCase(),
    name: user.name,
    role: user.email.toLowerCase() === ADMIN_EMAIL ? 'admin' : 'customer',
    exp: Date.now() + SESSION_DURATION_MS,
    jti: crypto.randomBytes(12).toString('hex'),
  };
  const encodedPayload = Buffer.from(JSON.stringify(payload), 'utf-8').toString('base64url');
  const signature = crypto
    .createHmac('sha256', getSessionSigningSecret())
    .update(encodedPayload)
    .digest('base64url');
  return `fsn1.${encodedPayload}.${signature}`;
}

export function verifySignedSessionToken(token: string): SignedSessionPayload | null {
  if (!token.startsWith('fsn1.')) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [, encodedPayload, providedSig] = parts;
  if (!encodedPayload || !providedSig) return null;

  const expectedSig = crypto
    .createHmac('sha256', getSessionSigningSecret())
    .update(encodedPayload)
    .digest('base64url');

  const sigA = Buffer.from(providedSig);
  const sigB = Buffer.from(expectedSig);
  if (sigA.length !== sigB.length || !crypto.timingSafeEqual(sigA, sigB)) {
    return null;
  }

  try {
    const parsed = JSON.parse(
      Buffer.from(encodedPayload, 'base64url').toString('utf-8')
    ) as SignedSessionPayload;
    if (!parsed.uid || !parsed.email || typeof parsed.exp !== 'number') {
      return null;
    }
    if (parsed.exp < Date.now()) {
      return null;
    }
    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
    if (db.revokedTokens?.includes(tokenHash)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function revokeSessionToken(token: string): void {
  db.sessions = db.sessions.filter((s) => s.token !== token);
  const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
  if (!db.revokedTokens) db.revokedTokens = [];
  if (!db.revokedTokens.includes(tokenHash)) {
    db.revokedTokens.push(tokenHash);
    if (db.revokedTokens.length > 200) {
      db.revokedTokens = db.revokedTokens.slice(-200);
    }
  }
  saveDatabase();
}

export function resolveUserFromSessionToken(token: string): CustomerUser | null {
  if (!token) return null;

  // 1. Check signed serverless token first (survives Vercel cold starts)
  const verified = verifySignedSessionToken(token);
  if (verified) {
    let existing = db.users.find(
      (u) => u.id === verified.uid || u.email.toLowerCase() === verified.email
    );
    const expectedRole: 'customer' | 'admin' =
      verified.email === ADMIN_EMAIL ? 'admin' : 'customer';
    if (!existing) {
      existing = {
        id: verified.uid,
        name: verified.name || verified.email.split('@')[0],
        email: verified.email,
        phone: '',
        avatar: '',
        role: expectedRole,
        authProvider: 'google_workspace_session',
        favouriteDishIds: [],
        createdAt: new Date().toISOString(),
      };
      db.users.push(existing);
    } else {
      existing.role = expectedRole;
    }
    return existing;
  }

  // 2. Fallback to persisted session records
  const now = Date.now();
  const sessionIndex = db.sessions.findIndex((s) => s.token === token);
  if (sessionIndex === -1) return null;

  const session = db.sessions[sessionIndex];
  if (session.expiresAt < now) {
    db.sessions.splice(sessionIndex, 1);
    saveDatabase();
    return null;
  }

  const user = db.users.find((u) => u.id === session.userId);
  return user || null;
}

export function isServerlessRuntime(): boolean {
  return IS_VERCEL;
}
