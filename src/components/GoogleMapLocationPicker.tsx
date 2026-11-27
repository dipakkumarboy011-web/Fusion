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
} from 'lucide-react';
import {
  detectDeliveryLocation,
  isGoogleMapsLinkOrCoords,
  isValidGpsCoordinates,
  resolveGoogleMapsLink,
  reverseGeocodeCoords,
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

  const isLink = isGoogleMapsLinkOrCoords(query);

  useEffect(() => {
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
  const [detecting, setDetecting] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [statusIsError, setStatusIsError] = useState(false);
  const [iframeBlockedGps, setIframeBlockedGps] = useState(false);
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
    if (isValidGpsCoordinates(lat, lng)) {
      const nextLat = Number(lat);
      const nextLng = Number(lng);
      setCustomerSelectedDeliveryLocation({ lat: nextLat, lng: nextLng });
      setHasPickedPin(true);
      setPickedMeta((prev) => ({
        ...(prev || { formattedAddress: '' }),
        lat: nextLat,
        lng: nextLng,
      }));
      setPanTrigger((n) => n + 1);
    } else if (lat === null && lng === null) {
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

  if (!mapsApiKey) {
    return (
      <div
        className={`rounded-xl border p-3 text-xs ${
          isLight
            ? 'bg-[#FAF6F2] border-[#E6DCD3] text-[#5C493C]'
            : 'bg-[#18110D] border-[#33241C] text-[#C8B6A6]'
        }`}
      >
        Interactive map is loading. You can still use GPS, paste a Google Maps Share Link, or enter your address manually.
      </div>
    );
  }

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
