/**
 * Every value that comes from the environment, read once.
 *
 * Screens and services import from here instead of reaching into `import.meta.env`, so a
 * build only has to get the environment right in one place.
 */
export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

const env = import.meta.env;

/** A normal request is a JSON round trip; an upload is a file, and gets longer. */
export const config = {
  /** Origin that serves the API. Empty means same origin, which is how the app ships. */
  apiBaseUrl: (env.VITE_API_BASE_URL as string | undefined) ?? '',
  apiVersion: 'v1',
  requestTimeoutMs: 20_000,
  uploadTimeoutMs: 120_000,
  isProduction: Boolean(env.PROD),
  isDevelopment: Boolean(env.DEV),
  logLevel: ((env.VITE_LOG_LEVEL as LogLevel | undefined) ?? (env.DEV ? 'debug' : 'warn')) as LogLevel,
} as const;

export const apiRoot = `${config.apiBaseUrl}/api/${config.apiVersion}`;
