import type { EorsRecord, FilterState } from '../types/eors.ts';

export interface ResolvedCoordinates {
  lat: number;
  lng: number;
  isExactVerified: boolean;
  basisLabel: string;
  ubigeo: string | null;
  departamento: string | null;
  provincia: string | null;
  distrito: string | null;
}

/**
 * Resolves the coordinates to plot for an EO-RS record without ever fabricating exact street coordinates.
 * Priority:
 *  1. Verified exact coordinates (when explicitly verified and saved by admin)
 *  2. Official INEI district/province reference centroid for the chosen basis (planta vs domicilio)
 *  3. Fallback to the alternate location's INEI reference centroid if primary is absent
 */
export function resolveRecordCoords(
  record: EorsRecord,
  basis: 'planta' | 'domicilio'
): ResolvedCoordinates | null {
  if (
    record.geocodePrecision === 'exacta_verificada' &&
    record.verifiedLat != null &&
    record.verifiedLng != null
  ) {
    return {
      lat: record.verifiedLat,
      lng: record.verifiedLng,
      isExactVerified: true,
      basisLabel: 'Coordenada exacta verificada',
      ubigeo: basis === 'planta' ? record.plantaUbigeo || record.domicilioUbigeo : record.domicilioUbigeo || record.plantaUbigeo,
      departamento: basis === 'planta' ? record.plantaDepartamento || record.domicilioDepartamento : record.domicilioDepartamento || record.plantaDepartamento,
      provincia: basis === 'planta' ? record.plantaProvincia || record.domicilioProvincia : record.domicilioProvincia || record.plantaProvincia,
      distrito: basis === 'planta' ? record.plantaDistrito || record.domicilioDistrito : record.domicilioDistrito || record.plantaDistrito,
    };
  }

  if (basis === 'planta') {
    if (record.plantaRefLat != null && record.plantaRefLng != null) {
      return {
        lat: record.plantaRefLat,
        lng: record.plantaRefLng,
        isExactVerified: false,
        basisLabel: 'Referencial distrital INEI (Planta de operaciones)',
        ubigeo: record.plantaUbigeo,
        departamento: record.plantaDepartamento,
        provincia: record.plantaProvincia,
        distrito: record.plantaDistrito,
      };
    }
    if (record.domicilioRefLat != null && record.domicilioRefLng != null) {
      return {
        lat: record.domicilioRefLat,
        lng: record.domicilioRefLng,
        isExactVerified: false,
        basisLabel: 'Referencial distrital INEI (Domicilio legal)',
        ubigeo: record.domicilioUbigeo,
        departamento: record.domicilioDepartamento,
        provincia: record.domicilioProvincia,
        distrito: record.domicilioDistrito,
      };
    }
  } else {
    if (record.domicilioRefLat != null && record.domicilioRefLng != null) {
      return {
        lat: record.domicilioRefLat,
        lng: record.domicilioRefLng,
        isExactVerified: false,
        basisLabel: 'Referencial distrital INEI (Domicilio legal)',
        ubigeo: record.domicilioUbigeo,
        departamento: record.domicilioDepartamento,
        provincia: record.domicilioProvincia,
        distrito: record.domicilioDistrito,
      };
    }
    if (record.plantaRefLat != null && record.plantaRefLng != null) {
      return {
        lat: record.plantaRefLat,
        lng: record.plantaRefLng,
        isExactVerified: false,
        basisLabel: 'Referencial distrital INEI (Planta de operaciones)',
        ubigeo: record.plantaUbigeo,
        departamento: record.plantaDepartamento,
        provincia: record.plantaProvincia,
        distrito: record.plantaDistrito,
      };
    }
  }

  return null;
}

export function haversineDistanceKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function normalizeSearch(str: string | null | undefined): string {
  if (!str) return '';
  return str
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export interface FilteredEorsItem {
  record: EorsRecord;
  coords: ResolvedCoordinates | null;
  distanceKm: number | null;
}

export function applyEorsFilters(
  records: EorsRecord[],
  filters: FilterState
): FilteredEorsItem[] {
  const q = normalizeSearch(filters.search);
  const depFilter = normalizeSearch(filters.departamento);
  const provFilter = normalizeSearch(filters.provincia);
  const distFilter = normalizeSearch(filters.distrito);

  const results: FilteredEorsItem[] = [];

  for (const record of records) {
    // 1. Text search: Razón social, RUC, Código de registro
    if (q) {
      const hay =
        normalizeSearch(record.razonSocial).includes(q) ||
        record.ruc.toLowerCase().includes(q) ||
        normalizeSearch(record.codigoRegistro).includes(q) ||
        normalizeSearch(record.plantaDistrito).includes(q) ||
        normalizeSearch(record.domicilioDistrito).includes(q);
      if (!hay) continue;
    }

    // 2. Dependent Geographic filters (based on selected locationBasis)
    const dep =
      filters.locationBasis === 'planta'
        ? record.plantaDepartamento || record.domicilioDepartamento
        : record.domicilioDepartamento || record.plantaDepartamento;
    const prov =
      filters.locationBasis === 'planta'
        ? record.plantaProvincia || record.domicilioProvincia
        : record.domicilioProvincia || record.plantaProvincia;
    const dist =
      filters.locationBasis === 'planta'
        ? record.plantaDistrito || record.domicilioDistrito
        : record.domicilioDistrito || record.plantaDistrito;

    if (depFilter && normalizeSearch(dep) !== depFilter) continue;
    if (provFilter && normalizeSearch(prov) !== provFilter) continue;
    if (distFilter && normalizeSearch(dist) !== distFilter) continue;

    // 3. Status filter
    if (filters.estado !== 'all' && record.estado !== filters.estado) continue;

    // 4. Waste type filter (Lista A / Peligrosos vs Lista B / No Peligrosos)
    if (filters.wasteType === 'peligrosos' && !record.manejaPeligrosos) continue;
    if (filters.wasteType === 'no_peligrosos' && !record.manejaNoPeligrosos) continue;
    if (
      filters.wasteType === 'ambos' &&
      !(record.manejaPeligrosos && record.manejaNoPeligrosos)
    ) {
      continue;
    }

    // 5. Sectoral waste filter
    if (
      filters.sectoralWaste &&
      !record.residuosSectoriales.includes(filters.sectoralWaste)
    ) {
      continue;
    }

    // 6. Authorized operations filter (must match ALL selected operations)
    if (filters.operaciones.length > 0) {
      const hasAll = filters.operaciones.every((op) => record.operaciones.includes(op));
      if (!hasAll) continue;
    }

    // 7. Geocode precision filter
    if (
      filters.precisionFilter === 'exacta_verificada' &&
      record.geocodePrecision !== 'exacta_verificada'
    ) {
      continue;
    }
    if (
      filters.precisionFilter === 'referencial' &&
      record.geocodePrecision === 'exacta_verificada'
    ) {
      continue;
    }

    // 8. Proximity radius filter
    const coords = resolveRecordCoords(record, filters.locationBasis);
    let distanceKm: number | null = null;
    if (filters.nearbyCenter) {
      if (!coords) continue;
      distanceKm = haversineDistanceKm(
        filters.nearbyCenter.lat,
        filters.nearbyCenter.lng,
        coords.lat,
        coords.lng
      );
      if (distanceKm > filters.nearbyRadiusKm) continue;
    }

    results.push({ record, coords, distanceKm });
  }

  // Sort by distance ascending when nearby search is active
  if (filters.nearbyCenter) {
    results.sort((a, b) => (a.distanceKm ?? Infinity) - (b.distanceKm ?? Infinity));
  }

  return results;
}
