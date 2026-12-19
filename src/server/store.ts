import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import type {
  DatasetMetadata,
  EorsRecord,
  ImportAuditLog,
  UbigeoEntry,
} from '../types/eors.ts';
import { UbigeoIndex } from './ubigeoLoader.ts';

interface PersistedStore {
  metadata: DatasetMetadata;
  records: EorsRecord[];
}

const IS_VERCEL = process.env.VERCEL === '1';
const BUNDLED_DATA_DIR = path.resolve(process.cwd(), 'data');
const BUNDLED_STORE_PATH = path.join(BUNDLED_DATA_DIR, 'eors-store.json');
const WRITABLE_STORE_PATH = IS_VERCEL
  ? path.join('/tmp', 'geo-eors-store.json')
  : BUNDLED_STORE_PATH;
const UBIGEO_PATH = path.join(BUNDLED_DATA_DIR, 'ubigeo.json');

let cachedUbigeoIndex: UbigeoIndex | null = null;
let cachedStore: PersistedStore | null = null;
let cachedBootstrapGzip: Buffer | null = null;

export function isSupabaseConfigured(): boolean {
  const url = process.env.SUPABASE_URL?.trim();
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  return Boolean(url && key && url.startsWith('https://'));
}

export function getUbigeoIndex(): UbigeoIndex {
  if (cachedUbigeoIndex) return cachedUbigeoIndex;
  const raw = fs.readFileSync(UBIGEO_PATH, 'utf8');
  const entries = JSON.parse(raw) as UbigeoEntry[];
  cachedUbigeoIndex = new UbigeoIndex(entries);
  return cachedUbigeoIndex;
}

export function getStore(): PersistedStore {
  if (cachedStore) return cachedStore;

  const sourcePath =
    IS_VERCEL && fs.existsSync(WRITABLE_STORE_PATH)
      ? WRITABLE_STORE_PATH
      : BUNDLED_STORE_PATH;

  if (!fs.existsSync(sourcePath)) {
    const empty: PersistedStore = {
      metadata: {
        fuentePrincipal: 'MINAM — Dirección General de Gestión de Residuos Sólidos',
        normatividad: 'Decreto Supremo N° 014-2017-MINAM, Art. 88 y 89',
        fechaActualizacionFuente: new Date().toISOString().slice(0, 10),
        ultimaSincronizacion: new Date().toISOString(),
        totalRegistros: 0,
        storageBackend: isSupabaseConfigured() ? 'supabase-postgres' : 'local-json',
        auditLogs: [],
      },
      records: [],
    };
    cachedStore = empty;
    return empty;
  }

  const parsed = JSON.parse(fs.readFileSync(sourcePath, 'utf8')) as PersistedStore;
  parsed.metadata.storageBackend = isSupabaseConfigured() ? 'supabase-postgres' : 'local-json';
  cachedStore = parsed;
  return parsed;
}

/**
 * Returns a cached gzipped Buffer of the full /api/bootstrap JSON (~640 KB instead of ~6 MB),
 * ensuring fast page loads and staying well below Vercel's 4.5 MB Serverless response limit.
 */
export function getBootstrapGzipBuffer(): Buffer {
  if (cachedBootstrapGzip) return cachedBootstrapGzip;
  const store = getStore();
  const ubigeos = getUbigeoIndex().getAll();
  const json = JSON.stringify({
    metadata: store.metadata,
    records: store.records,
    ubigeos,
  });
  cachedBootstrapGzip = zlib.gzipSync(Buffer.from(json, 'utf8'), { level: 6 });
  return cachedBootstrapGzip;
}

function writeStoreToDisk(store: PersistedStore): void {
  fs.mkdirSync(path.dirname(WRITABLE_STORE_PATH), { recursive: true });
  const tmpPath = `${WRITABLE_STORE_PATH}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(store));
  fs.renameSync(tmpPath, WRITABLE_STORE_PATH);
  cachedStore = store;
  cachedBootstrapGzip = null;
}

async function syncRecordsToSupabaseIfEnabled(records: EorsRecord[]): Promise<string | null> {
  if (!isSupabaseConfigured()) return null;
  const baseUrl = process.env.SUPABASE_URL!.trim().replace(/\/+$/, '');
  const apiKey = process.env.SUPABASE_SERVICE_ROLE_KEY!.trim();

  try {
    const chunkSize = 250;
    for (let i = 0; i < records.length; i += chunkSize) {
      const chunk = records.slice(i, i + chunkSize).map((r) => ({
        id: r.id,
        numero_orden: r.numeroOrden,
        codigo_registro: r.codigoRegistro,
        estado: r.estado,
        estado_detalle: r.estadoDetalle,
        fines: r.fines,
        razon_social: r.razonSocial,
        ruc: r.ruc,
        representante_legal: r.representanteLegal,
        responsable_tecnico: r.responsableTecnico,
        domicilio_legal: r.domicilioLegal,
        domicilio_distrito: r.domicilioDistrito,
        domicilio_provincia: r.domicilioProvincia,
        domicilio_departamento: r.domicilioDepartamento,
        domicilio_ubigeo: r.domicilioUbigeo,
        domicilio_ref_lat: r.domicilioRefLat,
        domicilio_ref_lng: r.domicilioRefLng,
        planta_direccion: r.plantaDireccion,
        planta_distrito: r.plantaDistrito,
        planta_provincia: r.plantaProvincia,
        planta_departamento: r.plantaDepartamento,
        planta_ubigeo: r.plantaUbigeo,
        planta_ref_lat: r.plantaRefLat,
        planta_ref_lng: r.plantaRefLng,
        geocode_precision: r.geocodePrecision,
        verified_lat: r.verifiedLat,
        verified_lng: r.verifiedLng,
        geocode_source: r.geocodeSource,
        geocode_verified_at: r.geocodeVerifiedAt,
        ambito_cobertura: r.ambitoCobertura,
        cobertura_departamentos: r.coberturaDepartamentos,
        operaciones: r.operaciones,
        operaciones_texto: r.operacionesTexto,
        maneja_peligrosos: r.manejaPeligrosos,
        maneja_no_peligrosos: r.manejaNoPeligrosos,
        lista_anexos: r.listaAnexos,
        residuos_sectoriales: r.residuosSectoriales,
        telefono: r.telefono,
        correo_electronico: r.correoElectronico,
        expediente: r.expediente,
        fecha_emision: r.fechaEmision,
        anexos_count: r.anexosCount,
        anexos_resumen: r.anexosResumen,
        fuente: r.fuente,
        fecha_actualizacion_fuente: r.fechaActualizacionFuente,
        updated_at: r.updatedAt,
      }));

      const resp = await fetch(`${baseUrl}/rest/v1/eors_registros?on_conflict=id`, {
        method: 'POST',
        headers: {
          apikey: apiKey,
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
          Prefer: 'resolution=merge-duplicates,return=minimal',
        },
        body: JSON.stringify(chunk),
      });

      if (!resp.ok) {
        return `Supabase respondió con HTTP ${resp.status}; los datos se conservaron en el almacén local.`;
      }
    }
    return null;
  } catch {
    return 'No fue posible conectar con Supabase; los datos se guardaron en el almacén local.';
  }
}

export async function mergeImportedRecords(params: {
  incoming: EorsRecord[];
  mode: 'merge' | 'replace';
  sourceLabel: string;
  normatividad?: string;
  sourceDate: string;
  fileName: string | null;
  skippedCount: number;
  matchedUbigeoCount: number;
  warnings: string[];
}): Promise<{ audit: ImportAuditLog; metadata: DatasetMetadata }> {
  const current = getStore();
  const existingById = new Map<string, EorsRecord>();
  for (const r of current.records) {
    existingById.set(r.id, r);
  }

  let insertedCount = 0;
  let updatedCount = 0;

  const nextMap = new Map<string, EorsRecord>();
  if (params.mode === 'merge') {
    for (const r of current.records) {
      nextMap.set(r.id, r);
    }
  }

  for (const rec of params.incoming) {
    const prev = existingById.get(rec.id);
    if (prev) {
      updatedCount += 1;
      nextMap.set(rec.id, {
        ...rec,
        telefono: rec.telefono || prev.telefono,
        correoElectronico: rec.correoElectronico || prev.correoElectronico,
        verifiedLat: rec.verifiedLat ?? prev.verifiedLat,
        verifiedLng: rec.verifiedLng ?? prev.verifiedLng,
        geocodePrecision:
          rec.verifiedLat != null
            ? rec.geocodePrecision
            : prev.geocodePrecision === 'exacta_verificada'
              ? 'exacta_verificada'
              : rec.geocodePrecision,
        geocodeSource:
          rec.verifiedLat != null
            ? rec.geocodeSource
            : prev.geocodePrecision === 'exacta_verificada'
              ? prev.geocodeSource
              : rec.geocodeSource,
        geocodeVerifiedAt: rec.geocodeVerifiedAt ?? prev.geocodeVerifiedAt,
        coberturaDepartamentos:
          rec.coberturaDepartamentos.length > 0
            ? rec.coberturaDepartamentos
            : prev.coberturaDepartamentos,
      });
    } else {
      insertedCount += 1;
      nextMap.set(rec.id, rec);
    }
  }

  const nextRecords = Array.from(nextMap.values()).sort(
    (a, b) => (a.numeroOrden ?? 999999) - (b.numeroOrden ?? 999999)
  );

  const supabaseWarning = await syncRecordsToSupabaseIfEnabled(nextRecords);
  const warnings = [...params.warnings];
  if (supabaseWarning) warnings.push(supabaseWarning);

  const audit: ImportAuditLog = {
    id: `imp-${Date.now()}`,
    timestamp: new Date().toISOString(),
    sourceLabel: params.sourceLabel,
    fileName: params.fileName,
    totalProcessed: params.incoming.length,
    insertedCount,
    updatedCount,
    skippedCount: params.skippedCount,
    matchedUbigeoCount: params.matchedUbigeoCount,
    warnings,
    sourceDate: params.sourceDate,
  };

  const nextStore: PersistedStore = {
    metadata: {
      fuentePrincipal: params.sourceLabel,
      normatividad: params.normatividad || current.metadata.normatividad,
      fechaActualizacionFuente: params.sourceDate,
      ultimaSincronizacion: new Date().toISOString(),
      totalRegistros: nextRecords.length,
      storageBackend: isSupabaseConfigured() ? 'supabase-postgres' : 'local-json',
      auditLogs: [audit, ...current.metadata.auditLogs].slice(0, 25),
    },
    records: nextRecords,
  };

  writeStoreToDisk(nextStore);
  return { audit, metadata: nextStore.metadata };
}

export async function updateSingleRecord(
  id: string,
  patch: Partial<
    Pick<
      EorsRecord,
      | 'telefono'
      | 'correoElectronico'
      | 'ambitoCobertura'
      | 'coberturaDepartamentos'
      | 'verifiedLat'
      | 'verifiedLng'
      | 'geocodePrecision'
      | 'geocodeSource'
      | 'geocodeVerifiedAt'
    >
  >
): Promise<EorsRecord | null> {
  const store = getStore();
  const idx = store.records.findIndex((r) => r.id === id);
  if (idx === -1) return null;

  const updated: EorsRecord = {
    ...store.records[idx],
    ...patch,
    updatedAt: new Date().toISOString(),
  };

  const nextRecords = [...store.records];
  nextRecords[idx] = updated;

  const nextStore: PersistedStore = {
    ...store,
    records: nextRecords,
  };

  writeStoreToDisk(nextStore);
  await syncRecordsToSupabaseIfEnabled([updated]);
  return updated;
}
