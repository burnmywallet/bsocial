import { ValidationError } from './errors';

/**
 * Field checks shared by forms and by the parsers that read a response.
 *
 * They answer one question - is this value the shape it claims to be - and they fail with
 * a `ValidationError` that names the field, so the caller can point at it.
 */
export type Issues = Record<string, string>;

export function asRecord(value: unknown, what: string): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new ValidationError({ [what]: 'expected_object' }, `${what} is not an object`);
  }
  return value as Record<string, unknown>;
}

export function requiredString(source: Record<string, unknown>, field: string): string {
  const value = source[field];
  if (typeof value !== 'string' || value.length === 0) {
    throw new ValidationError({ [field]: 'required' }, `${field} is missing`);
  }
  return value;
}

export function optionalString(source: Record<string, unknown>, field: string): string | null {
  const value = source[field];
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') {
    throw new ValidationError({ [field]: 'expected_string' }, `${field} is not a string`);
  }
  return value;
}

export function optionalNumber(source: Record<string, unknown>, field: string): number | null {
  const value = source[field];
  if (value === undefined || value === null) return null;
  if (typeof value !== 'number' || Number.isNaN(value)) {
    throw new ValidationError({ [field]: 'expected_number' }, `${field} is not a number`);
  }
  return value;
}

export function optionalBoolean(source: Record<string, unknown>, field: string, fallback = false): boolean {
  const value = source[field];
  if (value === undefined || value === null) return fallback;
  if (typeof value !== 'boolean') {
    throw new ValidationError({ [field]: 'expected_boolean' }, `${field} is not a boolean`);
  }
  return value;
}

export function arrayOf<T>(source: Record<string, unknown>, field: string, parse: (item: unknown) => T): T[] {
  const value = source[field];
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) {
    throw new ValidationError({ [field]: 'expected_array' }, `${field} is not a list`);
  }
  return value.map(parse);
}

/** Collects field problems for a form and throws them all at once. */
export function assertFields(issues: Issues): void {
  if (Object.keys(issues).length > 0) throw new ValidationError(issues);
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const USERNAME = /^[a-z0-9_]{3,30}$/;

export function isEmail(value: string): boolean {
  return EMAIL.test(value.trim());
}

export function isUsername(value: string): boolean {
  return USERNAME.test(value.trim().toLowerCase());
}
