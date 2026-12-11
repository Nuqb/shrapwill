// Small JSON Schema builders for tool inputs, plus readers that check the values.
import { ToolError } from './types';

type Schema = Record<string, unknown>;

export const str = (description: string, values?: readonly string[]): Schema =>
  values ? { type: 'string', description, enum: values } : { type: 'string', description };
export const num = (description: string): Schema => ({ type: 'number', description });
export const int = (description: string): Schema => ({ type: 'integer', description });
export const bool = (description: string): Schema => ({ type: 'boolean', description });
export const list = (description: string, items: Schema): Schema => ({
  type: 'array',
  description,
  items,
});
/** A free-form JSON object; some providers send it as a JSON string. */
export const anyObject = (description: string): Schema => ({ type: 'object', description });

/** An object schema. Fields named in `required` must be present. */
export function obj(properties: Record<string, Schema>, required: string[] = []): Schema {
  return { type: 'object', properties, required, additionalProperties: false };
}

/** Parses arguments some providers send as JSON text where an object or list was expected. */
function decoded(value: unknown) {
  if (typeof value !== 'string') return value;
  const text = value.trim();
  if (!text.startsWith('{') && !text.startsWith('[')) return value;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return value;
  }
}

export function readString(input: Record<string, unknown>, key: string, fallback?: string) {
  const value = input[key];
  if (typeof value === 'string' && value.trim()) return value.trim();
  if (fallback !== undefined && (value === undefined || value === null)) return fallback;
  throw new ToolError(`"${key}" must be a non-empty string.`);
}

export function readNumber(input: Record<string, unknown>, key: string, fallback?: number) {
  const value = typeof input[key] === 'string' ? Number(input[key]) : input[key];
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (fallback !== undefined && (input[key] === undefined || input[key] === null)) return fallback;
  throw new ToolError(`"${key}" must be a number.`);
}

export function readBool(input: Record<string, unknown>, key: string, fallback: boolean) {
  const value = input[key];
  if (value === undefined || value === null) return fallback;
  if (typeof value === 'boolean') return value;
  if (value === 'true' || value === 'false') return value === 'true';
  throw new ToolError(`"${key}" must be true or false.`);
}

export function readList<T = unknown>(input: Record<string, unknown>, key: string): T[] {
  const value = decoded(input[key]);
  if (Array.isArray(value)) return value as T[];
  throw new ToolError(`"${key}" must be a list.`);
}

export function readObject(input: Record<string, unknown>, key: string) {
  const value = decoded(input[key]);
  if (value && typeof value === 'object' && !Array.isArray(value))
    return value as Record<string, unknown>;
  throw new ToolError(`"${key}" must be an object.`);
}

export function readOptionalString(input: Record<string, unknown>, key: string) {
  const value = input[key];
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}
