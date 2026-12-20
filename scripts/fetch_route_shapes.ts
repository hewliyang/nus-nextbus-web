// Generate road-following geometry for each ISB route.
//
// Snaps every route's ordered stop sequence to the road network with the public
// OSRM demo server (driving profile) and writes the resulting polylines to
// src/lib/data/routeShapes.json, which the map layers render instead of straight
// stop-to-stop chords. Run manually whenever routes.json / stops.json change:
//
//     pnpm exec vpx scripts/fetch_route_shapes.ts
//
// - `continue_straight=true` forbids U-turns at intermediate stops, matching how
//   a bus actually passes a stop; the final leg back to the terminus may still
//   turn around at the last waypoint.
// - Geometry is lightly simplified (~2 m tolerance) to keep the bundle small
//   while staying visually glued to the road at the app's max zoom.

import { readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { routeWaypoints, toShape, type Point } from './lib/shapes.ts';

const DATA_PATH = join(dirname(dirname(fileURLToPath(import.meta.url))), 'src', 'lib', 'data');
const OSRM = 'https://router.project-osrm.org/route/v1/driving/';

const routes = JSON.parse(readFileSync(join(DATA_PATH, 'routes.json'), 'utf8'));
const stops = JSON.parse(readFileSync(join(DATA_PATH, 'stops.json'), 'utf8'));

const shapes: Record<string, Point[]> = {};
for (const [key, entries] of Object.entries<{ busstopcode: string }[]>(routes)) {
	const waypoints = routeWaypoints(entries, stops);
	if (waypoints.length < 2) {
		console.log(`${key}: skipped (fewer than 2 resolvable stops)`);
		continue;
	}
	const path = waypoints.map(([lng, lat]) => `${lng},${lat}`).join(';');
	const url = `${OSRM}${path}?overview=full&geometries=geojson&continue_straight=true&steps=false`;
	const resp = await fetch(url, { signal: AbortSignal.timeout(30_000) });
	if (!resp.ok) throw new Error(`${key}: OSRM HTTP ${resp.status} ${resp.statusText}`);
	const body = await resp.json();
	if (body.code !== 'Ok' || !body.routes?.length) {
		console.error(`${key}: OSRM error: ${body.code} ${body.message}`);
		process.exit(1);
	}
	const route = body.routes[0];
	const raw: Point[] = route.geometry.coordinates;
	shapes[key] = toShape(raw);
	console.log(
		`${key}: ${waypoints.length} stops -> ${(route.distance / 1000).toFixed(2)} km, ` +
			`${raw.length} pts (simplified to ${shapes[key].length})`
	);
	await new Promise((r) => setTimeout(r, 1000)); // be polite to the public demo server
}

// Minified on purpose: it's bundled into the client.
const out = join(DATA_PATH, 'routeShapes.json');
writeFileSync(out, JSON.stringify(shapes) + '\n');
console.log(`wrote ${out} (${(statSync(out).size / 1024).toFixed(0)} KB)`);
