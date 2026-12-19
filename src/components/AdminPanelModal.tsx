import {
  CheckCircle2,
  Database,
  FileSpreadsheet,
  History,
  Lock,
  LogOut,
  MapPin,
  RefreshCw,
  Search,
  Upload,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import type { DatasetMetadata, EorsRecord, ImportAuditLog } from '../types/eors.ts';
import { downloadAdminImportTemplate } from '../utils/excelExport.ts';

interface AdminPanelModalProps {
  open: boolean;
  onClose: () => void;
  adminToken: string | null;
  onSetAdminToken: (token: string | null) => void;
  metadata: DatasetMetadata | null;
  records: EorsRecord[];
  initialEditRecord: EorsRecord | null;
  onDataUpdated: () => Promise<void>;
}

type AdminTab = 'import' | 'verify' | 'history';

interface GeocodeCandidate {
  displayName: string;
  lat: number;
  lng: number;
  category: string;
}

export function AdminPanelModal({
  open,
  onClose,
  adminToken,
  onSetAdminToken,
  metadata,
  records,
  initialEditRecord,
  onDataUpdated,
}: AdminPanelModalProps) {
  const [authMode, setAuthMode] = useState<'loading' | 'env_configured' | 'claimed' | 'claim_required'>('loading');
  const [passcodeInput, setPasscodeInput] = useState('');
  const [passcodeConfirm, setPasscodeConfirm] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [authBusy, setAuthBusy] = useState(false);

  const [tab, setTab] = useState<AdminTab>(initialEditRecord ? 'verify' : 'import');

  // Import state
  const [importMode, setImportMode] = useState<'merge' | 'replace'>('merge');
  const [sourceLabel, setSourceLabel] = useState('');
  const [sourceDate, setSourceDate] = useState(new Date().toISOString().slice(0, 10));
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [importBusy, setImportBusy] = useState(false);
  const [syncBusy, setSyncBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [lastAudit, setLastAudit] = useState<ImportAuditLog | null>(null);

  // Single record verification / edit state
  const [recordQuery, setRecordQuery] = useState('');
  const [editingRecord, setEditingRecord] = useState<EorsRecord | null>(initialEditRecord);
  const [editPhone, setEditPhone] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editCobertura, setEditCobertura] = useState('');
  const [editLat, setEditLat] = useState('');
  const [editLng, setEditLng] = useState('');
  const [editGeoSource, setEditGeoSource] = useState('');
  const [candidates, setCandidates] = useState<GeocodeCandidate[]>([]);
  const [geoSearchBusy, setGeoSearchBusy] = useState(false);
  const [saveBusy, setSaveBusy] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setActionError(null);
    setAuthError(null);
    if (initialEditRecord) {
      setTab('verify');
      selectRecordForEdit(initialEditRecord);
    }

    const checkAuth = async () => {
      try {
        const resp = await fetch('/api/admin/auth/status', {
          headers: adminToken ? { Authorization: `Bearer ${adminToken}` } : {},
        });
        if (!resp.ok) return;
        const data = (await resp.json()) as {
          mode: 'env_configured' | 'claimed' | 'claim_required';
          authenticated: boolean;
        };
        setAuthMode(data.mode);
        if (!data.authenticated && adminToken) {
          onSetAdminToken(null);
        }
      } catch {
        setAuthError('No se pudo verificar el estado de autenticación.');
      }
    };
    checkAuth();
  }, [open, initialEditRecord]);

  const selectRecordForEdit = (rec: EorsRecord) => {
    setEditingRecord(rec);
    setEditPhone(rec.telefono || '');
    setEditEmail(rec.correoElectronico || '');
    setEditCobertura(rec.ambitoCobertura);
    setEditLat(rec.verifiedLat != null ? String(rec.verifiedLat) : '');
    setEditLng(rec.verifiedLng != null ? String(rec.verifiedLng) : '');
    setEditGeoSource(
      rec.geocodePrecision === 'exacta_verificada'
        ? rec.geocodeSource
        : 'Verificación de dirección (OpenStreetMap / Campo)'
    );
    setCandidates([]);
    setSaveSuccess(null);
    setActionError(null);
  };

  if (!open) return null;

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);

    if (authMode === 'claim_required' && passcodeInput !== passcodeConfirm) {
      setAuthError('Las claves ingresadas no coinciden.');
      return;
    }

    setAuthBusy(true);
    try {
      const endpoint =
        authMode === 'claim_required' ? '/api/admin/auth/claim' : '/api/admin/auth/login';
      const resp = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ passcode: passcodeInput }),
      });
      const data = (await resp.json()) as { token?: string; error?: string; mode?: 'claimed' };
      if (!resp.ok || !data.token) {
        setAuthError(data.error || 'No se pudo iniciar sesión.');
        return;
      }
      onSetAdminToken(data.token);
      if (data.mode) setAuthMode(data.mode);
      setPasscodeInput('');
      setPasscodeConfirm('');
    } catch {
      setAuthError('Error de conexión con el servidor.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleLogout = async () => {
    if (adminToken) {
      await fetch('/api/admin/auth/logout', {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminToken}` },
      }).catch(() => {});
    }
    onSetAdminToken(null);
  };

  const handleImportFile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFile || !adminToken) return;
    setActionError(null);
    setLastAudit(null);
    setImportBusy(true);

    try {
      const ext = selectedFile.name.toLowerCase().endsWith('.csv') ? 'csv' : 'xlsx';
      let bytes = new Uint8Array(await selectedFile.arrayBuffer());
      let compressed = false;

      if (bytes.byteLength > 1_500_000 && typeof CompressionStream !== 'undefined') {
        const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('gzip'));
        bytes = new Uint8Array(await new Response(stream).arrayBuffer());
        compressed = true;
      }

      let binary = '';
      const chunkSize = 0x8000;
      for (let i = 0; i < bytes.length; i += chunkSize) {
        binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
      }
      const fileBase64 = btoa(binary);

      const resp = await fetch('/api/admin/import', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          fileName: selectedFile.name,
          fileBase64,
          compressed,
          format: ext,
          mode: importMode,
          sourceLabel: sourceLabel.trim() || undefined,
          sourceDate: sourceDate || undefined,
        }),
      });

      const data = (await resp.json()) as { audit?: ImportAuditLog; error?: string };
      if (!resp.ok || !data.audit) {
        setActionError(data.error || 'Error al importar el archivo.');
        return;
      }
      setLastAudit(data.audit);
      setSelectedFile(null);
      await onDataUpdated();
    } catch {
      setActionError('Ocurrió un error al enviar o procesar el archivo.');
    } finally {
      setImportBusy(false);
    }
  };

  const handleSyncOfficialMinam = async () => {
    if (!adminToken) return;
    setActionError(null);
    setLastAudit(null);
    setSyncBusy(true);
    try {
      const resp = await fetch('/api/admin/sync-minam', {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      const data = (await resp.json()) as { audit?: ImportAuditLog; error?: string };
      if (!resp.ok || !data.audit) {
        setActionError(data.error || 'No se pudo sincronizar con el padrón oficial MINAM.');
        return;
      }
      setLastAudit(data.audit);
      await onDataUpdated();
    } catch {
      setActionError('Error de red al sincronizar el padrón MINAM.');
    } finally {
      setSyncBusy(false);
    }
  };

  const handleSearchOsmCandidates = async () => {
    if (!editingRecord || !adminToken) return;
    const address = editingRecord.plantaDireccion || editingRecord.domicilioLegal;
    if (!address) {
      setActionError('Este registro no cuenta con dirección textual para consultar en OSM.');
      return;
    }
    setGeoSearchBusy(true);
    setActionError(null);
    setCandidates([]);
    try {
      const resp = await fetch('/api/admin/geocode-suggest', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          address,
          distrito: editingRecord.plantaDistrito || editingRecord.domicilioDistrito || undefined,
          provincia: editingRecord.plantaProvincia || editingRecord.domicilioProvincia || undefined,
          departamento:
            editingRecord.plantaDepartamento || editingRecord.domicilioDepartamento || undefined,
        }),
      });
      const data = (await resp.json()) as { candidates?: GeocodeCandidate[]; error?: string };
      if (!resp.ok) {
        setActionError(data.error || 'Error al consultar OpenStreetMap.');
        return;
      }
      setCandidates(data.candidates || []);
      if ((data.candidates || []).length === 0) {
        setActionError(
          'OpenStreetMap no encontró una coincidencia exacta. Conserve la referencia distrital INEI o ingrese coordenadas verificadas en campo.'
        );
      }
    } catch {
      setActionError('No se pudo conectar al servicio Nominatim.');
    } finally {
      setGeoSearchBusy(false);
    }
  };

  const handleSaveRecordEdit = async (clearCoords = false) => {
    if (!editingRecord || !adminToken) return;
    setSaveBusy(true);
    setActionError(null);
    setSaveSuccess(null);

    try {
      const body: Record<string, unknown> = {
        telefono: editPhone.trim() || null,
        correoElectronico: editEmail.trim() || null,
        ambitoCobertura: editCobertura.trim(),
      };

      if (clearCoords) {
        body.clearVerifiedCoords = true;
      } else if (editLat.trim() !== '' && editLng.trim() !== '') {
        const latNum = Number(editLat);
        const lngNum = Number(editLng);
        if (!Number.isFinite(latNum) || !Number.isFinite(lngNum)) {
          setActionError('Ingresa coordenadas numéricas válidas.');
          setSaveBusy(false);
          return;
        }
        body.verifiedLat = latNum;
        body.verifiedLng = lngNum;
        body.geocodeSource = editGeoSource.trim() || 'Verificación manual de dirección';
      }

      const resp = await fetch(`/api/admin/records/${encodeURIComponent(editingRecord.id)}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify(body),
      });

      const data = (await resp.json()) as { record?: EorsRecord; error?: string };
      if (!resp.ok || !data.record) {
        setActionError(data.error || 'No se pudo actualizar el registro.');
        return;
      }

      selectRecordForEdit(data.record);
      setSaveSuccess(
        clearCoords
          ? 'Coordenadas exactas retiradas; se restauró la ubicación referencial UBIGEO INEI.'
          : 'Cambios guardados y trazabilidad actualizada.'
      );
      await onDataUpdated();
    } catch {
      setActionError('Error al guardar cambios.');
    } finally {
      setSaveBusy(false);
    }
  };

  const searchMatches = recordQuery.trim().length >= 2
    ? records
        .filter((r) => {
          const q = recordQuery.trim().toLowerCase();
          return (
            r.razonSocial.toLowerCase().includes(q) ||
            r.ruc.includes(q) ||
            r.codigoRegistro.toLowerCase().includes(q)
          );
        })
        .slice(0, 8)
    : [];

  return (
    <div
      className="fixed inset-0 z-[1000] flex items-center justify-center bg-slate-950/45 p-3 sm:p-6 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-label="Panel de administración GEO-EORS Perú"
    >
      <div className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl">
        {/* Modal Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5 shrink-0">
          <div>
            <h2 className="font-display text-base font-bold text-slate-900">
              Panel de administración y actualización de datos
            </h2>
            <p className="text-xs text-slate-500">
              Gestión del padrón oficial EO-RS, importación Excel/CSV y validación geoespacial
            </p>
          </div>
          <div className="flex items-center gap-2">
            {adminToken && (
              <button
                type="button"
                onClick={handleLogout}
                className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50 hover:text-slate-900"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span>Salir</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              aria-label="Cerrar panel de administración"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Auth Gate or Admin Workspace */}
        {!adminToken ? (
          <div className="p-6 max-w-md mx-auto w-full my-6">
            <div className="flex items-center gap-2.5 text-slate-900 mb-2">
              <Lock className="h-5 w-5 text-[#9304FF]" />
              <h3 className="font-display text-base font-bold">
                {authMode === 'claim_required'
                  ? 'Configurar clave de administrador'
                  : 'Acceso restringido'}
              </h3>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed mb-4">
              {authMode === 'claim_required'
                ? 'Define una clave segura (mínimo 8 caracteres) para proteger la importación de archivos y la validación de coordenadas. También puedes configurar ADMIN_PASSCODE en los secretos del entorno.'
                : 'Ingresa la clave de administrador para actualizar el registro EO-RS o validar georreferenciaciones.'}
            </p>

            <form onSubmit={handleAuthSubmit} className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Clave de administrador
                </label>
                <input
                  type="password"
                  required
                  minLength={authMode === 'claim_required' ? 8 : 1}
                  value={passcodeInput}
                  onChange={(e) => setPasscodeInput(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-[#9304FF] focus:outline-none focus:ring-2 focus:ring-[#9304FF]/15"
                  placeholder="••••••••"
                />
              </div>

              {authMode === 'claim_required' && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Confirmar clave
                  </label>
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={passcodeConfirm}
                    onChange={(e) => setPasscodeConfirm(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-[#9304FF] focus:outline-none focus:ring-2 focus:ring-[#9304FF]/15"
                    placeholder="Repite la clave"
                  />
                </div>
              )}

              {authError && (
                <p className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                  {authError}
                </p>
              )}

              <button
                type="submit"
                disabled={authBusy || authMode === 'loading'}
                className="w-full rounded-lg bg-[#9304FF] py-2.5 text-xs font-semibold text-white hover:bg-[#7400CC] disabled:opacity-50"
              >
                {authBusy
                  ? 'Verificando...'
                  : authMode === 'claim_required'
                    ? 'Guardar clave y acceder'
                    : 'Ingresar al panel'}
              </button>
            </form>
          </div>
        ) : (
          <>
            {/* Admin Tabs */}
            <div className="flex items-center gap-1 border-b border-slate-200 bg-slate-50/70 px-5 pt-2 shrink-0">
              {(
                [
                  ['import', 'Importar Excel / CSV', Upload],
                  ['verify', 'Verificar dirección y contacto', MapPin],
                  ['history', 'Historial y trazabilidad', History],
                ] as const
              ).map(([id, label, Icon]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => {
                    setTab(id);
                    setActionError(null);
                  }}
                  className={`inline-flex items-center gap-1.5 border-b-2 px-3 py-2.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                    tab === id
                      ? 'border-[#9304FF] text-[#9304FF]'
                      : 'border-transparent text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{label}</span>
                </button>
              ))}
            </div>

            {/* Tab Content */}
            <div className="flex-1 overflow-y-auto gis-scroll p-5 space-y-5">
              {actionError && (
                <div className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800">
                  {actionError}
                </div>
              )}

              {tab === 'import' && (
                <div className="space-y-5">
                  {/* Option A: Direct sync with official MINAM registry */}
                  <div className="rounded-lg border border-slate-200 p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                    <div>
                      <h3 className="text-sm font-bold text-slate-900">
                        Sincronización directa con Padrón Oficial MINAM
                      </h3>
                      <p className="mt-0.5 text-xs text-slate-600">
                        Descarga la última hoja pública del Registro Autoritativo EO-RS (gob.pe), consolida anexos y vincula automáticamente códigos UBIGEO INEI conservando coordenadas ya verificadas.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={handleSyncOfficialMinam}
                      disabled={syncBusy}
                      className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#0061F3] px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap shrink-0"
                    >
                      <RefreshCw className={`h-3.5 w-3.5 ${syncBusy ? 'animate-spin' : ''}`} />
                      <span>{syncBusy ? 'Sincronizando...' : 'Sincronizar MINAM'}</span>
                    </button>
                  </div>

                  {/* Option B: Excel / CSV upload */}
                  <form onSubmit={handleImportFile} className="rounded-lg border border-slate-200 p-4 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h3 className="text-sm font-bold text-slate-900">
                          Importar archivo oficial Excel (.xlsx) o CSV
                        </h3>
                        <p className="mt-0.5 text-xs text-slate-600">
                          Compatible con el formato original descargable del MINAM y con la plantilla estandarizada GEO-EORS.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={downloadAdminImportTemplate}
                        className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:border-[#0061F3] hover:text-[#0061F3]"
                      >
                        <FileSpreadsheet className="h-3.5 w-3.5" />
                        <span>Plantilla Excel</span>
                      </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Modo de actualización
                        </label>
                        <select
                          value={importMode}
                          onChange={(e) => setImportMode(e.target.value as 'merge' | 'replace')}
                          className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs focus:border-[#9304FF] focus:outline-none"
                        >
                          <option value="merge">
                            Combinar y actualizar (preserva verificaciones previas)
                          </option>
                          <option value="replace">
                            Reemplazar padrón completo (preserva verificaciones coincidentes)
                          </option>
                        </select>
                      </div>

                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Fecha de corte de la fuente
                        </label>
                        <input
                          type="date"
                          value={sourceDate}
                          onChange={(e) => setSourceDate(e.target.value)}
                          className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs font-mono focus:border-[#9304FF] focus:outline-none"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Etiqueta de fuente (opcional; se detecta automáticamente en archivos MINAM)
                      </label>
                      <input
                        type="text"
                        value={sourceLabel}
                        onChange={(e) => setSourceLabel(e.target.value)}
                        placeholder="Ej. MINAM — Dirección General de Gestión de Residuos Sólidos"
                        className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs focus:border-[#9304FF] focus:outline-none"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Archivo (.xlsx, .xls o .csv)
                      </label>
                      <input
                        type="file"
                        accept=".xlsx,.xls,.csv"
                        onChange={(e) => setSelectedFile(e.target.files?.[0] || null)}
                        className="block w-full rounded-lg border border-dashed border-slate-300 bg-slate-50 px-3 py-3 text-xs text-slate-700 file:mr-3 file:rounded-md file:border-0 file:bg-[#9304FF] file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-white hover:file:bg-[#7400CC]"
                      />
                    </div>

                    <button
                      type="submit"
                      disabled={!selectedFile || importBusy}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#9304FF] px-4 py-2 text-xs font-semibold text-white hover:bg-[#7400CC] disabled:opacity-45"
                    >
                      <Upload className="h-3.5 w-3.5" />
                      <span>{importBusy ? 'Procesando y validando UBIGEO...' : 'Importar y validar registros'}</span>
                    </button>
                  </form>

                  {/* Import Result Summary */}
                  {lastAudit && (
                    <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 p-4 text-xs space-y-1.5">
                      <div className="flex items-center gap-1.5 font-semibold text-emerald-900">
                        <CheckCircle2 className="h-4 w-4 text-emerald-700" />
                        <span>Actualización completada — {lastAudit.fileName}</span>
                      </div>
                      <p className="text-emerald-800 font-mono tabular-nums">
                        Procesados: {lastAudit.totalProcessed} · Nuevos: {lastAudit.insertedCount} · Actualizados: {lastAudit.updatedCount} · Vinculados a UBIGEO: {lastAudit.matchedUbigeoCount} · Omitidos: {lastAudit.skippedCount}
                      </p>
                      <p className="text-emerald-700">
                        Fecha oficial registrada: {lastAudit.sourceDate}
                      </p>
                    </div>
                  )}
                </div>
              )}

              {tab === 'verify' && (
                <div className="space-y-4">
                  {/* Search EO-RS to verify/edit */}
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Seleccionar empresa EO-RS para validar dirección o actualizar contacto público
                    </label>
                    <div className="relative">
                      <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                      <input
                        type="text"
                        value={recordQuery}
                        onChange={(e) => setRecordQuery(e.target.value)}
                        placeholder="Buscar por RUC, razón social o código EO-RS..."
                        className="w-full rounded-lg border border-slate-200 pl-9 pr-3 py-2 text-xs focus:border-[#9304FF] focus:outline-none"
                      />
                    </div>
                    {searchMatches.length > 0 && (
                      <div className="mt-1.5 max-h-40 overflow-y-auto rounded-lg border border-slate-200 divide-y divide-slate-100">
                        {searchMatches.map((r) => (
                          <button
                            key={r.id}
                            type="button"
                            onClick={() => {
                              selectRecordForEdit(r);
                              setRecordQuery('');
                            }}
                            className="w-full px-3 py-2 text-left text-xs hover:bg-slate-50 flex items-center justify-between gap-2"
                          >
                            <span className="font-medium text-slate-900 truncate">
                              {r.razonSocial}
                            </span>
                            <span className="font-mono text-[11px] text-slate-500 shrink-0">
                              {r.ruc}
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  {editingRecord ? (
                    <div className="rounded-lg border border-slate-200 p-4 space-y-4 text-xs">
                      <div className="border-b border-slate-100 pb-3">
                        <h3 className="font-display text-sm font-bold text-slate-900">
                          {editingRecord.razonSocial}
                        </h3>
                        <p className="font-mono text-[11px] text-slate-500 mt-0.5">
                          RUC {editingRecord.ruc} · {editingRecord.codigoRegistro} · Precisión actual:{' '}
                          <strong className="text-slate-800">{editingRecord.geocodePrecision}</strong>
                        </p>
                        <p className="mt-1 text-slate-600">
                          <strong>Planta registrada:</strong> {editingRecord.plantaDireccion || 'No consignada'} (
                          {[editingRecord.plantaDistrito, editingRecord.plantaProvincia, editingRecord.plantaDepartamento]
                            .filter(Boolean)
                            .join(', ')})
                        </p>
                      </div>

                      {/* OSM Nominatim Candidate Verification */}
                      <div className="space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-semibold text-slate-800">
                            Verificación de coordenadas exactas (solo si se valida la dirección)
                          </span>
                          <button
                            type="button"
                            onClick={handleSearchOsmCandidates}
                            disabled={geoSearchBusy}
                            className="inline-flex items-center gap-1 rounded-md border border-[#0061F3] px-2.5 py-1 text-[11px] font-medium text-[#0061F3] hover:bg-blue-50 disabled:opacity-50"
                          >
                            <Search className="h-3 w-3" />
                            <span>
                              {geoSearchBusy ? 'Consultando OSM...' : 'Buscar candidatos en OpenStreetMap'}
                            </span>
                          </button>
                        </div>

                        {candidates.length > 0 && (
                          <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5 space-y-1.5">
                            <p className="text-[11px] font-medium text-slate-700">
                              Selecciona un candidato verificado para precargar sus coordenadas:
                            </p>
                            {candidates.map((c, idx) => (
                              <button
                                key={`${c.lat}-${c.lng}-${idx}`}
                                type="button"
                                onClick={() => {
                                  setEditLat(String(Number(c.lat.toFixed(6))));
                                  setEditLng(String(Number(c.lng.toFixed(6))));
                                  setEditGeoSource(`Verificado con OpenStreetMap Nominatim (${c.category || 'dirección'})`);
                                }}
                                className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-left hover:border-[#9304FF]"
                              >
                                <p className="text-[11px] font-medium text-slate-800">
                                  {c.displayName}
                                </p>
                                <p className="font-mono text-[10px] text-[#0061F3] tabular-nums">
                                  {c.lat.toFixed(6)}, {c.lng.toFixed(6)}
                                </p>
                              </button>
                            ))}
                          </div>
                        )}

                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                          <div>
                            <label className="block text-[11px] font-medium text-slate-600 mb-1">
                              Latitud verificada (Perú)
                            </label>
                            <input
                              type="text"
                              value={editLat}
                              onChange={(e) => setEditLat(e.target.value)}
                              placeholder="-12.046374"
                              className="w-full rounded-md border border-slate-200 px-2.5 py-1.5 font-mono text-xs focus:border-[#9304FF] focus:outline-none"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-medium text-slate-600 mb-1">
                              Longitud verificada (Perú)
                            </label>
                            <input
                              type="text"
                              value={editLng}
                              onChange={(e) => setEditLng(e.target.value)}
                              placeholder="-77.042793"
                              className="w-full rounded-md border border-slate-200 px-2.5 py-1.5 font-mono text-xs focus:border-[#9304FF] focus:outline-none"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-medium text-slate-600 mb-1">
                              Fuente de verificación
                            </label>
                            <input
                              type="text"
                              value={editGeoSource}
                              onChange={(e) => setEditGeoSource(e.target.value)}
                              className="w-full rounded-md border border-slate-200 px-2.5 py-1.5 text-xs focus:border-[#9304FF] focus:outline-none"
                            />
                          </div>
                        </div>
                      </div>

                      {/* Public Contact & Coverage Scope */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-100">
                        <div>
                          <label className="block text-[11px] font-medium text-slate-600 mb-1">
                            Teléfono público verificado
                          </label>
                          <input
                            type="text"
                            value={editPhone}
                            onChange={(e) => setEditPhone(e.target.value)}
                            placeholder="Ej. (01) 456-7890"
                            className="w-full rounded-md border border-slate-200 px-2.5 py-1.5 text-xs focus:border-[#9304FF] focus:outline-none"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-medium text-slate-600 mb-1">
                            Correo electrónico público
                          </label>
                          <input
                            type="email"
                            value={editEmail}
                            onChange={(e) => setEditEmail(e.target.value)}
                            placeholder="contacto@empresa.pe"
                            className="w-full rounded-md border border-slate-200 px-2.5 py-1.5 text-xs focus:border-[#9304FF] focus:outline-none"
                          />
                        </div>
                      </div>

                      <div>
                        <label className="block text-[11px] font-medium text-slate-600 mb-1">
                          Ámbito de prestación de servicios (diferenciado del domicilio)
                        </label>
                        <textarea
                          rows={2}
                          value={editCobertura}
                          onChange={(e) => setEditCobertura(e.target.value)}
                          className="w-full rounded-md border border-slate-200 px-2.5 py-1.5 text-xs focus:border-[#9304FF] focus:outline-none"
                        />
                      </div>

                      {saveSuccess && (
                        <p className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-emerald-800">
                          {saveSuccess}
                        </p>
                      )}

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                        <button
                          type="button"
                          onClick={() => handleSaveRecordEdit(true)}
                          disabled={saveBusy || editingRecord.geocodePrecision !== 'exacta_verificada'}
                          className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                        >
                          Revertir a centroide distrital UBIGEO
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSaveRecordEdit(false)}
                          disabled={saveBusy}
                          className="rounded-lg bg-[#9304FF] px-4 py-2 text-xs font-semibold text-white hover:bg-[#7400CC] disabled:opacity-50"
                        >
                          {saveBusy ? 'Guardando...' : 'Guardar validación'}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="rounded-lg border border-slate-200 bg-slate-50 p-6 text-center text-xs text-slate-600">
                      Busca una empresa arriba o haz clic en "Verificar / editar" desde cualquier ficha del visor para validar sus coordenadas o actualizar sus datos de contacto público.
                    </div>
                  )}
                </div>
              )}

              {tab === 'history' && (
                <div className="space-y-4 text-xs">
                  <div className="rounded-lg border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5">
                      <Database className="h-4 w-4 text-[#0061F3]" />
                      <div>
                        <p className="font-semibold text-slate-900">
                          Almacenamiento:{' '}
                          {metadata?.storageBackend === 'supabase-postgres'
                            ? 'Supabase PostgreSQL conectado'
                            : 'Almacén persistente local (listo para Supabase vía SUPABASE_URL)'}
                        </p>
                        <p className="text-slate-500">
                          Total actual: {(metadata?.totalRegistros ?? 0).toLocaleString('es-PE')} registros EO-RS · Esquema SQL disponible en supabase/schema.sql
                        </p>
                      </div>
                    </div>
                  </div>

                  <div>
                    <h3 className="font-semibold text-slate-800 mb-2">
                      Auditoría de cargas y actualizaciones oficiales
                    </h3>
                    <div className="overflow-hidden rounded-lg border border-slate-200 divide-y divide-slate-100">
                      {(metadata?.auditLogs || []).length === 0 ? (
                        <p className="p-4 text-slate-500">Sin registros de auditoría aún.</p>
                      ) : (
                        metadata!.auditLogs.map((log) => (
                          <div key={log.id} className="p-3.5 space-y-1">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="font-semibold text-slate-900">
                                {log.fileName || log.sourceLabel}
                              </span>
                              <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                                {new Date(log.timestamp).toLocaleString('es-PE')}
                              </span>
                            </div>
                            <p className="text-slate-600">
                              Fuente: {log.sourceLabel} · Corte oficial:{' '}
                              <span className="font-mono tabular-nums">{log.sourceDate}</span>
                            </p>
                            <p className="font-mono text-[11px] text-slate-500 tabular-nums">
                              Procesados: {log.totalProcessed} · Nuevos: {log.insertedCount} · Actualizados: {log.updatedCount} · UBIGEO vinculados: {log.matchedUbigeoCount} · Omitidos: {log.skippedCount}
                            </p>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
