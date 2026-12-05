import { haversineMeters, type LatLng, type SiteBoundary } from '@cpm/shared';
import { LngLatBounds, MapLibreMap, NavigationControl, setWorkerUrl } from 'maplibre-gl';
// MapLibre 6 looks for its worker next to its own module, which Vite moves; point it at a
// worker bundle Vite builds for us instead.
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import { MousePointer2, PenLine, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { TerraDraw, TerraDrawPolygonMode, TerraDrawSelectMode } from 'terra-draw';
import { TerraDrawMapLibreGLAdapter } from 'terra-draw-maplibre-gl-adapter';
import { Button } from '../ui/button';

setWorkerUrl(maplibreWorkerUrl);

/** Free vector tiles, no API key (https://openfreemap.org). */
const MAP_STYLE_URL = 'https://tiles.openfreemap.org/styles/liberty';

/**
 * Where the map opens when a site has no boundary yet. This is only a default view of the
 * Sangareddy area, not the location of any hospital.
 */
export const DEFAULT_VIEW = { center: [78.08, 17.62] as [number, number], zoom: 12 };

type Mode = 'idle' | 'polygon' | 'select';

function toRing(vertices: readonly LatLng[]): [number, number][] {
  const ring = vertices.map((v) => [v.longitude, v.latitude] as [number, number]);
  const first = ring[0];
  if (first) ring.push([first[0], first[1]]);
  return ring;
}

function fromRing(ring: readonly number[][]): LatLng[] {
  const vertices = ring.map(([longitude = 0, latitude = 0]) => ({ latitude, longitude }));
  const first = vertices[0];
  const last = vertices[vertices.length - 1];
  if (first && last && vertices.length > 1 && first.latitude === last.latitude && first.longitude === last.longitude) {
    vertices.pop();
  }
  return vertices;
}

export function perimeterMeters(vertices: readonly LatLng[]): number {
  let total = 0;
  for (let i = 0; i < vertices.length; i++) {
    const a = vertices[i];
    const b = vertices[(i + 1) % vertices.length];
    if (a && b) total += haversineMeters(a, b);
  }
  return total;
}

/**
 * MapLibre map with Terra Draw for drawing and editing one site boundary polygon.
 * The parent owns the value; every finished edit calls `onChange` with the new boundary.
 */
export function SiteBoundaryMap({
  boundary,
  onChange,
}: {
  boundary: SiteBoundary | null;
  onChange: (boundary: SiteBoundary | null) => void;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const drawRef = useRef<TerraDraw | null>(null);
  const onChangeRef = useRef(onChange);
  const initialBoundary = useRef(boundary);
  const [mode, setMode] = useState<Mode>('idle');
  const [ready, setReady] = useState(false);
  const [mapError, setMapError] = useState<string | null>(null);

  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const map = new MapLibreMap({
      container,
      style: MAP_STYLE_URL,
      center: DEFAULT_VIEW.center,
      zoom: DEFAULT_VIEW.zoom,
      attributionControl: { compact: true },
    });
    map.addControl(new NavigationControl({ showCompass: false }), 'top-right');
    map.on('error', (e: { error?: { message?: string } }) => setMapError(e.error?.message ?? 'Map failed to load'));

    let draw: TerraDraw | null = null;

    const emit = () => {
      if (!draw) return;
      const polygon = draw.getSnapshot().find((f) => f.geometry.type === 'Polygon');
      if (!polygon || polygon.geometry.type !== 'Polygon') {
        onChangeRef.current(null);
        return;
      }
      const ring = polygon.geometry.coordinates[0] ?? [];
      onChangeRef.current({ kind: 'polygon', vertices: fromRing(ring) });
    };

    map.on('load', () => {
      draw = new TerraDraw({
        adapter: new TerraDrawMapLibreGLAdapter({ map }),
        modes: [
          new TerraDrawPolygonMode(),
          new TerraDrawSelectMode({
            flags: {
              polygon: {
                feature: {
                  draggable: true,
                  coordinates: { midpoints: true, draggable: true, deletable: true },
                },
              },
            },
          }),
        ],
      });
      draw.start();
      drawRef.current = draw;

      const initial = initialBoundary.current;
      if (initial?.kind === 'polygon' && initial.vertices.length >= 3) {
        draw.addFeatures([
          {
            id: crypto.randomUUID(),
            type: 'Feature',
            properties: { mode: 'polygon' },
            geometry: { type: 'Polygon', coordinates: [toRing(initial.vertices)] },
          },
        ]);
        const bounds = new LngLatBounds();
        for (const v of initial.vertices) bounds.extend([v.longitude, v.latitude]);
        map.fitBounds(bounds, { padding: 60, duration: 0, maxZoom: 18 });
      } else if (initial?.kind === 'circle') {
        map.jumpTo({ center: [initial.center.longitude, initial.center.latitude], zoom: 16 });
      }

      draw.on('finish', (id, context) => {
        if (!draw) return;
        if (context.action === 'draw') {
          // Only one boundary per site: drop any older polygon.
          const others = draw
            .getSnapshot()
            .filter((f) => f.id !== id)
            .map((f) => f.id)
            .filter((fid): fid is string | number => fid !== undefined);
          if (others.length) draw.removeFeatures(others);
          draw.setMode('select');
          setMode('select');
          draw.selectFeature(id);
        }
        emit();
      });
      setReady(true);
    });

    return () => {
      try {
        draw?.stop();
      } catch {
        // Map may already be torn down.
      }
      drawRef.current = null;
      map.remove();
    };
  }, []);

  const switchMode = (next: Mode) => {
    const draw = drawRef.current;
    if (!draw) return;
    if (next === 'polygon') {
      const hasPolygon = draw.getSnapshot().length > 0;
      if (hasPolygon && !window.confirm('Replace the current boundary with a new one?')) return;
    }
    draw.setMode(next === 'idle' ? 'select' : next);
    setMode(next);
  };

  const clear = () => {
    const draw = drawRef.current;
    if (!draw) return;
    if (!window.confirm('Remove this boundary?')) return;
    draw.clear();
    onChangeRef.current(null);
    setMode('idle');
  };

  return (
    <div className="overflow-hidden rounded-lg border">
      <div className="flex flex-wrap items-center gap-2 border-b bg-muted/40 px-3 py-2">
        <Button size="sm" variant={mode === 'polygon' ? 'default' : 'outline'} disabled={!ready} onClick={() => switchMode('polygon')}>
          <PenLine /> Draw boundary
        </Button>
        <Button size="sm" variant={mode === 'select' ? 'default' : 'outline'} disabled={!ready} onClick={() => switchMode('select')}>
          <MousePointer2 /> Edit
        </Button>
        <Button size="sm" variant="ghost" disabled={!ready || !boundary} onClick={clear}>
          <Trash2 /> Clear
        </Button>
        <span className="ml-auto text-xs text-muted-foreground">
          {mode === 'polygon'
            ? 'Click to add corners; click the first corner (or double-click) to finish.'
            : mode === 'select'
              ? 'Drag corners to move them, drag midpoints to add corners, right-click a corner to delete it.'
              : boundary
                ? 'Choose Edit to adjust the boundary.'
                : 'No boundary yet. Choose Draw boundary.'}
        </span>
      </div>
      <div className="relative">
        <div ref={containerRef} className="h-[460px] w-full" />
        {!boundary ? (
          <div className="pointer-events-none absolute bottom-2 left-2 rounded bg-card/90 px-2 py-1 text-xs text-muted-foreground shadow">
            Default view: Sangareddy area (not a hospital location)
          </div>
        ) : null}
        {mapError ? (
          <div className="absolute inset-x-2 top-2 rounded bg-destructive/90 px-2 py-1 text-xs text-destructive-foreground">
            {mapError}
          </div>
        ) : null}
      </div>
    </div>
  );
}
