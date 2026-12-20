import { describe, expect, it } from 'vite-plus/test';
import routes from '../../src/lib/data/routes.json' with { type: 'json' };
import stops from '../../src/lib/data/stops.json' with { type: 'json' };
import { CANDIDATE_ROUTES, jwtExp, routeCandidates, toRouteStops } from './nextbus.ts';
import { routeWaypoints, simplify, toShape, type Point } from './shapes.ts';

const stopNames = new Set(stops.map((s) => s.name));

describe('toRouteStops', () => {
	it('reproduces routes.json from equivalent pickup points', () => {
		for (const [key, entries] of Object.entries(routes)) {
			const points = entries.map((e) => ({
				seq: e.seq,
				pickupname: e.stop_name,
				busstopcode: e.busstopcode
			}));
			expect(toRouteStops(points, stopNames), key).toEqual(entries);
		}
	});

	it('falls back to the base code for unknown suffixed stops', () => {
		const out = toRouteStops(
			[
				{ seq: 1, pickupname: 'x', busstopcode: 'KR-MRT' },
				{ seq: 2, pickupname: 'y', busstopcode: 'COM3-FOO' }
			],
			stopNames
		);
		expect(out.map((r) => r.busstopcode)).toEqual(['KR-MRT', 'COM3']);
	});
});

describe('routeCandidates', () => {
	it('keeps existing keys first and dedupes', () => {
		expect(routeCandidates(['P', 'Z'])).toEqual([
			'P',
			'Z',
			...CANDIDATE_ROUTES.filter((r) => r !== 'P')
		]);
	});
});

describe('jwtExp', () => {
	const jwt = (payload: object) =>
		`h.${Buffer.from(JSON.stringify(payload)).toString('base64url')}.s`;
	it('reads exp, defaulting to 0', () => {
		expect(jwtExp(jwt({ exp: 1700000000.9 }))).toBe(1700000000);
		expect(jwtExp(jwt({}))).toBe(0);
	});
});

describe('route shapes', () => {
	it('resolves waypoints in route order, skipping unknown stops', () => {
		const wp = routeWaypoints(
			[{ busstopcode: 'COM3' }, { busstopcode: '??' }, { busstopcode: 'PGP' }],
			stops
		);
		expect(wp).toEqual([
			[103.775217, 1.294431],
			[103.780419, 1.291765]
		]);
	});

	it('drops points within tolerance and keeps real corners', () => {
		const line: Point[] = [
			[103.77, 1.29],
			[103.7705, 1.290001], // ~0.1 m off the chord
			[103.771, 1.29],
			[103.771, 1.291]
		];
		expect(simplify(line, 2)).toEqual([line[0], line[2], line[3]]);
	});

	it('rounds to 6 dp on the exact binary value', () => {
		expect(
			toShape([
				[103.1234565, 1.0000004],
				[103.2, 1.1]
			])
		).toEqual([
			[103.123457, 1],
			[103.2, 1.1]
		]);
	});
});
