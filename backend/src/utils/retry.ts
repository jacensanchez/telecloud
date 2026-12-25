import { logger } from './logger';

export interface RetryOptions {
  maxAttempts?: number;
  baseDelayMs?: number;
  maxFloodWaitSeconds?: number;
  operationName?: string;
}

export function extractFloodWaitSeconds(err: unknown): number | null {
  const e = err as { seconds?: number; errorMessage?: string; message?: string };
  if (typeof e?.seconds === 'number' && e.seconds > 0) {
    return e.seconds;
  }
  const msg = e?.errorMessage || e?.message || '';
  const match = msg.match(/FLOOD_WAIT_(\d+)/i);
  if (match) {
    return Number(match[1]);
  }
  return null;
}

export async function withControlledRetry<T>(
  fn: (attempt: number) => Promise<T>,
  options: RetryOptions = {}
): Promise<T> {
  const {
    maxAttempts = 3,
    baseDelayMs = 600,
    maxFloodWaitSeconds = 120,
    operationName = 'storage_operation',
  } = options;

  let lastError: unknown;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn(attempt);
    } catch (err) {
      lastError = err;
      const floodSeconds = extractFloodWaitSeconds(err);

      if (floodSeconds !== null) {
        if (floodSeconds > maxFloodWaitSeconds || attempt === maxAttempts) {
          logger.warn('Telegram FLOOD_WAIT exceeded retry policy', {
            operationName,
            floodSeconds,
            attempt,
          });
          throw err;
        }
        const waitMs = (floodSeconds + 1) * 1000;
        logger.warn('Respecting Telegram FLOOD_WAIT backoff', {
          operationName,
          waitMs,
          attempt,
        });
        await new Promise((resolve) => setTimeout(resolve, waitMs));
        continue;
      }

      if (attempt < maxAttempts) {
        const delay = baseDelayMs * Math.pow(2, attempt - 1);
        logger.warn('Retrying transient operation error', {
          operationName,
          attempt,
          delay,
        });
        await new Promise((resolve) => setTimeout(resolve, delay));
      }
    }
  }

  throw lastError;
}
