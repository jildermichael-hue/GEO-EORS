import {
  ChevronLeft,
  ChevronRight,
  FileText,
  ListFilter,
  Map as MapIcon,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { AdminPanelModal } from './components/AdminPanelModal.tsx';
import { DetailPanel } from './components/DetailPanel.tsx';
import { LeftFilterPanel } from './components/LeftFilterPanel.tsx';
import { PeruMap } from './components/PeruMap.tsx';
import { TopKpiBar } from './components/TopKpiBar.tsx';
import type {
  DatasetMetadata,
  EorsRecord,
  FilterState,
  UbigeoEntry,
} from './types/eors.ts';
import { exportFilteredToExcel } from './utils/excelExport.ts';
import { applyEorsFilters, haversineDistanceKm, type FilteredEorsItem } from './utils/geo.ts';

const INITIAL_FILTERS: FilterState = {
  search: '',
  departamento: '',
  provincia: '',
  distrito: '',
  locationBasis: 'planta',
  operaciones: [],
  wasteType: 'all',
  sectoralWaste: '',
  estado: 'all',
  precisionFilter: 'all',
  nearbyCenter: null,
  nearbyRadiusKm: 25,
};

type MobilePane = 'filters' | 'map' | 'detail';

export default function App() {
  const [records, setRecords] = useState<EorsRecord[]>([]);
  const [ubigeos, setUbigeos] = useState<UbigeoEntry[]>([]);
  const [metadata, setMetadata] = useState<DatasetMetadata | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [filters, setFilters] = useState<FilterState>(INITIAL_FILTERS);
  const [selectedRecordId, setSelectedRecordId] = useState<string | null>(null);
  const [mobilePane, setMobilePane] = useState<MobilePane>('map');
  const [projectCoordsOpen, setProjectCoordsOpen] = useState(false);
  const [leftPanelOpen, setLeftPanelOpen] = useState(true);
  const [rightPanelOpen, setRightPanelOpen] = useState(true);

  // Admin modal state (token kept strictly in React memory — never localStorage)
  const [adminOpen, setAdminOpen] = useState(false);
  const [adminToken, setAdminToken] = useState<string | null>(null);
  const [adminEditRecord, setAdminEditRecord] = useState<EorsRecord | null>(null);

  const fetchBootstrap = useCallback(async () => {
    setLoadError(null);
    try {
      const resp = await fetch('/api/bootstrap');
      if (!resp.ok) {
        throw new Error(`Error HTTP ${resp.status}`);
      }
      const data = (await resp.json()) as {
        metadata: DatasetMetadata;
        records: EorsRecord[];
        ubigeos: UbigeoEntry[];
      };
      setMetadata(data.metadata);
      setRecords(data.records);
      setUbigeos(data.ubigeos);
    } catch {
      setLoadError(
        'No se pudo cargar el registro oficial de EO-RS desde el servidor. Intenta nuevamente.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchBootstrap();
  }, [fetchBootstrap]);

  const filteredItems = useMemo(
    () => applyEorsFilters(records, filters),
    [records, filters]
  );

  const selectedItem = useMemo(
    () =>
      selectedRecordId
        ? filteredItems.find((i) => i.record.id === selectedRecordId) ||
          (() => {
            const raw = records.find((r) => r.id === selectedRecordId);
            return raw ? { record: raw, coords: null, distanceKm: null } : null;
          })()
        : null,
    [selectedRecordId, filteredItems, records]
  );

  const handleChangeFilters = useCallback((patch: Partial<FilterState>) => {
    setFilters((prev) => ({ ...prev, ...patch }));
  }, []);

  const handleResetFilters = useCallback(() => {
    setFilters(INITIAL_FILTERS);
  }, []);

  const handleSelectRecord = useCallback((record: EorsRecord) => {
    setSelectedRecordId(record.id);
    setRightPanelOpen(true);
    setMobilePane('detail');
  }, []);

  const handleSelectBoundary = useCallback(
    (
      level: 'departamento' | 'provincia' | 'distrito',
      payload: { departamento: string; provincia?: string; distrito?: string }
    ) => {
      // Match canonical UBIGEO spelling from catalog so cascading selects stay synchronized
      const findCanonicalDep = (raw: string) =>
        ubigeos.find((u) => u.departamento.toUpperCase() === raw.toUpperCase())
          ?.departamento || raw.toUpperCase();

      const dep = findCanonicalDep(payload.departamento);
      if (level === 'departamento') {
        setFilters((prev) => ({
          ...prev,
          departamento: dep,
          provincia: '',
          distrito: '',
        }));
      } else if (level === 'provincia') {
        const prov =
          ubigeos.find(
            (u) =>
              u.departamento === dep &&
              u.provincia.toUpperCase() === (payload.provincia || '').toUpperCase()
          )?.provincia || (payload.provincia || '').toUpperCase();
        setFilters((prev) => ({
          ...prev,
          departamento: dep,
          provincia: prov,
          distrito: '',
        }));
      } else {
        const prov =
          ubigeos.find(
            (u) =>
              u.departamento === dep &&
              u.provincia.toUpperCase() === (payload.provincia || '').toUpperCase()
          )?.provincia || (payload.provincia || '').toUpperCase();
        const dist =
          ubigeos.find(
            (u) =>
              u.departamento === dep &&
              u.provincia === prov &&
              u.distrito.toUpperCase() === (payload.distrito || '').toUpperCase()
          )?.distrito || (payload.distrito || '').toUpperCase();
        setFilters((prev) => ({
          ...prev,
          departamento: dep,
          provincia: prov,
          distrito: dist,
        }));
      }
    },
    [ubigeos]
  );

  const handleSetNearbyPoint = useCallback(
    (point: { lat: number; lng: number; label: string } | null) => {
      setFilters((prev) => ({ ...prev, nearbyCenter: point }));
    },
    []
  );

  const handleLocateProjectCoords = useCallback(
    (lat: number, lng: number, projectName?: string): { nearest: FilteredEorsItem | null } => {
      // Evaluate across all records matching active operational/waste/status filters (without conflicting UBIGEO restriction)
      const baseFilters: FilterState = {
        ...filters,
        departamento: '',
        provincia: '',
        distrito: '',
        nearbyCenter: null,
      };
      const candidates = applyEorsFilters(records, baseFilters)
        .filter((item) => item.coords != null)
        .map((item) => ({
          ...item,
          distanceKm: haversineDistanceKm(lat, lng, item.coords!.lat, item.coords!.lng),
        }))
        .sort((a, b) => a.distanceKm - b.distanceKm);

      const nearest = candidates[0] ?? null;
      const label = projectName
        ? `${projectName} (${lat.toFixed(4)}, ${lng.toFixed(4)})`
        : `Mi proyecto (${lat.toFixed(4)}, ${lng.toFixed(4)})`;

      const suggestedRadius = nearest
        ? Math.max(25, Math.ceil((nearest.distanceKm + 10) / 5) * 5)
        : 25;

      setFilters((prev) => ({
        ...prev,
        departamento: '',
        provincia: '',
        distrito: '',
        nearbyCenter: { lat, lng, label },
        nearbyRadiusKm: suggestedRadius,
      }));

      if (nearest) {
        setSelectedRecordId(nearest.record.id);
      }

      return { nearest };
    },
    [filters, records]
  );

  const handleOpenProjectCoordsFromMap = useCallback(() => {
    setProjectCoordsOpen(true);
    setLeftPanelOpen(true);
    setMobilePane('filters');
  }, []);

  const handleExportExcel = useCallback(() => {
    exportFilteredToExcel(filteredItems, filters, metadata);
  }, [filteredItems, filters, metadata]);

  const handleOpenAdminForRecord = useCallback((rec: EorsRecord) => {
    setAdminEditRecord(rec);
    setAdminOpen(true);
  }, []);

  return (
    <div className="flex h-dvh w-screen flex-col overflow-hidden bg-white text-slate-900">
      {/* Top Header + Dynamic KPI Panel */}
      <TopKpiBar
        totalRecords={records.length}
        filteredItems={filteredItems}
        metadata={metadata}
        onExportExcel={handleExportExcel}
        onOpenAdmin={() => {
          setAdminEditRecord(null);
          setAdminOpen(true);
        }}
        isAdminAuthenticated={Boolean(adminToken)}
      />

      {/* Loading / Error Banner */}
      {loadError && (
        <div className="flex items-center justify-between bg-rose-50 border-b border-rose-200 px-4 py-2 text-xs text-rose-800 shrink-0">
          <span>{loadError}</span>
          <button
            type="button"
            onClick={() => {
              setLoading(true);
              fetchBootstrap();
            }}
            className="font-semibold text-rose-900 underline ml-3"
          >
            Reintentar
          </button>
        </div>
      )}

      {/* Main 3-Panel GIS Workspace (Desktop) / Responsive Panes (Mobile) */}
      <main className="relative flex flex-1 min-h-0 overflow-hidden">
        {loading ? (
          <div className="flex flex-1 items-center justify-center bg-slate-50">
            <div className="text-center space-y-2">
              <div className="mx-auto h-7 w-7 animate-spin rounded-full border-2 border-slate-200 border-t-[#9304FF]" />
              <p className="text-sm font-medium text-slate-700">
                Cargando registro oficial EO-RS del MINAM y catálogo UBIGEO...
              </p>
            </div>
          </div>
        ) : (
          <>
            {/* Left Panel: Search, Dependent Filters & Company List */}
            <div
              className={`${
                mobilePane === 'filters' ? 'flex' : 'hidden'
              } ${
                leftPanelOpen ? 'lg:flex' : 'lg:hidden'
              } w-full lg:w-[360px] xl:w-[390px] shrink-0 h-full`}
            >
              <LeftFilterPanel
                filters={filters}
                onChangeFilters={handleChangeFilters}
                onResetFilters={handleResetFilters}
                ubigeos={ubigeos}
                filteredItems={filteredItems}
                selectedRecord={selectedItem?.record ?? null}
                onSelectRecord={handleSelectRecord}
                projectCoordsOpen={projectCoordsOpen}
                onToggleProjectCoords={setProjectCoordsOpen}
                onLocateProjectCoords={handleLocateProjectCoords}
              />
            </div>

            {/* Center Panel: Interactive Peru Map with Desktop Edge Toggles */}
            <div
              className={`relative ${
                mobilePane === 'map' ? 'flex' : 'hidden'
              } lg:flex flex-1 min-w-0 h-full`}
            >
              {/* Desktop Left Panel Hide/Show Toggle */}
              <button
                type="button"
                onClick={() => setLeftPanelOpen((v) => !v)}
                title={leftPanelOpen ? 'Ocultar panel izquierdo' : 'Mostrar panel de filtros y lista'}
                aria-label={leftPanelOpen ? 'Ocultar panel izquierdo' : 'Mostrar panel de filtros y lista'}
                className="hidden lg:flex absolute left-0 top-1/2 -translate-y-1/2 z-[460] h-14 w-6 items-center justify-center rounded-r-lg border border-l-0 border-slate-200 bg-white text-slate-600 shadow-md transition-colors hover:bg-slate-50 hover:text-[#9304FF]"
              >
                {leftPanelOpen ? (
                  <ChevronLeft className="h-4 w-4" />
                ) : (
                  <ChevronRight className="h-4 w-4" />
                )}
              </button>

              <PeruMap
                items={filteredItems}
                selectedRecord={selectedItem?.record ?? null}
                onSelectRecord={handleSelectRecord}
                filters={filters}
                onSelectBoundary={handleSelectBoundary}
                onSetNearbyPoint={handleSetNearbyPoint}
                onOpenProjectCoords={handleOpenProjectCoordsFromMap}
              />

              {/* Desktop Right Panel Hide/Show Toggle */}
              <button
                type="button"
                onClick={() => setRightPanelOpen((v) => !v)}
                title={rightPanelOpen ? 'Ocultar panel derecho' : 'Mostrar ficha técnica'}
                aria-label={rightPanelOpen ? 'Ocultar panel derecho' : 'Mostrar ficha técnica'}
                className="hidden lg:flex absolute right-0 top-1/2 -translate-y-1/2 z-[460] h-14 w-6 items-center justify-center rounded-l-lg border border-r-0 border-slate-200 bg-white text-slate-600 shadow-md transition-colors hover:bg-slate-50 hover:text-[#9304FF]"
              >
                {rightPanelOpen ? (
                  <ChevronRight className="h-4 w-4" />
                ) : (
                  <ChevronLeft className="h-4 w-4" />
                )}
              </button>
            </div>

            {/* Right Panel: Selected EO-RS Official Detail Sheet */}
            <div
              className={`${
                mobilePane === 'detail' ? 'flex' : 'hidden'
              } ${
                rightPanelOpen ? 'lg:flex' : 'lg:hidden'
              } w-full lg:w-[360px] xl:w-[400px] shrink-0 h-full`}
            >
              <DetailPanel
                record={selectedItem?.record ?? null}
                distanceKm={selectedItem?.distanceKm ?? null}
                metadata={metadata}
                onClose={
                  selectedItem
                    ? () => {
                        setSelectedRecordId(null);
                        setMobilePane('map');
                      }
                    : undefined
                }
                onEditInAdmin={handleOpenAdminForRecord}
              />
            </div>
          </>
        )}
      </main>

      {/* Mobile Bottom Navigation Switcher (< 1024px) */}
      <nav
        aria-label="Navegación móvil de paneles"
        className="flex lg:hidden items-center border-t border-slate-200 bg-white shrink-0 h-12"
      >
        <button
          type="button"
          onClick={() => setMobilePane('filters')}
          className={`flex-1 flex items-center justify-center gap-1.5 h-full text-xs font-semibold transition-colors ${
            mobilePane === 'filters' ? 'text-[#9304FF]' : 'text-slate-600'
          }`}
        >
          <ListFilter className="h-4 w-4" />
          <span>Filtros ({filteredItems.length})</span>
        </button>
        <button
          type="button"
          onClick={() => setMobilePane('map')}
          className={`flex-1 flex items-center justify-center gap-1.5 h-full text-xs font-semibold border-x border-slate-100 transition-colors ${
            mobilePane === 'map' ? 'text-[#9304FF]' : 'text-slate-600'
          }`}
        >
          <MapIcon className="h-4 w-4" />
          <span>Mapa</span>
        </button>
        <button
          type="button"
          onClick={() => setMobilePane('detail')}
          className={`flex-1 flex items-center justify-center gap-1.5 h-full text-xs font-semibold transition-colors ${
            mobilePane === 'detail' ? 'text-[#9304FF]' : 'text-slate-600'
          }`}
        >
          <FileText className="h-4 w-4" />
          <span>Ficha</span>
        </button>
      </nav>

      {/* Admin Panel Modal */}
      <AdminPanelModal
        open={adminOpen}
        onClose={() => {
          setAdminOpen(false);
          setAdminEditRecord(null);
        }}
        adminToken={adminToken}
        onSetAdminToken={setAdminToken}
        metadata={metadata}
        records={records}
        initialEditRecord={adminEditRecord}
        onDataUpdated={fetchBootstrap}
      />
    </div>
  );
}
