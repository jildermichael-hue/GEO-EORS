import type { UbigeoEntry } from '../types/eors.ts';

export function normalizeGeoText(value: string | null | undefined): string {
  if (!value) return '';
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const DEPARTMENT_ALIASES: Record<string, string> = {
  'PROVINCIA CONSTITUCIONAL DEL CALLAO': 'CALLAO',
  'PROV CONST DEL CALLAO': 'CALLAO',
  'CALLAO': 'CALLAO',
  'LIMA METROPOLITANA': 'LIMA',
  'LIMA REGION': 'LIMA',
  'LIMA PROVINCIA': 'LIMA',
  'MADRE DE DIOS': 'MADRE DE DIOS',
  'LA LIBERTAD': 'LA LIBERTAD',
  'SAN MARTIN': 'SAN MARTIN',
};

export function canonicalizeDepartment(raw: string | null | undefined): string {
  const norm = normalizeGeoText(raw);
  if (!norm) return '';
  return DEPARTMENT_ALIASES[norm] || norm;
}

export class UbigeoIndex {
  private readonly entries: UbigeoEntry[];
  private readonly byCode = new Map<string, UbigeoEntry>();
  private readonly byFullKey = new Map<string, UbigeoEntry>();
  private readonly byProvDist = new Map<string, UbigeoEntry>();
  private readonly byDepDist = new Map<string, UbigeoEntry>();
  private readonly byProvCentroid = new Map<string, { lat: number; lng: number; ubigeoPrefix: string; departamento: string; provincia: string }>();

  constructor(entries: UbigeoEntry[]) {
    this.entries = entries;
    const provAccum = new Map<string, { latSum: number; lngSum: number; count: number; prefix: string; dep: string; prov: string }>();

    for (const entry of entries) {
      this.byCode.set(entry.ubigeo, entry);
      const dep = canonicalizeDepartment(entry.departamento);
      const prov = normalizeGeoText(entry.provincia);
      const dist = normalizeGeoText(entry.distrito);

      this.byFullKey.set(`${dep}|${prov}|${dist}`, entry);
      if (!this.byProvDist.has(`${prov}|${dist}`)) {
        this.byProvDist.set(`${prov}|${dist}`, entry);
      }
      if (!this.byDepDist.has(`${dep}|${dist}`)) {
        this.byDepDist.set(`${dep}|${dist}`, entry);
      }

      if (entry.lat != null && entry.lng != null) {
        const pk = `${dep}|${prov}`;
        const acc = provAccum.get(pk) || {
          latSum: 0,
          lngSum: 0,
          count: 0,
          prefix: entry.provinciaCode,
          dep: entry.departamento,
          prov: entry.provincia,
        };
        acc.latSum += entry.lat;
        acc.lngSum += entry.lng;
        acc.count += 1;
        provAccum.set(pk, acc);
      }
    }

    for (const [pk, acc] of provAccum.entries()) {
      this.byProvCentroid.set(pk, {
        lat: Number((acc.latSum / acc.count).toFixed(6)),
        lng: Number((acc.lngSum / acc.count).toFixed(6)),
        ubigeoPrefix: acc.prefix,
        departamento: acc.dep,
        provincia: acc.prov,
      });
    }
  }

  getAll(): UbigeoEntry[] {
    return this.entries;
  }

  getByCode(code: string | null | undefined): UbigeoEntry | null {
    if (!code) return null;
    const cleaned = code.replace(/\D/g, '').padStart(6, '0');
    return this.byCode.get(cleaned) || null;
  }

  resolveLocation(params: {
    ubigeoHint?: string | null;
    departamento?: string | null;
    provincia?: string | null;
    distrito?: string | null;
  }): {
    entry: UbigeoEntry | null;
    level: 'distrito' | 'provincia' | 'none';
    lat: number | null;
    lng: number | null;
    ubigeo: string | null;
    departamento: string | null;
    provincia: string | null;
    distrito: string | null;
  } {
    // 1. Try explicit 6-digit UBIGEO code (e.g., extracted from EO-RS-XXXX-YY-UBIGEO)
    if (params.ubigeoHint) {
      const byCode = this.getByCode(params.ubigeoHint);
      if (byCode) {
        return {
          entry: byCode,
          level: 'distrito',
          lat: byCode.lat,
          lng: byCode.lng,
          ubigeo: byCode.ubigeo,
          departamento: byCode.departamento,
          provincia: byCode.provincia,
          distrito: byCode.distrito,
        };
      }
    }

    const dep = canonicalizeDepartment(params.departamento);
    const prov = normalizeGeoText(params.provincia);
    const dist = normalizeGeoText(params.distrito);

    // 2. Exact Departamento + Provincia + Distrito match
    if (dep && prov && dist) {
      const hit = this.byFullKey.get(`${dep}|${prov}|${dist}`);
      if (hit) {
        return {
          entry: hit,
          level: 'distrito',
          lat: hit.lat,
          lng: hit.lng,
          ubigeo: hit.ubigeo,
          departamento: hit.departamento,
          provincia: hit.provincia,
          distrito: hit.distrito,
        };
      }
    }

    // 3. Departamento + Distrito match (handles province spelling differences or Callao)
    if (dep && dist) {
      const hit = this.byDepDist.get(`${dep}|${dist}`);
      if (hit) {
        return {
          entry: hit,
          level: 'distrito',
          lat: hit.lat,
          lng: hit.lng,
          ubigeo: hit.ubigeo,
          departamento: hit.departamento,
          provincia: hit.provincia,
          distrito: hit.distrito,
        };
      }
    }

    // 4. Provincia + Distrito match
    if (prov && dist) {
      const hit = this.byProvDist.get(`${prov}|${dist}`);
      if (hit) {
        return {
          entry: hit,
          level: 'distrito',
          lat: hit.lat,
          lng: hit.lng,
          ubigeo: hit.ubigeo,
          departamento: hit.departamento,
          provincia: hit.provincia,
          distrito: hit.distrito,
        };
      }
    }

    // 5. Fallback to Province centroid if district name didn't match
    if (dep && prov) {
      const provHit = this.byProvCentroid.get(`${dep}|${prov}`);
      if (provHit) {
        return {
          entry: null,
          level: 'provincia',
          lat: provHit.lat,
          lng: provHit.lng,
          ubigeo: null,
          departamento: provHit.departamento,
          provincia: provHit.provincia,
          distrito: params.distrito?.trim() || null,
        };
      }
    }

    return {
      entry: null,
      level: 'none',
      lat: null,
      lng: null,
      ubigeo: null,
      departamento: dep || null,
      provincia: prov || null,
      distrito: dist || null,
    };
  }
}
