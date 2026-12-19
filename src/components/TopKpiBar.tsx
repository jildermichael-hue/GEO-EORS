import { Download, ShieldCheck } from 'lucide-react';
import type { DatasetMetadata } from '../types/eors.ts';
import type { FilteredEorsItem } from '../utils/geo.ts';

interface TopKpiBarProps {
  totalRecords: number;
  filteredItems: FilteredEorsItem[];
  metadata: DatasetMetadata | null;
  onExportExcel: () => void;
  onOpenAdmin: () => void;
  isAdminAuthenticated: boolean;
}

export function TopKpiBar({
  totalRecords,
  filteredItems,
  metadata,
  onExportExcel,
  onOpenAdmin,
  isAdminAuthenticated,
}: TopKpiBarProps) {
  const matched = filteredItems.length;
  let activos = 0;
  let peligrosos = 0;
  let noPeligrosos = 0;
  let verificadas = 0;
  const departamentosSet = new Set<string>();

  for (const item of filteredItems) {
    const r = item.record;
    if (r.estado === 'ACTIVO') activos += 1;
    if (r.manejaPeligrosos) peligrosos += 1;
    if (r.manejaNoPeligrosos) noPeligrosos += 1;
    if (r.geocodePrecision === 'exacta_verificada') verificadas += 1;
    if (item.coords?.departamento) departamentosSet.add(item.coords.departamento);
  }

  const pctMatched = totalRecords > 0 ? Math.round((matched / totalRecords) * 100) : 0;

  return (
    <div className="shrink-0 bg-white border-b border-slate-200 z-30">
      {/* Row 1: Minimalist 3-Zone Top Header */}
      <header className="flex items-center justify-between gap-4 px-4 lg:px-5 h-13 border-b border-slate-100">
        {/* Zone 1: Brand Wordmark (single line) */}
        <div className="flex items-center gap-2.5 min-w-0 shrink-0">
          <svg
            width="24"
            height="24"
            viewBox="0 0 28 28"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
            aria-hidden="true"
            className="shrink-0"
          >
            <rect width="28" height="28" rx="7" fill="#9304FF" />
            <path
              d="M14 6.5C10.41 6.5 7.5 9.41 7.5 13C7.5 17.8 14 22.5 14 22.5C14 22.5 20.5 17.8 20.5 13C20.5 9.41 17.59 6.5 14 6.5Z"
              stroke="#03D6CE"
              strokeWidth="2.1"
            />
            <circle cx="14" cy="12.75" r="2.5" fill="#FFFFFF" />
          </svg>
          <span className="font-display text-base font-bold tracking-tight text-slate-900 whitespace-nowrap">
            GEO-EORS Perú <span className="font-mono text-xs font-semibold text-[#9304FF]">V1</span>
          </span>
        </div>

        {/* Zone 2: Quiet Official Source Traceability */}
        <div className="hidden md:flex items-center gap-2 text-xs text-slate-500 truncate">
          <span className="truncate">
            Fuente: {metadata?.fuentePrincipal || 'MINAM — DGGRS'}
          </span>
          <span aria-hidden="true">·</span>
          <span className="font-mono tabular-nums whitespace-nowrap shrink-0">
            Actualizado {metadata?.fechaActualizacionFuente || '—'}
          </span>
        </div>

        {/* Zone 3: Actions */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onExportExcel}
            disabled={matched === 0}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:border-[#0061F3] hover:text-[#0061F3] disabled:opacity-45 whitespace-nowrap shrink-0"
          >
            <Download className="h-3.5 w-3.5 shrink-0" />
            <span className="hidden sm:inline">Exportar Excel</span>
            <span className="sm:hidden">Excel</span>
          </button>

          <button
            type="button"
            onClick={onOpenAdmin}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#9304FF] px-3.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#7400CC] whitespace-nowrap shrink-0"
          >
            <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
            <span>{isAdminAuthenticated ? 'Administración' : 'Panel Admin'}</span>
          </button>
        </div>
      </header>

      {/* Row 2: Dynamic KPI Strip reflecting current active filters */}
      <section
        aria-label="Indicadores dinámicos de EO-RS coincidentes"
        className="hidden sm:grid grid-cols-5 divide-x divide-slate-200 bg-slate-50/70 px-4 lg:px-5 py-2"
      >
        <div className="pr-3">
          <p className="text-[11px] font-medium text-slate-500">Coincidentes</p>
          <div className="mt-0.5 flex items-baseline gap-2">
            <span className="font-mono text-lg font-semibold text-[#9304FF] tabular-nums">
              {matched.toLocaleString('es-PE')}
            </span>
            <span className="text-[11px] font-mono text-slate-500 tabular-nums">
              de {totalRecords.toLocaleString('es-PE')} ({pctMatched}%)
            </span>
          </div>
        </div>

        <div className="px-3">
          <p className="text-[11px] font-medium text-slate-500">Registros activos</p>
          <div className="mt-0.5 flex items-baseline gap-2">
            <span className="font-mono text-lg font-semibold text-slate-900 tabular-nums">
              {activos.toLocaleString('es-PE')}
            </span>
            <span className="text-[11px] text-slate-500">vigentes MINAM</span>
          </div>
        </div>

        <div className="px-3">
          <p className="text-[11px] font-medium text-slate-500">Residuos peligrosos</p>
          <div className="mt-0.5 flex items-baseline gap-2">
            <span className="font-mono text-lg font-semibold text-[#0061F3] tabular-nums">
              {peligrosos.toLocaleString('es-PE')}
            </span>
            <span className="text-[11px] text-slate-500">Lista A / Biocont.</span>
          </div>
        </div>

        <div className="px-3">
          <p className="text-[11px] font-medium text-slate-500">Residuos no peligrosos</p>
          <div className="mt-0.5 flex items-baseline gap-2">
            <span className="font-mono text-lg font-semibold text-teal-700 tabular-nums">
              {noPeligrosos.toLocaleString('es-PE')}
            </span>
            <span className="text-[11px] text-slate-500">Lista B</span>
          </div>
        </div>

        <div className="pl-3">
          <p className="text-[11px] font-medium text-slate-500">Cobertura territorial</p>
          <div className="mt-0.5 flex items-baseline gap-2">
            <span className="font-mono text-lg font-semibold text-slate-900 tabular-nums">
              {departamentosSet.size}
            </span>
            <span className="text-[11px] text-slate-500 truncate">
              {departamentosSet.size === 1 ? 'depto.' : 'deptos.'} · {verificadas} exacta{verificadas === 1 ? '' : 's'}
            </span>
          </div>
        </div>
      </section>
    </div>
  );
}
