// Source: Adapted from Google Maps Platform Code Assist (@vis.gl/react-google-maps modern AutocompleteSuggestion & AdvancedMarker patterns)
import React, { useEffect, useRef, useState } from 'react';
import {
  APIProvider,
  Map as GoogleMap,
  AdvancedMarker,
  Pin,
  useMapsLibrary,
  useMap,
} from '@vis.gl/react-google-maps';
import {
  Search,
  MapPin,
  Navigation,
  Link2,
  Loader2,
  CheckCircle2,
  ExternalLink,
  Route,
  Plus,
  Minus,
  Crosshair,
  Store,
} from 'lucide-react';
import {
  MAP_TILE_SIZE as TILE_SIZE,
  RESTAURANT_ORIGIN_COORDINATES,
  detectDeliveryLocation,
  isGoogleMapsLinkOrCoords,
  isValidGpsCoordinates,
  latLngToWorldPx,
  offsetLatLngByScreenDelta,
  resolveGoogleMapsLink,
  reverseGeocodeCoords,
  worldPxToLatLng,
  type GpsCoordinatePoint,
} from '../utils/gpsLocation.ts';
import {
  formatDistanceKm,
  formatDistanceMethodLabel,
} from '../utils/deliveryRules.ts';

export interface PickedGoogleLocation {
  lat: number;
  lng: number;
  formattedAddress: string;
  streetLocality?: string;
  city?: string;
  pinCode?: string;
}

interface GoogleMapLocationPickerProps {
  mapsApiKey: string;
  lat?: number | null;
  lng?: number | null;
  currentGpsLocation?: GpsCoordinatePoint | null;
  onCurrentGpsDetected?: (gps: GpsCoordinatePoint | null) => void;
  onLocationPicked: (loc: PickedGoogleLocation) => void;
  title?: string;
  heightClass?: string;
  defaultCenter?: { lat: number; lng: number };
  showConfirmButton?: boolean;
  isConfirmed?: boolean;
  onConfirmLocation?: (loc: PickedGoogleLocation) => void;
  showDistanceInfo?: boolean;
  theme?: 'dark' | 'light';
  englishOnly?: boolean;
}

interface PlaceAddressComponent {
  longText?: string;
  types: string[];
}

interface PlaceSuggestionItem {
  placePrediction?: {
    text?: { text?: string };
    toPlace: () => {
      fetchFields: (opts: { fields: string[] }) => Promise<void>;
      displayName?: string;
      formattedAddress?: string;
      location?: { lat: () => number; lng: () => number };
      addressComponents?: PlaceAddressComponent[];
    };
  };
}

// Neutral district-level center (Gopalganj, Bihar) — never exposes the private restaurant origin pin
const DEFAULT_REGION_CENTER = { lat: 26.467, lng: 84.44 };

interface SearchCandidateResult {
  lat: number;
  lng: number;
  formattedAddress: string;
  streetLocality?: string;
  city?: string;
  pinCode?: string;
}

const FallbackPlacesSearch: React.FC<{
  onPlaceSelected: (loc: PickedGoogleLocation) => void;
  onLinkStatus?: (msg: string, isError?: boolean) => void;
  theme?: 'dark' | 'light';
}> = ({ onPlaceSelected, onLinkStatus, theme = 'dark' }) => {
  const [query, setQuery] = useState('');
  const [suggestions, setSuggestions] = useState<SearchCandidateResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [resolvingLink, setResolvingLink] = useState(false);
  const suppressNextSearchRef = useRef(false);

  const isLink = isGoogleMapsLinkOrCoords(query);

  useEffect(() => {
    if (suppressNextSearchRef.current) {
      suppressNextSearchRef.current = false;
      setSuggestions([]);
      return;
    }
    const trimmed = query.trim();
    if (isLink || trimmed.length < 3) {
      setSuggestions([]);
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        setLoading(true);
        const res = await fetch(
          `/api/geocode/search?q=${encodeURIComponent(trimmed)}`,
          { signal: controller.signal }
        );
        if (!res.ok) {
          setSuggestions([]);
          return;
        }
        const data = (await res.json()) as { results?: SearchCandidateResult[] };
        setSuggestions(Array.isArray(data.results) ? data.results : []);
      } catch (err) {
        if ((err as Error)?.name !== 'AbortError') {
          setSuggestions([]);
        }
      } finally {
        setLoading(false);
      }
    }, 300);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query, isLink]);

  const handleResolveLink = async () => {
    if (!query.trim()) return;
    setResolvingLink(true);
    onLinkStatus?.('Reading exact location from Google Maps link...', false);
    const resolved = await resolveGoogleMapsLink(query.trim());
    setResolvingLink(false);
    if (resolved.ok) {
      suppressNextSearchRef.current = true;
      setSuggestions([]);
      setQuery(resolved.formattedAddress);
      onPlaceSelected({
        lat: resolved.lat,
        lng: resolved.lng,
        formattedAddress: resolved.formattedAddress,
        streetLocality: resolved.streetLocality,
        city: resolved.city,
        pinCode: resolved.pinCode,
      });
      onLinkStatus?.(`Map pin locked: ${resolved.formattedAddress}`, false);
    } else {
      onLinkStatus?.(
        resolved.errorMessage || 'Could not resolve that Google Maps link.',
        true
      );
    }
  };

  const handleSelectCandidate = (candidate: SearchCandidateResult) => {
    suppressNextSearchRef.current = true;
    setSuggestions([]);
    setQuery(candidate.formattedAddress);
    onPlaceSelected({
      lat: candidate.lat,
      lng: candidate.lng,
      formattedAddress: candidate.formattedAddress,
      streetLocality: candidate.streetLocality,
      city: candidate.city,
      pinCode: candidate.pinCode,
    });
    onLinkStatus?.(`Pinned on Map: ${candidate.formattedAddress}`, false);
  };

  return (
    <div className="relative">
      <div className="flex items-center gap-2">
        <div className="relative flex-1 flex items-center">
          {isLink ? (
            <Link2 className="w-4 h-4 text-emerald-400 absolute left-3 pointer-events-none" />
          ) : (
            <Search className="w-4 h-4 text-[#F26522] absolute left-3 pointer-events-none" />
          )}
          <input
            type="text"
            data-testid="map-search-input"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                if (isLink) {
                  void handleResolveLink();
                } else if (suggestions.length > 0) {
                  handleSelectCandidate(suggestions[0]);
                }
              }
            }}
            placeholder="Search area/landmark or paste Google Maps link..."
            className={`w-full pl-9 pr-3 py-2 rounded-xl border text-xs focus:outline-none focus:border-[#F26522] ${
              theme === 'light'
                ? 'bg-white border-[#DFD3C8] text-[#18110D] placeholder-[#8A7566]'
                : 'bg-[#140E0B] border-[#3B2A1F] text-white placeholder-[#8A7566]'
            }`}
          />
          {loading && !isLink && (
            <Loader2 className="w-3.5 h-3.5 text-[#F26522] animate-spin absolute right-3" />
          )}
        </div>

        {isLink && (
          <button
            type="button"
            disabled={resolvingLink}
            onClick={() => void handleResolveLink()}
            className="px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold shrink-0 inline-flex items-center gap-1"
          >
            {resolvingLink ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <CheckCircle2 className="w-3.5 h-3.5" />
            )}
            <span>Use Link</span>
          </button>
        )}
      </div>

      {suggestions.length > 0 && (
        <ul
          className={`absolute left-0 right-0 top-full mt-1 z-40 rounded-xl border shadow-xl divide-y max-h-48 overflow-y-auto ${
            theme === 'light'
              ? 'bg-white border-[#E6DCD3] divide-[#F0E8E0]'
              : 'bg-[#1E1510] border-[#3E2B20] divide-[#2C1F18]'
          }`}
        >
          {suggestions.map((s, idx) => (
            <li key={`${s.lat}-${s.lng}-${idx}`}>
              <button
                type="button"
                onClick={() => handleSelectCandidate(s)}
                className={`w-full px-3.5 py-2.5 text-left text-xs flex items-start gap-2 transition-colors ${
                  theme === 'light'
                    ? 'text-[#18110D] hover:bg-[#FAF6F2]'
                    : 'text-[#F9F4EF] hover:bg-[#2B1E17]'
                }`}
              >
                <MapPin className="w-3.5 h-3.5 text-[#F26522] shrink-0 mt-0.5" />
                <span className="line-clamp-2">{s.formattedAddress}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

const InteractiveTileMapCanvas: React.FC<{
  selectedCoords: { lat: number; lng: number };
  hasPickedPin: boolean;
  currentGpsLocation: GpsCoordinatePoint | null;
  panTrigger: number;
  heightClass: string;
  isLight: boolean;
  onPinCommit: (lat: number, lng: number) => void;
}> = ({
  selectedCoords,
  hasPickedPin,
  currentGpsLocation,
  panTrigger,
  heightClass,
  isLight,
  onPinCommit,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [viewportSize, setViewportSize] = useState({ width: 480, height: 220 });
  const [zoom, setZoom] = useState<number>(hasPickedPin ? 16 : 12);
  const [viewCenter, setViewCenter] = useState<{ lat: number; lng: number }>(
    selectedCoords
  );
  const [draggingPinCoords, setDraggingPinCoords] = useState<{
    lat: number;
    lng: number;
  } | null>(null);

  const panDragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    startLat: number;
    startLng: number;
    moved: boolean;
  } | null>(null);

  const pinDragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    startLat: number;
    startLng: number;
    moved: boolean;
  } | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const measure = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setViewportSize({ width: rect.width, height: rect.height });
      }
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (panTrigger === 0 || pinDragRef.current || panDragRef.current) return;
    setViewCenter({ lat: selectedCoords.lat, lng: selectedCoords.lng });
    setZoom((prev) => (prev < 15 ? 16 : prev));
  }, [panTrigger, selectedCoords.lat, selectedCoords.lng]);

  const activePinCoords = draggingPinCoords || selectedCoords;
  const centerWorld = latLngToWorldPx(viewCenter.lat, viewCenter.lng, zoom);
  const topLeftWorldX = centerWorld.x - viewportSize.width / 2;
  const topLeftWorldY = centerWorld.y - viewportSize.height / 2;

  const numTiles = Math.pow(2, zoom);
  const minTileX = Math.floor(topLeftWorldX / TILE_SIZE);
  const maxTileX = Math.floor((topLeftWorldX + viewportSize.width) / TILE_SIZE);
  const minTileY = Math.floor(topLeftWorldY / TILE_SIZE);
  const maxTileY = Math.floor((topLeftWorldY + viewportSize.height) / TILE_SIZE);

  const tiles: { key: string; url: string; left: number; top: number }[] = [];
  for (let ty = minTileY; ty <= maxTileY; ty++) {
    if (ty < 0 || ty >= numTiles) continue;
    for (let tx = minTileX; tx <= maxTileX; tx++) {
      const wrappedTx = ((tx % numTiles) + numTiles) % numTiles;
      tiles.push({
        key: `${zoom}-${tx}-${ty}`,
        url: `https://tile.openstreetmap.org/${zoom}/${wrappedTx}/${ty}.png`,
        left: tx * TILE_SIZE - topLeftWorldX,
        top: ty * TILE_SIZE - topLeftWorldY,
      });
    }
  }

  const projectLatLng = (lat: number, lng: number) => {
    const wp = latLngToWorldPx(lat, lng, zoom);
    return {
      left: wp.x - topLeftWorldX,
      top: wp.y - topLeftWorldY,
    };
  };

  const restaurantScreenPos = projectLatLng(
    RESTAURANT_ORIGIN_COORDINATES.lat,
    RESTAURANT_ORIGIN_COORDINATES.lng
  );

  const gpsScreenPos =
    currentGpsLocation &&
    isValidGpsCoordinates(currentGpsLocation.lat, currentGpsLocation.lng)
      ? projectLatLng(currentGpsLocation.lat, currentGpsLocation.lng)
      : null;

  const pinScreenPos = hasPickedPin
    ? projectLatLng(activePinCoords.lat, activePinCoords.lng)
    : null;

  const handleSurfacePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || pinDragRef.current) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    panDragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      startLat: viewCenter.lat,
      startLng: viewCenter.lng,
      moved: false,
    };
  };

  const handleSurfacePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = panDragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    if (!drag.moved && Math.hypot(dx, dy) > 4) {
      drag.moved = true;
    }
    if (drag.moved) {
      const nextCenter = offsetLatLngByScreenDelta(
        drag.startLat,
        drag.startLng,
        -dx,
        -dy,
        zoom
      );
      setViewCenter(nextCenter);
    }
  };

  const handleSurfacePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = panDragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    panDragRef.current = null;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore if already released
    }
    if (!drag.moved && containerRef.current) {
      const rect = containerRef.current.getBoundingClientRect();
      const liveCenterWorld = latLngToWorldPx(viewCenter.lat, viewCenter.lng, zoom);
      const liveTopLeftX = liveCenterWorld.x - rect.width / 2;
      const liveTopLeftY = liveCenterWorld.y - rect.height / 2;
      const clickPxX = liveTopLeftX + (e.clientX - rect.left);
      const clickPxY = liveTopLeftY + (e.clientY - rect.top);
      const picked = worldPxToLatLng(clickPxX, clickPxY, zoom);
      onPinCommit(picked.lat, picked.lng);
    }
  };

  const handlePinPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    pinDragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      startLat: selectedCoords.lat,
      startLng: selectedCoords.lng,
      moved: false,
    };
  };

  const handlePinPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = pinDragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    e.stopPropagation();
    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    if (!drag.moved && Math.hypot(dx, dy) > 2) {
      drag.moved = true;
    }
    const nextCoords = offsetLatLngByScreenDelta(
      drag.startLat,
      drag.startLng,
      dx,
      dy,
      zoom
    );
    setDraggingPinCoords(nextCoords);
  };

  const handlePinPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = pinDragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    e.stopPropagation();
    pinDragRef.current = null;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    const finalCoords = offsetLatLngByScreenDelta(
      drag.startLat,
      drag.startLng,
      dx,
      dy,
      zoom
    );
    setDraggingPinCoords(null);
    if (drag.moved) {
      onPinCommit(finalCoords.lat, finalCoords.lng);
    }
  };

  return (
    <div
      ref={containerRef}
      data-testid="interactive-osm-map"
      onPointerDown={handleSurfacePointerDown}
      onPointerMove={handleSurfacePointerMove}
      onPointerUp={handleSurfacePointerUp}
      onPointerCancel={() => {
        panDragRef.current = null;
      }}
      className={`w-full ${heightClass} rounded-xl overflow-hidden border relative touch-none select-none cursor-crosshair ${
        isLight
          ? 'border-[#E6DCD3] bg-[#EAE4DC]'
          : 'border-[#38271E] bg-[#1E1A17]'
      }`}
    >
      {/* Subtle coordinate grid backdrop underneath tiles */}
      <div
        className="pointer-events-none absolute inset-0 opacity-20"
        style={{
          backgroundImage:
            'linear-gradient(to right, rgba(120,100,80,0.25) 1px, transparent 1px), linear-gradient(to bottom, rgba(120,100,80,0.25) 1px, transparent 1px)',
          backgroundSize: '32px 32px',
        }}
      />

      {/* OpenStreetMap Slippy Tiles */}
      {tiles.map((tile) => (
        <img
          key={tile.key}
          src={tile.url}
          alt=""
          draggable={false}
          loading="eager"
          onError={(e) => {
            e.currentTarget.style.opacity = '0';
          }}
          style={{
            position: 'absolute',
            left: `${tile.left}px`,
            top: `${tile.top}px`,
            width: `${TILE_SIZE}px`,
            height: `${TILE_SIZE}px`,
          }}
          className="pointer-events-none max-w-none"
        />
      ))}

      {!hasPickedPin && (
        <div className="pointer-events-none absolute top-2 left-2 right-12 z-20 flex justify-center">
          <span
            className={`px-2.5 py-1 rounded-full border text-[11px] font-semibold shadow-md ${
              isLight
                ? 'bg-white/95 border-[#E6DCD3] text-[#18110D]'
                : 'bg-[#140E0B]/90 border-[#F26522]/50 text-[#F9F4EF]'
            }`}
          >
            Tap anywhere on map to place delivery pin
          </span>
        </div>
      )}

      {/* Fixed Restaurant Kitchen Origin Marker (Amber Store Pin - Admin Location) */}
      {restaurantScreenPos && (
        <div
          data-testid="map-restaurant-kitchen-pin"
          title="Fusion Restaurant (Kitchen Location / एडमिन की दुकान)"
          style={{
            left: `${restaurantScreenPos.left}px`,
            top: `${restaurantScreenPos.top}px`,
          }}
          className="pointer-events-none absolute -translate-x-1/2 -translate-y-full z-15 flex flex-col items-center"
        >
          <span className="px-1.5 py-0.5 rounded bg-[#18110D]/90 text-amber-300 border border-amber-500/50 text-[9px] font-extrabold whitespace-nowrap shadow-md mb-0.5 flex items-center gap-1">
            <Store className="w-2.5 h-2.5 text-amber-400" />
            <span>Kitchen (Kuchaikote)</span>
          </span>
          <div className="w-6 h-6 rounded-full bg-amber-500 border-2 border-white shadow-lg flex items-center justify-center text-[#18110D]">
            <Store className="w-3.5 h-3.5" />
          </div>
          <div className="w-1.5 h-2 bg-amber-500 -mt-0.5" />
        </div>
      )}

      {/* Blue Pulsing Current GPS Location Dot */}
      {gpsScreenPos && (
        <div
          data-testid="map-gps-blue-dot"
          title="Your Current GPS Location"
          style={{
            left: `${gpsScreenPos.left}px`,
            top: `${gpsScreenPos.top}px`,
          }}
          className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 z-10 flex items-center justify-center"
        >
          <span className="absolute w-7 h-7 rounded-full bg-sky-500/35 animate-ping" />
          <span className="relative w-3.5 h-3.5 rounded-full bg-sky-500 border-2 border-white shadow-md" />
        </div>
      )}

      {/* Draggable Orange Delivery Pin Marker */}
      {pinScreenPos && (
        <div
          role="slider"
          aria-label="Drag to adjust delivery pin location"
          aria-valuetext={`${activePinCoords.lat.toFixed(5)}, ${activePinCoords.lng.toFixed(5)}`}
          data-testid="map-delivery-pin"
          onPointerDown={handlePinPointerDown}
          onPointerMove={handlePinPointerMove}
          onPointerUp={handlePinPointerUp}
          onPointerCancel={() => {
            pinDragRef.current = null;
            setDraggingPinCoords(null);
          }}
          style={{
            left: `${pinScreenPos.left}px`,
            top: `${pinScreenPos.top}px`,
          }}
          className="absolute -translate-x-1/2 -translate-y-full z-20 cursor-grab active:cursor-grabbing touch-none drop-shadow-[0_4px_10px_rgba(0,0,0,0.45)]"
        >
          <svg
            width="34"
            height="42"
            viewBox="0 0 34 42"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
            aria-hidden="true"
          >
            <path
              d="M17 1C8.716 1 2 7.716 2 16c0 10.65 13.06 23.43 14.37 24.68a.92.92 0 0 0 1.26 0C18.94 39.43 32 26.65 32 16 32 7.716 25.284 1 17 1Z"
              fill="#F26522"
              stroke="#FFFFFF"
              strokeWidth="2.5"
            />
            <circle cx="17" cy="16" r="5.5" fill="#FFFFFF" />
          </svg>
        </div>
      )}

      {/* Zoom & Recenter Floating Controls */}
      <div
        onPointerDown={(e) => e.stopPropagation()}
        onPointerUp={(e) => e.stopPropagation()}
        className="absolute top-2.5 right-2.5 z-30 flex flex-col gap-1.5"
      >
        <button
          type="button"
          data-testid="map-zoom-in-btn"
          aria-label="Zoom in map"
          onClick={() => setZoom((z) => Math.min(18, z + 1))}
          className="w-8 h-8 rounded-lg bg-white/95 hover:bg-white text-[#18110D] border border-[#DFD3C8] shadow flex items-center justify-center transition-colors"
        >
          <Plus className="w-4 h-4" />
        </button>
        <button
          type="button"
          data-testid="map-zoom-out-btn"
          aria-label="Zoom out map"
          onClick={() => setZoom((z) => Math.max(5, z - 1))}
          className="w-8 h-8 rounded-lg bg-white/95 hover:bg-white text-[#18110D] border border-[#DFD3C8] shadow flex items-center justify-center transition-colors"
        >
          <Minus className="w-4 h-4" />
        </button>
        {hasPickedPin && (
          <button
            type="button"
            data-testid="map-recenter-pin-btn"
            aria-label="Center map on delivery pin"
            onClick={() => {
              setViewCenter({ lat: selectedCoords.lat, lng: selectedCoords.lng });
              setZoom((z) => Math.max(15, z));
            }}
            className="w-8 h-8 rounded-lg bg-white/95 hover:bg-white text-[#F26522] border border-[#DFD3C8] shadow flex items-center justify-center transition-colors"
          >
            <Crosshair className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Attribution */}
      <div className="pointer-events-none absolute bottom-1 right-1.5 z-20 px-1.5 py-0.5 rounded bg-white/85 text-[9px] font-medium text-[#3B2A1F]">
        © OpenStreetMap
      </div>
    </div>
  );
};

const CameraPanHelper: React.FC<{
  coords: { lat: number; lng: number };
  trigger: number;
}> = ({ coords, trigger }) => {
  const map = useMap();
  useEffect(() => {
    if (!map || trigger === 0) return;
    map.panTo(coords);
    const z = map.getZoom();
    if (typeof z === 'number' && z < 15) {
      map.setZoom(16);
    }
  }, [map, coords.lat, coords.lng, trigger]);
  return null;
};

const InnerPlacesSearch: React.FC<{
  onPlaceSelected: (loc: PickedGoogleLocation) => void;
  onLinkStatus?: (msg: string, isError?: boolean) => void;
  theme?: 'dark' | 'light';
}> = ({ onPlaceSelected, onLinkStatus, theme = 'dark' }) => {
  const placesLib = useMapsLibrary('places') as any;
  const sessionTokenRef = useRef<unknown>(null);
  const [query, setQuery] = useState('');
  const [suggestions, setSuggestions] = useState<PlaceSuggestionItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [resolvingLink, setResolvingLink] = useState(false);
  const suppressNextSearchRef = useRef(false);

  const isLink = isGoogleMapsLinkOrCoords(query);

  useEffect(() => {
    if (suppressNextSearchRef.current) {
      suppressNextSearchRef.current = false;
      setSuggestions([]);
      return;
    }
    if (!placesLib || isLink || query.trim().length < 3) {
      setSuggestions([]);
      return;
    }

    const timer = window.setTimeout(async () => {
      try {
        const { AutocompleteSessionToken, AutocompleteSuggestion } = placesLib;
        if (!sessionTokenRef.current) {
          sessionTokenRef.current = new AutocompleteSessionToken();
        }
        setLoading(true);
        const response =
          await AutocompleteSuggestion.fetchAutocompleteSuggestions({
            input: query.trim(),
            sessionToken: sessionTokenRef.current,
            region: 'in',
          });
        setSuggestions(response.suggestions || []);
      } catch (err) {
        const msg = String(err);
        if (
          msg.includes('OVER_QUERY_LIMIT') ||
          msg.includes('RESOURCE_EXHAUSTED') ||
          msg.includes('Quota')
        ) {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        }
        setSuggestions([]);
      } finally {
        setLoading(false);
      }
    }, 260);

    return () => window.clearTimeout(timer);
  }, [placesLib, query, isLink]);

  const handleResolveLink = async () => {
    if (!query.trim()) return;
    setResolvingLink(true);
    onLinkStatus?.('Reading exact location from Google Maps link...', false);
    const resolved = await resolveGoogleMapsLink(query.trim());
    setResolvingLink(false);
    if (resolved.ok) {
      suppressNextSearchRef.current = true;
      setSuggestions([]);
      setQuery(resolved.formattedAddress);
      onPlaceSelected({
        lat: resolved.lat,
        lng: resolved.lng,
        formattedAddress: resolved.formattedAddress,
        streetLocality: resolved.streetLocality,
        city: resolved.city,
        pinCode: resolved.pinCode,
      });
      onLinkStatus?.(`Google Maps pin locked: ${resolved.formattedAddress}`, false);
    } else {
      onLinkStatus?.(
        resolved.errorMessage || 'Could not resolve that Google Maps link.',
        true
      );
    }
  };

  const handleSelectSuggestion = async (suggestion: PlaceSuggestionItem) => {
    if (!suggestion.placePrediction) return;
    try {
      const place = suggestion.placePrediction.toPlace();
      await place.fetchFields({
        fields: [
          'displayName',
          'formattedAddress',
          'location',
          'addressComponents',
        ],
      });
      const lat = place.location?.lat();
      const lng = place.location?.lng();
      if (typeof lat !== 'number' || typeof lng !== 'number') return;

      const formatted =
        place.formattedAddress ||
        suggestion.placePrediction.text?.text ||
        query;
      const comps: PlaceAddressComponent[] = place.addressComponents || [];
      const findPart = (type: string) =>
        comps.find((c) => c.types.includes(type))?.longText || '';

      const city =
        findPart('locality') || findPart('administrative_area_level_2') || '';
      const pinCode = findPart('postal_code') || '';
      const streetLocality =
        findPart('sublocality_level_1') ||
        findPart('neighborhood') ||
        findPart('route') ||
        formatted;

      sessionTokenRef.current = null;
      suppressNextSearchRef.current = true;
      setSuggestions([]);
      setQuery(formatted);

      onPlaceSelected({
        lat,
        lng,
        formattedAddress: formatted,
        streetLocality,
        city,
        pinCode,
      });
      onLinkStatus?.(`Pinned on Google Maps: ${formatted}`, false);
    } catch {
      onLinkStatus?.('Could not fetch place details. Please tap on the map.', true);
    }
  };

  return (
    <div className="relative">
      <div className="flex items-center gap-2">
        <div className="relative flex-1 flex items-center">
          {isLink ? (
            <Link2 className="w-4 h-4 text-emerald-400 absolute left-3 pointer-events-none" />
          ) : (
            <Search className="w-4 h-4 text-[#F26522] absolute left-3 pointer-events-none" />
          )}
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && isLink) {
                e.preventDefault();
                void handleResolveLink();
              }
            }}
            placeholder="Search place on Google Maps or paste Google Maps link..."
            className={`w-full pl-9 pr-3 py-2 rounded-xl border text-xs focus:outline-none focus:border-[#F26522] ${
              theme === 'light'
                ? 'bg-white border-[#DFD3C8] text-[#18110D] placeholder-[#8A7566]'
                : 'bg-[#140E0B] border-[#3B2A1F] text-white placeholder-[#8A7566]'
            }`}
          />
          {loading && !isLink && (
            <Loader2 className="w-3.5 h-3.5 text-[#F26522] animate-spin absolute right-3" />
          )}
        </div>

        {isLink && (
          <button
            type="button"
            disabled={resolvingLink}
            onClick={() => void handleResolveLink()}
            className="px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold shrink-0 inline-flex items-center gap-1"
          >
            {resolvingLink ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <CheckCircle2 className="w-3.5 h-3.5" />
            )}
            <span>Use Link</span>
          </button>
        )}
      </div>

      {suggestions.length > 0 && (
        <ul
          className={`absolute left-0 right-0 top-full mt-1 z-40 rounded-xl border shadow-xl divide-y max-h-48 overflow-y-auto ${
            theme === 'light'
              ? 'bg-white border-[#E6DCD3] divide-[#F0E8E0]'
              : 'bg-[#1E1510] border-[#3E2B20] divide-[#2C1F18]'
          }`}
        >
          {suggestions.map((s, idx) => (
            <li key={idx}>
              <button
                type="button"
                onClick={() => void handleSelectSuggestion(s)}
                className={`w-full px-3.5 py-2.5 text-left text-xs flex items-start gap-2 transition-colors ${
                  theme === 'light'
                    ? 'text-[#18110D] hover:bg-[#FAF6F2]'
                    : 'text-[#F9F4EF] hover:bg-[#2B1E17]'
                }`}
              >
                <MapPin className="w-3.5 h-3.5 text-[#F26522] shrink-0 mt-0.5" />
                <span className="line-clamp-2">
                  {s.placePrediction?.text?.text}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

export const GoogleMapLocationPicker: React.FC<GoogleMapLocationPickerProps> = ({
  mapsApiKey,
  lat,
  lng,
  currentGpsLocation = null,
  onCurrentGpsDetected,
  onLocationPicked,
  title = 'Interactive Delivery Location Map',
  heightClass = 'h-52',
  defaultCenter = DEFAULT_REGION_CENTER,
  showConfirmButton = false,
  isConfirmed = false,
  onConfirmLocation,
  showDistanceInfo = true,
  theme = 'dark',
  englishOnly = false,
}) => {
  const isLight = theme === 'light';
  const hasInitialCoords = isValidGpsCoordinates(lat, lng);

  // Separate states: customerSelectedDeliveryLocation (orange pin) vs customerCurrentGPSLocation (blue GPS dot)
  const [customerSelectedDeliveryLocation, setCustomerSelectedDeliveryLocation] =
    useState<{ lat: number; lng: number }>(
      hasInitialCoords ? { lat: Number(lat), lng: Number(lng) } : defaultCenter
    );
  const [customerCurrentGPSLocation, setCustomerCurrentGPSLocation] =
    useState<GpsCoordinatePoint | null>(currentGpsLocation);
  const [hasPickedPin, setHasPickedPin] = useState<boolean>(hasInitialCoords);
  const [pickedMeta, setPickedMeta] = useState<PickedGoogleLocation | null>(
    hasInitialCoords
      ? {
          lat: Number(lat),
          lng: Number(lng),
          formattedAddress: '',
        }
      : null
  );
  const [panTrigger, setPanTrigger] = useState(0);
  const lastEmittedManualCoordsRef = useRef<{ lat: number; lng: number } | null>(
    null
  );
  const [detecting, setDetecting] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [statusIsError, setStatusIsError] = useState(false);
  const [iframeBlockedGps, setIframeBlockedGps] = useState(false);
  const [googleMapsAuthFailed, setGoogleMapsAuthFailed] = useState(false);
  const [liveDistance, setLiveDistance] = useState<{
    distanceKm: number | null;
    requiredOrderAmount: number;
    distanceSource: string | null;
    loading: boolean;
  }>({
    distanceKm: null,
    requiredOrderAmount: 80,
    distanceSource: null,
    loading: false,
  });

  useEffect(() => {
    if (typeof window === 'undefined' || !mapsApiKey) return;
    const onQuotaError = () => setGoogleMapsAuthFailed(true);
    const win = window as Window & { gm_authFailure?: () => void };
    const prevAuthFailure = win.gm_authFailure;
    win.gm_authFailure = () => {
      setGoogleMapsAuthFailed(true);
      prevAuthFailure?.();
    };
    window.addEventListener('gmp-quota-exceeded', onQuotaError);
    return () => {
      window.removeEventListener('gmp-quota-exceeded', onQuotaError);
      win.gm_authFailure = prevAuthFailure;
    };
  }, [mapsApiKey]);

  useEffect(() => {
    if (isValidGpsCoordinates(lat, lng)) {
      const nextLat = Number(lat);
      const nextLng = Number(lng);
      const lastManual = lastEmittedManualCoordsRef.current;
      const isEchoedManualPin =
        lastManual !== null &&
        Math.abs(lastManual.lat - nextLat) < 1e-6 &&
        Math.abs(lastManual.lng - nextLng) < 1e-6;
      setCustomerSelectedDeliveryLocation({ lat: nextLat, lng: nextLng });
      setHasPickedPin(true);
      setPickedMeta((prev) => ({
        ...(prev || { formattedAddress: '' }),
        lat: nextLat,
        lng: nextLng,
      }));
      if (!isEchoedManualPin) {
        setPanTrigger((n) => n + 1);
      }
    } else if (lat === null && lng === null) {
      lastEmittedManualCoordsRef.current = null;
      setHasPickedPin(false);
      setPickedMeta(null);
      setLiveDistance({
        distanceKm: null,
        requiredOrderAmount: 80,
        distanceSource: null,
        loading: false,
      });
    }
  }, [lat, lng]);

  useEffect(() => {
    if (
      currentGpsLocation &&
      isValidGpsCoordinates(currentGpsLocation.lat, currentGpsLocation.lng)
    ) {
      setCustomerCurrentGPSLocation(currentGpsLocation);
    } else if (currentGpsLocation === null) {
      setCustomerCurrentGPSLocation(null);
    }
  }, [currentGpsLocation]);

  // Automatically calculate live road distance ONLY after a valid customer location is selected
  useEffect(() => {
    if (!showDistanceInfo || !hasPickedPin) return;
    const controller = new AbortController();
    setLiveDistance((prev) => ({ ...prev, loading: true }));
    const timer = window.setTimeout(async () => {
      try {
        const res = await fetch('/api/delivery/check', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            lat: customerSelectedDeliveryLocation.lat,
            lng: customerSelectedDeliveryLocation.lng,
            subtotal: 80,
          }),
          signal: controller.signal,
        });
        if (!res.ok) throw new Error('Distance check failed');
        const data = await res.json();
        setLiveDistance({
          distanceKm:
            typeof data?.distanceKm === 'number' ? data.distanceKm : null,
          requiredOrderAmount: Number(data?.requiredOrderAmount || 80),
          distanceSource: data?.distanceSource || null,
          loading: false,
        });
      } catch (err) {
        if ((err as Error)?.name === 'AbortError') return;
        setLiveDistance((prev) => ({ ...prev, loading: false }));
      }
    }, 150);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [
    showDistanceInfo,
    hasPickedPin,
    customerSelectedDeliveryLocation.lat,
    customerSelectedDeliveryLocation.lng,
  ]);

  const handlePinChosen = async (
    nextLat: number,
    nextLng: number,
    pan = false
  ) => {
    lastEmittedManualCoordsRef.current = pan
      ? null
      : { lat: nextLat, lng: nextLng };
    setCustomerSelectedDeliveryLocation({ lat: nextLat, lng: nextLng });
    setHasPickedPin(true);
    if (pan) setPanTrigger((n) => n + 1);
    setStatusIsError(false);
    setStatusMsg('Fetching exact Google Maps address for selected pin...');
    const resolved = await reverseGeocodeCoords(nextLat, nextLng);
    const nextLoc: PickedGoogleLocation = {
      lat: nextLat,
      lng: nextLng,
      formattedAddress: resolved.formattedAddress,
      streetLocality: resolved.streetLocality,
      city: resolved.city,
      pinCode: resolved.pinCode,
    };
    setPickedMeta(nextLoc);
    setStatusMsg(`Selected Delivery Location: ${resolved.formattedAddress}`);
    onLocationPicked(nextLoc);
  };

  const handleExactGps = async () => {
    setDetecting(true);
    setStatusIsError(false);
    setIframeBlockedGps(false);
    setStatusMsg(
      englishOnly
        ? 'Requesting your device GPS location...'
        : 'आपकी करंट GPS लोकेशन खोजी जा रही है / Requesting your device GPS location...'
    );
    const res = await detectDeliveryLocation({
      onProgress: (m) => setStatusMsg(m),
    });
    setDetecting(false);
    if (res.ok && isValidGpsCoordinates(res.lat, res.lng)) {
      const poorAccuracy =
        typeof res.accuracyMeters === 'number' && res.accuracyMeters > 100;
      const gpsPoint: GpsCoordinatePoint = {
        lat: res.lat,
        lng: res.lng,
        accuracyMeters: res.accuracyMeters,
        address: res.formattedAddress,
      };
      const nextLoc: PickedGoogleLocation = {
        lat: res.lat,
        lng: res.lng,
        formattedAddress: res.formattedAddress,
        streetLocality: res.streetLocality,
        city: res.city,
        pinCode: res.pinCode,
      };
      setCustomerCurrentGPSLocation(gpsPoint);
      onCurrentGpsDetected?.(gpsPoint);
      setCustomerSelectedDeliveryLocation({ lat: res.lat, lng: res.lng });
      setHasPickedPin(true);
      setPickedMeta(nextLoc);
      setPanTrigger((n) => n + 1);
      setStatusIsError(res.isApproximate || poorAccuracy);
      setStatusMsg(
        poorAccuracy
          ? `Your Current Location (±${Math.round(
              res.accuracyMeters!
            )}m): ${res.formattedAddress}. Drag the orange marker to your exact door if needed, then tap "Confirm Location".`
          : `Your Current Location: ${res.formattedAddress}`
      );
      onLocationPicked(nextLoc);
    } else {
      // NEVER fall back to Admin coordinates on GPS failure!
      setCustomerCurrentGPSLocation(null);
      onCurrentGpsDetected?.(null);
      setIframeBlockedGps(Boolean(res.permissionBlockedByIframe));
      setStatusIsError(true);
      setStatusMsg(
        res.errorMessage ||
          'GPS permission denied or unavailable. Please search your area above or tap your delivery spot on the map.'
      );
    }
  };

  const handleConfirmPin = () => {
    if (!onConfirmLocation || !hasPickedPin) return;
    const loc: PickedGoogleLocation = pickedMeta
      ? {
          ...pickedMeta,
          lat: customerSelectedDeliveryLocation.lat,
          lng: customerSelectedDeliveryLocation.lng,
        }
      : {
          lat: customerSelectedDeliveryLocation.lat,
          lng: customerSelectedDeliveryLocation.lng,
          formattedAddress: `${customerSelectedDeliveryLocation.lat.toFixed(
            5
          )}, ${customerSelectedDeliveryLocation.lng.toFixed(5)}`,
        };
    onConfirmLocation(loc);
  };

  const useInteractiveTileFallback = !mapsApiKey || googleMapsAuthFailed;

  return (
    <div
      className={`rounded-2xl border p-3 space-y-2.5 ${
        isLight
          ? 'bg-white border-[#E6DCD3]'
          : 'bg-[#1A120E] border-[#3B2A1F]'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span
          className={`text-xs font-bold flex items-center gap-1.5 ${
            isLight ? 'text-[#18110D]' : 'text-[11px] uppercase tracking-wider text-[#F26522]'
          }`}
        >
          <MapPin className="w-3.5 h-3.5 text-[#F26522]" />
          <span>{title}</span>
        </span>
        <button
          type="button"
          data-testid="map-use-current-location-btn"
          onClick={() => void handleExactGps()}
          disabled={detecting}
          className="px-3 py-1.5 rounded-lg bg-[#F26522] hover:bg-[#E04F16] text-white text-[11px] font-bold inline-flex items-center gap-1.5 disabled:opacity-75 transition-colors"
        >
          <Navigation className={`w-3 h-3 ${detecting ? 'animate-spin' : ''}`} />
          <span>
            {detecting
              ? 'Locating GPS...'
              : englishOnly
              ? 'Use My Current Location'
              : 'Use My Current Location · मेरी वर्तमान लोकेशन चुनें'}
          </span>
        </button>
      </div>

      {/* DUAL LOCATION CLARITY CARD (Distinctly separates Admin/Restaurant Kitchen vs Customer Delivery Destination) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
        <div
          className={`p-2.5 rounded-xl border ${
            isLight
              ? 'bg-amber-50/90 border-amber-300/80 text-[#18110D]'
              : 'bg-amber-500/10 border-amber-500/30 text-[#F9F4EF]'
          }`}
        >
          <div className="flex items-center gap-1.5 font-extrabold text-amber-700 dark:text-amber-400">
            <Store className="w-3.5 h-3.5 text-amber-600 shrink-0" />
            <span>रेस्टोरेंट की लोकेशन / Store Location (एडमिन)</span>
          </div>
          <p className="text-[11px] mt-1 leading-snug font-semibold text-[#5A3816] dark:text-[#E6D5C3]">
            {RESTAURANT_ORIGIN_COORDINATES.address}
          </p>
          <span className="text-[10px] text-amber-700 dark:text-amber-300 font-bold block mt-0.5">
            ✓ खाना इसी किचन से तैयार होकर निकलेगा
          </span>
        </div>

        <div
          className={`p-2.5 rounded-xl border ${
            isLight
              ? 'bg-emerald-50/90 border-emerald-300/80 text-[#18110D]'
              : 'bg-emerald-500/10 border-emerald-500/30 text-[#F9F4EF]'
          }`}
        >
          <div className="flex items-center gap-1.5 font-extrabold text-emerald-700 dark:text-emerald-400">
            <MapPin className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
            <span>आपकी डिलीवरी लोकेशन / Your Delivery Location</span>
          </div>
          <p className="text-[11px] mt-1 leading-snug font-bold text-emerald-950 dark:text-white">
            {pickedMeta?.formattedAddress ||
              (hasPickedPin
                ? `GPS (${customerSelectedDeliveryLocation.lat.toFixed(5)}, ${customerSelectedDeliveryLocation.lng.toFixed(5)})`
                : 'मैप पर चुनें या "Use My Current Location" दबाएं')}
          </p>
          {liveDistance.distanceKm !== null ? (
            <span className="text-[10px] text-emerald-700 dark:text-emerald-300 font-bold block mt-0.5">
              रेस्टोरेंट से दूरी: {formatDistanceKm(liveDistance.distanceKm)}
            </span>
          ) : (
            <span className="text-[10px] text-[#7D6859] block mt-0.5">
              सटीक दूरी के लिए मैप पर अपनी लोकेशन सेट करें
            </span>
          )}
        </div>
      </div>

      {useInteractiveTileFallback ? (
        <div className="space-y-2.5">
          <FallbackPlacesSearch
            theme={theme}
            onPlaceSelected={(loc) => {
              setCustomerSelectedDeliveryLocation({ lat: loc.lat, lng: loc.lng });
              setHasPickedPin(true);
              setPickedMeta(loc);
              setPanTrigger((n) => n + 1);
              onLocationPicked(loc);
            }}
            onLinkStatus={(msg, isErr) => {
              setStatusIsError(Boolean(isErr));
              setStatusMsg(msg);
            }}
          />

          <InteractiveTileMapCanvas
            selectedCoords={customerSelectedDeliveryLocation}
            hasPickedPin={hasPickedPin}
            currentGpsLocation={customerCurrentGPSLocation}
            panTrigger={panTrigger}
            heightClass={heightClass}
            isLight={isLight}
            onPinCommit={(nextLat, nextLng) => {
              void handlePinChosen(nextLat, nextLng, false);
            }}
          />
        </div>
      ) : (
        <APIProvider apiKey={mapsApiKey} region="IN" language="en">
          <InnerPlacesSearch
            theme={theme}
            onPlaceSelected={(loc) => {
              setCustomerSelectedDeliveryLocation({ lat: loc.lat, lng: loc.lng });
              setHasPickedPin(true);
              setPickedMeta(loc);
              setPanTrigger((n) => n + 1);
              onLocationPicked(loc);
            }}
            onLinkStatus={(msg, isErr) => {
              setStatusIsError(Boolean(isErr));
              setStatusMsg(msg);
            }}
          />

          <div
            className={`w-full ${heightClass} rounded-xl overflow-hidden border relative ${
              isLight
                ? 'border-[#E6DCD3] bg-[#FAF6F2]'
                : 'border-[#38271E] bg-[#120C09]'
            }`}
          >
            {!hasPickedPin && (
              <div className="pointer-events-none absolute top-2 left-2 right-2 z-10 flex justify-center">
                <span
                  className={`px-2.5 py-1 rounded-full border text-[11px] font-semibold shadow-md ${
                    isLight
                      ? 'bg-white/95 border-[#E6DCD3] text-[#18110D]'
                      : 'bg-[#140E0B]/90 border-[#F26522]/50 text-[#F9F4EF]'
                  }`}
                >
                  Tap "Use My Current Location" or tap on map to place your delivery pin
                </span>
              </div>
            )}
            <GoogleMap
              mapId="DEMO_MAP_ID"
              defaultZoom={hasInitialCoords ? 16 : 11}
              defaultCenter={customerSelectedDeliveryLocation}
              gestureHandling="greedy"
              disableDefaultUI={false}
              streetViewControl={false}
              mapTypeControl={false}
              internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
              onClick={(ev) => {
                const ll = ev.detail?.latLng;
                if (ll) {
                  void handlePinChosen(ll.lat, ll.lng, false);
                }
              }}
            >
              <CameraPanHelper
                coords={customerSelectedDeliveryLocation}
                trigger={panTrigger}
              />
              {/* Restaurant Kitchen Origin Marker (Admin Location - Always clearly labeled) */}
              <AdvancedMarker
                position={{
                  lat: RESTAURANT_ORIGIN_COORDINATES.lat,
                  lng: RESTAURANT_ORIGIN_COORDINATES.lng,
                }}
                title="Fusion Restaurant (Kitchen / Admin Location) — H85J+MF6, Kuchaikote, Bihar"
              >
                <div className="flex flex-col items-center pointer-events-none drop-shadow-md">
                  <span className="px-1.5 py-0.5 rounded bg-[#18110D]/95 text-amber-300 border border-amber-500/50 text-[9px] font-extrabold whitespace-nowrap shadow-md mb-0.5 flex items-center gap-1">
                    <Store className="w-2.5 h-2.5 text-amber-400" />
                    <span>Kitchen / Store</span>
                  </span>
                  <Pin background="#F59E0B" borderColor="#FFFFFF" glyphColor="#18110D" />
                </div>
              </AdvancedMarker>
              {/* Customer Current GPS Location Marker (Blue Pulsing Dot — strictly separate from Restaurant Origin & Delivery Pin) */}
              {customerCurrentGPSLocation &&
                isValidGpsCoordinates(
                  customerCurrentGPSLocation.lat,
                  customerCurrentGPSLocation.lng
                ) && (
                  <AdvancedMarker
                    position={{
                      lat: customerCurrentGPSLocation.lat,
                      lng: customerCurrentGPSLocation.lng,
                    }}
                    title="Your Current GPS Location"
                  >
                    <div className="relative flex items-center justify-center">
                      <span className="absolute w-7 h-7 rounded-full bg-sky-500/35 animate-ping" />
                      <span className="relative w-3.5 h-3.5 rounded-full bg-sky-500 border-2 border-white shadow-md" />
                    </div>
                  </AdvancedMarker>
                )}
              {/* Customer Selected Delivery Location Marker (Orange Pin — ONLY shown after actual GPS detection or user selection) */}
              {hasPickedPin && (
                <AdvancedMarker
                  position={customerSelectedDeliveryLocation}
                  draggable={true}
                  title="Drag or tap map to move your delivery destination pin"
                  onDragEnd={(ev) => {
                    const pos = ev.latLng;
                    if (pos) {
                      const nextLat =
                        typeof pos.lat === 'function' ? pos.lat() : Number(pos.lat);
                      const nextLng =
                        typeof pos.lng === 'function' ? pos.lng() : Number(pos.lng);
                      if (Number.isFinite(nextLat) && Number.isFinite(nextLng)) {
                        void handlePinChosen(nextLat, nextLng, false);
                      }
                    }
                  }}
                >
                  <Pin
                    background="#F26522"
                    borderColor="#FFFFFF"
                    glyphColor="#FFFFFF"
                  />
                </AdvancedMarker>
              )}
            </GoogleMap>
          </div>
        </APIProvider>
      )}

      {/* Live Road Distance Readout from Fixed Restaurant Origin (ONLY when customer has selected a location) */}
      {showDistanceInfo && hasPickedPin && (
        <div
          data-testid="map-live-distance-banner"
          className={`rounded-xl border px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs ${
            isLight
              ? 'bg-emerald-50/70 border-emerald-200 text-[#18110D]'
              : 'bg-[#131C16] border-emerald-500/35 text-white'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            <Route
              className={`w-4 h-4 shrink-0 ${
                isLight ? 'text-emerald-700' : 'text-emerald-400'
              }`}
            />
            <div className="min-w-0">
              <p
                className={`font-bold leading-tight ${
                  isLight ? 'text-[#18110D]' : 'text-white'
                }`}
              >
                {liveDistance.loading
                  ? englishOnly
                    ? 'Calculating road distance from Fusion Restaurant...'
                    : 'रेस्टोरेंट से आपकी दूरी निकाली जा रही है...'
                  : liveDistance.distanceKm !== null
                  ? englishOnly
                    ? `Delivery Distance: ${formatDistanceKm(liveDistance.distanceKm)}`
                    : `आपकी चुनी हुई लोकेशन से दूरी: ${formatDistanceKm(liveDistance.distanceKm)}`
                  : englishOnly
                  ? 'Select your location to check delivery distance'
                  : 'दूरी चेक करने के लिए लोकेशन चुनें'}
              </p>
              {!liveDistance.loading && liveDistance.distanceKm !== null && (
                <p
                  className={`text-[10px] ${
                    isLight ? 'text-emerald-800' : 'text-emerald-200/85'
                  }`}
                >
                  Road Distance from Fusion Restaurant:{' '}
                  <strong>{formatDistanceKm(liveDistance.distanceKm)}</strong>
                  {liveDistance.distanceSource
                    ? ` · ${formatDistanceMethodLabel(liveDistance.distanceSource)}`
                    : ''}
                </p>
              )}
            </div>
          </div>
          {!liveDistance.loading && liveDistance.distanceKm !== null && (
            <div className="text-right shrink-0">
              <span
                className={`block text-[10px] ${
                  isLight ? 'text-[#7D6859]' : 'text-[#B5A090]'
                }`}
              >
                Min. Order Required
              </span>
              <strong
                className={`text-sm font-extrabold tabular-nums ${
                  isLight ? 'text-[#F26522]' : 'text-amber-300'
                }`}
              >
                ₹{liveDistance.requiredOrderAmount}
              </strong>
            </div>
          )}
        </div>
      )}

      <div
        className={`flex flex-wrap items-center justify-between gap-2 text-[11px] ${
          isLight ? 'text-[#7D6859]' : 'text-[#A89382]'
        }`}
      >
        <span>
          {englishOnly
            ? 'Tap anywhere on the map or drag the orange pin to adjust your delivery spot.'
            : 'मैप पर टैप करें या ऑरेंज पिन को अपने घर पर ले जाएं (Tap map or drag pin).'}
        </span>
        {hasPickedPin && (
          <span
            className={`font-mono tabular-nums ${
              isLight ? 'text-[#5C493C]' : 'text-[#D6C5B5]'
            }`}
          >
            {customerSelectedDeliveryLocation.lat.toFixed(5)},{' '}
            {customerSelectedDeliveryLocation.lng.toFixed(5)}
          </span>
        )}
      </div>

      {statusMsg && (
        <div
          className={`text-[11px] rounded-lg px-2.5 py-2 border space-y-2 ${
            statusIsError
              ? isLight
                ? 'bg-amber-50 border-amber-200 text-amber-900'
                : 'bg-amber-500/15 border-amber-500/40 text-amber-200'
              : isLight
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-emerald-500/15 border-emerald-500/40 text-emerald-200'
          }`}
        >
          <p>{statusMsg}</p>
          {iframeBlockedGps && typeof window !== 'undefined' && (
            <a
              href={window.location.href}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#F26522] hover:bg-[#E04F16] text-white font-bold text-[11px] transition-colors"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>
                {englishOnly
                  ? 'Open in Full Browser Tab for Live GPS'
                  : 'Open in Full Browser Tab for Live GPS · लाइव GPS के लिए नई टैब में खोलें'}
              </span>
            </a>
          )}
        </div>
      )}

      {showConfirmButton && onConfirmLocation && (
        <button
          type="button"
          data-testid="confirm-map-location-btn"
          disabled={!hasPickedPin}
          onClick={handleConfirmPin}
          className={`w-full py-2.5 px-4 rounded-xl text-xs font-extrabold flex items-center justify-center gap-2 transition-all ${
            isConfirmed
              ? isLight
                ? 'bg-emerald-50 border border-emerald-300 text-emerald-800'
                : 'bg-emerald-600/20 border border-emerald-500/50 text-emerald-200'
              : 'bg-gradient-to-r from-[#F26522] to-[#E04F16] hover:from-[#FF7433] hover:to-[#F26522] text-white shadow-md disabled:opacity-50 disabled:cursor-not-allowed'
          }`}
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>
            {isConfirmed
              ? englishOnly
                ? 'Location Confirmed'
                : 'Location Confirmed · लोकेशन कन्फर्म हो गई'
              : englishOnly
              ? 'Confirm Location'
              : 'Confirm Location · लोकेशन कन्फर्म करें'}
          </span>
        </button>
      )}
    </div>
  );
};
