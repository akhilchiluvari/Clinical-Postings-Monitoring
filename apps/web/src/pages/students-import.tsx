import { Link } from '@tanstack/react-router';
import { ArrowLeft, Download, Upload } from 'lucide-react';
import { useMemo, type JSX } from 'react';
import { Badge } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/ui/card';
import { Notice, PageHeader } from '../components/ui/page';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../components/ui/table';
import { useCollection } from '../data';
import { orgPath } from '../lib/org-tree';

interface TemplateColumn {
  key: string;
  description: string;
  required: boolean;
}

function csvEscape(value: string) {
  return /[",\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

export function StudentsImportPage(): JSX.Element {
  const orgUnits = useCollection('orgUnits');
  const customFields = useCollection('customFields');
  const units = orgUnits.data ?? [];

  // Students usually sit on leaf units (batches); list those as the valid values.
  const leafUnits = useMemo(() => units.filter((u) => !units.some((c) => c.parentId === u.id)), [units]);

  const columns: TemplateColumn[] = [
    { key: 'roll_number', description: 'Unique roll number; the student signs in with it.', required: true },
    { key: 'full_name', description: 'As it should appear on reports.', required: true },
    { key: 'batch', description: 'Exactly one of the batch names listed below.', required: true },
    { key: 'date_of_birth', description: 'YYYY-MM-DD. Used to detect under-18 students who need guardian consent.', required: false },
    { key: 'phone', description: 'Optional.', required: false },
    { key: 'email', description: 'Optional.', required: false },
    ...(customFields.data ?? []).map((f) => ({
      key: f.key,
      description: `Custom field “${f.label}” (${f.type}${f.type === 'select' ? `: ${f.options.join(', ')}` : ''}).`,
      required: f.required,
    })),
  ];

  const downloadCsv = () => {
    const header = columns.map((c) => c.key).join(',');
    const example = columns
      .map((c) => (c.key === 'batch' ? csvEscape(leafUnits[0] ? orgPath(units, leafUnits[0].id) : '') : ''))
      .join(',');
    const blob = new Blob([`${header}\n${example}\n`], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'student-import-template.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div>
      <Link to="/students" className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> Students
      </Link>
      <PageHeader
        title="Import students"
        description="Add many students at once from a spreadsheet (.xlsx or .csv)."
        actions={
          <>
            <Button variant="outline" onClick={downloadCsv}>
              <Download /> Download template (.csv)
            </Button>
            <Button disabled title="Not built yet">
              <Upload /> Upload file
            </Button>
          </>
        }
      />
      <Notice className="mb-6">
        Upload isn't built yet. When it is, every row is checked first (missing fields, duplicate roll numbers, unknown batch) and the
        errors are shown before anything is saved. The .xlsx template will be generated with ExcelJS; the CSV template above already
        reflects your current org tree and custom fields.
      </Notice>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Template columns</CardTitle>
            <CardDescription>Generated from your custom fields. Column names must match exactly.</CardDescription>
          </CardHeader>
          <CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Column</TableHead>
                  <TableHead>Notes</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {columns.map((c) => (
                  <TableRow key={c.key}>
                    <TableCell className="font-mono text-xs">
                      {c.key} {c.required ? <Badge variant="default">required</Badge> : null}
                    </TableCell>
                    <TableCell className="text-muted-foreground">{c.description}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Valid batch values</CardTitle>
            <CardDescription>From the Org structure page. Rename or add units there.</CardDescription>
          </CardHeader>
          <CardContent>
            {leafUnits.length === 0 ? (
              <p className="text-sm text-muted-foreground">No units yet.</p>
            ) : (
              <ul className="grid gap-1 text-sm">
                {leafUnits.map((u) => (
                  <li key={u.id} className="rounded border px-2 py-1 font-mono text-xs">
                    {orgPath(units, u.id)}
                  </li>
                ))}
              </ul>
            )}
            <p className="mt-4 text-xs text-muted-foreground">
              A starter template for collecting data now is in the repo at templates/student-import-template.xlsx.
            </p>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
