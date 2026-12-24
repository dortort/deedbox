import { config } from './config.ts';
import { launch, parseLaunch } from './shell/launch.ts';
import { narrowedPolicy } from './shell/policy.ts';
import { showNotice } from './shell/notice.ts';
import { t } from './shell/strings.ts';
import { applyStoredTheme } from './shell/theme.ts';
import './ui/tokens.css';
import './ui/picker.css';

const root = document.querySelector('#app') ?? document.body;

function narrowConnections(): void {
  const policy = document.createElement('meta');
  policy.httpEquiv = 'Content-Security-Policy';
  policy.content = narrowedPolicy(localStorage.getItem('deedbox.ai'), {
    gmail: config.gmailImport,
    aiEndpoint: config.aiEndpoint,
  });
  document.head.append(policy);
}

/** The address must not keep it: a reload would open the same files again. */
function takeLaunch(): void {
  launch.value = parseLaunch(location.search);
  const query = new URLSearchParams(location.search);
  if (!query.has('state')) return;
  query.delete('state');
  const rest = query.size > 0 ? `?${query}` : '';
  history.replaceState(null, '', location.pathname + rest + location.hash);
}

// Another site could lay its own page over a framed app and collect clicks meant for it.
if (window.top !== window.self) {
  const link = document.createElement('a');
  link.href = location.href;
  link.target = '_blank';
  link.rel = 'noopener';
  link.textContent = t('framedOpen');
  showNotice(root, { text: t('framed'), action: link });
} else {
  try {
    applyStoredTheme();
    narrowConnections();
    takeLaunch();
    const { boot } = await import('./boot.ts');
    await boot(root);
  } catch (error) {
    console.error(error);
    const reload = document.createElement('button');
    reload.textContent = t('reload');
    reload.addEventListener('click', () => location.reload());
    showNotice(root, { title: t('bootFailed'), text: t('bootFailedHelp'), action: reload });
  }
}
