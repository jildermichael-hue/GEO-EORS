import L from 'leaflet';
import { MarkerClusterGroup, type MarkerCluster } from 'leaflet.markercluster';
import {
  Crosshair,
  Layers,
  LocateFixed,
  MapPinned,
  Maximize2,
  Minus,
  Plus,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { EorsRecord, FilterState } from '../types/eors.ts';
import { type FilteredEorsItem, normalizeSearch } from '../utils/geo.ts';

interface PeruMapProps {
  items: FilteredEorsItem[];
  selectedRecord: EorsRecord | null;
  onSelectRecord: (record: EorsRecord) => void;
  filters: FilterState;
  onSelectBoundary: (level: 'departamento' | 'provincia' | 'distrito', payload: {
    departamento: string;
    provincia?: string;
    distrito?: string;
  }) => void;
  onSetNearbyPoint: (point: { lat: number; lng: number; label: string } | null) => void;
  onOpenProjectCoords: () => void;
}

type BoundaryLevel = 'none' | 'departamentos' | 'provincias' | 'distritos';
type BasemapId = 'osm' | 'positron';

const PERU_CENTER: [number, number] = [-9.19, -75.0152];
const PERU_ZOOM = 5;

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function createMarkerIcon(isSelected: boolean, isVerified: boolean, isActive: boolean, isHazardous: boolean) {
  const fill = isSelected
    ? '#9304FF'
    : !isActive
      ? '#64748b'
      : isVerified
        ? '#9304FF'
        : isHazardous
          ? '#0061F3'
          : '#03D6CE';

  const size = isSelected ? 22 : isVerified ? 16 : 13;
  const stroke = isSelected ? '#03D6CE' : '#ffffff';
  const strokeWidth = isSelected ? 3 : 2;

  // Verified exact address = diamond marker; Referential INEI district centroid = circle marker
  const svg = isVerified
    ? `<svg width="${size}" height="${size}" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">
         <polygon points="12,2 22,12 12,22 2,12" fill="${fill}" stroke="${stroke}" stroke-width="${strokeWidth}"/>
       </svg>`
    : `<svg width="${size}" height="${size}" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">
         <circle cx="12" cy="12" r="9" fill="${fill}" stroke="${stroke}" stroke-width="${strokeWidth}" fill-opacity="0.92"/>
       </svg>`;

  return L.divIcon({
    html: svg,
    className: 'eors-pin-icon',
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
  });
}

export function PeruMap({
  items,
  selectedRecord,
  onSelectRecord,
  filters,
  onSelectBoundary,
  onSetNearbyPoint,
  onOpenProjectCoords,
}: PeruMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const tileLayerRef = useRef<L.TileLayer | null>(null);
  const clusterLayerRef = useRef<MarkerClusterGroup | null>(null);
  const boundaryLayerRef = useRef<L.GeoJSON | null>(null);
  const nearbyLayerRef = useRef<L.LayerGroup | null>(null);
  const geoCacheRef = useRef<Record<string, GeoJSON.FeatureCollection>>({});

  const [boundaryLevel, setBoundaryLevel] = useState<BoundaryLevel>('departamentos');
  const [basemap, setBasemap] = useState<BasemapId>('osm');
  const [pickPointMode, setPickPointMode] = useState(false);
  const [locating, setLocating] = useState(false);
  const [geoNotice, setGeoNotice] = useState<string | null>(null);
  const [layersOpen, setLayersOpen] = useState(false);

  const pickPointModeRef = useRef(pickPointMode);
  pickPointModeRef.current = pickPointMode;
  const onSetNearbyPointRef = useRef(onSetNearbyPoint);
  onSetNearbyPointRef.current = onSetNearbyPoint;
  const onSelectRecordRef = useRef(onSelectRecord);
  onSelectRecordRef.current = onSelectRecord;
  const onSelectBoundaryRef = useRef(onSelectBoundary);
  onSelectBoundaryRef.current = onSelectBoundary;

  // Initialize Leaflet map once
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: PERU_CENTER,
      zoom: PERU_ZOOM,
      minZoom: 4,
      maxZoom: 18,
      zoomControl: false,
      preferCanvas: true,
    });

    const osm = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 19,
    });
    osm.addTo(map);
    tileLayerRef.current = osm;

    const cluster = new MarkerClusterGroup({
      chunkedLoading: true,
      maxClusterRadius: 48,
      spiderfyOnMaxZoom: true,
      showCoverageOnHover: false,
      zoomToBoundsOnClick: true,
      iconCreateFunction: (c: MarkerCluster) => {
        const count = c.getChildCount();
        const sizeClass =
          count >= 100 ? 'eors-cluster-lg' : count >= 20 ? 'eors-cluster-md' : 'eors-cluster-sm';
        const px = count >= 100 ? 50 : count >= 20 ? 42 : 34;
        return L.divIcon({
          html: `<div class="eors-cluster-bubble ${sizeClass}">${count}</div>`,
          className: 'eors-cluster-icon',
          iconSize: L.point(px, px),
        });
      },
    });
    map.addLayer(cluster as unknown as L.Layer);
    clusterLayerRef.current = cluster;

    const nearbyGroup = L.layerGroup().addTo(map);
    nearbyLayerRef.current = nearbyGroup;

    map.on('click', (e: L.LeafletMouseEvent) => {
      if (!pickPointModeRef.current) return;
      const { lat, lng } = e.latlng;
      onSetNearbyPointRef.current({
        lat: Number(lat.toFixed(6)),
        lng: Number(lng.toFixed(6)),
        label: `Punto seleccionado (${lat.toFixed(4)}, ${lng.toFixed(4)})`,
      });
      setPickPointMode(false);
    });

    mapRef.current = map;

    // Ensure accurate sizing inside flex containers
    const resizeObserver = new ResizeObserver(() => {
      map.invalidateSize();
    });
    resizeObserver.observe(containerRef.current);

    return () => {
      resizeObserver.disconnect();
      map.remove();
      mapRef.current = null;
    };
  }, []);

  // Switch basemap
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (tileLayerRef.current) {
      map.removeLayer(tileLayerRef.current);
    }
    const url =
      basemap === 'osm'
        ? 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png'
        : 'https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png';
    const attribution =
      basemap === 'osm'
        ? '&copy; OpenStreetMap contributors'
        : '&copy; OpenStreetMap &copy; CARTO';
    const layer = L.tileLayer(url, { attribution, maxZoom: 19 }).addTo(map);
    layer.bringToBack();
    tileLayerRef.current = layer;
  }, [basemap]);

  // Auto-advance boundary level smoothly when user picks Departamento or Provincia
  useEffect(() => {
    if (filters.distrito && boundaryLevel !== 'none') {
      setBoundaryLevel('distritos');
    } else if (filters.provincia && boundaryLevel === 'departamentos') {
      setBoundaryLevel('provincias');
    }
  }, [filters.provincia, filters.distrito]);

  // Load and render official Peru GeoJSON boundaries (Departamentos / Provincias / Distritos)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    let cancelled = false;

    const renderBoundaries = async () => {
      if (boundaryLayerRef.current) {
        map.removeLayer(boundaryLayerRef.current);
        boundaryLayerRef.current = null;
      }
      if (boundaryLevel === 'none') return;

      try {
        let fc = geoCacheRef.current[boundaryLevel];
        if (!fc) {
          const resp = await fetch(`/geo/${boundaryLevel}.geojson`);
          if (!resp.ok) return;
          fc = (await resp.json()) as GeoJSON.FeatureCollection;
          geoCacheRef.current[boundaryLevel] = fc;
        }
        if (cancelled) return;

        const depNorm = normalizeSearch(filters.departamento);
        const provNorm = normalizeSearch(filters.provincia);
        const distNorm = normalizeSearch(filters.distrito);

        // Filter features for Provincias/Distritos if parent filter is active for high performance & clarity
        let filteredFeatures = fc.features;
        if (boundaryLevel === 'provincias' && depNorm) {
          filteredFeatures = fc.features.filter(
            (f) => normalizeSearch(String(f.properties?.FIRST_NOMB || '')) === depNorm
          );
        } else if (boundaryLevel === 'distritos') {
          if (depNorm) {
            filteredFeatures = fc.features.filter(
              (f) => normalizeSearch(String(f.properties?.NOMBDEP || '')) === depNorm
            );
            if (provNorm) {
              filteredFeatures = filteredFeatures.filter(
                (f) => normalizeSearch(String(f.properties?.NOMBPROV || '')) === provNorm
              );
            }
          }
        }

        const subset: GeoJSON.FeatureCollection = {
          type: 'FeatureCollection',
          features: filteredFeatures,
        };

        const geoLayer = L.geoJSON(subset, {
          style: (feature) => {
            const props = feature?.properties || {};
            const isSelectedDep =
              boundaryLevel === 'departamentos' &&
              depNorm &&
              normalizeSearch(String(props.NOMBDEP || '')) === depNorm;
            const isSelectedProv =
              boundaryLevel === 'provincias' &&
              provNorm &&
              normalizeSearch(String(props.NOMBPROV || '')) === provNorm;
            const isSelectedDist =
              boundaryLevel === 'distritos' &&
              distNorm &&
              normalizeSearch(String(props.NOMBDIST || '')) === distNorm;

            const isActive = Boolean(isSelectedDep || isSelectedProv || isSelectedDist);

            return {
              color: isActive ? '#9304FF' : '#0061F3',
              weight: isActive ? 2.4 : boundaryLevel === 'distritos' ? 0.8 : 1.15,
              opacity: isActive ? 0.95 : 0.45,
              fillColor: isActive ? '#9304FF' : '#0061F3',
              fillOpacity: isActive ? 0.1 : 0.02,
            };
          },
          onEachFeature: (feature, layer) => {
            const props = feature.properties || {};
            const label =
              boundaryLevel === 'departamentos'
                ? `${props.NOMBDEP || ''}`
                : boundaryLevel === 'provincias'
                  ? `${props.NOMBPROV || ''} (${props.FIRST_NOMB || ''})`
                  : `${props.NOMBDIST || ''} — ${props.NOMBPROV || ''}`;

            layer.bindTooltip(label, {
              sticky: true,
              direction: 'top',
              className: 'text-xs font-medium',
            });

            layer.on('click', () => {
              if (pickPointModeRef.current) return;
              if (boundaryLevel === 'departamentos' && props.NOMBDEP) {
                onSelectBoundaryRef.current('departamento', {
                  departamento: String(props.NOMBDEP),
                });
              } else if (boundaryLevel === 'provincias' && props.NOMBPROV) {
                onSelectBoundaryRef.current('provincia', {
                  departamento: String(props.FIRST_NOMB || filters.departamento || ''),
                  provincia: String(props.NOMBPROV),
                });
              } else if (boundaryLevel === 'distritos' && props.NOMBDIST) {
                onSelectBoundaryRef.current('distrito', {
                  departamento: String(props.NOMBDEP || filters.departamento || ''),
                  provincia: String(props.NOMBPROV || filters.provincia || ''),
                  distrito: String(props.NOMBDIST),
                });
              }
            });
          },
        });

        geoLayer.addTo(map);
        boundaryLayerRef.current = geoLayer;

        // Zoom smoothly to selected administrative boundary
        if (depNorm || provNorm || distNorm) {
          let targetFeature: GeoJSON.Feature | undefined;
          if (distNorm && boundaryLevel === 'distritos') {
            targetFeature = filteredFeatures.find(
              (f) => normalizeSearch(String(f.properties?.NOMBDIST || '')) === distNorm
            );
          } else if (provNorm && boundaryLevel === 'provincias') {
            targetFeature = filteredFeatures.find(
              (f) => normalizeSearch(String(f.properties?.NOMBPROV || '')) === provNorm
            );
          } else if (depNorm && boundaryLevel === 'departamentos') {
            targetFeature = filteredFeatures.find(
              (f) => normalizeSearch(String(f.properties?.NOMBDEP || '')) === depNorm
            );
          }
          if (targetFeature) {
            const bounds = L.geoJSON(targetFeature).getBounds();
            if (bounds.isValid()) {
              map.fitBounds(bounds, { padding: [36, 36], maxZoom: 12 });
            }
          } else if (filteredFeatures.length > 0 && (depNorm || provNorm)) {
            const bounds = geoLayer.getBounds();
            if (bounds.isValid()) {
              map.fitBounds(bounds, { padding: [36, 36], maxZoom: 11 });
            }
          }
        }
      } catch (err) {
        console.error('Error loading GeoJSON boundary layer:', err);
      }
    };

    renderBoundaries();
    return () => {
      cancelled = true;
    };
  }, [boundaryLevel, filters.departamento, filters.provincia, filters.distrito]);

  // Render clustered EO-RS markers
  useEffect(() => {
    const cluster = clusterLayerRef.current;
    if (!cluster) return;

    cluster.clearLayers();

    const markers: L.Marker[] = [];
    for (const item of items) {
      if (!item.coords) continue;
      const { record, coords, distanceKm } = item;
      const isSelected = selectedRecord?.id === record.id;

      const marker = L.marker([coords.lat, coords.lng], {
        icon: createMarkerIcon(
          isSelected,
          coords.isExactVerified,
          record.estado === 'ACTIVO',
          record.manejaPeligrosos
        ),
      });

      const precisionText = coords.isExactVerified
        ? 'Coordenada exacta verificada'
        : `Referencial distrital INEI (UBIGEO ${coords.ubigeo || 'N/D'})`;

      const popupHtml = `
        <div style="padding: 10px 12px; min-width: 230px; max-width: 280px;">
          <div style="font-family: 'Plus Jakarta Sans', sans-serif; font-weight: 700; font-size: 13px; color: #0f172a; line-height: 1.3;">
            ${escapeHtml(record.razonSocial)}
          </div>
          <div style="font-family: 'IBM Plex Mono', monospace; font-size: 11px; color: #475569; margin-top: 4px;">
            RUC ${escapeHtml(record.ruc)} · ${escapeHtml(record.codigoRegistro)}
          </div>
          <div style="font-size: 11px; color: #334155; margin-top: 6px; padding-top: 6px; border-top: 1px solid #e2e8f0;">
            <div><strong>Ubicación:</strong> ${escapeHtml([coords.distrito, coords.provincia, coords.departamento].filter(Boolean).join(', '))}</div>
            <div style="color: ${coords.isExactVerified ? '#9304FF' : '#0061F3'}; margin-top: 2px;">${escapeHtml(precisionText)}</div>
            ${distanceKm != null ? `<div style="margin-top: 2px; font-family: 'IBM Plex Mono', monospace;">Distancia: ${distanceKm.toFixed(1)} km</div>` : ''}
          </div>
        </div>
      `;

      marker.bindPopup(popupHtml);
      marker.on('click', () => {
        onSelectRecordRef.current(record);
      });

      markers.push(marker);
    }

    cluster.addLayers(markers);
  }, [items, selectedRecord?.id]);

  // Center map smoothly when user selects a record from the list
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !selectedRecord) return;

    const item = items.find((i) => i.record.id === selectedRecord.id);
    if (item?.coords) {
      const targetZoom = Math.max(map.getZoom(), item.coords.isExactVerified ? 14 : 11);
      map.flyTo([item.coords.lat, item.coords.lng], targetZoom, { duration: 0.45 });
    }
  }, [selectedRecord?.id]);

  // Render nearby reference point and radius circle
  useEffect(() => {
    const group = nearbyLayerRef.current;
    const map = mapRef.current;
    if (!group || !map) return;

    group.clearLayers();
    if (!filters.nearbyCenter) return;

    const { lat, lng, label } = filters.nearbyCenter;
    const radiusMeters = filters.nearbyRadiusKm * 1000;

    const circle = L.circle([lat, lng], {
      radius: radiusMeters,
      color: '#03D6CE',
      weight: 2,
      fillColor: '#03D6CE',
      fillOpacity: 0.12,
      dashArray: '6 4',
    });

    const centerPin = L.circleMarker([lat, lng], {
      radius: 7,
      color: '#ffffff',
      weight: 2.5,
      fillColor: '#9304FF',
      fillOpacity: 1,
    }).bindTooltip(`${label} · Radio ${filters.nearbyRadiusKm} km`, {
      direction: 'top',
    });

    group.addLayer(circle);
    group.addLayer(centerPin);

    // Draw a subtle dashed connector line to the currently selected EO-RS when nearby point is active
    const selectedItem = selectedRecord
      ? items.find((i) => i.record.id === selectedRecord.id)
      : null;
    if (selectedItem?.coords) {
      const line = L.polyline(
        [
          [lat, lng],
          [selectedItem.coords.lat, selectedItem.coords.lng],
        ],
        {
          color: '#9304FF',
          weight: 2,
          dashArray: '5 5',
          opacity: 0.85,
        }
      );
      if (selectedItem.distanceKm != null) {
        line.bindTooltip(
          `${selectedItem.record.razonSocial} · ${selectedItem.distanceKm.toFixed(2)} km`,
          { sticky: true }
        );
      }
      group.addLayer(line);
    }

    const bounds = circle.getBounds();
    if (bounds.isValid()) {
      map.fitBounds(bounds, { padding: [40, 40], maxZoom: 13 });
    }
  }, [filters.nearbyCenter, filters.nearbyRadiusKm, selectedRecord?.id]);

  const handleLocateUser = () => {
    if (!navigator.geolocation) {
      setGeoNotice('Tu navegador no soporta geolocalización.');
      return;
    }
    setLocating(true);
    setGeoNotice(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        const lat = Number(pos.coords.latitude.toFixed(6));
        const lng = Number(pos.coords.longitude.toFixed(6));
        // Validate if within or near Peru
        if (lat < -20 || lat > 2 || lng < -83 || lng > -67) {
          setGeoNotice(
            'Tu ubicación detectada está fuera del Perú. Puedes seleccionar un punto directamente en el mapa.'
          );
        }
        onSetNearbyPoint({
          lat,
          lng,
          label: 'Mi ubicación actual',
        });
      },
      () => {
        setLocating(false);
        setGeoNotice(
          'No se pudo obtener tu ubicación. Usa "Seleccionar punto en mapa" para buscar EO-RS cercanas.'
        );
      },
      { enableHighAccuracy: false, timeout: 8000 }
    );
  };

  const handleResetView = () => {
    mapRef.current?.flyTo(PERU_CENTER, PERU_ZOOM, { duration: 0.5 });
  };

  return (
    <div
      className={`relative h-full w-full overflow-hidden bg-slate-50 ${pickPointMode ? 'eors-map-crosshair' : ''}`}
    >
      <div ref={containerRef} className="h-full w-full z-0" />

      {/* Pick-point mode instruction banner */}
      {pickPointMode && (
        <div className="absolute top-3 left-1/2 -translate-x-1/2 z-[450] flex items-center gap-3 rounded-lg bg-slate-900 px-4 py-2 text-xs font-medium text-white shadow-lg">
          <Crosshair className="h-4 w-4 text-[#03D6CE] shrink-0" />
          <span className="whitespace-nowrap">
            Haz clic en cualquier punto del mapa para buscar EO-RS cercanas
          </span>
          <button
            type="button"
            onClick={() => setPickPointMode(false)}
            className="rounded p-0.5 text-slate-300 hover:bg-slate-800 hover:text-white"
            aria-label="Cancelar selección de punto"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Geolocation notice */}
      {geoNotice && (
        <div className="absolute top-3 left-1/2 -translate-x-1/2 z-[450] flex items-center gap-2 rounded-lg border border-amber-200 bg-white px-3.5 py-2 text-xs text-amber-900 shadow-md max-w-md">
          <span>{geoNotice}</span>
          <button
            type="button"
            onClick={() => setGeoNotice(null)}
            className="text-amber-700 hover:text-amber-950 shrink-0"
            aria-label="Cerrar aviso"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Top-left Map Action Controls: Proximity Pick + Geolocation */}
      <div className="absolute top-3 left-3 z-[400] flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setPickPointMode((v) => !v)}
          className={`flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium shadow-sm transition-colors whitespace-nowrap ${
            pickPointMode
              ? 'border-[#9304FF] bg-[#9304FF] text-white'
              : 'border-slate-200 bg-white text-slate-800 hover:border-[#9304FF] hover:text-[#9304FF]'
          }`}
        >
          <Crosshair className="h-3.5 w-3.5 shrink-0" />
          <span>{pickPointMode ? 'Cancelar punto' : 'Empresas cercanas'}</span>
        </button>

        <button
          type="button"
          onClick={onOpenProjectCoords}
          className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-800 shadow-sm transition-colors hover:border-[#9304FF] hover:text-[#9304FF] whitespace-nowrap"
        >
          <MapPinned className="h-3.5 w-3.5 shrink-0" />
          <span>Coordenadas proyecto</span>
        </button>

        <button
          type="button"
          onClick={handleLocateUser}
          disabled={locating}
          className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-800 shadow-sm transition-colors hover:border-[#0061F3] hover:text-[#0061F3] disabled:opacity-60 whitespace-nowrap"
        >
          <LocateFixed className="h-3.5 w-3.5 shrink-0" />
          <span>{locating ? 'Ubicando...' : 'Mi ubicación'}</span>
        </button>

        {filters.nearbyCenter && (
          <button
            type="button"
            onClick={() => onSetNearbyPoint(null)}
            className="flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs font-medium text-slate-700 shadow-sm hover:bg-slate-50 whitespace-nowrap"
          >
            <X className="h-3.5 w-3.5" />
            <span>Quitar radio ({filters.nearbyRadiusKm} km)</span>
          </button>
        )}
      </div>

      {/* Top-right Zoom & Layers Controls */}
      <div className="absolute top-3 right-3 z-[400] flex flex-col items-end gap-2">
        <div className="flex flex-col overflow-hidden rounded-lg border border-slate-200 bg-white shadow-sm">
          <button
            type="button"
            onClick={() => mapRef.current?.zoomIn()}
            className="flex h-9 w-9 items-center justify-center text-slate-700 hover:bg-slate-50 hover:text-[#9304FF] border-b border-slate-200"
            title="Acercar"
            aria-label="Acercar mapa"
          >
            <Plus className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => mapRef.current?.zoomOut()}
            className="flex h-9 w-9 items-center justify-center text-slate-700 hover:bg-slate-50 hover:text-[#9304FF] border-b border-slate-200"
            title="Alejar"
            aria-label="Alejar mapa"
          >
            <Minus className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={handleResetView}
            className="flex h-9 w-9 items-center justify-center text-slate-700 hover:bg-slate-50 hover:text-[#9304FF]"
            title="Vista nacional del Perú"
            aria-label="Restablecer vista nacional"
          >
            <Maximize2 className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="relative">
          <button
            type="button"
            onClick={() => setLayersOpen((o) => !o)}
            className={`flex h-9 items-center gap-1.5 rounded-lg border px-3 text-xs font-medium shadow-sm transition-colors whitespace-nowrap ${
              layersOpen
                ? 'border-[#0061F3] bg-[#0061F3] text-white'
                : 'border-slate-200 bg-white text-slate-800 hover:border-[#0061F3]'
            }`}
          >
            <Layers className="h-3.5 w-3.5" />
            <span>Capas SIG</span>
          </button>

          {layersOpen && (
            <div className="absolute right-0 mt-1.5 w-56 rounded-lg border border-slate-200 bg-white p-3 shadow-lg">
              <p className="text-xs font-semibold text-slate-900 mb-2">
                Límites administrativos
              </p>
              <div className="grid grid-cols-2 gap-1.5 mb-3">
                {(
                  [
                    ['departamentos', 'Departamentos'],
                    ['provincias', 'Provincias'],
                    ['distritos', 'Distritos'],
                    ['none', 'Ocultar'],
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setBoundaryLevel(id)}
                    className={`rounded-md px-2 py-1.5 text-xs font-medium text-left transition-colors ${
                      boundaryLevel === id
                        ? 'bg-[#9304FF] text-white'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <p className="text-xs font-semibold text-slate-900 mb-2 pt-2 border-t border-slate-100">
                Mapa base
              </p>
              <div className="flex gap-1.5">
                <button
                  type="button"
                  onClick={() => setBasemap('osm')}
                  className={`flex-1 rounded-md px-2 py-1.5 text-xs font-medium transition-colors ${
                    basemap === 'osm'
                      ? 'bg-[#0061F3] text-white'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  OpenStreetMap
                </button>
                <button
                  type="button"
                  onClick={() => setBasemap('positron')}
                  className={`flex-1 rounded-md px-2 py-1.5 text-xs font-medium transition-colors ${
                    basemap === 'positron'
                      ? 'bg-[#0061F3] text-white'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  Claro
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Bottom-left Compact Legend */}
      <div className="absolute bottom-3 left-3 z-[400] max-w-xs rounded-lg border border-slate-200 bg-white/95 px-3 py-2 text-[11px] text-slate-700 shadow-sm backdrop-blur-xs">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="inline-flex items-center gap-1.5">
            <svg width="11" height="11" viewBox="0 0 24 24" aria-hidden="true">
              <polygon points="12,2 22,12 12,22 2,12" fill="#9304FF" stroke="#ffffff" strokeWidth="2" />
            </svg>
            Exacta verificada
          </span>
          <span className="inline-flex items-center gap-1.5">
            <svg width="10" height="10" viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="12" cy="12" r="9" fill="#0061F3" />
            </svg>
            Ref. distrital (Lista A)
          </span>
          <span className="inline-flex items-center gap-1.5">
            <svg width="10" height="10" viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="12" cy="12" r="9" fill="#03D6CE" />
            </svg>
            Ref. distrital (Lista B)
          </span>
        </div>
        <p className="mt-1 text-[10px] leading-snug text-slate-500">
          Marcadores muestran {filters.locationBasis === 'planta' ? 'planta de operaciones' : 'domicilio legal'} registrado, no la cobertura nacional del servicio.
        </p>
      </div>
    </div>
  );
}
