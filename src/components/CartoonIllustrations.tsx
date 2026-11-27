import React from 'react';
import { motion } from 'motion/react';
import type { Dish } from '../types/fusion.ts';

// Existing 3D Cartoon Illustration Assets (Strictly Preserved)
const heroScooterImg =
  '/images/illustrations/cartoon_delivery_scooter_hero_1794048796790.jpg';

// 3D Cartoon World Environment Assets
export const HERO_3D_STREET_WORLD_IMG =
  '/images/illustrations/cartoon_3d_hero_street_world_1794309816309.jpg';
export const KITCHEN_3D_NIGHT_MARKET_IMG =
  '/images/illustrations/cartoon_3d_kitchen_street_panoramic_1794309818029.jpg';

const SEAMLESS_3D_IMAGE_STYLE: React.CSSProperties = {
  WebkitMaskImage:
    'radial-gradient(closest-side, #000 58%, rgba(0,0,0,0.65) 78%, transparent 98%)',
  maskImage:
    'radial-gradient(closest-side, #000 58%, rgba(0,0,0,0.65) 78%, transparent 98%)',
};

const SCREEN_BLEND_CONTAINER_STYLE: React.CSSProperties = {
  mixBlendMode: 'screen',
};

interface HeroDeliveryScooterProps {
  onTriggerDirectOrder?: () => void;
}

/**
 * 1. HERO SECTION 3D CARTOON DELIVERY BOY ON ORANGE SCOOTER
 * Preserves the signature delivery scooter animation concept with GPU-friendly
 * vertical floating motion and warm speed trails.
 */
export const HeroDeliveryScooterIllustration: React.FC<
  HeroDeliveryScooterProps
> = React.memo(({ onTriggerDirectOrder }) => {
  return (
    <div
      onClick={onTriggerDirectOrder}
      style={SCREEN_BLEND_CONTAINER_STYLE}
      className="relative group cursor-pointer select-none shrink-0"
    >
      {/* Ambient Warm Orange Backlight Glow (Static, zero CPU animation overhead) */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-4 rounded-full bg-[radial-gradient(circle_at_55%_50%,rgba(242,101,34,0.26),transparent_72%)]"
      />

      {/* SVG Glowing Speed Trails Beneath & Behind the Scooter */}
      <svg
        aria-hidden="true"
        viewBox="0 0 260 90"
        className="pointer-events-none absolute bottom-1 -left-6 w-[115%] h-12 z-20 opacity-90"
        fill="none"
      >
        <defs>
          <linearGradient id="heroSpeedGrad1" x1="0%" y1="50%" x2="100%" y2="50%">
            <stop offset="0%" stopColor="#F26522" stopOpacity="0" />
            <stop offset="35%" stopColor="#FF8C3B" stopOpacity="0.85" />
            <stop offset="80%" stopColor="#FFD07B" stopOpacity="0.95" />
            <stop offset="100%" stopColor="#F26522" stopOpacity="0" />
          </linearGradient>
          <linearGradient id="heroSpeedGrad2" x1="0%" y1="50%" x2="100%" y2="50%">
            <stop offset="0%" stopColor="#C83E0B" stopOpacity="0" />
            <stop offset="50%" stopColor="#F26522" stopOpacity="0.7" />
            <stop offset="100%" stopColor="#FFB347" stopOpacity="0" />
          </linearGradient>
        </defs>
        <path
          d="M 8 56 C 45 44, 125 48, 245 68"
          stroke="url(#heroSpeedGrad1)"
          strokeWidth="2.5"
          strokeLinecap="round"
        />
        <path
          d="M 22 68 C 75 58, 155 62, 252 78"
          stroke="url(#heroSpeedGrad2)"
          strokeWidth="1.8"
          strokeLinecap="round"
        />
        <circle cx="38" cy="50" r="2" fill="#FFB347" opacity="0.85" />
        <circle cx="72" cy="64" r="1.5" fill="#FF7B3D" opacity="0.75" />
        <circle cx="218" cy="60" r="2" fill="#FFD07B" opacity="0.9" />
      </svg>

      {/* 3D Cartoon Delivery Rider on Orange Scooter + Glowing Stopwatch */}
      <motion.img
        src={heroScooterImg}
        alt="Fusion delivery rider on an orange scooter with stopwatch"
        width={240}
        height={240}
        decoding="async"
        fetchPriority="high"
        referrerPolicy="no-referrer"
        style={SEAMLESS_3D_IMAGE_STYLE}
        animate={{ y: [0, -5, 0] }}
        transition={{
          duration: 3.8,
          repeat: Infinity,
          ease: 'easeInOut',
        }}
        className="relative z-10 w-40 h-40 sm:w-52 sm:h-52 lg:w-56 lg:h-56 object-contain will-change-transform"
      />
    </div>
  );
});

HeroDeliveryScooterIllustration.displayName = 'HeroDeliveryScooterIllustration';

interface Hero3DCartoonWorldEnvironmentProps {
  dishes?: Dish[];
  onSelectDishForDirectOrder?: (dish: Dish) => void;
}

/**
 * 1B. HERO 3D CARTOON DELIVERY-WORLD ENVIRONMENT
 * Preserves the warm dark-luxury 3D street atmosphere behind the Hero Section
 * while eliminating full-screen infinite image scaling and blur-2xl repaint loops
 * for instant first paint and 60fps scrolling.
 */
export const Hero3DCartoonWorldEnvironment: React.FC<
  Hero3DCartoonWorldEnvironmentProps
> = React.memo(() => {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-x-0 top-0 h-full overflow-hidden select-none z-0"
    >
      {/* Static High-Resolution 3D Street Diorama Backdrop (Zero continuous repaint) */}
      <img
        src={HERO_3D_STREET_WORLD_IMG}
        alt=""
        width={1440}
        height={720}
        decoding="async"
        referrerPolicy="no-referrer"
        className="w-full h-full object-cover object-top sm:object-center opacity-85"
      />

      {/* Balanced Contrast Scrim so Typography and Hero Showcase Stand Out Cleanly */}
      <div className="absolute inset-0 bg-gradient-to-r from-[#0D0907]/85 via-[#0D0907]/55 to-[#0D0907]/45" />
      <div className="absolute inset-0 bg-gradient-to-t from-[#0D0907] via-[#0D0907]/35 to-[#0D0907]/55" />

      {/* Subtle Warm Ambient Lighting Halos (Static radial gradients instead of blur-2xl loops) */}
      <div className="absolute top-6 left-4 sm:left-14 w-44 h-44 rounded-full bg-[radial-gradient(circle,rgba(255,180,71,0.22)_0%,rgba(242,101,34,0.08)_55%,transparent_75%)]" />
      <div className="absolute top-8 right-2 sm:right-12 w-56 h-56 rounded-full bg-[radial-gradient(circle,rgba(242,101,34,0.22)_0%,rgba(255,140,59,0.08)_55%,transparent_75%)]" />

      {/* Subtle Road Light Trails */}
      <svg
        viewBox="0 0 1200 420"
        className="absolute bottom-6 sm:bottom-2 left-0 w-full h-44 sm:h-56 opacity-65"
        fill="none"
        preserveAspectRatio="none"
      >
        <defs>
          <linearGradient id="roadNeonTrail1" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#F26522" stopOpacity="0" />
            <stop offset="35%" stopColor="#FF7B3D" stopOpacity="0.6" />
            <stop offset="70%" stopColor="#FFD07B" stopOpacity="0.8" />
            <stop offset="100%" stopColor="#F26522" stopOpacity="0" />
          </linearGradient>
        </defs>
        <path
          d="M -40 380 Q 340 270, 620 220 T 1240 160"
          stroke="url(#roadNeonTrail1)"
          strokeWidth="2.5"
          strokeLinecap="round"
        />
        <path
          d="M 40 410 Q 420 310, 700 250 T 1220 210"
          stroke="url(#roadNeonTrail1)"
          strokeWidth="1.5"
          strokeLinecap="round"
        />
      </svg>
    </div>
  );
});

Hero3DCartoonWorldEnvironment.displayName = 'Hero3DCartoonWorldEnvironment';
