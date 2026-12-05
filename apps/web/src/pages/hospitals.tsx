import { Link, useNavigate } from '@tanstack/react-router';
import { Plus } from 'lucide-react';
import { useState, type FormEvent, type JSX } from 'react';
import { Badge } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import { Card } from '../components/ui/card';
import { Dialog } from '../components/ui/dialog';
import { Input, Textarea } from '../components/ui/input';
import { Field } from '../components/ui/label';
import { EmptyState, LoadingRows, PageHeader } from '../components/ui/page';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../components/ui/table';
import { useCollection, useCollectionMutations } from '../data';

export function HospitalsPage(): JSX.Element {
  const hospitals = useCollection('hospitals');
  const sites = useCollection('sites');
  const wards = useCollection('wards');
  const [adding, setAdding] = useState(false);

  return (
    <div>
      <PageHeader
        title="Hospitals"
        description="Partner hospitals, their sites (each with a boundary drawn on the map) and wards."
        actions={
          <Button onClick={() => setAdding(true)}>
            <Plus /> Add hospital
          </Button>
        }
      />
      <Card>
        {hospitals.isPending ? (
          <div className="p-4">
            <LoadingRows />
          </div>
        ) : (hospitals.data ?? []).length === 0 ? (
          <EmptyState title="No hospitals yet" className="m-4">
            Add a partner hospital, then draw each site's boundary.
          </EmptyState>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Hospital</TableHead>
                <TableHead>Sites</TableHead>
                <TableHead>Wards</TableHead>
                <TableHead>Boundaries</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {(hospitals.data ?? []).map((hospital) => {
                const hospitalSites = (sites.data ?? []).filter((s) => s.hospitalId === hospital.id);
                const siteIds = new Set(hospitalSites.map((s) => s.id));
                const wardCount = (wards.data ?? []).filter((w) => siteIds.has(w.siteId)).length;
                const drawn = hospitalSites.filter((s) => s.boundary).length;
                return (
                  <TableRow key={hospital.id}>
                    <TableCell>
                      <Link
                        to="/hospitals/$hospitalId"
                        params={{ hospitalId: hospital.id }}
                        className="font-medium text-primary hover:underline"
                      >
                        {hospital.name}
                      </Link>
                      <div className="text-xs text-muted-foreground">{hospital.address}</div>
                    </TableCell>
                    <TableCell>{hospitalSites.length}</TableCell>
                    <TableCell>{wardCount}</TableCell>
                    <TableCell>
                      {hospitalSites.length === 0 ? (
                        <Badge variant="secondary">No sites</Badge>
                      ) : drawn === hospitalSites.length ? (
                        <Badge variant="success">All drawn</Badge>
                      ) : (
                        <Badge variant="warning">
                          {drawn} of {hospitalSites.length} drawn
                        </Badge>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </Card>
      <AddHospitalDialog open={adding} onClose={() => setAdding(false)} />
    </div>
  );
}

function AddHospitalDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { create } = useCollectionMutations('hospitals');
  const siteMutations = useCollectionMutations('sites');
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [address, setAddress] = useState('');
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('Name is required.');
      return;
    }
    const hospital = await create.mutateAsync({ name: name.trim(), address: address.trim(), notes: '' });
    // Every hospital starts with one site so the admin can go straight to drawing its boundary.
    await siteMutations.create.mutateAsync({
      hospitalId: hospital.id,
      name: 'Main campus',
      boundary: null,
      maxAccuracyMarginMeters: 30,
    });
    setName('');
    setAddress('');
    onClose();
    void navigate({ to: '/hospitals/$hospitalId', params: { hospitalId: hospital.id } });
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title="Add hospital"
      description="A first site called “Main campus” is created for you; rename it or add more on the next screen."
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="hospital-form" disabled={create.isPending}>
            Add hospital
          </Button>
        </>
      }
    >
      <form id="hospital-form" className="grid gap-4" onSubmit={submit}>
        <Field label="Name" htmlFor="hospital-name" error={error}>
          <Input id="hospital-name" value={name} onChange={(e) => setName(e.target.value)} autoFocus />
        </Field>
        <Field label="Address" htmlFor="hospital-address">
          <Textarea id="hospital-address" value={address} onChange={(e) => setAddress(e.target.value)} />
        </Field>
      </form>
    </Dialog>
  );
}
