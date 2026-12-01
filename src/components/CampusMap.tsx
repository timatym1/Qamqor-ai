import L from 'leaflet';
import {Crosshair, LocateFixed, Minus, Plus} from 'lucide-react';
import {useEffect, useMemo, useRef, useState} from 'react';
import {
  Circle,
  MapContainer,
  Marker,
  Popup,
  TileLayer,
  useMap,
  useMapEvents,
} from 'react-leaflet';
import MarkerClusterGroup from 'react-leaflet-cluster';
import {getCategoryLabel} from '../lib/i18n.ts';
import type {AppLanguage, Problem, PublicCampusConfig} from '../shared/types.ts';
import {CATEGORY_SVG_PATHS, STATUS_META} from './CategoryMeta.tsx';
import {PriorityBadge, StatusBadge} from './StatusBadge.tsx';

interface CampusMapProps {
  config: PublicCampusConfig;
  problems: Problem[];
  selectedProblem: Problem | null;
  onSelectProblem: (problem: Problem) => void;
  pickLocationMode: boolean;
  pickedCoords: {lat: number; lng: number} | null;
  onPickLocation: (lat: number, lng: number) => void;
  recenterSignal: number;
  onRecenter: () => void;
  rightPanelOpen?: boolean;
  isCompactViewport?: boolean;
  lang?: AppLanguage;
}

function createProblemMarkerIcon(
  problem: Problem,
  isSelected: boolean,
): L.DivIcon {
  const statusMeta = STATUS_META[problem.status];
  const svgPath = CATEGORY_SVG_PATHS[problem.category];
  const size = isSelected ? 38 : 32;
  const ringStyle = isSelected
    ? 'box-shadow: 0 0 0 4px #0f172a, 0 8px 18px rgba(15,23,42,0.32);'
    : `box-shadow: 0 0 0 3px ${statusMeta.markerRing}, 0 2px 8px rgba(15,23,42,0.22);`;

  const html = `
    <div style="
      width:${size}px;
      height:${size}px;
      border-radius:9999px;
      background:${statusMeta.markerBg};
      border:2.5px solid #ffffff;
      color:#ffffff;
      display:flex;
      align-items:center;
      justify-content:center;
      transition:transform 150ms ease;
      ${ringStyle}
    ">
      <svg xmlns="http://www.w3.org/2000/svg" width="${isSelected ? 16 : 14}" height="${isSelected ? 16 : 14}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">${svgPath}</svg>
    </div>
  `;

  return L.divIcon({
    html,
    className: 'qamqor-marker-wrapper',
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
  });
}

function createPickerPinIcon(): L.DivIcon {
  const html = `
    <div style="
      width:36px;
      height:36px;
      border-radius:9999px;
      background:#1D4ED8;
      border:3px solid #ffffff;
      color:#ffffff;
      display:flex;
      align-items:center;
      justify-content:center;
      box-shadow:0 0 0 6px rgba(29, 78, 216, 0.25), 0 8px 16px rgba(15,23,42,0.3);
    ">
      <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
        <path d="M12 5v14M5 12h14"/>
      </svg>
    </div>
  `;

  return L.divIcon({
    html,
    className: 'qamqor-marker-wrapper',
    iconSize: [36, 36],
    iconAnchor: [18, 18],
  });
}

function createClusterIcon(cluster: {getChildCount: () => number}): L.DivIcon {
  const count = cluster.getChildCount();
  const size = count >= 20 ? 44 : 38;
  return L.divIcon({
    html: `<div style="
      width:${size}px;
      height:${size}px;
      border-radius:9999px;
      background:#0f172a;
      color:#ffffff;
      border:2.5px solid #ffffff;
      display:flex;
      align-items:center;
      justify-content:center;
      font-family:'JetBrains Mono', monospace;
      font-variant-numeric:tabular-nums;
      font-size:13px;
      font-weight:600;
      box-shadow:0 4px 12px rgba(15,23,42,0.24);
    ">${count}</div>`,
    className: 'qamqor-cluster-wrapper',
    iconSize: [size, size],
  });
}

function MapControlStack({
  onRecenter,
  rightPanelOpen,
  lang,
}: {
  onRecenter: () => void;
  rightPanelOpen: boolean;
  lang: AppLanguage;
}) {
  const map = useMap();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [zoom, setZoom] = useState(() => map.getZoom());
  const [locating, setLocating] = useState(false);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    L.DomEvent.disableClickPropagation(el);
    L.DomEvent.disableScrollPropagation(el);
  }, []);

  useEffect(() => {
    const handleZoom = () => setZoom(map.getZoom());
    map.on('zoomend', handleZoom);
    return () => {
      map.off('zoomend', handleZoom);
    };
  }, [map]);

  const minZoom = map.getMinZoom();
  const maxZoom = map.getMaxZoom();

  const handleLocateMe = () => {
    if (!navigator.geolocation || locating) return;
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        map.flyTo([pos.coords.latitude, pos.coords.longitude], Math.max(map.getZoom(), 17), {
          duration: 0.45,
        });
      },
      () => {
        setLocating(false);
      },
      {enableHighAccuracy: true, timeout: 6000},
    );
  };

  return (
    <div
      ref={containerRef}
      className={`absolute top-[68px] lg:top-4 right-3 z-[450] flex flex-col items-end gap-2 transition-[right] duration-200 ${
        rightPanelOpen ? 'lg:right-[436px]' : 'lg:right-4'
      }`}
    >
      <div
        role="group"
        aria-label={lang === 'en' ? 'Map zoom controls' : 'Управление масштабом карты'}
        className="flex flex-col bg-white/95 backdrop-blur-sm border border-slate-200 rounded-xl shadow-md overflow-hidden divide-y divide-slate-200"
      >
        <button
          type="button"
          onClick={() => map.zoomIn()}
          disabled={zoom >= maxZoom}
          aria-label={lang === 'en' ? 'Zoom in' : 'Увеличить масштаб'}
          title={lang === 'en' ? 'Zoom in' : 'Увеличить масштаб'}
          className="w-11 h-11 lg:w-10 lg:h-10 inline-flex items-center justify-center text-slate-700 hover:bg-slate-50 active:bg-slate-100 disabled:opacity-40 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-700"
        >
          <Plus className="w-4 h-4" aria-hidden="true" />
        </button>
        <button
          type="button"
          onClick={() => map.zoomOut()}
          disabled={zoom <= minZoom}
          aria-label={lang === 'en' ? 'Zoom out' : 'Уменьшить масштаб'}
          title={lang === 'en' ? 'Zoom out' : 'Уменьшить масштаб'}
          className="w-11 h-11 lg:w-10 lg:h-10 inline-flex items-center justify-center text-slate-700 hover:bg-slate-50 active:bg-slate-100 disabled:opacity-40 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-700"
        >
          <Minus className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>

      <button
        type="button"
        onClick={handleLocateMe}
        disabled={locating}
        aria-label={lang === 'en' ? 'My location' : 'Моё местоположение'}
        title={lang === 'en' ? 'My location' : 'Где я'}
        className="w-11 h-11 lg:w-10 lg:h-10 bg-white/95 backdrop-blur-sm border border-slate-200 rounded-xl shadow-md text-slate-700 hover:bg-slate-50 active:bg-slate-100 disabled:opacity-50 inline-flex items-center justify-center cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-700"
      >
        <Crosshair className={`w-4 h-4 ${locating ? 'animate-spin' : ''}`} aria-hidden="true" />
      </button>

      <button
        type="button"
        onClick={onRecenter}
        aria-label={lang === 'en' ? 'Center on campus' : 'Центрировать на кампусе'}
        title={lang === 'en' ? 'Campus center' : 'Центр кампуса'}
        className="w-11 h-11 lg:w-auto lg:h-10 lg:px-3 bg-white/95 backdrop-blur-sm border border-slate-200 rounded-xl shadow-md text-xs font-medium text-slate-800 hover:bg-slate-50 active:bg-slate-100 inline-flex items-center justify-center gap-1.5 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-700"
      >
        <LocateFixed className="w-4 h-4 text-slate-600 shrink-0" aria-hidden="true" />
        <span className="hidden lg:inline whitespace-nowrap">
          {lang === 'en' ? 'Campus' : 'Центр кампуса'}
        </span>
      </button>
    </div>
  );
}

function MapInteractionController({
  config,
  selectedProblem,
  pickLocationMode,
  pickedCoords,
  onPickLocation,
  recenterSignal,
}: {
  config: PublicCampusConfig;
  selectedProblem: Problem | null;
  pickLocationMode: boolean;
  pickedCoords: {lat: number; lng: number} | null;
  onPickLocation: (lat: number, lng: number) => void;
  recenterSignal: number;
}) {
  const map = useMap();

  useMapEvents({
    click(e) {
      if (pickLocationMode) {
        onPickLocation(e.latlng.lat, e.latlng.lng);
      }
    },
  });

  useEffect(() => {
    if (recenterSignal > 0) {
      map.setView([config.centerLat, config.centerLng], config.defaultZoom, {
        animate: true,
      });
    }
  }, [map, config.centerLat, config.centerLng, config.defaultZoom, recenterSignal]);

  useEffect(() => {
    if (selectedProblem && !pickLocationMode) {
      map.flyTo(
        [selectedProblem.latitude, selectedProblem.longitude],
        Math.max(map.getZoom(), 17),
        {duration: 0.45},
      );
    }
  }, [map, selectedProblem, pickLocationMode]);

  useEffect(() => {
    if (pickLocationMode && pickedCoords) {
      map.panTo([pickedCoords.lat, pickedCoords.lng], {animate: true});
    }
  }, [map, pickLocationMode, pickedCoords]);

  return null;
}

export function CampusMap({
  config,
  problems,
  selectedProblem,
  onSelectProblem,
  pickLocationMode,
  pickedCoords,
  onPickLocation,
  recenterSignal,
  onRecenter,
  rightPanelOpen = false,
  isCompactViewport = false,
  lang = 'ru',
}: CampusMapProps) {
  const pickerIcon = useMemo(() => createPickerPinIcon(), []);

  return (
    <div className="relative h-full w-full">
      {pickLocationMode && (
        <div className="pointer-events-none absolute top-3 inset-x-3 z-[500] flex justify-center">
          <div className="max-w-sm px-3.5 py-2 rounded-xl bg-slate-900/95 text-white text-xs font-medium text-center leading-snug shadow-lg">
            {lang === 'en'
              ? 'Click on the map or drag the marker to set coordinates'
              : 'Нажмите на карту или перетащите маркер для выбора точки'}
          </div>
        </div>
      )}

      <MapContainer
        center={[config.centerLat, config.centerLng]}
        zoom={config.defaultZoom}
        zoomControl={false}
        className={`h-full w-full z-0 ${pickLocationMode ? 'cursor-crosshair' : ''}`}
        scrollWheelZoom
      >
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
          url={config.tileUrl}
        />

        <Circle
          center={[config.centerLat, config.centerLng]}
          radius={config.radiusMeters}
          pathOptions={{
            color: '#334155',
            weight: 1.5,
            dashArray: '6 6',
            fillColor: '#1d4ed8',
            fillOpacity: 0.04,
          }}
        />

        <MarkerClusterGroup
          chunkedLoading
          maxClusterRadius={44}
          iconCreateFunction={createClusterIcon}
        >
          {problems.map((problem) => {
            const isSelected = selectedProblem?.id === problem.id;
            return (
              <Marker
                key={problem.id}
                position={[problem.latitude, problem.longitude]}
                icon={createProblemMarkerIcon(problem, isSelected)}
                eventHandlers={{
                  click: () => {
                    if (!pickLocationMode) {
                      onSelectProblem(problem);
                    }
                  },
                }}
              >
                {!isCompactViewport && (
                  <Popup>
                    <div className="space-y-1.5 min-w-[190px]">
                      <div className="text-xs font-semibold text-slate-900 leading-snug">
                        {problem.title}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {getCategoryLabel(problem.category, lang)}
                      </div>
                      <div className="flex items-center flex-wrap gap-x-2 gap-y-1">
                        <StatusBadge status={problem.status} lang={lang} />
                        {problem.priority_level && (
                          <>
                            <span className="text-slate-300" aria-hidden="true">·</span>
                            <PriorityBadge level={problem.priority_level} lang={lang} compact />
                          </>
                        )}
                      </div>
                    </div>
                  </Popup>
                )}
              </Marker>
            );
          })}
        </MarkerClusterGroup>

        {pickLocationMode && pickedCoords && (
          <Marker
            position={[pickedCoords.lat, pickedCoords.lng]}
            icon={pickerIcon}
            draggable
            eventHandlers={{
              dragend: (e) => {
                const marker = e.target as L.Marker;
                const pos = marker.getLatLng();
                onPickLocation(pos.lat, pos.lng);
              },
            }}
          />
        )}

        <MapControlStack
          onRecenter={onRecenter}
          rightPanelOpen={rightPanelOpen}
          lang={lang}
        />

        <MapInteractionController
          config={config}
          selectedProblem={selectedProblem}
          pickLocationMode={pickLocationMode}
          pickedCoords={pickedCoords}
          onPickLocation={onPickLocation}
          recenterSignal={recenterSignal}
        />
      </MapContainer>
    </div>
  );
}
