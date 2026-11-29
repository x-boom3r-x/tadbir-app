/**
 * Invitations par lien : le patron crée un lien, choisit le rôle et l'envoie.
 * Le lien est à usage unique, expire, et peut être révoqué à tout moment.
 */
import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { ROLES, insert, one, patch, q, run, setting, uid, nowIso, type Row } from './db.ts';
import {
  audit,
  can,
  createSession,
  initialsOf,
  param,
  requireAuth,
  sameOrigin,
  setSessionCookie,
} from './core.ts';
import { hashPassword, newToken } from './security.ts';

export const invitations = Router();

// Même garde que l'API principale : une acceptation ne peut pas venir d'un autre site.
invitations.use(sameOrigin);

const ROLE_KEYS = ROLES.map((role) => role.key);
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function bad(res: Response, message: string, status = 400) {
  return res.status(status).json({ error: message });
}

function body<T>(schema: z.ZodType<T>, req: Request, res: Response): T | null {
  const parsed = schema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(422).json({ error: 'Données invalides.', issues: parsed.error.issues });
    return null;
  }
  return parsed.data;
}

type InvitationRow = Row & {
  id: string;
  token: string;
  email: string;
  role: string;
  employeeId: string | null;
  expiresAt: string;
  usedAt: string | null;
  revokedAt: string | null;
  createdBy: string | null;
  createdAt: string;
};

function stateOf(row: InvitationRow) {
  if (row.revokedAt) return 'revoquee';
  if (row.usedAt) return 'utilisee';
  if (new Date(row.expiresAt).getTime() < Date.now()) return 'expiree';
  return 'active';
}

function enrich(row: InvitationRow) {
  const employee = row.employeeId ? one<Row>('SELECT firstName, lastName FROM employees WHERE id = ?', row.employeeId) : undefined;
  const creator = row.createdBy ? one<Row>('SELECT name FROM users WHERE id = ?', row.createdBy) : undefined;
  return {
    ...row,
    state: stateOf(row),
    employeeName: employee ? `${employee.firstName} ${employee.lastName}` : null,
    createdByName: creator?.name ?? null,
    link: `/invitation/${row.token}`,
  };
}

function canManage(req: Request) {
  return can(req.perms, 'employees', 'create') || can(req.perms, 'employees', 'update');
}

/* ------------------------------- gestion (patron) ------------------------- */

invitations.get('/invitations', requireAuth, (req, res) => {
  if (!canManage(req)) return bad(res, "Votre rôle ne permet pas de gérer les invitations.", 403);
  const rows = q<InvitationRow>('SELECT * FROM invitations ORDER BY createdAt DESC LIMIT 100');
  res.json(rows.map(enrich));
});

invitations.post('/invitations', requireAuth, (req, res) => {
  if (!canManage(req)) return bad(res, "Votre rôle ne permet pas de gérer les invitations.", 403);
  const data = body(
    z.object({
      email: z.string().trim().regex(EMAIL, 'E-mail invalide'),
      role: z.enum(ROLE_KEYS as [string, ...string[]]),
      employeeId: z.string().optional().nullable(),
      expiresInDays: z.union([z.number(), z.string()]).optional(),
    }),
    req,
    res,
  );
  if (!data) return;

  const email = data.email.toLowerCase();
  if (one<Row>('SELECT id FROM users WHERE lower(email) = ? AND deletedAt IS NULL', email)) {
    return bad(res, 'Un compte utilise déjà cet e-mail.', 409);
  }
  let employeeId = data.employeeId || null;
  if (employeeId) {
    const employee = one<Row>('SELECT * FROM employees WHERE id = ? AND deletedAt IS NULL', employeeId);
    if (!employee) return bad(res, 'Employé introuvable.', 404);
    if (one<Row>('SELECT id FROM users WHERE employeeId = ? AND deletedAt IS NULL', employeeId)) {
      return bad(res, 'Cet employé possède déjà un compte.', 409);
    }
    if (employee.email && String(employee.email).toLowerCase() !== email) {
      return bad(res, "L'e-mail de l'invitation doit correspondre à celui de la fiche employé.", 422);
    }
  }

  // Une invitation active sur le même e-mail est remplacée.
  run("UPDATE invitations SET revokedAt = ? WHERE lower(email) = ? AND usedAt IS NULL AND revokedAt IS NULL", nowIso(), email);

  const days = Math.min(30, Math.max(1, Number(data.expiresInDays ?? 7) || 7));
  const id = uid();
  const token = newToken();
  insert('invitations', {
    id,
    token,
    email,
    role: data.role,
    employeeId,
    expiresAt: new Date(Date.now() + days * 86400000).toISOString(),
    usedAt: null,
    revokedAt: null,
    createdBy: req.user!.id,
    createdAt: nowIso(),
  });
  audit(req.user!.id, 'invite', 'users', id, `${email} → ${data.role}`);
  res.status(201).json(enrich(one<InvitationRow>('SELECT * FROM invitations WHERE id = ?', id)!));
});

invitations.delete('/invitations/:id', requireAuth, (req, res) => {
  if (!canManage(req)) return bad(res, "Votre rôle ne permet pas de gérer les invitations.", 403);
  const row = one<InvitationRow>('SELECT * FROM invitations WHERE id = ?', param(req, 'id'));
  if (!row) return bad(res, 'Invitation introuvable.', 404);
  if (!row.usedAt) run('UPDATE invitations SET revokedAt = ? WHERE id = ?', nowIso(), row.id);
  audit(req.user!.id, 'revoke', 'users', row.id, row.email);
  res.json({ ok: true });
});

/* -------------------------------- public ---------------------------------- */

invitations.get('/invitations/:token', (req, res) => {
  const row = one<InvitationRow>('SELECT * FROM invitations WHERE token = ?', param(req, 'token'));
  if (!row) return bad(res, 'Invitation introuvable.', 404);
  const state = stateOf(row);
  const employee = row.employeeId ? one<Row>('SELECT firstName, lastName, jobTitle FROM employees WHERE id = ?', row.employeeId) : undefined;
  res.json({
    valid: state === 'active',
    state,
    email: row.email,
    role: row.role,
    roleLabel: ROLES.find((entry) => entry.key === row.role)?.label ?? row.role,
    employeeName: employee ? `${employee.firstName} ${employee.lastName}` : null,
    jobTitle: employee?.jobTitle ?? null,
    companyName: setting('companyName', ''),
    expiresAt: row.expiresAt,
  });
});

invitations.post('/invitations/:token/accept', (req, res) => {
  const row = one<InvitationRow>('SELECT * FROM invitations WHERE token = ?', param(req, 'token'));
  if (!row) return bad(res, 'Invitation introuvable.', 404);
  if (stateOf(row) !== 'active') return bad(res, "Cette invitation n'est plus valable. Demandez-en une nouvelle.", 410);

  const data = body(
    z.object({
      name: z.string().trim().min(2, 'Nom requis'),
      password: z.string().min(8, '8 caractères minimum'),
    }),
    req,
    res,
  );
  if (!data) return;

  const email = row.email.toLowerCase();
  if (one<Row>('SELECT id FROM users WHERE lower(email) = ? AND deletedAt IS NULL', email)) {
    return bad(res, 'Un compte existe déjà avec cet e-mail : connectez-vous.', 409);
  }

  const duplicated = q<Row>('SELECT id FROM invitations WHERE lower(email) = ? AND usedAt IS NOT NULL', email);
  if (duplicated.length > 0) return bad(res, 'Cette invitation a déjà été utilisée.', 410);

  if (row.employeeId && one<Row>('SELECT id FROM users WHERE employeeId = ? AND deletedAt IS NULL', row.employeeId)) {
    return bad(res, 'Cet employé possède déjà un compte.', 409);
  }

  let employeeId = row.employeeId;
  if (!employeeId) {
    const [firstName, ...rest] = data.name.trim().split(/\s+/);
    const lastName = rest.join(' ') || '—';
    employeeId = uid();
    insert('employees', {
      id: employeeId,
      firstName,
      lastName,
      email,
      phone: null,
      jobTitle: null,
      role: row.role,
      managerId: null,
      status: 'actif',
      hireDate: new Date().toISOString().slice(0, 10),
      address: null,
      createdAt: nowIso(),
      updatedAt: nowIso(),
      version: 1,
      deletedAt: null,
    });
  }

  const userId = uid();
  insert('users', {
    id: userId,
    name: data.name.trim(),
    email,
    passwordHash: hashPassword(data.password),
    role: row.role,
    employeeId,
    active: 1,
    createdAt: nowIso(),
    updatedAt: nowIso(),
    version: 1,
    deletedAt: null,
  });
  if (row.employeeId) patch('employees', row.employeeId, { email });

  run('UPDATE invitations SET usedAt = ? WHERE id = ?', nowIso(), row.id);
  const { token, expiresAt } = createSession(userId);
  setSessionCookie(res, token, expiresAt);
  audit(userId, 'accept_invite', 'users', userId, `${email} (${row.role})`);
  res.status(201).json({
    ok: true,
    user: { id: userId, name: data.name.trim(), email, role: row.role, initials: initialsOf(data.name) },
  });
});
