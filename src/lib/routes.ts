import { stops, routes } from '$lib/data';
import routeShapesJson from '$lib/data/routeShapes.json';
import { smoothLine, lodBucket } from '$lib/smooth';
import type { RouteStop } from '$lib/types';

// Road-following polylines, snapped to the road network offline by
// scripts/fetch_route_shapes.ts (re-run it when routes/stops change).
const routeShapes = routeShapesJson as unknown as Record<string, [number, number][]>;

const ROUTE_BG: Record<string, string> = {
	A1: '#FB0101',
	A2: '#E3CF0E',
	D1: '#C77DE0',
	D2: '#6E1D72',
	K: '#33599C',
	E: '#02B050',
	BTC: '#EF8135',
	L: '#BFBFBF',
	R1: '#EE8136',
	R2: '#008000',
	P: '#BEBEBE'
};

const FALLBACK = '#5566c4';

function luminance(hex: string): number {
	const [r, g, b] = [1, 3, 5].map((i) => {
		const c = parseInt(hex.slice(i, i + 2), 16) / 255;
		return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
	});
	return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

// Badge text is whichever of black/white contrasts more with the official
// route colour, so every badge clears WCAG AA.
const textOn = (bg: string) => {
	const l = luminance(bg);
	return (l + 0.05) / 0.05 > 1.05 / (l + 0.05) ? '#000000' : '#FFFFFF';
};

export function baseRoute(name: string): string {
	return name
		.replace(/^PUB[: ]/, '')
		.split(':')[0]
		.trim();
}

export function routeColor(name: string): string {
	return ROUTE_BG[baseRoute(name)] ?? FALLBACK;
}

export function routeTextColor(name: string): string {
	return textOn(routeColor(name));
}

export function isPublic(name: string): boolean {
	return name.startsWith('PUB');
}

const coordByCode = new Map(
	stops.map((s) => [s.name, { lat: s.latitude, lng: s.longitude, caption: s.caption }] as const)
);

export function stopCoord(code: string) {
	return coordByCode.get(code);
}

export const routeKeys = Object.keys(routes);

export function routesServingStop(code: string): string[] {
	const out: string[] = [];
	for (const [route, list] of Object.entries(routes)) {
		if (list.some((s) => s.busstopcode === code)) out.push(route);
	}
	return out;
}

export function routeLine(route: string): [number, number][] {
	const list: RouteStop[] = routes[route] ?? [];
	const pts: [number, number][] = [];
	for (const s of list) {
		const c = coordByCode.get(s.busstopcode);
		if (c) pts.push([c.lng, c.lat]);
	}
	return pts;
}

// Memoised per (route, zoom bucket): requested on every map render.
const smoothCache = new Map<string, [number, number][]>();

/** Falls back to the straight stop-to-stop chain when no road shape was generated. */
export function routeShape(route: string, zoom = 16): [number, number][] {
	const key = `${route}@${lodBucket(zoom)}`;
	const cached = smoothCache.get(key);
	if (cached) return cached;
	const shape = routeShapes[route];
	const raw = shape && shape.length > 1 ? shape : routeLine(route);
	const smoothed = smoothLine(raw, zoom);
	smoothCache.set(key, smoothed);
	return smoothed;
}

export type MapStop = {
	code: string;
	name: string;
	lng: number;
	lat: number;
	seq: number;
};

export function routeStops(route: string): MapStop[] {
	const list: RouteStop[] = routes[route] ?? [];
	const out: MapStop[] = [];
	for (const s of list) {
		const c = coordByCode.get(s.busstopcode);
		if (c) out.push({ code: s.busstopcode, name: s.stop_name, lng: c.lng, lat: c.lat, seq: s.seq });
	}
	return out;
}

export const NUS_CENTER: [number, number] = [103.7764, 1.2966];

export const routeKeysSorted = [...routeKeys].sort();

/** The final regular stop, excluding the seq:32767 loop-back sentinel. */
export function routeTerminal(route: string): string {
	const list = routes[route] ?? [];
	let terminal: RouteStop | undefined;
	for (const stop of list) {
		if (stop.seq !== 32767 && (!terminal || stop.seq > terminal.seq)) terminal = stop;
	}
	return terminal?.stop_name ?? '';
}
