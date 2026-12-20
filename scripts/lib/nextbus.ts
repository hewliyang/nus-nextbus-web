export type RouteStop = { seq: number; stop_name: string; busstopcode: string };

export type PickupPoint = { seq: number; pickupname: string; busstopcode: string };

export const CANDIDATE_ROUTES = ['A1', 'A2', 'D1', 'D2', 'BTC', 'E', 'K', 'L', 'R1', 'R2', 'P'];

/** `exp` claim (seconds since epoch) of a JWT, or 0 if absent. */
export function jwtExp(token: string): number {
	const payload = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8'));
	return Math.trunc(Number(payload.exp || 0));
}

/** Previously scraped route codes first, then the known list, deduped in order. */
export function routeCandidates(existing: string[]): string[] {
	return [...new Set([...existing, ...CANDIDATE_ROUTES])];
}

export function toRouteStops(points: PickupPoint[], uniqueStops: Set<string>): RouteStop[] {
	return points.map((r) => ({
		seq: r.seq,
		stop_name: r.pickupname,
		// Pickup-point codes can carry a "-suffix" that isn't a stop of its own.
		busstopcode: uniqueStops.has(r.busstopcode) ? r.busstopcode : r.busstopcode.split('-')[0]
	}));
}
