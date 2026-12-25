import type { VNode } from 'preact';
import { useState } from 'preact/hooks';
import { normaliseRule } from '../../gmail/match.ts';
import { saveRules } from '../../gmail/rules.ts';
import type { Rules } from '../../gmail/rules.ts';
import { t } from '../../gmail/strings.ts';
import { gmailToken } from '../../google/gmailSessions.ts';
import { DateInput } from '../../ui/DateInput.tsx';
import { FormDialog } from '../../ui/FormDialog.tsx';
import { RadioCards } from '../../ui/RadioCards.tsx';
import { TextArea } from '../../ui/TextArea.tsx';
import type { GmailSettings } from '../../vault/formats.ts';
import type { OpenVault } from '../../vault/open.ts';
import styles from './gmail.module.css';

const MAX_SENDERS = 200;

type LookBack = 'year' | 'years' | 'range' | 'new';

function choiceOf({ lookBack }: Rules): LookBack {
  if (lookBack.mode === 'years') return lookBack.years === 1 ? 'year' : 'years';
  return lookBack.mode;
}

interface Senders {
  rules: string[];
  error: string | null;
}

function readSenders(text: string): Senders {
  const rules = new Set<string>();
  for (const entry of text.split(/[\n,;]/).map((line) => line.trim())) {
    if (!entry) continue;
    const rule = normaliseRule(entry);
    if (rule === null) return { rules: [], error: t('sendersWrong', { text: entry }) };
    rules.add(rule);
  }
  const error = rules.size > MAX_SENDERS ? t('sendersTooMany', { n: MAX_SENDERS }) : null;
  return { rules: [...rules], error };
}

/** What to import from one account. Closes with true once the rules are saved. */
export default function RulesDialog(p: {
  vault: OpenVault;
  email: string;
  /** Missing for an account that is new. */
  settings: GmailSettings | undefined;
  close: (isSaved: true | null) => void;
}): VNode {
  const { app, id } = p.vault;
  const { close, email, settings } = p;
  const past = settings?.lookBack.mode === 'range' ? settings.lookBack : { from: '', to: '' };
  const [lookBack, setLookBack] = useState<LookBack>(settings ? choiceOf(settings) : 'year');
  const [from, setFrom] = useState(past.from);
  const [to, setTo] = useState(past.to);
  const [mode, setMode] = useState(settings?.list.mode ?? 'allow');
  const [text, setText] = useState(settings?.list.senders.join('\n') ?? '');
  const [isChecked, setChecked] = useState(false);

  const senders = readSenders(text);
  const isRange = lookBack === 'range';
  const fromError = isRange && !from ? t('rangeNeeded') : null;
  const toError = !isRange ? null : !to ? t('rangeNeeded') : to < from ? t('rangeOrder') : null;
  const shown = (error: string | null) => (isChecked ? error : null);

  const save = async () => {
    const back: Record<LookBack, Rules['lookBack']> = {
      year: { mode: 'years', years: 1 },
      years: { mode: 'years', years: 2 },
      range: { mode: 'range', from, to },
      new: { mode: 'new' },
    };
    const list = { mode, senders: senders.rules };
    await saveRules(app, id, email, { lookBack: back[lookBack], list });
    close(true);
  };
  return (
    <FormDialog
      title={t('rulesTitle', { email })}
      submit={gmailToken(app, email) === null ? t('save') : t('saveAndImport')}
      failed={t('rulesFailed')}
      validate={() => {
        setChecked(true);
        return !fromError && !toError && !senders.error;
      }}
      onSubmit={save}
      onClose={() => close(null)}
    >
      <RadioCards
        legend={t('listLegend')}
        value={mode}
        options={[
          { value: 'allow', label: t('listAllow'), help: t('listAllowHelp') },
          { value: 'block', label: t('listBlock'), help: t('listBlockHelp') },
        ]}
        onChange={setMode}
      />
      <TextArea
        label={t('senders')}
        help={t('sendersHelp')}
        error={shown(senders.error)}
        rows={4}
        autocapitalize="off"
        spellcheck={false}
        value={text}
        onChange={setText}
      />
      <RadioCards
        legend={t('lookBackLegend')}
        value={lookBack}
        options={[
          { value: 'year', label: t('lookBackYear'), help: t('lookBackYearHelp') },
          { value: 'years', label: t('lookBackYears'), help: t('lookBackYearsHelp') },
          { value: 'range', label: t('lookBackRange'), help: t('lookBackRangeHelp') },
          { value: 'new', label: t('lookBackNew'), help: t('lookBackNewHelp') },
        ]}
        onChange={setLookBack}
      />
      {isRange && (
        <div class={styles.range}>
          <DateInput
            label={t('rangeFrom')}
            required
            error={shown(fromError)}
            value={from}
            onChange={setFrom}
          />
          <DateInput
            label={t('rangeTo')}
            required
            error={shown(toError)}
            value={to}
            onChange={setTo}
          />
        </div>
      )}
    </FormDialog>
  );
}
