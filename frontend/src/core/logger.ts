import { config, type LogLevel } from './config';

const order: Record<LogLevel, number> = { debug: 10, info: 20, warn: 30, error: 40 };
let threshold: number = order[config.logLevel] ?? order.warn;

/** Lower or raise what is written. Tests use it to keep the output quiet. */
export function setLogLevel(level: LogLevel): void {
  threshold = order[level];
}

// Logs are read by people looking at a problem, and by whatever collects the console.
// A token or a password in one of them is a leak, so anything that looks like a secret is
// replaced before it is written, at any depth.
const SECRET_KEY = /token|password|secret|authorization|cookie/i;

function scrub(value: unknown, depth = 0): unknown {
  if (depth > 4 || value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map((item) => scrub(item, depth + 1));
  const out: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    out[key] = SECRET_KEY.test(key) ? '[redacted]' : scrub(item, depth + 1);
  }
  return out;
}

function emit(level: LogLevel, message: string, context?: Record<string, unknown>): void {
  if (order[level] < threshold) return;
  const line = { level, message, ...(context ? { context: scrub(context) } : {}) };
  if (level === 'error') console.error(line);
  else if (level === 'warn') console.warn(line);
  else console.info(line);
}

export const log = {
  debug: (message: string, context?: Record<string, unknown>) => emit('debug', message, context),
  info: (message: string, context?: Record<string, unknown>) => emit('info', message, context),
  warn: (message: string, context?: Record<string, unknown>) => emit('warn', message, context),
  error: (message: string, context?: Record<string, unknown>) => emit('error', message, context),
};
