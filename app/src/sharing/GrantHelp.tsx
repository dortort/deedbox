import type { VNode } from 'preact';
import { buttonClass, Button } from '../ui/Button.tsx';
import { Dialog } from '../ui/Dialog.tsx';
import { Icon } from '../ui/Icon.tsx';
import type { Place } from './places.ts';
import { t } from './strings.ts';
import styles from './sharing.module.css';

/** The other ways to a document when Google's file picker does not help. */
export default function GrantHelp(p: {
  places: Place[];
  /** The title of a record, if this person can see it already. */
  titleOf: (pageId: string) => string | undefined;
  /** 'browse': open the picker on the folder instead. It cannot open above this dialog. */
  close: (result: 'browse' | null) => void;
}): VNode {
  const { places, titleOf } = p;
  const label = ({ kind, pageId }: Place, n: number) => {
    if (kind === 'household') return t('helpHousehold');
    const title = pageId === null ? undefined : titleOf(pageId);
    return title ?? (kind === 'folder' ? t('helpFolder', { n }) : t('helpFile', { n }));
  };
  return (
    <Dialog title={t('helpTitle')} onClose={() => p.close(null)}>
      <div class={styles.help}>
        <p>{t('helpIntro')}</p>
        <section>
          <h3>{t('helpFolderFirst')}</h3>
          <p>{t('helpBrowseWhy')}</p>
          <Button icon="folder" onClick={() => p.close('browse')}>
            {t('helpBrowse')}
          </Button>
        </section>
        <section>
          <h3>{t('helpOpenWith')}</h3>
          <ol>
            <li>{t('helpOpenWith1')}</li>
            <li>{t('helpOpenWith2')}</li>
            <li>{t('helpOpenWith3')}</li>
          </ol>
        </section>
        {places.length > 0 && (
          <section>
            <h3>{t('helpLinks')}</h3>
            <p>{t('helpLinksWhy')}</p>
            <ul class={styles.links}>
              {places.map((place, i) => (
                <li key={place.id}>
                  <a href={place.url} target="_blank" rel="noopener" class={buttonClass('quiet')}>
                    <Icon name="external" />
                    {label(place, i + 1)}
                  </a>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </Dialog>
  );
}
