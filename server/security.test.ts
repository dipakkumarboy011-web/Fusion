import assert from 'node:assert/strict';
import fs from 'node:fs';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { createFusionApp } from './app.ts';
import {
  DATA_RETENTION_TTL_MS,
  DEFAULT_DELIVERY_ORIGIN,
  db,
  pruneExpiredDataFromDb,
  type DatabaseSchema,
} from './db.ts';
import { buildIstTimestampMs, getIstTimeParts } from '../src/utils/restaurantHours.ts';

const DB_FILE_PATH = path.resolve(process.cwd(), 'data', 'fusion-db.json');

interface SavedStateSnapshot {
  dbFileExisted: boolean;
  dbFileContent: string;
  inMemoryDb: DatabaseSchema;
  env: {
    CRON_SECRET?: string;
    SESSION_SECRET?: string;
  };
  originalDateNow: () => number;
}

async function apiJson(
  baseUrl: string,
  route: string,
  options: {
    method?: string;
    token?: string;
    visitorToken?: string;
    headers?: Record<string, string>;
    body?: unknown;
  } = {}
) {
  const headers: Record<string, string> = {
    ...(options.headers || {}),
  };
  if (options.token) {
    headers.Authorization = `Bearer ${options.token}`;
  }
  if (options.visitorToken) {
    headers['X-Visitor-Token'] = options.visitorToken;
  }
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  const res = await fetch(`${baseUrl}${route}`, {
    method: options.method || 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  const text = await res.text();
  let json: any = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = { raw: text };
  }
  return { status: res.status, headers: res.headers, json };
}

describe('Fusion Restaurant Privacy, No-Admin Lockdown, Isolation & 72h Retention Suite', () => {
  let server: ReturnType<ReturnType<typeof createFusionApp>['listen']>;
  let baseUrl = '';
  let snapshot: SavedStateSnapshot;
  let openIstTimestampMs = 0;

  before(async () => {
    const todayIst = getIstTimeParts(Date.now());
    openIstTimestampMs = buildIstTimestampMs(
      todayIst.year,
      todayIst.month,
      todayIst.day,
      14,
      0,
      0
    );

    const dbFileExisted = fs.existsSync(DB_FILE_PATH);
    const dbFileContent = dbFileExisted ? fs.readFileSync(DB_FILE_PATH, 'utf-8') : '';

    snapshot = {
      dbFileExisted,
      dbFileContent,
      inMemoryDb: JSON.parse(JSON.stringify(db)) as DatabaseSchema,
      env: {
        CRON_SECRET: process.env.CRON_SECRET,
        SESSION_SECRET: process.env.SESSION_SECRET,
      },
      originalDateNow: Date.now,
    };

    process.env.CRON_SECRET = 'test_cron_secret_fusion_72h';
    process.env.SESSION_SECRET = 'test_session_secret_fusion_hmac_256';
    Date.now = () => openIstTimestampMs;

    db.users = [];
    db.sessions = [];
    db.revokedTokens = [];
    db.userTokenEpochs = {};
    db.addresses = [];
    db.orders = [];
    db.accountingSummaries = [];
    db.auditLogs = [];
    delete db.lastRetentionRun;
    db.settings.whatsappNumber = '919664253541';
    db.settings.secondaryWhatsappNumber = '918678819788';
    db.whatsappDispatchSequence = 0;
    db.settings.isAcceptingOrders = true;
    db.settings.codEnabled = true;
    db.settings.upiEnabled = true;

    const app = createFusionApp();
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  after(async () => {
    Date.now = snapshot.originalDateNow;
    await new Promise<void>((resolve) => server.close(() => resolve()));

    Object.assign(db, snapshot.inMemoryDb);

    if (snapshot.env.CRON_SECRET === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = snapshot.env.CRON_SECRET;

    if (snapshot.env.SESSION_SECRET === undefined) delete process.env.SESSION_SECRET;
    else process.env.SESSION_SECRET = snapshot.env.SESSION_SECRET;

    if (snapshot.dbFileExisted) {
      fs.writeFileSync(DB_FILE_PATH, snapshot.dbFileContent, 'utf-8');
    } else if (fs.existsSync(DB_FILE_PATH)) {
      fs.unlinkSync(DB_FILE_PATH);
    }
  });

  it('isolates customer orders & addresses and blocks forged visitor identities', async () => {
    const signA = await apiJson(baseUrl, '/api/auth/session-signin', {
      method: 'POST',
      body: { email: 'alice.test@example.com', name: 'Alice', phone: '9876543210' },
    });
    assert.equal(signA.status, 200);
    const tokenA = signA.json.token as string;
    assert.equal(signA.json.user.role, 'customer');

    const signB = await apiJson(baseUrl, '/api/auth/session-signin', {
      method: 'POST',
      body: { email: 'bob.test@example.com', name: 'Bob', phone: '9876500000' },
    });
    assert.equal(signB.status, 200);
    const tokenB = signB.json.token as string;
    assert.equal(signB.json.user.role, 'customer');

    const addrRes = await apiJson(baseUrl, '/api/addresses', {
      method: 'POST',
      token: tokenA,
      body: {
        label: 'Home',
        recipientName: 'Alice',
        phone: '9876543210',
        houseDetails: 'Plot 12',
        streetLocality: 'Kuchaikote Main Road',
        city: 'Gopalganj',
        pinCode: '841501',
        lat: 26.5592,
        lng: 84.3312,
      },
    });
    assert.equal(addrRes.status, 201);
    const aliceAddrId = addrRes.json.address.id as string;

    const orderRes = await apiJson(baseUrl, '/api/orders', {
      method: 'POST',
      token: tokenA,
      body: {
        customerName: 'Alice',
        customerPhone: '9876543210',
        addressId: aliceAddrId,
        items: [{ dishId: 'paneer-manchurian', quantity: 1, portion: 'Full' }],
        paymentMethod: 'Cash on Delivery',
      },
    });
    assert.equal(orderRes.status, 201);
    const aliceOrderId = orderRes.json.order.id as string;

    // Customer B cannot see Alice's data in bootstrap or addresses
    const bootB = await apiJson(baseUrl, '/api/bootstrap', { token: tokenB });
    assert.equal(bootB.status, 200);
    assert.equal(bootB.json.addresses.length, 0);
    assert.equal(bootB.json.orders.length, 0);

    // Customer B cannot read or hide Alice's order, nor modify/delete Alice's address
    const readOrderAsB = await apiJson(baseUrl, `/api/orders/${aliceOrderId}`, { token: tokenB });
    assert.equal(readOrderAsB.status, 403);

    const hideOrderAsB = await apiJson(baseUrl, `/api/orders/${aliceOrderId}/history`, {
      method: 'DELETE',
      token: tokenB,
    });
    assert.equal(hideOrderAsB.status, 403);

    const updateAddrAsB = await apiJson(baseUrl, `/api/addresses/${aliceAddrId}`, {
      method: 'PUT',
      token: tokenB,
      body: { streetLocality: 'Tampered Street' },
    });
    assert.equal(updateAddrAsB.status, 403);

    const deleteAddrAsB = await apiJson(baseUrl, `/api/addresses/${aliceAddrId}`, {
      method: 'DELETE',
      token: tokenB,
    });
    assert.equal(deleteAddrAsB.status, 403);

    // Anonymous guest gets signed visitorToken; forged raw visitor tokens cannot access orders
    const guestBoot = await apiJson(baseUrl, '/api/bootstrap');
    assert.equal(guestBoot.status, 200);
    assert.ok(guestBoot.json.visitorToken);

    const guestOrder = await apiJson(baseUrl, '/api/orders', {
      method: 'POST',
      visitorToken: guestBoot.json.visitorToken,
      body: {
        customerName: 'GuestOne',
        customerPhone: '9999988888',
        addressPayload: {
          recipientName: 'GuestOne',
          phone: '9999988888',
          houseDetails: 'Shop 4',
          streetLocality: 'Bazar Road',
          city: 'Kuchaikote',
          pinCode: '841501',
          lat: 26.5592,
          lng: 84.3312,
        },
        items: [{ dishId: 'paneer-manchurian', quantity: 1, portion: 'Full' }],
        paymentMethod: 'Cash on Delivery',
      },
    });
    assert.equal(guestOrder.status, 201);
    const guestOrderId = guestOrder.json.order.id as string;

    const validGuestRead = await apiJson(baseUrl, `/api/orders/${guestOrderId}`, {
      visitorToken: guestBoot.json.visitorToken,
    });
    assert.equal(validGuestRead.status, 200);

    const forgedVisitorRead = await apiJson(baseUrl, `/api/orders/${guestOrderId}`, {
      headers: {
        'X-Visitor-Id': guestBoot.json.visitorId,
        'X-Visitor-Token': 'fvis1.forged.invalidsig',
      },
    });
    assert.equal(forgedVisitorRead.status, 403);
  });

  it('permanently removes Admin Panel & Passcode endpoints and locks official Kuchaikote location + WhatsApp number', async () => {
    const custRes = await apiJson(baseUrl, '/api/auth/session-signin', {
      method: 'POST',
      body: { email: 'biswasmurari63@gmail.com', name: 'Store Guest' },
    });
    assert.equal(custRes.status, 200);
    // Even owner email only resolves as customer with no admin privileges
    assert.equal(custRes.json.user.role, 'customer');
    const custToken = custRes.json.token as string;

    const ownerSetupAttempt = await apiJson(baseUrl, '/api/auth/owner-setup', {
      method: 'POST',
      body: { email: 'biswasmurari63@gmail.com', password: 'OwnerSecure#2026' },
    });
    assert.equal(ownerSetupAttempt.status, 403);

    const adminLoginAttempt = await apiJson(baseUrl, '/api/auth/admin-login', {
      method: 'POST',
      body: { email: 'biswasmurari63@gmail.com', password: 'OwnerSecure#2026' },
    });
    assert.equal(adminLoginAttempt.status, 403);

    const adminOverviewAttempt = await apiJson(baseUrl, '/api/admin/overview', {
      token: custToken,
    });
    assert.equal(adminOverviewAttempt.status, 403);

    const adminOriginAttempt = await apiJson(baseUrl, '/api/admin/delivery-origin', {
      method: 'PUT',
      token: custToken,
      body: { lat: 28.6139, lng: 77.209 },
    });
    assert.equal(adminOriginAttempt.status, 403);

    const adminSettingsAttempt = await apiJson(baseUrl, '/api/admin/settings', {
      method: 'PUT',
      token: custToken,
      body: { whatsappNumber: '910000000002' },
    });
    assert.equal(adminSettingsAttempt.status, 403);

    const adminOrderPatchAttempt = await apiJson(baseUrl, '/api/admin/orders/FSN-123/status', {
      method: 'PATCH',
      token: custToken,
      body: { paymentVerificationStatus: 'Payment Verified' },
    });
    assert.equal(adminOrderPatchAttempt.status, 403);

    const adminDishPostAttempt = await apiJson(baseUrl, '/api/admin/dishes', {
      method: 'POST',
      token: custToken,
      body: { name: 'Injected Dish', price: 1 },
    });
    assert.equal(adminDishPostAttempt.status, 403);

    const ownerStaffAttempt = await apiJson(baseUrl, '/api/owner/staff', {
      token: custToken,
    });
    assert.equal(ownerStaffAttempt.status, 403);

    const ownerAuditAttempt = await apiJson(baseUrl, '/api/owner/audit-logs', {
      token: custToken,
    });
    assert.equal(ownerAuditAttempt.status, 403);

    const pubWhatsappPost = await apiJson(baseUrl, '/api/settings/whatsapp-number', {
      method: 'POST',
      token: custToken,
      body: { whatsappNumber: '910000000001' },
    });
    assert.equal(pubWhatsappPost.status, 403);

    // Official restaurant coordinates remain permanently locked to Kuchaikote on server
    assert.equal(db.deliveryOrigin.lat, DEFAULT_DELIVERY_ORIGIN.lat);
    assert.equal(db.deliveryOrigin.lng, DEFAULT_DELIVERY_ORIGIN.lng);

    const distCheck = await apiJson(baseUrl, '/api/delivery/check', {
      method: 'POST',
      body: {
        lat: DEFAULT_DELIVERY_ORIGIN.lat,
        lng: DEFAULT_DELIVERY_ORIGIN.lng,
        subtotal: 200,
      },
    });
    assert.equal(distCheck.status, 200);
    assert.ok(distCheck.json.distanceKm <= 0.2);
    assert.equal(distCheck.json.eligible, true);

    const farCheck = await apiJson(baseUrl, '/api/delivery/check', {
      method: 'POST',
      body: {
        lat: 28.6139,
        lng: 77.209,
        subtotal: 500,
      },
    });
    assert.equal(farCheck.status, 200);
    assert.equal(farCheck.json.eligible, false);

    // Bootstrap contains no ownerSetupRequired prompt
    const boot = await apiJson(baseUrl, '/api/bootstrap', { token: custToken });
    assert.equal(boot.status, 200);
    assert.equal(boot.json.authConfig.ownerSetupRequired, undefined);
    assert.equal(boot.json.authConfig.firebaseConfigured, true);
  });

  it('prevents order price, payment status, and WhatsApp redirect tampering', async () => {
    const custRes = await apiJson(baseUrl, '/api/auth/session-signin', {
      method: 'POST',
      body: { email: 'tamper.test@example.com', name: 'Tamper Tester' },
    });
    const custToken = custRes.json.token as string;

    // Attempt to tamper item unitPrice=1, total=1, paymentStatus='Paid Verified', adminWhatsappNumber='910000000000'
    const tamperedOrder = await apiJson(baseUrl, '/api/orders', {
      method: 'POST',
      token: custToken,
      body: {
        customerName: 'Tamper Tester',
        customerPhone: '9876543211',
        adminWhatsappNumber: '910000000000',
        paymentMethod: 'Online Payment (UPI)',
        paymentStatus: 'Paid Verified',
        paymentVerificationStatus: 'Payment Verified',
        total: 1,
        isDirectOrder: false,
        addressPayload: {
          recipientName: 'Tamper Tester',
          phone: '9876543211',
          houseDetails: 'Flat 2',
          streetLocality: 'Station Road',
          city: 'Kuchaikote',
          pinCode: '841501',
          lat: 26.5592,
          lng: 84.3312,
        },
        items: [
          {
            dishId: 'paneer-manchurian',
            quantity: 2,
            portion: 'Full',
            unitPrice: 1,
          },
        ],
      },
    });

    assert.equal(tamperedOrder.status, 201);
    const created = tamperedOrder.json.order;
    // Full Paneer Manchurian is ₹180 -> 2x = ₹360 subtotal with ₹0 delivery fee & ₹0 tax
    assert.equal(created.items[0].unitPrice, 180);
    assert.equal(created.subtotal, 360);
    assert.equal(created.deliveryFee, 0);
    assert.equal(created.tax, 0);
    assert.equal(created.total, 360);
    assert.equal(created.paymentStatus, 'Pending Collection');
    assert.equal(created.paymentVerificationStatus, 'Awaiting Payment Screenshot');
    assert.ok(
      String(tamperedOrder.json.whatsappUrl).startsWith(
        `https://wa.me/${db.settings.whatsappNumber}`
      )
    );
  });

  it('enforces 72-hour automatic deletion via /api/cron/cleanup while keeping active orders & anonymized accounting summaries', async () => {
    const unauthorizedCron = await apiJson(baseUrl, '/api/cron/cleanup');
    assert.equal(unauthorizedCron.status, 401);

    const nowMs = Date.now();
    const expiredIso = new Date(nowMs - DATA_RETENTION_TTL_MS - 3600 * 1000).toISOString(); // 73h ago
    const activeOldIso = new Date(nowMs - DATA_RETENTION_TTL_MS - 6 * 3600 * 1000).toISOString(); // 78h ago
    const recentIso = new Date(nowMs - 6 * 3600 * 1000).toISOString(); // 6h ago

    db.orders = [];
    db.addresses = [];
    db.accountingSummaries = [];
    db.users = [];

    db.users.push(
      {
        id: 'cust_expired',
        name: 'Expired Customer',
        email: 'expired.cust@example.com',
        phone: '9111111111',
        avatar: '',
        role: 'customer',
        authProvider: 'google_workspace_session',
        favouriteDishIds: [],
        createdAt: expiredIso,
        lastActiveAt: expiredIso,
      },
      {
        id: 'cust_active_order',
        name: 'Active Order Customer',
        email: 'active.cust@example.com',
        phone: '9222222222',
        avatar: '',
        role: 'customer',
        authProvider: 'google_workspace_session',
        favouriteDishIds: [],
        createdAt: activeOldIso,
        lastActiveAt: activeOldIso,
      },
      {
        id: 'cust_recent',
        name: 'Recent Customer',
        email: 'recent.cust@example.com',
        phone: '9333333333',
        avatar: '',
        role: 'customer',
        authProvider: 'google_workspace_session',
        favouriteDishIds: [],
        createdAt: recentIso,
        lastActiveAt: recentIso,
      }
    );

    const expiredAddr = {
      id: 'addr_expired',
      userId: 'cust_expired',
      label: 'Home' as const,
      recipientName: 'Expired Customer',
      phone: '9111111111',
      houseDetails: 'Old House',
      streetLocality: 'Old Street',
      landmark: '',
      city: 'Kuchaikote',
      pinCode: '841501',
      formattedAddress: 'Old House, Old Street, Kuchaikote',
      lat: 26.56,
      lng: 84.33,
      isDefault: true,
      createdAt: expiredIso,
      updatedAt: expiredIso,
    };

    const activeOrderAddr = {
      id: 'addr_active_order',
      userId: 'cust_active_order',
      label: 'Home' as const,
      recipientName: 'Active Order Customer',
      phone: '9222222222',
      houseDetails: 'Active House',
      streetLocality: 'Active Street',
      landmark: '',
      city: 'Kuchaikote',
      pinCode: '841501',
      formattedAddress: 'Active House, Active Street, Kuchaikote',
      lat: 26.56,
      lng: 84.33,
      isDefault: true,
      createdAt: activeOldIso,
      updatedAt: activeOldIso,
    };

    const recentAddr = {
      id: 'addr_recent',
      userId: 'cust_recent',
      label: 'Home' as const,
      recipientName: 'Recent Customer',
      phone: '9333333333',
      houseDetails: 'Recent House',
      streetLocality: 'Recent Street',
      landmark: '',
      city: 'Kuchaikote',
      pinCode: '841501',
      formattedAddress: 'Recent House, Recent Street, Kuchaikote',
      lat: 26.56,
      lng: 84.33,
      isDefault: true,
      createdAt: recentIso,
      updatedAt: recentIso,
    };

    db.addresses.push(expiredAddr, activeOrderAddr, recentAddr);

    db.orders.push(
      {
        id: 'FSN-EXPIRED-73H',
        userId: 'cust_expired',
        customerName: 'Expired Customer',
        customerEmail: 'expired.cust@example.com',
        customerPhone: '9111111111',
        items: [],
        address: expiredAddr,
        specialInstructions: '',
        subtotal: 200,
        deliveryFee: 40,
        tax: 10,
        discount: 0,
        total: 250,
        paymentMethod: 'Cash on Delivery',
        paymentStatus: 'Paid Verified',
        confirmationStatus: 'Confirmed by Restaurant',
        stage: 'Delivered',
        estimatedDeliveryMinutes: 30,
        whatsappMessage: 'sensitive message',
        whatsappUrl: 'https://wa.me/919664253541',
        createdAt: expiredIso,
        updatedAt: expiredIso,
        statusHistory: [],
      },
      {
        id: 'FSN-ACTIVE-KEEP',
        userId: 'cust_active_order',
        customerName: 'Active Order Customer',
        customerEmail: 'active.cust@example.com',
        customerPhone: '9222222222',
        items: [],
        address: activeOrderAddr,
        specialInstructions: '',
        subtotal: 300,
        deliveryFee: 0,
        tax: 15,
        discount: 0,
        total: 315,
        paymentMethod: 'Online Payment (UPI)',
        paymentStatus: 'Pending Collection',
        confirmationStatus: 'Confirmed by Restaurant',
        stage: 'Preparing Food',
        estimatedDeliveryMinutes: 30,
        whatsappMessage: 'active message',
        whatsappUrl: 'https://wa.me/919664253541',
        createdAt: activeOldIso,
        updatedAt: activeOldIso,
        statusHistory: [],
      },
      {
        id: 'FSN-RECENT-KEEP',
        userId: 'cust_recent',
        customerName: 'Recent Customer',
        customerEmail: 'recent.cust@example.com',
        customerPhone: '9333333333',
        items: [],
        address: recentAddr,
        specialInstructions: '',
        subtotal: 180,
        deliveryFee: 40,
        tax: 9,
        discount: 0,
        total: 229,
        paymentMethod: 'Cash on Delivery',
        paymentStatus: 'Pending Collection',
        confirmationStatus: 'Confirmed by Restaurant',
        stage: 'Delivered',
        estimatedDeliveryMinutes: 30,
        whatsappMessage: 'recent message',
        whatsappUrl: 'https://wa.me/919664253541',
        createdAt: recentIso,
        updatedAt: recentIso,
        statusHistory: [],
      }
    );

    const cronRes = await apiJson(baseUrl, '/api/cron/cleanup', {
      method: 'GET',
      token: 'test_cron_secret_fusion_72h',
    });
    assert.equal(cronRes.status, 200);
    assert.equal(cronRes.json.ok, true);
    assert.equal(cronRes.json.report.deletedOrdersCount, 1);
    assert.equal(cronRes.json.report.archivedAccountingCount, 1);
    assert.equal(cronRes.json.report.preservedActiveOrdersCount, 1);
    assert.equal(cronRes.json.report.deletedAddressesCount, 1);
    assert.equal(cronRes.json.report.deletedCustomersCount, 1);

    assert.equal(db.orders.some((o) => o.id === 'FSN-EXPIRED-73H'), false);
    assert.equal(db.addresses.some((a) => a.id === 'addr_expired'), false);
    assert.equal(db.users.some((u) => u.id === 'cust_expired'), false);

    assert.equal(db.orders.some((o) => o.id === 'FSN-ACTIVE-KEEP'), true);
    assert.equal(db.orders.some((o) => o.id === 'FSN-RECENT-KEEP'), true);
    assert.equal(db.addresses.some((a) => a.id === 'addr_active_order'), true);
    assert.equal(db.users.some((u) => u.id === 'cust_active_order'), true);

    const summary = db.accountingSummaries.find(
      (s) => s.orderId === 'FSN-EXPIRED-73H'
    );
    assert.ok(summary);
    assert.equal(summary.total, 250);
    const serialized = JSON.stringify(summary);
    assert.equal(serialized.includes('Expired Customer'), false);
    assert.equal(serialized.includes('9111111111'), false);
    assert.equal(serialized.includes('expired.cust@example.com'), false);
    assert.equal(serialized.includes('Old House'), false);

    const secondRun = pruneExpiredDataFromDb(nowMs, false);
    assert.equal(secondRun.deletedOrdersCount, 0);
    assert.equal(secondRun.archivedAccountingCount, 0);
    assert.equal(secondRun.preservedActiveOrdersCount, 1);
  });

  it('alternates consecutive customer orders cleanly between 919664253541 and 918678819788 without losing or skipping turns on retries or invalid requests', async () => {
    db.whatsappDispatchSequence = 0;
    db.settings.whatsappNumber = '919664253541';
    db.settings.secondaryWhatsappNumber = '918678819788';

    const guestInit = await apiJson(baseUrl, '/api/auth/cookie-consent', {
      method: 'POST',
      body: { accepted: true },
    });
    assert.equal(guestInit.status, 200);
    const visitorToken = guestInit.json.visitorToken as string;

    const placeOrder = (key: string, paymentMethod: 'Cash on Delivery' | 'Online Payment (UPI)' = 'Cash on Delivery') =>
      apiJson(baseUrl, '/api/orders', {
        method: 'POST',
        visitorToken,
        body: {
          customerName: 'Test Customer',
          clientOrderKey: key,
          paymentMethod,
          addressPayload: {
            recipientName: 'Test Customer',
            streetLocality: 'Kuchaikote Bazaar, Bihar 841501',
            formattedAddress: 'Kuchaikote Bazaar, Bihar 841501',
            lat: 26.561,
            lng: 84.332,
          },
          items: [{ dishId: 'veg-chowmein', quantity: 2, portion: 'Full' }],
        },
      });

    // Order 1 -> Primary 919664253541
    const order1 = await placeOrder('alt_order_key_1', 'Cash on Delivery');
    assert.equal(order1.status, 201);
    assert.equal(order1.json.assignedWhatsappNumber, '919664253541');
    assert.ok(String(order1.json.whatsappUrl).startsWith('https://wa.me/919664253541?text='));
    assert.equal(order1.json.order.deliveryFee, 0);
    assert.equal(order1.json.order.tax, 0);
    assert.equal(order1.json.order.total, order1.json.order.subtotal);

    // Duplicate retry with identical clientOrderKey MUST return Order 1 & NOT advance sequence
    const retry1 = await placeOrder('alt_order_key_1', 'Cash on Delivery');
    assert.equal(retry1.status, 200);
    assert.equal(retry1.json.duplicatePrevented, true);
    assert.equal(retry1.json.order.id, order1.json.order.id);
    assert.equal(retry1.json.assignedWhatsappNumber, '919664253541');

    // Invalid empty order MUST fail cleanly & NOT advance sequence
    const failedOrder = await apiJson(baseUrl, '/api/orders', {
      method: 'POST',
      visitorToken,
      body: {
        customerName: 'Invalid Customer',
        items: [],
      },
    });
    assert.equal(failedOrder.status, 400);

    // Order 2 -> Secondary 918678819788 (+91 86788 19788)
    const order2 = await placeOrder('alt_order_key_2', 'Online Payment (UPI)');
    assert.equal(order2.status, 201);
    assert.equal(order2.json.assignedWhatsappNumber, '918678819788');
    assert.ok(String(order2.json.whatsappUrl).startsWith('https://wa.me/918678819788?text='));
    assert.equal(order2.json.order.deliveryFee, 0);
    assert.equal(order2.json.order.tax, 0);

    // Order 3 -> Primary 919664253541
    const order3 = await placeOrder('alt_order_key_3', 'Cash on Delivery');
    assert.equal(order3.status, 201);
    assert.equal(order3.json.assignedWhatsappNumber, '919664253541');
    assert.ok(String(order3.json.whatsappUrl).startsWith('https://wa.me/919664253541?text='));

    // Order 4 -> Secondary 918678819788
    const order4 = await placeOrder('alt_order_key_4', 'Cash on Delivery');
    assert.equal(order4.status, 201);
    assert.equal(order4.json.assignedWhatsappNumber, '918678819788');
    assert.ok(String(order4.json.whatsappUrl).startsWith('https://wa.me/918678819788?text='));
  });

  it('validates /api/geocode/search query length and resolves coordinate queries cleanly', async () => {
    const shortRes = await apiJson(baseUrl, '/api/geocode/search?q=a');
    assert.equal(shortRes.status, 400);

    const coordRes = await apiJson(
      baseUrl,
      '/api/geocode/search?q=26.56510,84.33520'
    );
    assert.equal(coordRes.status, 200);
    assert.ok(Array.isArray(coordRes.json.results));
    assert.equal(coordRes.json.results.length, 1);
    assert.equal(coordRes.json.results[0].lat, 26.5651);
    assert.equal(coordRes.json.results[0].lng, 84.3352);
  });
});
