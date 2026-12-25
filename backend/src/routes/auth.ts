import { Router, Request, Response, NextFunction } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { prisma } from '../config/prisma';
import {
  clearAuthCookies,
  REFRESH_COOKIE,
  requireAuth,
  setAuthCookies,
  signAccessToken,
  signRefreshToken,
  verifyRefreshToken,
} from '../middleware/auth';
import { authRateLimiter } from '../middleware/rateLimit';
import { generateRandomToken, sha256String } from '../utils/crypto';
import { AppError } from '../utils/errors';
import { logActivity } from '../services/activityService';

const router = Router();

const registerSchema = z.object({
  email: z.string().trim().email('Correo electrónico inválido.').max(255),
  name: z.string().trim().min(2, 'El nombre debe tener al menos 2 caracteres.').max(150),
  password: z
    .string()
    .min(8, 'La contraseña debe tener al menos 8 caracteres.')
    .max(128),
});

const loginSchema = z.object({
  email: z.string().trim().email('Correo electrónico inválido.'),
  password: z.string().min(1, 'Contraseña requerida.'),
});

async function issueSessionForUser(
  user: { id: string; email: string; name: string; role: string },
  req: Request,
  res: Response
) {
  const payload = { userId: user.id, email: user.email, role: user.role };
  const accessToken = signAccessToken(payload);
  const refreshToken = signRefreshToken(payload);
  const csrfToken = generateRandomToken(24);

  await prisma.userSession.create({
    data: {
      userId: user.id,
      refreshTokenHash: sha256String(refreshToken),
      userAgent: req.headers['user-agent']?.slice(0, 500) || null,
      ipAddress: req.ip || null,
      expiresAt: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000),
    },
  });

  setAuthCookies(res, accessToken, refreshToken, csrfToken);

  return {
    user: {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
    },
    csrfToken,
  };
}

router.post('/register', authRateLimiter, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const data = registerSchema.parse(req.body);
    const email = data.email.toLowerCase();

    const existing = await prisma.user.findUnique({ where: { email } });
    if (existing) {
      throw new AppError('Ya existe una cuenta registrada con este correo electrónico.', 409, 'EMAIL_EXISTS');
    }

    const passwordHash = await bcrypt.hash(data.password, 12);
    const userCount = await prisma.user.count();

    const user = await prisma.user.create({
      data: {
        email,
        name: data.name,
        passwordHash,
        role: userCount === 0 ? 'admin' : 'user',
        settings: {
          create: {
            theme: 'system',
            defaultView: 'grid',
            language: 'es',
            maxConcurrentTransfers: 3,
            autoDeduplicate: true,
          },
        },
      },
    });

    const sessionData = await issueSessionForUser(user, req, res);

    await logActivity({
      userId: user.id,
      action: 'auth.register',
      resourceType: 'user',
      resourceId: user.id,
      severity: 'security',
      ipAddress: req.ip,
    });

    res.status(201).json(sessionData);
  } catch (err) {
    next(err);
  }
});

router.post('/login', authRateLimiter, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const data = loginSchema.parse(req.body);
    const email = data.email.toLowerCase();

    const user = await prisma.user.findUnique({ where: { email } });
    if (!user) {
      await logActivity({
        action: 'auth.login_failed',
        severity: 'security',
        ipAddress: req.ip,
        metadata: { email },
      });
      throw new AppError('Credenciales inválidas.', 401, 'INVALID_CREDENTIALS');
    }

    const valid = await bcrypt.compare(data.password, user.passwordHash);
    if (!valid) {
      await logActivity({
        userId: user.id,
        action: 'auth.login_failed',
        severity: 'security',
        ipAddress: req.ip,
      });
      throw new AppError('Credenciales inválidas.', 401, 'INVALID_CREDENTIALS');
    }

    const sessionData = await issueSessionForUser(user, req, res);

    await logActivity({
      userId: user.id,
      action: 'auth.login',
      resourceType: 'user',
      resourceId: user.id,
      severity: 'security',
      ipAddress: req.ip,
    });

    res.json(sessionData);
  } catch (err) {
    next(err);
  }
});

router.post('/refresh', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const refreshToken = req.cookies?.[REFRESH_COOKIE] as string | undefined;
    if (!refreshToken) {
      throw new AppError('Token de actualización ausente.', 401, 'REFRESH_MISSING');
    }

    const decoded = verifyRefreshToken(refreshToken);
    const tokenHash = sha256String(refreshToken);

    const session = await prisma.userSession.findUnique({
      where: { refreshTokenHash: tokenHash },
      include: { user: true },
    });

    if (!session || session.revokedAt || session.expiresAt < new Date() || session.userId !== decoded.userId) {
      clearAuthCookies(res);
      throw new AppError('Sesión revocada o expirada.', 401, 'SESSION_INVALID');
    }

    // Rotate refresh token
    await prisma.userSession.update({
      where: { id: session.id },
      data: { revokedAt: new Date() },
    });

    const sessionData = await issueSessionForUser(session.user, req, res);
    res.json(sessionData);
  } catch (err) {
    next(err);
  }
});

router.post('/logout', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const refreshToken = req.cookies?.[REFRESH_COOKIE] as string | undefined;
    if (refreshToken) {
      await prisma.userSession.updateMany({
        where: { refreshTokenHash: sha256String(refreshToken) },
        data: { revokedAt: new Date() },
      });
    }
    clearAuthCookies(res);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

router.get('/me', requireAuth, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.user!.userId },
      select: {
        id: true,
        email: true,
        name: true,
        role: true,
        avatarUrl: true,
        createdAt: true,
        settings: true,
      },
    });

    if (!user) {
      throw new AppError('Usuario no encontrado.', 404, 'USER_NOT_FOUND');
    }

    res.json({ user });
  } catch (err) {
    next(err);
  }
});

export default router;
