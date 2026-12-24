import type { App } from '../app.ts';
import type { Json } from '../core/json.ts';
import type { OpenVault } from '../vault/open.ts';

/** One question to Google or the browser that no test can answer. A `*.probe.ts` exports a list. */
export interface Probe {
  id: string;
  /** The number of the decision record that relies on the answer, for example '0004'. */
  decision: string;
  title: () => string;
  /** What Run does, and what the person has to do. */
  about: () => string;
  /** A probe without needs is automatic: it runs with all the others at once. */
  needs?: {
    calendar?: true;
    vault?: true;
    /** The label of something to type first. */
    input?: () => string;
    /** Only runs where another person's link has opened the checks. */
    shared?: true;
    /** Somebody has to act: a window opens, or there is something to do elsewhere. */
    person?: true;
  };
  /** Runs inside the click, so that it can open a window. */
  run(c: ProbeContext): Promise<ProbeResult>;
  /** Shown while waiting. When all have an answer, a single no refuses. */
  questions?: readonly ProbeQuestion[];
  /** After the last answer or Clean up, never straight after `run`. Must succeed when repeated. */
  cleanup?(c: ProbeContext): Promise<void>;
}

export interface ProbeQuestion {
  id: string;
  text: () => string;
  /** The label of a choice of hours that goes with a yes. */
  hour?: () => string;
}

export interface ProbeResult {
  outcome: 'confirmed' | 'refused' | 'waiting' | 'failed';
  detail: string;
  /** What Google or the browser answered. It is shown and copied without personal data. */
  data?: Json;
  /** Where to go on, inside the app ('#/checks') or outside. */
  link?: string;
}

export interface ProbeContext {
  app: App;
  vault: OpenVault | null;
  /** What was typed, or ''. */
  input: string;
  /** The file that the link of another person named, or ''. */
  shared: string;
  /** What `keep` was given last, also before a reload. Null at first and after a clean-up. */
  state: Json;
  /** Call it before anything that only `state` can find again. */
  keep: (state: Json) => Promise<void>;
  /** The "Deedbox checks" folder, made at the first call. The clean-up deletes it whole. */
  folder: () => Promise<string>;
  /** Aborted when the person leaves the screen. */
  signal: AbortSignal;
}
