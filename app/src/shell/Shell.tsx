import type { VNode } from 'preact';
import { useLayoutEffect, useRef } from 'preact/hooks';
import { AppContext, useApp } from '../app.ts';
import type { App } from '../app.ts';
import { locale } from '../i18n/messages.ts';
import { Spinner } from '../ui/Spinner.tsx';
import { CreateHousehold } from './createHousehold.tsx';
import { closeDialogs, DialogHost } from './dialogs.tsx';
import { Frame } from './Frame.tsx';
import { HouseholdsContext, useHouseholds } from './households.ts';
import type { Households } from './households.ts';
import { Lazy } from './Lazy.tsx';
import { Plain } from './Plain.tsx';
import { route } from './router.ts';
import { LastScreen, ScreenMark } from './Screen.tsx';
import {
  ChooseHousehold,
  HouseholdMissing,
  NotFound,
  NotShared,
  OpenFailed,
  Ready,
} from './screens.tsx';
import { SignIn } from './SignIn.tsx';
import { t } from './strings.ts';
import { ToastHost } from './toasts.tsx';

function RouteScreen(): VNode {
  const { def, path, params, query } = route.value;
  const vault = useApp().vault.value;
  if (!def) return path === '/' ? <Ready /> : <NotFound path={path} />;
  if (def.needs === 'full' && vault?.role === 'partial') return <NotShared path={path} />;
  return (
    <Lazy
      key={path}
      load={def.load}
      props={{ params, query }}
      after={<ScreenMark id={path} title={def.title()} />}
    />
  );
}

/** Everything that comes before an open household. */
function Entrance(): VNode {
  const state = useApp().auth.state.value;
  const phase = useHouseholds().phase.value;
  if (state.status === 'signed-out') return <SignIn account={null} />;
  switch (phase.kind) {
    case 'looking':
      if (state.status === 'expired') return <SignIn account={state.account} />;
      return <Spinner label={t('opening')} />;
    case 'choose':
      return <ChooseHousehold vaults={phase.vaults} />;
    case 'create':
      return <CreateHousehold vaults={phase.vaults} />;
    case 'missing':
      return <HouseholdMissing {...phase} />;
    case 'failed':
      return <OpenFailed offline={phase.offline} />;
    case 'closed':
    case 'opening':
    case 'open':
      return <Spinner label={t('opening')} />;
  }
}

function Page(): VNode {
  const vault = useApp().vault.value;
  useLayoutEffect(() => closeDialogs, [vault]);
  if (vault) {
    return (
      <Frame vault={vault}>
        <RouteScreen />
      </Frame>
    );
  }
  return <Plain>{route.value.def?.needs === 'none' ? <RouteScreen /> : <Entrance />}</Plain>;
}

export function Shell(p: { app: App; households: Households }): VNode {
  const lastScreenRef = useRef<string | null>(null);
  const language = locale.value;
  useLayoutEffect(() => {
    document.documentElement.lang = language;
  }, [language]);
  return (
    <AppContext.Provider value={p.app}>
      <HouseholdsContext.Provider value={p.households}>
        <LastScreen.Provider value={lastScreenRef}>
          <Page />
          <DialogHost />
          <ToastHost />
        </LastScreen.Provider>
      </HouseholdsContext.Provider>
    </AppContext.Provider>
  );
}
