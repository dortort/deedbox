import type { VNode } from 'preact';
import { Button } from '../../ui/Button.tsx';
import { Card } from '../../ui/Card.tsx';
import { install, needsHelp } from './install.ts';
import { t } from './strings.ts';

export default function InstallPanel(): VNode {
  return (
    <Card title={t('install')}>
      <p>{needsHelp() ? t('hintWhy') : t('installWhy')}</p>
      <div>
        <Button icon="download" onClick={() => void install()}>
          {needsHelp() ? t('showMe') : t('install')}
        </Button>
      </div>
    </Card>
  );
}
