import { UnmodelledError, invalid } from './errors.ts';

const DAY = 86_400_000;
/** A series without an end stops here, so that paging through it ends. */
const HORIZON_YEARS = 25;

const parse = (date: string) => new Date(`${date}T00:00:00Z`);
const format = (d: Date) => d.toISOString().slice(0, 10);

interface Rule {
  freq: string;
  interval: number;
  count: number;
  until: string | null;
  months: number[];
  monthDays: number[];
  position: number | null;
}

const numbers = (value: string, min: number, max: number) =>
  value.split(',').map((v) => {
    const n = Number(v);
    if (!Number.isInteger(n) || n < min || n > max) throw invalid('Invalid recurrence rule.');
    return n;
  });

export function parseRule(line: string): Rule {
  if (!line.startsWith('RRULE:')) throw new UnmodelledError(`the recurrence line "${line}"`);
  const rule: Rule = {
    freq: '',
    interval: 1,
    count: Infinity,
    until: null,
    months: [],
    monthDays: [],
    position: null,
  };
  for (const part of line.slice('RRULE:'.length).split(';')) {
    const [name = '', value = ''] = part.split('=');
    switch (name) {
      case 'FREQ':
        if (!['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY'].includes(value)) {
          throw invalid('Invalid recurrence rule.');
        }
        rule.freq = value;
        break;
      case 'INTERVAL':
        rule.interval = numbers(value, 1, 999)[0]!;
        break;
      case 'COUNT':
        rule.count = numbers(value, 1, 9999)[0]!;
        break;
      case 'UNTIL': {
        const match = /^(\d{4})(\d{2})(\d{2})(T\d{6}Z)?$/.exec(value);
        if (!match) throw invalid('Invalid recurrence rule.');
        rule.until = match.slice(1, 4).join('-');
        break;
      }
      case 'BYMONTH':
        rule.months = numbers(value, 1, 12);
        break;
      case 'BYMONTHDAY':
        rule.monthDays = numbers(value, 1, 31);
        break;
      case 'BYSETPOS':
        rule.position = numbers(value, -366, 366)[0]!;
        break;
      default:
        throw new UnmodelledError(`the recurrence rule part ${name}`);
    }
  }
  if (!rule.freq) throw invalid('Invalid recurrence rule.');
  return rule;
}

/** The dates of a series. A date that does not exist, such as 30 February, is left out. */
export function* occurrences(start: string, line: string): Generator<string> {
  const rule = parseRule(line);
  const first = parse(start);
  const [year, month, day] = [first.getUTCFullYear(), first.getUTCMonth(), first.getUTCDate()];

  const period = (n: number): Date[] => {
    if (rule.freq === 'DAILY' || rule.freq === 'WEEKLY') {
      if (rule.months.length + rule.monthDays.length > 0) {
        throw new UnmodelledError(`BYMONTH or BYMONTHDAY with ${rule.freq}`);
      }
      return [new Date(first.getTime() + n * (rule.freq === 'DAILY' ? 1 : 7) * DAY)];
    }
    if (rule.freq === 'MONTHLY' && rule.months.length > 0) {
      throw new UnmodelledError('BYMONTH with MONTHLY');
    }
    const months =
      rule.freq === 'MONTHLY'
        ? [month + n]
        : (rule.months.length > 0 ? rule.months : [month + 1]).map((m) => n * 12 + m - 1);
    const days = rule.monthDays.length > 0 ? rule.monthDays : [day];
    return months
      .flatMap((m) =>
        days.flatMap((d) => {
          const date = new Date(Date.UTC(year, m, d));
          return date.getUTCDate() === d ? [date] : [];
        }),
      )
      .toSorted((a, b) => a.getTime() - b.getTime());
  };

  let left = rule.count;
  for (let n = 0; n <= HORIZON_YEARS * 366; n += rule.interval) {
    const all = period(n);
    const { position } = rule;
    const chosen =
      position === null ? all : [all.at(position > 0 ? position - 1 : position)].filter((d) => !!d);
    for (const date of chosen) {
      const text = format(date);
      if (text < start) continue;
      if (date.getUTCFullYear() > year + HORIZON_YEARS) return;
      if (left-- <= 0 || (rule.until !== null && text > rule.until)) return;
      yield text;
    }
  }
}
