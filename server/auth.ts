import crypto from 'node:crypto';
import type {NextFunction, Request, Response} from 'express';
import type {
  AdminAuthResponse,
  AdminAuthStatus,
  StaffMember,
  StaffRole,
} from '../src/shared/types.ts';
import {serverConfig} from './config.ts';
import {getDb, runInTransaction} from './db.ts';
import {sanitizePlainText} from './validation.ts';

const TOKEN_TTL_MS = 12 * 60 * 60 * 1000;

interface TokenPayload {
  sub: string;
  login: string;
  role: StaffRole;
  demo?: boolean;
  exp: number;
}

export interface AuthenticatedAdminRequest extends Request {
  admin?: {
    id: string;
    login: string;
    role: StaffRole;
    isDemo?: boolean;
  };
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) {
    return false;
  }
  const [salt, expectedHex] = parts;
  if (!salt || !expectedHex) {
    return false;
  }
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  const actualBuf = crypto.scryptSync(password, salt, 64);
  if (expectedBuf.length !== actualBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(expectedBuf, actualBuf);
}

function timingSafeCompareStrings(a: string, b: string): boolean {
  const hashA = crypto.createHash('sha256').update(a).digest();
  const hashB = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

export function createAdminToken(admin: {
  id: string;
  login: string;
  role: StaffRole;
  demo?: boolean;
}): string {
  const payload: TokenPayload = {
    sub: admin.id,
    login: admin.login,
    role: admin.role,
    ...(admin.demo ? {demo: true} : {}),
    exp: Date.now() + TOKEN_TTL_MS,
  };
  const encodedPayload = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const signature = crypto
    .createHmac('sha256', serverConfig.adminSessionSecret)
    .update(encodedPayload)
    .digest('base64url');
  return `${encodedPayload}.${signature}`;
}

export function createDemoAdminToken(): AdminAuthResponse {
  const admin = {id: 'demo-admin', login: 'demo_admin', role: 'admin' as const};
  return {
    token: createAdminToken({...admin, demo: true}),
    admin,
  };
}

export function verifyAdminToken(token: string): TokenPayload | null {
  const segments = token.split('.');
  if (segments.length !== 2) {
    return null;
  }
  const [encodedPayload, providedSig] = segments;
  if (!encodedPayload || !providedSig) {
    return null;
  }

  const expectedSig = crypto
    .createHmac('sha256', serverConfig.adminSessionSecret)
    .update(encodedPayload)
    .digest('base64url');

  const sigA = Buffer.from(providedSig, 'utf8');
  const sigB = Buffer.from(expectedSig, 'utf8');
  if (sigA.length !== sigB.length || !crypto.timingSafeEqual(sigA, sigB)) {
    return null;
  }

  try {
    const parsed = JSON.parse(
      Buffer.from(encodedPayload, 'base64url').toString('utf8'),
    ) as TokenPayload;
    if (
      !parsed ||
      typeof parsed.sub !== 'string' ||
      typeof parsed.login !== 'string' ||
      (parsed.role !== 'admin' && parsed.role !== 'moderator') ||
      typeof parsed.exp !== 'number' ||
      parsed.exp < Date.now()
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function getAuthStatus(): AdminAuthStatus {
  const db = getDb();
  const row = db.prepare('SELECT COUNT(*) AS count FROM admins').get() as {count: number};
  const envPasscodeActive = Boolean(serverConfig.adminPasscode);
  return {
    initialized: envPasscodeActive || row.count > 0,
    envPasscodeActive,
  };
}

export function bootstrapFirstAdmin(
  rawLogin: unknown,
  rawPassword: unknown,
): {data?: AdminAuthResponse; error?: string; statusCode?: number} {
  if (serverConfig.adminPasscode) {
    return {
      error: 'Настройка заблокирована: пароль администратора задан через переменную окружения.',
      statusCode: 403,
    };
  }

  const login = sanitizePlainText(rawLogin);
  const password = typeof rawPassword === 'string' ? rawPassword : '';

  if (login.length < 3 || login.length > 50 || !/^[a-zA-Z0-9._@-]+$/.test(login)) {
    return {
      error: 'Логин должен содержать 3–50 допустимых символов (латиница, цифры, . _ @ -).',
      statusCode: 400,
    };
  }
  if (password.length < 8 || password.length > 128) {
    return {
      error: 'Пароль должен содержать от 8 до 128 символов.',
      statusCode: 400,
    };
  }

  const db = getDb();
  const passwordHash = hashPassword(password);
  const id = crypto.randomUUID();
  const createdAt = new Date().toISOString();

  const inserted = runInTransaction(db, () => {
    const existing = db.prepare('SELECT COUNT(*) AS count FROM admins').get() as {count: number};
    if (existing.count > 0) {
      return false;
    }
    db.prepare(
      'INSERT INTO admins (id, login, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?)',
    ).run(id, login, passwordHash, 'admin', createdAt);
    return true;
  });

  if (!inserted) {
    return {
      error: 'Администратор уже зарегистрирован. Используйте форму входа.',
      statusCode: 409,
    };
  }

  const admin = {id, login, role: 'admin' as const};
  return {
    data: {
      token: createAdminToken(admin),
      admin,
    },
  };
}

export function authenticateAdmin(
  rawLogin: unknown,
  rawPassword: unknown,
): {data?: AdminAuthResponse; error?: string; statusCode?: number} {
  const login = sanitizePlainText(rawLogin);
  const password = typeof rawPassword === 'string' ? rawPassword : '';

  if (!login || !password) {
    return {error: 'Укажите логин и пароль.', statusCode: 400};
  }

  // Configured env passcode always takes precedence when present
  if (serverConfig.adminPasscode) {
    if (!timingSafeCompareStrings(password, serverConfig.adminPasscode)) {
      return {error: 'Неверный логин или пароль.', statusCode: 401};
    }
    const admin = {id: 'env-admin', login, role: 'admin' as const};
    return {
      data: {
        token: createAdminToken(admin),
        admin,
      },
    };
  }

  const db = getDb();
  const row = db
    .prepare('SELECT id, login, password_hash, role FROM admins WHERE login = ?')
    .get(login) as
    | {id: string; login: string; password_hash: string; role: StaffRole}
    | undefined;

  if (!row || !verifyPassword(password, row.password_hash)) {
    return {error: 'Неверный логин или пароль.', statusCode: 401};
  }

  const admin = {id: row.id, login: row.login, role: row.role};
  return {
    data: {
      token: createAdminToken(admin),
      admin,
    },
  };
}

export function createStaffAccount(
  rawLogin: unknown,
  rawPassword: unknown,
  rawRole: unknown,
): {data?: StaffMember; error?: string; statusCode?: number} {
  const login = sanitizePlainText(rawLogin);
  const password = typeof rawPassword === 'string' ? rawPassword : '';
  const role: StaffRole = rawRole === 'admin' ? 'admin' : 'moderator';

  if (rawRole !== undefined && rawRole !== 'admin' && rawRole !== 'moderator') {
    return {error: 'Допустимые роли: moderator или admin.', statusCode: 400};
  }

  if (login.length < 3 || login.length > 50 || !/^[a-zA-Z0-9._@-]+$/.test(login)) {
    return {
      error: 'Логин должен содержать 3–50 допустимых символов (латиница, цифры, . _ @ -).',
      statusCode: 400,
    };
  }
  if (password.length < 8 || password.length > 128) {
    return {
      error: 'Пароль должен содержать от 8 до 128 символов.',
      statusCode: 400,
    };
  }

  const db = getDb();
  const existing = db.prepare('SELECT id FROM admins WHERE login = ?').get(login) as
    | {id: string}
    | undefined;
  if (existing) {
    return {error: 'Сотрудник с таким логином уже существует.', statusCode: 409};
  }

  const id = crypto.randomUUID();
  const createdAt = new Date().toISOString();
  const passwordHash = hashPassword(password);

  db.prepare(
    'INSERT INTO admins (id, login, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?)',
  ).run(id, login, passwordHash, role, createdAt);

  return {
    data: {
      id,
      login,
      role,
      created_at: createdAt,
    },
  };
}

function verifyStaffSession(
  req: AuthenticatedAdminRequest,
  res: Response,
  allowedRoles: readonly StaffRole[],
): boolean {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    res.status(401).json({error: 'Требуется авторизация сотрудника или администратора.'});
    return false;
  }

  const token = header.slice('Bearer '.length).trim();
  const payload = verifyAdminToken(token);
  if (!payload) {
    res.status(401).json({error: 'Сессия недействительна или истекла.'});
    return false;
  }

  let effectiveRole: StaffRole = payload.role;
  const isDemoToken = payload.demo === true;

  if (isDemoToken) {
    if (!serverConfig.demoModeEnabled || req.headers['x-qamqor-demo'] !== '1') {
      res.status(403).json({
        error: 'Демо-сессия администратора недоступна в производственном режиме.',
      });
      return false;
    }
    effectiveRole = 'admin';
  } else if (payload.sub === 'env-admin') {
    if (!serverConfig.adminPasscode) {
      res.status(401).json({error: 'Сессия недействительна или истекла.'});
      return false;
    }
    effectiveRole = 'admin';
  } else {
    const db = getDb();
    const row = db
      .prepare('SELECT id, login, role FROM admins WHERE id = ?')
      .get(payload.sub) as {id: string; login: string; role: StaffRole} | undefined;
    if (!row) {
      res.status(403).json({error: 'Недостаточно прав для выполнения операции.'});
      return false;
    }
    effectiveRole = row.role;
  }

  if (!allowedRoles.includes(effectiveRole)) {
    res.status(403).json({error: 'Операция доступна только администратору.'});
    return false;
  }

  req.admin = {
    id: payload.sub,
    login: payload.login,
    role: effectiveRole,
    isDemo: isDemoToken,
  };
  return true;
}

export function requireAdmin(
  req: AuthenticatedAdminRequest,
  res: Response,
  next: NextFunction,
): void {
  if (verifyStaffSession(req, res, ['moderator', 'admin'])) {
    next();
  }
}

export function requireAdminOnly(
  req: AuthenticatedAdminRequest,
  res: Response,
  next: NextFunction,
): void {
  if (verifyStaffSession(req, res, ['admin'])) {
    next();
  }
}
