import crypto from 'node:crypto';
import type {Request, Response} from 'express';
import type {AppLanguage, UserProfile} from '../src/shared/types.ts';
import {serverConfig} from './config.ts';
import {getDb} from './db.ts';
import {DEMO_STUDENT_USER_ID, ensureDemoSeeded, isDemoRequest} from './demoSeed.ts';

const USER_COOKIE_NAME = 'qamqor_uid';
const USER_TOKEN_TTL_MS = 180 * 24 * 60 * 60 * 1000;

interface UserTokenPayload {
  uid: string;
  demo?: boolean;
  exp: number;
}

interface UserRow {
  id: string;
  display_name: string;
  anonymous_mode: number;
  preferred_language: AppLanguage;
  created_at: string;
}

function mapUserRow(row: UserRow): UserProfile {
  return {
    id: row.id,
    display_name: row.display_name,
    anonymous_mode: Boolean(row.anonymous_mode),
    preferred_language: row.preferred_language === 'en' ? 'en' : 'ru',
    created_at: row.created_at,
  };
}

export function signUserToken(userId: string, isDemo = false): string {
  const payload: UserTokenPayload = {
    uid: userId,
    ...(isDemo ? {demo: true} : {}),
    exp: Date.now() + USER_TOKEN_TTL_MS,
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const signature = crypto
    .createHmac('sha256', serverConfig.adminSessionSecret)
    .update(`user:${encoded}`)
    .digest('base64url');
  return `${encoded}.${signature}`;
}

export function verifyUserToken(token: string, expectedDemo = false): string | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, providedSig] = parts;
  if (!encoded || !providedSig) return null;

  const expectedSig = crypto
    .createHmac('sha256', serverConfig.adminSessionSecret)
    .update(`user:${encoded}`)
    .digest('base64url');

  const sigA = Buffer.from(providedSig, 'utf8');
  const sigB = Buffer.from(expectedSig, 'utf8');
  if (sigA.length !== sigB.length || !crypto.timingSafeEqual(sigA, sigB)) {
    return null;
  }

  try {
    const parsed = JSON.parse(
      Buffer.from(encoded, 'base64url').toString('utf8'),
    ) as UserTokenPayload;
    if (!parsed || typeof parsed.uid !== 'string' || typeof parsed.exp !== 'number') {
      return null;
    }
    if (parsed.exp < Date.now()) {
      return null;
    }
    if (Boolean(parsed.demo) !== expectedDemo) {
      return null;
    }
    return parsed.uid;
  } catch {
    return null;
  }
}

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  if (!cookieHeader) return {};
  const result: Record<string, string> = {};
  for (const part of cookieHeader.split(';')) {
    const eqIndex = part.indexOf('=');
    if (eqIndex <= 0) continue;
    const key = part.slice(0, eqIndex).trim();
    const val = part.slice(eqIndex + 1).trim();
    if (key) {
      result[key] = decodeURIComponent(val);
    }
  }
  return result;
}

export function isSameOriginOrCustomHeader(req: Request): boolean {
  if (req.headers['x-requested-with'] === 'QAMQOR') {
    return true;
  }
  const origin = req.headers.origin;
  if (!origin) {
    // Allow non-browser / direct API calls without Origin header (e.g. server tests)
    return true;
  }
  const forwardedHost = req.headers['x-forwarded-host'];
  const host =
    (typeof forwardedHost === 'string' ? forwardedHost.split(',')[0]?.trim() : undefined) ||
    req.headers.host;
  if (!host) {
    return false;
  }
  try {
    const parsedOrigin = new URL(origin);
    return parsedOrigin.host === host;
  } catch {
    return false;
  }
}

function setUserSessionCookie(req: Request, res: Response, userId: string): void {
  const token = signUserToken(userId);
  const isHttps =
    req.secure ||
    req.headers['x-forwarded-proto'] === 'https' ||
    serverConfig.nodeEnv === 'production';
  const maxAgeSec = Math.floor(USER_TOKEN_TTL_MS / 1000);

  const attrs = [
    `${USER_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    `Max-Age=${maxAgeSec}`,
    'HttpOnly',
  ];

  if (isHttps) {
    attrs.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    attrs.push('SameSite=Lax');
  }

  res.setHeader('Set-Cookie', attrs.join('; '));
}

export function readExistingUserIdFromRequest(
  req: Request,
  isDemoScope = isDemoRequest(req),
): string | null {
  const headerToken = req.headers['x-qamqor-user-token'];
  if (typeof headerToken === 'string' && headerToken.trim()) {
    const uid = verifyUserToken(headerToken.trim(), isDemoScope);
    if (uid) return uid;
  }

  if (!isDemoScope) {
    const cookies = parseCookies(req.headers.cookie);
    const cookieToken = cookies[USER_COOKIE_NAME];
    if (cookieToken) {
      const uid = verifyUserToken(cookieToken, false);
      if (uid) return uid;
    }
  }

  return null;
}

export function getDemoUserSession(): {
  user: UserProfile;
  userToken: string;
} {
  const db = getDb();
  ensureDemoSeeded(db);

  const row = db
    .prepare(
      `SELECT id, display_name, anonymous_mode, preferred_language, created_at
       FROM users WHERE id = ? AND is_demo = 1`,
    )
    .get(DEMO_STUDENT_USER_ID) as unknown as UserRow | undefined;

  if (row) {
    return {
      user: mapUserRow(row),
      userToken: signUserToken(row.id, true),
    };
  }

  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO users (id, display_name, anonymous_mode, preferred_language, is_demo, created_at)
     VALUES (?, ?, 1, 'ru', 1, ?)`,
  ).run(DEMO_STUDENT_USER_ID, 'Студент #DEMO', now);

  return {
    user: {
      id: DEMO_STUDENT_USER_ID,
      display_name: 'Студент #DEMO',
      anonymous_mode: true,
      preferred_language: 'ru',
      created_at: now,
    },
    userToken: signUserToken(DEMO_STUDENT_USER_ID, true),
  };
}

export function getOrCreateUserSession(req: Request, res: Response): {
  user: UserProfile;
  userToken: string;
} {
  const db = getDb();
  const isDemoScope = isDemoRequest(req);
  const demoInt = isDemoScope ? 1 : 0;

  if (isDemoScope) {
    ensureDemoSeeded(db);
  }

  const existingId = readExistingUserIdFromRequest(req, isDemoScope);

  if (existingId) {
    const row = db
      .prepare(
        `SELECT id, display_name, anonymous_mode, preferred_language, created_at
         FROM users WHERE id = ? AND is_demo = ?`,
      )
      .get(existingId, demoInt) as unknown as UserRow | undefined;

    if (row) {
      return {
        user: mapUserRow(row),
        userToken: signUserToken(row.id, isDemoScope),
      };
    }
  }

  if (isDemoScope) {
    return getDemoUserSession();
  }

  const id = crypto.randomUUID();
  const shortTag = id.slice(0, 4).toUpperCase();
  const displayName = `Студент #${shortTag}`;
  const now = new Date().toISOString();

  db.prepare(
    `INSERT INTO users (id, display_name, anonymous_mode, preferred_language, is_demo, created_at)
     VALUES (?, ?, 1, 'ru', 0, ?)`,
  ).run(id, displayName, now);

  setUserSessionCookie(req, res, id);

  return {
    user: {
      id,
      display_name: displayName,
      anonymous_mode: true,
      preferred_language: 'ru',
      created_at: now,
    },
    userToken: signUserToken(id, false),
  };
}

export function resolveOptionalUserId(req: Request, res: Response): string | null {
  const isDemoScope = isDemoRequest(req);
  const existingId = readExistingUserIdFromRequest(req, isDemoScope);
  if (existingId) {
    const db = getDb();
    const row = db
      .prepare('SELECT id FROM users WHERE id = ? AND is_demo = ?')
      .get(existingId, isDemoScope ? 1 : 0) as {id: string} | undefined;
    if (row) {
      return row.id;
    }
  }
  const created = getOrCreateUserSession(req, res);
  return created.user.id;
}
