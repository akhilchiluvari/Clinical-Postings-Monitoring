import { Link, Outlet } from '@tanstack/react-router';
import {
  BarChart3,
  Building2,
  CalendarClock,
  CalendarDays,
  ClipboardList,
  GraduationCap,
  LayoutDashboard,
  Network,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { useEffect, useState, type ComponentType, type JSX } from 'react';
import { useResetMockData } from '../../data';
import { formatNowIst } from '../../lib/time';

type NavPath = '/' | '/org' | '/hospitals' | '/shifts' | '/postings' | '/calendar' | '/exceptions' | '/policies' | '/students' | '/reports';

const NAV: { to: NavPath; label: string; icon: ComponentType<{ className?: string }>; exact?: boolean }[] = [
  { to: '/', label: 'Today', icon: LayoutDashboard, exact: true },
  { to: '/org', label: 'Org structure', icon: Network },
  { to: '/hospitals', label: 'Hospitals', icon: Building2 },
  { to: '/shifts', label: 'Shifts', icon: CalendarClock },
  { to: '/postings', label: 'Postings', icon: ClipboardList },
  { to: '/calendar', label: 'Calendar', icon: CalendarDays },
  { to: '/exceptions', label: 'Exceptions', icon: ShieldAlert },
  { to: '/policies', label: 'Policies', icon: ShieldCheck },
  { to: '/students', label: 'Students', icon: GraduationCap },
  { to: '/reports', label: 'Reports', icon: BarChart3 },
];

function IstClock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(timer);
  }, []);
  return <span className="tabular-nums">{formatNowIst(now)}</span>;
}

export function AppShell(): JSX.Element {
  const reset = useResetMockData();

  return (
    <div className="flex h-full">
      <aside className="flex w-60 shrink-0 flex-col bg-sidebar text-sidebar-foreground">
        <div className="px-5 py-5">
          <div className="text-xs font-medium uppercase tracking-widest text-sidebar-muted">Placement Office</div>
          <div className="mt-1 text-lg font-semibold leading-tight">Clinical Postings</div>
        </div>
        <nav className="flex flex-1 flex-col gap-0.5 px-3">
          {NAV.map(({ to, label, icon: Icon, exact }) => (
            <Link
              key={to}
              to={to}
              activeOptions={{ exact: exact ?? false }}
              className="flex items-center gap-3 rounded-md px-3 py-2 text-sm text-sidebar-foreground/85 transition-colors hover:bg-sidebar-accent hover:text-white"
              activeProps={{ className: 'bg-sidebar-accent text-white font-medium' }}
            >
              <Icon className="size-4" />
              {label}
            </Link>
          ))}
        </nav>
        <div className="border-t border-white/10 p-4 text-xs text-sidebar-muted">
          <p>Mock data stored in this browser. No backend connected yet.</p>
          <button
            type="button"
            className="mt-2 inline-flex items-center gap-1.5 text-sidebar-foreground/80 hover:text-white disabled:opacity-50"
            disabled={reset.isPending}
            onClick={() => {
              if (window.confirm('Replace all data in this browser with the placeholder seed data?')) reset.mutate();
            }}
          >
            <RotateCcw className="size-3.5" />
            Reset demo data
          </button>
        </div>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-12 shrink-0 items-center justify-end gap-4 border-b bg-card px-6 text-sm text-muted-foreground">
          <IstClock />
          <span className="rounded-full bg-muted px-2.5 py-0.5 text-xs">Placement Officer</span>
        </header>
        <main className="flex-1 overflow-y-auto px-8 py-6">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
