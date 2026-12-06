import { createRootRoute, createRoute, createRouter, lazyRouteComponent } from '@tanstack/react-router';
import { AppShell } from './components/layout/app-shell';
import { CalendarPage } from './pages/calendar';
import { ExceptionsPage } from './pages/exceptions';
import { HospitalsPage } from './pages/hospitals';
import { NotFoundPage } from './pages/not-found';
import { OrgPage } from './pages/org';
import { PoliciesPage } from './pages/policies';
import { PostingsPage } from './pages/postings';
import { ReportsPage } from './pages/reports';
import { ShiftsPage } from './pages/shifts';
import { StudentsImportPage } from './pages/students-import';
import { StudentsPage } from './pages/students';
import { TodayPage } from './pages/today';

const rootRoute = createRootRoute({ component: AppShell, notFoundComponent: NotFoundPage });

const todayRoute = createRoute({ getParentRoute: () => rootRoute, path: '/', component: TodayPage });
const orgRoute = createRoute({ getParentRoute: () => rootRoute, path: '/org', component: OrgPage });
const hospitalsRoute = createRoute({ getParentRoute: () => rootRoute, path: '/hospitals', component: HospitalsPage });
const hospitalDetailRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/hospitals/$hospitalId',
  // MapLibre and Terra Draw are large; load them only when a hospital is opened.
  component: lazyRouteComponent(() => import('./pages/hospital-detail'), 'HospitalDetailPage'),
});
const shiftsRoute = createRoute({ getParentRoute: () => rootRoute, path: '/shifts', component: ShiftsPage });
const postingsRoute = createRoute({ getParentRoute: () => rootRoute, path: '/postings', component: PostingsPage });
const calendarRoute = createRoute({ getParentRoute: () => rootRoute, path: '/calendar', component: CalendarPage });
const exceptionsRoute = createRoute({ getParentRoute: () => rootRoute, path: '/exceptions', component: ExceptionsPage });
const policiesRoute = createRoute({ getParentRoute: () => rootRoute, path: '/policies', component: PoliciesPage });
const studentsRoute = createRoute({ getParentRoute: () => rootRoute, path: '/students', component: StudentsPage });
const studentsImportRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/students/import',
  component: StudentsImportPage,
});
const reportsRoute = createRoute({ getParentRoute: () => rootRoute, path: '/reports', component: ReportsPage });

const routeTree = rootRoute.addChildren([
  todayRoute,
  orgRoute,
  hospitalsRoute,
  hospitalDetailRoute,
  shiftsRoute,
  postingsRoute,
  calendarRoute,
  exceptionsRoute,
  policiesRoute,
  studentsRoute,
  studentsImportRoute,
  reportsRoute,
]);

export const router = createRouter({ routeTree, defaultPreload: 'intent' });

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}
