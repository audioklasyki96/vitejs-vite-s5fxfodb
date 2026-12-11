import React, { useState, useMemo, useEffect, useRef } from 'react';

// ============================================================================
// ZAPIS LOKALNY + AUTOMATYCZNA SYNCHRONIZACJA Z FIREBASE (WKLEJ KOD Z PKT 4)
// ============================================================================
const STORAGE_KEY = 'audio_klasyki_workspace_v3';
const FIREBASE_CFG_KEY = 'audio_klasyki_fb_cfg_v1';
const GOOGLE_MY_MAP_KEY = 'audio_klasyki_gmap_url_v1';

function loadSavedGoogleMyMapUrl() {
  try {
    return localStorage.getItem(GOOGLE_MY_MAP_KEY) || '';
  } catch {
    return '';
  }
}

// Konwersja linku z Moje Mapy Google (google.com/maps/d/...) na adres do osadzenia na stronie
function parseGoogleMyMapsEmbedUrl(rawInput) {
  if (!rawInput || typeof rawInput !== 'string') return '';
  let text = rawInput.trim();
  const iframeMatch = text.match(/src=["']([^"']+)["']/i);
  if (iframeMatch && iframeMatch[1]) {
    text = iframeMatch[1].trim();
  }
  const midMatch = text.match(/[?&]mid=([^&"'\s]+)/i);
  if (midMatch && midMatch[1]) {
    return `https://www.google.com/maps/d/embed?mid=${midMatch[1]}&ehbc=2E312F`;
  }
  if (text.startsWith('https://www.google.com/maps/embed')) {
    return text;
  }
  return '';
}

// Automatyczne zamienianie wpisanego adresu/kodu pocztowego na dokładne współrzędne na mapie
async function geocodeAddress(query) {
  if (!query || !query.trim()) return null;
  try {
    const url = `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(
      query.trim()
    )}`;
    const res = await fetch(url, {
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return null;
    const data = await res.json();
    if (Array.isArray(data) && data.length > 0) {
      return {
        lat: Number(parseFloat(data[0].lat).toFixed(5)),
        lng: Number(parseFloat(data[0].lon).toFixed(5)),
      };
    }
  } catch {
    // Brak połączenia z usługą geokodowania — użyj współrzędnych domyślnych
  }
  return null;
}

// Bezpieczne escapowanie tekstu do etykiet HTML na mapie Leaflet
function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function parseFirebaseConfig(raw) {
  if (!raw || typeof raw !== 'string') return null;
  const keys = [
    'apiKey',
    'authDomain',
    'projectId',
    'storageBucket',
    'messagingSenderId',
    'appId',
  ];
  const extracted = {};
  keys.forEach((k) => {
    const regex = new RegExp(`["']?${k}["']?\\s*:\\s*["']([^"']+)["']`);
    const match = raw.match(regex);
    if (match && match[1]) {
      extracted[k] = match[1].trim();
    }
  });
  return extracted.apiKey && extracted.projectId ? extracted : null;
}

function loadSavedFirebaseConfig() {
  try {
    const raw = localStorage.getItem(FIREBASE_CFG_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function encodeDataToUrl(dataObj) {
  try {
    const json = JSON.stringify(dataObj);
    const bytes = new TextEncoder().encode(json);
    let binary = '';
    for (let i = 0; i < bytes.length; i++) {
      binary += String.fromCharCode(bytes[i]);
    }
    return btoa(binary)
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '');
  } catch {
    return '';
  }
}

function decodeDataFromUrl(encoded) {
  try {
    let b64 = encoded.replace(/-/g, '+').replace(/_/g, '/');
    while (b64.length % 4) b64 += '=';
    const binary = atob(b64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    const json = new TextDecoder().decode(bytes);
    return JSON.parse(json);
  } catch {
    return null;
  }
}

const MONTH_NAMES_PL = [
  'Styczeń',
  'Luty',
  'Marzec',
  'Kwiecień',
  'Maj',
  'Czerwiec',
  'Lipiec',
  'Sierpień',
  'Wrzesień',
  'Październik',
  'Listopad',
  'Grudzień',
];

// Granice geograficzne dla interaktywnej mapy Niemiec i Holandii
const MAP_BOUNDS = {
  minLng: 3.1,
  maxLng: 15.3,
  minLat: 47.1,
  maxLat: 55.2,
  width: 800,
  height: 620,
};

function geoToSvg(lat, lng) {
  const x =
    ((lng - MAP_BOUNDS.minLng) / (MAP_BOUNDS.maxLng - MAP_BOUNDS.minLng)) *
    MAP_BOUNDS.width;
  const y =
    ((MAP_BOUNDS.maxLat - lat) / (MAP_BOUNDS.maxLat - MAP_BOUNDS.minLat)) *
    MAP_BOUNDS.height;
  return {
    x: Math.max(20, Math.min(MAP_BOUNDS.width - 20, x)),
    y: Math.max(20, Math.min(MAP_BOUNDS.height - 20, y)),
  };
}

function svgToGeo(x, y) {
  const lng =
    MAP_BOUNDS.minLng +
    (x / MAP_BOUNDS.width) * (MAP_BOUNDS.maxLng - MAP_BOUNDS.minLng);
  const lat =
    MAP_BOUNDS.maxLat -
    (y / MAP_BOUNDS.height) * (MAP_BOUNDS.maxLat - MAP_BOUNDS.minLat);
  return {
    lat: Number(lat.toFixed(4)),
    lng: Number(lng.toFixed(4)),
  };
}

// Główne miasta DE i NL do szybkiego wyboru na mapie
const DE_NL_CITIES = [
  { name: 'Amsterdam (NL)', country: 'NL', lat: 52.3676, lng: 4.9041 },
  { name: 'Rotterdam (NL)', country: 'NL', lat: 51.9244, lng: 4.4777 },
  { name: 'Utrecht (NL)', country: 'NL', lat: 52.0907, lng: 5.1214 },
  { name: 'Eindhoven (NL)', country: 'NL', lat: 51.4416, lng: 5.4697 },
  { name: 'Venlo (NL)', country: 'NL', lat: 51.3704, lng: 6.1724 },
  { name: 'Groningen (NL)', country: 'NL', lat: 53.2194, lng: 6.5665 },
  { name: 'Dortmund / NRW (DE)', country: 'DE', lat: 51.5136, lng: 7.4653 },
  { name: 'Kolonia / Köln (DE)', country: 'DE', lat: 50.9375, lng: 6.9603 },
  { name: 'Düsseldorf (DE)', country: 'DE', lat: 51.2277, lng: 6.7735 },
  { name: 'Hamburg (DE)', country: 'DE', lat: 53.5511, lng: 9.9937 },
  { name: 'Brema (DE)', country: 'DE', lat: 53.0793, lng: 8.8017 },
  { name: 'Hanower (DE)', country: 'DE', lat: 52.3759, lng: 9.732 },
  { name: 'Berlin (DE)', country: 'DE', lat: 52.52, lng: 13.405 },
  { name: 'Frankfurt nad Menem (DE)', country: 'DE', lat: 50.1109, lng: 8.6821 },
  { name: 'Stuttgart (DE)', country: 'DE', lat: 48.7758, lng: 9.1829 },
  { name: 'Monachium (DE)', country: 'DE', lat: 48.1351, lng: 11.582 },
];

// Wbudowane ikony SVG (zero zewnętrznych bibliotek)
function Icon({ name, className = 'w-4 h-4' }) {
  const icons = {
    speaker: (
      <>
        <rect x="4" y="2" width="16" height="20" rx="2" />
        <circle cx="12" cy="14" r="4" />
        <line x1="12" y1="6" x2="12.01" y2="6" />
      </>
    ),
    map: (
      <>
        <polygon points="3 6 9 3 15 6 21 3 21 18 15 21 9 18 3 21" />
        <line x1="9" y1="3" x2="9" y2="18" />
        <line x1="15" y1="6" x2="15" y2="21" />
      </>
    ),
    truck: (
      <>
        <path d="M14 18V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v11a1 1 0 0 0 1 1h2" />
        <path d="M15 18H9" />
        <path d="M19 18h2a1 1 0 0 0 1-1v-3.65a1 1 0 0 0-.22-.624l-3.48-4.35A1 1 0 0 0 17.52 8H14" />
        <circle cx="17" cy="18" r="2" />
        <circle cx="7" cy="18" r="2" />
      </>
    ),
    pin: (
      <>
        <path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z" />
        <circle cx="12" cy="10" r="3" />
      </>
    ),
    plus: (
      <>
        <line x1="12" y1="5" x2="12" y2="19" />
        <line x1="5" y1="12" x2="19" y2="12" />
      </>
    ),
    trash: (
      <>
        <path d="M3 6h18" />
        <path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6" />
        <path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" />
      </>
    ),
    megaphone: (
      <>
        <path d="m3 11 18-5v12L3 14v-3z" />
        <path d="M11.6 16.8a3 3 0 1 1-5.8-1.6" />
      </>
    ),
    dollar: (
      <>
        <line x1="12" y1="2" x2="12" y2="22" />
        <path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6" />
      </>
    ),
    trending: (
      <>
        <polyline points="22 7 13.5 15.5 8.5 10.5 2 17" />
        <polyline points="16 7 22 7 22 13" />
      </>
    ),
    calendar: (
      <>
        <rect x="3" y="4" width="18" height="18" rx="2" ry="2" />
        <line x1="16" y1="2" x2="16" y2="6" />
        <line x1="8" y1="2" x2="8" y2="6" />
        <line x1="3" y1="10" x2="21" y2="10" />
      </>
    ),
    search: (
      <>
        <circle cx="11" cy="11" r="8" />
        <line x1="21" y1="21" x2="16.65" y2="16.65" />
      </>
    ),
    download: (
      <>
        <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
        <polyline points="7 10 12 15 17 10" />
        <line x1="12" y1="15" x2="12" y2="3" />
      </>
    ),
    copy: (
      <>
        <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
        <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
      </>
    ),
    route: (
      <>
        <circle cx="6" cy="19" r="3" />
        <path d="M9 19h8.5a3.5 3.5 0 0 0 0-7h-11a3.5 3.5 0 0 1 0-7H15" />
        <circle cx="18" cy="5" r="3" />
      </>
    ),
    cloud: (
      <>
        <path d="M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z" />
      </>
    ),
    user: (
      <>
        <path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2" />
        <circle cx="12" cy="7" r="4" />
      </>
    ),
    check: (
      <>
        <polyline points="20 6 9 17 4 12" />
      </>
    ),
    external: (
      <>
        <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
        <polyline points="15 3 21 3 21 9" />
        <line x1="10" y1="14" x2="21" y2="3" />
      </>
    ),
    edit: (
      <>
        <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
        <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
      </>
    ),
    phone: (
      <>
        <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z" />
      </>
    ),
  };

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
    >
      {icons[name] || null}
    </svg>
  );
}

// ============================================================================
// DUŻA, CZYTELNA MAPA INTERAKTYWNA (LEAFLET + OPENSTREETMAP / SATELITA)
// Pokazuje wszystkie punkty odbioru i wszystkich kierowców na prawdziwej mapie
// ============================================================================
function InteractiveLeafletMap({
  pins,
  selectedPinId,
  draftPin,
  mapStyle,
  fitTrigger,
  onSelectPin,
  onMapClickCoords,
}) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const tileLayerRef = useRef(null);
  const markersLayerRef = useRef(null);
  const [leafletReady, setLeafletReady] = useState(
    () => typeof window !== 'undefined' && Boolean(window.L)
  );

  // Dynamiczne ładowanie biblioteki Leaflet (bez dodatkowych instalacji npm)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (window.L) {
      setLeafletReady(true);
      return;
    }

    if (!document.getElementById('leaflet-cdn-css')) {
      const link = document.createElement('link');
      link.id = 'leaflet-cdn-css';
      link.rel = 'stylesheet';
      link.href = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css';
      document.head.appendChild(link);
    }

    const existingScript = document.getElementById('leaflet-cdn-js');
    if (existingScript) {
      const onLoad = () => setLeafletReady(true);
      existingScript.addEventListener('load', onLoad);
      return () => existingScript.removeEventListener('load', onLoad);
    }

    const script = document.createElement('script');
    script.id = 'leaflet-cdn-js';
    script.src = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js';
    script.async = true;
    script.onload = () => setLeafletReady(true);
    document.head.appendChild(script);
  }, []);

  // Inicjalizacja mapy
  useEffect(() => {
    if (!leafletReady || !containerRef.current || mapRef.current) return;
    const L = window.L;
    if (!L) return;

    const map = L.map(containerRef.current, {
      center: [51.55, 7.6],
      zoom: 6,
      zoomControl: true,
    });

    const markersLayer = L.layerGroup().addTo(map);
    mapRef.current = map;
    markersLayerRef.current = markersLayer;

    map.on('click', (ev) => {
      if (onMapClickCoords) {
        onMapClickCoords(
          Number(ev.latlng.lat.toFixed(5)),
          Number(ev.latlng.lng.toFixed(5))
        );
      }
    });

    setTimeout(() => {
      try {
        map.invalidateSize();
      } catch {
        // Ignoruj
      }
    }, 200);

    return () => {
      map.remove();
      mapRef.current = null;
      tileLayerRef.current = null;
      markersLayerRef.current = null;
    };
  }, [leafletReady]);

  // Przełączanie podkładu mapy: Czytelna drogowa vs Satelita
  useEffect(() => {
    const map = mapRef.current;
    const L = window.L;
    if (!map || !L) return;

    if (tileLayerRef.current) {
      map.removeLayer(tileLayerRef.current);
    }

    const layer =
      mapStyle === 'satellite'
        ? L.tileLayer(
            'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
            {
              maxZoom: 18,
              attribution: 'Esri Satelita',
            }
          )
        : L.tileLayer(
            'https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png',
            {
              maxZoom: 19,
              attribution: '&copy; OpenStreetMap &copy; CARTO',
            }
          );

    layer.addTo(map);
    tileLayerRef.current = layer;
  }, [leafletReady, mapStyle]);

  // Rysowanie wszystkich markerów (Kierowcy + Punkty odbioru) z czytelnymi etykietami
  useEffect(() => {
    const map = mapRef.current;
    const layer = markersLayerRef.current;
    const L = window.L;
    if (!map || !layer || !L) return;

    layer.clearLayers();

    pins.forEach((pin) => {
      const lat = Number(pin.lat);
      const lng = Number(pin.lng);
      if (Number.isNaN(lat) || Number.isNaN(lng)) return;

      const isPickup = pin.type === 'pickup';
      const isSelected = pin.id === selectedPinId;
      const bgColor = pin.done
        ? '#10b981'
        : isPickup
        ? '#f59e0b'
        : '#0ea5e9';
      const badgeLetter = pin.done ? '✓' : isPickup ? 'O' : 'K';
      const shortTitle = escapeHtml(
        pin.name ||
          (pin.city || '').split(',')[0].replace(' (DE)', '').replace(' (NL)', '')
      );

      const iconHtml = `
        <div style="display:flex;align-items:center;gap:5px;transform:translate(-14px,-14px);white-space:nowrap;opacity:${
          pin.done ? 0.65 : 1
        };">
          <div style="width:28px;height:28px;border-radius:9999px;background:${bgColor};color:#0f172a;font-weight:900;font-size:13px;display:flex;align-items:center;justify-content:center;border:${
            isSelected ? '3px solid #ffffff' : '2px solid #0f172a'
          };box-shadow:0 3px 10px rgba(0,0,0,0.45);">
            ${badgeLetter}
          </div>
          <div style="background:rgba(15,23,42,0.92);color:#f8fafc;padding:3px 8px;border-radius:8px;font-size:11px;font-weight:700;border:1px solid ${bgColor};box-shadow:0 2px 8px rgba(0,0,0,0.4);">
            ${shortTitle}
          </div>
        </div>
      `;

      const markerIcon = L.divIcon({
        className: 'audio-klasyki-pin',
        html: iconHtml,
        iconSize: [28, 28],
        iconAnchor: [14, 14],
      });

      const marker = L.marker([lat, lng], {
        icon: markerIcon,
        zIndexOffset: isSelected ? 1000 : isPickup ? 500 : 600,
      }).addTo(layer);

      const mapsHref = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
        pin.city || `${lat},${lng}`
      )}`;

      const popupHtml = `
        <div style="min-width:190px;font-family:sans-serif;color:#0f172a;">
          <div style="font-size:11px;font-weight:800;text-transform:uppercase;color:${
            isPickup ? '#b45309' : '#0369a1'
          };">
            ${isPickup ? 'Odbiór towaru' : 'Kierowca'}${
              pin.done ? ' (Zakończone)' : ''
            }
          </div>
          ${
            pin.name
              ? `<div style="font-size:14px;font-weight:800;margin-top:2px;">${escapeHtml(
                  pin.name
                )}</div>`
              : ''
          }
          <div style="font-size:12px;font-weight:700;margin-top:2px;">${escapeHtml(
            pin.city
          )}</div>
          ${
            pin.phone
              ? `<div style="font-size:12px;margin-top:4px;"><a href="tel:${escapeHtml(
                  pin.phone.replace(/\s+/g, '')
                )}" style="color:#047857;font-weight:700;text-decoration:none;">Tel: ${escapeHtml(
                  pin.phone
                )}</a></div>`
              : ''
          }
          ${
            pin.description
              ? `<div style="font-size:11px;color:#334155;margin-top:4px;">${escapeHtml(
                  pin.description
                )}</div>`
              : ''
          }
          <div style="margin-top:8px;">
            <a href="${mapsHref}" target="_blank" rel="noopener noreferrer" style="display:inline-block;background:#0ea5e9;color:#ffffff;padding:4px 8px;border-radius:6px;font-size:11px;font-weight:700;text-decoration:none;">
              Nawiguj w Google Maps →
            </a>
          </div>
        </div>
      `;

      marker.bindPopup(popupHtml);
      marker.on('click', () => {
        if (onSelectPin) onSelectPin(pin.id);
      });
    });

    // Znacznik miejsca klikniętego na mapie dla nowego punktu
    if (draftPin && !Number.isNaN(Number(draftPin.lat))) {
      const draftIcon = L.divIcon({
        className: 'audio-klasyki-draft-pin',
        html: `<div style="width:20px;height:20px;border-radius:9999px;border:3px dashed #ffffff;background:rgba(245,158,11,0.45);box-shadow:0 0 10px rgba(0,0,0,0.6);transform:translate(-10px,-10px);"></div>`,
        iconSize: [20, 20],
        iconAnchor: [10, 10],
      });
      L.marker([Number(draftPin.lat), Number(draftPin.lng)], {
        icon: draftIcon,
        interactive: false,
      }).addTo(layer);
    }
  }, [leafletReady, pins, selectedPinId, draftPin]);

  // Płynne wyśrodkowanie na wybranym punkcie po kliknięciu z listy
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !selectedPinId) return;
    const found = pins.find((p) => p.id === selectedPinId);
    if (found && !Number.isNaN(Number(found.lat))) {
      map.flyTo([Number(found.lat), Number(found.lng)], Math.max(map.getZoom(), 9), {
        duration: 0.7,
      });
    }
  }, [selectedPinId]);

  // Dopasowanie widoku mapy do wszystkich zapisanych kierowców i odbiorów
  useEffect(() => {
    const map = mapRef.current;
    const L = window.L;
    if (!map || !L || pins.length === 0) return;
    const validCoords = pins
      .filter((p) => !Number.isNaN(Number(p.lat)) && !Number.isNaN(Number(p.lng)))
      .map((p) => [Number(p.lat), Number(p.lng)]);
    if (validCoords.length === 1) {
      map.setView(validCoords[0], 9);
    } else if (validCoords.length > 1) {
      map.fitBounds(L.latLngBounds(validCoords), { padding: [55, 55], maxZoom: 11 });
    }
  }, [leafletReady, fitTrigger]);

  return (
    <div className="relative w-full h-[500px] sm:h-[620px] bg-slate-950">
      <div ref={containerRef} className="w-full h-full z-10" />
      {!leafletReady && (
        <div className="absolute inset-0 flex items-center justify-center bg-slate-950 text-slate-300 text-sm">
          Ładowanie dużej mapy kierowców i odbiorów...
        </div>
      )}
    </div>
  );
}

// Przykładowe dane startowe (widoczne przy pierwszym uruchomieniu)
const DEFAULT_ITEMS = [
  {
    id: 'item-1',
    name: 'Technics SB-7000 (Para)',
    category: 'Kolumny',
    date: '2026-10-12',
    buyPrice: 1800,
    repairCost: 350,
    transportCost: 150,
    adCost: 30,
    sellPrice: 3400,
    notes: 'Regeneracja zawieszeń, kupione w Dortmundzie',
  },
  {
    id: 'item-2',
    name: 'Pioneer SX-950',
    category: 'Wzmacniacze',
    date: '2026-10-25',
    buyPrice: 2200,
    repairCost: 400,
    transportCost: 120,
    adCost: 25,
    sellPrice: 3950,
    notes: 'Przegląd końcówki mocy + czyszczenie potencjometrów',
  },
  {
    id: 'item-3',
    name: 'JBL L100 Century',
    category: 'Kolumny',
    date: '2026-11-04',
    buyPrice: 2900,
    repairCost: 250,
    transportCost: 180,
    adCost: 0,
    sellPrice: null,
    notes: 'W trakcie renowacji obudowy fornir orzech',
  },
  {
    id: 'item-4',
    name: 'Marantz 2270',
    category: 'Wzmacniacze',
    date: '2026-11-09',
    buyPrice: 2400,
    repairCost: 150,
    transportCost: 140,
    adCost: 40,
    sellPrice: 3700,
    notes: 'Odbiór Eindhoven, wymienione podświetlenie LED',
  },
];

const DEFAULT_PINS = [
  {
    id: 'pin-1',
    type: 'pickup',
    city: 'Eindhoven (NL)',
    phone: '+31 6 1234 5678',
    description: '2x Kolumny Canton GLE 100 + wzmacniacz Sony TA-F70',
    lat: 51.4416,
    lng: 5.4697,
    done: false,
    createdAt: '2026-11-11',
  },
  {
    id: 'pin-2',
    type: 'pickup',
    city: 'Dortmund (DE)',
    phone: '+49 170 9876543',
    description: 'Zestaw Vintage Philips + gramofon Dual 701 (opłacone)',
    lat: 51.5136,
    lng: 7.4653,
    done: false,
    createdAt: '2026-11-12',
  },
  {
    id: 'pin-3',
    type: 'driver',
    city: 'Venlo (NL)',
    phone: '+48 501 234 567',
    description: 'Kierowca Marek – trasa powrotna A40 / A2',
    lat: 51.3704,
    lng: 6.1724,
    done: false,
    createdAt: '2026-11-12',
  },
];

const DEFAULT_OTHER_INCOMES = [
  {
    id: 'inc-1',
    title: 'Sprzedaż maskownic i kabli DIN (Facebook Marketplace)',
    source: 'Facebook Marketplace',
    date: '2026-10-18',
    amount: 480,
    cost: 50,
  },
  {
    id: 'inc-2',
    title: 'Przegląd i czyszczenie wzmacniacza dla klienta z grupy FB',
    source: 'Grupy Facebook',
    date: '2026-11-06',
    amount: 350,
    cost: 40,
  },
];

const DEFAULT_ADS = [
  {
    id: 'ad-1',
    title: 'Ogłoszenie: Kolumny Vintage z Niemiec i Holandii',
    portal: 'Facebook Marketplace',
    leads: 34,
    salesCount: 6,
    budget: 0,
    notes: 'Najwięcej pytań wieczorami po 19:00',
  },
  {
    id: 'ad-2',
    title: 'Post w grupie: Audio Vintage Polska',
    portal: 'Grupy Facebook',
    leads: 21,
    salesCount: 4,
    budget: 0,
    notes: 'Bardzo konkretni klienci',
  },
  {
    id: 'ad-3',
    title: 'Wyróżnione ogłoszenie wzmacniacze',
    portal: 'OLX',
    leads: 14,
    salesCount: 2,
    budget: 65,
    notes: 'Dobra widoczność w weekendy',
  },
];

function loadSavedData() {
  try {
    // 0. Sprawdź, czy otwarto krótki link z konfiguracją Firebase (#fb=...)
    if (typeof window !== 'undefined' && window.location.hash.includes('fb=')) {
      const fbPart = window.location.hash.split('fb=')[1]?.split('&')[0];
      if (fbPart) {
        const decodedFb = decodeDataFromUrl(fbPart);
        if (decodedFb && decodedFb.projectId) {
          localStorage.setItem(FIREBASE_CFG_KEY, JSON.stringify(decodedFb));
        }
        window.history.replaceState({}, '', window.location.pathname);
      }
    }

    // 1. Sprawdź, czy otwarto link przesłany z komputera/telefonu (#data=...)
    if (typeof window !== 'undefined' && window.location.hash.includes('data=')) {
      const hashPart = window.location.hash.split('data=')[1]?.split('&')[0];
      if (hashPart) {
        const decoded = decodeDataFromUrl(hashPart);
        if (decoded && typeof decoded === 'object') {
          const existingRaw = localStorage.getItem(STORAGE_KEY);
          const existing = existingRaw ? JSON.parse(existingRaw) : {};
          const hasPayload =
            Array.isArray(decoded.items) ||
            Array.isArray(decoded.pins) ||
            Array.isArray(decoded.otherIncomes) ||
            Array.isArray(decoded.ads);
          const cleanData = {
            items: Array.isArray(decoded.items)
              ? decoded.items
              : Array.isArray(existing.items)
              ? existing.items
              : DEFAULT_ITEMS,
            pins: Array.isArray(decoded.pins)
              ? decoded.pins
              : Array.isArray(existing.pins)
              ? existing.pins
              : DEFAULT_PINS,
            otherIncomes: Array.isArray(decoded.otherIncomes)
              ? decoded.otherIncomes
              : Array.isArray(existing.otherIncomes)
              ? existing.otherIncomes
              : DEFAULT_OTHER_INCOMES,
            ads: Array.isArray(decoded.ads)
              ? decoded.ads
              : Array.isArray(existing.ads)
              ? existing.ads
              : DEFAULT_ADS,
          };
          localStorage.setItem(STORAGE_KEY, JSON.stringify(cleanData));
          if (decoded.fbConfig && decoded.fbConfig.projectId) {
            localStorage.setItem(
              FIREBASE_CFG_KEY,
              JSON.stringify(decoded.fbConfig)
            );
          }
          window.history.replaceState({}, '', window.location.pathname);
          return {
            ...cleanData,
            fromLink: true,
            hasImportedPayload: hasPayload,
          };
        }
      }
    }

    // 2. Wczytaj zapis z pamięci urządzenia
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        items: Array.isArray(parsed.items) ? parsed.items : DEFAULT_ITEMS,
        pins: Array.isArray(parsed.pins) ? parsed.pins : DEFAULT_PINS,
        otherIncomes: Array.isArray(parsed.otherIncomes)
          ? parsed.otherIncomes
          : DEFAULT_OTHER_INCOMES,
        ads: Array.isArray(parsed.ads) ? parsed.ads : DEFAULT_ADS,
        fromLink: false,
        hasImportedPayload: false,
      };
    }
  } catch {
    // Ignoruj błąd odczytu localStorage
  }
  return {
    items: DEFAULT_ITEMS,
    pins: DEFAULT_PINS,
    otherIncomes: DEFAULT_OTHER_INCOMES,
    ads: DEFAULT_ADS,
    fromLink: false,
    hasImportedPayload: false,
  };
}

export default function App() {
  // Automatyczne ładowanie Tailwind CSS, jeśli nie ma go w index.html
  useEffect(() => {
    if (
      typeof document !== 'undefined' &&
      !document.getElementById('tailwind-cdn-script') &&
      !window.tailwind
    ) {
      const script = document.createElement('script');
      script.id = 'tailwind-cdn-script';
      script.src = 'https://cdn.tailwindcss.com';
      document.head.appendChild(script);
    }
  }, []);

  const savedData = useMemo(() => loadSavedData(), []);

  // Główny stan aplikacji
  const [activeTab, setActiveTab] = useState('inventory'); // 'inventory' | 'map' | 'other' | 'ads'
  const [items, setItems] = useState(savedData.items);
  const [pins, setPins] = useState(savedData.pins);
  const [otherIncomes, setOtherIncomes] = useState(savedData.otherIncomes);
  const [ads, setAds] = useState(savedData.ads);

  // Powiadomienie w aplikacji (zamiast alert/confirm)
  const [toast, setToast] = useState(null);
  const showToast = (message, type = 'success') => {
    setToast({ message, type });
    setTimeout(() => {
      setToast((prev) => (prev && prev.message === message ? null : prev));
    }, 3500);
  };

  useEffect(() => {
    if (savedData.fromLink) {
      showToast('Wczytano najnowsze dane z przesłanego linku!');
    }
  }, [savedData.fromLink]);

  // Filtry okresu (Rok i Miesiąc) oraz podwidok rozbicia
  const [selectedYear, setSelectedYear] = useState('ALL');
  const [selectedMonth, setSelectedMonth] = useState('ALL');
  const [inventorySubView, setInventorySubView] = useState('list'); // 'list' | 'breakdown'

  // Filtry tabeli sprzętu
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('Wszystkie');
  const [statusFilter, setStatusFilter] = useState('Wszystkie');

  // Edycja ceny sprzedaży/kosztów bezpośrednio na liście
  const [editingItemId, setEditingItemId] = useState(null);
  const [editSellValue, setEditSellValue] = useState('');
  const [editRepairValue, setEditRepairValue] = useState('');
  const [editTransportValue, setEditTransportValue] = useState('');
  const [editAdValue, setEditAdValue] = useState('');

  // Formularz nowego sprzętu
  const todayStr = new Date().toISOString().slice(0, 10);
  const [newItem, setNewItem] = useState({
    name: '',
    category: 'Kolumny',
    date: todayStr,
    buyPrice: '',
    repairCost: '',
    transportCost: '',
    adCost: '',
    sellPrice: '',
    notes: '',
  });

  // Stan mapy DE / NL i Google Maps
  const [mapMode, setMapMode] = useState('all'); // 'all' (Duża mapa wszystkich punktów) | 'google' (Konto Google Maps)
  const [leafletStyle, setLeafletStyle] = useState('road'); // 'road' | 'satellite'
  const [fitBoundsTrigger, setFitBoundsTrigger] = useState(0);
  const [googleZoom, setGoogleZoom] = useState(11);
  const [googleMapType, setGoogleMapType] = useState('m'); // 'm' = drogowa, 'k' = satelita
  const [googleOverview, setGoogleOverview] = useState(false);
  const [googleMyMapUrl, setGoogleMyMapUrl] = useState(() =>
    loadSavedGoogleMyMapUrl()
  );
  const [showMyMapConfig, setShowMyMapConfig] = useState(false);
  const [myMapInput, setMyMapInput] = useState('');
  const [pinFilter, setPinFilter] = useState('all'); // 'all' | 'driver' | 'pickup'
  const [isGeocoding, setIsGeocoding] = useState(false);
  const [selectedPinId, setSelectedPinId] = useState(
    savedData.pins[0]?.id || null
  );
  const [newPin, setNewPin] = useState({
    type: 'pickup',
    name: '',
    city: 'Dortmund (DE)',
    phone: '',
    description: '',
    lat: 51.5136,
    lng: 7.4653,
    coordsManuallySet: false,
  });

  // Edycja zapisanego punktu odbioru / kierowcy
  const [editingPinId, setEditingPinId] = useState(null);
  const [editPinForm, setEditPinForm] = useState({
    type: 'pickup',
    name: '',
    city: '',
    phone: '',
    description: '',
  });

  // Formularz innych przychodów
  const [newIncome, setNewIncome] = useState({
    title: '',
    source: 'Facebook Marketplace',
    date: todayStr,
    amount: '',
    cost: '',
  });

  // Formularz reklam
  const [newAd, setNewAd] = useState({
    title: '',
    portal: 'Facebook Marketplace',
    leads: '1',
    salesCount: '0',
    budget: '0',
    notes: '',
  });

  // Modal kopii zapasowej
  const [showBackupModal, setShowBackupModal] = useState(false);
  const [importText, setImportText] = useState('');

  // Automatyczna synchronizacja z Firebase (wklejony kod z punktu 4)
  const [fbConfig, setFbConfig] = useState(() => loadSavedFirebaseConfig());
  const [fbStatus, setFbStatus] = useState('disconnected'); // 'disconnected' | 'connecting' | 'connected' | 'error'
  const [fbErrorMsg, setFbErrorMsg] = useState('');
  const [lastSyncTime, setLastSyncTime] = useState(null);
  const [showCloudModal, setShowCloudModal] = useState(false);
  const [fbInputText, setFbInputText] = useState('');
  const firestoreRef = useRef(null);
  const isRemoteUpdateRef = useRef(false);
  const justImportedFromLinkRef = useRef(Boolean(savedData.hasImportedPayload));
  const latestDataRef = useRef({ items, pins, otherIncomes, ads });

  useEffect(() => {
    latestDataRef.current = { items, pins, otherIncomes, ads };
  }, [items, pins, otherIncomes, ads]);

  // Obsługa wklejenia linku #data=... do już otwartej karty w przeglądarce
  useEffect(() => {
    const handleHashChange = () => {
      if (window.location.hash.includes('fb=')) {
        const fbPart = window.location.hash.split('fb=')[1]?.split('&')[0];
        const decodedFb = fbPart ? decodeDataFromUrl(fbPart) : null;
        if (decodedFb && decodedFb.projectId) {
          localStorage.setItem(FIREBASE_CFG_KEY, JSON.stringify(decodedFb));
          setFbConfig(decodedFb);
          window.history.replaceState({}, '', window.location.pathname);
          showToast('Połączono telefon z bazą Firebase!');
        }
        return;
      }
      if (!window.location.hash.includes('data=')) return;
      const imported = loadSavedData();
      if (imported.fromLink) {
        justImportedFromLinkRef.current = Boolean(imported.hasImportedPayload);
        setItems(imported.items);
        setPins(imported.pins);
        setOtherIncomes(imported.otherIncomes);
        setAds(imported.ads);
        const updatedCfg = loadSavedFirebaseConfig();
        if (updatedCfg) setFbConfig(updatedCfg);

        const { docRef, setDoc } = firestoreRef.current || {};
        if (docRef && setDoc && imported.hasImportedPayload) {
          justImportedFromLinkRef.current = false;
          setDoc(docRef, {
            items: imported.items,
            pins: imported.pins,
            otherIncomes: imported.otherIncomes,
            ads: imported.ads,
            updatedAt: Date.now(),
          }).catch(() => {});
        }
        showToast('Wczytano zaktualizowane dane z przesłanego linku!');
      }
    };

    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, []);

  // Połączenie na żywo z bazą Firebase Firestore (bez instalowania pakietów)
  useEffect(() => {
    if (!fbConfig || !fbConfig.apiKey || !fbConfig.projectId) {
      setFbStatus('disconnected');
      firestoreRef.current = null;
      return;
    }

    let unsubscribe = null;
    let cancelled = false;
    setFbStatus('connecting');
    setFbErrorMsg('');

    (async () => {
      try {
        const appMod = await import(
          /* @vite-ignore */ 'https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js'
        );
        const fsMod = await import(
          /* @vite-ignore */ 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js'
        );

        if (cancelled) return;

        const existingApps = appMod.getApps();
        const fbApp =
          existingApps.length > 0
            ? existingApps[0]
            : appMod.initializeApp(fbConfig);
        const db = fsMod.getFirestore(fbApp);
        const docRef = fsMod.doc(db, 'audio_klasyki_sync', 'main_workspace');

        firestoreRef.current = { db, docRef, setDoc: fsMod.setDoc };

        unsubscribe = fsMod.onSnapshot(
          docRef,
          (snap) => {
            if (cancelled) return;
            setFbStatus('connected');
            setFbErrorMsg('');
            setLastSyncTime(new Date().toLocaleTimeString('pl-PL'));

            if (snap.exists()) {
              // Jeśli właśnie otwarto link z nowymi danymi, wyślij je do chmury zamiast nadpisywać
              if (justImportedFromLinkRef.current) {
                justImportedFromLinkRef.current = false;
                fsMod.setDoc(docRef, {
                  ...latestDataRef.current,
                  updatedAt: Date.now(),
                });
                return;
              }
              const remote = snap.data();
              isRemoteUpdateRef.current = true;
              if (Array.isArray(remote.items)) setItems(remote.items);
              if (Array.isArray(remote.pins)) setPins(remote.pins);
              if (Array.isArray(remote.otherIncomes))
                setOtherIncomes(remote.otherIncomes);
              if (Array.isArray(remote.ads)) setAds(remote.ads);
              if (typeof remote.googleMyMapUrl === 'string') {
                setGoogleMyMapUrl(remote.googleMyMapUrl);
                try {
                  localStorage.setItem(GOOGLE_MY_MAP_KEY, remote.googleMyMapUrl);
                } catch {
                  // Ignoruj
                }
              }
              setTimeout(() => {
                isRemoteUpdateRef.current = false;
              }, 300);
            } else {
              justImportedFromLinkRef.current = false;
              fsMod.setDoc(docRef, {
                ...latestDataRef.current,
                googleMyMapUrl: loadSavedGoogleMyMapUrl(),
                updatedAt: Date.now(),
              });
            }
          },
          (err) => {
            if (cancelled) return;
            setFbStatus('error');
            setFbErrorMsg(
              err?.message?.includes('permission')
                ? 'W Firebase włącz bazę w trybie testowym (Start in test mode).'
                : 'Włącz w Firebase po lewej: Build -> Firestore Database -> Create database.'
            );
          }
        );
      } catch {
        if (!cancelled) {
          setFbStatus('error');
          setFbErrorMsg('Niepoprawny kod z Firebase. Skopiuj całą ramkę z pkt 4.');
        }
      }
    })();

    return () => {
      cancelled = true;
      if (typeof unsubscribe === 'function') unsubscribe();
    };
  }, [fbConfig]);

  // Automatyczne wysyłanie zmian do Firebase
  useEffect(() => {
    if (
      fbStatus !== 'connected' ||
      !firestoreRef.current ||
      isRemoteUpdateRef.current
    ) {
      return;
    }
    const timer = setTimeout(() => {
      const { docRef, setDoc } = firestoreRef.current || {};
      if (docRef && setDoc) {
        setDoc(docRef, {
          items,
          pins,
          otherIncomes,
          ads,
          googleMyMapUrl,
          updatedAt: Date.now(),
        })
          .then(() => setLastSyncTime(new Date().toLocaleTimeString('pl-PL')))
          .catch(() => {});
      }
    }, 150);
    return () => clearTimeout(timer);
  }, [items, pins, otherIncomes, ads, googleMyMapUrl, fbStatus]);

  const handleSaveFirebaseConfig = () => {
    const parsed = parseFirebaseConfig(fbInputText);
    if (!parsed) {
      showToast(
        'Nie znaleziono danych. Skopiuj całą ramkę firebaseConfig z punktu 4.',
        'error'
      );
      return;
    }
    localStorage.setItem(FIREBASE_CFG_KEY, JSON.stringify(parsed));
    setFbConfig(parsed);
    setFbInputText('');
    setShowCloudModal(false);
    showToast('Zapisano połączenie z Firebase! Łączenie z bazą...');
  };

  // Generowanie linku zawierającego wszystkie aktualne dane (oraz konfigurację Firebase)
  const getShareableDataLink = () => {
    if (typeof window === 'undefined') return '';
    const baseUrl = `${window.location.origin}${window.location.pathname}`;
    if (fbConfig && fbConfig.projectId) {
      const encodedFb = encodeDataToUrl(fbConfig);
      return encodedFb ? `${baseUrl}#fb=${encodedFb}` : baseUrl;
    }
    const encoded = encodeDataToUrl({
      items,
      pins,
      otherIncomes,
      ads,
    });
    return encoded ? `${baseUrl}#data=${encoded}` : baseUrl;
  };

  // Automatyczny zapis lokalny w przeglądarce
  useEffect(() => {
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({ items, pins, otherIncomes, ads })
      );
    } catch {
      // Ignoruj błędy zapisu w trybie prywatnym
    }
  }, [items, pins, otherIncomes, ads]);

  // ==========================================================================
  // OBLICZENIA FINANSOWE (MIESIĄCE, LATA, PODSUMOWANIA)
  // ==========================================================================
  const availableYears = useMemo(() => {
    const yearsSet = new Set([new Date().getFullYear().toString()]);
    items.forEach((item) => {
      if (item.date && item.date.length >= 4) yearsSet.add(item.date.slice(0, 4));
    });
    otherIncomes.forEach((inc) => {
      if (inc.date && inc.date.length >= 4) yearsSet.add(inc.date.slice(0, 4));
    });
    return Array.from(yearsSet).sort((a, b) => b.localeCompare(a));
  }, [items, otherIncomes]);

  const matchesPeriod = (dateStr) => {
    if (!dateStr) return selectedYear === 'ALL' && selectedMonth === 'ALL';
    const y = dateStr.slice(0, 4);
    const m = dateStr.slice(5, 7);
    if (selectedYear !== 'ALL' && y !== selectedYear) return false;
    if (selectedMonth !== 'ALL' && m !== selectedMonth) return false;
    return true;
  };

  const periodItems = useMemo(
    () => items.filter((item) => matchesPeriod(item.date)),
    [items, selectedYear, selectedMonth]
  );

  const periodOtherIncomes = useMemo(
    () => otherIncomes.filter((inc) => matchesPeriod(inc.date)),
    [otherIncomes, selectedYear, selectedMonth]
  );

  const filteredItems = useMemo(() => {
    return periodItems.filter((item) => {
      const matchesSearch =
        item.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
        (item.notes || '').toLowerCase().includes(searchQuery.toLowerCase());
      const matchesCat =
        categoryFilter === 'Wszystkie' || item.category === categoryFilter;
      const isSold = item.sellPrice !== null && item.sellPrice !== '';
      const matchesStat =
        statusFilter === 'Wszystkie' ||
        (statusFilter === 'Sprzedane' && isSold) ||
        (statusFilter === 'Na stanie' && !isSold);
      return matchesSearch && matchesCat && matchesStat;
    });
  }, [periodItems, searchQuery, categoryFilter, statusFilter]);

  const periodStats = useMemo(() => {
    let totalBuy = 0;
    let totalRepair = 0;
    let totalTransport = 0;
    let totalAd = 0;
    let totalSell = 0;
    let realizedProfit = 0;
    let stockValue = 0;
    let soldCount = 0;
    let stockCount = 0;

    periodItems.forEach((item) => {
      const buy = Number(item.buyPrice) || 0;
      const rep = Number(item.repairCost) || 0;
      const trans = Number(item.transportCost) || 0;
      const ad = Number(item.adCost) || 0;
      const allCosts = buy + rep + trans + ad;

      totalBuy += buy;
      totalRepair += rep;
      totalTransport += trans;
      totalAd += ad;

      if (item.sellPrice !== null && item.sellPrice !== '') {
        const sell = Number(item.sellPrice) || 0;
        totalSell += sell;
        realizedProfit += sell - allCosts;
        soldCount += 1;
      } else {
        stockValue += allCosts;
        stockCount += 1;
      }
    });

    const otherProfit = periodOtherIncomes.reduce(
      (sum, inc) => sum + ((Number(inc.amount) || 0) - (Number(inc.cost) || 0)),
      0
    );

    return {
      totalBuy,
      totalRepair,
      totalTransport,
      totalAd,
      totalExtraCosts: totalRepair + totalTransport + totalAd,
      totalSell,
      realizedProfit,
      stockValue,
      soldCount,
      stockCount,
      otherProfit,
    };
  }, [periodItems, periodOtherIncomes]);

  // Łączny zysk netto ze wszystkich okresów (w nagłówku)
  const totalCombinedProfit = useMemo(() => {
    const equipProfit = items.reduce((sum, item) => {
      if (item.sellPrice === null || item.sellPrice === '') return sum;
      return (
        sum +
        ((Number(item.sellPrice) || 0) -
          (Number(item.buyPrice) || 0) -
          (Number(item.repairCost) || 0) -
          (Number(item.transportCost) || 0) -
          (Number(item.adCost) || 0))
      );
    }, 0);
    const otherNet = otherIncomes.reduce(
      (sum, inc) => sum + ((Number(inc.amount) || 0) - (Number(inc.cost) || 0)),
      0
    );
    return equipProfit + otherNet;
  }, [items, otherIncomes]);

  // Rozbicie na Lata i Miesiące
  const { yearlyBreakdown, monthlyBreakdown } = useMemo(() => {
    const yearMap = new Map();
    const monthMap = new Map();

    const ensureYear = (y) => {
      if (!yearMap.has(y)) {
        yearMap.set(y, {
          year: y,
          buy: 0,
          repair: 0,
          transport: 0,
          ad: 0,
          sell: 0,
          equipProfit: 0,
          otherProfit: 0,
          boughtCount: 0,
          soldCount: 0,
        });
      }
      return yearMap.get(y);
    };

    const ensureMonth = (ym) => {
      if (!monthMap.has(ym)) {
        const [y, m] = ym.split('-');
        const monthIdx = Math.max(0, Math.min(11, parseInt(m, 10) - 1));
        monthMap.set(ym, {
          ym,
          year: y,
          month: m,
          label: `${MONTH_NAMES_PL[monthIdx]} ${y}`,
          buy: 0,
          repair: 0,
          transport: 0,
          ad: 0,
          sell: 0,
          equipProfit: 0,
          otherProfit: 0,
          boughtCount: 0,
          soldCount: 0,
        });
      }
      return monthMap.get(ym);
    };

    items.forEach((item) => {
      const d = item.date || todayStr;
      const y = d.slice(0, 4);
      const ym = d.slice(0, 7);
      const buy = Number(item.buyPrice) || 0;
      const rep = Number(item.repairCost) || 0;
      const trans = Number(item.transportCost) || 0;
      const ad = Number(item.adCost) || 0;
      const isSold = item.sellPrice !== null && item.sellPrice !== '';
      const sell = isSold ? Number(item.sellPrice) || 0 : 0;
      const profit = isSold ? sell - buy - rep - trans - ad : 0;

      const yObj = ensureYear(y);
      yObj.buy += buy;
      yObj.repair += rep;
      yObj.transport += trans;
      yObj.ad += ad;
      yObj.sell += sell;
      yObj.equipProfit += profit;
      yObj.boughtCount += 1;
      if (isSold) yObj.soldCount += 1;

      const mObj = ensureMonth(ym);
      mObj.buy += buy;
      mObj.repair += rep;
      mObj.transport += trans;
      mObj.ad += ad;
      mObj.sell += sell;
      mObj.equipProfit += profit;
      mObj.boughtCount += 1;
      if (isSold) mObj.soldCount += 1;
    });

    otherIncomes.forEach((inc) => {
      const d = inc.date || todayStr;
      const y = d.slice(0, 4);
      const ym = d.slice(0, 7);
      const net = (Number(inc.amount) || 0) - (Number(inc.cost) || 0);

      ensureYear(y).otherProfit += net;
      ensureMonth(ym).otherProfit += net;
    });

    const yearly = Array.from(yearMap.values()).sort((a, b) =>
      b.year.localeCompare(a.year)
    );
    const monthly = Array.from(monthMap.values())
      .filter((m) => selectedYear === 'ALL' || m.year === selectedYear)
      .sort((a, b) => b.ym.localeCompare(a.ym));

    return { yearlyBreakdown: yearly, monthlyBreakdown: monthly };
  }, [items, otherIncomes, selectedYear, todayStr]);

  // ==========================================================================
  // AKCJE: SPRZĘT
  // ==========================================================================
  const handleAddItem = (e) => {
    e.preventDefault();
    if (!newItem.name.trim()) {
      showToast('Wpisz nazwę kolumn, wzmacniacza lub sprzętu.', 'error');
      return;
    }
    const created = {
      id: `item-${Date.now()}`,
      name: newItem.name.trim(),
      category: newItem.category,
      date: newItem.date || todayStr,
      buyPrice: Number(newItem.buyPrice) || 0,
      repairCost: Number(newItem.repairCost) || 0,
      transportCost: Number(newItem.transportCost) || 0,
      adCost: Number(newItem.adCost) || 0,
      sellPrice:
        newItem.sellPrice === '' ? null : Number(newItem.sellPrice) || 0,
      notes: newItem.notes.trim(),
    };
    setItems((prev) => [created, ...prev]);
    setNewItem({
      name: '',
      category: newItem.category,
      date: newItem.date || todayStr,
      buyPrice: '',
      repairCost: '',
      transportCost: '',
      adCost: '',
      sellPrice: '',
      notes: '',
    });
    showToast(`Dodano "${created.name}" do ewidencji.`);
  };

  const handleDeleteItem = (id) => {
    setItems((prev) => prev.filter((it) => it.id !== id));
    showToast('Usunięto pozycję z magazynu.');
  };

  const startEditItem = (item) => {
    setEditingItemId(item.id);
    setEditSellValue(
      item.sellPrice !== null && item.sellPrice !== ''
        ? String(item.sellPrice)
        : ''
    );
    setEditRepairValue(String(item.repairCost || 0));
    setEditTransportValue(String(item.transportCost || 0));
    setEditAdValue(String(item.adCost || 0));
  };

  const saveEditItem = (id) => {
    setItems((prev) =>
      prev.map((it) => {
        if (it.id !== id) return it;
        return {
          ...it,
          repairCost: Number(editRepairValue) || 0,
          transportCost: Number(editTransportValue) || 0,
          adCost: Number(editAdValue) || 0,
          sellPrice:
            editSellValue.trim() === '' ? null : Number(editSellValue) || 0,
        };
      })
    );
    setEditingItemId(null);
    showToast('Zaktualizowano kwoty pozycji.');
  };

  // ==========================================================================
  // AKCJE: MAPA DE / NL I GOOGLE MAPS
  // ==========================================================================
  const handleMapClickCoords = (lat, lng) => {
    let nearest = DE_NL_CITIES[0];
    let minDist = Infinity;
    DE_NL_CITIES.forEach((c) => {
      const d = Math.hypot(c.lat - lat, c.lng - lng);
      if (d < minDist) {
        minDist = d;
        nearest = c;
      }
    });

    setNewPin((prev) => ({
      ...prev,
      lat,
      lng,
      coordsManuallySet: true,
      city:
        minDist < 0.35
          ? nearest.name
          : `Punkt (${lat.toFixed(4)}, ${lng.toFixed(4)})`,
    }));
    showToast('Zaznaczono punkt na mapie! Uzupełnij opis poniżej i kliknij Zapisz.');
  };

  const handleSelectCityPreset = (cityName) => {
    const found = DE_NL_CITIES.find((c) => c.name === cityName);
    if (found) {
      setNewPin((prev) => ({
        ...prev,
        city: found.name,
        lat: found.lat,
        lng: found.lng,
        coordsManuallySet: true,
      }));
    }
  };

  const handleAddPin = async (e) => {
    e.preventDefault();
    if (!newPin.city.trim()) {
      showToast('Podaj miasto, adres lub kod pocztowy punktu.', 'error');
      return;
    }

    let finalLat = Number(newPin.lat) || 51.5136;
    let finalLng = Number(newPin.lng) || 7.4653;

    // Jeśli użytkownik wpisał adres ręcznie, wyszukaj jego dokładne położenie na mapie
    if (!newPin.coordsManuallySet) {
      setIsGeocoding(true);
      const geo = await geocodeAddress(newPin.city);
      setIsGeocoding(false);
      if (geo) {
        finalLat = geo.lat;
        finalLng = geo.lng;
      }
    }

    const created = {
      id: `pin-${Date.now()}`,
      type: newPin.type,
      name: newPin.name.trim(),
      city: newPin.city.trim(),
      phone: newPin.phone.trim(),
      description:
        newPin.description.trim() ||
        (newPin.type === 'pickup'
          ? 'Odbiór sprzętu audio'
          : 'Kierowca w trasie'),
      lat: finalLat,
      lng: finalLng,
      done: false,
      createdAt: todayStr,
    };
    setPins((prev) => [created, ...prev]);
    setSelectedPinId(created.id);
    setGoogleOverview(false);
    setNewPin((prev) => ({
      ...prev,
      name: '',
      phone: '',
      description: '',
      coordsManuallySet: false,
    }));
    showToast(
      `Dodano na mapę: ${created.name ? `${created.name} (${created.city})` : created.city}`
    );
  };

  const startEditPin = (pin) => {
    setEditingPinId(pin.id);
    setEditPinForm({
      type: pin.type || 'pickup',
      name: pin.name || '',
      city: pin.city || '',
      phone: pin.phone || '',
      description: pin.description || '',
    });
  };

  const saveEditPin = async (id) => {
    if (!editPinForm.city.trim()) {
      showToast('Miasto lub adres nie może być puste.', 'error');
      return;
    }
    const existing = pins.find((p) => p.id === id);
    let updatedLat = existing?.lat ?? 51.5136;
    let updatedLng = existing?.lng ?? 7.4653;

    // Jeśli zmieniono adres, zaktualizuj położenie pinezki na dużej mapie
    if (existing && editPinForm.city.trim() !== existing.city) {
      setIsGeocoding(true);
      const geo = await geocodeAddress(editPinForm.city);
      setIsGeocoding(false);
      if (geo) {
        updatedLat = geo.lat;
        updatedLng = geo.lng;
      }
    }

    setPins((prev) =>
      prev.map((p) =>
        p.id === id
          ? {
              ...p,
              type: editPinForm.type,
              name: editPinForm.name.trim(),
              city: editPinForm.city.trim(),
              phone: editPinForm.phone.trim(),
              description: editPinForm.description.trim(),
              lat: updatedLat,
              lng: updatedLng,
            }
          : p
      )
    );
    setEditingPinId(null);
    setGoogleOverview(false);
    showToast('Zaktualizowano dane punktu / kierowcy.');
  };

  const handleSaveGoogleMyMap = () => {
    const parsed = parseGoogleMyMapsEmbedUrl(myMapInput);
    if (!parsed) {
      showToast(
        'Wklej link z Moje Mapy Google (zawierający "mid=...") lub kod <iframe>.',
        'error'
      );
      return;
    }
    setGoogleMyMapUrl(parsed);
    try {
      localStorage.setItem(GOOGLE_MY_MAP_KEY, parsed);
    } catch {
      // Ignoruj
    }
    setMyMapInput('');
    setShowMyMapConfig(false);
    showToast('Połączono Twoją mapę z konta Google Maps!');
  };

  const handleDisconnectGoogleMyMap = () => {
    setGoogleMyMapUrl('');
    try {
      localStorage.removeItem(GOOGLE_MY_MAP_KEY);
    } catch {
      // Ignoruj
    }
    showToast('Odłączono mapę Moje Mapy Google.');
  };

  const filteredPins = useMemo(() => {
    if (pinFilter === 'all') return pins;
    return pins.filter((p) => p.type === pinFilter);
  }, [pins, pinFilter]);

  const cancelEditPin = () => {
    setEditingPinId(null);
  };

  const togglePinDone = (id) => {
    setPins((prev) =>
      prev.map((p) => (p.id === id ? { ...p, done: !p.done } : p))
    );
  };

  const handleDeletePin = (id) => {
    setPins((prev) => prev.filter((p) => p.id !== id));
    if (selectedPinId === id) setSelectedPinId(null);
    if (editingPinId === id) setEditingPinId(null);
    showToast('Usunięto punkt z mapy.');
  };

  const getGoogleMapsPinUrl = (pin) => {
    const query = encodeURIComponent(pin.city || `${pin.lat},${pin.lng}`);
    return `https://www.google.com/maps/search/?api=1&query=${query}`;
  };

  const getAllPickupsRouteUrl = () => {
    const activePickups = pins.filter((p) => p.type === 'pickup' && !p.done);
    if (activePickups.length === 0) {
      return 'https://www.google.com/maps/@51.6,7.5,6z';
    }
    if (activePickups.length === 1) {
      return getGoogleMapsPinUrl(activePickups[0]);
    }
    const waypoints = activePickups
      .map((p) => encodeURIComponent(p.city || `${p.lat},${p.lng}`))
      .join('/');
    return `https://www.google.com/maps/dir/${waypoints}`;
  };

  const selectedPin =
    pins.find((p) => p.id === selectedPinId) || pins[0] || null;

  const googleEmbedUrl = useMemo(() => {
    if (googleOverview || !selectedPin) {
      return `https://maps.google.com/maps?q=51.5,7.2&t=${googleMapType}&z=6&ie=UTF8&iwloc=&output=embed&hl=pl`;
    }
    const query = encodeURIComponent(
      selectedPin.city || `${selectedPin.lat},${selectedPin.lng}`
    );
    return `https://maps.google.com/maps?q=${query}&t=${googleMapType}&z=${googleZoom}&ie=UTF8&iwloc=B&output=embed&hl=pl`;
  }, [googleOverview, selectedPin, googleMapType, googleZoom]);

  // ==========================================================================
  // AKCJE: PRZYCHODY INNE & SKUTECZNOŚĆ REKLAM
  // ==========================================================================
  const handleAddOtherIncome = (e) => {
    e.preventDefault();
    if (!newIncome.title.trim()) {
      showToast('Wpisz opis przychodu.', 'error');
      return;
    }
    const created = {
      id: `inc-${Date.now()}`,
      title: newIncome.title.trim(),
      source: newIncome.source,
      date: newIncome.date || todayStr,
      amount: Number(newIncome.amount) || 0,
      cost: Number(newIncome.cost) || 0,
    };
    setOtherIncomes((prev) => [created, ...prev]);
    setNewIncome({
      title: '',
      source: newIncome.source,
      date: newIncome.date || todayStr,
      amount: '',
      cost: '',
    });
    showToast('Dodano przychód dodatkowy.');
  };

  const handleDeleteOtherIncome = (id) => {
    setOtherIncomes((prev) => prev.filter((inc) => inc.id !== id));
    showToast('Usunięto wpis przychodu.');
  };

  const handleAddAd = (e) => {
    e.preventDefault();
    if (!newAd.title.trim()) {
      showToast('Wpisz nazwę reklamy lub ogłoszenia.', 'error');
      return;
    }
    const created = {
      id: `ad-${Date.now()}`,
      title: newAd.title.trim(),
      portal: newAd.portal,
      leads: Math.max(0, Number(newAd.leads) || 0),
      salesCount: Math.max(0, Number(newAd.salesCount) || 0),
      budget: Math.max(0, Number(newAd.budget) || 0),
      notes: newAd.notes.trim(),
    };
    setAds((prev) => [created, ...prev]);
    setNewAd({
      title: '',
      portal: newAd.portal,
      leads: '1',
      salesCount: '0',
      budget: '0',
      notes: '',
    });
    showToast('Dodano reklamę do zestawienia.');
  };

  const updateAdLeads = (id, delta) => {
    setAds((prev) =>
      prev.map((ad) =>
        ad.id === id ? { ...ad, leads: Math.max(0, ad.leads + delta) } : ad
      )
    );
  };

  const updateAdSales = (id, delta) => {
    setAds((prev) =>
      prev.map((ad) =>
        ad.id === id
          ? { ...ad, salesCount: Math.max(0, (ad.salesCount || 0) + delta) }
          : ad
      )
    );
  };

  const handleDeleteAd = (id) => {
    setAds((prev) => prev.filter((ad) => ad.id !== id));
    showToast('Usunięto reklamę.');
  };

  const adsSummary = useMemo(() => {
    const sortedAds = [...ads].sort((a, b) => b.leads - a.leads);
    const topAd = sortedAds[0] || null;
    const portalTotals = {};
    let totalLeads = 0;

    ads.forEach((ad) => {
      totalLeads += ad.leads;
      portalTotals[ad.portal] = (portalTotals[ad.portal] || 0) + ad.leads;
    });

    const portalRanking = Object.entries(portalTotals)
      .map(([portal, leads]) => ({ portal, leads }))
      .sort((a, b) => b.leads - a.leads);

    return { sortedAds, topAd, portalRanking, totalLeads };
  }, [ads]);

  // ==========================================================================
  // EKSPORT EXCEL (CSV) ORAZ KOPIA ZAPASOWA
  // ==========================================================================
  const copyTextToClipboard = (text, successMsg) => {
    const fallbackCopy = () => {
      try {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.focus();
        ta.select();
        const ok = document.execCommand('copy');
        document.body.removeChild(ta);
        if (ok) {
          showToast(successMsg);
        } else {
          setShowBackupModal(true);
          showToast('Skopiuj link ręcznie z okienka.', 'error');
        }
      } catch {
        setShowBackupModal(true);
        showToast('Skopiuj link ręcznie z okienka.', 'error');
      }
    };

    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard
        .writeText(text)
        .then(() => showToast(successMsg))
        .catch(() => fallbackCopy());
    } else {
      fallbackCopy();
    }
  };

  const handleExportCSV = () => {
    const lines = [
      'AUDIO KLASYKI - RAPORT FINANSOWY I MAGAZYNOWY',
      '',
      '1. SPRZET (KOLUMNY, WZMACNIACZE, INNE)',
      'Data;Nazwa;Kategoria;Kupno (zl);Naprawa (zl);Transport (zl);Ogloszenie (zl);Sprzedaz (zl);Zysk netto (zl);Status;Notatki',
    ];

    items.forEach((it) => {
      const isSold = it.sellPrice !== null && it.sellPrice !== '';
      const trans = Number(it.transportCost) || 0;
      const ad = Number(it.adCost) || 0;
      const profit = isSold
        ? Number(it.sellPrice) - Number(it.buyPrice) - Number(it.repairCost) - trans - ad
        : 0;
      lines.push(
        [
          it.date || '',
          `"${(it.name || '').replace(/"/g, '""')}"`,
          it.category,
          it.buyPrice,
          it.repairCost,
          trans,
          ad,
          isSold ? it.sellPrice : '',
          isSold ? profit : '',
          isSold ? 'Sprzedane' : 'Na stanie',
          `"${(it.notes || '').replace(/"/g, '""')}"`,
        ].join(';')
      );
    });

    lines.push('', '2. PODSUMOWANIE MIESIECZNE');
    lines.push(
      'Miesiac;Kupno (zl);Naprawy (zl);Transport (zl);Ogloszenia (zl);Sprzedaz sprzetu (zl);Zysk ze sprzetu (zl);Inne przychody netto (zl);Laczny zysk (zl)'
    );
    monthlyBreakdown.forEach((m) => {
      lines.push(
        [
          m.label,
          m.buy,
          m.repair,
          m.transport,
          m.ad,
          m.sell,
          m.equipProfit,
          m.otherProfit,
          m.equipProfit + m.otherProfit,
        ].join(';')
      );
    });

    const csvContent = '\uFEFF' + lines.join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `Audio_Klasyki_Raport_${todayStr}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    showToast('Pobrano raport dla Excela (.csv)!');
  };

  const getFullBackupJson = () =>
    JSON.stringify({ items, pins, otherIncomes, ads }, null, 2);

  const handleImportBackup = () => {
    try {
      const parsed = JSON.parse(importText);
      if (Array.isArray(parsed.items)) setItems(parsed.items);
      if (Array.isArray(parsed.pins)) setPins(parsed.pins);
      if (Array.isArray(parsed.otherIncomes))
        setOtherIncomes(parsed.otherIncomes);
      if (Array.isArray(parsed.ads)) setAds(parsed.ads);
      setImportText('');
      setShowBackupModal(false);
      showToast('Pomyślnie wczytano dane z kopii zapasowej!');
    } catch {
      showToast('Nieprawidłowy format kodu kopii zapasowej.', 'error');
    }
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 font-sans pb-16">
      {/* POWIADOMIENIE TOAST */}
      {toast && (
        <div
          className={`fixed bottom-4 right-4 z-50 px-4 py-3 rounded-xl shadow-2xl border text-xs sm:text-sm font-medium flex items-center gap-2 transition-all ${
            toast.type === 'error'
              ? 'bg-rose-950/95 border-rose-500 text-rose-100'
              : 'bg-emerald-950/95 border-emerald-500 text-emerald-100'
          }`}
        >
          <Icon name="check" className="w-4 h-4 shrink-0" />
          <span>{toast.message}</span>
        </div>
      )}

      {/* GÓRNY PASEK NAWIGACJI */}
      <header className="sticky top-0 z-30 bg-slate-900/95 backdrop-blur border-b border-slate-800">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 py-3 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
          {/* Logo i nazwa Audio Klasyki */}
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-amber-400 to-orange-600 flex items-center justify-center text-slate-950 shadow-lg shadow-amber-500/20">
                <Icon name="speaker" className="w-6 h-6" />
              </div>
              <div>
                <h1 className="text-lg sm:text-xl font-extrabold tracking-tight text-white">
                  Audio Klasyki
                </h1>
                <p className="text-[11px] text-slate-400">
                  Magazyn Vintage • Logistyka DE/NL • Reklamy
                </p>
              </div>
            </div>
          </div>

          {/* Łączny zysk + Przesyłanie na telefon + Eksport */}
          <div className="flex items-center gap-2 sm:gap-2.5 flex-wrap">
            <div className="bg-slate-800/80 border border-slate-700 rounded-xl px-3 py-1.5 text-right">
              <div className="text-[10px] uppercase tracking-wider text-slate-400">
                Łączny zysk netto
              </div>
              <div
                className={`text-sm sm:text-base font-bold ${
                  totalCombinedProfit >= 0 ? 'text-emerald-400' : 'text-rose-400'
                }`}
              >
                {totalCombinedProfit >= 0 ? '+' : ''}
                {totalCombinedProfit.toLocaleString('pl-PL')} zł
              </div>
            </div>

            <button
              onClick={() => setShowCloudModal(true)}
              className={`px-3.5 py-2.5 rounded-xl text-xs font-bold flex items-center gap-1.5 border transition ${
                fbStatus === 'connected'
                  ? 'bg-emerald-500/15 border-emerald-500/50 text-emerald-300'
                  : fbStatus === 'error'
                  ? 'bg-rose-500/15 border-rose-500/50 text-rose-300'
                  : 'bg-sky-500 hover:bg-sky-400 border-sky-400 text-slate-950'
              }`}
            >
              <Icon name="cloud" className="w-4 h-4" />
              <span>
                {fbStatus === 'connected'
                  ? 'Firebase: Połączono'
                  : fbStatus === 'connecting'
                  ? 'Łączenie...'
                  : 'Połącz Firebase (Pkt 4)'}
              </span>
            </button>

            <button
              onClick={() =>
                copyTextToClipboard(
                  getShareableDataLink(),
                  'Skopiowano link! Otwórz go na telefonie, aby przenieść dane i połączenie.'
                )
              }
              className="px-3 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-semibold flex items-center gap-1.5 transition"
            >
              <Icon name="copy" className="w-4 h-4 text-emerald-400" />
              <span className="hidden sm:inline">Link na telefon</span>
            </button>

            <button
              onClick={handleExportCSV}
              title="Pobierz tabelę do Excela (CSV)"
              className="p-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-medium flex items-center gap-1.5 transition"
            >
              <Icon name="download" className="w-4 h-4 text-amber-400" />
              <span className="hidden md:inline">Excel (CSV)</span>
            </button>

            <button
              onClick={() => setShowBackupModal(true)}
              title="Kopia zapasowa"
              className="p-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-medium flex items-center gap-1.5 transition"
            >
              <Icon name="cloud" className="w-4 h-4 text-sky-400" />
              <span className="hidden md:inline">Kopia</span>
            </button>
          </div>
        </div>

        {/* GŁÓWNE ZAKŁADKI */}
        <div className="max-w-7xl mx-auto px-3 sm:px-6 pb-2.5 flex gap-2 overflow-x-auto">
          {[
            {
              id: 'inventory',
              label: 'Finanse i Magazyn',
              icon: 'speaker',
              badge: items.length,
            },
            {
              id: 'map',
              label: 'Mapa DE / NL',
              icon: 'map',
              badge: pins.filter((p) => !p.done).length,
            },
            {
              id: 'other',
              label: 'Przychody Inne (FB/OLX)',
              icon: 'dollar',
              badge: otherIncomes.length,
            },
            {
              id: 'ads',
              label: 'Skuteczność Reklam',
              icon: 'megaphone',
              badge: adsSummary.totalLeads,
            },
          ].map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`px-3.5 py-2 rounded-xl text-xs sm:text-sm font-semibold flex items-center gap-2 whitespace-nowrap transition ${
                  active
                    ? 'bg-amber-500 text-slate-950 shadow-lg shadow-amber-500/20'
                    : 'bg-slate-800/70 text-slate-300 hover:bg-slate-800 border border-slate-700/70'
                }`}
              >
                <Icon name={tab.icon} className="w-4 h-4" />
                <span>{tab.label}</span>
                <span
                  className={`px-1.5 py-0.5 rounded-md text-[11px] font-bold ${
                    active
                      ? 'bg-slate-950/20 text-slate-950'
                      : 'bg-slate-700 text-slate-300'
                  }`}
                >
                  {tab.badge}
                </span>
              </button>
            );
          })}
        </div>
      </header>

      {/* GŁÓWNA ZAWARTOŚĆ */}
      <main className="max-w-7xl mx-auto px-3 sm:px-6 pt-5 space-y-6">
        {/* ====================================================================
            ZAKŁADKA 1: FINANSE I MAGAZYN (Z ROZBICIEM NA MIESIĄCE I LATA)
           ==================================================================== */}
        {activeTab === 'inventory' && (
          <div className="space-y-5">
            {/* Pasek wyboru okresu (Rok / Miesiąc) i przełącznik widoku */}
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center gap-1.5 text-xs font-bold text-slate-300 mr-1">
                  <Icon name="calendar" className="w-4 h-4 text-amber-400" />
                  <span>Okres:</span>
                </div>

                <select
                  value={selectedYear}
                  onChange={(e) => setSelectedYear(e.target.value)}
                  className="bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs font-semibold text-white focus:outline-none focus:border-amber-500"
                >
                  <option value="ALL">Wszystkie lata</option>
                  {availableYears.map((y) => (
                    <option key={y} value={y}>
                      Rok {y}
                    </option>
                  ))}
                </select>

                <select
                  value={selectedMonth}
                  onChange={(e) => setSelectedMonth(e.target.value)}
                  className="bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs font-semibold text-white focus:outline-none focus:border-amber-500"
                >
                  <option value="ALL">Wszystkie miesiące</option>
                  {MONTH_NAMES_PL.map((mName, idx) => {
                    const mCode = String(idx + 1).padStart(2, '0');
                    return (
                      <option key={mCode} value={mCode}>
                        {mName}
                      </option>
                    );
                  })}
                </select>

                {(selectedYear !== 'ALL' || selectedMonth !== 'ALL') && (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedYear('ALL');
                      setSelectedMonth('ALL');
                    }}
                    className="px-2.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs text-slate-300"
                  >
                    Wyczyść filtr
                  </button>
                )}
              </div>

              <div className="flex bg-slate-950 p-1 rounded-xl border border-slate-800 w-fit">
                <button
                  type="button"
                  onClick={() => setInventorySubView('list')}
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition ${
                    inventorySubView === 'list'
                      ? 'bg-amber-500 text-slate-950'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  Lista sprzętu ({filteredItems.length})
                </button>
                <button
                  type="button"
                  onClick={() => setInventorySubView('breakdown')}
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition ${
                    inventorySubView === 'breakdown'
                      ? 'bg-amber-500 text-slate-950'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  Rozbicie: Miesiące / Lata
                </button>
              </div>
            </div>

            {/* Karty podsumowania finansowego dla wybranego okresu */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4">
                <div className="text-[11px] uppercase tracking-wider text-slate-400">
                  Zysk ze sprzętu (sprzedane)
                </div>
                <div
                  className={`text-lg sm:text-2xl font-extrabold mt-1 ${
                    periodStats.realizedProfit >= 0
                      ? 'text-emerald-400'
                      : 'text-rose-400'
                  }`}
                >
                  {periodStats.realizedProfit >= 0 ? '+' : ''}
                  {periodStats.realizedProfit.toLocaleString('pl-PL')} zł
                </div>
                <div className="text-[11px] text-slate-400 mt-1">
                  Sprzedanych: {periodStats.soldCount} szt. • Obrót:{' '}
                  {periodStats.totalSell.toLocaleString('pl-PL')} zł
                </div>
              </div>

              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4">
                <div className="text-[11px] uppercase tracking-wider text-slate-400">
                  Wartość na stanie (włożone)
                </div>
                <div className="text-lg sm:text-2xl font-extrabold text-amber-400 mt-1">
                  {periodStats.stockValue.toLocaleString('pl-PL')} zł
                </div>
                <div className="text-[11px] text-slate-400 mt-1">
                  W magazynie: {periodStats.stockCount} szt.
                </div>
              </div>

              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4">
                <div className="text-[11px] uppercase tracking-wider text-slate-400">
                  Koszty dodatkowe
                </div>
                <div className="text-lg sm:text-2xl font-extrabold text-sky-400 mt-1">
                  {periodStats.totalExtraCosts.toLocaleString('pl-PL')} zł
                </div>
                <div className="text-[11px] text-slate-400 mt-1">
                  Napr: {periodStats.totalRepair} • Trans:{' '}
                  {periodStats.totalTransport} • Ogł: {periodStats.totalAd} zł
                </div>
              </div>

              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4">
                <div className="text-[11px] uppercase tracking-wider text-slate-400">
                  Zysk łączny (z FB / Inne)
                </div>
                <div className="text-lg sm:text-2xl font-extrabold text-purple-400 mt-1">
                  +
                  {(
                    periodStats.realizedProfit + periodStats.otherProfit
                  ).toLocaleString('pl-PL')}{' '}
                  zł
                </div>
                <div className="text-[11px] text-slate-400 mt-1">
                  W tym inne przychody: +{periodStats.otherProfit.toLocaleString('pl-PL')} zł
                </div>
              </div>
            </div>

            {inventorySubView === 'list' ? (
              <>
                {/* Formularz dodawania nowego sprzętu */}
                <form
                  onSubmit={handleAddItem}
                  className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3"
                >
                  <div className="text-sm font-bold text-white flex items-center gap-2">
                    <Icon name="plus" className="w-4 h-4 text-amber-400" />
                    Dodaj nowy sprzęt (kolumny, wzmacniacz, inne)
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
                    <input
                      type="text"
                      placeholder="Nazwa (np. Technics SB-7000)"
                      value={newItem.name}
                      onChange={(e) =>
                        setNewItem({ ...newItem, name: e.target.value })
                      }
                      className="lg:col-span-2 bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs sm:text-sm text-white focus:outline-none focus:border-amber-500"
                    />

                    <select
                      value={newItem.category}
                      onChange={(e) =>
                        setNewItem({ ...newItem, category: e.target.value })
                      }
                      className="bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs sm:text-sm text-white focus:outline-none focus:border-amber-500"
                    >
                      <option value="Kolumny">Kolumny</option>
                      <option value="Wzmacniacze">Wzmacniacze</option>
                      <option value="Amplitunery">Amplitunery</option>
                      <option value="Gramofony">Gramofony</option>
                      <option value="CD / Magnetofony">CD / Magnetofony</option>
                      <option value="Inne">Inne</option>
                    </select>

                    <input
                      type="date"
                      value={newItem.date}
                      onChange={(e) =>
                        setNewItem({ ...newItem, date: e.target.value })
                      }
                      className="bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs sm:text-sm text-white focus:outline-none focus:border-amber-500"
                    />

                    <input
                      type="text"
                      placeholder="Notatki (np. skąd kupione)"
                      value={newItem.notes}
                      onChange={(e) =>
                        setNewItem({ ...newItem, notes: e.target.value })
                      }
                      className="bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs sm:text-sm text-white focus:outline-none focus:border-amber-500"
                    />
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
                    <input
                      type="number"
                      min="0"
                      step="any"
                      placeholder="Kupno (zł)"
                      value={newItem.buyPrice}
                      onChange={(e) =>
                        setNewItem({ ...newItem, buyPrice: e.target.value })
                      }
                      className="bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs sm:text-sm text-white focus:outline-none focus:border-amber-500"
                    />
                    <input
                      type="number"
                      min="0"
                      step="any"
                      placeholder="Naprawa (zł)"
                      value={newItem.repairCost}
                      onChange={(e) =>
                        setNewItem({ ...newItem, repairCost: e.target.value })
                      }
                      className="bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs sm:text-sm text-white focus:outline-none focus:border-amber-500"
                    />
                    <input
                      type="number"
                      min="0"
                      step="any"
                      placeholder="Transport (zł)"
                      value={newItem.transportCost}
                      onChange={(e) =>
                        setNewItem({
                          ...newItem,
                          transportCost: e.target.value,
                        })
                      }
                      className="bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs sm:text-sm text-white focus:outline-none focus:border-amber-500"
                    />
                    <input
                      type="number"
                      min="0"
                      step="any"
                      placeholder="Ogłoszenie (zł)"
                      value={newItem.adCost}
                      onChange={(e) =>
                        setNewItem({ ...newItem, adCost: e.target.value })
                      }
                      className="bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs sm:text-sm text-white focus:outline-none focus:border-amber-500"
                    />
                    <input
                      type="number"
                      min="0"
                      step="any"
                      placeholder="Sprzedaż (puste=stan)"
                      value={newItem.sellPrice}
                      onChange={(e) =>
                        setNewItem({ ...newItem, sellPrice: e.target.value })
                      }
                      className="bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs sm:text-sm text-white focus:outline-none focus:border-emerald-500"
                    />
                    <button
                      type="submit"
                      className="py-2 px-4 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs sm:text-sm transition"
                    >
                      Dodaj sprzęt
                    </button>
                  </div>
                </form>

                {/* Wyszukiwarka i filtry listy */}
                <div className="flex flex-col sm:flex-row gap-2.5">
                  <div className="relative flex-1">
                    <Icon
                      name="search"
                      className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2"
                    />
                    <input
                      type="text"
                      placeholder="Szukaj po nazwie lub notatce..."
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      className="w-full bg-slate-900 border border-slate-800 rounded-xl pl-9 pr-3 py-2 text-xs sm:text-sm text-white focus:outline-none focus:border-amber-500"
                    />
                  </div>

                  <select
                    value={categoryFilter}
                    onChange={(e) => setCategoryFilter(e.target.value)}
                    className="bg-slate-900 border border-slate-800 rounded-xl px-3 py-2 text-xs sm:text-sm text-white focus:outline-none focus:border-amber-500"
                  >
                    <option value="Wszystkie">Wszystkie kategorie</option>
                    <option value="Kolumny">Kolumny</option>
                    <option value="Wzmacniacze">Wzmacniacze</option>
                    <option value="Amplitunery">Amplitunery</option>
                    <option value="Gramofony">Gramofony</option>
                    <option value="CD / Magnetofony">CD / Magnetofony</option>
                    <option value="Inne">Inne</option>
                  </select>

                  <select
                    value={statusFilter}
                    onChange={(e) => setStatusFilter(e.target.value)}
                    className="bg-slate-900 border border-slate-800 rounded-xl px-3 py-2 text-xs sm:text-sm text-white focus:outline-none focus:border-amber-500"
                  >
                    <option value="Wszystkie">Wszystkie statusy</option>
                    <option value="Na stanie">Na stanie</option>
                    <option value="Sprzedane">Sprzedane</option>
                  </select>
                </div>

                {/* Tabela sprzętu */}
                <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs sm:text-sm">
                      <thead>
                        <tr className="bg-slate-950/80 text-slate-400 border-b border-slate-800">
                          <th className="p-3">Data</th>
                          <th className="p-3">Sprzęt</th>
                          <th className="p-3">Kupno</th>
                          <th className="p-3">Naprawa</th>
                          <th className="p-3">Transport</th>
                          <th className="p-3">Ogłosz.</th>
                          <th className="p-3">Sprzedaż</th>
                          <th className="p-3">Zysk netto</th>
                          <th className="p-3 text-right">Akcje</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/70">
                        {filteredItems.map((item) => {
                          const isSold =
                            item.sellPrice !== null && item.sellPrice !== '';
                          const buy = Number(item.buyPrice) || 0;
                          const rep = Number(item.repairCost) || 0;
                          const trans = Number(item.transportCost) || 0;
                          const ad = Number(item.adCost) || 0;
                          const sell = isSold ? Number(item.sellPrice) || 0 : 0;
                          const profit = isSold
                            ? sell - buy - rep - trans - ad
                            : null;
                          const isEditing = editingItemId === item.id;

                          return (
                            <tr
                              key={item.id}
                              className="hover:bg-slate-800/40 transition"
                            >
                              <td className="p-3 text-slate-400 whitespace-nowrap">
                                {item.date}
                              </td>
                              <td className="p-3">
                                <div className="font-bold text-white">
                                  {item.name}
                                </div>
                                <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                                  <span className="px-1.5 py-0.5 rounded bg-slate-800 text-amber-300 text-[10px] font-semibold">
                                    {item.category}
                                  </span>
                                  {item.notes && (
                                    <span className="text-[11px] text-slate-400">
                                      {item.notes}
                                    </span>
                                  )}
                                </div>
                              </td>
                              <td className="p-3 text-slate-200 whitespace-nowrap">
                                {buy.toLocaleString('pl-PL')} zł
                              </td>
                              <td className="p-3 text-slate-300 whitespace-nowrap">
                                {isEditing ? (
                                  <input
                                    type="number"
                                    value={editRepairValue}
                                    onChange={(e) =>
                                      setEditRepairValue(e.target.value)
                                    }
                                    className="w-20 bg-slate-950 border border-amber-500 rounded-lg px-2 py-1 text-xs text-white"
                                  />
                                ) : (
                                  `${rep.toLocaleString('pl-PL')} zł`
                                )}
                              </td>
                              <td className="p-3 text-slate-300 whitespace-nowrap">
                                {isEditing ? (
                                  <input
                                    type="number"
                                    value={editTransportValue}
                                    onChange={(e) =>
                                      setEditTransportValue(e.target.value)
                                    }
                                    className="w-20 bg-slate-950 border border-amber-500 rounded-lg px-2 py-1 text-xs text-white"
                                  />
                                ) : (
                                  `${trans.toLocaleString('pl-PL')} zł`
                                )}
                              </td>
                              <td className="p-3 text-slate-300 whitespace-nowrap">
                                {isEditing ? (
                                  <input
                                    type="number"
                                    value={editAdValue}
                                    onChange={(e) =>
                                      setEditAdValue(e.target.value)
                                    }
                                    className="w-20 bg-slate-950 border border-amber-500 rounded-lg px-2 py-1 text-xs text-white"
                                  />
                                ) : (
                                  `${ad.toLocaleString('pl-PL')} zł`
                                )}
                              </td>
                              <td className="p-3 whitespace-nowrap">
                                {isEditing ? (
                                  <input
                                    type="number"
                                    placeholder="Brak"
                                    value={editSellValue}
                                    onChange={(e) =>
                                      setEditSellValue(e.target.value)
                                    }
                                    className="w-24 bg-slate-950 border border-emerald-500 rounded-lg px-2 py-1 text-xs text-white"
                                  />
                                ) : isSold ? (
                                  <span className="font-semibold text-white">
                                    {sell.toLocaleString('pl-PL')} zł
                                  </span>
                                ) : (
                                  <span className="px-2 py-0.5 rounded-md bg-amber-500/15 text-amber-300 border border-amber-500/30 text-[11px] font-semibold">
                                    Na stanie
                                  </span>
                                )}
                              </td>
                              <td className="p-3 whitespace-nowrap font-bold">
                                {profit === null ? (
                                  <span className="text-slate-500">—</span>
                                ) : (
                                  <span
                                    className={
                                      profit >= 0
                                        ? 'text-emerald-400'
                                        : 'text-rose-400'
                                    }
                                  >
                                    {profit >= 0 ? '+' : ''}
                                    {profit.toLocaleString('pl-PL')} zł
                                  </span>
                                )}
                              </td>
                              <td className="p-3 text-right whitespace-nowrap">
                                <div className="inline-flex items-center gap-1">
                                  {isEditing ? (
                                    <>
                                      <button
                                        type="button"
                                        onClick={() => saveEditItem(item.id)}
                                        className="px-2.5 py-1 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs"
                                      >
                                        Zapisz
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setEditingItemId(null)}
                                        className="px-2 py-1 rounded-lg bg-slate-800 text-slate-300 text-xs"
                                      >
                                        ✕
                                      </button>
                                    </>
                                  ) : (
                                    <>
                                      <button
                                        type="button"
                                        onClick={() => startEditItem(item)}
                                        title="Edytuj kwoty / wpisz sprzedaż"
                                        className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-amber-400"
                                      >
                                        <Icon name="edit" className="w-4 h-4" />
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          handleDeleteItem(item.id)
                                        }
                                        title="Usuń pozycję"
                                        className="p-1.5 rounded-lg bg-slate-800 hover:bg-rose-950 text-slate-400 hover:text-rose-400"
                                      >
                                        <Icon
                                          name="trash"
                                          className="w-4 h-4"
                                        />
                                      </button>
                                    </>
                                  )}
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                        {filteredItems.length === 0 && (
                          <tr>
                            <td
                              colSpan={9}
                              className="p-6 text-center text-slate-400 text-xs"
                            >
                              Brak pozycji spełniających wybrane filtry.
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </>
            ) : (
              /* Podwidok: Rozbicie Roczne i Miesięczne */
              <div className="space-y-5">
                <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden">
                  <div className="px-4 py-3 bg-slate-950/70 border-b border-slate-800 text-xs font-bold uppercase tracking-wider text-amber-400">
                    Podsumowanie Roczne
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs sm:text-sm">
                      <thead>
                        <tr className="bg-slate-950/40 text-slate-400 border-b border-slate-800">
                          <th className="p-3">Rok</th>
                          <th className="p-3">Kupno</th>
                          <th className="p-3">Napr. / Trans. / Ogł.</th>
                          <th className="p-3">Sprzedaż</th>
                          <th className="p-3">Zysk ze sprzętu</th>
                          <th className="p-3">Inne przychody</th>
                          <th className="p-3">Łączny zysk</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/70">
                        {yearlyBreakdown.map((y) => {
                          const total = y.equipProfit + y.otherProfit;
                          return (
                            <tr key={y.year} className="hover:bg-slate-800/40">
                              <td className="p-3 font-bold text-white">
                                {y.year}
                              </td>
                              <td className="p-3 text-slate-300">
                                {y.buy.toLocaleString('pl-PL')} zł
                              </td>
                              <td className="p-3 text-slate-400">
                                {(y.repair + y.transport + y.ad).toLocaleString(
                                  'pl-PL'
                                )}{' '}
                                zł
                              </td>
                              <td className="p-3 text-white">
                                {y.sell.toLocaleString('pl-PL')} zł
                              </td>
                              <td className="p-3 font-semibold text-emerald-400">
                                {y.equipProfit >= 0 ? '+' : ''}
                                {y.equipProfit.toLocaleString('pl-PL')} zł
                              </td>
                              <td className="p-3 text-purple-300">
                                +{y.otherProfit.toLocaleString('pl-PL')} zł
                              </td>
                              <td className="p-3 font-extrabold text-emerald-300">
                                {total >= 0 ? '+' : ''}
                                {total.toLocaleString('pl-PL')} zł
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden">
                  <div className="px-4 py-3 bg-slate-950/70 border-b border-slate-800 text-xs font-bold uppercase tracking-wider text-sky-400">
                    Podsumowanie Miesięczne
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs sm:text-sm">
                      <thead>
                        <tr className="bg-slate-950/40 text-slate-400 border-b border-slate-800">
                          <th className="p-3">Miesiąc</th>
                          <th className="p-3">Kupno</th>
                          <th className="p-3">Koszty dod.</th>
                          <th className="p-3">Sprzedaż</th>
                          <th className="p-3">Zysk sprzęt</th>
                          <th className="p-3">Inne netto</th>
                          <th className="p-3">Łączny zysk</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/70">
                        {monthlyBreakdown.map((m) => {
                          const total = m.equipProfit + m.otherProfit;
                          return (
                            <tr key={m.ym} className="hover:bg-slate-800/40">
                              <td className="p-3 font-bold text-white">
                                {m.label}
                              </td>
                              <td className="p-3 text-slate-300">
                                {m.buy.toLocaleString('pl-PL')} zł
                              </td>
                              <td className="p-3 text-slate-400">
                                {(m.repair + m.transport + m.ad).toLocaleString(
                                  'pl-PL'
                                )}{' '}
                                zł
                              </td>
                              <td className="p-3 text-white">
                                {m.sell.toLocaleString('pl-PL')} zł
                              </td>
                              <td className="p-3 font-semibold text-emerald-400">
                                {m.equipProfit >= 0 ? '+' : ''}
                                {m.equipProfit.toLocaleString('pl-PL')} zł
                              </td>
                              <td className="p-3 text-purple-300">
                                +{m.otherProfit.toLocaleString('pl-PL')} zł
                              </td>
                              <td className="p-3 font-extrabold text-emerald-300">
                                {total >= 0 ? '+' : ''}
                                {total.toLocaleString('pl-PL')} zł
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* ====================================================================
            ZAKŁADKA 2: DUŻA MAPA KIEROWCÓW I ODBIORÓW + KONTO GOOGLE MAPS
           ==================================================================== */}
        {activeTab === 'map' && (
          <div className="space-y-5">
            {/* Górny pasek wyboru jednej z dwóch map */}
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div>
                <h2 className="text-base sm:text-lg font-bold text-white flex items-center gap-2">
                  <Icon name="map" className="w-5 h-5 text-amber-400" />
                  Mapy Logistyczne: Kierowcy, Odbiory i Twoje Konto Google Maps
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Mapa 1 pokazuje wszystkich kierowców i odbiory naraz. Mapa 2
                  łączy się bezpośrednio z Twoim kontem Google Maps (Moje Mapy).
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="flex bg-slate-950 p-1 rounded-xl border border-slate-800">
                  <button
                    onClick={() => setMapMode('all')}
                    className={`px-3.5 py-2 rounded-lg text-xs font-bold transition ${
                      mapMode === 'all'
                        ? 'bg-amber-500 text-slate-950 shadow'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    1. Duża Mapa: Kierowcy i Odbiory
                  </button>
                  <button
                    onClick={() => setMapMode('google')}
                    className={`px-3.5 py-2 rounded-lg text-xs font-bold transition ${
                      mapMode === 'google'
                        ? 'bg-sky-500 text-slate-950 shadow'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    2. Moje Konto Google Maps
                  </button>
                </div>

                <a
                  href={getAllPickupsRouteUrl()}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-3.5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs flex items-center gap-1.5 transition"
                >
                  <Icon name="route" className="w-4 h-4" />
                  <span>Wyznacz trasę odbiorów w Google Maps</span>
                </a>
              </div>
            </div>

            {/* PEŁNOSZEROKOŚCIOWA, DUŻA MAPA (MAPA 1 LUB MAPA 2) */}
            <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden shadow-xl">
              {mapMode === 'all' ? (
                <div className="flex flex-col">
                  {/* Pasek sterowania Dużą Mapą Kierowców i Odbiorów */}
                  <div className="px-4 py-3 bg-slate-950 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex flex-wrap items-center gap-4">
                      <span className="flex items-center gap-1.5 text-amber-300 font-bold">
                        <span className="w-5 h-5 rounded-full bg-amber-500 text-slate-950 inline-flex items-center justify-center text-[11px] font-black">
                          O
                        </span>
                        Odbiory ({pins.filter((p) => p.type === 'pickup' && !p.done).length})
                      </span>
                      <span className="flex items-center gap-1.5 text-sky-300 font-bold">
                        <span className="w-5 h-5 rounded-full bg-sky-500 text-slate-950 inline-flex items-center justify-center text-[11px] font-black">
                          K
                        </span>
                        Kierowcy ({pins.filter((p) => p.type === 'driver' && !p.done).length})
                      </span>
                      <span className="hidden md:inline text-slate-400">
                        Kliknij na mapę, aby zaznaczyć nowe miejsce, lub kliknij
                        pinezkę, aby zobaczyć szczegóły.
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setFitBoundsTrigger((n) => n + 1)}
                        className="px-3 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-amber-300 font-bold transition"
                      >
                        Pokaż wszystkie punkty
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setLeafletStyle((s) =>
                            s === 'road' ? 'satellite' : 'road'
                          )
                        }
                        className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold transition"
                      >
                        {leafletStyle === 'road'
                          ? 'Widok: Satelita'
                          : 'Widok: Mapa drogowa'}
                      </button>
                    </div>
                  </div>

                  {/* Prawdziwa, duża mapa Leaflet ze wszystkimi kierowcami i odbiorami */}
                  <InteractiveLeafletMap
                    pins={filteredPins}
                    selectedPinId={selectedPin?.id || null}
                    draftPin={newPin}
                    mapStyle={leafletStyle}
                    fitTrigger={fitBoundsTrigger}
                    onSelectPin={(id) => setSelectedPinId(id)}
                    onMapClickCoords={handleMapClickCoords}
                  />
                </div>
              ) : (
                <div className="flex flex-col">
                  {/* Pasek połączenia z kontem Google Maps (Moje Mapy Google) */}
                  <div className="px-4 py-3 bg-slate-950 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`px-2.5 py-1 rounded-lg font-bold ${
                          googleMyMapUrl
                            ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                            : 'bg-sky-500/20 text-sky-300 border border-sky-500/40'
                        }`}
                      >
                        {googleMyMapUrl
                          ? 'Połączono: Moje Mapy Google (Twoje konto)'
                          : 'Tryb podglądu Google Maps'}
                      </span>

                      <button
                        type="button"
                        onClick={() => setShowMyMapConfig((v) => !v)}
                        className="px-3 py-1.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-bold transition"
                      >
                        {googleMyMapUrl
                          ? 'Zmień mapę z konta Google'
                          : 'Podepnij swoją mapę z konta Google'}
                      </button>

                      <a
                        href="https://www.google.com/maps/d/"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold flex items-center gap-1"
                      >
                        <Icon name="external" className="w-3.5 h-3.5" />
                        <span>Otwórz Moje Mapy Google</span>
                      </a>
                    </div>

                    {!googleMyMapUrl && (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setGoogleOverview(false)}
                          className={`px-2.5 py-1 rounded-lg font-semibold ${
                            !googleOverview
                              ? 'bg-sky-500 text-slate-950'
                              : 'bg-slate-800 text-slate-300'
                          }`}
                        >
                          Wybrany punkt
                        </button>
                        <button
                          type="button"
                          onClick={() => setGoogleOverview(true)}
                          className={`px-2.5 py-1 rounded-lg font-semibold ${
                            googleOverview
                              ? 'bg-sky-500 text-slate-950'
                              : 'bg-slate-800 text-slate-300'
                          }`}
                        >
                          Całe DE / NL
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setGoogleMapType((t) => (t === 'm' ? 'k' : 'm'))
                          }
                          className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold"
                        >
                          {googleMapType === 'm' ? 'Satelita' : 'Drogowa'}
                        </button>
                        {!googleOverview && (
                          <div className="flex items-center bg-slate-800 rounded-lg overflow-hidden border border-slate-700">
                            <button
                              type="button"
                              onClick={() =>
                                setGoogleZoom((z) => Math.max(5, z - 2))
                              }
                              className="px-2.5 py-1 hover:bg-slate-700 text-white font-bold"
                            >
                              −
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setGoogleZoom((z) => Math.min(18, z + 2))
                              }
                              className="px-2.5 py-1 hover:bg-slate-700 text-white font-bold"
                            >
                              +
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Panel podpinania Moje Mapy Google (połączone z kontem Google) */}
                  {showMyMapConfig && (
                    <div className="p-4 bg-slate-900 border-b border-sky-500/40 space-y-2.5 text-xs">
                      <div className="font-bold text-sky-300">
                        Jak podpiąć swoją mapę z konta Google Maps (synchronizuje
                        się na komputer i telefon):
                      </div>
                      <ol className="list-decimal list-inside space-y-1 text-slate-300">
                        <li>
                          Wejdź na{' '}
                          <a
                            href="https://www.google.com/maps/d/"
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-sky-400 underline font-semibold"
                          >
                            google.com/maps/d
                          </a>{' '}
                          (zaloguj się na swoje konto Google) i otwórz swoją
                          mapę (lub utwórz nową).
                        </li>
                        <li>
                          Kliknij przycisk <strong>Udostępnij</strong> i włącz{' '}
                          <em>„Każdy, kto ma ten link, może wyświetlać”</em>.
                        </li>
                        <li>
                          Skopiuj link z paska przeglądarki (zawiera{' '}
                          <code className="text-amber-300">mid=...</code>) i
                          wklej go poniżej:
                        </li>
                      </ol>

                      <div className="flex flex-col sm:flex-row gap-2">
                        <input
                          type="text"
                          placeholder="Wklej link z Moje Mapy Google (np. https://www.google.com/maps/d/edit?mid=...)"
                          value={myMapInput}
                          onChange={(e) => setMyMapInput(e.target.value)}
                          className="flex-1 bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-sky-500"
                        />
                        <button
                          type="button"
                          onClick={handleSaveGoogleMyMap}
                          className="px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold"
                        >
                          Zapisz moją mapę
                        </button>
                        {googleMyMapUrl && (
                          <button
                            type="button"
                            onClick={handleDisconnectGoogleMyMap}
                            className="px-3 py-2 rounded-xl bg-rose-950 hover:bg-rose-900 text-rose-200 font-semibold"
                          >
                            Odłącz
                          </button>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Duże okno Google Maps / Moje Mapy Google */}
                  <iframe
                    title="Mapa Google Maps - Konto Google"
                    className="w-full h-[500px] sm:h-[620px] border-0 bg-slate-200"
                    loading="lazy"
                    allowFullScreen
                    referrerPolicy="no-referrer-when-downgrade"
                    src={googleMyMapUrl || googleEmbedUrl}
                  />
                </div>
              )}

              {/* Pasek aktywnego punktu pod dużą mapą */}
              {selectedPin && (
                <div className="p-3.5 bg-slate-950 border-t border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                          selectedPin.type === 'pickup'
                            ? 'bg-amber-500/20 text-amber-300'
                            : 'bg-sky-500/20 text-sky-300'
                        }`}
                      >
                        {selectedPin.type === 'pickup' ? 'Odbiór' : 'Kierowca'}
                      </span>
                      {selectedPin.name && (
                        <span className="font-extrabold text-amber-300 text-sm">
                          {selectedPin.name}
                        </span>
                      )}
                      <span className="font-bold text-white text-sm">
                        {selectedPin.city}
                      </span>
                      {selectedPin.phone && (
                        <a
                          href={`tel:${selectedPin.phone.replace(/\s+/g, '')}`}
                          className="text-emerald-400 hover:text-emerald-300 font-semibold flex items-center gap-1"
                        >
                          <Icon name="phone" className="w-3.5 h-3.5" />
                          <span>{selectedPin.phone}</span>
                        </a>
                      )}
                    </div>
                    <div className="text-slate-400">
                      {selectedPin.description}
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <a
                      href={getGoogleMapsPinUrl(selectedPin)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-3.5 py-2 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-bold whitespace-nowrap flex items-center justify-center gap-1.5 transition"
                    >
                      <Icon name="external" className="w-3.5 h-3.5" />
                      <span>Otwórz w Google Maps</span>
                    </a>
                  </div>
                </div>
              )}
            </div>

            {/* DOLNA SEKCJA: FORMULARZ ZAPISYWANIA KIEROWCÓW/ODBIORÓW + LISTA */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              {/* Lewa strona: Ulepszony formularz zapisywania kierowców i odbiorów */}
              <form
                onSubmit={handleAddPin}
                className="lg:col-span-5 bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3 h-fit"
              >
                <div className="text-sm font-bold text-white flex items-center gap-2">
                  <Icon name="pin" className="w-4 h-4 text-amber-400" />
                  Zapisz kierowcę lub punkt odbioru na mapie
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setNewPin({ ...newPin, type: 'pickup' })}
                    className={`py-2.5 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 border transition ${
                      newPin.type === 'pickup'
                        ? 'bg-amber-500/20 border-amber-500 text-amber-300'
                        : 'bg-slate-950 border-slate-800 text-slate-400'
                    }`}
                  >
                    <Icon name="pin" className="w-4 h-4" />
                    <span>Odbiór towaru</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setNewPin({ ...newPin, type: 'driver' })}
                    className={`py-2.5 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 border transition ${
                      newPin.type === 'driver'
                        ? 'bg-sky-500/20 border-sky-500 text-sky-300'
                        : 'bg-slate-950 border-slate-800 text-slate-400'
                    }`}
                  >
                    <Icon name="truck" className="w-4 h-4" />
                    <span>Kierowca</span>
                  </button>
                </div>

                <input
                  type="text"
                  placeholder={
                    newPin.type === 'driver'
                      ? 'Imię i nazwisko kierowcy (np. Marek – Bus A2)'
                      : 'Nazwa sprzętu / sprzedającego (np. Kolumny JBL)'
                  }
                  value={newPin.name}
                  onChange={(e) =>
                    setNewPin({ ...newPin, name: e.target.value })
                  }
                  className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-amber-500"
                />

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <select
                    onChange={(e) => handleSelectCityPreset(e.target.value)}
                    value=""
                    className="bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-300 focus:outline-none focus:border-amber-500"
                  >
                    <option value="">Szybki wybór miasta DE/NL...</option>
                    {DE_NL_CITIES.map((c) => (
                      <option key={c.name} value={c.name}>
                        {c.name}
                      </option>
                    ))}
                  </select>

                  <input
                    type="text"
                    placeholder="Dokładny adres / Miasto / Kod"
                    value={newPin.city}
                    onChange={(e) =>
                      setNewPin({
                        ...newPin,
                        city: e.target.value,
                        coordsManuallySet: false,
                      })
                    }
                    className="bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-amber-500"
                  />
                </div>

                <input
                  type="tel"
                  placeholder={
                    newPin.type === 'driver'
                      ? 'Numer telefonu kierowcy (np. +48 500 600 700)'
                      : 'Telefon kontaktowy (opcjonalnie)'
                  }
                  value={newPin.phone}
                  onChange={(e) =>
                    setNewPin({ ...newPin, phone: e.target.value })
                  }
                  className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-emerald-500"
                />

                <input
                  type="text"
                  placeholder={
                    newPin.type === 'driver'
                      ? 'Trasa / wolne miejsce na busie / termin powrotu...'
                      : 'Szczegóły odbioru (co odebrać, czy opłacone, godziny...)'
                  }
                  value={newPin.description}
                  onChange={(e) =>
                    setNewPin({ ...newPin, description: e.target.value })
                  }
                  className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-amber-500"
                />

                <button
                  type="submit"
                  disabled={isGeocoding}
                  className="w-full py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-60 text-slate-950 font-bold text-xs sm:text-sm flex items-center justify-center gap-1.5 transition"
                >
                  <Icon name="plus" className="w-4 h-4" />
                  <span>
                    {isGeocoding
                      ? 'Wyszukiwanie adresu na mapie...'
                      : newPin.type === 'driver'
                      ? 'Zapisz kierowcę na mapie'
                      : 'Zapisz punkt odbioru na mapie'}
                  </span>
                </button>
              </form>

              {/* Prawa strona: Lista kierowców i punktów odbioru z filtrami i edycją */}
              <div className="lg:col-span-7 bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-bold uppercase tracking-wider text-slate-400">
                    Zapisani kierowcy i odbiory ({filteredPins.length})
                  </div>

                  <div className="flex bg-slate-950 p-1 rounded-xl border border-slate-800 text-xs">
                    {[
                      { id: 'all', label: `Wszystkie (${pins.length})` },
                      {
                        id: 'driver',
                        label: `Kierowcy (${
                          pins.filter((p) => p.type === 'driver').length
                        })`,
                      },
                      {
                        id: 'pickup',
                        label: `Odbiory (${
                          pins.filter((p) => p.type === 'pickup').length
                        })`,
                      },
                    ].map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setPinFilter(f.id)}
                        className={`px-2.5 py-1 rounded-lg font-semibold transition ${
                          pinFilter === f.id
                            ? 'bg-amber-500 text-slate-950'
                            : 'text-slate-400 hover:text-white'
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 max-h-[500px] overflow-y-auto pr-1">
                  {filteredPins.map((pin) => {
                    const isPickup = pin.type === 'pickup';
                    const isEditing = editingPinId === pin.id;
                    const mapsUrl = getGoogleMapsPinUrl(pin);

                    if (isEditing) {
                      return (
                        <div
                          key={pin.id}
                          className="p-3.5 rounded-xl border border-amber-500 bg-slate-950 space-y-2.5 md:col-span-2"
                        >
                          <div className="text-xs font-bold text-amber-400">
                            Edycja danych kierowcy / punktu odbioru
                          </div>

                          <div className="grid grid-cols-2 gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                setEditPinForm({
                                  ...editPinForm,
                                  type: 'pickup',
                                })
                              }
                              className={`py-1.5 rounded-lg text-xs font-bold border ${
                                editPinForm.type === 'pickup'
                                  ? 'bg-amber-500/20 border-amber-500 text-amber-300'
                                  : 'bg-slate-900 border-slate-800 text-slate-400'
                              }`}
                            >
                              Odbiór towaru
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setEditPinForm({
                                  ...editPinForm,
                                  type: 'driver',
                                })
                              }
                              className={`py-1.5 rounded-lg text-xs font-bold border ${
                                editPinForm.type === 'driver'
                                  ? 'bg-sky-500/20 border-sky-500 text-sky-300'
                                  : 'bg-slate-900 border-slate-800 text-slate-400'
                              }`}
                            >
                              Kierowca
                            </button>
                          </div>

                          <input
                            type="text"
                            placeholder="Imię kierowcy / nazwa sprzętu"
                            value={editPinForm.name}
                            onChange={(e) =>
                              setEditPinForm({
                                ...editPinForm,
                                name: e.target.value,
                              })
                            }
                            className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-amber-500"
                          />

                          <input
                            type="text"
                            placeholder="Miasto / Adres / Kod pocztowy"
                            value={editPinForm.city}
                            onChange={(e) =>
                              setEditPinForm({
                                ...editPinForm,
                                city: e.target.value,
                              })
                            }
                            className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-amber-500"
                          />

                          <input
                            type="tel"
                            placeholder="Numer telefonu"
                            value={editPinForm.phone}
                            onChange={(e) =>
                              setEditPinForm({
                                ...editPinForm,
                                phone: e.target.value,
                              })
                            }
                            className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-emerald-500"
                          />

                          <input
                            type="text"
                            placeholder="Opis towaru / trasa kierowcy"
                            value={editPinForm.description}
                            onChange={(e) =>
                              setEditPinForm({
                                ...editPinForm,
                                description: e.target.value,
                              })
                            }
                            className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-amber-500"
                          />

                          <div className="flex gap-2 pt-1">
                            <button
                              type="button"
                              disabled={isGeocoding}
                              onClick={() => saveEditPin(pin.id)}
                              className="flex-1 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs"
                            >
                              {isGeocoding ? 'Aktualizuję...' : 'Zapisz zmiany'}
                            </button>
                            <button
                              type="button"
                              onClick={cancelEditPin}
                              className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 font-semibold text-xs"
                            >
                              Anuluj
                            </button>
                          </div>
                        </div>
                      );
                    }

                    return (
                      <div
                        key={pin.id}
                        onClick={() => {
                          setSelectedPinId(pin.id);
                          setGoogleOverview(false);
                        }}
                        className={`p-3 rounded-xl border transition cursor-pointer flex flex-col justify-between ${
                          selectedPin?.id === pin.id
                            ? 'bg-slate-800/90 border-amber-500/70'
                            : 'bg-slate-950/80 border-slate-800 hover:border-slate-700'
                        } ${pin.done ? 'opacity-55' : ''}`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span
                                className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                                  isPickup
                                    ? 'bg-amber-500/20 text-amber-300'
                                    : 'bg-sky-500/20 text-sky-300'
                                }`}
                              >
                                {isPickup ? 'Odbiór' : 'Kierowca'}
                              </span>
                              {pin.name && (
                                <span className="font-extrabold text-xs text-amber-300">
                                  {pin.name}
                                </span>
                              )}
                            </div>

                            <div
                              className={`font-bold text-xs sm:text-sm mt-1 ${
                                pin.done
                                  ? 'line-through text-slate-400'
                                  : 'text-white'
                              }`}
                            >
                              {pin.city}
                            </div>

                            {pin.phone && (
                              <div className="mt-1 flex items-center gap-1.5 text-xs text-emerald-400 font-semibold">
                                <Icon name="phone" className="w-3.5 h-3.5" />
                                <span>{pin.phone}</span>
                              </div>
                            )}

                            <p className="text-xs text-slate-300 mt-1">
                              {pin.description}
                            </p>
                          </div>

                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                startEditPin(pin);
                              }}
                              title="Edytuj dane"
                              className="p-1.5 rounded-lg bg-slate-800 text-slate-300 hover:text-amber-400"
                            >
                              <Icon name="edit" className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                togglePinDone(pin.id);
                              }}
                              title="Oznacz jako odebrane / wykonane"
                              className={`p-1.5 rounded-lg ${
                                pin.done
                                  ? 'bg-emerald-500 text-slate-950'
                                  : 'bg-slate-800 text-slate-400 hover:text-emerald-400'
                              }`}
                            >
                              <Icon name="check" className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleDeletePin(pin.id);
                              }}
                              title="Usuń punkt"
                              className="p-1.5 rounded-lg bg-slate-800 text-slate-400 hover:text-rose-400"
                            >
                              <Icon name="trash" className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>

                        {/* Przyciski szybkiego kontaktu i Google Maps */}
                        <div className="mt-2.5 pt-2 border-t border-slate-800/80 flex flex-wrap gap-1.5">
                          {pin.phone && (
                            <a
                              href={`tel:${pin.phone.replace(/\s+/g, '')}`}
                              onClick={(e) => e.stopPropagation()}
                              className="px-2.5 py-1 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 text-[11px] font-semibold flex items-center gap-1"
                            >
                              <Icon name="phone" className="w-3 h-3" />
                              <span>Zadzwoń</span>
                            </a>
                          )}
                          <a
                            href={mapsUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={(e) => e.stopPropagation()}
                            className="px-2.5 py-1 rounded-lg bg-sky-500/20 hover:bg-sky-500/30 text-sky-300 text-[11px] font-semibold flex items-center gap-1"
                          >
                            <Icon name="external" className="w-3 h-3" />
                            <span>Google Maps</span>
                          </a>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              const namePart = pin.name ? `${pin.name} - ` : '';
                              const phonePart = pin.phone
                                ? ` | Tel: ${pin.phone}`
                                : '';
                              copyTextToClipboard(
                                `Audio Klasyki - ${namePart}${pin.city}: ${pin.description}${phonePart} | Nawigacja: ${mapsUrl}`,
                                'Skopiowano punkt, telefon i link Google Maps!'
                              );
                            }}
                            className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-[11px] font-semibold flex items-center gap-1"
                          >
                            <Icon name="copy" className="w-3 h-3" />
                            <span>Wyślij</span>
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ====================================================================
            ZAKŁADKA 3: PRZYCHODY INNE (NP. FACEBOOK, OLX, USŁUGI)
           ==================================================================== */}
        {activeTab === 'other' && (
          <div className="space-y-5">
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-base sm:text-lg font-bold text-white flex items-center gap-2">
                  <Icon name="dollar" className="w-5 h-5 text-purple-400" />
                  Przychody z innych źródeł (Facebook, OLX, akcesoria, serwis)
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Rejestruj dodatkową sprzedaż spoza głównej tabeli sprzętu.
                </p>
              </div>
              <div className="bg-purple-950/50 border border-purple-500/30 rounded-xl px-4 py-2 text-right">
                <div className="text-[11px] text-purple-300">
                  Suma zysku z innych źródeł
                </div>
                <div className="text-lg font-extrabold text-white">
                  +
                  {otherIncomes
                    .reduce(
                      (s, i) =>
                        s + ((Number(i.amount) || 0) - (Number(i.cost) || 0)),
                      0
                    )
                    .toLocaleString('pl-PL')}{' '}
                  zł
                </div>
              </div>
            </div>

            {/* Formularz dodawania innego przychodu */}
            <form
              onSubmit={handleAddOtherIncome}
              className="bg-slate-900 border border-slate-800 rounded-2xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5"
            >
              <input
                type="text"
                placeholder="Opis (np. Kable, maskownice, usługa)"
                value={newIncome.title}
                onChange={(e) =>
                  setNewIncome({ ...newIncome, title: e.target.value })
                }
                className="lg:col-span-2 bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs sm:text-sm text-white focus:outline-none focus:border-purple-500"
              />

              <select
                value={newIncome.source}
                onChange={(e) =>
                  setNewIncome({ ...newIncome, source: e.target.value })
                }
                className="bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs sm:text-sm text-white focus:outline-none focus:border-purple-500"
              >
                <option value="Facebook Marketplace">Facebook Marketplace</option>
                <option value="Grupy Facebook">Grupy Facebook</option>
                <option value="OLX">OLX</option>
                <option value="Allegro">Allegro</option>
                <option value="Serwis / Transport">Serwis / Transport</option>
                <option value="Inne">Inne</option>
              </select>

              <input
                type="date"
                value={newIncome.date}
                onChange={(e) =>
                  setNewIncome({ ...newIncome, date: e.target.value })
                }
                className="bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs sm:text-sm text-white focus:outline-none focus:border-purple-500"
              />

              <input
                type="number"
                min="0"
                step="any"
                placeholder="Przychód (zł)"
                value={newIncome.amount}
                onChange={(e) =>
                  setNewIncome({ ...newIncome, amount: e.target.value })
                }
                className="bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs sm:text-sm text-white focus:outline-none focus:border-purple-500"
              />

              <div className="flex gap-2">
                <input
                  type="number"
                  min="0"
                  step="any"
                  placeholder="Koszt (zł)"
                  value={newIncome.cost}
                  onChange={(e) =>
                    setNewIncome({ ...newIncome, cost: e.target.value })
                  }
                  className="w-24 bg-slate-950 border border-slate-700 rounded-xl px-2.5 py-2 text-xs sm:text-sm text-white focus:outline-none focus:border-purple-500"
                />
                <button
                  type="submit"
                  className="flex-1 py-2 px-3 rounded-xl bg-purple-500 hover:bg-purple-400 text-slate-950 font-bold text-xs sm:text-sm"
                >
                  Dodaj
                </button>
              </div>
            </form>

            {/* Tabela innych przychodów */}
            <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs sm:text-sm">
                  <thead>
                    <tr className="bg-slate-950/80 text-slate-400 border-b border-slate-800">
                      <th className="p-3">Data</th>
                      <th className="p-3">Opis przychodu</th>
                      <th className="p-3">Źródło / Portal</th>
                      <th className="p-3">Przychód</th>
                      <th className="p-3">Koszt</th>
                      <th className="p-3">Zysk netto</th>
                      <th className="p-3 text-right">Usuń</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70">
                    {otherIncomes.map((inc) => {
                      const net =
                        (Number(inc.amount) || 0) - (Number(inc.cost) || 0);
                      return (
                        <tr key={inc.id} className="hover:bg-slate-800/40">
                          <td className="p-3 text-slate-400">{inc.date}</td>
                          <td className="p-3 font-semibold text-white">
                            {inc.title}
                          </td>
                          <td className="p-3">
                            <span className="px-2 py-0.5 rounded-md bg-purple-500/15 text-purple-300 border border-purple-500/30 text-xs">
                              {inc.source}
                            </span>
                          </td>
                          <td className="p-3 text-white">
                            {Number(inc.amount).toLocaleString('pl-PL')} zł
                          </td>
                          <td className="p-3 text-slate-400">
                            {Number(inc.cost).toLocaleString('pl-PL')} zł
                          </td>
                          <td className="p-3 font-bold text-emerald-400">
                            +{net.toLocaleString('pl-PL')} zł
                          </td>
                          <td className="p-3 text-right">
                            <button
                              onClick={() => handleDeleteOtherIncome(inc.id)}
                              className="p-1.5 rounded-lg bg-slate-800 hover:bg-rose-950 text-slate-400 hover:text-rose-400"
                            >
                              <Icon name="trash" className="w-4 h-4" />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* ====================================================================
            ZAKŁADKA 4: SKUTECZNOŚĆ REKLAM
           ==================================================================== */}
        {activeTab === 'ads' && (
          <div className="space-y-5">
            {/* Lider skuteczności + Ranking portali */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="bg-gradient-to-br from-amber-500/15 via-slate-900 to-slate-900 border border-amber-500/40 rounded-2xl p-4">
                <div className="text-xs uppercase tracking-wider font-bold text-amber-400 flex items-center gap-1.5">
                  <Icon name="megaphone" className="w-4 h-4" />
                  Najlepsza reklama (Lider zapytań)
                </div>
                {adsSummary.topAd ? (
                  <div className="mt-2">
                    <div className="text-lg font-extrabold text-white">
                      {adsSummary.topAd.title}
                    </div>
                    <div className="text-xs text-slate-300 mt-1">
                      Portal:{' '}
                      <span className="font-semibold text-amber-300">
                        {adsSummary.topAd.portal}
                      </span>{' '}
                      • Odezwało się:{' '}
                      <span className="font-bold text-emerald-400">
                        {adsSummary.topAd.leads} osób
                      </span>{' '}
                      • Sprzedaży: {adsSummary.topAd.salesCount || 0}
                    </div>
                  </div>
                ) : (
                  <p className="text-xs text-slate-400 mt-2">
                    Dodaj pierwszą reklamę poniżej.
                  </p>
                )}
              </div>

              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-2.5">
                <div className="text-xs uppercase tracking-wider font-bold text-slate-400">
                  Skuteczność portali (suma odezwanych osób)
                </div>
                {adsSummary.portalRanking.map((p) => {
                  const pct =
                    adsSummary.totalLeads > 0
                      ? Math.round((p.leads / adsSummary.totalLeads) * 100)
                      : 0;
                  return (
                    <div key={p.portal} className="space-y-1">
                      <div className="flex justify-between text-xs">
                        <span className="font-semibold text-white">
                          {p.portal}
                        </span>
                        <span className="text-amber-300 font-bold">
                          {p.leads} osób ({pct}%)
                        </span>
                      </div>
                      <div className="w-full h-2 bg-slate-800 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-amber-500 rounded-full"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Formularz dodawania reklamy */}
            <form
              onSubmit={handleAddAd}
              className="bg-slate-900 border border-slate-800 rounded-2xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5"
            >
              <input
                type="text"
                placeholder="Nazwa reklamy / ogłoszenia"
                value={newAd.title}
                onChange={(e) => setNewAd({ ...newAd, title: e.target.value })}
                className="lg:col-span-2 bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs sm:text-sm text-white focus:outline-none focus:border-amber-500"
              />

              <select
                value={newAd.portal}
                onChange={(e) => setNewAd({ ...newAd, portal: e.target.value })}
                className="bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs sm:text-sm text-white focus:outline-none focus:border-amber-500"
              >
                <option value="Facebook Marketplace">Facebook Marketplace</option>
                <option value="Grupy Facebook">Grupy Facebook</option>
                <option value="Facebook Ads">Facebook Ads (Płatna)</option>
                <option value="OLX">OLX</option>
                <option value="Allegro">Allegro</option>
                <option value="Instagram">Instagram</option>
                <option value="Google">Google</option>
                <option value="TikTok">TikTok</option>
              </select>

              <input
                type="number"
                min="0"
                placeholder="Ile osób napisało"
                value={newAd.leads}
                onChange={(e) => setNewAd({ ...newAd, leads: e.target.value })}
                className="bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs sm:text-sm text-white focus:outline-none focus:border-amber-500"
              />

              <input
                type="number"
                min="0"
                placeholder="Koszt reklamy (zł)"
                value={newAd.budget}
                onChange={(e) => setNewAd({ ...newAd, budget: e.target.value })}
                className="bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs sm:text-sm text-white focus:outline-none focus:border-amber-500"
              />

              <button
                type="submit"
                className="py-2 px-4 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs sm:text-sm"
              >
                Dodaj reklamę
              </button>
            </form>

            {/* Lista reklam z szybkim +1 osoba */}
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {adsSummary.sortedAds.map((ad, idx) => {
                const cpl =
                  ad.leads > 0 && ad.budget > 0
                    ? (ad.budget / ad.leads).toFixed(2)
                    : '0';
                return (
                  <div
                    key={ad.id}
                    className="bg-slate-900 border border-slate-800 rounded-2xl p-4 flex flex-col justify-between space-y-3"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="px-2.5 py-0.5 rounded-lg bg-sky-500/15 text-sky-300 border border-sky-500/30 text-xs font-semibold">
                          #{idx + 1} • {ad.portal}
                        </span>
                        <button
                          onClick={() => handleDeleteAd(ad.id)}
                          className="p-1.5 rounded-lg bg-slate-800 hover:bg-rose-950 text-slate-400 hover:text-rose-400"
                        >
                          <Icon name="trash" className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      <h3 className="text-sm sm:text-base font-bold text-white mt-2">
                        {ad.title}
                      </h3>
                      {ad.notes && (
                        <p className="text-xs text-slate-400 mt-1">{ad.notes}</p>
                      )}
                    </div>

                    <div className="space-y-2.5 pt-2 border-t border-slate-800">
                      <div className="flex items-center justify-between">
                        <div>
                          <div className="text-[11px] text-slate-400">
                            Odezwało się osób
                          </div>
                          <div className="text-xl font-extrabold text-emerald-400">
                            {ad.leads}
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5">
                          <button
                            onClick={() => updateAdLeads(ad.id, -1)}
                            className="px-2.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold text-xs"
                          >
                            -1
                          </button>
                          <button
                            onClick={() => updateAdLeads(ad.id, 1)}
                            className="px-3.5 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-extrabold text-xs shadow"
                          >
                            +1 osoba
                          </button>
                        </div>
                      </div>

                      <div className="flex items-center justify-between text-xs text-slate-400">
                        <span>
                          Sprzedaży: <strong className="text-white">{ad.salesCount || 0}</strong>{' '}
                          <button
                            onClick={() => updateAdSales(ad.id, 1)}
                            className="ml-1 px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-amber-300 font-bold"
                          >
                            +1
                          </button>
                        </span>
                        <span>
                          Budżet: {ad.budget} zł{' '}
                          {ad.budget > 0 && `(${cpl} zł/os.)`}
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </main>

      {/* ======================================================================
          MODAL: POŁĄCZENIE Z FIREBASE (WKLEJ KOD Z PUNKTU 4)
         ====================================================================== */}
      {showCloudModal && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-slate-900 border border-slate-700 rounded-2xl max-w-lg w-full p-5 space-y-4 shadow-2xl my-8">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-white flex items-center gap-2">
                <Icon name="cloud" className="w-5 h-5 text-sky-400" />
                Automatyczny zapis w Firebase (Bez terminala)
              </h3>
              <button
                onClick={() => setShowCloudModal(false)}
                className="text-slate-400 hover:text-white text-sm px-2 py-1"
              >
                Zamknij ✕
              </button>
            </div>

            {fbStatus === 'connected' ? (
              <div className="bg-emerald-950/50 border border-emerald-500/40 rounded-xl p-3.5 text-xs text-emerald-200 space-y-2">
                <div className="font-bold text-sm text-emerald-300">
                  Połączono z projektem: {fbConfig?.projectId}
                </div>
                {lastSyncTime && (
                  <div className="text-[11px] text-emerald-300/80">
                    Ostatnia synchronizacja z chmurą: {lastSyncTime}
                  </div>
                )}
                <p>
                  Wszystkie kolumny, punkty na mapie i reklamy zapisują się
                  automatycznie na żywo między komputerem a telefonem.
                </p>
                <button
                  onClick={() =>
                    copyTextToClipboard(
                      getShareableDataLink(),
                      'Skopiowano link! Otwórz go raz na telefonie, aby połączyć go z bazą.'
                    )
                  }
                  className="w-full py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold"
                >
                  Skopiuj link do otwarcia na telefonie
                </button>
              </div>
            ) : (
              <div className="space-y-3 text-xs text-slate-300">
                <ol className="list-decimal list-inside space-y-1.5 bg-slate-950 p-3.5 rounded-xl border border-slate-800">
                  <li>
                    W Firebase (punkt 4) skopiuj ramkę{' '}
                    <code className="text-amber-300">
                      const firebaseConfig = &#123; ... &#125;
                    </code>{' '}
                    i kliknij <strong>Next → Continue to console</strong>.
                  </li>
                  <li>
                    Po lewej stronie kliknij{' '}
                    <strong>
                      Build → Firestore Database → Create database → Start in
                      test mode → Create
                    </strong>{' '}
                    (0 zł, bez karty).
                  </li>
                  <li>Wklej skopiowany kod poniżej i kliknij Połącz:</li>
                </ol>

                {fbErrorMsg && (
                  <div className="p-2.5 rounded-xl bg-rose-950/70 border border-rose-500/50 text-rose-200">
                    {fbErrorMsg}
                  </div>
                )}

                <textarea
                  rows={5}
                  placeholder={'Wklej tutaj ramkę z punktu 4:\nconst firebaseConfig = {\n  apiKey: "...",\n  projectId: "..."\n};'}
                  value={fbInputText}
                  onChange={(e) => setFbInputText(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-700 rounded-xl p-2.5 text-xs text-slate-200 font-mono focus:outline-none focus:border-sky-500"
                />

                <button
                  onClick={handleSaveFirebaseConfig}
                  className="w-full py-2.5 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-bold text-xs sm:text-sm"
                >
                  Połącz z moim Firebase
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ======================================================================
          MODAL: PROSTA KOPIA ZAPASOWA (KOPIUJ / WKLEJ)
         ====================================================================== */}
      {showBackupModal && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-slate-900 border border-slate-700 rounded-2xl max-w-lg w-full p-5 space-y-4 shadow-2xl my-8">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-white flex items-center gap-2">
                <Icon name="copy" className="w-5 h-5 text-amber-400" />
                Kopia zapasowa i przenoszenie na telefon
              </h3>
              <button
                onClick={() => setShowBackupModal(false)}
                className="text-slate-400 hover:text-white text-sm px-2 py-1"
              >
                Zamknij ✕
              </button>
            </div>

            <div className="bg-emerald-950/40 border border-emerald-500/30 rounded-xl p-3.5 space-y-2 text-xs text-slate-300">
              <div className="font-bold text-emerald-300">
                Najszybszy sposób przeniesienia danych (1 kliknięcie):
              </div>
              <p>
                Kliknij przycisk poniżej (lub zaznacz i skopiuj gotowy link z
                ramki), wyślij go sobie i otwórz na drugim urządzeniu:
              </p>
              <input
                type="text"
                readOnly
                value={getShareableDataLink()}
                onFocus={(e) => e.target.select()}
                className="w-full bg-slate-950 border border-slate-700 rounded-xl px-2.5 py-2 text-[11px] text-emerald-300 font-mono"
              />
              <button
                onClick={() =>
                  copyTextToClipboard(
                    getShareableDataLink(),
                    'Skopiowano link z danymi! Otwórz go na drugim urządzeniu.'
                  )
                }
                className="w-full py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs sm:text-sm"
              >
                Skopiuj link z danymi
              </button>
            </div>

            <div className="pt-2 border-t border-slate-800 space-y-2">
              <div className="text-xs font-semibold text-slate-300">
                Ręczna kopia zapasowa (tekst):
              </div>
              <button
                onClick={() =>
                  copyTextToClipboard(
                    getFullBackupJson(),
                    'Skopiowano pełną kopię danych Audio Klasyki!'
                  )
                }
                className="w-full py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-xs sm:text-sm"
              >
                Skopiuj wszystkie dane do schowka
              </button>

              <textarea
                rows={3}
                placeholder='Wklej tutaj kod kopii zapasowej {"items": ...}'
                value={importText}
                onChange={(e) => setImportText(e.target.value)}
                className="w-full bg-slate-950 border border-slate-700 rounded-xl p-2.5 text-xs text-slate-200 focus:outline-none focus:border-sky-500"
              />
              <button
                onClick={handleImportBackup}
                className="w-full py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold text-xs"
              >
                Wczytaj dane z wklejonego tekstu
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
