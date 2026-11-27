import React, { useEffect, useState } from 'react';
import { Utensils } from 'lucide-react';

interface FoodImageProps {
  src: string;
  alt: string;
  className?: string;
  priority?: boolean;
}

export const FoodImage: React.FC<FoodImageProps> = React.memo(({
  src,
  alt,
  className = '',
  priority = false,
}) => {
  const [hasError, setHasError] = useState(false);

  useEffect(() => {
    setHasError(false);
  }, [src]);

  if (hasError || !src) {
    return (
      <div
        className={`flex flex-col items-center justify-center bg-gradient-to-br from-[#2A1B14] via-[#1C120D] to-[#120B08] text-[#E6D5C3]/75 p-4 text-center ${className}`}
        role="img"
        aria-label={alt}
      >
        <Utensils className="w-7 h-7 text-[#F26522] mb-1.5 opacity-85" />
        <span className="text-xs font-medium line-clamp-2">{alt}</span>
      </div>
    );
  }

  return (
    <div className={`relative overflow-hidden bg-[#160F0B] ${className}`}>
      <img
        src={src}
        alt={alt}
        width={640}
        height={480}
        referrerPolicy="no-referrer"
        loading={priority ? 'eager' : 'lazy'}
        fetchPriority={priority ? 'high' : 'auto'}
        decoding={priority ? 'sync' : 'async'}
        onError={() => setHasError(true)}
        className="w-full h-full object-cover opacity-100"
      />
    </div>
  );
});
FoodImage.displayName = 'FoodImage';
