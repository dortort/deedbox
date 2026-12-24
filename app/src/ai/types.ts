import { signal } from '@preact/signals';
import type { Signal } from '@preact/signals';

export type JsonSchemaType =
  'string' | 'number' | 'integer' | 'boolean' | 'object' | 'array' | 'null';

export interface JsonSchema {
  type: JsonSchemaType | readonly ['string', 'null'];
  properties?: Readonly<Record<string, JsonSchema>>;
  required?: readonly string[];
  additionalProperties?: false;
  items?: JsonSchema;
  enum?: readonly (string | null)[];
}

export interface AiProvider {
  id: 'anthropic' | 'openai' | 'openrouter' | 'custom' | 'chrome' | 'webgpu';
  maxInputChars: number;
  generateStructured(r: {
    system: string;
    messages: { role: 'user' | 'assistant'; content: string }[];
    schema: JsonSchema;
    signal: AbortSignal;
  }): Promise<unknown>;
}

export type AiErrorKind =
  'key' | 'browser-blocked' | 'refused' | 'too-long' | 'rate' | 'offline' | 'bad-output';

export class AiError extends Error {
  override name = 'AiError';
  kind: AiErrorKind;

  constructor(kind: AiErrorKind, message: string = kind) {
    super(message);
    this.kind = kind;
  }
}

export const activeProvider: Signal<AiProvider | null> = signal(null);

export interface ProviderDef {
  id: AiProvider['id'];
  label: string;
  defaultModel: string;
  needsKey: boolean;
  state(): Promise<'ready' | 'downloadable' | 'downloading' | 'unavailable'>;
  /** Call it from a click when a download is needed. */
  create(o: {
    key: string;
    model: string;
    onProgress?(fraction: number): void;
  }): Promise<AiProvider>;
  /** Deletes a downloaded model. */
  remove?(): Promise<void>;
}

function hasType(type: JsonSchemaType, value: unknown): boolean {
  switch (type) {
    case 'null':
      return value === null;
    case 'array':
      return Array.isArray(value);
    case 'object':
      return typeof value === 'object' && value !== null && !Array.isArray(value);
    case 'integer':
      return Number.isInteger(value);
    case 'number':
      return Number.isFinite(value);
    case 'string':
    case 'boolean':
      return typeof value === type;
  }
}

export function checkShape(schema: JsonSchema, value: unknown): boolean {
  const types = typeof schema.type === 'string' ? [schema.type] : schema.type;
  if (!types.some((type) => hasType(type, value))) return false;
  if (schema.enum && !schema.enum.some((option) => option === value)) return false;
  if (Array.isArray(value)) {
    const { items } = schema;
    return !items || value.every((item) => checkShape(items, item));
  }
  if (typeof value !== 'object' || value === null) return true;
  const properties = schema.properties ?? {};
  return (
    (schema.required ?? []).every((key) => Object.hasOwn(value, key)) &&
    Object.entries(value).every(([key, item]) => {
      const property = Object.hasOwn(properties, key) ? properties[key] : undefined;
      return property ? checkShape(property, item) : schema.additionalProperties !== false;
    })
  );
}
