import { useEffect, useState } from 'react';
import { AuthProvider, useAuth } from './auth/roles';
import { StoreProvider, useStore } from './api/store';
import { ToastProvider, useOccupancyNotifier } from './notify/notify';
import { AppShell, NAV, type ScreenId } from './ui/AppShell';
import { Toaster } from './ui/Toaster';
import { GateView } from './screens/GateView';
import { LiveLot, Peaks } from './screens/LiveLot';
import { EventLog } from './screens/EventLog';
import { Users } from './screens/Users';
import { AccessControl } from './screens/AccessControl';
import { CampusCalendar } from './screens/CampusCalendar';
import { Profile } from './screens/Profile';
import { Alerts, Operations, SystemActivity } from './screens/Operations';
import { Settings } from './screens/Settings';
import { Empty } from './ui/primitives';

function LiveStatus() {
  const { status } = useStore();
  return (
    <span role="status" className="text-caption text-textMuted">
      {status}
    </span>
  );
}

function Router() {
  const { lot, report, bench } = useStore();
  const { canPage, role } = useAuth();
  const [screen, setScreen] = useState<ScreenId>('gate');

  // If a role loses access to the current page — access control edited, or the
  // preview role changed — fall back to the first page it can actually open.
  useEffect(() => {
    if (!canPage(screen)) {
      const first = NAV.find((n) => canPage(n.id));
      if (first) setScreen(first.id);
    }
  }, [canPage, screen, role]);

  useOccupancyNotifier(
    lot?.free,
    lot?.capacity,
    !bench && !report && (role === 'student' || role === 'visitor' || role === 'officer'),
  );

  const body = (() => {
    if (!canPage(screen)) {
      return <Empty>This page is not available for your role.</Empty>;
    }
    switch (screen) {
      case 'gate':
        return <GateView />;
      case 'live':
        return <LiveLot />;
      case 'peaks':
        return <Peaks />;
      case 'calendar':
        return <CampusCalendar />;
      case 'events':
        return <EventLog />;
      case 'users':
        return <Users />;
      case 'access':
        return <AccessControl />;
      case 'profile':
        return <Profile />;
      case 'operations':
        return <Operations />;
      case 'settings':
        return <Settings />;
      default:
        return null;
    }
  })();

  return (
    <AppShell screen={screen} onNavigate={setScreen} statusSlot={<LiveStatus />}>
      <SystemActivity />
      {role === 'admin' && screen !== 'operations' && (
        <Alerts open={() => setScreen('operations')} />
      )}
      {body}
    </AppShell>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <StoreProvider>
        <ToastProvider>
          <Router />
          <Toaster />
        </ToastProvider>
      </StoreProvider>
    </AuthProvider>
  );
}
