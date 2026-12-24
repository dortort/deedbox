import { defineFeature } from '../../feature.ts';
import { navigate } from '../../shell/router.ts';
import { looksLikeQuestion, pendingQuestion } from './question.ts';
import { stopAll } from './sessions.ts';
import { t } from './strings.ts';

export default defineFeature({
  id: 'ask',
  routes: [
    { path: '/ask', title: () => t('title'), load: () => import('./NewChat.tsx') },
    { path: '/ask/:chatId', title: () => t('chat'), load: () => import('./ChatScreen.tsx') },
  ],
  nav: [{ id: 'ask', title: () => t('title'), icon: 'ask', href: '/ask', order: 300 }],
  commands: [
    {
      id: 'ask',
      title: (query) => t('command', { query: query.trim() }),
      when: looksLikeQuestion,
      run(query) {
        pendingQuestion.value = query.trim();
        navigate('/ask');
      },
    },
  ],
  start(app) {
    const stopClosing = app.vault.subscribe(stopAll);
    return () => {
      stopClosing();
      stopAll();
    };
  },
});
