import test from 'node:test';
import assert from 'node:assert/strict';
import {
  OFFICIAL_PRIMARY_WHATSAPP_NUMBER,
  OFFICIAL_SECONDARY_WHATSAPP_NUMBER,
  buildWhatsAppClickToChatUrl,
  calculateCartTotals,
  calculateItemUnitPrice,
  computeCustomerOrderStats,
  generateDirectWhatsAppMessage,
  generateWhatsAppOrderMessage,
  parseDeliveryMinutes,
  parseVoiceOrderCommand,
  selectNextAlternatingWhatsAppNumber,
  validateIndianAddress,
} from './ordering.ts';
import type { CartItem, Dish, OrderRecord } from '../types/fusion.ts';

const sampleButterChicken: Dish = {
  id: 'butter-chicken',
  name: 'Butter Chicken',
  description: 'Signature charred chicken tikka in velvety makhani gravy.',
  price: 249,
  categoryId: 'indian-non-veg',
  restaurantId: 'spice-haven',
  restaurantName: 'Spice Haven',
  image: '/test.jpg',
  isVeg: false,
  rating: 4.8,
  reviewCount: 340,
  prepTimeMinutes: '25-30 min',
  featured: true,
  available: true,
  customizationConfig: {
    allowSpiceLevel: true,
    allowExtraCheese: true,
    extraCheesePrice: 40,
    availableAddons: [
      { id: 'extra-butter', name: 'Extra Amul Butter', price: 30, isVeg: true },
    ],
  },
};

const sampleButterPaneer: Dish = {
  ...sampleButterChicken,
  id: 'butter-paneer',
  name: 'Butter Paneer',
  price: 229,
  isVeg: true,
};

const sampleCheeseNaan: Dish = {
  ...sampleButterChicken,
  id: 'extra-cheese-naan',
  name: 'Extra Cheese Naan',
  price: 99,
  isVeg: true,
};

test('calculateItemUnitPrice computes base price + extra cheese + addons accurately', () => {
  const baseOnly = calculateItemUnitPrice(sampleButterChicken, {
    spiceLevel: 'Medium',
    extraCheese: false,
    selectedAddons: [],
  });
  assert.equal(baseOnly, 249);

  const withCustomizations = calculateItemUnitPrice(sampleButterChicken, {
    spiceLevel: 'Spicy',
    extraCheese: true,
    selectedAddons: [{ id: 'extra-butter', name: 'Extra Amul Butter', price: 30, isVeg: true }],
  });
  assert.equal(withCustomizations, 249 + 40 + 30);
});

test('calculateCartTotals computes exact subtotal, delivery fee, tax, and total', () => {
  const items: CartItem[] = [
    {
      cartItemId: '1',
      dish: sampleButterChicken,
      quantity: 1,
      unitPrice: 249,
      customization: { selectedAddons: [] },
    },
    {
      cartItemId: '2',
      dish: sampleButterPaneer,
      quantity: 2,
      unitPrice: 229,
      customization: { selectedAddons: [] },
    },
    {
      cartItemId: '3',
      dish: sampleCheeseNaan,
      quantity: 2,
      unitPrice: 99,
      customization: { selectedAddons: [] },
    },
  ];

  const totals = calculateCartTotals(items, 40, 1000, 5, 0);
  assert.equal(totals.itemCount, 5);
  assert.equal(totals.subtotal, 905);
  assert.equal(totals.deliveryFee, 0);
  assert.equal(totals.tax, 0);
  assert.equal(totals.total, 905);
});

test('generateDirectWhatsAppMessage formats Hinglish direct order message dynamically', () => {
  const msg = generateDirectWhatsAppMessage({
    orderId: 'FSN-2026',
    customerName: 'Rahul',
    items: [
      { name: 'Butter Chicken', quantity: 2, unitPrice: 249 },
      { name: 'Butter Paneer', quantity: 1, unitPrice: 229 },
      { name: 'Extra Cheese Naan', quantity: 2, unitPrice: 99 },
    ],
    addressText: 'मकान नंबर 12, इंदिरानगर, बेंगलुरु',
    specialInstructions: 'Less spicy',
    estimatedDeliveryMinutes: 30,
  });

  assert.ok(msg.includes('🍽️ FUSION - NEW ORDER'));
  assert.ok(msg.includes('Customer (Naam): Rahul'));
  assert.ok(msg.includes('1. Butter Chicken × 2 = ₹498'));
  assert.ok(msg.includes('2. Butter Paneer × 1 = ₹229'));
  assert.ok(msg.includes('3. Extra Cheese Naan × 2 = ₹198'));
  assert.ok(msg.includes('Total Items: 5'));
  assert.ok(msg.includes('Total: ₹925'));
  assert.ok(msg.includes('Delivery Address: मकान नंबर 12, इंदिरानगर, बेंगलुरु'));
  assert.ok(msg.includes('Special Instructions: Less spicy'));
  assert.ok(msg.includes('Estimated Delivery: 30 minutes'));
  assert.ok(msg.includes('Order Status: New Order'));
  assert.ok(msg.includes('Thank you for choosing Fusion! ❤️'));

  const url = buildWhatsAppClickToChatUrl('+91 98765-43210', msg);
  assert.ok(url.startsWith('https://wa.me/919876543210?text='));

  // 10-digit Indian number without +91 automatically gets 91 prepended so wa.me redirects to that number
  const tenDigitUrl = buildWhatsAppClickToChatUrl('9876543210', msg);
  assert.ok(tenDigitUrl.startsWith('https://wa.me/919876543210?text='));

  // 11-digit with leading 0 also normalizes to 91
  const zeroPrefixUrl = buildWhatsAppClickToChatUrl('09876543210', msg);
  assert.ok(zeroPrefixUrl.startsWith('https://wa.me/919876543210?text='));
});

test('parseDeliveryMinutes extracts configurable delivery time from dish or restaurant', () => {
  assert.equal(parseDeliveryMinutes('25-30 min'), 30);
  assert.equal(parseDeliveryMinutes('35-45 min'), 40);
  assert.equal(parseDeliveryMinutes('20 min'), 20);
  assert.equal(parseDeliveryMinutes(undefined, 35), 35);
});

test('validateIndianAddress supports Hindi, English, Hinglish without mandatory phone or PIN', () => {
  const hindiValid = validateIndianAddress({
    recipientName: 'राहुल शर्मा',
    streetLocality: 'मकान 42, महात्मा गांधी रोड, इंदौर',
  });
  assert.equal(hindiValid.valid, true);

  const emptyInvalid = validateIndianAddress({
    recipientName: '',
    streetLocality: '',
  });
  assert.equal(emptyInvalid.valid, false);
});

test('parseVoiceOrderCommand identifies dishes, quantities, and spice notes in Hinglish and Hindi', () => {
  const allDishes = [sampleButterChicken, sampleButterPaneer, sampleCheeseNaan];

  const r1 = parseVoiceOrderCommand('Mujhe ek Butter Chicken chahiye', allDishes);
  assert.equal(r1.matchedItems.length, 1);
  assert.equal(r1.matchedItems[0].dish.id, 'butter-chicken');
  assert.equal(r1.matchedItems[0].quantity, 1);

  const r2 = parseVoiceOrderCommand(
    'मुझे दो बटर पनीर और तीन नान चाहिए कम तीखा',
    allDishes
  );
  assert.equal(r2.matchedItems.length, 2);
  assert.equal(r2.matchedItems[0].dish.id, 'extra-cheese-naan');
  assert.equal(r2.matchedItems[0].quantity, 3);
  assert.equal(r2.matchedItems[1].dish.id, 'butter-paneer');
  assert.equal(r2.matchedItems[1].quantity, 2);
  assert.ok(r2.specialInstructions.includes('Less spicy'));
});

test('computeCustomerOrderStats derives favourite dishes strictly from real order history', () => {
  const sampleOrders: OrderRecord[] = [
    {
      id: 'FSN-1',
      userId: 'guest',
      customerName: 'Rahul',
      customerEmail: '',
      customerPhone: '',
      items: [
        {
          dishId: 'butter-chicken',
          dishName: 'Butter Chicken',
          isVeg: false,
          quantity: 2,
          unitPrice: 249,
          lineTotal: 498,
          image: '/test.jpg',
          customizationSummary: '',
        },
      ],
      address: {
        id: 'a1',
        userId: 'guest',
        label: 'Home',
        recipientName: 'Rahul',
        phone: '',
        houseDetails: '',
        streetLocality: 'Indiranagar',
        landmark: '',
        city: 'Bengaluru',
        pinCode: '560038',
        formattedAddress: 'Indiranagar, Bengaluru',
        lat: 12.97,
        lng: 77.59,
        isDefault: true,
      },
      specialInstructions: '',
      subtotal: 498,
      deliveryFee: 0,
      tax: 0,
      discount: 0,
      total: 498,
      paymentMethod: 'Cash on Delivery',
      paymentStatus: 'Pending Collection',
      confirmationStatus: 'Pending WhatsApp Confirmation',
      stage: 'Order Placed',
      estimatedDeliveryMinutes: 30,
      whatsappMessage: '',
      whatsappUrl: '',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      statusHistory: [],
    },
  ];

  const stats = computeCustomerOrderStats(sampleOrders, [
    sampleButterChicken,
    sampleButterPaneer,
  ]);
  assert.equal(stats.totalOrders, 1);
  assert.equal(stats.totalSpent, 498);
  assert.equal(stats.favouriteDishes.length, 1);
  assert.equal(stats.favouriteDishes[0].dish.id, 'butter-chicken');
  assert.equal(stats.favouriteDishes[0].totalQuantity, 2);
});

test('catalog contains all 20 categories, 175 unique dishes, 175 unique WebP images, and valid Best Seller links', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const {
    INITIAL_DISHES,
    FOOD_CATEGORIES,
    INITIAL_RESTAURANTS,
    BEST_SELLER_DISH_IDS,
  } = await import('../data/initialData.ts');
  const {
    calculateItemUnitPrice: calcPrice,
    validateDishAddToCartSelection,
    formatCustomizationSummary,
  } = await import('./ordering.ts');

  assert.equal(FOOD_CATEGORIES.length, 20);
  assert.equal(INITIAL_DISHES.length, 175);

  const uniqueDishIds = new Set(INITIAL_DISHES.map((d) => d.id));
  assert.equal(uniqueDishIds.size, 175, 'Every dish ID must be unique');

  const uniqueDishImages = new Set(INITIAL_DISHES.map((d) => d.image));
  assert.equal(
    uniqueDishImages.size,
    175,
    'Every dish must have its own distinct WebP food photograph'
  );

  for (const dish of INITIAL_DISHES) {
    assert.ok(
      dish.image && dish.image.startsWith('/images/menu/') && dish.image.endsWith('.webp'),
      `Dish ${dish.id} missing valid WebP image path`
    );
    const diskPath = path.resolve(process.cwd(), 'public', dish.image.slice(1));
    assert.ok(fs.existsSync(diskPath), `Missing image asset on disk: ${diskPath}`);
  }

  // Verify Best Sellers link directly to canonical menu IDs (zero duplicates)
  assert.equal(BEST_SELLER_DISH_IDS.length, 6);
  for (const bestId of BEST_SELLER_DISH_IDS) {
    const matched = INITIAL_DISHES.filter((d) => d.id === bestId);
    assert.equal(matched.length, 1, `Best seller ${bestId} must exist exactly once`);
  }

  // Verify Half / Full mandatory selection & pricing
  const chickenBiryani = INITIAL_DISHES.find((d) => d.id === 'chicken-biryani')!;
  assert.equal(chickenBiryani.halfPrice, 80);
  assert.equal(chickenBiryani.fullPrice, 130);
  assert.equal(
    validateDishAddToCartSelection(chickenBiryani, { selectedAddons: [] }).valid,
    false
  );
  assert.equal(
    validateDishAddToCartSelection(chickenBiryani, {
      portion: 'Half',
      selectedAddons: [],
    }).valid,
    true
  );
  assert.equal(
    calcPrice(chickenBiryani, { portion: 'Half', selectedAddons: [] }),
    80
  );
  assert.equal(
    calcPrice(chickenBiryani, { portion: 'Full', selectedAddons: [] }),
    130
  );

  // Verify Rolls (+₹20 cheese), Burgers (+₹20 cheese), Pizza (+₹30 cheese, +₹10 extra veg)
  const paneerRoll = INITIAL_DISHES.find((d) => d.id === 'paneer-roll')!;
  assert.equal(calcPrice(paneerRoll, { extraCheese: false, selectedAddons: [] }), 70);
  assert.equal(calcPrice(paneerRoll, { extraCheese: true, selectedAddons: [] }), 90);

  const vegPizza = INITIAL_DISHES.find((d) => d.id === 'veg-pizza')!;
  assert.equal(calcPrice(vegPizza, { extraCheese: false, selectedAddons: [] }), 140);
  assert.equal(
    calcPrice(vegPizza, {
      extraCheese: true,
      selectedAddons: vegPizza.customizationConfig.availableAddons,
    }),
    140 + 30 + 10
  );
  assert.equal(
    formatCustomizationSummary({
      portion: 'Full',
      extraCheese: true,
      selectedAddons: vegPizza.customizationConfig.availableAddons,
    }),
    'Full · Extra Cheese · Extra Veg'
  );

  for (const cat of FOOD_CATEGORIES) {
    assert.ok(
      cat.image && cat.image.startsWith('/images/menu/'),
      `Category ${cat.id} missing valid local image path`
    );
  }
  for (const rest of INITIAL_RESTAURANTS) {
    assert.ok(
      rest.image && rest.image.startsWith('/images/menu/'),
      `Restaurant ${rest.id} missing valid local image path`
    );
  }
});

test('hero 4-image automatic food slider maintains exact sequence, 2s timing, and distinct studio assets', async () => {
  const {
    HERO_FOOD_SLIDES,
    HERO_SLIDE_INTERVAL_MS,
    getNextHeroSlideIndex,
  } = await import('./ordering.ts');

  assert.equal(HERO_SLIDE_INTERVAL_MS, 2000);
  assert.equal(HERO_FOOD_SLIDES.length, 4);
  assert.deepEqual(
    HERO_FOOD_SLIDES.map((s) => s.id),
    ['sandwich', 'burger', 'chowmein', 'roll']
  );
  assert.deepEqual(
    HERO_FOOD_SLIDES.map((s) => s.title),
    [
      'Footlong Sandwich',
      'Premium Burger',
      'Chinese Chowmein',
      'Premium Food Roll',
    ]
  );

  const uniqueMobileImages = new Set(HERO_FOOD_SLIDES.map((s) => s.mobileImage));
  const uniqueTabletImages = new Set(HERO_FOOD_SLIDES.map((s) => s.tabletImage));
  const uniqueDesktopImages = new Set(HERO_FOOD_SLIDES.map((s) => s.desktopImage));
  assert.equal(uniqueMobileImages.size, 4);
  assert.equal(uniqueTabletImages.size, 4);
  assert.equal(uniqueDesktopImages.size, 4);

  for (const slide of HERO_FOOD_SLIDES) {
    assert.ok(slide.image.startsWith('/images/hero/'));
    assert.ok(slide.mobileImage.startsWith('/images/hero/'));
    assert.ok(slide.tabletImage.startsWith('/images/hero/'));
    assert.ok(slide.desktopImage.startsWith('/images/hero/'));
    assert.notEqual(slide.mobileImage, slide.tabletImage);
    assert.notEqual(slide.tabletImage, slide.desktopImage);
    assert.notEqual(slide.mobileImage, slide.desktopImage);
    assert.ok(slide.alt.length > 20);
  }

  // Continuous cycling: 0 -> 1 -> 2 -> 3 -> 0
  assert.equal(getNextHeroSlideIndex(0), 1);
  assert.equal(getNextHeroSlideIndex(1), 2);
  assert.equal(getNextHeroSlideIndex(2), 3);
  assert.equal(getNextHeroSlideIndex(3), 0);
});

test('getUserStorageScopeKey strictly isolates storage per Gmail account and per Cookie visitorId', async () => {
  const { getUserStorageScopeKey } = await import('./ordering.ts');

  const user1Key = getUserStorageScopeKey('rahul.sharma@gmail.com', 'vis_123');
  const friendKey = getUserStorageScopeKey('aman.friend@gmail.com', 'vis_123');
  const guest1Key = getUserStorageScopeKey(null, 'vis_abc');
  const guest2Key = getUserStorageScopeKey(undefined, 'vis_xyz');

  assert.equal(user1Key, 'gmail:rahul.sharma@gmail.com');
  assert.equal(friendKey, 'gmail:aman.friend@gmail.com');
  assert.notEqual(user1Key, friendKey);
  assert.equal(guest1Key, 'visitor:vis_abc');
  assert.equal(guest2Key, 'visitor:vis_xyz');
  assert.notEqual(guest1Key, guest2Key);
});

test('pruneExpired24HourOrders permanently hides orders deleted from History while keeping active orders within 24h', async () => {
  const { pruneExpired24HourOrders } = await import('./ordering.ts');
  const now = Date.now();
  const recentIso = new Date(now - 2 * 60 * 60 * 1000).toISOString();
  const expiredIso = new Date(now - 25 * 60 * 60 * 1000).toISOString();

  const baseOrder: OrderRecord = {
    id: 'FSN-ACTIVE-1',
    userId: 'user-1',
    customerName: 'Rahul',
    customerEmail: 'rahul@gmail.com',
    customerPhone: '',
    items: [],
    address: {
      id: 'a1',
      userId: 'user-1',
      label: 'Home',
      recipientName: 'Rahul',
      phone: '',
      houseDetails: '',
      streetLocality: 'MG Road',
      landmark: '',
      city: 'Bengaluru',
      pinCode: '560001',
      formattedAddress: 'MG Road',
      lat: 12.97,
      lng: 77.59,
      isDefault: true,
    },
    specialInstructions: '',
    subtotal: 249,
    deliveryFee: 0,
    tax: 0,
    discount: 0,
    total: 249,
    paymentMethod: 'Cash on Delivery',
    paymentStatus: 'Pending Collection',
    confirmationStatus: 'Confirmed by Restaurant',
    stage: 'Order Placed',
    estimatedDeliveryMinutes: 30,
    whatsappMessage: '',
    whatsappUrl: '',
    createdAt: recentIso,
    updatedAt: recentIso,
    statusHistory: [],
  };

  const orders: OrderRecord[] = [
    baseOrder,
    { ...baseOrder, id: 'FSN-DELETED-SERVER', hiddenFromHistory: true },
    { ...baseOrder, id: 'FSN-DELETED-LOCAL' },
    { ...baseOrder, id: 'FSN-EXPIRED-25H', createdAt: expiredIso },
  ];

  const visibleInHistory = pruneExpired24HourOrders(orders, now, ['FSN-DELETED-LOCAL']);
  assert.equal(visibleInHistory.length, 1);
  assert.equal(visibleInHistory[0].id, 'FSN-ACTIVE-1');
});

test('YouTube-style fuzzy & phonetic search ranks closest dishes at top for misspelled English & Hindi queries', async () => {
  const { INITIAL_DISHES, FOOD_CATEGORIES } = await import('../data/initialData.ts');
  const { searchMenuDishes } = await import('./menuSearch.ts');

  // Misspelled English Biryani variations: "brni", "birni", "briyani", "biriyani", "biarni"
  for (const typo of ['brni', 'birni', 'briyani', 'biriyani', 'biarni', 'beryani']) {
    const out = searchMenuDishes(typo, INITIAL_DISHES, FOOD_CATEGORIES);
    assert.ok(out.results.length >= 6, `Expected Biryani results for "${typo}"`);
    assert.ok(
      out.results[0].dish.name.toLowerCase().includes('biryani'),
      `Top result for "${typo}" should be Biryani, got "${out.results[0].dish.name}"`
    );
    assert.equal(out.didYouMean, 'Biryani');
  }

  // Hindi Devanagari misspelled ("बीआरनी") & standard ("बिरयानी")
  for (const hindiQuery of ['बीआरनी', 'बिरयानी', 'बीर्यानी']) {
    const out = searchMenuDishes(hindiQuery, INITIAL_DISHES, FOOD_CATEGORIES);
    assert.ok(out.results.length >= 6, `Expected Biryani results for "${hindiQuery}"`);
    assert.ok(
      out.results[0].dish.name.toLowerCase().includes('biryani'),
      `Top result for "${hindiQuery}" should be Biryani, got "${out.results[0].dish.name}"`
    );
  }

  // Multi-word misspelled queries: "chiken brni", "panir chomin", "matan handi", "pijja", "lolipop", "pakora"
  const chikenBrni = searchMenuDishes('chiken brni', INITIAL_DISHES, FOOD_CATEGORIES);
  assert.ok(chikenBrni.results[0].dish.name.toLowerCase().includes('chicken'));
  assert.ok(chikenBrni.results[0].dish.name.toLowerCase().includes('biryani'));

  const panirChomin = searchMenuDishes('panir chomin', INITIAL_DISHES, FOOD_CATEGORIES);
  assert.ok(panirChomin.results[0].dish.name.toLowerCase().includes('paneer'));
  assert.ok(panirChomin.results[0].dish.name.toLowerCase().includes('chowmein'));

  const matanHandi = searchMenuDishes('matan handi', INITIAL_DISHES, FOOD_CATEGORIES);
  assert.equal(matanHandi.results[0].dish.id, 'mutton-handi');

  const pijja = searchMenuDishes('pijja', INITIAL_DISHES, FOOD_CATEGORIES);
  assert.ok(pijja.results.length >= 15);
  assert.ok(pijja.results[0].dish.name.toLowerCase().includes('pizza'));

  const lolipop = searchMenuDishes('lolipop', INITIAL_DISHES, FOOD_CATEGORIES);
  assert.ok(lolipop.results[0].dish.name.toLowerCase().includes('lollipop'));

  const pakora = searchMenuDishes('pakora', INITIAL_DISHES, FOOD_CATEGORIES);
  assert.ok(pakora.results[0].dish.name.toLowerCase().includes('pakora'));
});

test('Master Menu & Price Audit: enforces all Section 22 prices, Combo Offers, Half/Full vs Full-only, Kadhi vs Kadai separation, and Roll cheese rules', async () => {
  const { INITIAL_DISHES, BEST_SELLER_DISH_IDS } = await import('../data/initialData.ts');
  const { dishRequiresPortion } = await import('./ordering.ts');

  const byId = (id: string) => {
    const found = INITIAL_DISHES.find((d) => d.id === id);
    assert.ok(found, `Missing expected dish ID: ${id}`);
    return found;
  };

  // 1. Combo Offers (all 6)
  const combos = INITIAL_DISHES.filter((d) => d.categoryId === 'combo-offers');
  assert.equal(combos.length, 6);
  assert.deepEqual(
    combos.map((c) => [c.name, c.price]),
    [
      ['Burger + French Fries + Cold Drink', 99],
      ['Pizza + Cold Drink', 149],
      ['Burger + Wrap/Roll + Cold Drink', 149],
      ['Sandwich + Loaded Fries + Beverage', 99],
      ['Noodles Combo', 120],
      ['Fried Rice Combo', 120],
    ]
  );

  // 2. Best Sellers (6 linked items)
  assert.deepEqual(BEST_SELLER_DISH_IDS, [
    'chicken-handi-biryani',
    'special-chicken-lollipop',
    'chicken-fry',
    'chicken-pakoda',
    'paneer-pakoda',
    'chicken-biryani',
  ]);
  assert.equal(byId('chicken-handi-biryani').fullPrice, 139);
  assert.equal(byId('chicken-handi-biryani').halfPrice, undefined);
  assert.equal(byId('special-chicken-lollipop').name, 'Chicken Special Lollipop');
  assert.equal(byId('special-chicken-lollipop').price, 200);
  assert.equal(byId('chicken-fry').price, 50);
  assert.equal(byId('chicken-fry').unitLabel, 'per piece');
  assert.equal(byId('chicken-pakoda').name, 'Chicken Pakora');
  assert.equal(byId('chicken-pakoda').price, 180);
  assert.equal(byId('paneer-pakoda').name, 'Paneer Pakora');
  assert.equal(byId('paneer-pakoda').price, 140);
  assert.equal(byId('chicken-biryani').halfPrice, 80);
  assert.equal(byId('chicken-biryani').fullPrice, 130);

  // 3. Kadhi vs Kadai separation
  assert.equal(byId('paneer-kadhi').halfPrice, 90);
  assert.equal(byId('paneer-kadhi').fullPrice, 160);
  assert.equal(byId('paneer-kadhai').halfPrice, 120);
  assert.equal(byId('paneer-kadhai').fullPrice, 200);

  assert.equal(byId('chicken-kadhi').halfPrice, 80);
  assert.equal(byId('chicken-kadhi').fullPrice, 150);
  assert.equal(byId('chicken-kadhai').halfPrice, 120);
  assert.equal(byId('chicken-kadhai').fullPrice, 220);

  assert.equal(byId('mutton-kadhi').halfPrice, 160);
  assert.equal(byId('mutton-kadhi').fullPrice, 300);
  assert.equal(byId('mutton-kadhai').halfPrice, 200);
  assert.equal(byId('mutton-kadhai').fullPrice, 380);

  // 4. Special Soup & Salad items
  assert.equal(byId('cheese-hot-and-sour-soup').price, 70);
  assert.equal(byId('chicken-hot-and-sour-soup').price, 100);
  assert.equal(byId('green-garden-salad').price, 70);

  // 5. Lollipop vs Chilli Lollipop separation + Handi Biryani + Chicken Dehati + Leg Chilli
  assert.equal(byId('chicken-chilli-lollipop').halfPrice, 100);
  assert.equal(byId('chicken-chilli-lollipop').fullPrice, 190);
  assert.equal(byId('special-chicken-handi-biryani').fullPrice, 149);
  assert.equal(byId('special-chicken-handi-biryani').halfPrice, undefined);
  assert.equal(byId('chicken-dehati').halfLabel, 'Half (500g)');
  assert.equal(byId('chicken-dehati').halfPrice, 250);
  assert.equal(byId('chicken-dehati').fullLabel, 'Full (1kg)');
  assert.equal(byId('chicken-dehati').fullPrice, 400);
  assert.equal(byId('leg-chilli').halfLabel, 'Half (2 Pcs)');
  assert.equal(byId('leg-chilli').halfPrice, 90);
  assert.equal(byId('leg-chilli').fullLabel, 'Full (4 Pcs)');
  assert.equal(byId('leg-chilli').fullPrice, 180);

  // 6. Full-only Indian Veg, Indian Non-Veg, & Pulao/Biryani items (no invented Half prices)
  for (const fullOnlyId of [
    'kaju-paneer',
    'malai-kofta',
    'paneer-kofta',
    'shahi-paneer',
    'paneer-korma',
    'paneer-shahi-korma',
    'mixed-veg',
    'mushroom-kadhai',
    'mushroom-handi',
    'aloo-jeera',
    'chicken-korma',
    'plain-pulao',
    'chicken-pulao',
    'paneer-pulao',
    'kaju-pulao',
    'chicken-handi-biryani',
    'special-chicken-handi-biryani',
    'veg-biryani',
  ]) {
    const item = byId(fullOnlyId);
    assert.equal(item.halfPrice, undefined, `${fullOnlyId} must not invent Half price`);
    assert.equal(typeof item.fullPrice, 'number', `${fullOnlyId} must preserve Full price`);
    assert.equal(item.price, item.fullPrice);
    assert.equal(dishRequiresPortion(item), false);
  }

  // 7. Dal items are single price only
  for (const [dalId, dalPrice] of [
    ['dal-fry', 60],
    ['plain-dal', 40],
    ['dal-tadka', 70],
    ['dal-makhani', 80],
  ] as const) {
    const dal = byId(dalId);
    assert.equal(dal.price, dalPrice);
    assert.equal(dal.halfPrice, undefined);
    assert.equal(dal.fullPrice, undefined);
  }

  // 8. Rolls: 9 rolls have +₹20 optional cheese; प्यूजन स्पेशल रोल (₹100) has NO cheese option
  const fusionRoll = byId('fusion-special-roll');
  assert.equal(fusionRoll.name, 'प्यूजन स्पेशल रोल');
  assert.equal(fusionRoll.price, 100);
  assert.equal(fusionRoll.customizationConfig.allowExtraCheese, false);

  for (const rollId of [
    'veg-roll',
    'paneer-roll',
    'paneer-spring-roll',
    'chicken-roll',
    'chicken-spring-roll',
    'chicken-roll-double-egg',
    'mixed-roll',
    'egg-roll',
    'egg-roll-double-egg',
  ]) {
    const roll = byId(rollId);
    assert.equal(roll.customizationConfig.allowExtraCheese, true);
    assert.equal(roll.customizationConfig.extraCheesePrice, 20);
  }
});

test('Smart Delivery Distance & Minimum Order rules pass all exact pricing, distance, and upgrade scenarios', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const {
    MIN_ORDER_AMOUNT,
    OFFICIAL_UPI_QR_IMAGE,
    evaluateDeliveryEligibility,
    generateUpiWhatsAppVerificationMessage,
    getMaxEligibleDistanceKm,
    getRequiredOrderAmountForDistance,
  } = await import('./deliveryRules.ts');

  assert.equal(MIN_ORDER_AMOUNT, 80);

  // Exact distance tier mapping
  assert.equal(getMaxEligibleDistanceKm(0), 0);
  assert.equal(getMaxEligibleDistanceKm(79), 0);
  assert.equal(getMaxEligibleDistanceKm(80), 1);
  assert.equal(getMaxEligibleDistanceKm(99), 1);
  assert.equal(getMaxEligibleDistanceKm(100), 2);
  assert.equal(getMaxEligibleDistanceKm(149), 2);
  assert.equal(getMaxEligibleDistanceKm(150), 3);
  assert.equal(getMaxEligibleDistanceKm(200), 4);
  assert.equal(getMaxEligibleDistanceKm(250), 5);
  assert.equal(getMaxEligibleDistanceKm(300), 6);
  assert.equal(getMaxEligibleDistanceKm(350), 7);
  assert.equal(getMaxEligibleDistanceKm(400), 8);
  assert.equal(getMaxEligibleDistanceKm(450), 9);
  assert.equal(getMaxEligibleDistanceKm(500), 10);

  // Required order amount for distances
  assert.equal(getRequiredOrderAmountForDistance(0.8), 80);
  assert.equal(getRequiredOrderAmountForDistance(1), 80);
  assert.equal(getRequiredOrderAmountForDistance(1.5), 100);
  assert.equal(getRequiredOrderAmountForDistance(2), 100);
  assert.equal(getRequiredOrderAmountForDistance(3), 150);
  assert.equal(getRequiredOrderAmountForDistance(4), 200);
  assert.equal(getRequiredOrderAmountForDistance(5), 250);
  assert.equal(getRequiredOrderAmountForDistance(6), 300);
  assert.equal(getRequiredOrderAmountForDistance(7), 350);
  assert.equal(getRequiredOrderAmountForDistance(7.2), 400);

  // Case 1: Cart below ₹80 -> Blocked
  const c1 = evaluateDeliveryEligibility({ subtotal: 79, distanceKm: 0.5 });
  assert.equal(c1.eligible, false);
  assert.equal(c1.reason, 'below_minimum');
  assert.equal(c1.amountToAdd, 1);
  assert.ok(c1.messageEn.includes('Minimum order amount is ₹80'));

  // Case 2..7: Exact allowed tiers
  assert.equal(evaluateDeliveryEligibility({ subtotal: 80, distanceKm: 1.0 }).eligible, true);
  assert.equal(evaluateDeliveryEligibility({ subtotal: 100, distanceKm: 2.0 }).eligible, true);
  assert.equal(evaluateDeliveryEligibility({ subtotal: 150, distanceKm: 3.0 }).eligible, true);
  assert.equal(evaluateDeliveryEligibility({ subtotal: 250, distanceKm: 5.0 }).eligible, true);
  assert.equal(evaluateDeliveryEligibility({ subtotal: 300, distanceKm: 6.0 }).eligible, true);
  assert.equal(evaluateDeliveryEligibility({ subtotal: 350, distanceKm: 7.0 }).eligible, true);

  // Case 8: Distance 7 KM, cart ₹250 -> Blocked, add ₹100
  const c8 = evaluateDeliveryEligibility({ subtotal: 250, distanceKm: 7 });
  assert.equal(c8.eligible, false);
  assert.equal(c8.reason, 'outside_distance');
  assert.equal(c8.maxEligibleDistanceKm, 5);
  assert.equal(c8.requiredOrderAmount, 350);
  assert.equal(c8.amountToAdd, 100);
  assert.ok(
    c8.messageEn.includes(
      'Your location is outside our current delivery range. Please increase your order amount to qualify.'
    )
  );
  assert.ok(c8.upgradePromptEn?.includes('Add ₹100 more to qualify for 7 KM delivery'));

  // Case 9: Cart increases to ₹350 -> Allowed
  const c9 = evaluateDeliveryEligibility({ subtotal: 350, distanceKm: 7 });
  assert.equal(c9.eligible, true);
  assert.equal(c9.statusLabel, 'Delivery Available');
  assert.equal(c9.messageEn, 'Your order qualifies for delivery up to 7 KM.');

  // Case 10: Unverified location (null distance) -> Never assume eligible!
  const cNull = evaluateDeliveryEligibility({ subtotal: 350, distanceKm: null });
  assert.equal(cNull.eligible, false);
  assert.equal(cNull.reason, 'location_required');

  // Case 11: Custom Admin delivery distance configuration without editing code
  const customCfg = {
    minOrderAmount: 90,
    tier2Amount: 120,
    tier3Amount: 180,
    tier4Amount: 240,
    tier5Amount: 300,
    extraKmStepAmount: 60,
  };
  assert.equal(getMaxEligibleDistanceKm(85, customCfg), 0);
  assert.equal(getMaxEligibleDistanceKm(90, customCfg), 1);
  assert.equal(getMaxEligibleDistanceKm(360, customCfg), 6);

  // Official UPI WhatsApp verification message format with Address, Location Pin & Distance
  const upiMsg = generateUpiWhatsAppVerificationMessage({
    orderId: 'FSN-998877',
    customerName: 'Aarav Patel',
    amount: 350,
    deliveryAddress: 'Station Road, Kuchaikote, Bihar 841501',
    lat: 26.565,
    lng: 84.335,
    distanceKm: 1.4,
  });
  assert.ok(upiMsg.includes('Hello Fusion Restaurant, I have placed my order.'));
  assert.ok(upiMsg.includes('Order ID: FSN-998877'));
  assert.ok(upiMsg.includes('Customer Name: Aarav Patel'));
  assert.ok(upiMsg.includes('Order Amount: ₹350'));
  assert.ok(upiMsg.includes('Delivery Address: Station Road, Kuchaikote, Bihar 841501'));
  assert.ok(upiMsg.includes('Location Pin: https://maps.google.com/?q=26.565000,84.335000'));
  assert.ok(upiMsg.includes('Delivery Distance: 1.4 KM'));
  assert.ok(upiMsg.includes('Payment Status: Payment completed (awaiting verification).'));
  assert.ok(
    upiMsg.includes(
      'I am sharing my payment screenshot for verification. Please confirm my order.'
    )
  );

  // Official untouched UPI QR image and real restaurant gallery photos exist on disk
  const qrDiskPath = path.resolve(
    process.cwd(),
    'public',
    OFFICIAL_UPI_QR_IMAGE.slice(1)
  );
  assert.ok(fs.existsSync(qrDiskPath), `Missing official QR image at ${qrDiskPath}`);

  for (const photo of [
    'fusion-interior-hero.webp',
    'fusion-dining-hall.webp',
    'fusion-booths-warm.webp',
    'fusion-lounge-corner.webp',
    'fusion-window-seating.webp',
  ]) {
    const p = path.resolve(process.cwd(), 'public/images/restaurant', photo);
    assert.ok(fs.existsSync(p), `Missing real restaurant gallery photo: ${p}`);
  }
});

test('GPS coordinate validation and strict Admin-vs-Customer address separation prevent Admin address leakage', async () => {
  const { isValidGpsCoordinates, isAdminRestaurantAddressPolluted } =
    await import('./gpsLocation.ts');

  // Valid customer GPS coordinates across India
  assert.equal(isValidGpsCoordinates(26.467, 84.44), true);
  assert.equal(isValidGpsCoordinates(24.5854, 73.7125), true); // Udaipur
  assert.equal(isValidGpsCoordinates(25.5941, 85.1376), true); // Patna

  // Invalid / null / zero / out-of-range coordinates must be rejected
  assert.equal(isValidGpsCoordinates(0, 0), false);
  assert.equal(isValidGpsCoordinates(null, 84.44), false);
  assert.equal(isValidGpsCoordinates(26.467, undefined), false);
  assert.equal(isValidGpsCoordinates(NaN, 84.44), false);
  assert.equal(isValidGpsCoordinates(95, 84.44), false);
  assert.equal(isValidGpsCoordinates(26.467, 190), false);

  // Admin Plus Code H85J+MF6 must NEVER be treated as a customer saved address
  assert.equal(
    isAdminRestaurantAddressPolluted(
      'H85J+MF6, Kuchaikote, Bihar 841501, India',
      26.5591322,
      84.3309256
    ),
    true
  );
  assert.equal(
    isAdminRestaurantAddressPolluted('h85j+mf6, kuchaikote', 26.559, 84.331),
    true
  );

  // Legacy Bengaluru placeholder coordinates paired with Kuchaikote text must be rejected
  assert.equal(
    isAdminRestaurantAddressPolluted('Kuchaikote, siswa', 12.9716, 77.5946),
    true
  );

  // Real customer locations must ALWAYS pass cleanly
  assert.equal(
    isAdminRestaurantAddressPolluted(
      'Siswa Bazar, Kuchaikote, Bihar 841501',
      26.582,
      84.345
    ),
    false
  );
  assert.equal(
    isAdminRestaurantAddressPolluted(
      'Gopalganj Town, Bihar 841428',
      26.467,
      84.44
    ),
    false
  );
  assert.equal(
    isAdminRestaurantAddressPolluted(
      'Indiranagar, Bengaluru, Karnataka',
      12.9716,
      77.5946
    ),
    false
  );
});

test('generateWhatsAppOrderMessage formats Cash on Delivery (COD) professionally with IST time and no online payment text', () => {
  const codMessage = generateWhatsAppOrderMessage({
    orderId: 'FSN-554433',
    customerName: 'Aarav Patel',
    customerPhone: '9876543210',
    items: [
      {
        name: 'Butter Chicken',
        quantity: 2,
        unitPrice: 249,
        customizationSummary: 'Medium · Extra Butter',
      },
      {
        name: 'Extra Cheese Naan',
        quantity: 2,
        unitPrice: 99,
      },
    ],
    address: {
      label: 'Home' as const,
      houseDetails: 'House 14',
      streetLocality: 'Station Road, Kuchaikote, Bihar 841501',
      landmark: 'Near High School',
      city: 'Kuchaikote',
      pinCode: '841501',
      formattedAddress: 'House 14, Station Road, Kuchaikote, Bihar 841501',
      lat: 26.565,
      lng: 84.335,
    },
    deliveryDistanceKm: 1.4,
    specialInstructions: 'Less spicy',
    subtotal: 696,
    deliveryFee: 0,
    tax: 0,
    discount: 0,
    total: 696,
    paymentMethod: 'Cash on Delivery',
    // 2026-11-27 10:30:00 UTC = 2026-11-27 04:00 PM IST
    orderDate: '2026-11-27T10:30:00.000Z',
  });

  const lines = codMessage.split('\n');
  assert.equal(lines[0], 'CASH ON DELIVERY');
  assert.ok(codMessage.includes('Hello Fusion Restaurant Team,'));
  assert.ok(
    codMessage.includes(
      'I would like to place the following order with Cash on Delivery.'
    )
  );
  assert.ok(codMessage.includes('CUSTOMER DETAILS'));
  assert.ok(codMessage.includes('- Customer Name: Aarav Patel'));
  assert.ok(codMessage.includes('- Order ID: FSN-554433'));
  assert.ok(codMessage.includes('- Order Date: 27 Nov 2026'));
  assert.ok(codMessage.includes('- Order Time: 04:00 PM IST'));
  assert.ok(codMessage.includes('- Contact Number: 9876543210'));
  assert.ok(codMessage.includes('ORDER DETAILS'));
  assert.ok(
    codMessage.includes(
      '- Butter Chicken (Medium · Extra Butter) × 2 – ₹498'
    )
  );
  assert.ok(codMessage.includes('- Extra Cheese Naan × 2 – ₹198'));
  assert.ok(codMessage.includes('ORDER SUMMARY'));
  assert.ok(codMessage.includes('- Total Food Amount: ₹696'));
  assert.equal(codMessage.includes('Delivery Fee'), false);
  assert.equal(codMessage.includes('Taxes'), false);
  assert.ok(codMessage.includes('DELIVERY ADDRESS'));
  assert.ok(
    codMessage.includes('House 14, Station Road, Kuchaikote, Bihar 841501')
  );
  assert.ok(codMessage.includes('Please confirm my order.'));
  assert.ok(codMessage.includes('Thank you.'));

  // COD must NEVER contain online payment or QR screenshot verification instructions
  assert.equal(codMessage.includes('ONLINE PAYMENT'), false);
  assert.equal(codMessage.includes('payment screenshot'), false);
  assert.equal(codMessage.includes('PENDING VERIFICATION'), false);
  assert.equal(codMessage.includes('['), false);
  assert.equal(/[\u0900-\u097F]/.test(codMessage), false);
});

test('generateWhatsAppOrderMessage formats Online Payment (UPI) with screenshot verification request and PENDING VERIFICATION', () => {
  const upiMessage = generateWhatsAppOrderMessage({
    orderId: 'FSN-887766',
    customerName: 'Priya Verma',
    items: [
      {
        name: 'Paneer Tikka',
        quantity: 1,
        unitPrice: 220,
      },
    ],
    address: {
      label: 'Home' as const,
      houseDetails: '',
      streetLocality: 'Main Market, Kuchaikote, Bihar',
      landmark: '',
      city: 'Kuchaikote',
      pinCode: '841501',
      formattedAddress: 'Main Market, Kuchaikote, Bihar',
    },
    subtotal: 220,
    deliveryFee: 0,
    tax: 0,
    discount: 0,
    total: 220,
    paymentMethod: 'Online Payment (UPI)',
    // 2026-11-27 13:45:00 UTC = 2026-11-27 07:15 PM IST
    orderDate: '2026-11-27T13:45:00.000Z',
  });

  const lines = upiMessage.split('\n');
  assert.equal(lines[0], 'ONLINE PAYMENT');
  assert.ok(upiMessage.includes('Hello Fusion Restaurant Team,'));
  assert.ok(
    upiMessage.includes(
      'Sir, I have completed the online payment. Could you please review the attached payment screenshot and verify the transaction?'
    )
  );
  assert.ok(upiMessage.includes('Please find my order details below.'));
  assert.ok(upiMessage.includes('- Customer Name: Priya Verma'));
  assert.ok(upiMessage.includes('- Order ID: FSN-887766'));
  assert.ok(upiMessage.includes('- Order Date: 27 Nov 2026'));
  assert.ok(upiMessage.includes('- Order Time: 07:15 PM IST'));
  // No placeholder contact number when phone is absent
  assert.equal(upiMessage.includes('Contact Number:'), false);
  assert.ok(upiMessage.includes('- Paneer Tikka × 1 – ₹220'));
  assert.ok(upiMessage.includes('- Total Food Amount: ₹220'));
  assert.ok(upiMessage.includes('DELIVERY ADDRESS'));
  assert.ok(upiMessage.includes('Main Market, Kuchaikote, Bihar'));
  assert.ok(upiMessage.includes('PAYMENT STATUS: PENDING VERIFICATION'));
  assert.ok(
    upiMessage.includes(
      'I will attach my payment screenshot in this WhatsApp chat for verification.'
    )
  );
  assert.ok(upiMessage.includes('Thank you.'));

  // Never falsely mark payment successful or verified
  assert.equal(upiMessage.toUpperCase().includes('PAYMENT SUCCESSFUL'), false);
  assert.equal(upiMessage.toUpperCase().includes('PAYMENT VERIFIED'), false);
  assert.equal(upiMessage.includes('['), false);
});

test('selectNextAlternatingWhatsAppNumber alternates consecutive orders cleanly between 919664253541 and 918678819788', () => {
  assert.equal(OFFICIAL_PRIMARY_WHATSAPP_NUMBER, '919664253541');
  assert.equal(OFFICIAL_SECONDARY_WHATSAPP_NUMBER, '918678819788');

  const first = selectNextAlternatingWhatsAppNumber(
    0,
    '919664253541',
    '+91 86788 19788'
  );
  assert.equal(first.whatsappNumber, '919664253541');
  assert.equal(first.slot, 'primary');
  assert.equal(first.nextSequenceIndex, 1);

  const second = selectNextAlternatingWhatsAppNumber(
    first.nextSequenceIndex,
    '919664253541',
    '+91 86788 19788'
  );
  assert.equal(second.whatsappNumber, '918678819788');
  assert.equal(second.slot, 'secondary');
  assert.equal(second.nextSequenceIndex, 2);

  const third = selectNextAlternatingWhatsAppNumber(
    second.nextSequenceIndex,
    '919664253541',
    '+91 86788 19788'
  );
  assert.equal(third.whatsappNumber, '919664253541');
  assert.equal(third.slot, 'primary');
  assert.equal(third.nextSequenceIndex, 3);

  const fourth = selectNextAlternatingWhatsAppNumber(
    third.nextSequenceIndex,
    '919664253541',
    '+91 86788 19788'
  );
  assert.equal(fourth.whatsappNumber, '918678819788');
  assert.equal(fourth.slot, 'secondary');
  assert.equal(fourth.nextSequenceIndex, 4);

  // Invalid / negative sequence safely defaults to index 0 (primary)
  const fallbackZero = selectNextAlternatingWhatsAppNumber(-5);
  assert.equal(fallbackZero.whatsappNumber, '919664253541');
  assert.equal(fallbackZero.nextSequenceIndex, 1);
});
