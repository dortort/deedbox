import { UnmodelledError, invalid } from './errors.ts';

/** What a files.list query can ask about one item. */
export interface Searchable {
  name: string;
  /** Name, description and content. */
  text: string[];
  mimeType: string;
  createdTime: string;
  modifiedTime: string;
  trashed: boolean;
  sharedWithMe: boolean;
  parents: string[];
  owners: string[];
  writers: string[];
  readers: string[];
  properties: Record<string, string>;
  appProperties: Record<string, string>;
  shortcutTarget: string | null;
}

export type Predicate = (item: Searchable) => boolean;

export const tokens = (text: string): string[] =>
  text.toLowerCase().match(/[\p{L}\p{N}_]+/gu) ?? [];

const LEXER = /\s*(?:('(?:[^'\\]|\\.)*')|([A-Za-z][\w.]*)|(<=|>=|!=|[=<>(){}]))/y;

const COMPARE: Record<string, (a: string | number, b: string | number) => boolean> = {
  '=': (a, b) => a === b,
  '!=': (a, b) => a !== b,
  '<': (a, b) => a < b,
  '<=': (a, b) => a <= b,
  '>': (a, b) => a > b,
  '>=': (a, b) => a >= b,
};

export function parseQuery(q: string): Predicate {
  const lexemes: string[] = [];
  LEXER.lastIndex = 0;
  while (q.slice(LEXER.lastIndex).trim()) {
    const match = LEXER.exec(q);
    if (!match) throw invalid('Invalid Value', 'q');
    lexemes.push(match[1] ?? match[2] ?? match[3]!);
  }

  let at = 0;
  const peek = () => lexemes[at];
  const next = (expected?: string) => {
    const lexeme = lexemes[at++];
    if (lexeme === undefined || (expected && lexeme !== expected)) {
      throw invalid('Invalid Value', 'q');
    }
    return lexeme;
  };
  const string = () => {
    const lexeme = next();
    if (!lexeme.startsWith("'")) throw invalid('Invalid Value', 'q');
    return lexeme.slice(1, -1).replace(/\\(.)/g, '$1');
  };
  const operator = (...allowed: string[]) => {
    const lexeme = next();
    if (!allowed.includes(lexeme)) throw invalid('Invalid Value', 'q');
    return lexeme;
  };
  const boolean = () => {
    const op = operator('=', '!=');
    const value = operator('true', 'false') === 'true';
    return op === '=' ? value : !value;
  };

  const or = (): Predicate => {
    let left = and();
    while (peek() === 'or') {
      next();
      const [a, b] = [left, and()];
      left = (item) => a(item) || b(item);
    }
    return left;
  };
  const and = (): Predicate => {
    let left = unary();
    while (peek() === 'and') {
      next();
      const [a, b] = [left, unary()];
      left = (item) => a(item) && b(item);
    }
    return left;
  };
  const unary = (): Predicate => {
    if (peek() === 'not') {
      next();
      const inner = unary();
      return (item) => !inner(item);
    }
    if (peek() === '(') {
      next();
      const inner = or();
      next(')');
      return inner;
    }
    return term();
  };
  const term = (): Predicate => {
    if (peek()?.startsWith("'")) {
      const value = string();
      next('in');
      const field = operator('parents', 'owners', 'writers', 'readers');
      return (item) => item[field as 'parents'].includes(value);
    }
    const field = next();
    switch (field) {
      case 'name': {
        const op = operator('contains', '=', '!=');
        const value = string();
        if (op !== 'contains') return (item) => COMPARE[op]!(item.name, value);
        return (item) => {
          const words = tokens(item.name);
          return tokens(value).every((t) => words.some((w) => w.startsWith(t)));
        };
      }
      case 'fullText': {
        operator('contains');
        const value = string();
        const wanted = tokens(value);
        const phrase = /^".*"$/s.test(value);
        return (item) => {
          const fields = item.text.map(tokens);
          return phrase
            ? fields.some((words) =>
                words.some((_, i) => wanted.every((t, j) => words[i + j] === t)),
              )
            : wanted.every((t) => fields.some((words) => words.includes(t)));
        };
      }
      case 'mimeType': {
        const op = operator('contains', '=', '!=');
        const value = string();
        return op === 'contains'
          ? (item) => item.mimeType.startsWith(value)
          : (item) => COMPARE[op]!(item.mimeType, value);
      }
      case 'createdTime':
      case 'modifiedTime': {
        const op = operator(...Object.keys(COMPARE));
        const value = Date.parse(string());
        if (Number.isNaN(value)) throw invalid('Invalid Value', 'q');
        return (item) => COMPARE[op]!(Date.parse(item[field]), value);
      }
      case 'trashed': {
        const value = boolean();
        return (item) => item.trashed === value;
      }
      case 'sharedWithMe':
        return (item) => item.sharedWithMe;
      case 'properties':
      case 'appProperties': {
        next('has');
        next('{');
        next('key');
        next('=');
        const key = string();
        next('and');
        next('value');
        next('=');
        const value = string();
        next('}');
        return (item) => item[field][key] === value;
      }
      case 'shortcutDetails.targetId': {
        const op = operator('=', '!=');
        const value = string();
        return (item) => COMPARE[op]!(item.shortcutTarget ?? '', value);
      }
      default:
        throw new UnmodelledError(`files.list has no query term "${field}"`);
    }
  };

  const predicate = or();
  if (at !== lexemes.length) throw invalid('Invalid Value', 'q');
  return predicate;
}
