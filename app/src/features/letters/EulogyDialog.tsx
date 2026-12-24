import type { VNode } from 'preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { activeProvider, AiError } from '../../ai/types.ts';
import type { AiErrorKind, AiProvider } from '../../ai/types.ts';
import { Checkbox } from '../../ui/Checkbox.tsx';
import { FormDialog } from '../../ui/FormDialog.tsx';
import { Select } from '../../ui/Select.tsx';
import { TextArea } from '../../ui/TextArea.tsx';
import { TextInput } from '../../ui/TextInput.tsx';
import { readField } from '../../vault/fieldLock.ts';
import type { Page } from '../../vault/model.ts';
import type { OpenVault } from '../../vault/open.ts';
import {
  draftEulogy,
  factsFor,
  LENGTHS,
  outlineEulogy,
  QUESTIONS,
  serviceFacts,
  subjectNamed,
  subjects,
  TONES,
} from './eulogy.ts';
import type { Brief, Fact, Length, Tone } from './eulogy.ts';
import { t } from './strings.ts';
import styles from './letters.module.css';

const TONE_LABELS = {
  warm: 'toneWarm',
  light: 'toneLight',
  formal: 'toneFormal',
  spiritual: 'toneSpiritual',
} as const;
const LENGTH_LABELS = {
  short: 'lengthShort',
  medium: 'lengthMedium',
  long: 'lengthLong',
} as const;
const FAILURES = {
  key: 'aiKey',
  'browser-blocked': 'aiBlocked',
  refused: 'aiRefused',
  'too-long': 'aiTooLong',
  rate: 'aiRate',
  offline: 'aiOffline',
  'bad-output': 'draftFailed',
} as const satisfies Record<AiErrorKind, string>;
const RECIPIENTS = {
  anthropic: 'providerAnthropic',
  openai: 'providerOpenai',
  openrouter: 'providerOpenrouter',
  custom: 'providerCustom',
} as const;

function whereItGoes(provider: AiProvider | null): string {
  if (!provider) return t('noProvider');
  const { id } = provider;
  if (id === 'chrome' || id === 'webgpu') return t('staysHere');
  return t('sends', { provider: t(RECIPIENTS[id]) });
}

const textOf = (page: Page, key: string) => {
  const read = readField(page, key);
  return read.state === 'value' && typeof read.v === 'string' ? read.v : '';
};

const STEPS = ['about', 'questions', 'facts'] as const;

export default function EulogyDialog(p: {
  vault: OpenVault;
  page: Page;
  close: (made: { text: string; isDraft: boolean } | null) => void;
}): VNode {
  const { close, page, vault } = p;
  const provider = activeProvider.value;
  const [at, setAt] = useState(0);
  const [brief, setBrief] = useState<Omit<Brief, 'facts'>>(() => ({
    name: textOf(page, 'about'),
    speaker: textOf(page, 'speaker'),
    bond: '',
    tone: 'warm',
    length: 'medium',
    answers: { nature: '', story: '', loved: '', taught: '', missed: '' },
  }));
  /** Undefined until somebody chooses, and until then the one with the name. */
  const [chosen, setChosen] = useState<string>();
  const [marks, setMarks] = useState<ReadonlyMap<string, boolean>>(new Map());
  const [isNameMissing, setNameMissing] = useState(false);
  const [failure, setFailure] = useState(t('draftFailed'));
  /** Going back from a draft starts a new form, without the message or the wait of that draft. */
  const [form, setForm] = useState(0);
  const abortRef = useRef<AbortController | null>(null);
  const formRef = useRef<HTMLDivElement>(null);
  useEffect(() => () => abortRef.current?.abort(), []);
  useEffect(() => {
    if (at > 0) formRef.current?.querySelector<HTMLElement>('textarea, input, [tabindex]')?.focus();
  }, [at]);

  const people = subjects(vault);
  const recordId = chosen ?? subjectNamed(vault, brief.name)?.id ?? '';
  const facts = useMemo((): Fact[] => {
    const about = vault.model.pages.peek().get(recordId);
    return [...(about ? factsFor(vault, about) : []), ...serviceFacts(page)];
  }, [vault, page, recordId]);
  const isMarked = (fact: Fact) => marks.get(fact.id) ?? fact.isOwn;
  const change = (part: Partial<typeof brief>) => setBrief((old) => ({ ...old, ...part }));

  const step = STEPS[at];
  const isLast = at === STEPS.length - 1;
  const submit = async () => {
    if (!isLast) return setAt(at + 1);
    const full = { ...brief, name: brief.name.trim(), facts: facts.filter(isMarked) };
    if (!provider) return close({ text: outlineEulogy(full), isDraft: false });
    const abort = new AbortController();
    abortRef.current = abort;
    try {
      const text = await draftEulogy(provider, full, abort.signal);
      close({ text, isDraft: true });
    } catch (error) {
      if (abort.signal.aborted) return;
      setFailure(t(error instanceof AiError ? FAILURES[error.kind] : 'draftFailed'));
      throw error;
    }
  };
  const back = {
    label: t('back'),
    run: () => {
      if (abortRef.current) setForm(form + 1);
      abortRef.current?.abort();
      abortRef.current = null;
      setAt(at - 1);
    },
  };

  return (
    <FormDialog
      key={form}
      title={t('draftTitle')}
      size="medium"
      submit={isLast ? t(provider ? 'makeDraft' : 'makeOutline') : t('next')}
      failed={failure}
      validate={() => {
        const isMissing = !brief.name.trim();
        setNameMissing(isMissing);
        if (isMissing) formRef.current?.querySelector('input')?.focus();
        return !isMissing;
      }}
      onSubmit={submit}
      onClose={() => close(null)}
      {...(at > 0 && { back })}
    >
      <div ref={formRef} class={styles.form}>
        {step === 'about' && (
          <>
            <TextInput
              label={t('about')}
              required
              error={isNameMissing && !brief.name.trim() ? t('aboutNeeded') : null}
              value={brief.name}
              onChange={(name) => change({ name })}
            />
            {people.length > 0 && (
              <Select
                label={t('record')}
                help={t('recordHelp')}
                value={recordId}
                options={[
                  { value: '', label: t('noRecord') },
                  ...people.map(({ id, title }) => ({ value: id, label: title })),
                ]}
                onChange={setChosen}
              />
            )}
            <TextInput
              label={t('speaker')}
              value={brief.speaker}
              onChange={(speaker) => change({ speaker })}
            />
            <TextInput
              label={t('bond')}
              help={t('bondHelp')}
              value={brief.bond}
              onChange={(bond) => change({ bond })}
            />
            {provider && (
              <div class={styles.pair}>
                <Select
                  label={t('tone')}
                  required
                  value={brief.tone}
                  options={TONES.map((tone) => ({ value: tone, label: t(TONE_LABELS[tone]) }))}
                  onChange={(tone) => change({ tone: tone as Tone })}
                />
                <Select
                  label={t('length')}
                  required
                  value={brief.length}
                  options={(Object.keys(LENGTHS) as Length[]).map((length) => ({
                    value: length,
                    label: t(LENGTH_LABELS[length]),
                  }))}
                  onChange={(length) => change({ length: length as Length })}
                />
              </div>
            )}
          </>
        )}
        {step === 'questions' && (
          <>
            <p>{t('questionsHelp')}</p>
            {QUESTIONS.map((question) => (
              <TextArea
                key={question}
                label={t(question)}
                rows={2}
                value={brief.answers[question]}
                onChange={(text) => change({ answers: { ...brief.answers, [question]: text } })}
              />
            ))}
          </>
        )}
        {step === 'facts' && (
          <>
            {facts.length > 0 ? (
              <fieldset class={styles.facts}>
                <legend>{t('factsTitle')}</legend>
                <p class={styles.muted}>{t('factsHelp')}</p>
                {facts.map((fact) => (
                  <Checkbox
                    key={fact.id}
                    label={t('factLine', { label: fact.label, value: fact.value })}
                    checked={isMarked(fact)}
                    onChange={(isOn) => setMarks(new Map(marks).set(fact.id, isOn))}
                  />
                ))}
              </fieldset>
            ) : (
              <p tabIndex={-1}>{t('noFacts')}</p>
            )}
            <p>{whereItGoes(provider)}</p>
          </>
        )}
      </div>
    </FormDialog>
  );
}
