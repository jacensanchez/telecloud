import { es } from './es';

export function useI18n() {
  return { t: es, locale: 'es' as const };
}
