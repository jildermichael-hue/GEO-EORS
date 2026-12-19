import ExcelJS from 'exceljs';
import type { DatasetMetadata, FilterState } from '../types/eors.ts';
import type { FilteredEorsItem } from './geo.ts';

function triggerBlobDownload(buffer: ArrayBuffer, fileName: string): void {
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function styleHeaderRow(sheet: ExcelJS.Worksheet): void {
  const headerRow = sheet.getRow(1);
  headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 10 };
  headerRow.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FF9304FF' },
  };
  headerRow.alignment = { vertical: 'middle', horizontal: 'left', wrapText: true };
  headerRow.height = 24;
}

export async function exportFilteredToExcel(
  items: FilteredEorsItem[],
  filters: FilterState,
  metadata: DatasetMetadata | null
): Promise<void> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'GEO-EORS Perú (EquilibrIA)';
  wb.created = new Date();

  const wsData = wb.addWorksheet('EO-RS Filtradas');
  wsData.columns = [
    { header: 'Código Registro EO-RS', key: 'codigo', width: 24 },
    { header: 'Razón Social', key: 'razonSocial', width: 42 },
    { header: 'RUC', key: 'ruc', width: 14 },
    { header: 'Estado del Registro', key: 'estado', width: 18 },
    { header: 'Fines', key: 'fines', width: 10 },
    { header: 'Domicilio Legal', key: 'domicilioLegal', width: 38 },
    { header: 'Domicilio - Departamento', key: 'domDep', width: 18 },
    { header: 'Domicilio - Provincia', key: 'domProv', width: 18 },
    { header: 'Domicilio - Distrito', key: 'domDist', width: 22 },
    { header: 'Domicilio - UBIGEO', key: 'domUbigeo', width: 14 },
    { header: 'Planta de Operaciones', key: 'plantaDir', width: 38 },
    { header: 'Planta - Departamento', key: 'plaDep', width: 18 },
    { header: 'Planta - Provincia', key: 'plaProv', width: 18 },
    { header: 'Planta - Distrito', key: 'plaDist', width: 22 },
    { header: 'Planta - UBIGEO', key: 'plaUbigeo', width: 14 },
    { header: 'Precisión Geográfica', key: 'precision', width: 32 },
    { header: 'Latitud (Ref/Verif)', key: 'lat', width: 14 },
    { header: 'Longitud (Ref/Verif)', key: 'lng', width: 14 },
    { header: 'Distancia (km)', key: 'distancia', width: 14 },
    { header: 'Ámbito de Cobertura', key: 'cobertura', width: 44 },
    { header: 'Operaciones Autorizadas', key: 'operaciones', width: 38 },
    { header: 'Peligrosos (Lista A)', key: 'peligrosos', width: 16 },
    { header: 'No Peligrosos (Lista B)', key: 'noPeligrosos', width: 18 },
    { header: 'Clasificación Lista A/B', key: 'listaAB', width: 28 },
    { header: 'Residuos Sectoriales', key: 'sectoriales', width: 28 },
    { header: 'Teléfono Público', key: 'telefono', width: 18 },
    { header: 'Correo Electrónico Público', key: 'correo', width: 26 },
    { header: 'Representante Legal', key: 'repLegal', width: 28 },
    { header: 'Responsable Técnico', key: 'respTec', width: 28 },
    { header: 'Fecha Emisión', key: 'fechaEmision', width: 14 },
    { header: 'Anexos / Modif.', key: 'anexos', width: 12 },
    { header: 'Fuente Oficial', key: 'fuente', width: 40 },
    { header: 'Fecha Actualización Fuente', key: 'fechaFuente', width: 20 },
  ];

  styleHeaderRow(wsData);

  for (const { record, coords, distanceKm } of items) {
    wsData.addRow({
      codigo: record.codigoRegistro,
      razonSocial: record.razonSocial,
      ruc: record.ruc,
      estado: record.estadoDetalle,
      fines: record.fines || 'No consignado',
      domicilioLegal: record.domicilioLegal || 'No consignado',
      domDep: record.domicilioDepartamento || '',
      domProv: record.domicilioProvincia || '',
      domDist: record.domicilioDistrito || '',
      domUbigeo: record.domicilioUbigeo || '',
      plantaDir: record.plantaDireccion || 'No consignado',
      plaDep: record.plantaDepartamento || '',
      plaProv: record.plantaProvincia || '',
      plaDist: record.plantaDistrito || '',
      plaUbigeo: record.plantaUbigeo || '',
      precision:
        record.geocodePrecision === 'exacta_verificada'
          ? 'Exacta verificada'
          : record.geocodePrecision === 'referencial_distrital'
            ? 'Referencial distrital (UBIGEO INEI)'
            : record.geocodePrecision === 'referencial_provincial'
              ? 'Referencial provincial (INEI)'
              : 'Sin ubicar',
      lat: coords ? coords.lat : '',
      lng: coords ? coords.lng : '',
      distancia: distanceKm != null ? Number(distanceKm.toFixed(2)) : '',
      cobertura: record.ambitoCobertura,
      operaciones: record.operaciones.join('; ') || record.operacionesTexto,
      peligrosos: record.manejaPeligrosos ? 'SÍ' : 'NO',
      noPeligrosos: record.manejaNoPeligrosos ? 'SÍ' : 'NO',
      listaAB: record.listaAnexos,
      sectoriales: record.residuosSectoriales.join('; ') || 'Ninguno consignado',
      telefono: record.telefono || 'No consignado',
      correo: record.correoElectronico || 'No consignado',
      repLegal: record.representanteLegal || 'No consignado',
      respTec: record.responsableTecnico || 'No consignado',
      fechaEmision: record.fechaEmision || '',
      anexos: record.anexosCount,
      fuente: record.fuente,
      fechaFuente: record.fechaActualizacionFuente,
    });
  }

  const wsMeta = wb.addWorksheet('Metadatos y Trazabilidad');
  wsMeta.columns = [
    { header: 'Campo', key: 'campo', width: 34 },
    { header: 'Valor', key: 'valor', width: 82 },
  ];
  styleHeaderRow(wsMeta);

  const metaEntries: Array<[string, string | number]> = [
    ['Aplicación', 'GEO-EORS Perú V1 (EquilibrIA)'],
    ['Fecha de exportación', new Date().toLocaleString('es-PE')],
    ['Registros exportados', items.length],
    [
      'Fuente principal',
      metadata?.fuentePrincipal || 'MINAM — Dirección General de Gestión de Residuos Sólidos',
    ],
    ['Normatividad', metadata?.normatividad || 'Decreto Supremo N° 014-2017-MINAM'],
    ['Fecha de actualización de la fuente', metadata?.fechaActualizacionFuente || 'No consignado'],
    [
      'Base geográfica filtrada',
      filters.locationBasis === 'planta' ? 'Planta de operaciones' : 'Domicilio legal',
    ],
    ['Departamento', filters.departamento || 'Todos'],
    ['Provincia', filters.provincia || 'Todas'],
    ['Distrito', filters.distrito || 'Todos'],
    ['Búsqueda', filters.search || 'Ninguna'],
    ['Tipo de residuos', filters.wasteType],
    ['Operaciones seleccionadas', filters.operaciones.join('; ') || 'Todas'],
    [
      'Filtro de cercanía',
      filters.nearbyCenter
        ? `${filters.nearbyCenter.label} (radio ${filters.nearbyRadiusKm} km)`
        : 'Inactivo',
    ],
    [
      'Nota técnica geoespacial',
      'Las coordenadas marcadas como "Referencial distrital (UBIGEO INEI)" corresponden al centroide distrital INEI y no a una dirección exacta verificada en campo. El domicilio o planta registrada no limita el ámbito nacional de prestación de servicios de la EO-RS.',
    ],
  ];

  for (const [campo, valor] of metaEntries) {
    wsMeta.addRow({ campo, valor });
  }

  const buffer = await wb.xlsx.writeBuffer();
  const dateTag = new Date().toISOString().slice(0, 10);
  triggerBlobDownload(buffer, `GEO-EORS-Peru_${dateTag}_${items.length}reg.xlsx`);
}

export async function downloadAdminImportTemplate(): Promise<void> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Plantilla_EORS');
  const headers = [
    'CODIGO_REGISTRO',
    'ESTADO',
    'RAZON_SOCIAL',
    'RUC',
    'DOMICILIO_LEGAL',
    'PLANTA_OPERACIONES',
    'DEPARTAMENTO',
    'PROVINCIA',
    'DISTRITO',
    'UBIGEO',
    'OPERACIONES_AUTORIZADAS',
    'LISTA_AB',
    'TELEFONO',
    'CORREO_ELECTRONICO',
    'AMBITO_COBERTURA',
    'LATITUD',
    'LONGITUD',
    'COORDENADA_VERIFICADA',
  ];

  ws.columns = headers.map((h) => ({ header: h, key: h, width: 24 }));
  styleHeaderRow(ws);
  ws.addRow({
    CODIGO_REGISTRO: 'EO-RS-0000-26-150101',
    ESTADO: 'ACTIVO',
    RAZON_SOCIAL: 'EJEMPLO FORMATO — REEMPLAZAR CON DATOS OFICIALES MINAM',
    RUC: '20000000000',
    DOMICILIO_LEGAL: 'Dirección legal oficial registrada',
    PLANTA_OPERACIONES: 'Dirección de planta de operaciones registrada',
    DEPARTAMENTO: 'LIMA',
    PROVINCIA: 'LIMA',
    DISTRITO: 'LIMA',
    UBIGEO: '150101',
    OPERACIONES_AUTORIZADAS: 'Recolección y transporte; Valorización',
    LISTA_AB: 'A/B',
    TELEFONO: '',
    CORREO_ELECTRONICO: '',
    AMBITO_COBERTURA: 'Nacional (D.S. N° 014-2017-MINAM)',
    LATITUD: '',
    LONGITUD: '',
    COORDENADA_VERIFICADA: 'NO',
  });

  const buffer = await wb.xlsx.writeBuffer();
  triggerBlobDownload(buffer, 'Plantilla_Importacion_GEO-EORS_Peru.xlsx');
}
