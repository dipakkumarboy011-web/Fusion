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
  X,
  Navigation,
  MapPin,
  Home,
  Briefcase,
  Bookmark,
  Trash2,
  Edit3,
  Check,
  Search,
  AlertCircle,
  ExternalLink,
  Route,
  Link2,
  Loader2,
  CheckCircle2,
} from 'lucide-react';
import type {
  AddressLabel,
  CustomerUser,
  DeliveryDistanceRulesConfig,
  SavedAddress,
} from '../types/fusion.ts';
import { validateIndianAddress } from '../utils/ordering.ts';
import {
  MAX_GPS_DETECTION_SECONDS,
  detectDeliveryLocation,
  getGpsProgressWidthClass,
  isAdminRestaurantAddressPolluted,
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
import { GoogleMapLocationPicker } from './GoogleMapLocationPicker.tsx';

const MapCameraPanController: React.FC<{
  coords: { lat: number; lng: number };
  panTrigger: number;
}> = ({ coords, panTrigger }) => {
  const map = useMap();
  useEffect(() => {
    if (!map || panTrigger === 0) return;
    map.panTo(coords);
    const currentZoom = map.getZoom();
    if (typeof currentZoom === 'number' && currentZoom < 15) {
      map.setZoom(16);
    }
  }, [map, coords.lat, coords.lng, panTrigger]);
  return null;
};

interface LocationAddressModalProps {
  isOpen: boolean;
  onClose: () => void;
  mapsApiKey: string;
  user: CustomerUser | null;
  authToken?: string | null;
  visitorToken?: string | null;
  savedAddresses: SavedAddress[];
  selectedAddress: SavedAddress | null;
  cartSubtotal?: number;
  deliveryDistanceConfig?: DeliveryDistanceRulesConfig;
  onSelectAddress: (address: SavedAddress) => void;
  onAddressesUpdated: (addresses: SavedAddress[]) => void;
  onVisitorIdentityIssued?: (visitorId: string, visitorToken: string) => void;
  onRequestLogin: () => void;
}

interface PlacesSearchBoxProps {
  onPlaceResolved: (data: {
    formattedAddress: string;
    streetLocality: string;
    city: string;
    pinCode: string;
    lat: number;
    lng: number;
  }) => void;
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

const PlacesSearchBox: React.FC<PlacesSearchBoxProps> = ({ onPlaceResolved }) => {
  const placesLib = useMapsLibrary('places') as any;
  const sessionTokenRef = useRef<unknown>(null);
  const [query, setQuery] = useState('');
  const [suggestions, setSuggestions] = useState<PlaceSuggestionItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [resolvingLink, setResolvingLink] = useState(false);
  const [linkError, setLinkError] = useState<string | null>(null);

  const isLink = isGoogleMapsLinkOrCoords(query);

  useEffect(() => {
    if (!placesLib || isLink || !query.trim() || query.trim().length < 3) {
      setSuggestions([]);
      return;
    }

    const timer = setTimeout(async () => {
      try {
        const { AutocompleteSessionToken, AutocompleteSuggestion } = placesLib;
        if (!sessionTokenRef.current) {
          sessionTokenRef.current = new AutocompleteSessionToken();
        }
        setLoading(true);
        const response =
          await AutocompleteSuggestion.fetchAutocompleteSuggestions({
            input: query,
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
    }, 280);

    return () => clearTimeout(timer);
  }, [placesLib, query, isLink]);

  const handleResolvePastedLink = async () => {
    if (!query.trim()) return;
    setResolvingLink(true);
    setLinkError(null);
    const resolved = await resolveGoogleMapsLink(query.trim());
    setResolvingLink(false);
    if (resolved.ok) {
      setSuggestions([]);
      setQuery(resolved.formattedAddress);
      onPlaceResolved({
        formattedAddress: resolved.formattedAddress,
        streetLocality: resolved.streetLocality || resolved.formattedAddress,
        city: resolved.city,
        pinCode: resolved.pinCode,
        lat: resolved.lat,
        lng: resolved.lng,
      });
    } else {
      setLinkError(
        resolved.errorMessage || 'Could not read that Google Maps link.'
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
      if (
        typeof lat !== 'number' ||
        typeof lng !== 'number' ||
        !isValidGpsCoordinates(lat, lng)
      ) {
        return;
      }
      const formatted =
        place.formattedAddress ||
        suggestion.placePrediction.text?.text ||
        query;

      const comps: PlaceAddressComponent[] = place.addressComponents || [];
      const findPart = (type: string) =>
        comps.find((c: PlaceAddressComponent) => c.types.includes(type))?.longText || '';

      const city =
        findPart('locality') ||
        findPart('administrative_area_level_2') ||
        '';
      const pinCode = findPart('postal_code') || '';
      const streetLocality =
        findPart('sublocality_level_1') ||
        findPart('neighborhood') ||
        findPart('route') ||
        formatted;

      sessionTokenRef.current = null;
      setSuggestions([]);
      setQuery(formatted);

      onPlaceResolved({
        formattedAddress: formatted,
        streetLocality,
        city,
        pinCode,
        lat,
        lng,
      });
    } catch (err) {
      const msg = String(err);
      if (
        msg.includes('OVER_QUERY_LIMIT') ||
        msg.includes('RESOURCE_EXHAUSTED') ||
        msg.includes('Quota')
      ) {
        window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
      }
    }
  };

  return (
    <div className="relative space-y-1.5">
      <div className="flex items-center gap-2">
        <div className="relative flex-1 flex items-center">
          {isLink ? (
            <Link2 className="w-4 h-4 text-emerald-400 absolute left-3.5 pointer-events-none" />
          ) : (
            <Search className="w-4 h-4 text-[#F26522] absolute left-3.5 pointer-events-none" />
          )}
          <input
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setLinkError(null);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && isLink) {
                e.preventDefault();
                void handleResolvePastedLink();
              }
            }}
            placeholder="Search village/area on Google Maps OR paste Google Maps link..."
            aria-label="Search area, street, or paste Google Maps link"
            className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-[#221813] border border-[#38271E] text-sm text-white placeholder-[#8A7566] focus:outline-none focus:border-[#F26522]"
          />
          {loading && !isLink && (
            <span className="absolute right-3 text-[11px] text-[#C8B6A6]">
              Searching...
            </span>
          )}
        </div>
        {isLink && (
          <button
            type="button"
            disabled={resolvingLink}
            onClick={() => void handleResolvePastedLink()}
            className="px-3.5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold shrink-0 inline-flex items-center gap-1.5"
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
      {linkError && (
        <p className="text-[11px] text-amber-300">{linkError}</p>
      )}

      {suggestions.length > 0 && (
        <ul className="absolute left-0 right-0 top-full mt-1.5 z-30 rounded-xl bg-[#221813] border border-[#3B2A21] shadow-2xl divide-y divide-[#2E2019] max-h-52 overflow-y-auto">
          {suggestions.map((s, idx) => (
            <li key={idx}>
              <button
                type="button"
                onClick={() => handleSelectSuggestion(s)}
                className="w-full px-4 py-2.5 text-left text-xs text-[#F9F4EF] hover:bg-[#2E2019] flex items-start gap-2.5 transition-colors"
              >
                <MapPin className="w-4 h-4 text-[#F26522] shrink-0 mt-0.5" />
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

export const LocationAddressModal: React.FC<LocationAddressModalProps> = ({
  isOpen,
  onClose,
  mapsApiKey,
  user,
  authToken,
  visitorToken,
  savedAddresses,
  selectedAddress,
  cartSubtotal = 0,
  onSelectAddress,
  onAddressesUpdated,
  onVisitorIdentityIssued,
}) => {
  // Never display or hydrate the private Admin restaurant address (H85J+MF6) as a customer address
  const cleanSavedAddresses = savedAddresses.filter(
    (addr) =>
      !isAdminRestaurantAddressPolluted(
        addr.formattedAddress || addr.streetLocality,
        addr.lat,
        addr.lng
      )
  );
  const cleanSelectedAddress =
    selectedAddress &&
    !isAdminRestaurantAddressPolluted(
      selectedAddress.formattedAddress || selectedAddress.streetLocality,
      selectedAddress.lat,
      selectedAddress.lng
    )
      ? selectedAddress
      : null;

  const hasSelectedCoords = Boolean(
    cleanSelectedAddress &&
      isValidGpsCoordinates(cleanSelectedAddress.lat, cleanSelectedAddress.lng)
  );
  const [editingId, setEditingId] = useState<string | null>(null);
  const [label, setLabel] = useState<AddressLabel>('Home');
  const [recipientName, setRecipientName] = useState(
    cleanSelectedAddress?.recipientName || user?.name || ''
  );
  const [phone, setPhone] = useState(
    cleanSelectedAddress?.phone || user?.phone || ''
  );
  const [houseDetails, setHouseDetails] = useState('');
  const [streetLocality, setStreetLocality] = useState(
    cleanSelectedAddress?.formattedAddress ||
      cleanSelectedAddress?.streetLocality ||
      ''
  );
  const [landmark, setLandmark] = useState('');
  const [city, setCity] = useState(cleanSelectedAddress?.city || '');
  const [pinCode, setPinCode] = useState(cleanSelectedAddress?.pinCode || '');
  // Neutral regional map camera only — never renders a customer pin until user picks/detects one
  const [coords, setCoords] = useState<{ lat: number; lng: number }>({
    lat: hasSelectedCoords ? cleanSelectedAddress!.lat : 26.467,
    lng: hasSelectedCoords ? cleanSelectedAddress!.lng : 84.44,
  });
  const [hasPickedCoords, setHasPickedCoords] = useState<boolean>(hasSelectedCoords);
  const [customerCurrentGPSLocation, setCustomerCurrentGPSLocation] = useState<
    (GpsCoordinatePoint & { formattedAddress?: string }) | null
  >(null);
  const [panTrigger, setPanTrigger] = useState(0);

  const [geoLoading, setGeoLoading] = useState(false);
  const [geoSecondsLeft, setGeoSecondsLeft] = useState(MAX_GPS_DETECTION_SECONDS);
  const [geoStatus, setGeoStatus] = useState<string | null>(null);
  const [geoStatusTone, setGeoStatusTone] = useState<'info' | 'success' | 'warn'>('info');
  const [iframeBlockedGps, setIframeBlockedGps] = useState(false);
  const [liveDistance, setLiveDistance] = useState<{
    loading: boolean;
    distanceKm: number | null;
    distanceSource: string | null;
    requiredOrderAmount: number;
    maxEligibleDistanceKm: number;
    eligible: boolean;
    amountToAdd: number;
    messageHi: string;
    messageEn: string;
  }>({
    loading: false,
    distanceKm: null,
    distanceSource: null,
    requiredOrderAmount: 80,
    maxEligibleDistanceKm: 0,
    eligible: false,
    amountToAdd: 0,
    messageHi: '',
    messageEn: '',
  });
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!geoLoading) {
      setGeoSecondsLeft(MAX_GPS_DETECTION_SECONDS);
      return;
    }
    setGeoSecondsLeft(MAX_GPS_DETECTION_SECONDS);
    const interval = window.setInterval(() => {
      setGeoSecondsLeft((prev) => (prev > 1 ? prev - 1 : 1));
    }, 1000);
    return () => window.clearInterval(interval);
  }, [geoLoading]);

  useEffect(() => {
    if (user && !recipientName) {
      setRecipientName(user.name);
    }
  }, [user]);

  useEffect(() => {
    if (isOpen && !hasSelectedCoords) {
      void handleUseCurrentLocation();
    }
  }, [isOpen, hasSelectedCoords]);

  // Automatically calculate road distance from Fusion Restaurant (Kuchaikote) whenever coordinates are detected or picked
  useEffect(() => {
    if (!isOpen || !hasPickedCoords) return;
    const controller = new AbortController();
    setLiveDistance((prev) => ({ ...prev, loading: true }));
    const timer = window.setTimeout(async () => {
      try {
        const res = await fetch('/api/delivery/check', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            lat: coords.lat,
            lng: coords.lng,
            subtotal: cartSubtotal > 0 ? cartSubtotal : 80,
          }),
          signal: controller.signal,
        });
        if (!res.ok) throw new Error('Distance check failed');
        const data = await res.json();
        setLiveDistance({
          loading: false,
          distanceKm:
            typeof data?.distanceKm === 'number' ? data.distanceKm : null,
          distanceSource: data?.distanceSource || null,
          requiredOrderAmount: Number(data?.requiredOrderAmount || 80),
          maxEligibleDistanceKm: Number(data?.maxEligibleDistanceKm || 0),
          eligible: Boolean(data?.eligible),
          amountToAdd: Number(data?.amountToAdd || 0),
          messageHi: data?.messageHi || '',
          messageEn: data?.messageEn || '',
        });
      } catch (err) {
        if ((err as Error)?.name === 'AbortError') return;
        setLiveDistance((prev) => ({ ...prev, loading: false }));
      }
    }, 120);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [isOpen, hasPickedCoords, coords.lat, coords.lng, cartSubtotal]);

  if (!isOpen) return null;

  const reverseGeocodeCoordinates = async (
    lat: number,
    lng: number,
    shouldPan = false
  ) => {
    setCoords({ lat, lng });
    setHasPickedCoords(true);
    if (shouldPan) setPanTrigger((prev) => prev + 1);
    setGeoStatusTone('info');
    setGeoStatus('पिन की गई लोकेशन का पता और दूरी निकाली जा रही है...');

    const resolved = await reverseGeocodeCoords(lat, lng);
    if (resolved.formattedAddress || resolved.streetLocality) {
      setStreetLocality(resolved.formattedAddress || resolved.streetLocality);
    }
    if (resolved.city) setCity(resolved.city);
    if (resolved.pinCode) setPinCode(resolved.pinCode);
    if (resolved.houseDetails && !houseDetails) {
      setHouseDetails(resolved.houseDetails);
    }
    setGeoStatusTone('success');
    setGeoStatus(`Selected Location: ${resolved.formattedAddress}`);
  };

  const handleUseCurrentLocation = async () => {
    setGeoLoading(true);
    setIframeBlockedGps(false);
    setGeoStatusTone('info');
    setGeoStatus('आपकी करंट GPS लोकेशन खोजी जा रही है / Detecting your current GPS coordinates...');

    const result = await detectDeliveryLocation({
      onProgress: (msg) => {
        setGeoStatusTone('info');
        setGeoStatus(msg);
      },
    });

    setGeoLoading(false);

    if (result.ok && isValidGpsCoordinates(result.lat, result.lng)) {
      setCustomerCurrentGPSLocation({
        lat: result.lat,
        lng: result.lng,
        accuracyMeters: result.accuracyMeters,
        formattedAddress: result.formattedAddress,
      });
      setCoords({ lat: result.lat, lng: result.lng });
      setHasPickedCoords(true);
      setPanTrigger((prev) => prev + 1);
      if (result.formattedAddress || result.streetLocality) {
        setStreetLocality(result.formattedAddress || result.streetLocality);
      }
      if (result.city) setCity(result.city);
      if (result.pinCode) setPinCode(result.pinCode);
      if (result.houseDetails && !houseDetails) {
        setHouseDetails(result.houseDetails);
      }
      const poorAccuracy =
        typeof result.accuracyMeters === 'number' && result.accuracyMeters > 100;
      setGeoStatusTone(result.isApproximate || poorAccuracy ? 'warn' : 'success');
      setGeoStatus(
        poorAccuracy
          ? `GPS सिग्नल ±${Math.round(
              result.accuracyMeters!
            )}m है। सटीक दूरी के लिए नीचे मैप पर ऑरेंज पिन को अपने घर पर सेट करें।`
          : result.statusMessage
      );
    } else {
      setCustomerCurrentGPSLocation(null);
      setIframeBlockedGps(Boolean(result.permissionBlockedByIframe));
      setGeoStatusTone('warn');
      setGeoStatus(
        result.errorMessage ||
          'Location permission was denied or unavailable. Please search on the map or enter your delivery address manually below.'
      );
    }
  };

  const startEditAddress = (addr: SavedAddress) => {
    setEditingId(addr.id);
    setLabel(addr.label);
    setRecipientName(addr.recipientName);
    setPhone(addr.phone);
    setHouseDetails(addr.houseDetails);
    setStreetLocality(addr.streetLocality || addr.formattedAddress);
    setLandmark(addr.landmark);
    setCity(addr.city);
    setPinCode(addr.pinCode);
    setCoords({ lat: addr.lat, lng: addr.lng });
    setFormErrors({});
  };

  const handleDeleteAddress = async (id: string) => {
    try {
      const headers: Record<string, string> = {};
      if (authToken) headers.Authorization = `Bearer ${authToken}`;
      if (visitorToken) headers['X-Visitor-Token'] = visitorToken;
      const res = await fetch(`/api/addresses/${id}`, {
        method: 'DELETE',
        headers,
        credentials: 'same-origin',
      });
      if (res.ok) {
        const data = await res.json();
        onAddressesUpdated(data.addresses || []);
      }
    } catch (err) {
      console.error('Failed to delete address:', err);
    }
  };

  const handleSaveAddress = async (e: React.FormEvent) => {
    e.preventDefault();
    const validation = validateIndianAddress({
      recipientName,
      phone,
      houseDetails,
      streetLocality,
      city,
      pinCode,
    });

    if (!validation.valid) {
      setFormErrors(validation.errors);
      return;
    }
    setFormErrors({});

    const formattedAddress = [
      houseDetails.trim(),
      streetLocality.trim(),
      city.trim()
        ? `${city.trim()}${pinCode.trim() ? ` - ${pinCode.trim()}` : ''}`
        : pinCode.trim(),
    ]
      .filter(Boolean)
      .join(', ');

    setSaving(true);
    try {
      const endpoint = editingId
        ? `/api/addresses/${editingId}`
        : '/api/addresses';
      const method = editingId ? 'PUT' : 'POST';
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
      };
      if (authToken) headers.Authorization = `Bearer ${authToken}`;
      if (visitorToken) headers['X-Visitor-Token'] = visitorToken;

      const res = await fetch(endpoint, {
        method,
        headers,
        credentials: 'same-origin',
        body: JSON.stringify({
          label,
          recipientName: recipientName.trim(),
          phone: phone.trim(),
          houseDetails: houseDetails.trim(),
          streetLocality: streetLocality.trim(),
          landmark: landmark.trim(),
          city: city.trim(),
          pinCode: pinCode.trim(),
          formattedAddress,
          lat: coords.lat,
          lng: coords.lng,
          isDefault: true,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFormErrors(data.details || { general: data.error });
        setSaving(false);
        return;
      }
      if (data.visitorId && data.visitorToken) {
        onVisitorIdentityIssued?.(data.visitorId, data.visitorToken);
      }
      onAddressesUpdated(data.addresses || []);
      onSelectAddress(data.address);
      setEditingId(null);
      onClose();
    } catch {
      // Fallback local save if offline
      const localAddr: SavedAddress = {
        id: editingId || `local_${Date.now()}`,
        userId: user?.id || 'guest',
        label,
        recipientName: recipientName.trim(),
        phone: phone.trim(),
        houseDetails: houseDetails.trim(),
        streetLocality: streetLocality.trim(),
        landmark: landmark.trim(),
        city: city.trim(),
        pinCode: pinCode.trim(),
        formattedAddress,
        lat: coords.lat,
        lng: coords.lng,
        isDefault: true,
      };
      onSelectAddress(localAddr);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/80 backdrop-blur-sm p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="location-modal-title"
    >
      <div className="relative w-full max-w-2xl max-h-[92vh] flex flex-col rounded-t-3xl sm:rounded-3xl bg-[#18110D] border border-[#33241C] text-[#F9F4EF] shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 border-b border-[#2C1E17] flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <MapPin className="w-5 h-5 text-[#F26522]" />
            <div>
              <h2
                id="location-modal-title"
                className="text-lg font-bold text-white"
              >
                Delivery Location
              </h2>
              <p className="text-xs text-[#A89382]">
                Select a saved address, detect your current GPS location, or enter your address below
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close location selector"
            className="w-9 h-9 rounded-full bg-[#241914] hover:bg-[#33241C] text-[#C8B6A6] flex items-center justify-center transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {/* Saved Addresses Section FIRST (sanitized — never shows Admin location) */}
          {cleanSavedAddresses.length > 0 && (
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wider text-emerald-400 mb-2.5">
                ✓ Saved Delivery Addresses ({cleanSavedAddresses.length})
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {cleanSavedAddresses.map((addr) => {
                  const isSelected = cleanSelectedAddress?.id === addr.id;
                  return (
                    <div
                      key={addr.id}
                      className={`p-3.5 rounded-2xl border transition-all flex flex-col justify-between gap-2 ${
                        isSelected
                          ? 'bg-[#F26522]/15 border-[#F26522]'
                          : 'bg-[#211712] border-[#33241C] hover:border-[#4D362B]'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            onSelectAddress(addr);
                            onClose();
                          }}
                          className="text-left flex-1"
                        >
                          <div className="flex items-center gap-1.5 text-xs font-bold text-white">
                            {addr.label === 'Home' && (
                              <Home className="w-3.5 h-3.5 text-[#F26522]" />
                            )}
                            {addr.label === 'Work' && (
                              <Briefcase className="w-3.5 h-3.5 text-[#F26522]" />
                            )}
                            {addr.label === 'Other' && (
                              <Bookmark className="w-3.5 h-3.5 text-[#F26522]" />
                            )}
                            <span>{addr.label}</span>
                            {isSelected && (
                              <span className="text-[#F26522] ml-1 inline-flex items-center gap-0.5">
                                <Check className="w-3 h-3" /> Selected
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-[#E6D5C3] mt-1 line-clamp-2">
                            {addr.formattedAddress || addr.streetLocality}
                          </p>
                          <p className="text-[11px] text-[#9E8878] mt-0.5">
                            {addr.recipientName}
                            {addr.phone ? ` · ${addr.phone}` : ''}
                          </p>
                        </button>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            aria-label={`Edit ${addr.label} address`}
                            onClick={() => startEditAddress(addr)}
                            className="p-1.5 rounded-lg hover:bg-[#33241C] text-[#C8B6A6]"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            aria-label={`Delete ${addr.label} address`}
                            onClick={() => handleDeleteAddress(addr.id)}
                            className="p-1.5 rounded-lg hover:bg-red-950/60 text-red-400"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Option 1: Use Current Location */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 p-4 rounded-2xl bg-[#221712] border border-[#38271E]">
            <div className="space-y-0.5">
              <p className="text-sm font-bold text-white">
                Use My Current Location · मेरी वर्तमान लोकेशन चुनें
              </p>
              <p className="text-xs text-[#B5A090]">
                Detects your device GPS coordinates and pins your street address ·{' '}
                <span className="text-emerald-300 font-semibold">
                  Takes up to {MAX_GPS_DETECTION_SECONDS} sec
                </span>
              </p>
            </div>
            <button
              type="button"
              onClick={handleUseCurrentLocation}
              disabled={geoLoading}
              className="px-5 py-3 rounded-xl bg-gradient-to-r from-emerald-600 to-emerald-500 hover:from-emerald-500 hover:to-emerald-400 text-white text-xs sm:text-sm font-bold flex items-center justify-center gap-2 shrink-0 shadow-lg shadow-emerald-600/20 transition-all disabled:opacity-80"
            >
              <Navigation
                className={`w-4 h-4 ${geoLoading ? 'animate-spin' : ''}`}
              />
              <span>
                {geoLoading
                  ? `Detecting... (${geoSecondsLeft}s)`
                  : 'Use My Current Location'}
              </span>
            </button>
          </div>

          {geoStatus && (
            <div
              data-testid="location-gps-status"
              className={`p-3.5 rounded-xl border text-xs space-y-2 ${
                geoStatusTone === 'success'
                  ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-100'
                  : geoStatusTone === 'warn'
                  ? 'bg-amber-500/15 border-amber-500/40 text-amber-100'
                  : 'bg-[#261B15] border-[#422F24] text-[#F4E3D3]'
              }`}
            >
              <div className="flex items-start gap-2.5">
                <MapPin
                  className={`w-4 h-4 shrink-0 mt-0.5 ${
                    geoStatusTone === 'success'
                      ? 'text-emerald-400'
                      : geoStatusTone === 'warn'
                      ? 'text-amber-400'
                      : 'text-[#F26522]'
                  }`}
                />
                <div className="flex-1 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span>{geoStatus}</span>
                    {geoLoading && (
                      <span className="text-[11px] font-bold text-emerald-300 shrink-0 tabular-nums">
                        ~{geoSecondsLeft}s left
                      </span>
                    )}
                  </div>
                  {geoLoading && (
                    <div className="w-full h-1.5 rounded-full bg-[#140D0A] overflow-hidden">
                      <div
                        className={`h-full rounded-full bg-gradient-to-r from-emerald-500 to-[#F26522] transition-all duration-1000 ease-linear ${getGpsProgressWidthClass(
                          geoSecondsLeft
                        )}`}
                      />
                    </div>
                  )}
                  {iframeBlockedGps && typeof window !== 'undefined' && (
                    <a
                      href={window.location.href}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-[11px] transition-colors"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      <span>
                        Open in Full Browser Tab for Live GPS · लाइव GPS के लिए नई टैब में खोलें
                      </span>
                    </a>
                  )}
                </div>
              </div>
            </div>
          )}

          {customerCurrentGPSLocation && (
            <div
              data-testid="location-modal-current-gps-card"
              className="p-3.5 rounded-xl bg-sky-500/10 border border-sky-400/35 text-xs space-y-1"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold text-sky-300 flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-sky-400 inline-block" />
                  Your Current Location
                </span>
                {typeof customerCurrentGPSLocation.accuracyMeters === 'number' && (
                  <span className="text-[10px] font-semibold text-sky-200/80 tabular-nums">
                    GPS ±{Math.round(customerCurrentGPSLocation.accuracyMeters)}m
                  </span>
                )}
              </div>
              <p className="text-[#F5EAE0] font-medium leading-snug">
                {customerCurrentGPSLocation.formattedAddress ||
                  `GPS (${customerCurrentGPSLocation.lat.toFixed(5)}, ${customerCurrentGPSLocation.lng.toFixed(5)})`}
              </p>
            </div>
          )}

          {/* Live Delivery Distance From Kuchaikote (Fusion Restaurant) */}
          {hasPickedCoords && (
            <div
              data-testid="location-modal-distance-card"
              className="rounded-2xl bg-[#131C16] border border-emerald-500/40 p-4 space-y-2.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-9 h-9 rounded-xl bg-emerald-500/20 border border-emerald-500/40 flex items-center justify-center shrink-0">
                    <Route className="w-4.5 h-4.5 text-emerald-400" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs sm:text-sm font-extrabold text-white leading-snug">
                      {liveDistance.loading
                        ? 'कुचायकोट (Fusion Restaurant) से आपकी दूरी निकाली जा रही है...'
                        : liveDistance.distanceKm !== null
                        ? `आपकी लोकेशन कुचायकोट से ${formatDistanceKm(
                            liveDistance.distanceKm
                          )} दूर है`
                        : 'दूरी चेक की जा रही है...'}
                    </p>
                    {!liveDistance.loading && liveDistance.distanceKm !== null && (
                      <p className="text-[11px] text-emerald-200/85">
                        Your Delivery Distance:{' '}
                        <strong>{formatDistanceKm(liveDistance.distanceKm)}</strong>
                        {liveDistance.distanceSource
                          ? ` · ${formatDistanceMethodLabel(
                              liveDistance.distanceSource
                            )}`
                          : ''}
                      </p>
                    )}
                  </div>
                </div>

                {!liveDistance.loading && liveDistance.distanceKm !== null && (
                  <div className="flex items-center gap-3 shrink-0">
                    <div className="px-3 py-1.5 rounded-xl bg-[#0E1511] border border-emerald-500/30 text-right">
                      <span className="block text-[10px] text-[#9E8878]">
                        दूरी / Distance
                      </span>
                      <strong className="text-sm font-extrabold text-emerald-300 tabular-nums">
                        {formatDistanceKm(liveDistance.distanceKm)}
                      </strong>
                    </div>
                    <div className="px-3 py-1.5 rounded-xl bg-[#0E1511] border border-amber-500/30 text-right">
                      <span className="block text-[10px] text-[#9E8878]">
                        Min. Order
                      </span>
                      <strong className="text-sm font-extrabold text-amber-300 tabular-nums">
                        ₹{liveDistance.requiredOrderAmount}
                      </strong>
                    </div>
                  </div>
                )}
              </div>

              {!liveDistance.loading && liveDistance.distanceKm !== null && (
                <div className="pt-2 border-t border-emerald-500/20 text-[11px] text-[#D8E7DD] flex flex-wrap items-center justify-between gap-2">
                  <div className="flex-1 min-w-[200px]">
                    {cartSubtotal > 0 ? (
                      liveDistance.eligible ? (
                        <span className="text-emerald-300 font-semibold">
                          ✓ आपका कार्ट (₹{Math.round(cartSubtotal)}) इस दूरी के लिए डिलीवरी योग्य है (Delivery Available)
                        </span>
                      ) : (
                        <span className="text-amber-200 font-semibold">
                          इस दूरी ({formatDistanceKm(liveDistance.distanceKm)}) के लिए न्यूनतम ऑर्डर ₹
                          {liveDistance.requiredOrderAmount} है — कार्ट में ₹
                          {liveDistance.amountToAdd} और जोड़ें।
                        </span>
                      )
                    ) : (
                      <span>
                        इस दूरी ({formatDistanceKm(liveDistance.distanceKm)}) पर डिलीवरी के लिए न्यूनतम ऑर्डर{' '}
                        <strong className="text-amber-300">
                          ₹{liveDistance.requiredOrderAmount}
                        </strong>{' '}
                        है (Minimum order for your distance is ₹{liveDistance.requiredOrderAmount}).
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    data-testid="location-modal-quick-confirm-btn"
                    onClick={() => {
                      const cleanAddr =
                        streetLocality.trim() ||
                        `GPS Location (${coords.lat.toFixed(5)}, ${coords.lng.toFixed(5)})`;
                      const quickAddr: SavedAddress = {
                        id: selectedAddress?.id || `gps_${Date.now()}`,
                        userId: user?.id || 'guest',
                        label,
                        recipientName:
                          recipientName.trim() || user?.name || 'Guest',
                        phone: phone.trim() || user?.phone || '',
                        houseDetails: houseDetails.trim(),
                        streetLocality: cleanAddr,
                        landmark: landmark.trim(),
                        city: city.trim(),
                        pinCode: pinCode.trim(),
                        formattedAddress: cleanAddr,
                        lat: coords.lat,
                        lng: coords.lng,
                        isDefault: true,
                      };
                      onSelectAddress(quickAddr);
                      onClose();
                    }}
                    className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold inline-flex items-center gap-1.5 shrink-0 transition-colors"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>Confirm Location · लोकेशन कन्फर्म करें</span>
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Google Maps Places Autocomplete + Interactive Delivery Pin */}
          {mapsApiKey ? (
            <APIProvider apiKey={mapsApiKey} region="IN" language="en">
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wider text-[#B5A090]">
                    Google Maps Search &amp; Interactive Delivery Pin
                  </span>
                  <span className="text-[11px] text-[#9E8878]">
                    Tap map or drag pin to adjust
                  </span>
                </div>

                <PlacesSearchBox
                  onPlaceResolved={(resolved) => {
                    setStreetLocality(resolved.formattedAddress || resolved.streetLocality);
                    if (resolved.city) setCity(resolved.city);
                    if (resolved.pinCode) setPinCode(resolved.pinCode);
                    setCoords({ lat: resolved.lat, lng: resolved.lng });
                    setHasPickedCoords(true);
                    setPanTrigger((prev) => prev + 1);
                    setGeoStatusTone('success');
                    setGeoStatus(`Selected on Map: ${resolved.formattedAddress}`);
                  }}
                />

                {/* CF2: Explicit CSS height on sized parent container */}
                <div className="w-full h-56 rounded-2xl overflow-hidden border border-[#38271E] relative bg-[#120C09]">
                  <GoogleMap
                    mapId="DEMO_MAP_ID"
                    defaultZoom={hasSelectedCoords ? 15 : 11}
                    defaultCenter={coords}
                    gestureHandling="greedy"
                    disableDefaultUI={false}
                    streetViewControl={false}
                    mapTypeControl={false}
                    internalUsageAttributionIds={[
                      'gmp_mcp_codeassist_v1_aistudio',
                    ]}
                    onClick={(ev) => {
                      const latLng = ev.detail?.latLng;
                      if (latLng) {
                        void reverseGeocodeCoordinates(latLng.lat, latLng.lng, false);
                      }
                    }}
                  >
                    <MapCameraPanController coords={coords} panTrigger={panTrigger} />
                    {/* Live Current GPS Location Blue Dot */}
                    {customerCurrentGPSLocation && (
                      <AdvancedMarker
                        position={{
                          lat: customerCurrentGPSLocation.lat,
                          lng: customerCurrentGPSLocation.lng,
                        }}
                        title="Your current GPS location"
                      >
                        <div className="relative flex items-center justify-center">
                          <span className="absolute w-7 h-7 rounded-full bg-sky-500/35 animate-ping" />
                          <span className="relative w-3.5 h-3.5 rounded-full bg-sky-500 border-2 border-white shadow-md" />
                        </div>
                      </AdvancedMarker>
                    )}
                    {/* Orange Delivery Pin — ONLY rendered after customer detects GPS, searches, or taps the map */}
                    {hasPickedCoords && (
                      <AdvancedMarker
                        position={coords}
                        draggable={true}
                        title="Drag or click map to move your delivery pin"
                        onDragEnd={(ev) => {
                          const pos = ev.latLng;
                          if (pos) {
                            const nextLat = typeof pos.lat === 'function' ? pos.lat() : Number(pos.lat);
                            const nextLng = typeof pos.lng === 'function' ? pos.lng() : Number(pos.lng);
                            if (isValidGpsCoordinates(nextLat, nextLng)) {
                              void reverseGeocodeCoordinates(nextLat, nextLng, false);
                            }
                          }
                        }}
                      >
                        <Pin
                          background="#F26522"
                          borderColor="#18110D"
                          glyphColor="#FFFFFF"
                        />
                      </AdvancedMarker>
                    )}
                  </GoogleMap>
                  {!hasPickedCoords && (
                    <div className="pointer-events-none absolute top-2.5 left-1/2 -translate-x-1/2 px-3 py-1 rounded-full bg-[#120C09]/90 border border-[#F26522]/50 text-[11px] font-semibold text-[#FFE0CC] shadow-lg whitespace-nowrap">
                      Tap “Use My Current Location” or tap anywhere on the map to drop your pin
                    </div>
                  )}
                </div>
              </div>
            </APIProvider>
          ) : (
            <GoogleMapLocationPicker
              mapsApiKey={mapsApiKey}
              lat={hasPickedCoords ? coords.lat : null}
              lng={hasPickedCoords ? coords.lng : null}
              currentGpsLocation={
                customerCurrentGPSLocation
                  ? {
                      lat: customerCurrentGPSLocation.lat,
                      lng: customerCurrentGPSLocation.lng,
                      accuracyMeters: customerCurrentGPSLocation.accuracyMeters,
                      address: customerCurrentGPSLocation.formattedAddress,
                    }
                  : null
              }
              onCurrentGpsDetected={(gps) => {
                if (!gps) {
                  setCustomerCurrentGPSLocation(null);
                  return;
                }
                setCustomerCurrentGPSLocation({
                  lat: gps.lat,
                  lng: gps.lng,
                  accuracyMeters: gps.accuracyMeters,
                  formattedAddress: gps.address,
                });
                setCoords({ lat: gps.lat, lng: gps.lng });
                setHasPickedCoords(true);
                setPanTrigger((prev) => prev + 1);
                if (gps.address) {
                  setStreetLocality(gps.address);
                  setGeoStatusTone('success');
                  setGeoStatus(`Your Current Location: ${gps.address}`);
                }
              }}
              onLocationPicked={(loc) => {
                setStreetLocality(loc.formattedAddress || loc.streetLocality || '');
                if (loc.city) setCity(loc.city);
                if (loc.pinCode) setPinCode(loc.pinCode);
                setCoords({ lat: loc.lat, lng: loc.lng });
                setHasPickedCoords(true);
                setPanTrigger((prev) => prev + 1);
                setGeoStatusTone('success');
                setGeoStatus(`Selected on Map: ${loc.formattedAddress}`);
              }}
              title="Interactive Delivery Map · मैप पर पिन चुनें"
              heightClass="h-56"
              showDistanceInfo={false}
              showConfirmButton={false}
              theme="dark"
            />
          )}

          {/* Option 2: Enter Address Manually */}
          <form onSubmit={handleSaveAddress} className="space-y-4 pt-2 border-t border-[#2C1E17]">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-white">
                {editingId ? 'Edit Address' : 'Enter Address Manually'}
              </h3>
              <span className="text-[11px] text-[#9E8878]">
                Saved for future orders
              </span>
            </div>

            {formErrors.general && (
              <div className="p-3 rounded-xl bg-red-950/60 border border-red-800 text-xs text-red-200 flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-red-400 shrink-0" />
                <span>{formErrors.general}</span>
              </div>
            )}

            {/* Address Label Selector (Home, Work, Other) */}
            <div className="flex items-center gap-2">
              {(['Home', 'Work', 'Other'] as AddressLabel[]).map((lbl) => (
                <button
                  key={lbl}
                  type="button"
                  onClick={() => setLabel(lbl)}
                  className={`px-4 py-2 rounded-xl text-xs font-semibold border flex items-center gap-1.5 transition-all ${
                    label === lbl
                      ? 'bg-[#F26522] border-[#F26522] text-white'
                      : 'bg-[#221813] border-[#38271E] text-[#C8B6A6] hover:border-[#523A2E]'
                  }`}
                >
                  {lbl === 'Home' && <Home className="w-3.5 h-3.5" />}
                  {lbl === 'Work' && <Briefcase className="w-3.5 h-3.5" />}
                  {lbl === 'Other' && <Bookmark className="w-3.5 h-3.5" />}
                  <span>{lbl}</span>
                </button>
              ))}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="addr-recipient"
                  className="block text-xs text-[#C8B6A6] mb-1"
                >
                  Full Name *
                </label>
                <input
                  id="addr-recipient"
                  type="text"
                  value={recipientName}
                  onChange={(e) => setRecipientName(e.target.value)}
                  placeholder="e.g. Rahul Sharma"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#221813] border border-[#38271E] text-sm text-white placeholder-[#7D6859] focus:outline-none focus:border-[#F26522]"
                />
                {formErrors.recipientName && (
                  <p className="text-[11px] text-red-400 mt-1">
                    {formErrors.recipientName}
                  </p>
                )}
              </div>

              <div>
                <label
                  htmlFor="addr-phone"
                  className="block text-xs text-[#C8B6A6] mb-1"
                >
                  Mobile Number (Optional)
                </label>
                <input
                  id="addr-phone"
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="Optional"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#221813] border border-[#38271E] text-sm text-white placeholder-[#7D6859] focus:outline-none focus:border-[#F26522]"
                />
                {formErrors.phone && (
                  <p className="text-[11px] text-red-400 mt-1">
                    {formErrors.phone}
                  </p>
                )}
              </div>
            </div>

            <div>
              <label
                htmlFor="addr-street"
                className="block text-xs text-[#C8B6A6] mb-1"
              >
                Complete Delivery Address *
              </label>
              <textarea
                id="addr-street"
                rows={2}
                value={streetLocality}
                onChange={(e) => setStreetLocality(e.target.value)}
                placeholder="Flat 402, 100 Feet Road, Indiranagar, Bengaluru..."
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#221813] border border-[#38271E] text-sm text-white placeholder-[#7D6859] focus:outline-none focus:border-[#F26522]"
              />
              {formErrors.streetLocality && (
                <p className="text-[11px] text-red-400 mt-1">
                  {formErrors.streetLocality}
                </p>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label
                  htmlFor="addr-house"
                  className="block text-xs text-[#C8B6A6] mb-1"
                >
                  House / Flat (Optional)
                </label>
                <input
                  id="addr-house"
                  type="text"
                  value={houseDetails}
                  onChange={(e) => setHouseDetails(e.target.value)}
                  placeholder="e.g. Flat 402"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#221813] border border-[#38271E] text-sm text-white placeholder-[#7D6859] focus:outline-none focus:border-[#F26522]"
                />
              </div>

              <div>
                <label
                  htmlFor="addr-landmark"
                  className="block text-xs text-[#C8B6A6] mb-1"
                >
                  Landmark (Optional)
                </label>
                <input
                  id="addr-landmark"
                  type="text"
                  value={landmark}
                  onChange={(e) => setLandmark(e.target.value)}
                  placeholder="e.g. Near Metro Station"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#221813] border border-[#38271E] text-sm text-white placeholder-[#7D6859] focus:outline-none focus:border-[#F26522]"
                />
              </div>

              <div>
                <label
                  htmlFor="addr-city"
                  className="block text-xs text-[#C8B6A6] mb-1"
                >
                  City / PIN (Optional)
                </label>
                <input
                  id="addr-city"
                  type="text"
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  placeholder="Optional"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#221813] border border-[#38271E] text-sm text-white placeholder-[#7D6859] focus:outline-none focus:border-[#F26522]"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-3 pt-2">
              {editingId && (
                <button
                  type="button"
                  onClick={() => setEditingId(null)}
                  className="px-4 py-2.5 rounded-xl bg-[#241914] text-xs font-medium text-[#C8B6A6]"
                >
                  Cancel Edit
                </button>
              )}
              <button
                type="submit"
                disabled={saving}
                className="px-6 py-3.5 rounded-xl bg-gradient-to-r from-[#F26522] to-[#E04F16] hover:from-[#FF7433] hover:to-[#F26522] text-white font-bold text-xs sm:text-sm shadow-lg shadow-[#F26522]/25 transition-all"
              >
                {saving
                  ? 'Saving...'
                  : editingId
                  ? 'Update Address'
                  : 'Save & Deliver Here'}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
};
