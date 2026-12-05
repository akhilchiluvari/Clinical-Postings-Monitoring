import { FileSpreadsheet, FileText } from 'lucide-react';
import { useMemo, useState, type JSX } from 'react';
import { Button } from '../components/ui/button';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '../components/ui/card';
import { Input, Select } from '../components/ui/input';
import { Field } from '../components/ui/label';
import { Notice, PageHeader } from '../components/ui/page';
import { useCollection } from '../data';
import { buildOrgTree, flattenOrgTree } from '../lib/org-tree';
import { addDays, formatIsoDate, todayIst } from '../lib/time';

const PRESETS = [
  { label: 'Last 7 days', days: 7 },
  { label: 'Last 30 days', days: 30 },
  { label: 'Last 90 days', days: 90 },
];

export function ReportsPage(): JSX.Element {
  const today = todayIst();
  const [from, setFrom] = useState(addDays(today, -6));
  const [to, setTo] = useState(today);
  const [unitId, setUnitId] = useState('');
  const [hospitalId, setHospitalId] = useState('');
  const orgUnits = useCollection('orgUnits');
  const hospitals = useCollection('hospitals');
  const flatUnits = useMemo(() => flattenOrgTree(buildOrgTree(orgUnits.data ?? [])), [orgUnits.data]);

  const rangeError = !from || !to ? 'Pick both dates.' : from > to ? 'The start date must be on or before the end date.' : null;

  return (
    <div>
      <PageHeader title="Reports" description="Attendance summaries for a date range, exported as Excel or PDF." />
      <Card className="max-w-3xl">
        <CardHeader>
          <CardTitle>Attendance summary</CardTitle>
          <CardDescription>Dates are India Standard Time calendar days.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4">
          <div className="flex flex-wrap gap-2">
            {PRESETS.map((p) => (
              <Button
                key={p.days}
                size="sm"
                variant="outline"
                onClick={() => {
                  setFrom(addDays(today, -(p.days - 1)));
                  setTo(today);
                }}
              >
                {p.label}
              </Button>
            ))}
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="From" htmlFor="r-from">
              <Input id="r-from" type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} />
            </Field>
            <Field label="To" htmlFor="r-to">
              <Input id="r-to" type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} />
            </Field>
            <Field label="Org unit" htmlFor="r-unit">
              <Select id="r-unit" value={unitId} onChange={(e) => setUnitId(e.target.value)}>
                <option value="">All students</option>
                {flatUnits.map(({ unit, depth }) => (
                  <option key={unit.id} value={unit.id}>
                    {'  '.repeat(depth)}
                    {unit.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Hospital" htmlFor="r-hospital">
              <Select id="r-hospital" value={hospitalId} onChange={(e) => setHospitalId(e.target.value)}>
                <option value="">All hospitals</option>
                {(hospitals.data ?? []).map((h) => (
                  <option key={h.id} value={h.id}>
                    {h.name}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          {rangeError ? (
            <Notice tone="error">{rangeError}</Notice>
          ) : (
            <p className="text-sm text-muted-foreground">
              {formatIsoDate(from)} to {formatIsoDate(to)}
            </p>
          )}
        </CardContent>
        <CardFooter className="flex-wrap">
          <Button disabled title="Coming soon: generated in the browser with ExcelJS">
            <FileSpreadsheet /> Download Excel
          </Button>
          <Button variant="outline" disabled title="Coming soon: generated in the browser with pdfmake">
            <FileText /> Download PDF
          </Button>
          <span className="text-xs text-muted-foreground">
            Not built yet. Reports will read the daily summary table and be generated in the browser (ExcelJS for .xlsx, pdfmake for PDF).
          </span>
        </CardFooter>
      </Card>
    </div>
  );
}
