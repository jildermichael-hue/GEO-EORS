import {
  ChevronDown,
  ChevronUp,
  MapPinned,
  RotateCcw,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  AUTHORIZED_OPERATIONS,
  SECTORAL_WASTE_TYPES,
  type AuthorizedOperation,
  type EorsRecord,
  type EorsStatus,
  type FilterState,
  type SectoralWasteType,
  type UbigeoEntry,
} from '../types/eors.ts';
import type { FilteredEorsItem } from '../utils/geo.ts';

interface LeftFilterPanelProps {
  filters: FilterState;
  onChangeFilters: (next: Partial<FilterState>) => void;
  onResetFilters: () => void;
  ubigeos: UbigeoEntry[];
  filteredItems: FilteredEorsItem[];
  selectedRecord: EorsRecord | null;
  onSelectRecord: (record: EorsRecord) => void;
  projectCoordsOpen: boolean;
  onToggleProjectCoords: (open: boolean) => void;
  onLocateProjectCoords: (lat: number, lng: number, projectName?: string) => {
    nearest: FilteredEorsItem | null;
  };
}

const PAGE_SIZE = 60;

export function LeftFilterPanel({
  filters,
  onChangeFilters,
  onResetFilters,
  ubigeos,
  filteredItems,
  selectedRecord,
  onSelectRecord,
  projectCoordsOpen,
  onToggleProjectCoords,
  onLocateProjectCoords,
}: LeftFilterPanelProps) {
  const [filtersExpanded, setFiltersExpanded] = useState(true);
  const [opsExpanded, setOpsExpanded] = useState(false);
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [projLat, setProjLat] = useState('');
  const [projLng, setProjLng] = useState('');
  const [projName, setProjName] = useState('');
  const [projError, setProjError] = useState<string | null>(null);
  const [nearestSummary, setNearestSummary] = useState<{
    name: string;
    distanceKm: number;
  } | null>(null);

  // Dependent UBIGEO dropdown lists (Departamento -> Provincia -> Distrito)
  const departamentos = useMemo(() => {
    const set = new Set<string>();
    for (const u of ubigeos) set.add(u.departamento);
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'es'));
  }, [ubigeos]);

  const provincias = useMemo(() => {
    if (!filters.departamento) return [];
    const set = new Set<string>();
    for (const u of ubigeos) {
      if (u.departamento === filters.departamento) set.add(u.provincia);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'es'));
  }, [ubigeos, filters.departamento]);

  const distritos = useMemo(() => {
    if (!filters.departamento || !filters.provincia) return [];
    const set = new Set<string>();
    for (const u of ubigeos) {
      if (
        u.departamento === filters.departamento &&
        u.provincia === filters.provincia
      ) {
        set.add(u.distrito);
      }
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'es'));
  }, [ubigeos, filters.departamento, filters.provincia]);

  const activeFilterCount =
    (filters.search ? 1 : 0) +
    (filters.departamento ? 1 : 0) +
    (filters.provincia ? 1 : 0) +
    (filters.distrito ? 1 : 0) +
    (filters.wasteType !== 'all' ? 1 : 0) +
    (filters.sectoralWaste ? 1 : 0) +
    (filters.estado !== 'all' ? 1 : 0) +
    (filters.precisionFilter !== 'all' ? 1 : 0) +
    (filters.nearbyCenter ? 1 : 0) +
    filters.operaciones.length;

  const toggleOperation = (op: AuthorizedOperation) => {
    const exists = filters.operaciones.includes(op);
    const next = exists
      ? filters.operaciones.filter((o) => o !== op)
      : [...filters.operaciones, op];
    onChangeFilters({ operaciones: next });
    setVisibleCount(PAGE_SIZE);
  };

  const handleLatChange = (val: string) => {
    setProjError(null);
    // Support pasting combined "lat, lng" directly into Latitud input
    const pairMatch = val.match(/^\s*(-?\d+(?:\.\d+)?)\s*[,;\s]\s*(-?\d+(?:\.\d+)?)\s*$/);
    if (pairMatch) {
      setProjLat(pairMatch[1]);
      setProjLng(pairMatch[2]);
      return;
    }
    setProjLat(val);
  };

  const handleSubmitProjectCoords = (e: React.FormEvent) => {
    e.preventDefault();
    setProjError(null);
    setNearestSummary(null);

    const latNum = Number(projLat.replace(',', '.').trim());
    const lngNum = Number(projLng.replace(',', '.').trim());

    if (!Number.isFinite(latNum) || !Number.isFinite(lngNum)) {
      setProjError('Ingresa valores numéricos válidos en grados decimales (ej. -12.0464 y -77.0428).');
      return;
    }

    if (latNum < -18.6 || latNum > 0.2 || lngNum < -81.6 || lngNum > -68.4) {
      setProjError('Las coordenadas deben encontrarse dentro del territorio peruano (Lat: -18.5 a 0.2, Lng: -81.5 a -68.5).');
      return;
    }

    const { nearest } = onLocateProjectCoords(latNum, lngNum, projName.trim() || undefined);
    setVisibleCount(PAGE_SIZE);

    if (!nearest || nearest.distanceKm == null) {
      setProjError('No se encontraron EO-RS georreferenciadas con los filtros actuales.');
      return;
    }

    setNearestSummary({
      name: nearest.record.razonSocial,
      distanceKm: nearest.distanceKm,
    });
  };

  const visibleItems = filteredItems.slice(0, visibleCount);

  return (
    <aside className="flex h-full w-full flex-col bg-white border-r border-slate-200 overflow-hidden">
      {/* Search Bar */}
      <div className="p-3.5 border-b border-slate-200 shrink-0">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
          <input
            type="text"
            value={filters.search}
            onChange={(e) => {
              onChangeFilters({ search: e.target.value });
              setVisibleCount(PAGE_SIZE);
            }}
            placeholder="Buscar razón social, RUC o código EO-RS..."
            aria-label="Buscar por razón social, RUC o número de registro"
            className="w-full rounded-lg border border-slate-200 bg-slate-50/70 pl-9 pr-8 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#9304FF] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#9304FF]/15"
          />
          {filters.search && (
            <button
              type="button"
              onClick={() => onChangeFilters({ search: '' })}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
              aria-label="Limpiar búsqueda"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        {/* Filter drawer toggle + Project Coords toggle + Reset */}
        <div className="mt-2.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setFiltersExpanded((v) => !v)}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 hover:text-[#9304FF] whitespace-nowrap"
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              <span>
                Filtros{activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}
              </span>
              {filtersExpanded ? (
                <ChevronUp className="h-3.5 w-3.5" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5" />
              )}
            </button>

            <button
              type="button"
              onClick={() => onToggleProjectCoords(!projectCoordsOpen)}
              className={`inline-flex items-center gap-1 text-xs font-semibold transition-colors whitespace-nowrap ${
                projectCoordsOpen || filters.nearbyCenter
                  ? 'text-[#9304FF]'
                  : 'text-[#0061F3] hover:text-[#9304FF]'
              }`}
            >
              <MapPinned className="h-3.5 w-3.5" />
              <span>Mi proyecto</span>
            </button>
          </div>

          {activeFilterCount > 0 && (
            <button
              type="button"
              onClick={() => {
                onResetFilters();
                setNearestSummary(null);
                setVisibleCount(PAGE_SIZE);
              }}
              className="inline-flex items-center gap-1 text-xs font-medium text-[#0061F3] hover:underline whitespace-nowrap"
            >
              <RotateCcw className="h-3 w-3" />
              <span>Restablecer</span>
            </button>
          )}
        </div>

        {/* Project Coordinates Form to locate nearest EO-RS */}
        {projectCoordsOpen && (
          <form
            onSubmit={handleSubmitProjectCoords}
            className="mt-3 rounded-lg border border-slate-200 bg-slate-50/70 p-3 space-y-2.5"
          >
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold text-slate-800">
                Coordenadas de mi proyecto (WGS84)
              </p>
              <button
                type="button"
                onClick={() => onToggleProjectCoords(false)}
                className="text-slate-400 hover:text-slate-700"
                aria-label="Cerrar coordenadas de proyecto"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-0.5">
                  Latitud
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  required
                  value={projLat}
                  onChange={(e) => handleLatChange(e.target.value)}
                  placeholder="-12.046374"
                  className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#9304FF] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-0.5">
                  Longitud
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  required
                  value={projLng}
                  onChange={(e) => {
                    setProjError(null);
                    setProjLng(e.target.value);
                  }}
                  placeholder="-77.042793"
                  className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#9304FF] focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-medium text-slate-600 mb-0.5">
                Nombre del proyecto (opcional)
              </label>
              <input
                type="text"
                value={projName}
                onChange={(e) => setProjName(e.target.value)}
                placeholder="Ej. Planta industrial Lurín"
                className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#9304FF] focus:outline-none"
              />
            </div>

            {projError && (
              <p className="text-[11px] text-rose-700 leading-snug">{projError}</p>
            )}

            {nearestSummary && (
              <div className="rounded-md border border-slate-200 bg-white px-2.5 py-2 text-[11px] text-slate-700">
                <p className="font-semibold text-[#9304FF]">EO-RS más cercana ubicada</p>
                <p className="mt-0.5 font-medium text-slate-900 leading-snug">
                  {nearestSummary.name}
                </p>
                <p className="font-mono text-[11px] text-[#0061F3] tabular-nums">
                  Distancia referencial: {nearestSummary.distanceKm.toFixed(2)} km
                </p>
              </div>
            )}

            <button
              type="submit"
              className="w-full rounded-lg bg-[#9304FF] py-2 text-xs font-semibold text-white transition-colors hover:bg-[#7400CC]"
            >
              Ubicar EO-RS más cercana
            </button>
          </form>
        )}
      </div>

      {/* Collapsible Filter Controls */}
      {filtersExpanded && (
        <div className="border-b border-slate-200 bg-slate-50/50 px-3.5 py-3 space-y-3 max-h-[50%] overflow-y-auto gis-scroll shrink-0">
          {/* Geographic Basis Toggle */}
          <div>
            <div className="flex items-center justify-between mb-1">
              <span className="text-[11px] font-semibold text-slate-600">
                Ubicación geográfica (UBIGEO)
              </span>
              <span className="text-[10px] text-slate-500">No limita cobertura</span>
            </div>
            <div className="grid grid-cols-2 gap-1 rounded-lg bg-slate-200/70 p-0.5 mb-2">
              <button
                type="button"
                onClick={() =>
                  onChangeFilters({
                    locationBasis: 'planta',
                    departamento: '',
                    provincia: '',
                    distrito: '',
                  })
                }
                className={`rounded-md py-1 text-[11px] font-medium transition-colors ${
                  filters.locationBasis === 'planta'
                    ? 'bg-white text-[#9304FF] shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Planta de operaciones
              </button>
              <button
                type="button"
                onClick={() =>
                  onChangeFilters({
                    locationBasis: 'domicilio',
                    departamento: '',
                    provincia: '',
                    distrito: '',
                  })
                }
                className={`rounded-md py-1 text-[11px] font-medium transition-colors ${
                  filters.locationBasis === 'domicilio'
                    ? 'bg-white text-[#9304FF] shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Domicilio legal
              </button>
            </div>

            {/* Dependent Selects: Departamento -> Provincia -> Distrito */}
            <div className="grid grid-cols-1 gap-1.5">
              <select
                value={filters.departamento}
                onChange={(e) => {
                  onChangeFilters({
                    departamento: e.target.value,
                    provincia: '',
                    distrito: '',
                  });
                  setVisibleCount(PAGE_SIZE);
                }}
                aria-label="Filtrar por departamento"
                className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 focus:border-[#0061F3] focus:outline-none"
              >
                <option value="">Todos los departamentos ({departamentos.length})</option>
                {departamentos.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>

              <div className="grid grid-cols-2 gap-1.5">
                <select
                  value={filters.provincia}
                  disabled={!filters.departamento}
                  onChange={(e) => {
                    onChangeFilters({
                      provincia: e.target.value,
                      distrito: '',
                    });
                    setVisibleCount(PAGE_SIZE);
                  }}
                  aria-label="Filtrar por provincia"
                  className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 focus:border-[#0061F3] focus:outline-none disabled:bg-slate-100 disabled:text-slate-400"
                >
                  <option value="">
                    {filters.departamento
                      ? `Provincia (${provincias.length})`
                      : 'Provincia'}
                  </option>
                  {provincias.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>

                <select
                  value={filters.distrito}
                  disabled={!filters.provincia}
                  onChange={(e) => {
                    onChangeFilters({ distrito: e.target.value });
                    setVisibleCount(PAGE_SIZE);
                  }}
                  aria-label="Filtrar por distrito"
                  className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 focus:border-[#0061F3] focus:outline-none disabled:bg-slate-100 disabled:text-slate-400"
                >
                  <option value="">
                    {filters.provincia ? `Distrito (${distritos.length})` : 'Distrito'}
                  </option>
                  {distritos.map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          {/* Nearby Radius Slider (visible when point selected on map or geolocation) */}
          {filters.nearbyCenter && (
            <div className="rounded-lg border border-slate-200 bg-white p-2.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-slate-800 truncate pr-2">
                  Radio de cercanía
                </span>
                <span className="font-mono font-semibold text-[#9304FF] tabular-nums shrink-0">
                  {filters.nearbyRadiusKm} km
                </span>
              </div>
              <input
                type="range"
                min={5}
                max={Math.max(150, filters.nearbyRadiusKm)}
                step={5}
                value={filters.nearbyRadiusKm}
                onChange={(e) =>
                  onChangeFilters({ nearbyRadiusKm: Number(e.target.value) })
                }
                aria-label="Radio de búsqueda en kilómetros"
                className="mt-1.5 w-full accent-[#9304FF]"
              />
              <div className="mt-1 flex items-center justify-between text-[10px] text-slate-500">
                <span className="truncate">{filters.nearbyCenter.label}</span>
                <button
                  type="button"
                  onClick={() => onChangeFilters({ nearbyCenter: null })}
                  className="text-[#0061F3] hover:underline shrink-0 ml-2"
                >
                  Quitar
                </button>
              </div>
            </div>
          )}

          {/* Waste Classification Filter (Lista A / Lista B) */}
          <div>
            <p className="text-[11px] font-semibold text-slate-600 mb-1">
              Tipo de residuos (Anexos D.S. 014-2017-MINAM)
            </p>
            <div className="grid grid-cols-4 gap-1 rounded-lg bg-slate-200/70 p-0.5">
              {(
                [
                  ['all', 'Todos'],
                  ['peligrosos', 'Peligrosos'],
                  ['no_peligrosos', 'No pelig.'],
                  ['ambos', 'Ambos'],
                ] as const
              ).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => {
                    onChangeFilters({ wasteType: val });
                    setVisibleCount(PAGE_SIZE);
                  }}
                  className={`rounded-md py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
                    filters.wasteType === val
                      ? 'bg-white text-[#9304FF] shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="mt-1.5 grid grid-cols-2 gap-1.5">
              <select
                value={filters.sectoralWaste}
                onChange={(e) => {
                  onChangeFilters({
                    sectoralWaste: e.target.value as SectoralWasteType | '',
                  });
                  setVisibleCount(PAGE_SIZE);
                }}
                aria-label="Filtrar por residuo sectorial"
                className="w-full rounded-md border border-slate-200 bg-white px-2 py-1.5 text-xs text-slate-800 focus:border-[#0061F3] focus:outline-none"
              >
                <option value="">Residuo sectorial: Todos</option>
                {SECTORAL_WASTE_TYPES.map((sw) => (
                  <option key={sw} value={sw}>
                    {sw}
                  </option>
                ))}
              </select>

              <select
                value={filters.estado}
                onChange={(e) => {
                  onChangeFilters({ estado: e.target.value as 'all' | EorsStatus });
                  setVisibleCount(PAGE_SIZE);
                }}
                aria-label="Filtrar por estado del registro"
                className="w-full rounded-md border border-slate-200 bg-white px-2 py-1.5 text-xs text-slate-800 focus:border-[#0061F3] focus:outline-none"
              >
                <option value="all">Estado: Todos</option>
                <option value="ACTIVO">Activo</option>
                <option value="INACTIVO">Inactivo</option>
                <option value="NULIDAD">Nulidad</option>
              </select>
            </div>
          </div>

          {/* Authorized Operations Multi-Select */}
          <div>
            <button
              type="button"
              onClick={() => setOpsExpanded((v) => !v)}
              className="flex w-full items-center justify-between text-[11px] font-semibold text-slate-600 hover:text-slate-900"
            >
              <span>
                Operaciones autorizadas
                {filters.operaciones.length > 0
                  ? ` (${filters.operaciones.length} selec.)`
                  : ''}
              </span>
              {opsExpanded ? (
                <ChevronUp className="h-3.5 w-3.5" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5" />
              )}
            </button>

            {opsExpanded && (
              <div className="mt-1.5 flex flex-wrap gap-1">
                {AUTHORIZED_OPERATIONS.map((op) => {
                  const selected = filters.operaciones.includes(op);
                  return (
                    <button
                      key={op}
                      type="button"
                      onClick={() => toggleOperation(op)}
                      className={`rounded-md border px-2 py-1 text-[11px] font-medium text-left transition-colors ${
                        selected
                          ? 'border-[#9304FF] bg-[#9304FF] text-white'
                          : 'border-slate-200 bg-white text-slate-700 hover:border-[#0061F3] hover:text-[#0061F3]'
                      }`}
                    >
                      {op}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Results Header */}
      <div className="flex items-center justify-between px-3.5 py-2 border-b border-slate-200 bg-white text-xs shrink-0">
        <span className="font-semibold text-slate-800 tabular-nums">
          {filteredItems.length.toLocaleString('es-PE')}{' '}
          {filteredItems.length === 1 ? 'empresa encontrada' : 'empresas encontradas'}
        </span>
        {filters.nearbyCenter && (
          <span className="text-[11px] text-[#0061F3]">Ordenado por cercanía</span>
        )}
      </div>

      {/* Scrollable Company List */}
      <div className="flex-1 overflow-y-auto gis-scroll divide-y divide-slate-100">
        {visibleItems.length === 0 ? (
          <div className="px-5 py-10 text-center">
            <p className="text-sm font-semibold text-slate-800">
              No hay EO-RS coincidentes
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Ajusta los filtros geográficos, de residuos u operaciones, o restablece la búsqueda.
            </p>
            <button
              type="button"
              onClick={onResetFilters}
              className="mt-4 rounded-lg bg-[#9304FF] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#7400CC]"
            >
              Restablecer filtros
            </button>
          </div>
        ) : (
          <>
            {visibleItems.map(({ record, coords, distanceKm }) => {
              const isSelected = selectedRecord?.id === record.id;
              const locStr = [coords?.distrito, coords?.departamento]
                .filter(Boolean)
                .join(', ');
              const wasteSummary =
                record.manejaPeligrosos && record.manejaNoPeligrosos
                  ? 'Peligrosos y No peligrosos'
                  : record.manejaPeligrosos
                    ? 'Peligrosos (Lista A)'
                    : record.manejaNoPeligrosos
                      ? 'No peligrosos (Lista B)'
                      : 'Residuos no consignados';

              return (
                <button
                  key={record.id}
                  type="button"
                  onClick={() => onSelectRecord(record)}
                  className={`w-full text-left px-3.5 py-3 transition-colors focus:outline-none ${
                    isSelected
                      ? 'bg-[#9304FF]/[0.06] ring-1 ring-inset ring-[#9304FF]/30'
                      : 'hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <h3
                      className={`text-[13px] font-semibold leading-snug ${
                        isSelected ? 'text-[#9304FF]' : 'text-slate-900'
                      }`}
                    >
                      {record.razonSocial}
                    </h3>
                    <span
                      className={`text-[10px] font-mono font-medium shrink-0 mt-0.5 ${
                        record.estado === 'ACTIVO'
                          ? 'text-emerald-700'
                          : record.estado === 'INACTIVO'
                            ? 'text-slate-500'
                            : 'text-rose-700'
                      }`}
                    >
                      {record.estado === 'ACTIVO'
                        ? 'ACTIVO'
                        : record.estado === 'INACTIVO'
                          ? 'INACTIVO'
                          : 'NULIDAD'}
                    </span>
                  </div>

                  {/* Clean unboxed typographic metadata */}
                  <div className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] font-mono text-slate-500 tabular-nums">
                    <span>RUC {record.ruc}</span>
                    <span aria-hidden="true">·</span>
                    <span>{record.codigoRegistro}</span>
                  </div>

                  <div className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-slate-600">
                    <span className="truncate max-w-[200px]">
                      {locStr || 'Ubicación pendiente'}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span
                      className={
                        record.manejaPeligrosos ? 'text-[#0061F3] font-medium' : 'text-slate-600'
                      }
                    >
                      {wasteSummary}
                    </span>
                    {distanceKm != null && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono font-medium text-[#9304FF] tabular-nums">
                          {distanceKm.toFixed(1)} km
                        </span>
                      </>
                    )}
                  </div>
                </button>
              );
            })}

            {visibleCount < filteredItems.length && (
              <div className="p-3 text-center">
                <button
                  type="button"
                  onClick={() => setVisibleCount((c) => c + PAGE_SIZE)}
                  className="w-full rounded-lg border border-slate-200 bg-white py-2 text-xs font-medium text-slate-700 hover:border-[#9304FF] hover:text-[#9304FF]"
                >
                  Mostrar más ({filteredItems.length - visibleCount} restantes)
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </aside>
  );
}
