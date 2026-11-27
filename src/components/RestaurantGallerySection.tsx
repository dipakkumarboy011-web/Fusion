import React, { useState } from 'react';
import { X } from 'lucide-react';

interface GalleryPhoto {
  id: string;
  src: string;
  alt: string;
}

const PRIMARY_INTERIOR_PHOTO: GalleryPhoto = {
  id: 'fusion-interior-hero',
  src: '/images/restaurant/fusion-interior-hero.webp',
  alt: 'Fusion Restaurant welcoming entrance with hanging floral canopy, warm pendant chandeliers, and reception counter',
};

const SECONDARY_INTERIOR_PHOTOS: GalleryPhoto[] = [
  {
    id: 'fusion-dining-hall',
    src: '/images/restaurant/fusion-dining-hall.webp',
    alt: 'Fusion Restaurant main dining hall with warm leather booths, patterned floor tiles, and floral ceiling decor',
  },
  {
    id: 'fusion-booths-warm',
    src: '/images/restaurant/fusion-booths-warm.webp',
    alt: 'Cozy marble-top tables and leather booth seating inside Fusion Restaurant',
  },
  {
    id: 'fusion-lounge-corner',
    src: '/images/restaurant/fusion-lounge-corner.webp',
    alt: 'Fusion Restaurant dining lounge corner with draped curtains and natural daylight',
  },
  {
    id: 'fusion-window-seating',
    src: '/images/restaurant/fusion-window-seating.webp',
    alt: 'Window-side booth seating at Fusion Restaurant with warm wall sconces',
  },
];

export const RestaurantGallerySection: React.FC = () => {
  const [lightboxPhoto, setLightboxPhoto] = useState<GalleryPhoto | null>(null);

  return (
    <section
      id="inside-fusion-section"
      data-testid="inside-fusion-gallery"
      aria-labelledby="inside-fusion-heading"
      className="max-w-7xl mx-auto px-4 sm:px-6"
    >
      <div className="mb-6">
        <h2
          id="inside-fusion-heading"
          className="font-serif-display text-2xl sm:text-3xl font-bold text-white"
        >
          Inside Fusion
        </h2>
        <p className="text-xs sm:text-sm text-[#A89382] mt-1">
          A warm, welcoming dining space crafted for family dinners and casual gatherings
        </p>
      </div>

      <div className="space-y-3 sm:space-y-4">
        {/* Primary Featured Restaurant Interior Photograph */}
        <button
          type="button"
          onClick={() => setLightboxPhoto(PRIMARY_INTERIOR_PHOTO)}
          aria-label="View Fusion Restaurant main interior photograph"
          className="group block w-full overflow-hidden rounded-2xl sm:rounded-3xl bg-[#140E0B] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F26522]"
        >
          <div className="w-full aspect-[16/10] sm:aspect-[16/9] max-h-[540px] overflow-hidden">
            <img
              src={PRIMARY_INTERIOR_PHOTO.src}
              alt={PRIMARY_INTERIOR_PHOTO.alt}
              loading="lazy"
              decoding="async"
              className="w-full h-full object-cover object-center transition-transform duration-700 ease-out group-hover:scale-[1.02]"
            />
          </div>
        </button>

        {/* Clean Balanced Grid of Real Interior Photographs */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          {SECONDARY_INTERIOR_PHOTOS.map((photo) => (
            <button
              key={photo.id}
              type="button"
              onClick={() => setLightboxPhoto(photo)}
              aria-label={`View ${photo.alt}`}
              className="group block w-full overflow-hidden rounded-xl sm:rounded-2xl bg-[#140E0B] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F26522]"
            >
              <div className="w-full aspect-[4/3] overflow-hidden">
                <img
                  src={photo.src}
                  alt={photo.alt}
                  loading="lazy"
                  decoding="async"
                  className="w-full h-full object-cover object-center transition-transform duration-500 ease-out group-hover:scale-[1.03]"
                />
              </div>
            </button>
          ))}
        </div>
      </div>

      {/* Minimal Fullscreen Lightbox */}
      {lightboxPhoto && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Restaurant photograph preview"
          onClick={() => setLightboxPhoto(null)}
          className="fixed inset-0 z-50 bg-black/90 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <button
            type="button"
            onClick={() => setLightboxPhoto(null)}
            aria-label="Close photograph preview"
            className="absolute top-5 right-5 w-10 h-10 rounded-full bg-[#1C1410] hover:bg-[#2E2019] text-white flex items-center justify-center transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
          <img
            src={lightboxPhoto.src}
            alt={lightboxPhoto.alt}
            onClick={(e) => e.stopPropagation()}
            className="max-w-full max-h-[86vh] rounded-2xl object-contain shadow-2xl"
          />
        </div>
      )}
    </section>
  );
};
