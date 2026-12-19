export type EorsStatus = 'ACTIVO' | 'INACTIVO' | 'NULIDAD' | 'NO_CONSIGNADO';

export type GeocodePrecision =
  | 'exacta_verificada'
  | 'referencial_distrital'
  | 'referencial_provincial'
  | 'sin_ubicar';

export type AuthorizedOperation =
  | 'Barrido y limpieza de espacios públicos'
  | 'Recolección y transporte'
  | 'Recolección selectiva y transporte'
  | 'Acondicionamiento'
  | 'Valorización'
  | 'Transferencia'
  | 'Tratamiento'
  | 'Disposición final'
  | 'Comercialización';

export const AUTHORIZED_OPERATIONS: AuthorizedOperation[] = [
  'Barrido y limpieza de espacios públicos',
  'Recolección y transporte',
  'Recolección selectiva y transporte',
  'Acondicionamiento',
  'Valorización',
  'Transferencia',
  'Tratamiento',
  'Disposición final',
  'Comercialización',
];

export type SectoralWasteType =
  | 'RAEE'
  | 'Construcción y demolición'
  | 'Establecimientos de Salud'
  | 'Sector Agrario'
  | 'Residuos Biocontaminados';

export const SECTORAL_WASTE_TYPES: SectoralWasteType[] = [
  'RAEE',
  'Construcción y demolición',
  'Establecimientos de Salud',
  'Sector Agrario',
  'Residuos Biocontaminados',
];

export interface UbigeoEntry {
  ubigeo: string;
  departamentoCode: string;
  provinciaCode: string;
  departamento: string;
  provincia: string;
  distrito: string;
  lat: number | null;
  lng: number | null;
}

export interface EorsAnexoSummary {
  codigo: string;
  expediente: string | null;
  fechaEmision: string | null;
  detalle: string;
}

export interface EorsRecord {
  id: string;
  numeroOrden: number | null;
  codigoRegistro: string;
  estado: EorsStatus;
  estadoDetalle: string;
  fines: string | null;
  razonSocial: string;
  ruc: string;
  representanteLegal: string | null;
  responsableTecnico: string | null;

  // Domicilio legal registrado
  domicilioLegal: string | null;
  domicilioDistrito: string | null;
  domicilioProvincia: string | null;
  domicilioDepartamento: string | null;
  domicilioUbigeo: string | null;
  domicilioRefLat: number | null;
  domicilioRefLng: number | null;

  // Planta de operaciones / infraestructura registrada
  plantaDireccion: string | null;
  plantaDistrito: string | null;
  plantaProvincia: string | null;
  plantaDepartamento: string | null;
  plantaUbigeo: string | null;
  plantaRefLat: number | null;
  plantaRefLng: number | null;

  // Georreferenciación transparente (nunca inventa coordenadas exactas)
  geocodePrecision: GeocodePrecision;
  verifiedLat: number | null;
  verifiedLng: number | null;
  geocodeSource: string;
  geocodeVerifiedAt: string | null;

  // Diferenciación explícita: domicilio/planta vs ámbito de prestación de servicios
  ambitoCobertura: string;
  coberturaDepartamentos: string[];

  // Operaciones y tipos de residuos
  operaciones: AuthorizedOperation[];
  operacionesTexto: string;
  manejaPeligrosos: boolean;
  manejaNoPeligrosos: boolean;
  listaAnexos: string;
  residuosSectoriales: SectoralWasteType[];

  // Contacto público (solo cuando exista en fuente verificada)
  telefono: string | null;
  correoElectronico: string | null;

  // Trazabilidad oficial
  expediente: string | null;
  fechaEmision: string | null;
  anexosCount: number;
  anexosResumen: EorsAnexoSummary[];
  fuente: string;
  fechaActualizacionFuente: string;
  updatedAt: string;
}

export interface ImportAuditLog {
  id: string;
  timestamp: string;
  sourceLabel: string;
  fileName: string | null;
  totalProcessed: number;
  insertedCount: number;
  updatedCount: number;
  skippedCount: number;
  matchedUbigeoCount: number;
  warnings: string[];
  sourceDate: string;
}

export interface DatasetMetadata {
  fuentePrincipal: string;
  normatividad: string;
  fechaActualizacionFuente: string;
  ultimaSincronizacion: string;
  totalRegistros: number;
  storageBackend: 'local-json' | 'supabase-postgres';
  auditLogs: ImportAuditLog[];
}

export interface FilterState {
  search: string;
  departamento: string;
  provincia: string;
  distrito: string;
  locationBasis: 'planta' | 'domicilio';
  operaciones: AuthorizedOperation[];
  wasteType: 'all' | 'peligrosos' | 'no_peligrosos' | 'ambos';
  sectoralWaste: SectoralWasteType | '';
  estado: 'all' | EorsStatus;
  precisionFilter: 'all' | 'exacta_verificada' | 'referencial';
  nearbyCenter: { lat: number; lng: number; label: string } | null;
  nearbyRadiusKm: number;
}
