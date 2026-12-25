import type { VNode } from 'preact';
import { useLayoutEffect, useRef } from 'preact/hooks';
import { AppContext, useApp } from '../app.ts';
import type { App } from '../app.ts';
import { locale } from '../i18n/messages.ts';
import { EntranceBanners } from './Banners.tsx';
import { CreateHousehold } from './createHousehold.tsx';
import { closeDialogs, DialogHost } from './dialogs.tsx';
import { Frame } from './Frame.tsx';
import { HouseholdsContext, useHouseholds } from './households.ts';
import type { Households } from './households.ts';
import { Lazy } from './Lazy.tsx';
import { Plain } from './Plain.tsx';
import { route } from './router.ts';
import { LastScreen, ScreenMark } from './Screen.tsx';
import { ChooseHousehold, HouseholdMissing, NotFound, NotShared, OpenFailed } from './screens.tsx';
import { SignedIn } from './SignedIn.tsx';
import { ToastHost } from './toasts.tsx';

function RouteScreen(): VNode {
  const { def, path, params, query } = route.value;
  const vault = useApp().vault.value;
  if (!def) return <NotFound path={path} />;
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

function NoHousehold(): VNode | null {
  const phase = useHouseholds().phase.value;
  switch (phase.kind) {
    case 'choose':
      return <ChooseHousehold vaults={phase.vaults} />;
    case 'create':
      return <CreateHousehold vaults={phase.vaults} />;
    case 'missing':
      return <HouseholdMissing {...phase} />;
    case 'failed':
      return <OpenFailed offline={phase.offline} />;
    case 'closed':
    case 'looking':
    case 'opening':
    case 'open':
      return null;
  }
}

/** Everything that comes before an open household. */
function Entrance(): VNode {
  return (
    <SignedIn>
      <EntranceBanners />
      <NoHousehold />
    </SignedIn>
  );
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

export function Shell(p: {
  app: App;
  households: Households;
  /** What was shown in its place, so that the first screen takes the focus from it. */
  after?: string;
}): VNode {
  const lastScreenRef = useRef<string | null>(p.after ?? null);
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
