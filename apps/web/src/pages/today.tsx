import { dayOfWeek } from '@cpm/shared';
import { Link } from '@tanstack/react-router';
import { AlertTriangle, Building2, CheckCircle2, Users } from 'lucide-react';
import type { ComponentType, JSX, ReactNode } from 'react';
import { Badge } from '../components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/ui/card';
import { Notice, PageHeader } from '../components/ui/page';
import { useCollection, type Posting } from '../data';
import { subtreeIds } from '../lib/org-tree';
import { DAY_LABELS, formatIsoDate, formatTimeOfDay, todayIst } from '../lib/time';

function StatCard({
  label,
  value,
  hint,
  icon: Icon,
}: {
  label: string;
  value: ReactNode;
  hint: ReactNode;
  icon: ComponentType<{ className?: string }>;
}) {
  return (
    <Card>
      <CardHeader className="flex-row items-center justify-between pb-2">
        <CardDescription className="font-medium text-foreground">{label}</CardDescription>
        <Icon className="size-4 text-muted-foreground" />
      </CardHeader>
      <CardContent>
        <div className="text-3xl font-semibold tabular-nums">{value}</div>
        <p className="mt-1 text-xs text-muted-foreground">{hint}</p>
      </CardContent>
    </Card>
  );
}

function isActiveOn(posting: Posting, date: string) {
  return posting.startDate <= date && date <= posting.endDate;
}

export function TodayPage(): JSX.Element {
  const today = todayIst();
  const postings = useCollection('postings');
  const students = useCollection('students');
  const orgUnits = useCollection('orgUnits');
  const hospitals = useCollection('hospitals');
  const shifts = useCollection('shiftTemplates');
  const sites = useCollection('sites');

  const activePostings = (postings.data ?? []).filter((p) => isActiveOn(p, today));
  const weekday = dayOfWeek(today);

  // Students covered by today's postings (batch postings expand to every unit below the batch).
  const scheduledStudentIds = new Set<string>();
  for (const posting of activePostings) {
    const shift = shifts.data?.find((s) => s.id === posting.shiftTemplateId);
    if (shift && !shift.daysOfWeek.includes(weekday)) continue;
    if (posting.target.kind === 'student') {
      scheduledStudentIds.add(posting.target.studentId);
    } else {
      const units = new Set(subtreeIds(orgUnits.data ?? [], posting.target.orgUnitId));
      for (const s of students.data ?? []) if (units.has(s.orgUnitId) && s.status === 'active') scheduledStudentIds.add(s.id);
    }
  }
  const sitesWithoutBoundary = (sites.data ?? []).filter((s) => !s.boundary).length;

  return (
    <div>
      <PageHeader
        title="Today"
        description={`${formatIsoDate(today)} (${DAY_LABELS[weekday]}), India Standard Time. Live attendance appears here once the backend is connected.`}
      />

      {sitesWithoutBoundary > 0 ? (
        <Notice tone="warning" className="mb-4">
          {sitesWithoutBoundary} hospital site{sitesWithoutBoundary === 1 ? ' has' : 's have'} no boundary yet. Students can't
          check in there until one is drawn —{' '}
          <Link to="/hospitals" className="font-medium text-primary hover:underline">
            open Hospitals
          </Link>
          .
        </Notice>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Scheduled today" value={scheduledStudentIds.size} hint="Students with a posting and a shift today" icon={Users} />
        <StatCard label="Checked in" value="—" hint="Needs backend (daily_attendance)" icon={CheckCircle2} />
        <StatCard label="Flagged for review" value="—" hint="Needs backend (review queue)" icon={AlertTriangle} />
        <StatCard
          label="Hospitals in use"
          value={new Set(activePostings.map((p) => p.hospitalId)).size}
          hint={`of ${hospitals.data?.length ?? 0} configured`}
          icon={Building2}
        />
      </div>

      <Card className="mt-6">
        <CardHeader>
          <CardTitle>Active postings</CardTitle>
          <CardDescription>Postings whose date range includes today.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-2">
          {activePostings.length === 0 ? (
            <p className="text-sm text-muted-foreground">No postings are active today.</p>
          ) : (
            activePostings.map((posting) => {
              const hospital = hospitals.data?.find((h) => h.id === posting.hospitalId);
              const shift = shifts.data?.find((s) => s.id === posting.shiftTemplateId);
              const t = posting.target;
              const target =
                t.kind === 'orgUnit'
                  ? orgUnits.data?.find((u) => u.id === t.orgUnitId)?.name
                  : students.data?.find((s) => s.id === t.studentId)?.fullName;
              return (
                <div key={posting.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border px-3 py-2 text-sm">
                  <div>
                    <span className="font-medium">{target ?? 'Unknown'}</span>
                    <span className="text-muted-foreground"> at </span>
                    <span className="font-medium">{hospital?.name ?? 'Unknown hospital'}</span>
                  </div>
                  <div className="flex items-center gap-2 text-muted-foreground">
                    {shift ? (
                      <Badge variant="secondary">
                        {shift.name}: {formatTimeOfDay(shift.startTime)} – {formatTimeOfDay(shift.endTime)}
                      </Badge>
                    ) : null}
                    <span>
                      {formatIsoDate(posting.startDate)} → {formatIsoDate(posting.endDate)}
                    </span>
                  </div>
                </div>
              );
            })
          )}
          <p className="pt-2 text-xs text-muted-foreground">
            Postings editor is not built yet; postings come from the placeholder seed data.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
