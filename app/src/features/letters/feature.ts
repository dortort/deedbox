import { defineFeature } from '../../feature.ts';
import { navigate } from '../../shell/router.ts';
import { closeLetters, hasUnsaved } from './sessions.ts';
import { t } from './strings.ts';
import { holdsLetters, isLetter, letterPath, lettersOf, mayWrite } from './which.ts';

const warn = (event: BeforeUnloadEvent) => {
  if (hasUnsaved()) event.preventDefault();
};

export default defineFeature({
  id: 'letters',
  routes: [
    { path: '/letters/:pageId', title: () => t('letter'), load: () => import('./Editor.tsx') },
  ],
  panels: [
    {
      slot: 'page.section',
      id: 'letters',
      order: 150,
      title: () => t('panel'),
      when: ({ vault, page }) =>
        holdsLetters(page) && (mayWrite(vault, page) || lettersOf(vault, page.id).length > 0),
      load: () => import('./LetterPanel.tsx'),
    },
  ],
  actions: [
    {
      target: 'file',
      id: 'edit-letter',
      order: 50,
      title: () => t('editAction'),
      icon: 'edit',
      when: ({ vault, file, page }) =>
        page !== null && page.id === file.pageId && isLetter(file) && mayWrite(vault, page),
      run: ({ file }) => navigate(letterPath(file.pageId ?? '', file.id)),
    },
  ],
  activity: {
    'letter.save': ({ page, title }, v) => {
      const name = title ?? v.model.pages.value.get(page ?? '')?.title;
      return t('didSave', { title: name ?? t('aRecord') });
    },
  },
  start(app) {
    const stopClosing = app.vault.subscribe(closeLetters);
    addEventListener('beforeunload', warn);
    return () => {
      removeEventListener('beforeunload', warn);
      stopClosing();
      closeLetters();
    };
  },
});
