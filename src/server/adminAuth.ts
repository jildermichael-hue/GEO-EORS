import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type { NextFunction, Request, Response } from 'express';

interface AdminCredentialFile {
  salt: string;
  hash: string;
  claimedAt: string;
}

const IS_VERCEL = process.env.VERCEL === '1';
const AUTH_FILE = IS_VERCEL
  ? path.join('/tmp', 'geo-eors-admin-auth.json')
  : path.resolve(process.cwd(), 'data', 'admin-auth.json');
const SESSION_TTL_MS = 8 * 60 * 60 * 1000;

// Fallback ephemeral secret when neither SESSION_SECRET, ADMIN_PASSCODE, nor claimed hash exists yet
const EPHEMERAL_SECRET = crypto.randomBytes(32).toString('hex');
const revokedTokens = new Set<string>();

function hashPassword(password: string, saltHex: string): string {
  const derived = crypto.scryptSync(password, Buffer.from(saltHex, 'hex'), 64);
  return derived.toString('hex');
}

function timingSafeStringEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function readClaimedCred(): AdminCredentialFile | null {
  try {
    if (!fs.existsSync(AUTH_FILE)) return null;
    const parsed = JSON.parse(fs.readFileSync(AUTH_FILE, 'utf8')) as Partial<AdminCredentialFile>;
    if (typeof parsed.salt === 'string' && typeof parsed.hash === 'string') {
      return parsed as AdminCredentialFile;
    }
    return null;
  } catch {
    return null;
  }
}

function getSigningSecret(): string {
  const explicit = process.env.SESSION_SECRET?.trim();
  if (explicit) return explicit;
  const envPass = process.env.ADMIN_PASSCODE?.trim();
  if (envPass) {
    return crypto.createHash('sha256').update(`geo-eors-session:${envPass}`).digest('hex');
  }
  const claimed = readClaimedCred();
  if (claimed) {
    return crypto.createHash('sha256').update(`geo-eors-session:${claimed.hash}`).digest('hex');
  }
  return EPHEMERAL_SECRET;
}

export function getAdminAuthMode(): 'env_configured' | 'claimed' | 'claim_required' {
  const envPass = process.env.ADMIN_PASSCODE?.trim();
  if (envPass && envPass.length > 0) {
    return 'env_configured';
  }
  return readClaimedCred() ? 'claimed' : 'claim_required';
}

export function claimAdminPasscode(
  passcode: string
): { ok: true; token: string } | { ok: false; error: string } {
  if (getAdminAuthMode() !== 'claim_required') {
    return { ok: false, error: 'El acceso de administrador ya fue configurado.' };
  }
  const trimmed = passcode.trim();
  if (trimmed.length < 8 || trimmed.length > 128) {
    return { ok: false, error: 'La clave debe tener entre 8 y 128 caracteres.' };
  }

  const salt = crypto.randomBytes(16).toString('hex');
  const hash = hashPassword(trimmed, salt);
  const payload: AdminCredentialFile = {
    salt,
    hash,
    claimedAt: new Date().toISOString(),
  };

  fs.mkdirSync(path.dirname(AUTH_FILE), { recursive: true });
  fs.writeFileSync(AUTH_FILE, JSON.stringify(payload, null, 2), { mode: 0o600 });

  const token = issueSessionToken();
  return { ok: true, token };
}

export function verifyAdminPasscode(passcode: string): boolean {
  const envPass = process.env.ADMIN_PASSCODE?.trim();
  if (envPass && envPass.length > 0) {
    return timingSafeStringEqual(passcode, envPass);
  }
  const claimed = readClaimedCred();
  if (!claimed) return false;
  const candidateHash = hashPassword(passcode, claimed.salt);
  return timingSafeStringEqual(candidateHash, claimed.hash);
}

/**
 * Issues a stateless HMAC-SHA256 signed Bearer token so authentication works
 * reliably across both local Node servers and Vercel Serverless Functions.
 */
export function issueSessionToken(): string {
  const now = Date.now();
  const payloadObj = {
    iat: now,
    exp: now + SESSION_TTL_MS,
    jti: crypto.randomBytes(12).toString('hex'),
  };
  const payloadB64 = Buffer.from(JSON.stringify(payloadObj)).toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSigningSecret())
    .update(payloadB64)
    .digest('base64url');
  return `${payloadB64}.${sig}`;
}

export function revokeSessionToken(token: string): void {
  revokedTokens.add(token);
}

export function validateSessionToken(token: string | undefined): boolean {
  if (!token || revokedTokens.has(token)) return false;
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const [payloadB64, sig] = parts;
  if (!payloadB64 || !sig) return false;

  const expectedSig = crypto
    .createHmac('sha256', getSigningSecret())
    .update(payloadB64)
    .digest('base64url');

  if (!timingSafeStringEqual(sig, expectedSig)) return false;

  try {
    const parsed = JSON.parse(
      Buffer.from(payloadB64, 'base64url').toString('utf8')
    ) as { exp?: number };
    return typeof parsed.exp === 'number' && parsed.exp > Date.now();
  } catch {
    return false;
  }
}

export function extractBearerToken(req: Request): string | undefined {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return undefined;
  return header.slice('Bearer '.length).trim();
}

export function requireAdminAuth(req: Request, res: Response, next: NextFunction): void {
  const token = extractBearerToken(req);
  if (!validateSessionToken(token)) {
    res.status(401).json({ error: 'Se requiere autenticación de administrador.' });
    return;
  }
  next();
}
