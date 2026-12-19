import {
  Building2,
  CheckCircle2,
  Compass,
  Edit3,
  FileText,
  Info,
  Mail,
  MapPin,
  Phone,
  X,
} from 'lucide-react';
import type { DatasetMetadata, EorsRecord } from '../types/eors.ts';

interface DetailPanelProps {
  record: EorsRecord | null;
  distanceKm: number | null;
  metadata: DatasetMetadata | null;
  onClose?: () => void;
  onEditInAdmin: (record: EorsRecord) => void;
}

export function DetailPanel({
  record,
  distanceKm,
  metadata,
  onClose,
  onEditInAdmin,
}: DetailPanelProps) {
  if (!record) {
    return (
      <aside className="flex h-full w-full flex-col bg-white border-l border-slate-200 overflow-y-auto gis-scroll p-5">
        <div className="my-auto space-y-5">
          <div>
            <h2 className="font-display text-base font-bold text-slate-900">
              Ficha técnica de EO-RS
            </h2>
            <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
              Selecciona una Empresa Operadora de Residuos Sólidos en el mapa o en el listado izquierdo para consultar su registro oficial del MINAM, operaciones autorizadas, tipos de residuos y ubicación UBIGEO.
            </p>
          </div>

          <div className="border-t border-slate-200 pt-4 space-y-3 text-xs text-slate-600">
            <div>
              <p className="font-semibold text-slate-800">
                Trazabilidad oficial
              </p>
              <p className="mt-0.5 leading-relaxed">
                {metadata?.fuentePrincipal ||
                  'MINAM — Dirección General de Gestión de Residuos Sólidos'}
                . Normatividad: {metadata?.normatividad || 'D.S. N° 014-2017-MINAM'}. Fecha de corte:{' '}
                <span className="font-mono tabular-nums font-medium text-slate-900">
                  {metadata?.fechaActualizacionFuente || '—'}
                </span>
                .
              </p>
            </div>

            <div>
              <p className="font-semibold text-slate-800">
                Precisión de georreferenciación
              </p>
              <p className="mt-0.5 leading-relaxed">
                Las direcciones sin verificación de coordenadas exactas se muestran únicamente en el centroide oficial de su distrito (UBIGEO INEI). No se asignan coordenadas exactas estimadas.
              </p>
            </div>

            <div>
              <p className="font-semibold text-slate-800">
                Domicilio vs. cobertura del servicio
              </p>
              <p className="mt-0.5 leading-relaxed">
                La ubicación de la planta de operaciones o del domicilio legal no restringe el ámbito nacional del Registro Autoritativo EO-RS emitido por el MINAM.
              </p>
            </div>
          </div>
        </div>
      </aside>
    );
  }

  const isVerified = record.geocodePrecision === 'exacta_verificada';
  const statusColor =
    record.estado === 'ACTIVO'
      ? 'text-emerald-700'
      : record.estado === 'INACTIVO'
        ? 'text-slate-600'
        : 'text-rose-700';

  return (
    <aside className="flex h-full w-full flex-col bg-white border-l border-slate-200 overflow-hidden">
      {/* Header */}
      <div className="px-4 py-3.5 border-b border-slate-200 shrink-0">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className={`text-xs font-semibold ${statusColor}`}>
              Estado del registro: {record.estadoDetalle}
            </p>
            <h2 className="mt-1 font-display text-base font-bold leading-snug text-slate-900">
              {record.razonSocial}
            </h2>
          </div>

          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 shrink-0"
              aria-label="Cerrar ficha"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-mono text-slate-600 tabular-nums">
          <span>RUC: {record.ruc}</span>
          <span aria-hidden="true">·</span>
          <span className="font-semibold text-[#9304FF]">{record.codigoRegistro}</span>
          {record.fines && (
            <>
              <span aria-hidden="true">·</span>
              <span>Fines: {record.fines}</span>
            </>
          )}
        </div>

        {distanceKm != null && (
          <p className="mt-1.5 text-xs font-mono text-[#0061F3] tabular-nums">
            Distancia referencial al punto seleccionado: {distanceKm.toFixed(2)} km
          </p>
        )}
      </div>

      {/* Scrollable Technical Sheet */}
      <div className="flex-1 overflow-y-auto gis-scroll px-4 py-4 space-y-5 text-xs">
        {/* Authorized Operations */}
        <section>
          <h3 className="text-[11px] font-semibold text-slate-500 mb-2">
            Operaciones autorizadas
          </h3>
          {record.operaciones.length > 0 ? (
            <ul className="space-y-1.5">
              {record.operaciones.map((op) => (
                <li
                  key={op}
                  className="flex items-start gap-2 text-slate-800 text-[13px]"
                >
                  <CheckCircle2 className="h-4 w-4 text-[#9304FF] shrink-0 mt-0.5" />
                  <span>{op}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-slate-600">{record.operacionesTexto}</p>
          )}
        </section>

        {/* Waste Types (Hazardous / Non-hazardous / Sectoral) */}
        <section className="border-t border-slate-100 pt-4">
          <h3 className="text-[11px] font-semibold text-slate-500 mb-2">
            Tipos de residuos que puede manejar
          </h3>
          <div className="grid grid-cols-2 gap-2">
            <div className="rounded-lg border border-slate-200 p-2.5">
              <p className="text-[11px] text-slate-500">Residuos Peligrosos (Lista A)</p>
              <p
                className={`mt-0.5 text-sm font-semibold ${
                  record.manejaPeligrosos ? 'text-[#0061F3]' : 'text-slate-400'
                }`}
              >
                {record.manejaPeligrosos ? 'Autorizado' : 'No consignado'}
              </p>
            </div>
            <div className="rounded-lg border border-slate-200 p-2.5">
              <p className="text-[11px] text-slate-500">No Peligrosos (Lista B)</p>
              <p
                className={`mt-0.5 text-sm font-semibold ${
                  record.manejaNoPeligrosos ? 'text-teal-700' : 'text-slate-400'
                }`}
              >
                {record.manejaNoPeligrosos ? 'Autorizado' : 'No consignado'}
              </p>
            </div>
          </div>

          {record.residuosSectoriales.length > 0 && (
            <div className="mt-2.5">
              <p className="text-[11px] text-slate-500">Normativa sectorial autorizada</p>
              <p className="mt-0.5 text-slate-800 font-medium">
                {record.residuosSectoriales.join(' · ')}
              </p>
            </div>
          )}
        </section>

        {/* Registered Locations: Legal Domicile vs Operations Plant */}
        <section className="border-t border-slate-100 pt-4 space-y-3">
          <h3 className="text-[11px] font-semibold text-slate-500">
            Direcciones registradas (UBIGEO INEI)
          </h3>

          <div className="space-y-1">
            <div className="flex items-center gap-1.5 text-slate-800 font-semibold">
              <Building2 className="h-3.5 w-3.5 text-[#0061F3] shrink-0" />
              <span>Domicilio legal registrado</span>
            </div>
            <p className="text-slate-700 leading-relaxed pl-5">
              {record.domicilioLegal || 'No consignado en registro MINAM'}
            </p>
            <p className="text-[11px] font-mono text-slate-500 pl-5 tabular-nums">
              {[
                record.domicilioDistrito,
                record.domicilioProvincia,
                record.domicilioDepartamento,
              ]
                .filter(Boolean)
                .join(' / ') || 'Sin jurisdicción'}
              {record.domicilioUbigeo ? ` · UBIGEO ${record.domicilioUbigeo}` : ''}
            </p>
          </div>

          <div className="space-y-1">
            <div className="flex items-center gap-1.5 text-slate-800 font-semibold">
              <MapPin className="h-3.5 w-3.5 text-[#9304FF] shrink-0" />
              <span>Planta de operaciones / infraestructura</span>
            </div>
            <p className="text-slate-700 leading-relaxed pl-5">
              {record.plantaDireccion || 'No consignado en registro MINAM'}
            </p>
            <p className="text-[11px] font-mono text-slate-500 pl-5 tabular-nums">
              {[
                record.plantaDistrito,
                record.plantaProvincia,
                record.plantaDepartamento,
              ]
                .filter(Boolean)
                .join(' / ') || 'Sin jurisdicción'}
              {record.plantaUbigeo ? ` · UBIGEO ${record.plantaUbigeo}` : ''}
            </p>
          </div>
        </section>

        {/* Explicit Separation: Service Coverage Scope */}
        <section className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
          <div className="flex items-center gap-1.5 font-semibold text-slate-800">
            <Compass className="h-3.5 w-3.5 text-[#0061F3] shrink-0" />
            <span>Ámbito de prestación de servicios</span>
          </div>
          <p className="mt-1 leading-relaxed text-slate-600">
            {record.ambitoCobertura}
          </p>
          {record.coberturaDepartamentos.length > 0 && (
            <p className="mt-1.5 text-[11px] font-medium text-slate-800">
              Departamentos con operación reportada: {record.coberturaDepartamentos.join(', ')}
            </p>
          )}
        </section>

        {/* Geocoding Precision Disclosure */}
        <section className="border-t border-slate-100 pt-4">
          <div className="flex items-center justify-between">
            <h3 className="text-[11px] font-semibold text-slate-500">
              Georreferenciación
            </h3>
            <button
              type="button"
              onClick={() => onEditInAdmin(record)}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-[#9304FF] hover:underline"
            >
              <Edit3 className="h-3 w-3" />
              <span>Verificar / editar</span>
            </button>
          </div>

          <p
            className={`mt-1 font-semibold ${
              isVerified ? 'text-[#9304FF]' : 'text-[#0061F3]'
            }`}
          >
            {isVerified
              ? 'Exacta verificada'
              : record.geocodePrecision === 'referencial_distrital'
                ? 'Referencial a nivel de distrito (UBIGEO INEI)'
                : record.geocodePrecision === 'referencial_provincial'
                  ? 'Referencial a nivel de provincia (INEI)'
                  : 'Sin coordenadas disponibles'}
          </p>
          <p className="mt-0.5 text-slate-600 leading-relaxed">{record.geocodeSource}</p>
          {(isVerified
            ? record.verifiedLat != null && record.verifiedLng != null
            : record.plantaRefLat != null || record.domicilioRefLat != null) && (
            <p className="mt-1 font-mono text-[11px] text-slate-500 tabular-nums">
              Lat:{' '}
              {isVerified
                ? record.verifiedLat
                : (record.plantaRefLat ?? record.domicilioRefLat)}
              , Lng:{' '}
              {isVerified
                ? record.verifiedLng
                : (record.plantaRefLng ?? record.domicilioRefLng)}
            </p>
          )}
        </section>

        {/* Public Contact Info (Honest when missing) */}
        <section className="border-t border-slate-100 pt-4 space-y-1.5">
          <h3 className="text-[11px] font-semibold text-slate-500 mb-1.5">
            Contacto público
          </h3>
          <div className="flex items-center gap-2 text-slate-700">
            <Phone className="h-3.5 w-3.5 text-slate-400 shrink-0" />
            <span>{record.telefono || 'No consignado en el registro público MINAM'}</span>
          </div>
          <div className="flex items-center gap-2 text-slate-700">
            <Mail className="h-3.5 w-3.5 text-slate-400 shrink-0" />
            <span className="break-all">
              {record.correoElectronico || 'No consignado en el registro público MINAM'}
            </span>
          </div>
        </section>

        {/* Legal Representation & Official MINAM Amendments */}
        <section className="border-t border-slate-100 pt-4 space-y-2">
          <h3 className="text-[11px] font-semibold text-slate-500">
            Información registral MINAM
          </h3>
          <dl className="grid grid-cols-1 gap-1.5 text-slate-700">
            {record.representanteLegal && (
              <div>
                <dt className="text-[11px] text-slate-500">Representante legal</dt>
                <dd className="font-medium text-slate-800">{record.representanteLegal}</dd>
              </div>
            )}
            {record.responsableTecnico && (
              <div>
                <dt className="text-[11px] text-slate-500">Responsable técnico</dt>
                <dd className="font-medium text-slate-800">{record.responsableTecnico}</dd>
              </div>
            )}
            <div className="flex flex-wrap gap-x-4 gap-y-1">
              {record.expediente && (
                <div>
                  <dt className="text-[11px] text-slate-500">Expediente inicial</dt>
                  <dd className="font-mono tabular-nums">{record.expediente}</dd>
                </div>
              )}
              {record.fechaEmision && (
                <div>
                  <dt className="text-[11px] text-slate-500">Fecha emisión</dt>
                  <dd className="font-mono tabular-nums">{record.fechaEmision}</dd>
                </div>
              )}
            </div>
          </dl>

          {record.anexosResumen.length > 0 && (
            <div className="pt-2">
              <p className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-700 mb-1.5">
                <FileText className="h-3.5 w-3.5 text-slate-400" />
                <span>Anexos y modificaciones ({record.anexosCount})</span>
              </p>
              <ul className="space-y-1.5 border-t border-slate-100 pt-1.5">
                {record.anexosResumen.map((anexo, idx) => (
                  <li key={`${anexo.codigo}-${idx}`} className="text-[11px] text-slate-600">
                    <span className="font-mono text-slate-500 tabular-nums">
                      {anexo.fechaEmision || 's/f'}
                    </span>{' '}
                    · {anexo.detalle}
                    {anexo.expediente ? ` (Exp. ${anexo.expediente})` : ''}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>

        {/* Source & Last Update Traceability */}
        <section className="border-t border-slate-200 pt-3 text-[11px] text-slate-500 space-y-1">
          <div className="flex items-start gap-1.5">
            <Info className="h-3.5 w-3.5 shrink-0 mt-0.5 text-slate-400" />
            <div>
              <p className="font-medium text-slate-700">Fuente: {record.fuente}</p>
              <p className="font-mono tabular-nums">
                Fecha de actualización oficial: {record.fechaActualizacionFuente}
              </p>
            </div>
          </div>
        </section>
      </div>
    </aside>
  );
}
