import type { NextFunction, Request, Response } from 'express';
import { insert, one, patch, q, run, uid, nowIso, type ActionKey, type ModuleKey, type Row } from './db.ts';
import { hashPassword, newToken, verifyPassword } from './security.ts';

export const SESSION_COOKIE = 'tadbir_session';
const SESSION_MS = 1000 * 60 * 60 * 24 * 7;

export type AuthUser = {
  id: string;
  name: string;
  email: string;
  role: string;
  employeeId: string | null;
  employeeName: string | null;
  initials: string;
};

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthUser;
      perms?: Record<string, Record<string, boolean>>;
      sessionId?: string;
    }
  }
}

export function initialsOf(name: string): string {
  const parts = String(name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return '??';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function parseCookies(header?: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const chunk of header.split(';')) {
    const index = chunk.indexOf('=');
    if (index === -1) continue;
    const key = chunk.slice(0, index).trim();
    const value = chunk.slice(index + 1).trim();
    if (key) out[key] = decodeURIComponent(value);
  }
  return out;
}

export function permissionsFor(role: string): Record<string, Record<string, boolean>> {
  const rows = q<{ module: string; action: string; allowed: number }>(
    'SELECT module, action, allowed FROM permissions WHERE role = ?',
    role,
  );
  const out: Record<string, Record<string, boolean>> = {};
  for (const row of rows) {
    out[row.module] ??= {};
    out[row.module][row.action] = row.allowed === 1;
  }
  return out;
}

export function can(perms: Record<string, Record<string, boolean>> | undefined, module: ModuleKey | string, action: ActionKey | string) {
  return Boolean(perms?.[module]?.[action]);
}

export function getUserFromRequest(req: Request): { user: AuthUser; perms: Record<string, Record<string, boolean>>; sessionId: string } | null {
  const cookies = parseCookies(req.headers.cookie);
  const token = cookies[SESSION_COOKIE];
  if (!token) return null;
  const session = one<Row>('SELECT * FROM sessions WHERE id = ?', token);
  if (!session) return null;
  if (new Date(session.expiresAt).getTime() < Date.now()) {
    run('DELETE FROM sessions WHERE id = ?', token);
    return null;
  }
  const row = one<Row>('SELECT * FROM users WHERE id = ? AND deletedAt IS NULL AND active = 1', session.userId);
  if (!row) return null;
  const employee = row.employeeId ? one<Row>('SELECT * FROM employees WHERE id = ?', row.employeeId) : undefined;
  const user: AuthUser = {
    id: row.id,
    name: row.name,
    email: row.email,
    role: row.role,
    employeeId: row.employeeId ?? null,
    employeeName: employee ? `${employee.firstName} ${employee.lastName}` : null,
    initials: initialsOf(row.name),
  };
  return { user, perms: permissionsFor(user.role), sessionId: token };
}

export function attachUser(req: Request, _res: Response, next: NextFunction) {
  const found = getUserFromRequest(req);
  if (found) {
    req.user = found.user;
    req.perms = found.perms;
    req.sessionId = found.sessionId;
  }
  next();
}

export function param(req: Request, key = 'id'): string {
  const value = (req.params as Record<string, string | string[] | undefined>)[key];
  return Array.isArray(value) ? String(value[0] ?? '') : String(value ?? '');
}

export function requireAuth(req: Request, res: Response, next: NextFunction) {
  if (!req.user) return res.status(401).json({ error: 'Authentification requise.' });
  next();
}

export function requirePerm(module: ModuleKey, action: ActionKey) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!req.user) return res.status(401).json({ error: 'Authentification requise.' });
    if (!can(req.perms, module, action)) {
      return res.status(403).json({
        error: `Votre rôle ne permet pas cette action (${module} / ${action}).`,
      });
    }
    next();
  };
}

export function sameOrigin(req: Request, res: Response, next: NextFunction) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  const origin = req.headers.origin;
  if (!origin) return next();
  try {
    const originHost = new URL(origin).host;
    if (originHost !== req.headers.host) {
      return res.status(403).json({ error: 'Requête d\'origine différente refusée.' });
    }
  } catch {
    return res.status(403).json({ error: 'Origine invalide.' });
  }
  next();
}

export function audit(actorId: string | null | undefined, action: string, entity: string, entityId: string | null, detail?: string | null) {
  insert('audit_log', {
    id: uid(),
    at: nowIso(),
    actorId: actorId ?? null,
    action,
    entity,
    entityId: entityId ?? null,
    detail: detail ?? null,
  });
}

export function createSession(userId: string) {
  const token = newToken();
  const expiresAt = new Date(Date.now() + SESSION_MS).toISOString();
  insert('sessions', { id: token, userId, expiresAt, createdAt: nowIso() });
  return { token, expiresAt };
}

export function setSessionCookie(res: Response, token: string, expiresAt: string) {
  res.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Expires=${new Date(expiresAt).toUTCString()}`,
  );
}

export function clearSessionCookie(res: Response) {
  res.setHeader('Set-Cookie', `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
}

export function login(email: string, password: string) {
  const row = one<Row>('SELECT * FROM users WHERE lower(email) = lower(?) AND deletedAt IS NULL', email);
  if (!row || row.active !== 1) return null;
  if (!verifyPassword(password, row.passwordHash)) return null;
  return row;
}

export function changePassword(userId: string, password: string) {
  patch('users', userId, { passwordHash: hashPassword(password) });
}
