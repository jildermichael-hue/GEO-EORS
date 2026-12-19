import ExcelJS from 'exceljs';
import express from 'express';
import zlib from 'zlib';
import { z } from 'zod';
import {
  claimAdminPasscode,
  extractBearerToken,
  getAdminAuthMode,
  issueSessionToken,
  requireAdminAuth,
  revokeSessionToken,
  validateSessionToken,
  verifyAdminPasscode,
} from './adminAuth.ts';
import { parseCsvMatrix, parseMinamMatrix } from './minamParser.ts';
import {
  getBootstrapGzipBuffer,
  getStore,
  getUbigeoIndex,
  mergeImportedRecords,
  updateSingleRecord,
} from './store.ts';

// Strictly allowlisted official MINAM public registry export URL (published on gob.pe/institucion/minam/informes-publicaciones/3977328)
const OFFICIAL_MINAM_CSV_URL =
  'https://docs.google.com/spreadsheets/d/16XS6FQqQneXwr-bTcALrBeS0Ta5x0mUO/export?format=csv&gid=390538348';

const authBodySchema = z.object({
  passcode: z.string().min(1).max(128),
});

const importBodySchema = z.object({
  fileName: z.string().min(1).max(200),
  fileBase64: z.string().min(4).max(25_000_000),
  compressed: z.boolean().optional(),
  format: z.enum(['xlsx', 'csv']),
  mode: z.enum(['merge', 'replace']).default('merge'),
  sourceLabel: z.string().max(240).optional(),
  sourceDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
});

const patchRecordSchema = z.object({
  telefono: z.string().max(80).nullable().optional(),
  correoElectronico: z
    .string()
    .max(160)
    .refine((v) => v === '' || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), 'Correo electrónico inválido')
    .nullable()
    .optional(),
  ambitoCobertura: z.string().min(5).max(600).optional(),
  coberturaDepartamentos: z.array(z.string().max(60)).max(26).optional(),
  verifiedLat: z.number().min(-18.6).max(0.2).nullable().optional(),
  verifiedLng: z.number().min(-81.6).max(-68.4).nullable().optional(),
  geocodeSource: z.string().max(220).optional(),
  clearVerifiedCoords: z.boolean().optional(),
});

const geocodeSuggestSchema = z.object({
  address: z.string().min(3).max(260),
  distrito: z.string().max(80).optional(),
  provincia: z.string().max(80).optional(),
  departamento: z.string().max(80).optional(),
});

export function createApiApp(): express.Express {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '20mb' }));

  // Public read-only endpoints for official MINAM EO-RS registry & UBIGEO catalog
  app.get('/api/bootstrap', (req, res) => {
    try {
      const acceptEnc = String(req.headers['accept-encoding'] || '');
      if (acceptEnc.includes('gzip')) {
        const gz = getBootstrapGzipBuffer();
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Content-Encoding', 'gzip');
        res.setHeader('Vary', 'Accept-Encoding');
        res.setHeader('Cache-Control', 'public, max-age=60, stale-while-revalidate=300');
        res.send(gz);
        return;
      }

      const store = getStore();
      const ubigeos = getUbigeoIndex().getAll();
      res.json({
        metadata: store.metadata,
        records: store.records,
        ubigeos,
      });
    } catch (err) {
      console.error('Error loading bootstrap data:', err);
      res.status(500).json({ error: 'No se pudo cargar el registro de EO-RS.' });
    }
  });

  app.get('/api/metadata', (_req, res) => {
    try {
      const store = getStore();
      res.json(store.metadata);
    } catch (err) {
      console.error('Error loading metadata:', err);
      res.status(500).json({ error: 'No se pudo cargar los metadatos.' });
    }
  });

  // Admin auth endpoints
  app.get('/api/admin/auth/status', (req, res) => {
    const token = extractBearerToken(req);
    res.json({
      mode: getAdminAuthMode(),
      authenticated: validateSessionToken(token),
    });
  });

  app.post('/api/admin/auth/claim', (req, res) => {
    const parsed = authBodySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Clave inválida.' });
      return;
    }
    const result = claimAdminPasscode(parsed.data.passcode);
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    res.json({ token: result.token, mode: getAdminAuthMode() });
  });

  app.post('/api/admin/auth/login', (req, res) => {
    const parsed = authBodySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Ingresa una clave válida.' });
      return;
    }
    if (!verifyAdminPasscode(parsed.data.passcode)) {
      res.status(401).json({ error: 'Clave de administrador incorrecta.' });
      return;
    }
    const token = issueSessionToken();
    res.json({ token, mode: getAdminAuthMode() });
  });

  app.post('/api/admin/auth/logout', (req, res) => {
    const token = extractBearerToken(req);
    if (token) revokeSessionToken(token);
    res.json({ ok: true });
  });

  // Admin protected mutation: import Excel (.xlsx/.xls) or CSV
  app.post('/api/admin/import', requireAdminAuth, async (req, res) => {
    const parsed = importBodySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'Datos de importación inválidos.',
        details: parsed.error.issues.map((i) => i.message),
      });
      return;
    }

    try {
      const { fileName, fileBase64, compressed, format, mode, sourceLabel, sourceDate } =
        parsed.data;
      const rawBuffer = Buffer.from(fileBase64, 'base64');
      const buffer = compressed
        ? zlib.gunzipSync(rawBuffer, { maxOutputLength: 25 * 1024 * 1024 })
        : rawBuffer;
      let matrix: unknown[][];

      if (format === 'csv') {
        const csvText = buffer.toString('utf8');
        matrix = parseCsvMatrix(csvText);
      } else {
        const workbook = new ExcelJS.Workbook();
        await workbook.xlsx.load(buffer as unknown as ArrayBuffer);
        const sheet = workbook.worksheets[0];
        if (!sheet) {
          res.status(400).json({ error: 'El archivo Excel no contiene hojas válidas.' });
          return;
        }
        matrix = [];
        sheet.eachRow({ includeEmpty: true }, (row) => {
          const vals = row.values;
          if (Array.isArray(vals)) {
            matrix.push(
              vals.slice(1).map((cell) => {
                if (cell == null) return '';
                if (typeof cell === 'object' && 'text' in cell) {
                  return String((cell as { text: unknown }).text ?? '');
                }
                if (typeof cell === 'object' && 'result' in cell) {
                  return String((cell as { result: unknown }).result ?? '');
                }
                if (cell instanceof Date) {
                  return cell.toISOString().slice(0, 10);
                }
                return String(cell);
              })
            );
          }
        });
      }

      const ubigeoIndex = getUbigeoIndex();
      const result = parseMinamMatrix(matrix, ubigeoIndex, {
        sourceLabel: sourceLabel?.trim() || undefined,
        defaultSourceDate: sourceDate || undefined,
      });

      if (result.records.length === 0) {
        res.status(400).json({
          error:
            'No se detectaron registros EO-RS válidos en el archivo. Verifique las columnas RUC y RAZÓN SOCIAL.',
        });
        return;
      }

      const merged = await mergeImportedRecords({
        incoming: result.records,
        mode,
        sourceLabel: result.sourceLabel,
        normatividad: result.normatividad,
        sourceDate: result.sourceDate,
        fileName,
        skippedCount: result.skippedRows,
        matchedUbigeoCount: result.matchedUbigeoCount,
        warnings: result.warnings,
      });

      res.json(merged);
    } catch (err) {
      console.error('Import error:', err);
      const msg =
        err instanceof Error ? err.message : 'Error al procesar el archivo de importación.';
      res.status(400).json({ error: msg });
    }
  });

  // Admin protected mutation: direct sync with official MINAM public registry (allowlisted URL)
  app.post('/api/admin/sync-minam', requireAdminAuth, async (_req, res) => {
    try {
      const response = await fetch(OFFICIAL_MINAM_CSV_URL, {
        headers: { 'User-Agent': 'GEO-EORS-Peru/1.0' },
      });
      if (!response.ok) {
        res.status(502).json({
          error: `No fue posible descargar el padrón oficial del MINAM (HTTP ${response.status}). Utilice la importación manual en Excel o CSV.`,
        });
        return;
      }

      const csvText = await response.text();
      const matrix = parseCsvMatrix(csvText);
      const ubigeoIndex = getUbigeoIndex();
      const result = parseMinamMatrix(matrix, ubigeoIndex);

      if (result.records.length === 0) {
        res.status(502).json({
          error:
            'El formato remoto del padrón MINAM no pudo interpretarse. Use importación Excel/CSV.',
        });
        return;
      }

      const merged = await mergeImportedRecords({
        incoming: result.records,
        mode: 'merge',
        sourceLabel: result.sourceLabel,
        normatividad: result.normatividad,
        sourceDate: result.sourceDate,
        fileName: 'Sincronización directa Padrón Oficial MINAM (gob.pe)',
        skippedCount: result.skippedRows,
        matchedUbigeoCount: result.matchedUbigeoCount,
        warnings: result.warnings,
      });

      res.json(merged);
    } catch (err) {
      console.error('MINAM sync error:', err);
      res.status(502).json({
        error:
          'No se pudo conectar al registro en línea del MINAM. Puede importar el archivo oficial en Excel o CSV.',
      });
    }
  });

  // Admin protected: update verified coordinates, contact info, or coverage scope for a single EO-RS
  app.patch('/api/admin/records/:id', requireAdminAuth, async (req, res) => {
    const recordId = req.params.id;
    if (!recordId || recordId.length > 120) {
      res.status(400).json({ error: 'Identificador de registro inválido.' });
      return;
    }

    const parsed = patchRecordSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'Datos de actualización inválidos.',
        details: parsed.error.issues.map((i) => i.message),
      });
      return;
    }

    const data = parsed.data;
    const store = getStore();
    const existing = store.records.find((r) => r.id === recordId);
    if (!existing) {
      res.status(404).json({ error: 'Registro EO-RS no encontrado.' });
      return;
    }

    const patch: Parameters<typeof updateSingleRecord>[1] = {};

    if (data.telefono !== undefined) {
      patch.telefono = data.telefono?.trim() || null;
    }
    if (data.correoElectronico !== undefined) {
      patch.correoElectronico = data.correoElectronico?.trim() || null;
    }
    if (data.ambitoCobertura !== undefined) {
      patch.ambitoCobertura = data.ambitoCobertura.trim();
    }
    if (data.coberturaDepartamentos !== undefined) {
      patch.coberturaDepartamentos = data.coberturaDepartamentos;
    }

    if (data.clearVerifiedCoords) {
      patch.verifiedLat = null;
      patch.verifiedLng = null;
      patch.geocodeVerifiedAt = null;
      if (existing.plantaRefLat != null || existing.domicilioRefLat != null) {
        patch.geocodePrecision = 'referencial_distrital';
        patch.geocodeSource = `Centroide distrital INEI (UBIGEO ${existing.plantaUbigeo || existing.domicilioUbigeo || 'ref'}) — Dirección exacta no verificada`;
      } else {
        patch.geocodePrecision = 'sin_ubicar';
        patch.geocodeSource = 'Sin referencia UBIGEO verificable';
      }
    } else if (data.verifiedLat != null && data.verifiedLng != null) {
      patch.verifiedLat = Number(data.verifiedLat.toFixed(6));
      patch.verifiedLng = Number(data.verifiedLng.toFixed(6));
      patch.geocodePrecision = 'exacta_verificada';
      patch.geocodeSource =
        data.geocodeSource?.trim() || 'Verificación manual de dirección (OpenStreetMap / Campo)';
      patch.geocodeVerifiedAt = new Date().toISOString();
    }

    const updated = await updateSingleRecord(recordId, patch);
    res.json({ record: updated });
  });

  // Admin protected: query OpenStreetMap Nominatim strictly for Peru candidates
  app.post('/api/admin/geocode-suggest', requireAdminAuth, async (req, res) => {
    const parsed = geocodeSuggestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Parámetros de dirección inválidos.' });
      return;
    }

    const { address, distrito, provincia, departamento } = parsed.data;
    const queryParts = [address, distrito, provincia, departamento, 'Peru'].filter(Boolean);
    const params = new URLSearchParams({
      q: queryParts.join(', '),
      format: 'json',
      countrycodes: 'pe',
      limit: '5',
      addressdetails: '1',
    });

    try {
      const resp = await fetch(`https://nominatim.openstreetmap.org/search?${params.toString()}`, {
        headers: {
          'User-Agent': 'GEO-EORS-Peru/1.0 (Consulta ambiental geoespacial)',
          Accept: 'application/json',
        },
      });
      if (!resp.ok) {
        res.status(502).json({ error: 'El servicio de geocodificación OSM no respondió.' });
        return;
      }
      const raw = (await resp.json()) as Array<{
        display_name: string;
        lat: string;
        lon: string;
        type?: string;
        class?: string;
      }>;
      const candidates = raw.map((item) => ({
        displayName: item.display_name,
        lat: Number(item.lat),
        lng: Number(item.lon),
        category: [item.class, item.type].filter(Boolean).join(' / '),
      }));
      res.json({ candidates });
    } catch (err) {
      console.error('Nominatim lookup failed:', err);
      res.status(502).json({ error: 'Error consultando OpenStreetMap Nominatim.' });
    }
  });

  return app;
}
