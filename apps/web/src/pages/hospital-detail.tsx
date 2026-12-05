import { Link, useNavigate, useParams } from '@tanstack/react-router';
import { ArrowLeft, Pencil, Plus, Trash2 } from 'lucide-react';
import { useState, type JSX } from 'react';
import { perimeterMeters, SiteBoundaryMap } from '../components/map/site-boundary-map';
import { Badge } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/ui/card';
import { Input, Textarea } from '../components/ui/input';
import { Field } from '../components/ui/label';
import { EmptyState, LoadingRows, Notice, PageHeader } from '../components/ui/page';
import {
  useCollection,
  useCollectionMutations,
  useDeleteHospital,
  useDeleteSite,
  type Hospital,
  type Site,
  type SiteBoundary,
} from '../data';
import { cn } from '../lib/utils';

export function HospitalDetailPage(): JSX.Element {
  const { hospitalId } = useParams({ from: '/hospitals/$hospitalId' });
  const hospitals = useCollection('hospitals');
  const sites = useCollection('sites');
  const siteMutations = useCollectionMutations('sites');
  const deleteSite = useDeleteSite();
  const [selectedSiteId, setSelectedSiteId] = useState<string | null>(null);

  if (hospitals.isPending || sites.isPending) return <LoadingRows />;
  const hospital = hospitals.data?.find((h) => h.id === hospitalId);
  if (!hospital) {
    return (
      <EmptyState title="Hospital not found">
        <Link to="/hospitals" className="text-primary hover:underline">
          Back to hospitals
        </Link>
      </EmptyState>
    );
  }

  const hospitalSites = (sites.data ?? []).filter((s) => s.hospitalId === hospital.id);
  const selected = hospitalSites.find((s) => s.id === selectedSiteId) ?? hospitalSites[0];

  const addSite = async () => {
    const name = window.prompt('Site name (e.g. "Main campus", "Annex building")');
    if (!name?.trim()) return;
    const site = await siteMutations.create.mutateAsync({
      hospitalId: hospital.id,
      name: name.trim(),
      boundary: null,
      maxAccuracyMarginMeters: 30,
    });
    setSelectedSiteId(site.id);
  };

  const renameSite = (site: Site) => {
    const name = window.prompt('Rename site', site.name);
    if (name?.trim()) siteMutations.update.mutate({ id: site.id, patch: { name: name.trim() } });
  };

  const removeSite = (site: Site) => {
    if (window.confirm(`Delete site "${site.name}" and its wards?`)) {
      deleteSite.mutate(site.id);
      setSelectedSiteId(null);
    }
  };

  return (
    <div>
      <Link to="/hospitals" className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> Hospitals
      </Link>
      <PageHeader title={hospital.name} description={hospital.address || 'No address recorded'} />

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="grid min-w-0 gap-6">
          <Card>
            <CardHeader className="flex-row flex-wrap items-center justify-between gap-2">
              <div>
                <CardTitle>Sites</CardTitle>
                <CardDescription>Each site has its own boundary. Students must be inside it during the shift.</CardDescription>
              </div>
              <Button size="sm" variant="outline" onClick={addSite}>
                <Plus /> Add site
              </Button>
            </CardHeader>
            <CardContent className="grid gap-4">
              {hospitalSites.length === 0 ? (
                <EmptyState title="No sites">Add a site to draw its boundary.</EmptyState>
              ) : (
                <>
                  <div className="flex flex-wrap gap-2">
                    {hospitalSites.map((site) => (
                      <button
                        key={site.id}
                        type="button"
                        onClick={() => setSelectedSiteId(site.id)}
                        className={cn(
                          'flex items-center gap-2 rounded-md border px-3 py-1.5 text-sm transition-colors',
                          selected?.id === site.id ? 'border-primary bg-primary/5 font-medium' : 'hover:bg-muted',
                        )}
                      >
                        {site.name}
                        {site.boundary ? <Badge variant="success">Drawn</Badge> : <Badge variant="warning">No boundary</Badge>}
                      </button>
                    ))}
                  </div>
                  {selected ? (
                    <SiteEditor key={selected.id} site={selected} onRename={() => renameSite(selected)} onDelete={() => removeSite(selected)} />
                  ) : null}
                </>
              )}
            </CardContent>
          </Card>
        </div>

        <div className="grid content-start gap-6">
          <HospitalDetailsCard key={hospital.id} hospital={hospital} />
          {selected ? <WardsCard key={selected.id} site={selected} /> : null}
        </div>
      </div>
    </div>
  );
}

function SiteEditor({ site, onRename, onDelete }: { site: Site; onRename: () => void; onDelete: () => void }) {
  const { update } = useCollectionMutations('sites');
  const [boundary, setBoundary] = useState<SiteBoundary | null>(site.boundary);
  const [margin, setMargin] = useState(String(site.maxAccuracyMarginMeters));
  const [saved, setSaved] = useState(false);

  const marginNumber = Number(margin);
  const marginError =
    margin.trim() === '' || !Number.isFinite(marginNumber) || marginNumber < 0 || marginNumber > 500
      ? 'Enter a number of metres between 0 and 500.'
      : null;
  const dirty = JSON.stringify(boundary) !== JSON.stringify(site.boundary) || marginNumber !== site.maxAccuracyMarginMeters;

  const save = async () => {
    if (marginError) return;
    await update.mutateAsync({ id: site.id, patch: { boundary, maxAccuracyMarginMeters: marginNumber } });
    setSaved(true);
  };

  const vertices = boundary?.kind === 'polygon' ? boundary.vertices : [];

  return (
    <div className="grid gap-4">
      <SiteBoundaryMap
        boundary={boundary}
        onChange={(next) => {
          setBoundary(next);
          setSaved(false);
        }}
      />
      <div className="grid gap-4 sm:grid-cols-[200px_1fr] sm:items-start">
        <Field
          label="GPS accuracy margin (m)"
          htmlFor="accuracy-margin"
          error={marginError}
          hint="A reading just outside the edge still counts as inside if it is within this many metres (and within the phone's reported accuracy)."
        >
          <Input
            id="accuracy-margin"
            type="number"
            min={0}
            max={500}
            value={margin}
            aria-invalid={marginError ? true : undefined}
            onChange={(e) => {
              setMargin(e.target.value);
              setSaved(false);
            }}
          />
        </Field>
        <div className="grid gap-1 text-sm text-muted-foreground sm:pt-6">
          {vertices.length >= 3 ? (
            <span>
              Boundary: {vertices.length} corners, perimeter about {Math.round(perimeterMeters(vertices))} m.
            </span>
          ) : (
            <span>No boundary drawn.</span>
          )}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button onClick={save} disabled={!dirty || !!marginError || update.isPending}>
          Save site
        </Button>
        <Button variant="outline" onClick={onRename}>
          <Pencil /> Rename
        </Button>
        <Button variant="ghost" onClick={onDelete}>
          <Trash2 className="text-destructive" /> Delete site
        </Button>
        {dirty ? <span className="text-xs text-warning">Unsaved changes</span> : saved ? <span className="text-xs text-success">Saved</span> : null}
      </div>
    </div>
  );
}

function HospitalDetailsCard({ hospital }: { hospital: Hospital }) {
  const { update } = useCollectionMutations('hospitals');
  const deleteHospital = useDeleteHospital();
  const navigate = useNavigate();
  const [name, setName] = useState(hospital.name);
  const [address, setAddress] = useState(hospital.address);
  const [notes, setNotes] = useState(hospital.notes);
  const dirty = name !== hospital.name || address !== hospital.address || notes !== hospital.notes;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Details</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-3">
        <Field label="Name" htmlFor="h-name" error={name.trim() ? null : 'Name is required.'}>
          <Input id="h-name" value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label="Address" htmlFor="h-address">
          <Textarea id="h-address" value={address} onChange={(e) => setAddress(e.target.value)} />
        </Field>
        <Field label="Notes" htmlFor="h-notes">
          <Textarea id="h-notes" value={notes} onChange={(e) => setNotes(e.target.value)} />
        </Field>
        <div className="flex gap-2">
          <Button
            size="sm"
            disabled={!dirty || !name.trim() || update.isPending}
            onClick={() => update.mutate({ id: hospital.id, patch: { name: name.trim(), address: address.trim(), notes } })}
          >
            Save details
          </Button>
          <Button
            size="sm"
            variant="ghost"
            className="ml-auto text-destructive"
            onClick={async () => {
              if (!window.confirm(`Delete "${hospital.name}" with all its sites and wards?`)) return;
              await deleteHospital.mutateAsync(hospital.id);
              void navigate({ to: '/hospitals' });
            }}
          >
            Delete hospital
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

function WardsCard({ site }: { site: Site }) {
  const wards = useCollection('wards');
  const { create, update, remove } = useCollectionMutations('wards');
  const [newName, setNewName] = useState('');
  const siteWards = (wards.data ?? []).filter((w) => w.siteId === site.id);

  const add = async () => {
    if (!newName.trim()) return;
    await create.mutateAsync({ siteId: site.id, name: newName.trim(), qrSecretRotatedAt: null });
    setNewName('');
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Wards — {site.name}</CardTitle>
        <CardDescription>Each ward gets a rotating QR code (secret generated on the server).</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-3">
        {siteWards.length === 0 ? (
          <p className="text-sm text-muted-foreground">No wards yet.</p>
        ) : (
          <ul className="divide-y rounded-md border text-sm">
            {siteWards.map((ward) => (
              <li key={ward.id} className="flex items-center gap-2 px-3 py-2">
                <span className="flex-1">{ward.name}</span>
                <Button
                  size="icon"
                  variant="ghost"
                  aria-label={`Rename ${ward.name}`}
                  onClick={() => {
                    const name = window.prompt('Rename ward', ward.name);
                    if (name?.trim()) update.mutate({ id: ward.id, patch: { name: name.trim() } });
                  }}
                >
                  <Pencil />
                </Button>
                <Button
                  size="icon"
                  variant="ghost"
                  aria-label={`Delete ${ward.name}`}
                  onClick={() => window.confirm(`Delete ward "${ward.name}"?`) && remove.mutate([ward.id])}
                >
                  <Trash2 className="text-destructive" />
                </Button>
              </li>
            ))}
          </ul>
        )}
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void add();
          }}
        >
          <Input placeholder="New ward name" value={newName} onChange={(e) => setNewName(e.target.value)} />
          <Button type="submit" variant="outline" disabled={!newName.trim() || create.isPending}>
            Add
          </Button>
        </form>
        <Notice>QR display and rotation arrive with the backend (Edge Function).</Notice>
      </CardContent>
    </Card>
  );
}
