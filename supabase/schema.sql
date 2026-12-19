-- GEO-EORS Perú — Esquema PostgreSQL / Supabase
-- Relaciona las Empresas Operadoras de Residuos Sólidos (EO-RS) del MINAM con códigos UBIGEO INEI.

CREATE TABLE IF NOT EXISTS ubigeo_peru (
  ubigeo CHAR(6) PRIMARY KEY,
  departamento_code CHAR(2) NOT NULL,
  provincia_code CHAR(4) NOT NULL,
  departamento TEXT NOT NULL,
  provincia TEXT NOT NULL,
  distrito TEXT NOT NULL,
  ref_lat DOUBLE PRECISION,
  ref_lng DOUBLE PRECISION
);

CREATE INDEX IF NOT EXISTS idx_ubigeo_dep_prov_dist
  ON ubigeo_peru (departamento, provincia, distrito);

CREATE TABLE IF NOT EXISTS eors_registros (
  id TEXT PRIMARY KEY,
  numero_orden INTEGER,
  codigo_registro TEXT NOT NULL,
  estado TEXT NOT NULL CHECK (estado IN ('ACTIVO', 'INACTIVO', 'NULIDAD', 'NO_CONSIGNADO')),
  estado_detalle TEXT NOT NULL,
  fines TEXT,
  razon_social TEXT NOT NULL,
  ruc VARCHAR(15) NOT NULL,
  representante_legal TEXT,
  responsable_tecnico TEXT,

  -- Domicilio legal registrado
  domicilio_legal TEXT,
  domicilio_distrito TEXT,
  domicilio_provincia TEXT,
  domicilio_departamento TEXT,
  domicilio_ubigeo CHAR(6) REFERENCES ubigeo_peru(ubigeo),
  domicilio_ref_lat DOUBLE PRECISION,
  domicilio_ref_lng DOUBLE PRECISION,

  -- Planta de operaciones / infraestructura
  planta_direccion TEXT,
  planta_distrito TEXT,
  planta_provincia TEXT,
  planta_departamento TEXT,
  planta_ubigeo CHAR(6) REFERENCES ubigeo_peru(ubigeo),
  planta_ref_lat DOUBLE PRECISION,
  planta_ref_lng DOUBLE PRECISION,

  -- Georreferenciación transparente (coordenadas exactas solo tras verificación)
  geocode_precision TEXT NOT NULL CHECK (
    geocode_precision IN ('exacta_verificada', 'referencial_distrital', 'referencial_provincial', 'sin_ubicar')
  ),
  verified_lat DOUBLE PRECISION,
  verified_lng DOUBLE PRECISION,
  geocode_source TEXT NOT NULL,
  geocode_verified_at TIMESTAMPTZ,

  -- Ámbito de cobertura (diferenciado del domicilio/planta)
  ambito_cobertura TEXT NOT NULL,
  cobertura_departamentos JSONB NOT NULL DEFAULT '[]'::jsonb,

  -- Operaciones y tipos de residuos
  operaciones JSONB NOT NULL DEFAULT '[]'::jsonb,
  operaciones_texto TEXT NOT NULL,
  maneja_peligrosos BOOLEAN NOT NULL DEFAULT FALSE,
  maneja_no_peligrosos BOOLEAN NOT NULL DEFAULT FALSE,
  lista_anexos TEXT NOT NULL,
  residuos_sectoriales JSONB NOT NULL DEFAULT '[]'::jsonb,

  -- Contacto público (solo cuando figura en fuente verificada)
  telefono TEXT,
  correo_electronico TEXT,

  -- Trazabilidad oficial
  expediente TEXT,
  fecha_emision TEXT,
  anexos_count INTEGER NOT NULL DEFAULT 0,
  anexos_resumen JSONB NOT NULL DEFAULT '[]'::jsonb,
  fuente TEXT NOT NULL,
  fecha_actualizacion_fuente DATE NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_eors_ruc ON eors_registros (ruc);
CREATE INDEX IF NOT EXISTS idx_eors_codigo ON eors_registros (codigo_registro);
CREATE INDEX IF NOT EXISTS idx_eors_planta_ubigeo ON eors_registros (planta_ubigeo);
CREATE INDEX IF NOT EXISTS idx_eors_domicilio_ubigeo ON eors_registros (domicilio_ubigeo);
CREATE INDEX IF NOT EXISTS idx_eors_estado ON eors_registros (estado);

CREATE TABLE IF NOT EXISTS eors_import_logs (
  id TEXT PRIMARY KEY,
  imported_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  source_label TEXT NOT NULL,
  file_name TEXT,
  total_processed INTEGER NOT NULL,
  inserted_count INTEGER NOT NULL,
  updated_count INTEGER NOT NULL,
  skipped_count INTEGER NOT NULL,
  matched_ubigeo_count INTEGER NOT NULL,
  warnings JSONB NOT NULL DEFAULT '[]'::jsonb,
  source_date DATE NOT NULL
);
