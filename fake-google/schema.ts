import { ApiError, UnmodelledError } from './errors.ts';

export interface Schema {
  $ref?: string;
  type?: string;
  format?: string;
  enum?: string[];
  items?: Schema;
  additionalProperties?: Schema;
  properties?: Record<string, Schema>;
}

export interface Param {
  type: string;
  enum?: string[];
  repeated?: true;
  required?: true;
}

export interface Method {
  verb: string;
  path: string;
  scopes: string[];
  params: Record<string, Param>;
  request?: string;
  response?: string;
  upload?: true;
}

export interface Discovery {
  revision: string;
  base: string;
  methods: Record<string, Method>;
  schemas: Record<string, Schema>;
}

export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
export type JsonObject = { [key: string]: Json };

export const isObject = (v: unknown): v is JsonObject =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

export interface Route {
  id: string;
  method: Method;
  path: Record<string, string>;
}

const GLOBAL_PARAMS = ['alt', 'fields', 'key', 'prettyPrint', 'uploadType'];

export class Api {
  doc: Discovery;
  #routes: { id: string; method: Method; pattern: RegExp; names: string[] }[];

  constructor(doc: Discovery) {
    this.doc = doc;
    this.#routes = Object.entries(doc.methods)
      .map(([id, method]) => {
        const names: string[] = [];
        const pattern = method.path.replace(/\{(\w+)\}/g, (_, name: string) => {
          names.push(name);
          return '([^/]+)';
        });
        return { id, method, names, pattern: new RegExp(`^${pattern}$`) };
      })
      // files/generateIds must win over files/{fileId}.
      .toSorted((a, b) => a.names.length - b.names.length);
  }

  route(verb: string, path: string): Route {
    for (const { id, method, pattern, names } of this.#routes) {
      const match = method.verb === verb ? pattern.exec(path) : null;
      if (match) {
        return {
          id,
          method,
          path: Object.fromEntries(
            names.map((name, i) => [name, decodeURIComponent(match[i + 1] ?? '')]),
          ),
        };
      }
    }
    throw new UnmodelledError(`${verb} ${path} is not a method of the fake`);
  }

  checkParams({ id, method }: Route, query: URLSearchParams): void {
    for (const name of new Set(query.keys())) {
      if (GLOBAL_PARAMS.includes(name)) continue;
      const param = method.params[name];
      if (!param) throw new UnmodelledError(`${id} has no parameter "${name}"`);
      const values = query.getAll(name);
      if (values.length > 1 && !param.repeated) {
        throw new UnmodelledError(`${id} takes "${name}" once`);
      }
      for (const value of values) {
        const ok =
          param.type === 'boolean'
            ? /^(true|false)$/.test(value)
            : param.type === 'integer'
              ? /^-?\d+$/.test(value)
              : !param.enum || param.enum.includes(value);
        if (!ok) {
          throw new ApiError(400, 'invalidParameter', `Invalid value '${value}' for ${name}.`, {
            location: name,
            locationType: 'parameter',
          });
        }
      }
    }
    for (const [name, param] of Object.entries(method.params)) {
      if (param.required && !query.has(name)) {
        throw new ApiError(400, 'required', `Required parameter: ${name}`, {
          location: name,
          locationType: 'parameter',
        });
      }
    }
  }

  /** Throws when `value` has a property or a type that the schema does not. */
  check(name: string, value: unknown, where = name): void {
    this.#check({ $ref: name }, value, where);
  }

  #check(raw: Schema, value: unknown, where: string): void {
    const s = this.#resolve(raw);
    const fail = (what: string) => {
      throw new UnmodelledError(`${where} ${what}`);
    };
    switch (s.type ?? '') {
      case 'object':
        if (!isObject(value)) return fail('must be an object');
        for (const [k, v] of Object.entries(value)) {
          const child = s.properties?.[k] ?? s.additionalProperties;
          if (!child) return fail(`has no property "${k}"`);
          if (v !== null) this.#check(child, v, `${where}.${k}`);
        }
        return;
      case 'array':
        if (!Array.isArray(value)) return fail('must be an array');
        value.forEach((v, i) => this.#check(s.items ?? {}, v, `${where}[${i}]`));
        return;
      case 'string':
        if (typeof value !== 'string') return fail('must be a string');
        if (s.enum && !s.enum.includes(value)) return fail(`cannot be "${value}"`);
        if (s.format === 'date-time' && Number.isNaN(Date.parse(value))) {
          return fail('must be a date and time');
        }
        if (s.format === 'int64' && !/^-?\d+$/.test(value)) return fail('must be a decimal string');
        return;
      case 'boolean':
        if (typeof value !== 'boolean') return fail('must be a boolean');
        return;
      case 'integer':
      case 'number':
        if (typeof value !== 'number') return fail('must be a number');
        return;
      default:
        return fail(`has the unknown schema type "${s.type}"`);
    }
  }

  #resolve(s: Schema): Schema {
    if (!s.$ref) return s;
    const target = this.doc.schemas[s.$ref];
    if (!target) throw new UnmodelledError(`no schema "${s.$ref}"`);
    return target;
  }

  /** Partial response: `a,b(c,d),e/f,*`. */
  select(name: string, value: JsonObject, fields: string): JsonObject {
    const mask = parseFields(fields);
    this.#checkMask({ $ref: name }, mask, name);
    return apply(mask, value) as JsonObject;
  }

  #checkMask(raw: Schema, mask: Mask, where: string): void {
    let s = this.#resolve(raw);
    while (s.items) s = this.#resolve(s.items);
    for (const [key, child] of mask) {
      const next = s.properties?.[key] ?? s.additionalProperties;
      if (key === '*' ? !s.properties && !s.additionalProperties : !next) {
        throw new UnmodelledError(`Invalid field selection ${where}.${key}`);
      }
      if (child.size > 0) {
        for (const target of key === '*' ? Object.values(s.properties ?? {}) : [next!]) {
          this.#checkMask(target, child, `${where}.${key}`);
        }
      }
    }
  }
}

type Mask = Map<string, Mask>;

function parseFields(text: string): Mask {
  let at = 0;
  const bad = () =>
    new ApiError(400, 'invalidParameter', `Invalid field selection ${text}`, {
      location: 'fields',
      locationType: 'parameter',
    });

  const list = (): Mask => {
    const out: Mask = new Map();
    for (;;) {
      let level = out;
      for (;;) {
        const name = /^\s*([\w*-]+)\s*/.exec(text.slice(at));
        if (!name) throw bad();
        at += name[0].length;
        const next: Mask = level.get(name[1]!) ?? new Map();
        level.set(name[1]!, next);
        level = next;
        if (text[at] !== '/') break;
        at += 1;
      }
      if (text[at] === '(') {
        at += 1;
        for (const [k, v] of list()) level.set(k, v);
        if (text[at] !== ')') throw bad();
        at += 1;
      }
      if (text[at] !== ',') return out;
      at += 1;
    }
  };

  const mask = list();
  if (at !== text.length) throw bad();
  return mask;
}

function apply(mask: Mask, value: Json): Json {
  if (mask.size === 0) return value;
  if (Array.isArray(value)) return value.map((v) => apply(mask, v));
  if (!isObject(value)) return value;
  const out: JsonObject = {};
  for (const [k, v] of Object.entries(value)) {
    const child = mask.get(k) ?? mask.get('*');
    if (child) out[k] = apply(child, v);
  }
  return out;
}
