import rateLimit from 'express-rate-limit';
import { env } from '../config/env';

export const globalRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: env.isTest ? 5000 : 600,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    error: {
      code: 'RATE_LIMIT_EXCEEDED',
      message: 'Demasiadas solicitudes desde esta dirección IP. Intenta nuevamente en unos minutos.',
    },
  },
});

export const authRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: env.isTest ? 1000 : 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    error: {
      code: 'AUTH_RATE_LIMIT_EXCEEDED',
      message: 'Demasiados intentos de autenticación. Espera unos minutos antes de reintentar.',
    },
  },
});

export const shareUnlockRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: env.isTest ? 1000 : 15,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    error: {
      code: 'SHARE_UNLOCK_RATE_LIMIT',
      message: 'Demasiados intentos con código de seguridad. Espera unos minutos antes de reintentar.',
    },
  },
});
