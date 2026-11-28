import React, { useState } from 'react';
import { X, Plus, Minus, Star, Clock, Flame, Check, Zap } from 'lucide-react';
import type {
  AddonOption,
  CustomizationSelection,
  Dish,
  DishPortion,
  SpiceLevel,
} from '../types/fusion.ts';
import {
  calculateItemUnitPrice,
  dishRequiresPortion,
  validateDishAddToCartSelection,
} from '../utils/ordering.ts';
import { FoodImage } from './FoodImage.tsx';

interface DishCustomizationModalProps {
  dish: Dish | null;
  isRestaurantOpen?: boolean;
  closedNotice?: string;
  onClose: () => void;
  onConfirmAdd: (
    dish: Dish,
    quantity: number,
    customization: CustomizationSelection
  ) => void;
  onDirectOrder?: (dish: Dish) => void;
}

const SPICE_LEVELS: SpiceLevel[] = ['Mild', 'Medium', 'Spicy', 'Extra Fiery'];

export const DishCustomizationModal: React.FC<DishCustomizationModalProps> = ({
  dish,
  isRestaurantOpen = true,
  closedNotice,
  onClose,
  onConfirmAdd,
  onDirectOrder,
}) => {
  if (!dish) return null;

  const hasPortions = dishRequiresPortion(dish);
  const [quantity, setQuantity] = useState<number>(1);
  const [portion, setPortion] = useState<DishPortion | undefined>(undefined);
  const [portionError, setPortionError] = useState<string | null>(null);
  const [spiceLevel, setSpiceLevel] = useState<SpiceLevel | undefined>(
    dish.customizationConfig.allowSpiceLevel ? 'Medium' : undefined
  );
  const [extraCheese, setExtraCheese] = useState<boolean>(false);
  const [selectedAddons, setSelectedAddons] = useState<AddonOption[]>([]);
  const [specialInstructions, setSpecialInstructions] = useState<string>('');

  const toggleAddon = (addon: AddonOption) => {
    setSelectedAddons((prev) =>
      prev.some((a) => a.id === addon.id)
        ? prev.filter((a) => a.id !== addon.id)
        : [...prev, addon]
    );
  };

  const customization: CustomizationSelection = {
    portion: hasPortions ? portion : undefined,
    spiceLevel: dish.customizationConfig.allowSpiceLevel ? spiceLevel : undefined,
    extraCheese: dish.customizationConfig.allowExtraCheese ? extraCheese : false,
    selectedAddons,
    specialInstructions: specialInstructions.trim() || undefined,
  };

  const unitPrice = calculateItemUnitPrice(dish, customization);
  const totalPrice = unitPrice * quantity;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!isRestaurantOpen) return;
    const validation = validateDishAddToCartSelection(dish, customization);
    if (!validation.valid) {
      setPortionError(validation.error || 'Select Half or Full');
      return;
    }
    setPortionError(null);
    onConfirmAdd(dish, quantity, customization);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/80 backdrop-blur-sm p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="dish-modal-title"
    >
      <div className="relative w-full max-w-lg max-h-[90vh] flex flex-col rounded-t-3xl sm:rounded-3xl bg-[#18110D] border border-[#33241C] text-[#F9F4EF] shadow-2xl overflow-hidden">
        {/* Dish Hero Header */}
        <div className="relative h-56 sm:h-64 w-full shrink-0">
          <FoodImage src={dish.image} alt={dish.name} className="w-full h-full" />
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-[#18110D]/90 to-transparent" />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dish customization"
            className="absolute top-4 right-4 w-10 h-10 rounded-full bg-black/60 hover:bg-black/80 text-white flex items-center justify-center border border-white/15 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>

          <div className="absolute bottom-4 left-5 right-5 flex items-end justify-between gap-3">
            <div>
              <div className="flex items-center gap-2 text-xs text-[#E6D5C3]/90 mb-1">
                <span
                  className={`inline-flex items-center justify-center w-4 h-4 border ${
                    dish.isVeg ? 'border-emerald-500' : 'border-red-500'
                  }`}
                >
                  <span
                    className={`w-2 h-2 rounded-full ${
                      dish.isVeg ? 'bg-emerald-500' : 'bg-red-500'
                    }`}
                  />
                </span>
                <span>{dish.isVeg ? 'Pure Veg' : 'Non-Veg'}</span>
                <span aria-hidden="true">·</span>
                <span>{dish.restaurantName}</span>
                {dish.rating > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1 text-amber-400">
                      <Star className="w-3.5 h-3.5 fill-amber-400" />
                      {dish.rating}
                    </span>
                  </>
                )}
              </div>
              <h2
                id="dish-modal-title"
                className="text-2xl font-bold text-white tracking-tight"
              >
                {dish.name}
              </h2>
            </div>
            <div className="text-right shrink-0">
              {!hasPortions &&
                typeof dish.fullPrice === 'number' &&
                typeof dish.halfPrice !== 'number' && (
                  <span className="block text-[11px] font-semibold text-[#E6D5C3]">
                    {dish.fullLabel || 'Full'} only
                  </span>
                )}
              <span className="text-2xl font-bold text-[#F26522] tabular-nums">
                ₹{unitPrice}
              </span>
              {dish.unitLabel && (
                <span className="block text-[11px] font-medium text-[#E6D5C3]">
                  {dish.unitLabel}
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Scrollable Customization Body */}
        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-5 space-y-5">
          {dish.description && (
            <p className="text-sm text-[#C8B6A6] leading-relaxed">
              {dish.description}
            </p>
          )}

          {hasPortions && (
            <div>
              <div className="flex items-center justify-between mb-2">
                <label className="text-sm font-semibold text-white">
                  Choose Portion Size
                </label>
                <span className="text-xs text-[#F26522] font-semibold">
                  Required
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    setPortion('Half');
                    setPortionError(null);
                  }}
                  className={`py-2.5 px-3 rounded-xl text-sm font-semibold border transition-all tabular-nums ${
                    portion === 'Half'
                      ? 'bg-[#F26522]/20 border-[#F26522] text-white'
                      : 'bg-[#211712] border-[#33241C] text-[#C8B6A6] hover:border-[#523A2E]'
                  }`}
                >
                  {dish.halfLabel || 'Half'} · ₹{dish.halfPrice}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPortion('Full');
                    setPortionError(null);
                  }}
                  className={`py-2.5 px-3 rounded-xl text-sm font-semibold border transition-all tabular-nums ${
                    portion === 'Full'
                      ? 'bg-[#F26522]/20 border-[#F26522] text-white'
                      : 'bg-[#211712] border-[#33241C] text-[#C8B6A6] hover:border-[#523A2E]'
                  }`}
                >
                  {dish.fullLabel || 'Full'} · ₹{dish.fullPrice}
                </button>
              </div>
              {portionError && (
                <p className="mt-1.5 text-xs font-semibold text-[#FF8A4C]">
                  {portionError}
                </p>
              )}
            </div>
          )}

          <div className="flex items-center justify-between gap-4 text-xs text-[#C8B6A6] border-y border-[#2C1E17] py-2.5">
            <span className="inline-flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 text-[#F26522]" />
              Prep &amp; Delivery: {dish.prepTimeMinutes}
            </span>
            {onDirectOrder && (
              <button
                type="button"
                disabled={!isRestaurantOpen}
                onClick={() => {
                  if (!isRestaurantOpen) return;
                  onClose();
                  onDirectOrder(dish);
                }}
                className="px-3 py-1 rounded-full bg-[#F26522] hover:bg-[#E04F16] disabled:bg-[#2E2520] disabled:text-[#8E7F76] disabled:cursor-not-allowed text-white font-bold text-xs inline-flex items-center gap-1 shadow-md"
              >
                <Zap className="w-3 h-3 fill-current" />
                <span>{isRestaurantOpen ? 'Order Now' : 'Closed'}</span>
              </button>
            )}
          </div>

          {/* Spice Level Selection (Only if applicable to dish) */}
          {dish.customizationConfig.allowSpiceLevel && (
            <div>
              <div className="flex items-center justify-between mb-2.5">
                <label className="text-sm font-semibold text-white flex items-center gap-1.5">
                  <Flame className="w-4 h-4 text-[#F26522]" />
                  Choose Spice Level
                </label>
                <span className="text-xs text-[#A89382]">Required</span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {SPICE_LEVELS.map((level) => {
                  const active = spiceLevel === level;
                  return (
                    <button
                      key={level}
                      type="button"
                      onClick={() => setSpiceLevel(level)}
                      className={`py-2.5 px-3 rounded-xl text-xs font-medium border transition-all whitespace-nowrap ${
                        active
                          ? 'bg-[#F26522]/20 border-[#F26522] text-white'
                          : 'bg-[#211712] border-[#33241C] text-[#C8B6A6] hover:border-[#523A2E]'
                      }`}
                    >
                      {level}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Extra Cheese Option (Only if applicable to dish) */}
          {dish.customizationConfig.allowExtraCheese && (
            <div>
              <label className="text-sm font-semibold text-white block mb-2">
                Cheese Upgrade
              </label>
              <button
                type="button"
                onClick={() => setExtraCheese((v) => !v)}
                className={`w-full flex items-center justify-between p-3.5 rounded-xl border transition-all ${
                  extraCheese
                    ? 'bg-[#F26522]/15 border-[#F26522] text-white'
                    : 'bg-[#211712] border-[#33241C] text-[#E6D5C3] hover:border-[#523A2E]'
                }`}
              >
                <div className="flex items-center gap-3">
                  <div
                    className={`w-5 h-5 rounded-md flex items-center justify-center border ${
                      extraCheese
                        ? 'bg-[#F26522] border-[#F26522] text-white'
                        : 'border-[#5C4335]'
                    }`}
                  >
                    {extraCheese && <Check className="w-3.5 h-3.5" />}
                  </div>
                  <span className="text-sm font-medium">
                    Add Extra Grated Malai &amp; Cheddar Cheese
                  </span>
                </div>
                <span className="text-sm font-semibold text-[#F26522] tabular-nums">
                  +₹{dish.customizationConfig.extraCheesePrice || 40}
                </span>
              </button>
            </div>
          )}

          {/* Add-on Accompaniments / Toppings */}
          {dish.customizationConfig.availableAddons.length > 0 && (
            <div>
              <div className="flex items-center justify-between mb-2">
                <label className="text-sm font-semibold text-white">
                  Recommended Add-ons &amp; Accompaniments
                </label>
                <span className="text-xs text-[#A89382]">Optional</span>
              </div>
              <div className="space-y-2">
                {dish.customizationConfig.availableAddons.map((addon) => {
                  const selected = selectedAddons.some((a) => a.id === addon.id);
                  return (
                    <button
                      key={addon.id}
                      type="button"
                      onClick={() => toggleAddon(addon)}
                      className={`w-full flex items-center justify-between p-3 rounded-xl border text-left transition-all ${
                        selected
                          ? 'bg-[#F26522]/15 border-[#F26522] text-white'
                          : 'bg-[#211712] border-[#33241C] text-[#E6D5C3] hover:border-[#523A2E]'
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <div
                          className={`w-5 h-5 rounded-md flex items-center justify-center border ${
                            selected
                              ? 'bg-[#F26522] border-[#F26522] text-white'
                              : 'border-[#5C4335]'
                          }`}
                        >
                          {selected && <Check className="w-3.5 h-3.5" />}
                        </div>
                        <span className="text-sm">{addon.name}</span>
                      </div>
                      <span className="text-sm font-medium text-[#F26522] tabular-nums">
                        +₹{addon.price}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Special Cooking Instructions */}
          <div>
            <label
              htmlFor="dish-special-notes"
              className="text-sm font-semibold text-white block mb-1.5"
            >
              Special Cooking Instructions
            </label>
            <input
              id="dish-special-notes"
              type="text"
              value={specialInstructions}
              onChange={(e) => setSpecialInstructions(e.target.value)}
              placeholder="e.g. Less oil, no ginger juliennes, extra gravy..."
              maxLength={140}
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#211712] border border-[#33241C] text-sm text-white placeholder-[#8A7566] focus:outline-none focus:border-[#F26522]"
            />
          </div>

          {/* Sticky Modal Footer with Quantity, Add to Cart, and Direct Order CTA */}
          <div className="pt-3 border-t border-[#2C1E17] space-y-2.5">
            {!isRestaurantOpen && (
              <div className="p-2.5 rounded-xl bg-amber-950/50 border border-amber-500/40 text-amber-200 text-xs font-semibold">
                {closedNotice ||
                  'Online ordering is currently closed. Ordering hours are 10:00 AM to 10:00 PM IST.'}
              </div>
            )}
            <div className="flex items-center gap-3">
              <div className="flex items-center bg-[#241914] border border-[#3B2A21] rounded-full p-1">
                <button
                  type="button"
                  disabled={!isRestaurantOpen}
                  aria-label="Decrease dish quantity"
                  onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                  className="w-9 h-9 rounded-full flex items-center justify-center text-[#E6D5C3] hover:bg-[#33241C] disabled:opacity-50 transition-colors"
                >
                  <Minus className="w-4 h-4" />
                </button>
                <span className="w-8 text-center font-semibold text-sm tabular-nums">
                  {quantity}
                </span>
                <button
                  type="button"
                  disabled={!isRestaurantOpen}
                  aria-label="Increase dish quantity"
                  onClick={() => setQuantity((q) => Math.min(20, q + 1))}
                  className="w-9 h-9 rounded-full flex items-center justify-center text-[#E6D5C3] hover:bg-[#33241C] disabled:opacity-50 transition-colors"
                >
                  <Plus className="w-4 h-4" />
                </button>
              </div>

              <button
                type="submit"
                disabled={!isRestaurantOpen}
                className="flex-1 py-3 px-4 rounded-full bg-[#261B14] hover:bg-[#35251B] disabled:bg-[#1E1917] disabled:text-[#857A73] disabled:cursor-not-allowed border border-[#4D362A] text-white font-semibold text-xs sm:text-sm flex items-center justify-between transition-all"
              >
                <span>{isRestaurantOpen ? 'Add to Cart' : 'Ordering Closed'}</span>
                <span className="font-bold tabular-nums text-[#F26522]">
                  ₹{totalPrice}
                </span>
              </button>
            </div>

            {onDirectOrder && (
              <button
                type="button"
                disabled={!isRestaurantOpen}
                onClick={() => {
                  if (!isRestaurantOpen) return;
                  onClose();
                  onDirectOrder(dish);
                }}
                className="w-full py-3.5 px-5 rounded-full bg-gradient-to-r from-[#F26522] to-[#E04F16] hover:from-[#FF7433] hover:to-[#F26522] disabled:from-[#2C2522] disabled:to-[#241E1B] disabled:text-[#857A73] disabled:cursor-not-allowed text-white font-extrabold text-sm flex items-center justify-center gap-2 shadow-xl shadow-[#F26522]/30 transition-all"
              >
                <Zap className="w-4 h-4 fill-current" />
                <span>
                  {isRestaurantOpen
                    ? `Order Now · ₹${totalPrice}`
                    : 'Ordering Opens at 10:00 AM IST'}
                </span>
              </button>
            )}
          </div>
        </form>
      </div>
    </div>
  );
};
