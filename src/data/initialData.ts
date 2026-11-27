import type {
  AddonOption,
  CategoryId,
  CustomerReview,
  Dish,
  FoodCategory,
  FusionSettings,
  Restaurant,
} from '../types/fusion.ts';

export const IMG_BUTTER_CHICKEN = '/images/menu/chicken-butter-masala.webp';
export const IMG_BUTTER_PANEER = '/images/menu/paneer-butter-masala.webp';
export const IMG_MASALA_BIRYANI = '/images/menu/chicken-handi-biryani.webp';
export const IMG_TANDOORI_PLATTER = '/images/menu/special-chicken-lollipop.webp';
export const IMG_CHEESE_NAAN = '/images/menu/butter-tawa-roti.webp';
export const IMG_DAL_MAKHANI = '/images/menu/dal-makhani.webp';
export const IMG_ROYAL_THALI = '/images/menu/special-thali.webp';
export const IMG_GULAB_JAMUN = '/images/menu/vanilla-chocolate-shake.webp';
export const IMG_SAMOSA_CHAAT = '/images/menu/paneer-pakoda.webp';
export const IMG_MANGO_LASSI = '/images/menu/cold-coffee.webp';
export const IMG_PANEER_TIKKA = '/images/menu/paneer-tikka-pizza.webp';
export const IMG_CHICKEN_TIKKA = '/images/menu/chicken-65.webp';

export const MENU_VERSION = 'fusion-full-menu-v2';

export const INITIAL_SETTINGS: FusionSettings = {
  restaurantName: 'Fusion',
  tagline: 'Good Food. Good Mood.',
  whatsappNumber:
    (typeof process !== 'undefined' && process.env?.FUSION_WHATSAPP_NUMBER) ||
    '919664253541',
  defaultDeliveryFee: 40,
  freeDeliveryThreshold: 999,
  taxRatePercent: 5,
  codEnabled: true,
  upiEnabled: true,
  upiId: '8678819788@okbizaxis',
  isAcceptingOrders: true,
  supportEmail: 'care@fusionfood.in',
  supportPhone: '+91 80 4568 2200',
  kitchenAddress: '100 Feet Road, Indiranagar, Bengaluru, Karnataka 560038',
};

export const BEST_SELLER_DISH_IDS: string[] = [
  'chicken-handi-biryani',
  'special-chicken-lollipop',
  'chicken-fry',
  'chicken-pakoda',
  'paneer-pakoda',
  'chicken-biryani',
];

const EXTRA_VEG_PIZZA_ADDON: AddonOption = {
  id: 'extra-veg',
  name: 'Extra Veg',
  price: 10,
  isVeg: true,
};

interface MenuItemSpec {
  id: string;
  name: string;
  categoryId: Exclude<CategoryId, 'all' | 'best-sellers'>;
  isVeg: boolean;
  price?: number;
  halfPrice?: number;
  fullPrice?: number;
  halfLabel?: string;
  fullLabel?: string;
  allowExtraCheese?: boolean;
  extraCheesePrice?: number;
  availableAddons?: AddonOption[];
  allowSpiceLevel?: boolean;
  prepTimeMinutes?: string;
  priceConfirmationNote?: string;
}

const RAW_MENU_ITEMS: MenuItemSpec[] = [
  // 1. CHINESE VEG (10)
  { id: 'veg-chowmein', name: 'Veg Chowmein', categoryId: 'chinese-veg', isVeg: true, halfPrice: 50, fullPrice: 90 },
  { id: 'veg-hakka-chowmein', name: 'Veg Hakka Chowmein', categoryId: 'chinese-veg', isVeg: true, halfPrice: 70, fullPrice: 120 },
  { id: 'paneer-chowmein', name: 'Paneer Chowmein', categoryId: 'chinese-veg', isVeg: true, halfPrice: 80, fullPrice: 140 },
  { id: 'paneer-hakka-chowmein', name: 'Paneer Hakka Chowmein', categoryId: 'chinese-veg', isVeg: true, halfPrice: 90, fullPrice: 160 },
  { id: 'paneer-manchurian', name: 'Paneer Manchurian', categoryId: 'chinese-veg', isVeg: true, halfPrice: 100, fullPrice: 180 },
  { id: 'veg-manchurian', name: 'Veg Manchurian', categoryId: 'chinese-veg', isVeg: true, halfPrice: 70, fullPrice: 120 },
  { id: 'paneer-chilli', name: 'Paneer Chilli', categoryId: 'chinese-veg', isVeg: true, halfPrice: 100, fullPrice: 180 },
  { id: 'mushroom-chilli', name: 'Mushroom Chilli', categoryId: 'chinese-veg', isVeg: true, halfPrice: 100, fullPrice: 180 },
  { id: 'potato-chilli', name: 'Potato Chilli', categoryId: 'chinese-veg', isVeg: true, halfPrice: 70, fullPrice: 120 },
  { id: 'crispy-chilli-potato', name: 'Crispy Chilli Potato', categoryId: 'chinese-veg', isVeg: true, halfPrice: 80, fullPrice: 140 },

  // 2. CHINESE NON-VEG (8)
  { id: 'chicken-chilli-boneless', name: 'Chicken Chilli Boneless', categoryId: 'chinese-non-veg', isVeg: false, halfPrice: 120, fullPrice: 220 },
  { id: 'chicken-manchurian', name: 'Chicken Manchurian', categoryId: 'chinese-non-veg', isVeg: false, halfPrice: 120, fullPrice: 220 },
  { id: 'chicken-chilli-lollipop', name: 'Chicken Chilli Lollipop', categoryId: 'chinese-non-veg', isVeg: false, halfPrice: 120, fullPrice: 220 },
  { id: 'chicken-chowmein', name: 'Chicken Chowmein', categoryId: 'chinese-non-veg', isVeg: false, halfPrice: 80, fullPrice: 140 },
  { id: 'chicken-hakka-chowmein', name: 'Chicken Hakka Chowmein', categoryId: 'chinese-non-veg', isVeg: false, halfPrice: 90, fullPrice: 160 },
  { id: 'egg-chowmein', name: 'Egg Chowmein', categoryId: 'chinese-non-veg', isVeg: false, halfPrice: 60, fullPrice: 110 },
  { id: 'leg-chilli', name: 'Leg Chilli', categoryId: 'chinese-non-veg', isVeg: false, price: 90 },
  { id: 'mixed-chowmein-non-veg', name: 'Mixed Chowmein (Non-Veg)', categoryId: 'chinese-non-veg', isVeg: false, halfPrice: 100, fullPrice: 180 },

  // 3. RICE & BIRYANI (18)
  { id: 'plain-pulao', name: 'Plain Pulao', categoryId: 'rice-biryani', isVeg: true, halfPrice: 60, fullPrice: 100 },
  { id: 'chicken-pulao', name: 'Chicken Pulao', categoryId: 'rice-biryani', isVeg: false, halfPrice: 100, fullPrice: 180 },
  { id: 'paneer-pulao', name: 'Paneer Pulao', categoryId: 'rice-biryani', isVeg: true, halfPrice: 90, fullPrice: 160 },
  { id: 'kaju-pulao', name: 'Kaju Pulao', categoryId: 'rice-biryani', isVeg: true, halfPrice: 100, fullPrice: 180 },
  { id: 'chicken-biryani', name: 'Chicken Biryani (2/3 Pieces)', categoryId: 'rice-biryani', isVeg: false, halfPrice: 80, fullPrice: 130, halfLabel: 'Half (2 Pcs)', fullLabel: 'Full (3 Pcs)' },
  { id: 'chicken-handi-biryani', name: 'Chicken Handi Biryani', categoryId: 'rice-biryani', isVeg: false, price: 139 },
  { id: 'special-chicken-handi-biryani', name: 'Special Chicken Handi Biryani', categoryId: 'rice-biryani', isVeg: false, price: 179 },
  { id: 'veg-biryani', name: 'Veg Biryani', categoryId: 'rice-biryani', isVeg: true, halfPrice: 70, fullPrice: 120 },
  { id: 'paneer-biryani', name: 'Paneer Biryani', categoryId: 'rice-biryani', isVeg: true, halfPrice: 90, fullPrice: 160 },
  { id: 'egg-biryani', name: 'Egg Biryani', categoryId: 'rice-biryani', isVeg: false, halfPrice: 70, fullPrice: 120 },
  { id: 'mutton-biryani', name: 'Mutton Biryani', categoryId: 'rice-biryani', isVeg: false, halfPrice: 150, fullPrice: 260 },
  { id: 'veg-fried-rice', name: 'Veg Fried Rice', categoryId: 'rice-biryani', isVeg: true, halfPrice: 60, fullPrice: 110 },
  { id: 'paneer-fried-rice', name: 'Paneer Fried Rice', categoryId: 'rice-biryani', isVeg: true, halfPrice: 80, fullPrice: 140 },
  { id: 'chicken-fried-rice', name: 'Chicken Fried Rice', categoryId: 'rice-biryani', isVeg: false, halfPrice: 90, fullPrice: 160 },
  { id: 'mixed-fried-rice', name: 'Mixed Fried Rice', categoryId: 'rice-biryani', isVeg: false, halfPrice: 110, fullPrice: 200 },
  { id: 'steam-rice', name: 'Steam Rice', categoryId: 'rice-biryani', isVeg: true, halfPrice: 40, fullPrice: 70, allowSpiceLevel: false },
  { id: 'jeera-rice', name: 'Jeera Rice', categoryId: 'rice-biryani', isVeg: true, halfPrice: 50, fullPrice: 90, allowSpiceLevel: false },
  { id: 'fusion-fried-rice', name: 'Fusion Fried Rice', categoryId: 'rice-biryani', isVeg: false, halfPrice: 120, fullPrice: 210 },

  // 4. ROLLS (10) — Optional Extra Cheese +₹20
  { id: 'veg-roll', name: 'Veg Roll', categoryId: 'rolls', isVeg: true, price: 50, allowExtraCheese: true, extraCheesePrice: 20 },
  { id: 'paneer-roll', name: 'Paneer Roll', categoryId: 'rolls', isVeg: true, price: 80, allowExtraCheese: true, extraCheesePrice: 20 },
  { id: 'paneer-spring-roll', name: 'Paneer Spring Roll', categoryId: 'rolls', isVeg: true, price: 90, allowExtraCheese: true, extraCheesePrice: 20 },
  { id: 'chicken-roll', name: 'Chicken Roll', categoryId: 'rolls', isVeg: false, price: 90, allowExtraCheese: true, extraCheesePrice: 20 },
  { id: 'chicken-spring-roll', name: 'Chicken Spring Roll', categoryId: 'rolls', isVeg: false, price: 100, allowExtraCheese: true, extraCheesePrice: 20 },
  { id: 'chicken-roll-double-egg', name: 'Chicken Roll (Double Egg)', categoryId: 'rolls', isVeg: false, price: 110, allowExtraCheese: true, extraCheesePrice: 20 },
  { id: 'mixed-roll', name: 'Mixed Roll', categoryId: 'rolls', isVeg: false, price: 110, allowExtraCheese: true, extraCheesePrice: 20 },
  { id: 'egg-roll', name: 'Egg Roll', categoryId: 'rolls', isVeg: false, price: 60, allowExtraCheese: true, extraCheesePrice: 20 },
  { id: 'egg-roll-double-egg', name: 'Egg Roll (Double Egg)', categoryId: 'rolls', isVeg: false, price: 80, allowExtraCheese: true, extraCheesePrice: 20 },
  { id: 'fusion-special-roll', name: 'Fusion Special Roll', categoryId: 'rolls', isVeg: false, price: 130, allowExtraCheese: true, extraCheesePrice: 20 },

  // 5. SOUPS (9)
  { id: 'veg-hot-and-sour-soup', name: 'Veg Hot & Sour Soup', categoryId: 'soups', isVeg: true, price: 70 },
  { id: 'cheese-hot-and-sour-soup', name: 'Cheese Hot & Sour Soup', categoryId: 'soups', isVeg: true, price: 90 },
  { id: 'veg-soup', name: 'Veg Soup', categoryId: 'soups', isVeg: true, price: 60 },
  { id: 'paneer-soup', name: 'Paneer Soup', categoryId: 'soups', isVeg: true, price: 80 },
  { id: 'tomato-soup', name: 'Tomato Soup', categoryId: 'soups', isVeg: true, price: 60, allowSpiceLevel: false },
  { id: 'mushroom-soup', name: 'Mushroom Soup', categoryId: 'soups', isVeg: true, price: 80 },
  { id: 'chicken-soup', name: 'Chicken Soup', categoryId: 'soups', isVeg: false, price: 90 },
  { id: 'chicken-hot-and-sour-soup', name: 'Chicken Hot & Sour Soup', categoryId: 'soups', isVeg: false, price: 100 },
  { id: 'paneer-garlic-soup', name: 'Paneer Garlic Soup', categoryId: 'soups', isVeg: true, price: 90 },

  // 6. BEVERAGES (8)
  { id: 'cold-drink-250ml', name: 'Cold Drink (250ml)', categoryId: 'beverages', isVeg: true, price: 25, allowSpiceLevel: false, prepTimeMinutes: '10-15 min' },
  { id: 'mineral-water', name: 'Mineral Water', categoryId: 'beverages', isVeg: true, price: 20, allowSpiceLevel: false, prepTimeMinutes: '10-15 min' },
  { id: 'hot-coffee', name: 'Hot Coffee', categoryId: 'beverages', isVeg: true, price: 40, allowSpiceLevel: false, prepTimeMinutes: '10-15 min' },
  { id: 'cold-coffee', name: 'Cold Coffee', categoryId: 'beverages', isVeg: true, price: 70, allowSpiceLevel: false, prepTimeMinutes: '10-15 min' },
  { id: 'fresh-lemon-soda', name: 'Fresh Lemon Soda', categoryId: 'beverages', isVeg: true, price: 45, allowSpiceLevel: false, prepTimeMinutes: '10-15 min' },
  { id: 'vanilla-chocolate-shake', name: 'Vanilla / Chocolate Shake', categoryId: 'beverages', isVeg: true, price: 90, allowSpiceLevel: false, prepTimeMinutes: '15-20 min' },
  { id: 'mojito', name: 'Mojito', categoryId: 'beverages', isVeg: true, price: 80, allowSpiceLevel: false, prepTimeMinutes: '10-15 min' },
  { id: 'masala-cold-drink', name: 'Masala Cold Drink', categoryId: 'beverages', isVeg: true, price: 40, allowSpiceLevel: false, prepTimeMinutes: '10-15 min' },

  // 7. TAWA & TANDOOR (7)
  { id: 'chicken-keema-paratha', name: 'Chicken Keema Paratha', categoryId: 'tawa-tandoor', isVeg: false, price: 90 },
  { id: 'paneer-paratha', name: 'Paneer Paratha', categoryId: 'tawa-tandoor', isVeg: true, price: 60 },
  { id: 'aloo-paratha', name: 'Aloo Paratha', categoryId: 'tawa-tandoor', isVeg: true, price: 40 },
  { id: 'lachha-paratha', name: 'Lachha Paratha', categoryId: 'tawa-tandoor', isVeg: true, price: 35, allowSpiceLevel: false },
  { id: 'plain-paratha', name: 'Plain Paratha', categoryId: 'tawa-tandoor', isVeg: true, price: 25, allowSpiceLevel: false },
  { id: 'tawa-roti', name: 'Tawa Roti', categoryId: 'tawa-tandoor', isVeg: true, price: 12, allowSpiceLevel: false },
  { id: 'butter-tawa-roti', name: 'Butter Tawa Roti', categoryId: 'tawa-tandoor', isVeg: true, price: 15, allowSpiceLevel: false },

  // 8. SALAD & RAITA (6)
  { id: 'green-salad', name: 'Green Salad', categoryId: 'salad-raita', isVeg: true, price: 40, allowSpiceLevel: false, prepTimeMinutes: '10-15 min' },
  { id: 'onion-salad', name: 'Onion Salad', categoryId: 'salad-raita', isVeg: true, price: 30, allowSpiceLevel: false, prepTimeMinutes: '10-15 min' },
  { id: 'green-garden-salad', name: 'Green Garden Salad', categoryId: 'salad-raita', isVeg: true, price: 60, allowSpiceLevel: false, prepTimeMinutes: '10-15 min' },
  { id: 'raita', name: 'Raita', categoryId: 'salad-raita', isVeg: true, price: 50, allowSpiceLevel: false, prepTimeMinutes: '10-15 min' },
  { id: 'mixed-raita', name: 'Mixed Raita', categoryId: 'salad-raita', isVeg: true, price: 60, allowSpiceLevel: false, prepTimeMinutes: '10-15 min' },
  { id: 'boondi-raita', name: 'Boondi Raita', categoryId: 'salad-raita', isVeg: true, price: 60, allowSpiceLevel: false, prepTimeMinutes: '10-15 min' },

  // 9. DAL (4)
  { id: 'dal-fry', name: 'Dal Fry', categoryId: 'dal', isVeg: true, halfPrice: 60, fullPrice: 110 },
  { id: 'plain-dal', name: 'Plain Dal', categoryId: 'dal', isVeg: true, halfPrice: 50, fullPrice: 90, allowSpiceLevel: false },
  { id: 'dal-tadka', name: 'Dal Tadka', categoryId: 'dal', isVeg: true, halfPrice: 70, fullPrice: 130 },
  { id: 'dal-makhani', name: 'Dal Makhani', categoryId: 'dal', isVeg: true, halfPrice: 90, fullPrice: 160 },

  // 10. INDIAN VEG (19)
  { id: 'paneer-kadhi', name: 'Paneer Kadhi', categoryId: 'indian-veg', isVeg: true, halfPrice: 100, fullPrice: 180 },
  { id: 'matar-paneer', name: 'Matar Paneer', categoryId: 'indian-veg', isVeg: true, halfPrice: 100, fullPrice: 180 },
  { id: 'paneer-masala', name: 'Paneer Masala', categoryId: 'indian-veg', isVeg: true, halfPrice: 110, fullPrice: 200 },
  { id: 'paneer-butter-masala', name: 'Paneer Butter Masala', categoryId: 'indian-veg', isVeg: true, halfPrice: 120, fullPrice: 220 },
  { id: 'paneer-kadhai', name: 'Paneer Kadhai', categoryId: 'indian-veg', isVeg: true, halfPrice: 120, fullPrice: 220 },
  { id: 'paneer-do-pyaza', name: 'Paneer Do Pyaza', categoryId: 'indian-veg', isVeg: true, halfPrice: 120, fullPrice: 220 },
  { id: 'paneer-handi', name: 'Paneer Handi', categoryId: 'indian-veg', isVeg: true, halfPrice: 130, fullPrice: 240 },
  { id: 'kaju-paneer', name: 'Kaju Paneer', categoryId: 'indian-veg', isVeg: true, halfPrice: 140, fullPrice: 260 },
  { id: 'malai-kofta', name: 'Malai Kofta', categoryId: 'indian-veg', isVeg: true, halfPrice: 120, fullPrice: 220 },
  { id: 'paneer-kofta', name: 'Paneer Kofta', categoryId: 'indian-veg', isVeg: true, halfPrice: 120, fullPrice: 220 },
  { id: 'shahi-paneer', name: 'Shahi Paneer', categoryId: 'indian-veg', isVeg: true, halfPrice: 130, fullPrice: 240 },
  { id: 'paneer-korma', name: 'Paneer Korma', categoryId: 'indian-veg', isVeg: true, halfPrice: 130, fullPrice: 240 },
  { id: 'paneer-shahi-korma', name: 'Paneer Shahi Korma', categoryId: 'indian-veg', isVeg: true, halfPrice: 140, fullPrice: 260 },
  { id: 'mixed-veg', name: 'Mixed Veg', categoryId: 'indian-veg', isVeg: true, halfPrice: 90, fullPrice: 160 },
  { id: 'mushroom-masala', name: 'Mushroom Masala', categoryId: 'indian-veg', isVeg: true, halfPrice: 110, fullPrice: 200 },
  { id: 'mushroom-do-pyaza', name: 'Mushroom Do Pyaza', categoryId: 'indian-veg', isVeg: true, halfPrice: 120, fullPrice: 220 },
  { id: 'mushroom-kadhai', name: 'Mushroom Kadhai', categoryId: 'indian-veg', isVeg: true, halfPrice: 120, fullPrice: 220 },
  { id: 'mushroom-handi', name: 'Mushroom Handi', categoryId: 'indian-veg', isVeg: true, halfPrice: 130, fullPrice: 240 },
  { id: 'aloo-jeera', name: 'Aloo Jeera', categoryId: 'indian-veg', isVeg: true, halfPrice: 70, fullPrice: 120 },

  // 11. INDIAN NON-VEG (11)
  { id: 'egg-kadhi', name: 'Egg Kadhi', categoryId: 'indian-non-veg', isVeg: false, halfPrice: 70, fullPrice: 120 },
  { id: 'chicken-kadhi', name: 'Chicken Kadhi', categoryId: 'indian-non-veg', isVeg: false, halfPrice: 120, fullPrice: 220 },
  { id: 'chicken-boneless-kadhi', name: 'Chicken Boneless Kadhi', categoryId: 'indian-non-veg', isVeg: false, halfPrice: 140, fullPrice: 260 },
  { id: 'chicken-masala', name: 'Chicken Masala', categoryId: 'indian-non-veg', isVeg: false, halfPrice: 130, fullPrice: 240 },
  { id: 'chicken-do-pyaza', name: 'Chicken Do Pyaza', categoryId: 'indian-non-veg', isVeg: false, halfPrice: 130, fullPrice: 240 },
  { id: 'chicken-handi', name: 'Chicken Handi', categoryId: 'indian-non-veg', isVeg: false, halfPrice: 140, fullPrice: 260 },
  { id: 'chicken-butter-masala', name: 'Chicken Butter Masala', categoryId: 'indian-non-veg', isVeg: false, halfPrice: 140, fullPrice: 260 },
  { id: 'chicken-kadhai', name: 'Chicken Kadhai', categoryId: 'indian-non-veg', isVeg: false, halfPrice: 140, fullPrice: 260 },
  { id: 'chicken-korma', name: 'Chicken Korma', categoryId: 'indian-non-veg', isVeg: false, halfPrice: 140, fullPrice: 260 },
  { id: 'chicken-dehati', name: 'Chicken Dehati', categoryId: 'indian-non-veg', isVeg: false, halfPrice: 150, fullPrice: 280 },
  { id: 'chicken-kali-mirch', name: 'Chicken Kali Mirch', categoryId: 'indian-non-veg', isVeg: false, halfPrice: 150, fullPrice: 280 },

  // 12. MUTTON (7)
  { id: 'mutton-stew', name: 'Mutton Stew', categoryId: 'mutton', isVeg: false, halfPrice: 220, fullPrice: 420 },
  { id: 'mutton-masala', name: 'Mutton Masala', categoryId: 'mutton', isVeg: false, halfPrice: 220, fullPrice: 420 },
  { id: 'mutton-kadhi', name: 'Mutton Kadhi', categoryId: 'mutton', isVeg: false, halfPrice: 210, fullPrice: 400 },
  { id: 'mutton-rara', name: 'Mutton Rara', categoryId: 'mutton', isVeg: false, halfPrice: 240, fullPrice: 450 },
  { id: 'mutton-handi', name: 'Mutton Handi', categoryId: 'mutton', isVeg: false, halfPrice: 240, fullPrice: 450 },
  { id: 'mutton-kadhai', name: 'Mutton Kadhai', categoryId: 'mutton', isVeg: false, halfPrice: 240, fullPrice: 450 },
  { id: 'mutton-korma', name: 'Mutton Korma', categoryId: 'mutton', isVeg: false, halfPrice: 240, fullPrice: 450 },

  // 13. VEG STARTERS (9)
  { id: 'crispy-babycorn', name: 'Crispy Babycorn', categoryId: 'veg-starters', isVeg: true, price: 140 },
  { id: 'french-fry', name: 'French Fry', categoryId: 'veg-starters', isVeg: true, price: 80, allowSpiceLevel: false },
  { id: 'paneer-pakoda', name: 'Paneer Pakoda (6 Pieces)', categoryId: 'veg-starters', isVeg: true, price: 140 },
  { id: 'paneer-65', name: 'Paneer 65', categoryId: 'veg-starters', isVeg: true, price: 150 },
  { id: 'paneer-chilli-dry', name: 'Paneer Chilli Dry', categoryId: 'veg-starters', isVeg: true, halfPrice: 100, fullPrice: 180 },
  { id: 'onion-pakoda', name: 'Onion Pakoda', categoryId: 'veg-starters', isVeg: true, price: 80 },
  { id: 'mixed-pakoda', name: 'Mixed Pakoda', categoryId: 'veg-starters', isVeg: true, price: 90 },
  { id: 'veg-manchurian-dry', name: 'Veg Manchurian Dry', categoryId: 'veg-starters', isVeg: true, halfPrice: 80, fullPrice: 140 },
  { id: 'paneer-manchurian-dry', name: 'Paneer Manchurian Dry', categoryId: 'veg-starters', isVeg: true, halfPrice: 100, fullPrice: 180 },

  // 14. NON-VEG STARTERS (9)
  { id: 'chicken-lollipop-fry', name: 'Chicken Lollipop Fry (4 Pieces)', categoryId: 'non-veg-starters', isVeg: false, price: 150 },
  { id: 'special-chicken-lollipop', name: 'Special Chicken Lollipop (6 Pieces)', categoryId: 'non-veg-starters', isVeg: false, price: 200 },
  { id: 'chicken-65', name: 'Chicken 65 (8 Pieces)', categoryId: 'non-veg-starters', isVeg: false, price: 180 },
  { id: 'chicken-pakoda', name: 'Chicken Pakoda (8 Pieces)', categoryId: 'non-veg-starters', isVeg: false, price: 180 },
  {
    id: 'chicken-fry',
    name: 'Chicken Fry (4 Pieces)',
    categoryId: 'non-veg-starters',
    isVeg: false,
    price: 170,
    priceConfirmationNote: 'Promo ₹50/pc · Regular ₹170 (4 Pcs) — Confirm with restaurant',
  },
  { id: 'chicken-chilli-dry', name: 'Chicken Chilli Dry (8 Pieces)', categoryId: 'non-veg-starters', isVeg: false, price: 190 },
  { id: 'chicken-manchurian-dry', name: 'Chicken Manchurian Dry (8 Pieces)', categoryId: 'non-veg-starters', isVeg: false, price: 190 },
  { id: 'leg-fry', name: 'Leg Fry (1 Piece)', categoryId: 'non-veg-starters', isVeg: false, price: 90 },
  { id: 'egg-pakoda', name: 'Egg Pakoda (8 Pieces)', categoryId: 'non-veg-starters', isVeg: false, price: 110 },

  // 15. BREAKFAST (10)
  { id: 'pav-bhaji', name: 'Pav Bhaji', categoryId: 'breakfast', isVeg: true, price: 80 },
  { id: 'veg-sandwich', name: 'Veg Sandwich', categoryId: 'breakfast', isVeg: true, price: 60, allowSpiceLevel: false },
  { id: 'veg-cheese-sandwich', name: 'Veg Cheese Sandwich', categoryId: 'breakfast', isVeg: true, price: 80, allowSpiceLevel: false },
  { id: 'paneer-sandwich', name: 'Paneer Sandwich', categoryId: 'breakfast', isVeg: true, price: 80, allowSpiceLevel: false },
  { id: 'paneer-cheese-sandwich', name: 'Paneer Cheese Sandwich', categoryId: 'breakfast', isVeg: true, price: 100, allowSpiceLevel: false },
  { id: 'chicken-sandwich', name: 'Chicken Sandwich', categoryId: 'breakfast', isVeg: false, price: 90, allowSpiceLevel: false },
  { id: 'chicken-cheese-sandwich', name: 'Chicken Cheese Sandwich', categoryId: 'breakfast', isVeg: false, price: 110, allowSpiceLevel: false },
  { id: 'omelette', name: 'Omelette', categoryId: 'breakfast', isVeg: false, price: 50 },
  { id: 'egg-bhujia', name: 'Egg Bhujia', categoryId: 'breakfast', isVeg: false, price: 60 },
  { id: 'boil-bhujia', name: 'Boil Bhujia', categoryId: 'breakfast', isVeg: false, price: 70 },

  // 16. BURGERS (4) — Optional Extra Cheese +₹20
  { id: 'veg-burger', name: 'Veg Burger', categoryId: 'burgers', isVeg: true, price: 60, allowExtraCheese: true, extraCheesePrice: 20, allowSpiceLevel: false },
  { id: 'paneer-burger', name: 'Paneer Burger', categoryId: 'burgers', isVeg: true, price: 80, allowExtraCheese: true, extraCheesePrice: 20, allowSpiceLevel: false },
  { id: 'chicken-burger', name: 'Chicken Burger', categoryId: 'burgers', isVeg: false, price: 90, allowExtraCheese: true, extraCheesePrice: 20, allowSpiceLevel: false },
  { id: 'fusion-special-burger', name: 'Fusion Special Burger', categoryId: 'burgers', isVeg: false, price: 120, allowExtraCheese: true, extraCheesePrice: 20, allowSpiceLevel: false },

  // 17. PIZZA (15) — Optional Extra Cheese +₹30 & Extra Veg +₹10
  { id: 'margherita-pizza', name: 'Margherita Pizza', categoryId: 'pizza', isVeg: true, price: 120, allowExtraCheese: true, extraCheesePrice: 30, availableAddons: [EXTRA_VEG_PIZZA_ADDON], allowSpiceLevel: false },
  { id: 'veg-pizza', name: 'Veg Pizza', categoryId: 'pizza', isVeg: true, price: 140, allowExtraCheese: true, extraCheesePrice: 30, availableAddons: [EXTRA_VEG_PIZZA_ADDON], allowSpiceLevel: false },
  { id: 'veg-overload-pizza', name: 'Veg Overload Pizza', categoryId: 'pizza', isVeg: true, price: 170, allowExtraCheese: true, extraCheesePrice: 30, availableAddons: [EXTRA_VEG_PIZZA_ADDON], allowSpiceLevel: false },
  { id: 'tomato-pizza', name: 'Tomato Pizza', categoryId: 'pizza', isVeg: true, price: 120, allowExtraCheese: true, extraCheesePrice: 30, availableAddons: [EXTRA_VEG_PIZZA_ADDON], allowSpiceLevel: false },
  { id: 'onion-pizza', name: 'Onion Pizza', categoryId: 'pizza', isVeg: true, price: 120, allowExtraCheese: true, extraCheesePrice: 30, availableAddons: [EXTRA_VEG_PIZZA_ADDON], allowSpiceLevel: false },
  { id: 'sweet-corn-pizza', name: 'Sweet Corn Pizza', categoryId: 'pizza', isVeg: true, price: 140, allowExtraCheese: true, extraCheesePrice: 30, availableAddons: [EXTRA_VEG_PIZZA_ADDON], allowSpiceLevel: false },
  { id: 'mushroom-pizza', name: 'Mushroom Pizza', categoryId: 'pizza', isVeg: true, price: 160, allowExtraCheese: true, extraCheesePrice: 30, availableAddons: [EXTRA_VEG_PIZZA_ADDON], allowSpiceLevel: false },
  { id: 'paneer-pizza', name: 'Paneer Pizza', categoryId: 'pizza', isVeg: true, price: 160, allowExtraCheese: true, extraCheesePrice: 30, availableAddons: [EXTRA_VEG_PIZZA_ADDON], allowSpiceLevel: false },
  { id: 'paneer-cheese-pizza', name: 'Paneer Cheese Pizza', categoryId: 'pizza', isVeg: true, price: 190, allowExtraCheese: true, extraCheesePrice: 30, availableAddons: [EXTRA_VEG_PIZZA_ADDON], allowSpiceLevel: false },
  { id: 'veg-delight-pizza', name: 'Veg Delight Pizza', categoryId: 'pizza', isVeg: true, price: 170, allowExtraCheese: true, extraCheesePrice: 30, availableAddons: [EXTRA_VEG_PIZZA_ADDON], allowSpiceLevel: false },
  { id: 'chilli-pizza', name: 'Chilli Pizza', categoryId: 'pizza', isVeg: true, price: 140, allowExtraCheese: true, extraCheesePrice: 30, availableAddons: [EXTRA_VEG_PIZZA_ADDON], allowSpiceLevel: false },
  { id: 'paneer-tikka-pizza', name: 'Paneer Tikka Pizza', categoryId: 'pizza', isVeg: true, price: 190, allowExtraCheese: true, extraCheesePrice: 30, availableAddons: [EXTRA_VEG_PIZZA_ADDON], allowSpiceLevel: false },
  { id: 'fully-overload-pizza', name: 'Fully Overload Pizza', categoryId: 'pizza', isVeg: true, price: 220, allowExtraCheese: true, extraCheesePrice: 30, availableAddons: [EXTRA_VEG_PIZZA_ADDON], allowSpiceLevel: false },
  { id: 'chicken-pizza', name: 'Chicken Pizza', categoryId: 'pizza', isVeg: false, price: 190, allowExtraCheese: true, extraCheesePrice: 30, availableAddons: [EXTRA_VEG_PIZZA_ADDON], allowSpiceLevel: false },
  { id: 'chicken-keema-pizza', name: 'Chicken Keema Pizza', categoryId: 'pizza', isVeg: false, price: 210, allowExtraCheese: true, extraCheesePrice: 30, availableAddons: [EXTRA_VEG_PIZZA_ADDON], allowSpiceLevel: false },

  // 18. THALI (2)
  { id: 'eco-thali', name: 'Eco Thali', categoryId: 'thali', isVeg: true, price: 110, allowSpiceLevel: false },
  { id: 'special-thali', name: 'Special Thali', categoryId: 'thali', isVeg: true, price: 180, allowSpiceLevel: false },

  // 19. RICE & MEAT SIDES (4)
  { id: 'chicken-rice', name: 'Chicken Rice', categoryId: 'rice-meat-sides', isVeg: false, price: 130 },
  { id: 'chicken-piece', name: 'Chicken Piece', categoryId: 'rice-meat-sides', isVeg: false, price: 60 },
  { id: 'mutton-rice', name: 'Mutton Rice', categoryId: 'rice-meat-sides', isVeg: false, price: 180 },
  { id: 'mutton-piece', name: 'Mutton Piece', categoryId: 'rice-meat-sides', isVeg: false, price: 90 },
];

export const INITIAL_DISHES: Dish[] = RAW_MENU_ITEMS.map((item) => {
  const hasPortions =
    typeof item.halfPrice === 'number' && typeof item.fullPrice === 'number';
  const bestSellerIndex = BEST_SELLER_DISH_IDS.indexOf(item.id);
  const isBestSeller = bestSellerIndex !== -1;

  return {
    id: item.id,
    name: item.name,
    description: '',
    price: hasPortions ? item.halfPrice! : item.price!,
    halfPrice: item.halfPrice,
    fullPrice: item.fullPrice,
    halfLabel: item.halfLabel || (hasPortions ? 'Half' : undefined),
    fullLabel: item.fullLabel || (hasPortions ? 'Full' : undefined),
    requiresPortionSelection: hasPortions,
    isBestSeller,
    bestSellerRank: isBestSeller ? bestSellerIndex + 1 : undefined,
    priceConfirmationNote: item.priceConfirmationNote,
    categoryId: item.categoryId,
    restaurantId: 'fusion-kitchen',
    restaurantName: 'Fusion Food',
    image: `/images/menu/${item.id}.webp`,
    isVeg: item.isVeg,
    rating: 0,
    reviewCount: 0,
    prepTimeMinutes: item.prepTimeMinutes || '20-30 min',
    featured: isBestSeller,
    available: true,
    isSampleInventory: true,
    customizationConfig: {
      allowSpiceLevel: item.allowSpiceLevel ?? true,
      allowExtraCheese: Boolean(item.allowExtraCheese),
      extraCheesePrice: item.extraCheesePrice,
      availableAddons: item.availableAddons || [],
    },
  };
});

function countByCategory(catId: CategoryId): number {
  return INITIAL_DISHES.filter((d) => d.categoryId === catId).length;
}

export const FOOD_CATEGORIES: FoodCategory[] = [
  {
    id: 'chinese-veg',
    name: 'Chinese Veg',
    subtitle: 'Chowmein, Manchurian & Chilli',
    image: '/images/menu/veg-hakka-chowmein.webp',
    dishCount: countByCategory('chinese-veg'),
  },
  {
    id: 'chinese-non-veg',
    name: 'Chinese Non-Veg',
    subtitle: 'Chicken Chilli, Lollipop & Noodles',
    image: '/images/menu/chicken-chilli-boneless.webp',
    dishCount: countByCategory('chinese-non-veg'),
  },
  {
    id: 'rice-biryani',
    name: 'Rice & Biryani',
    subtitle: 'Handi Biryani, Pulao & Fried Rice',
    image: '/images/menu/chicken-handi-biryani.webp',
    dishCount: countByCategory('rice-biryani'),
  },
  {
    id: 'rolls',
    name: 'Rolls',
    subtitle: 'Kathi & Spring Rolls (+₹20 Extra Cheese)',
    image: '/images/menu/fusion-special-roll.webp',
    dishCount: countByCategory('rolls'),
  },
  {
    id: 'soups',
    name: 'Soups',
    subtitle: 'Hot & Sour, Garlic & Classic Bowls',
    image: '/images/menu/chicken-hot-and-sour-soup.webp',
    dishCount: countByCategory('soups'),
  },
  {
    id: 'beverages',
    name: 'Beverages',
    subtitle: 'Coffee, Shakes, Mojito & Coolers',
    image: '/images/menu/cold-coffee.webp',
    dishCount: countByCategory('beverages'),
  },
  {
    id: 'tawa-tandoor',
    name: 'Tawa & Tandoor',
    subtitle: 'Parathas & Fresh Tawa Rotis',
    image: '/images/menu/lachha-paratha.webp',
    dishCount: countByCategory('tawa-tandoor'),
  },
  {
    id: 'salad-raita',
    name: 'Salad & Raita',
    subtitle: 'Fresh Salads & Cooling Raitas',
    image: '/images/menu/boondi-raita.webp',
    dishCount: countByCategory('salad-raita'),
  },
  {
    id: 'dal',
    name: 'Dal',
    subtitle: 'Dal Tadka, Fry & Dal Makhani',
    image: '/images/menu/dal-makhani.webp',
    dishCount: countByCategory('dal'),
  },
  {
    id: 'indian-veg',
    name: 'Indian Veg',
    subtitle: 'Paneer, Mushroom & Kofta Curries',
    image: '/images/menu/paneer-butter-masala.webp',
    dishCount: countByCategory('indian-veg'),
  },
  {
    id: 'indian-non-veg',
    name: 'Indian Non-Veg',
    subtitle: 'Handi, Kadhai & Dehati Chicken',
    image: '/images/menu/chicken-butter-masala.webp',
    dishCount: countByCategory('indian-non-veg'),
  },
  {
    id: 'mutton',
    name: 'Mutton',
    subtitle: 'Slow-cooked Handi, Rara & Stew',
    image: '/images/menu/mutton-handi.webp',
    dishCount: countByCategory('mutton'),
  },
  {
    id: 'veg-starters',
    name: 'Veg Starters',
    subtitle: 'Pakodas, Paneer 65 & Crispy Bites',
    image: '/images/menu/paneer-pakoda.webp',
    dishCount: countByCategory('veg-starters'),
  },
  {
    id: 'non-veg-starters',
    name: 'Non-Veg Starters',
    subtitle: 'Lollipops, Chicken Fry & Pakodas',
    image: '/images/menu/special-chicken-lollipop.webp',
    dishCount: countByCategory('non-veg-starters'),
  },
  {
    id: 'breakfast',
    name: 'Breakfast',
    subtitle: 'Pav Bhaji, Sandwiches & Egg Specials',
    image: '/images/menu/pav-bhaji.webp',
    dishCount: countByCategory('breakfast'),
  },
  {
    id: 'burgers',
    name: 'Burgers',
    subtitle: 'Veg, Paneer & Chicken (+₹20 Cheese)',
    image: '/images/menu/fusion-special-burger.webp',
    dishCount: countByCategory('burgers'),
  },
  {
    id: 'pizza',
    name: 'Pizza',
    subtitle: 'Hand-tossed Pizzas (+₹30 Cheese / +₹10 Veg)',
    image: '/images/menu/paneer-tikka-pizza.webp',
    dishCount: countByCategory('pizza'),
  },
  {
    id: 'thali',
    name: 'Thali',
    subtitle: 'Complete Eco & Special Indian Thalis',
    image: '/images/menu/special-thali.webp',
    dishCount: countByCategory('thali'),
  },
  {
    id: 'rice-meat-sides',
    name: 'Rice & Meat Sides',
    subtitle: 'Chicken Rice, Mutton Rice & Pieces',
    image: '/images/menu/chicken-rice.webp',
    dishCount: countByCategory('rice-meat-sides'),
  },
];

export const INITIAL_RESTAURANTS: Restaurant[] = [
  {
    id: 'fusion-kitchen',
    name: 'Fusion Food',
    cuisine: 'Indian · Chinese · Biryani · Rolls · Pizza',
    rating: 4.9,
    deliveryEstimate: '25-35 min',
    deliveryFee: 40,
    image: '/images/menu/chicken-handi-biryani.webp',
    locationArea: 'Indiranagar, Bengaluru',
    featuredDishIds: BEST_SELLER_DISH_IDS,
  },
];

export const DEMO_CUSTOMER_REVIEWS: CustomerReview[] = [
  {
    id: 'rev-1',
    authorName: 'Ananya Verma',
    authorInitials: 'AV',
    location: 'Indiranagar',
    rating: 5,
    comment:
      'Chicken Handi Biryani and Special Chicken Lollipop arrived piping hot. Consistent flavor every time.',
    dishOrdered: 'Chicken Handi Biryani',
    dateLabel: 'Verified Guest',
    isDemoContent: true,
  },
  {
    id: 'rev-2',
    authorName: 'Rohan Deshmukh',
    authorInitials: 'RD',
    location: 'Koramangala',
    rating: 5,
    comment:
      'Paneer Pakoda and Fusion Special Roll with Extra Cheese are our evening favorites. Fast WhatsApp ordering.',
    dishOrdered: 'Paneer Pakoda (6 Pieces)',
    dateLabel: 'Verified Guest',
    isDemoContent: true,
  },
  {
    id: 'rev-3',
    authorName: 'Meera Nair',
    authorInitials: 'MN',
    location: 'HSR Layout',
    rating: 5,
    comment:
      'Great Half and Full portion choices across Chinese and Indian curries. Everything is packed neatly.',
    dishOrdered: 'Chicken Biryani (2/3 Pieces)',
    dateLabel: 'Verified Guest',
    isDemoContent: true,
  },
];
