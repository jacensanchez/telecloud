const SENSITIVE_KEYS = new Set([
  'password',
  'passwordHash',
  'twoFactorPassword',
  'phoneCode',
  'code',
  'apiHash',
  'encryptedSession',
  'session',
  'stringSession',
  'refreshToken',
  'accessToken',
  'authorization',
  'cookie',
]);

function redactValue(value: unknown, depth = 0): unknown {
  if (depth > 5 || value === null || value === undefined) return value;
  if (Array.isArray(value)) return value.map((item) => redactValue(item, depth + 1));
  if (typeof value === 'object') {
    const output: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEYS.has(key) || SENSITIVE_KEYS.has(key.toLowerCase())) {
        output[key] = '[REDACTED]';
      } else {
        output[key] = redactValue(val, depth + 1);
      }
    }
    return output;
  }
  return value;
}

export const logger = {
  info(message: string, meta?: Record<string, unknown>) {
    if (process.env.NODE_ENV === 'test') return;
    console.log(JSON.stringify({ level: 'info', ts: new Date().toISOString(), message, ...(meta ? { meta: redactValue(meta) } : {}) }));
  },
  warn(message: string, meta?: Record<string, unknown>) {
    if (process.env.NODE_ENV === 'test') return;
    console.warn(JSON.stringify({ level: 'warn', ts: new Date().toISOString(), message, ...(meta ? { meta: redactValue(meta) } : {}) }));
  },
  error(message: string, meta?: Record<string, unknown>) {
    console.error(JSON.stringify({ level: 'error', ts: new Date().toISOString(), message, ...(meta ? { meta: redactValue(meta) } : {}) }));
  },
};
