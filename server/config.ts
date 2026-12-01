import 'dotenv/config';
import crypto from 'node:crypto';
import path from 'node:path';

function parseBoundedNumber(
  raw: string | undefined,
  fallback: number,
  min: number,
  max: number,
): number {
  if (!raw || raw.trim() === '' || raw.trim() === '1') {
    return fallback;
  }
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed < min || parsed > max) {
    return fallback;
  }
  return parsed;
}

function parseSafeText(raw: string | undefined, fallback: string, minLength = 2): string {
  const trimmed = raw?.trim();
  if (!trimmed || trimmed.length < minLength) {
    return fallback;
  }
  return trimmed;
}

function parseSafeTileUrl(raw: string | undefined, fallback: string): string {
  const trimmed = raw?.trim();
  if (
    !trimmed ||
    (!trimmed.startsWith('https://') && !trimmed.startsWith('http://')) ||
    !trimmed.includes('{z}') ||
    !trimmed.includes('{x}') ||
    !trimmed.includes('{y}')
  ) {
    return fallback;
  }
  return trimmed;
}

function resolveSafePath(raw: string | undefined, fallbackRelative: string): string {
  const trimmed = raw?.trim();
  const candidate = !trimmed || trimmed === '1' ? fallbackRelative : trimmed;
  return path.resolve(process.cwd(), candidate);
}

const sessionSecretFromEnv = process.env.ADMIN_SESSION_SECRET?.trim();

export const serverConfig = {
  // AI Studio dev preview proxy expects port 3000
  port: 3000,
  get nodeEnv(): string {
    return process.env.NODE_ENV ?? 'development';
  },
  get demoModeEnabled(): boolean {
    if (process.env.ENABLE_DEMO_MODE === 'true') {
      return true;
    }
    if (process.env.ENABLE_DEMO_MODE === 'false') {
      return false;
    }
    return (process.env.NODE_ENV ?? 'development') !== 'production';
  },
  databasePath: resolveSafePath(process.env.DATABASE_PATH, './data/qamqor.db'),
  uploadDir: resolveSafePath(process.env.UPLOAD_DIR, './uploads'),
  maxUploadMb: parseBoundedNumber(process.env.MAX_UPLOAD_MB, 5, 1, 20),
  adminPasscode:
    process.env.ADMIN_PASSCODE && process.env.ADMIN_PASSCODE.trim() !== '1'
      ? process.env.ADMIN_PASSCODE.trim()
      : '',
  adminSessionSecret:
    sessionSecretFromEnv && sessionSecretFromEnv.length >= 16
      ? sessionSecretFromEnv
      : crypto.randomBytes(32).toString('hex'),
  geminiApiKey:
    process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim() !== 'MY_GEMINI_API_KEY'
      ? process.env.GEMINI_API_KEY.trim()
      : '',
  campus: {
    campusName: parseSafeText(process.env.CAMPUS_NAME, 'SDU University Campus', 2),
    centerLat: parseBoundedNumber(process.env.CAMPUS_CENTER_LAT, 43.2078, -90, 90),
    centerLng: parseBoundedNumber(process.env.CAMPUS_CENTER_LNG, 76.6698, -180, 180),
    defaultZoom: parseBoundedNumber(process.env.CAMPUS_DEFAULT_ZOOM, 16, 10, 20),
    radiusMeters: parseBoundedNumber(process.env.CAMPUS_RADIUS_METERS, 1500, 100, 10000),
    tileUrl: parseSafeTileUrl(
      process.env.OSM_TILE_URL,
      'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    ),
  },
};
