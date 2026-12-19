import type {
  AuthorizedOperation,
  EorsAnexoSummary,
  EorsRecord,
  EorsStatus,
  GeocodePrecision,
  SectoralWasteType,
} from '../types/eors.ts';
import { UbigeoIndex, normalizeGeoText } from './ubigeoLoader.ts';

const DEFAULT_AMBITO_COBERTURA =
  'Nacional (Registro Autoritativo MINAM conforme al D.S. N° 014-2017-MINAM). El domicilio legal o la planta de operaciones no limita el ámbito territorial de prestación de servicios.';

const SPANISH_MONTHS: Record<string, string> = {
  ENERO: '01',
  FEBRERO: '02',
  MARZO: '03',
  ABRIL: '04',
  MAYO: '05',
  JUNIO: '06',
  JULIO: '07',
  AGOSTO: '08',
  SEPTIEMBRE: '09',
  SETIEMBRE: '09',
  OCTUBRE: '10',
  NOVIEMBRE: '11',
  DICIEMBRE: '12',
};

function cleanCell(raw: unknown): string {
  if (raw == null) return '';
  const str = String(raw).replace(/\r\n/g, '\n').trim();
  if (!str || str === '_' || str === '-' || str === '--' || str === 'N/A' || str === 'NA') {
    return '';
  }
  return str;
}

export function parseCsvMatrix(csvText: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < csvText.length; i++) {
    const c = csvText[i];
    if (inQuotes) {
      if (c === '"' && csvText[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') {
        inQuotes = false;
      } else {
        field += c;
      }
    } else {
      if (c === '"') {
        inQuotes = true;
      } else if (c === ',') {
        row.push(field);
        field = '';
      } else if (c === '\n' || c === '\r') {
        if (c === '\r' && csvText[i + 1] === '\n') i++;
        row.push(field);
        rows.push(row);
        row = [];
        field = '';
      } else {
        field += c;
      }
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

function normalizeStatus(raw: string): { status: EorsStatus; detalle: string } {
  const upper = raw.toUpperCase().replace(/\s+/g, ' ').trim();
  if (!upper) return { status: 'NO_CONSIGNADO', detalle: 'No consignado' };
  if (upper.startsWith('ACTIVO')) return { status: 'ACTIVO', detalle: upper };
  if (upper.startsWith('INACTIVO')) return { status: 'INACTIVO', detalle: upper };
  if (upper.includes('NULIDAD') || upper.includes('CANCELADO') || upper.includes('REVOCADO')) {
    return { status: 'NULIDAD', detalle: upper };
  }
  return { status: 'NO_CONSIGNADO', detalle: upper };
}

export function extractOperations(text: string, fines?: string): AuthorizedOperation[] {
  const norm = normalizeGeoText(text);
  const ops = new Set<AuthorizedOperation>();

  if (norm.includes('BARRIDO')) ops.add('Barrido y limpieza de espacios públicos');
  if (norm.includes('RECOLECCION SELECTIVA')) {
    ops.add('Recolección selectiva y transporte');
  } else if (norm.includes('RECOLECCION') || norm.includes('TRANSPORTE')) {
    ops.add('Recolección y transporte');
  }
  if (norm.includes('ACONDICIONAMIENTO')) ops.add('Acondicionamiento');
  if (norm.includes('VALORIZACION')) ops.add('Valorización');
  if (norm.includes('TRANSFERENCIA')) ops.add('Transferencia');
  if (norm.includes('TRATAMIENTO')) ops.add('Tratamiento');
  if (norm.includes('DISPOSICION FINAL')) ops.add('Disposición final');
  if (norm.includes('COMERCIALIZACION') || (fines && fines.toUpperCase().includes('C'))) {
    if (norm.includes('COMERCIALIZACION')) {
      ops.add('Comercialización');
    }
  }

  return Array.from(ops);
}

function parseListaAB(raw: string): { hasA: boolean; hasB: boolean; label: string } {
  const cleaned = raw.toUpperCase().replace(/\s+/g, '');
  const hasA = /\bA\b|A\/B|B\/A|LISTAA|^A$/.test(cleaned) || cleaned.includes('A/B') || cleaned === 'A';
  const hasB = /\bB\b|A\/B|B\/A|LISTAB|^B$/.test(cleaned) || cleaned.includes('A/B') || cleaned === 'B';
  if (hasA && hasB) return { hasA: true, hasB: true, label: 'Lista A y B (Peligrosos y No Peligrosos)' };
  if (hasA) return { hasA: true, hasB: false, label: 'Lista A (Peligrosos)' };
  if (hasB) return { hasA: false, hasB: true, label: 'Lista B (No Peligrosos)' };
  return { hasA: false, hasB: false, label: 'No consignado' };
}

function parseEmissionDate(yearRaw: string, monthRaw: string, dayRaw: string): string | null {
  const y = yearRaw.replace(/\D/g, '');
  if (y.length !== 4) return null;
  const mKey = normalizeGeoText(monthRaw);
  const m = SPANISH_MONTHS[mKey] || (monthRaw.replace(/\D/g, '').padStart(2, '0'));
  const d = dayRaw.replace(/\D/g, '').padStart(2, '0');
  if (m && /^\d{2}$/.test(m) && Number(m) >= 1 && Number(m) <= 12) {
    if (d && /^\d{2}$/.test(d) && Number(d) >= 1 && Number(d) <= 31) {
      return `${y}-${m}-${d}`;
    }
    return `${y}-${m}`;
  }
  return y;
}

function parseSourceDate(raw: string): string {
  const m = raw.match(/(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})/);
  if (m) {
    return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  }
  const iso = raw.match(/(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})/);
  if (iso) {
    return `${iso[1]}-${iso[2].padStart(2, '0')}-${iso[3].padStart(2, '0')}`;
  }
  return new Date().toISOString().slice(0, 10);
}

function extractUbigeoFromCode(codigo: string): string | null {
  const m = codigo.match(/EO-RS-\d+-\d+-(\d{6})/i);
  return m ? m[1] : null;
}

export interface MinamParseResult {
  records: EorsRecord[];
  sourceLabel: string;
  normatividad: string;
  sourceDate: string;
  warnings: string[];
  skippedRows: number;
  matchedUbigeoCount: number;
}

/**
 * Parses either:
 * (A) The official MINAM EO-RS registry spreadsheet / CSV (auto-detecting header row & consolidating Anexos), OR
 * (B) A flat standard CSV / Excel sheet with column headers (codigo_registro, ruc, razon_social, etc.).
 */
export function parseMinamMatrix(
  matrix: unknown[][],
  ubigeoIndex: UbigeoIndex,
  options?: { sourceLabel?: string; defaultSourceDate?: string }
): MinamParseResult {
  const warnings: string[] = [];
  let sourceLabel =
    options?.sourceLabel || 'MINAM — Dirección General de Gestión de Residuos Sólidos';
  let normatividad = 'Decreto Supremo N° 014-2017-MINAM, Art. 88 y 89';
  let sourceDate = options?.defaultSourceDate || new Date().toISOString().slice(0, 10);

  // Extract metadata from top rows if present (official MINAM format)
  for (let i = 0; i < Math.min(10, matrix.length); i++) {
    const row = matrix[i] || [];
    for (let c = 0; c < Math.min(6, row.length); c++) {
      const cell = normalizeGeoText(String(row[c] ?? ''));
      const next = cleanCell(row[c + 1]);
      if (cell.includes('ELABORADO POR') && next) {
        sourceLabel = `MINAM — ${next}`;
      } else if (cell.includes('NORMATIVIDAD') && next) {
        normatividad = next;
      } else if (cell === 'FECHA' && next) {
        sourceDate = parseSourceDate(next);
      }
    }
  }

  // Locate header row
  let headerRowIdx = -1;
  for (let i = 0; i < Math.min(20, matrix.length); i++) {
    const joined = (matrix[i] || []).map((v) => normalizeGeoText(String(v ?? ''))).join(' | ');
    if (
      (joined.includes('RAZON SOCIAL') || joined.includes('RAZON_SOCIAL')) &&
      joined.includes('RUC')
    ) {
      headerRowIdx = i;
      break;
    }
  }

  if (headerRowIdx === -1) {
    throw new Error(
      'No se encontró la fila de encabezados (requiere al menos columnas RUC y RAZÓN SOCIAL).'
    );
  }

  const headers = (matrix[headerRowIdx] || []).map((v) => normalizeGeoText(String(v ?? '')));

  // Detect official MINAM 29-column structure vs generic tabular CSV/Excel
  const isOfficialMinamFormat =
    headers.some((h) => h.includes('ESTADO DEL REGISTRO')) &&
    headers.some((h) => h.includes('DOMICILIO LEGAL')) &&
    headers.some((h) => h.includes('OPERACIONES AUTORIZADAS'));

  const records: EorsRecord[] = [];
  let skippedRows = 0;
  let matchedUbigeoCount = 0;
  const nowIso = new Date().toISOString();

  if (isOfficialMinamFormat) {
    // Map column indices defensively based on header text
    const idxOrden = headers.findIndex((h) => h === 'N' || h === 'NO' || h === 'NUM');
    const idxCodigo = headers.findIndex((h) => h.includes('CODIGO'));
    const idxEstado = headers.findIndex((h) => h.includes('ESTADO'));
    const idxFines = headers.findIndex((h) => h === 'FINES');
    const idxRazon = headers.findIndex((h) => h.includes('RAZON SOCIAL'));
    const idxRuc = headers.findIndex((h) => h === 'RUC');
    const idxRepLegal = headers.findIndex((h) => h.includes('REPRESENTANTE LEGAL'));
    const idxRespTec = headers.findIndex((h) => h.includes('RESPONSABLE TECNICO'));
    const idxDomicilio = headers.findIndex((h) => h.includes('DOMICILIO LEGAL'));
    const idxDomDist = idxDomicilio >= 0 ? idxDomicilio + 1 : -1;
    const idxDomProv = idxDomicilio >= 0 ? idxDomicilio + 2 : -1;
    const idxDomDep = idxDomicilio >= 0 ? idxDomicilio + 3 : -1;
    const idxPlanta = headers.findIndex((h) => h.includes('DIRECCION DE PLANTA'));
    const idxPlaDist = idxPlanta >= 0 ? idxPlanta + 1 : -1;
    const idxPlaProv = idxPlanta >= 0 ? idxPlanta + 2 : -1;
    const idxPlaDep = idxPlanta >= 0 ? idxPlanta + 3 : -1;
    const idxOps = headers.findIndex((h) => h.includes('OPERACIONES AUTORIZADAS'));
    const idxVehBio = headers.findIndex((h) => h.includes('BIOCONTAMINADOS'));
    const idxVehPel = headers.findIndex((h) => h.includes('UNIDADES VEHICULARES') && h.includes('PELIGROSOS') && !h.includes('NO PELIGROSOS'));
    const idxVehNoPel = headers.findIndex((h) => h.includes('NO PELIGROSOS'));
    const idxExp = headers.findIndex((h) => h.includes('EXPEDIENTE'));
    const idxLista = headers.findIndex((h) => h.includes('LISTA A Y B'));
    const idxRaee = headers.findIndex((h) => h.includes('RAEE'));
    const idxConst = headers.findIndex((h) => h.includes('CONSTRUCCION'));
    const idxSalud = headers.findIndex((h) => h.includes('ESTABLECIMIENTOS DE SALUD'));
    const idxAgrario = headers.findIndex((h) => h.includes('AGRARIO'));
    const idxYear = headers.findIndex((h) => h.includes('ANO EMISION'));
    const idxMonth = headers.findIndex((h) => h === 'MES');
    const idxDay = headers.findIndex((h) => h.includes('DIA DE EMISION'));
    const idxPhone = headers.findIndex((h) => h.includes('TELEFONO') || h.includes('CELULAR'));
    const idxEmail = headers.findIndex((h) => h.includes('CORREO') || h.includes('EMAIL'));

    let current: EorsRecord | null = null;
    let currentOpsSet = new Set<AuthorizedOperation>();
    let currentSectSet = new Set<SectoralWasteType>();
    let currentHasA = false;
    let currentHasB = false;

    const finalizeCurrent = () => {
      if (!current) return;
      current.operaciones = Array.from(currentOpsSet);
      current.residuosSectoriales = Array.from(currentSectSet);
      current.manejaPeligrosos = currentHasA || currentSectSet.has('Residuos Biocontaminados');
      current.manejaNoPeligrosos = currentHasB;
      if (current.manejaPeligrosos && current.manejaNoPeligrosos) {
        current.listaAnexos = 'Lista A y B (Peligrosos y No Peligrosos)';
      } else if (current.manejaPeligrosos) {
        current.listaAnexos = 'Lista A (Peligrosos)';
      } else if (current.manejaNoPeligrosos) {
        current.listaAnexos = 'Lista B (No Peligrosos)';
      } else {
        current.listaAnexos = 'No consignado';
      }
      if (current.plantaUbigeo || current.domicilioUbigeo) {
        matchedUbigeoCount += 1;
      }
      records.push(current);
    };

    for (let r = headerRowIdx + 1; r < matrix.length; r++) {
      const row = matrix[r];
      if (!row || row.length < 5) continue;

      const ordenStr = cleanCell(idxOrden >= 0 ? row[idxOrden] : row[0]);
      const codigoRaw = cleanCell(idxCodigo >= 0 ? row[idxCodigo] : row[1]);
      const razonRaw = cleanCell(idxRazon >= 0 ? row[idxRazon] : row[4]);
      const rucRaw = cleanCell(idxRuc >= 0 ? row[idxRuc] : row[5]).replace(/\D/g, '');

      const isMainRow = /^\d+$/.test(ordenStr) && Boolean(razonRaw);
      const isAnexoRow = !isMainRow && Boolean(current) && (Boolean(codigoRaw) || /^\d+[.,]\d+/.test(ordenStr));

      if (isMainRow) {
        finalizeCurrent();

        const estadoRaw = cleanCell(idxEstado >= 0 ? row[idxEstado] : '');
        const { status, detalle } = normalizeStatus(estadoRaw);
        const fines = cleanCell(idxFines >= 0 ? row[idxFines] : '') || null;
        const baseCode = codigoRaw.split(/\s+/)[0] || `EO-RS-${ordenStr}`;
        const codeUbigeoHint = extractUbigeoFromCode(baseCode);

        const domRes = ubigeoIndex.resolveLocation({
          departamento: cleanCell(idxDomDep >= 0 ? row[idxDomDep] : ''),
          provincia: cleanCell(idxDomProv >= 0 ? row[idxDomProv] : ''),
          distrito: cleanCell(idxDomDist >= 0 ? row[idxDomDist] : ''),
        });

        const plaRes = ubigeoIndex.resolveLocation({
          ubigeoHint: codeUbigeoHint,
          departamento: cleanCell(idxPlaDep >= 0 ? row[idxPlaDep] : ''),
          provincia: cleanCell(idxPlaProv >= 0 ? row[idxPlaProv] : ''),
          distrito: cleanCell(idxPlaDist >= 0 ? row[idxPlaDist] : ''),
        });

        let geocodePrecision: GeocodePrecision = 'sin_ubicar';
        let geocodeSource = 'Sin referencia UBIGEO verificable';
        if (plaRes.level === 'distrito' && plaRes.lat != null) {
          geocodePrecision = 'referencial_distrital';
          geocodeSource = `Centroide distrital INEI (UBIGEO ${plaRes.ubigeo}) — Dirección exacta no verificada`;
        } else if (domRes.level === 'distrito' && domRes.lat != null) {
          geocodePrecision = 'referencial_distrital';
          geocodeSource = `Centroide distrital INEI de domicilio (UBIGEO ${domRes.ubigeo}) — Dirección exacta no verificada`;
        } else if (plaRes.level === 'provincia' || domRes.level === 'provincia') {
          geocodePrecision = 'referencial_provincial';
          geocodeSource = 'Centroide provincial referencial INEI — Dirección exacta no verificada';
        }

        const opsText = cleanCell(idxOps >= 0 ? row[idxOps] : '');
        currentOpsSet = new Set(extractOperations(opsText, fines || undefined));
        currentSectSet = new Set();

        const listaParsed = parseListaAB(cleanCell(idxLista >= 0 ? row[idxLista] : ''));
        currentHasA = listaParsed.hasA;
        currentHasB = listaParsed.hasB;

        if (cleanCell(idxVehBio >= 0 ? row[idxVehBio] : '')) {
          currentSectSet.add('Residuos Biocontaminados');
          currentHasA = true;
        }
        if (cleanCell(idxVehPel >= 0 ? row[idxVehPel] : '')) currentHasA = true;
        if (cleanCell(idxVehNoPel >= 0 ? row[idxVehNoPel] : '')) currentHasB = true;

        const raeeVal = cleanCell(idxRaee >= 0 ? row[idxRaee] : '');
        const constVal = cleanCell(idxConst >= 0 ? row[idxConst] : '');
        const saludVal = cleanCell(idxSalud >= 0 ? row[idxSalud] : '');
        const agrarioVal = cleanCell(idxAgrario >= 0 ? row[idxAgrario] : '');

        if (raeeVal) {
          currentSectSet.add('RAEE');
          extractOperations(raeeVal).forEach((o) => currentOpsSet.add(o));
        }
        if (constVal) {
          currentSectSet.add('Construcción y demolición');
          extractOperations(constVal).forEach((o) => currentOpsSet.add(o));
        }
        if (saludVal) {
          currentSectSet.add('Establecimientos de Salud');
          extractOperations(saludVal).forEach((o) => currentOpsSet.add(o));
        }
        if (agrarioVal) {
          currentSectSet.add('Sector Agrario');
          extractOperations(agrarioVal).forEach((o) => currentOpsSet.add(o));
        }

        const fechaEmision = parseEmissionDate(
          cleanCell(idxYear >= 0 ? row[idxYear] : ''),
          cleanCell(idxMonth >= 0 ? row[idxMonth] : ''),
          cleanCell(idxDay >= 0 ? row[idxDay] : '')
        );

        current = {
          id: `${baseCode}-${rucRaw || ordenStr}`.replace(/[^a-zA-Z0-9_-]/g, ''),
          numeroOrden: Number(ordenStr) || null,
          codigoRegistro: baseCode,
          estado: status,
          estadoDetalle: detalle,
          fines,
          razonSocial: razonRaw,
          ruc: rucRaw || 'No consignado',
          representanteLegal: cleanCell(idxRepLegal >= 0 ? row[idxRepLegal] : '') || null,
          responsableTecnico: cleanCell(idxRespTec >= 0 ? row[idxRespTec] : '') || null,

          domicilioLegal: cleanCell(idxDomicilio >= 0 ? row[idxDomicilio] : '') || null,
          domicilioDistrito: domRes.distrito || cleanCell(idxDomDist >= 0 ? row[idxDomDist] : '') || null,
          domicilioProvincia: domRes.provincia || cleanCell(idxDomProv >= 0 ? row[idxDomProv] : '') || null,
          domicilioDepartamento: domRes.departamento || cleanCell(idxDomDep >= 0 ? row[idxDomDep] : '') || null,
          domicilioUbigeo: domRes.ubigeo,
          domicilioRefLat: domRes.lat,
          domicilioRefLng: domRes.lng,

          plantaDireccion: cleanCell(idxPlanta >= 0 ? row[idxPlanta] : '') || null,
          plantaDistrito: plaRes.distrito || cleanCell(idxPlaDist >= 0 ? row[idxPlaDist] : '') || null,
          plantaProvincia: plaRes.provincia || cleanCell(idxPlaProv >= 0 ? row[idxPlaProv] : '') || null,
          plantaDepartamento: plaRes.departamento || cleanCell(idxPlaDep >= 0 ? row[idxPlaDep] : '') || null,
          plantaUbigeo: plaRes.ubigeo,
          plantaRefLat: plaRes.lat,
          plantaRefLng: plaRes.lng,

          geocodePrecision,
          verifiedLat: null,
          verifiedLng: null,
          geocodeSource,
          geocodeVerifiedAt: null,

          ambitoCobertura: DEFAULT_AMBITO_COBERTURA,
          coberturaDepartamentos: [],

          operaciones: [],
          operacionesTexto: opsText || 'No consignado',
          manejaPeligrosos: currentHasA,
          manejaNoPeligrosos: currentHasB,
          listaAnexos: listaParsed.label,
          residuosSectoriales: [],

          telefono: cleanCell(idxPhone >= 0 ? row[idxPhone] : '') || null,
          correoElectronico: cleanCell(idxEmail >= 0 ? row[idxEmail] : '') || null,

          expediente: cleanCell(idxExp >= 0 ? row[idxExp] : '') || null,
          fechaEmision,
          anexosCount: 0,
          anexosResumen: [],
          fuente: sourceLabel,
          fechaActualizacionFuente: sourceDate,
          updatedAt: nowIso,
        };
      } else if (isAnexoRow && current) {
        // Consolidate official MINAM Anexo / Modificación into parent record
        const anexoOps = cleanCell(idxOps >= 0 ? row[idxOps] : '');
        if (anexoOps) {
          extractOperations(anexoOps).forEach((o) => currentOpsSet.add(o));
          if (!current.operacionesTexto.includes(anexoOps)) {
            current.operacionesTexto =
              current.operacionesTexto === 'No consignado'
                ? anexoOps
                : `${current.operacionesTexto}; ${anexoOps}`;
          }
        }

        const listaA = parseListaAB(cleanCell(idxLista >= 0 ? row[idxLista] : ''));
        if (listaA.hasA) currentHasA = true;
        if (listaA.hasB) currentHasB = true;

        if (cleanCell(idxVehBio >= 0 ? row[idxVehBio] : '')) {
          currentSectSet.add('Residuos Biocontaminados');
          currentHasA = true;
        }
        if (cleanCell(idxVehPel >= 0 ? row[idxVehPel] : '')) currentHasA = true;
        if (cleanCell(idxVehNoPel >= 0 ? row[idxVehNoPel] : '')) currentHasB = true;

        const raeeVal = cleanCell(idxRaee >= 0 ? row[idxRaee] : '');
        const constVal = cleanCell(idxConst >= 0 ? row[idxConst] : '');
        const saludVal = cleanCell(idxSalud >= 0 ? row[idxSalud] : '');
        const agrarioVal = cleanCell(idxAgrario >= 0 ? row[idxAgrario] : '');
        if (raeeVal) {
          currentSectSet.add('RAEE');
          extractOperations(raeeVal).forEach((o) => currentOpsSet.add(o));
        }
        if (constVal) {
          currentSectSet.add('Construcción y demolición');
          extractOperations(constVal).forEach((o) => currentOpsSet.add(o));
        }
        if (saludVal) {
          currentSectSet.add('Establecimientos de Salud');
          extractOperations(saludVal).forEach((o) => currentOpsSet.add(o));
        }
        if (agrarioVal) {
          currentSectSet.add('Sector Agrario');
          extractOperations(agrarioVal).forEach((o) => currentOpsSet.add(o));
        }

        // Update plant address if modified by an official Anexo
        const modPlanta = cleanCell(idxPlanta >= 0 ? row[idxPlanta] : '');
        if (modPlanta && modPlanta.length > 6) {
          current.plantaDireccion = modPlanta;
          const pDist = cleanCell(idxPlaDist >= 0 ? row[idxPlaDist] : '');
          const pProv = cleanCell(idxPlaProv >= 0 ? row[idxPlaProv] : '');
          const pDep = cleanCell(idxPlaDep >= 0 ? row[idxPlaDep] : '');
          if (pDist || pDep) {
            const newPla = ubigeoIndex.resolveLocation({
              departamento: pDep || current.plantaDepartamento,
              provincia: pProv || current.plantaProvincia,
              distrito: pDist || current.plantaDistrito,
            });
            if (newPla.ubigeo && newPla.lat != null) {
              current.plantaUbigeo = newPla.ubigeo;
              current.plantaDistrito = newPla.distrito;
              current.plantaProvincia = newPla.provincia;
              current.plantaDepartamento = newPla.departamento;
              current.plantaRefLat = newPla.lat;
              current.plantaRefLng = newPla.lng;
              current.geocodePrecision = 'referencial_distrital';
              current.geocodeSource = `Centroide distrital INEI (UBIGEO ${newPla.ubigeo}) — Actualizado por Anexo MINAM`;
            }
          }
        }

        const modRep = cleanCell(idxRepLegal >= 0 ? row[idxRepLegal] : '');
        if (modRep) current.representanteLegal = modRep;
        const modResp = cleanCell(idxRespTec >= 0 ? row[idxRespTec] : '');
        if (modResp) current.responsableTecnico = modResp;

        const anexoExp = cleanCell(idxExp >= 0 ? row[idxExp] : '') || null;
        const anexoFecha = parseEmissionDate(
          cleanCell(idxYear >= 0 ? row[idxYear] : ''),
          cleanCell(idxMonth >= 0 ? row[idxMonth] : ''),
          cleanCell(idxDay >= 0 ? row[idxDay] : '')
        );

        current.anexosCount += 1;
        if (current.anexosResumen.length < 15) {
          const summary: EorsAnexoSummary = {
            codigo: codigoRaw || `Anexo ${current.anexosCount}`,
            expediente: anexoExp,
            fechaEmision: anexoFecha,
            detalle: codigoRaw.replace(/^EO-RS-[^\s]+\s*/i, '').trim() || 'Actualización registral MINAM',
          };
          current.anexosResumen.push(summary);
        }
      } else if (razonRaw || codigoRaw) {
        skippedRows += 1;
      }
    }

    finalizeCurrent();
  } else {
    // Generic flat CSV/Excel table import
    const findCol = (...patterns: string[]) =>
      headers.findIndex((h) => patterns.some((p) => h.includes(p)));

    const idxCodigo = findCol('CODIGO', 'REGISTRO');
    const idxRazon = findCol('RAZON SOCIAL', 'RAZON_SOCIAL', 'EMPRESA');
    const idxRuc = findCol('RUC');
    const idxEstado = findCol('ESTADO');
    const idxDomicilio = findCol('DOMICILIO', 'DIRECCION');
    const idxPlanta = findCol('PLANTA');
    const idxDist = findCol('DISTRITO');
    const idxProv = findCol('PROVINCIA');
    const idxDep = findCol('DEPARTAMENTO');
    const idxUbigeo = findCol('UBIGEO');
    const idxOps = findCol('OPERACIONES');
    const idxResiduos = findCol('RESIDUOS', 'LISTA', 'PELIGROSOS');
    const idxTel = findCol('TELEFONO', 'CELULAR', 'PHONE');
    const idxEmail = findCol('CORREO', 'EMAIL');
    const idxLat = findCol('LATITUD', 'VERIFIED_LAT', 'LAT');
    const idxLng = findCol('LONGITUD', 'VERIFIED_LNG', 'LNG');
    const idxVerificado = findCol('VERIFICAD', 'PRECISION');
    const idxCobertura = findCol('COBERTURA', 'AMBITO');

    for (let r = headerRowIdx + 1; r < matrix.length; r++) {
      const row = matrix[r];
      if (!row) continue;
      const razonSocial = cleanCell(idxRazon >= 0 ? row[idxRazon] : '');
      const ruc = cleanCell(idxRuc >= 0 ? row[idxRuc] : '').replace(/\D/g, '');
      const codigo = cleanCell(idxCodigo >= 0 ? row[idxCodigo] : '') || `IMP-${r}`;
      if (!razonSocial || !ruc) {
        skippedRows += 1;
        continue;
      }

      const geo = ubigeoIndex.resolveLocation({
        ubigeoHint: cleanCell(idxUbigeo >= 0 ? row[idxUbigeo] : '') || extractUbigeoFromCode(codigo),
        departamento: cleanCell(idxDep >= 0 ? row[idxDep] : ''),
        provincia: cleanCell(idxProv >= 0 ? row[idxProv] : ''),
        distrito: cleanCell(idxDist >= 0 ? row[idxDist] : ''),
      });

      const rawLat = idxLat >= 0 ? Number(cleanCell(row[idxLat])) : NaN;
      const rawLng = idxLng >= 0 ? Number(cleanCell(row[idxLng])) : NaN;
      const isMarkedVerified =
        idxVerificado >= 0 &&
        /SI|TRUE|1|EXACTA|VERIFICAD/i.test(cleanCell(row[idxVerificado]));

      const validPeruCoord =
        Number.isFinite(rawLat) &&
        Number.isFinite(rawLng) &&
        rawLat <= 0.5 &&
        rawLat >= -19 &&
        rawLng <= -68 &&
        rawLng >= -82;

      let geocodePrecision: GeocodePrecision = 'sin_ubicar';
      let verifiedLat: number | null = null;
      let verifiedLng: number | null = null;
      let geocodeSource = 'Sin referencia UBIGEO verificable';

      if (validPeruCoord && isMarkedVerified) {
        geocodePrecision = 'exacta_verificada';
        verifiedLat = rawLat;
        verifiedLng = rawLng;
        geocodeSource = 'Coordenada verificada incluida en archivo oficial';
      } else if (geo.level === 'distrito' && geo.lat != null) {
        geocodePrecision = 'referencial_distrital';
        geocodeSource = `Centroide distrital INEI (UBIGEO ${geo.ubigeo}) — Dirección exacta no verificada`;
      } else if (geo.level === 'provincia' && geo.lat != null) {
        geocodePrecision = 'referencial_provincial';
        geocodeSource = 'Centroide provincial referencial INEI';
      }

      const { status, detalle } = normalizeStatus(cleanCell(idxEstado >= 0 ? row[idxEstado] : ''));
      const opsText = cleanCell(idxOps >= 0 ? row[idxOps] : '');
      const residuosText = cleanCell(idxResiduos >= 0 ? row[idxResiduos] : '');
      const lista = parseListaAB(residuosText);
      const manejaPeligrosos = lista.hasA || /PELIGROSO/i.test(residuosText) && !/^NO\s+PELIGROSO/i.test(residuosText);
      const manejaNoPeligrosos = lista.hasB || /NO\s+PELIGROSO/i.test(residuosText);

      if (geo.ubigeo) matchedUbigeoCount += 1;

      records.push({
        id: `${codigo}-${ruc}`.replace(/[^a-zA-Z0-9_-]/g, ''),
        numeroOrden: r - headerRowIdx,
        codigoRegistro: codigo,
        estado: status,
        estadoDetalle: detalle,
        fines: null,
        razonSocial,
        ruc,
        representanteLegal: null,
        responsableTecnico: null,
        domicilioLegal: cleanCell(idxDomicilio >= 0 ? row[idxDomicilio] : '') || null,
        domicilioDistrito: geo.distrito,
        domicilioProvincia: geo.provincia,
        domicilioDepartamento: geo.departamento,
        domicilioUbigeo: geo.ubigeo,
        domicilioRefLat: geo.lat,
        domicilioRefLng: geo.lng,
        plantaDireccion: cleanCell(idxPlanta >= 0 ? row[idxPlanta] : '') || null,
        plantaDistrito: geo.distrito,
        plantaProvincia: geo.provincia,
        plantaDepartamento: geo.departamento,
        plantaUbigeo: geo.ubigeo,
        plantaRefLat: geo.lat,
        plantaRefLng: geo.lng,
        geocodePrecision,
        verifiedLat,
        verifiedLng,
        geocodeSource,
        geocodeVerifiedAt: verifiedLat != null ? nowIso : null,
        ambitoCobertura: cleanCell(idxCobertura >= 0 ? row[idxCobertura] : '') || DEFAULT_AMBITO_COBERTURA,
        coberturaDepartamentos: [],
        operaciones: extractOperations(opsText),
        operacionesTexto: opsText || 'No consignado',
        manejaPeligrosos,
        manejaNoPeligrosos,
        listaAnexos:
          manejaPeligrosos && manejaNoPeligrosos
            ? 'Lista A y B (Peligrosos y No Peligrosos)'
            : manejaPeligrosos
              ? 'Lista A (Peligrosos)'
              : manejaNoPeligrosos
                ? 'Lista B (No Peligrosos)'
                : 'No consignado',
        residuosSectoriales: [],
        telefono: cleanCell(idxTel >= 0 ? row[idxTel] : '') || null,
        correoElectronico: cleanCell(idxEmail >= 0 ? row[idxEmail] : '') || null,
        expediente: null,
        fechaEmision: null,
        anexosCount: 0,
        anexosResumen: [],
        fuente: sourceLabel,
        fechaActualizacionFuente: sourceDate,
        updatedAt: nowIso,
      });
    }
  }

  return {
    records,
    sourceLabel,
    normatividad,
    sourceDate,
    warnings,
    skippedRows,
    matchedUbigeoCount,
  };
}
