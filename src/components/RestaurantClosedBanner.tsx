import React from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Clock } from 'lucide-react';
import type { RestaurantOperatingStatus } from '../utils/restaurantHours.ts';

interface RestaurantClosedBannerProps {
  status: RestaurantOperatingStatus;
}

export const RestaurantClosedBanner: React.FC<RestaurantClosedBannerProps> = ({
  status,
}) => {
  return (
    <AnimatePresence initial={true}>
      {!status.isOpen && (
        <motion.div
          key="fusion-restaurant-closed-banner"
          data-testid="restaurant-closed-banner"
          role="status"
          aria-live="polite"
          initial={{ height: 0, opacity: 0, y: -12 }}
          animate={{ height: 'auto', opacity: 1, y: 0 }}
          exit={{ height: 0, opacity: 0, y: -12 }}
          transition={{ duration: 0.32, ease: [0.16, 1, 0.3, 1] }}
          className="overflow-hidden border-b border-amber-500/35 bg-gradient-to-r from-[#23120D] via-[#2F160E] to-[#1D100C] text-[#FDF6EF] shadow-lg relative z-50"
        >
          <div className="max-w-7xl mx-auto px-3 sm:px-6 py-2.5 sm:py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <div className="flex items-start sm:items-center gap-2.5 min-w-0">
              {/* Subtle animated closed-status indicator */}
              <span className="relative flex h-2.5 w-2.5 shrink-0 mt-1 sm:mt-0">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-amber-400 opacity-75" />
                <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-amber-500" />
              </span>

              <div className="min-w-0 space-y-0.5">
                <p
                  data-testid="restaurant-closed-headline"
                  className="text-xs sm:text-sm font-extrabold text-white leading-snug"
                >
                  {status.bannerHeadline}
                </p>
                <p
                  data-testid="restaurant-closed-subtext"
                  className="text-[11px] sm:text-xs text-[#E8D5C5] leading-snug"
                >
                  {status.bannerSubtext}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0 self-start sm:self-center pl-5 sm:pl-0">
              <div
                data-testid="restaurant-closed-ist-time"
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-black/35 border border-amber-400/35 text-[11px] font-bold text-amber-200 tabular-nums whitespace-nowrap"
              >
                <Clock className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                <span>{status.currentTimeFormatted} IST</span>
              </div>
              <span className="hidden md:inline-block text-[11px] font-semibold text-[#D6BFA9] whitespace-nowrap">
                Hours: 10:00 AM – 10:00 PM IST
              </span>
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
