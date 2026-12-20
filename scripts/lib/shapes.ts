export type Point = [number, number]; // [lng, lat]

/** Perpendicular distance from p to segment ab, in metres (equirectangular). */
function perpDistM(p: Point, a: Point, b: Point): number {
	const kx = 111_320 * Math.cos((p[1] * Math.PI) / 180);
	const ky = 110_540;
	const px = (p[0] - a[0]) * kx;
	const py = (p[1] - a[1]) * ky;
	const bx = (b[0] - a[0]) * kx;
	const by = (b[1] - a[1]) * ky;
	const segLen2 = bx * bx + by * by;
	const t = segLen2 === 0 ? 0 : Math.max(0, Math.min(1, (px * bx + py * by) / segLen2));
	return Math.hypot(px - t * bx, py - t * by);
}

/** Douglas-Peucker with a metric tolerance. */
export function simplify(points: Point[], tolM: number): Point[] {
	if (points.length < 3) return points;
	const a = points[0];
	const b = points[points.length - 1];
	let idx = 0;
	let dmax = 0;
	for (let i = 1; i < points.length - 1; i++) {
		const d = perpDistM(points[i], a, b);
		if (d > dmax) {
			idx = i;
			dmax = d;
		}
	}
	if (dmax <= tolM) return [a, b];
	return [
		...simplify(points.slice(0, idx + 1), tolM).slice(0, -1),
		...simplify(points.slice(idx), tolM)
	];
}

// toFixed rounds the exact binary value, unlike Math.round(x * 1e6) / 1e6.
const round6 = (x: number): number => Number(x.toFixed(6));

/** Simplify a raw OSRM geometry (~2 m tolerance) and round to ~10 cm precision. */
export function toShape(raw: Point[]): Point[] {
	return simplify(raw, 2.0).map(([lng, lat]) => [round6(lng), round6(lat)]);
}

/** Ordered [lng, lat] waypoints for a route, skipping stops missing from stops.json. */
export function routeWaypoints(
	entries: { busstopcode: string }[],
	stops: { name: string; longitude: number; latitude: number }[]
): Point[] {
	const coord = new Map<string, Point>(stops.map((s) => [s.name, [s.longitude, s.latitude]]));
	return entries.flatMap((e) => {
		const c = coord.get(e.busstopcode);
		return c ? [c] : [];
	});
}
