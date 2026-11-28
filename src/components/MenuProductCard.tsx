import React, { useMemo, useState } from 'react';
import { Plus, Minus, Zap, Check, AlertCircle } from 'lucide-react';
import type {
  AddonOption,
  CartItem,
  CustomizationSelection,
  Dish,
  DishPortion,
} from '../types/fusion.ts';
import {
  calculateItemUnitPrice,
  dishRequiresPortion,
  getCartItemKey,
  validateDishAddToCartSelection,
} from '../utils/ordering.ts';
import { FoodImage } from './FoodImage.tsx';

interface MenuProductCardProps {
  dish: Dish;
  cartItems: CartItem[];
  priority?: boolean;
  showBestSellerNote?: boolean;
  isRestaurantOpen?: boolean;
  onAddToCart: (
    dish: Dish,
    quantity: number,
    customization: CustomizationSelection
  ) => void;
  onUpdateCartQuantity: (cartItemId: string, delta: number) => void;
  onDirectOrder: (dish: Dish) => void;
}

export const MenuProductCard: React.FC<MenuProductCardProps> = React.memo(
  ({
    dish,
    cartItems,
    priority = false,
    showBestSellerNote = false,
    isRestaurantOpen = true,
    onAddToCart,
    onUpdateCartQuantity,
    onDirectOrder,
  }) => {
    const hasPortions = dishRequiresPortion(dish);
    const [selectedPortion, setSelectedPortion] = useState<
      DishPortion | undefined
    >(undefined);
    const [extraCheese, setExtraCheese] = useState<boolean>(false);
    const [selectedAddonIds, setSelectedAddonIds] = useState<string[]>([]);
    const [portionError, setPortionError] = useState<string | null>(null);

    const selectedAddons: AddonOption[] = useMemo(() => {
      if (!selectedAddonIds.length) return [];
      return (dish.customizationConfig.availableAddons || []).filter((addon) =>
        selectedAddonIds.includes(addon.id)
      );
    }, [dish.customizationConfig.availableAddons, selectedAddonIds]);

    const currentCustomization: CustomizationSelection = useMemo(
      () => ({
        portion: hasPortions ? selectedPortion : undefined,
        extraCheese: dish.customizationConfig.allowExtraCheese
          ? extraCheese
          : false,
        selectedAddons,
      }),
      [
        hasPortions,
        selectedPortion,
        dish.customizationConfig.allowExtraCheese,
        extraCheese,
        selectedAddons,
      ]
    );

    const activeVariantKey = useMemo(
      () => getCartItemKey(dish.id, currentCustomization),
      [dish.id, currentCustomization]
    );

    const matchedCartItem = useMemo(() => {
      if (hasPortions && !selectedPortion) return undefined;
      return cartItems.find((item) => item.cartItemId === activeVariantKey);
    }, [cartItems, activeVariantKey, hasPortions, selectedPortion]);

    const totalDishQtyInCart = useMemo(
      () =>
        cartItems
          .filter((item) => item.dish.id === dish.id)
          .reduce((sum, item) => sum + item.quantity, 0),
      [cartItems, dish.id]
    );

    const computedUnitPrice = useMemo(
      () => calculateItemUnitPrice(dish, currentCustomization),
      [dish, currentCustomization]
    );

    const toggleAddon = (addonId: string) => {
      setSelectedAddonIds((prev) =>
        prev.includes(addonId)
          ? prev.filter((id) => id !== addonId)
          : [...prev, addonId]
      );
    };

    const handleSelectPortion = (portion: DishPortion) => {
      setSelectedPortion(portion);
      if (portionError) setPortionError(null);
    };

    const handleAddClick = () => {
      if (!isRestaurantOpen) return;
      const validation = validateDishAddToCartSelection(
        dish,
        currentCustomization
      );
      if (!validation.valid) {
        setPortionError(validation.error || 'Select Half or Full');
        return;
      }
      setPortionError(null);
      onAddToCart(dish, 1, currentCustomization);
    };

    const hasOptionalAddons =
      (dish.customizationConfig.allowExtraCheese &&
        Boolean(dish.customizationConfig.extraCheesePrice)) ||
      (dish.customizationConfig.availableAddons &&
        dish.customizationConfig.availableAddons.length > 0);

    return (
      <article
        data-testid={`menu-card-${dish.id}`}
        className={`group rounded-2xl bg-[#160F0B] border overflow-hidden flex flex-col md:flex-row transition-all duration-300 min-w-0 ${
          isRestaurantOpen
            ? 'border-[#2C1E16] hover:border-[#4A3224]'
            : 'border-[#26201D] opacity-80 grayscale-[40%]'
        }`}
      >
        {/* Product Photo — Consistent 4:3 on Mobile, Compact Fixed Width on Tablet/Desktop */}
        <div className="relative aspect-[4/3] w-full md:w-40 lg:w-44 md:aspect-auto md:self-stretch shrink-0 overflow-hidden bg-[#110B08]">
          <FoodImage
            src={dish.image}
            alt={dish.name}
            priority={priority}
            className="w-full h-full group-hover:scale-[1.03] transition-transform duration-300 ease-out"
          />

          {/* Subtle FSSAI Veg / Non-Veg Square Mark */}
          <span
            aria-label={dish.isVeg ? 'Vegetarian' : 'Non-Vegetarian'}
            title={dish.isVeg ? 'Pure Veg' : 'Non-Veg'}
            className={`absolute top-2 left-2 w-4 h-4 rounded-[4px] bg-[#0D0907]/85 border flex items-center justify-center ${
              dish.isVeg ? 'border-emerald-500' : 'border-red-500'
            }`}
          >
            <span
              className={`w-2 h-2 rounded-full ${
                dish.isVeg ? 'bg-emerald-500' : 'bg-red-500'
              }`}
            />
          </span>

          {/* Live Total Quantity Indicator when another portion/variant is in cart */}
          {totalDishQtyInCart > 0 && !matchedCartItem && (
            <span className="absolute top-2 right-2 px-1.5 py-0.5 rounded-md bg-[#F26522] text-white text-[10px] font-bold tabular-nums shadow">
              {totalDishQtyInCart} in cart
            </span>
          )}
        </div>

        {/* Product Details & Interactive Controls */}
        <div className="flex-1 p-2.5 sm:p-3.5 md:p-4 flex flex-col justify-between gap-2 min-w-0">
          <div className="space-y-1.5 min-w-0">
            {/* Dish Name & Price */}
            <div className="flex items-start justify-between gap-1.5">
              <h3 className="text-[13px] sm:text-[15px] font-bold text-[#FAF5F0] leading-snug line-clamp-2 min-w-0">
                {dish.name}
              </h3>

              {/* Quick Direct Order Trigger */}
              <button
                type="button"
                disabled={!isRestaurantOpen}
                onClick={() => {
                  if (isRestaurantOpen) onDirectOrder(dish);
                }}
                title={
                  isRestaurantOpen
                    ? `Quick Order ${dish.name}`
                    : 'Online ordering is currently closed (10:00 AM – 10:00 PM IST)'
                }
                aria-label={`Quick Order ${dish.name}`}
                className={`w-6 h-6 sm:w-7 sm:h-7 rounded-lg border flex items-center justify-center shrink-0 transition-colors ${
                  isRestaurantOpen
                    ? 'bg-[#221712] hover:bg-[#F26522] border-[#36251C] text-[#F26522] hover:text-white'
                    : 'bg-[#1D1917] border-[#2D2724] text-[#6E625B] cursor-not-allowed'
                }`}
              >
                <Zap className="w-3 h-3 sm:w-3.5 sm:h-3.5 fill-current" />
              </button>
            </div>

            {/* Price Line (Tabular Numerals) */}
            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 tabular-nums">
              {hasPortions ? (
                selectedPortion ? (
                  <span className="text-sm sm:text-base font-extrabold text-[#F26522]">
                    ₹{computedUnitPrice}
                  </span>
                ) : (
                  <span className="text-xs sm:text-sm font-bold text-[#F26522]">
                    ₹{dish.halfPrice} <span className="text-[#8E7868] font-normal">/</span> ₹{dish.fullPrice}
                  </span>
                )
              ) : typeof dish.fullPrice === 'number' && typeof dish.halfPrice !== 'number' ? (
                <span className="text-sm sm:text-base font-extrabold text-[#F26522]">
                  <span className="text-[11px] font-semibold text-[#C8B6A6]">
                    {dish.fullLabel || 'Full'} ·
                  </span>{' '}
                  ₹{computedUnitPrice}
                </span>
              ) : (
                <span className="text-sm sm:text-base font-extrabold text-[#F26522]">
                  ₹{computedUnitPrice}
                  {dish.unitLabel && (
                    <span className="text-[11px] font-medium text-[#C8B6A6]">
                      {' '}
                      {dish.unitLabel}
                    </span>
                  )}
                </span>
              )}
            </div>

            {/* Optional Price Confirmation Notice (e.g., Chicken Fry promotional discrepancy) */}
            {showBestSellerNote && dish.priceConfirmationNote && (
              <p className="text-[10px] sm:text-[11px] leading-tight text-amber-300/95 bg-amber-950/40 border border-amber-500/30 rounded-lg px-2 py-1">
                {dish.priceConfirmationNote}
              </p>
            )}

            {/* Half / Full Mandatory Size Selector */}
            {hasPortions && (
              <div className="pt-0.5">
                <div
                  className={`grid grid-cols-2 gap-1.5 rounded-lg p-0.5 transition-all ${
                    portionError
                      ? 'ring-1 ring-[#F26522] bg-[#F26522]/10'
                      : ''
                  }`}
                >
                  <button
                    type="button"
                    data-testid={`portion-half-${dish.id}`}
                    aria-pressed={selectedPortion === 'Half'}
                    onClick={() => handleSelectPortion('Half')}
                    className={`py-1 px-1.5 sm:px-2 rounded-md text-[10px] sm:text-xs font-semibold border transition-all tabular-nums flex flex-col sm:flex-row items-center justify-center sm:gap-1 leading-tight ${
                      selectedPortion === 'Half'
                        ? 'bg-[#F26522] border-[#F26522] text-white shadow-sm'
                        : 'bg-[#1F1510] border-[#35241B] text-[#D8C6B6] hover:border-[#5C3F30]'
                    }`}
                  >
                    <span className="truncate max-w-full">
                      {dish.halfLabel || 'Half'}
                    </span>
                    <span className="hidden sm:inline opacity-60">·</span>
                    <span className="font-bold">₹{dish.halfPrice}</span>
                  </button>
                  <button
                    type="button"
                    data-testid={`portion-full-${dish.id}`}
                    aria-pressed={selectedPortion === 'Full'}
                    onClick={() => handleSelectPortion('Full')}
                    className={`py-1 px-1.5 sm:px-2 rounded-md text-[10px] sm:text-xs font-semibold border transition-all tabular-nums flex flex-col sm:flex-row items-center justify-center sm:gap-1 leading-tight ${
                      selectedPortion === 'Full'
                        ? 'bg-[#F26522] border-[#F26522] text-white shadow-sm'
                        : 'bg-[#1F1510] border-[#35241B] text-[#D8C6B6] hover:border-[#5C3F30]'
                    }`}
                  >
                    <span className="truncate max-w-full">
                      {dish.fullLabel || 'Full'}
                    </span>
                    <span className="hidden sm:inline opacity-60">·</span>
                    <span className="font-bold">₹{dish.fullPrice}</span>
                  </button>
                </div>

                {portionError && (
                  <p
                    role="alert"
                    data-testid={`portion-error-${dish.id}`}
                    className="mt-1 flex items-center gap-1 text-[10px] sm:text-[11px] font-semibold text-[#FF8A4C]"
                  >
                    <AlertCircle className="w-3 h-3 shrink-0" />
                    <span>{portionError}</span>
                  </p>
                )}
              </div>
            )}

            {/* Optional Add-ons (Rolls, Burgers, Pizza — Displayed Separately, Never Auto-Added) */}
            {hasOptionalAddons && (
              <div className="flex flex-wrap items-center gap-1 pt-0.5">
                {dish.customizationConfig.allowExtraCheese &&
                  dish.customizationConfig.extraCheesePrice && (
                    <button
                      type="button"
                      data-testid={`addon-cheese-${dish.id}`}
                      aria-pressed={extraCheese}
                      onClick={() => setExtraCheese((v) => !v)}
                      className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[10px] sm:text-[11px] font-medium border transition-colors tabular-nums ${
                        extraCheese
                          ? 'bg-[#F26522]/20 border-[#F26522] text-[#FFB894]'
                          : 'bg-[#1D1410] border-[#322219] text-[#BFA996] hover:border-[#52392B]'
                      }`}
                    >
                      {extraCheese && (
                        <Check className="w-2.5 h-2.5 text-[#F26522] shrink-0" />
                      )}
                      <span>
                        Extra Cheese +₹{dish.customizationConfig.extraCheesePrice}
                      </span>
                    </button>
                  )}

                {(dish.customizationConfig.availableAddons || []).map(
                  (addon) => {
                    const isSelected = selectedAddonIds.includes(addon.id);
                    return (
                      <button
                        key={addon.id}
                        type="button"
                        data-testid={`addon-${addon.id}-${dish.id}`}
                        aria-pressed={isSelected}
                        onClick={() => toggleAddon(addon.id)}
                        className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[10px] sm:text-[11px] font-medium border transition-colors tabular-nums ${
                          isSelected
                            ? 'bg-emerald-950/60 border-emerald-500 text-emerald-300'
                            : 'bg-[#1D1410] border-[#322219] text-[#BFA996] hover:border-[#52392B]'
                        }`}
                      >
                        {isSelected && (
                          <Check className="w-2.5 h-2.5 text-emerald-400 shrink-0" />
                        )}
                        <span>
                          {addon.name} +₹{addon.price}
                        </span>
                      </button>
                    );
                  }
                )}
              </div>
            )}
          </div>

          {/* Bottom Row: Add to Cart OR Live Quantity Stepper (− qty +) */}
          <div className="pt-1.5 border-t border-[#241812] flex items-center justify-between gap-2">
            {matchedCartItem ? (
              <div
                data-testid={`qty-control-${dish.id}`}
                className={`w-full flex items-center justify-between rounded-xl border px-1.5 py-1 ${
                  isRestaurantOpen
                    ? 'bg-[#F26522]/15 border-[#F26522]'
                    : 'bg-[#1F1B19] border-[#352F2C]'
                }`}
              >
                <button
                  type="button"
                  disabled={!isRestaurantOpen}
                  aria-label={`Decrease quantity of ${dish.name}`}
                  onClick={() => {
                    if (isRestaurantOpen) {
                      onUpdateCartQuantity(matchedCartItem.cartItemId, -1);
                    }
                  }}
                  className="w-7 h-7 rounded-lg bg-[#231712] hover:bg-[#F26522] disabled:bg-[#24201E] disabled:text-[#786D66] disabled:cursor-not-allowed text-white flex items-center justify-center transition-colors active:scale-95"
                >
                  <Minus className="w-3.5 h-3.5" />
                </button>
                <span className="text-xs sm:text-sm font-extrabold text-white tabular-nums px-2">
                  {matchedCartItem.quantity}
                </span>
                <button
                  type="button"
                  disabled={!isRestaurantOpen}
                  aria-label={`Increase quantity of ${dish.name}`}
                  onClick={() => {
                    if (isRestaurantOpen) {
                      onUpdateCartQuantity(matchedCartItem.cartItemId, 1);
                    }
                  }}
                  className="w-7 h-7 rounded-lg bg-[#F26522] hover:bg-[#FF7635] disabled:bg-[#2D2825] disabled:text-[#786D66] disabled:cursor-not-allowed text-white flex items-center justify-center transition-colors active:scale-95"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                disabled={!isRestaurantOpen}
                data-testid={`add-to-cart-${dish.id}`}
                onClick={handleAddClick}
                className={`w-full py-1.5 sm:py-2 px-3 rounded-xl border text-xs sm:text-sm font-bold flex items-center justify-center gap-1.5 transition-all ${
                  isRestaurantOpen
                    ? 'bg-[#241812] hover:bg-[#F26522] active:scale-[0.98] border-[#3F2B20] hover:border-[#F26522] text-[#FAF5F0]'
                    : 'bg-[#1D1917] border-[#2E2825] text-[#857A73] cursor-not-allowed'
                }`}
              >
                {isRestaurantOpen ? (
                  <>
                    <Plus className="w-3.5 h-3.5 shrink-0" />
                    <span>Add to Cart</span>
                  </>
                ) : (
                  <span>Ordering Closed</span>
                )}
              </button>
            )}
          </div>
        </div>
      </article>
    );
  }
);

MenuProductCard.displayName = 'MenuProductCard';
