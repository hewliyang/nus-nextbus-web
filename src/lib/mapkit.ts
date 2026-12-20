import type { Map as MlMap } from 'maplibre-gl';
import { routeColor, routeStops, routeShape } from '$lib/routes';

export function isDark(): boolean {
	return document.documentElement.getAttribute('data-theme') === 'dark';
}

/** Resolve any CSS colour (incl. oklch tokens) to a hex string maplibre accepts. */
export function toHex(color: string): string {
	const c = document.createElement('canvas');
	c.width = c.height = 1;
	const ctx = c.getContext('2d');
	if (!ctx) return '#5566c4';
	ctx.fillStyle = color;
	ctx.fillRect(0, 0, 1, 1);
	const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
	return '#' + [r, g, b].map((n) => n.toString(16).padStart(2, '0')).join('');
}

export function dimColor(): string {
	const v = getComputedStyle(document.documentElement).getPropertyValue('--border-strong').trim();
	return v ? toHex(v) : '#b8bcc8';
}

// `circle` layers can only draw circles, so rounded squares are baked to canvas icons.

export interface SquareIcon {
	fill: string;
	stroke: string;
	strokeWidth?: number;
	size: number;
}

export function setSquareIcon(map: MlMap, name: string, opts: SquareIcon): void {
	const { fill, stroke, strokeWidth = 2, size } = opts;
	const dpr = Math.min(Math.max(window.devicePixelRatio || 1, 1), 3);
	const px = Math.round(size * dpr);
	const cnv = document.createElement('canvas');
	cnv.width = cnv.height = px;
	const ctx = cnv.getContext('2d');
	if (!ctx) return;
	ctx.scale(dpr, dpr);

	const inset = strokeWidth / 2 + 0.5;
	const x = inset;
	const y = inset;
	const w = size - inset * 2;
	const h = size - inset * 2;
	const r = Math.min(w, h) * 0.3;
	ctx.beginPath();
	ctx.moveTo(x + r, y);
	ctx.arcTo(x + w, y, x + w, y + h, r);
	ctx.arcTo(x + w, y + h, x, y + h, r);
	ctx.arcTo(x, y + h, x, y, r);
	ctx.arcTo(x, y, x + w, y, r);
	ctx.closePath();
	ctx.fillStyle = fill;
	ctx.fill();
	if (strokeWidth > 0) {
		ctx.lineWidth = strokeWidth;
		ctx.strokeStyle = stroke;
		ctx.stroke();
	}

	const data = ctx.getImageData(0, 0, px, px);
	if (map.hasImage(name)) map.updateImage(name, data);
	else map.addImage(name, data, { pixelRatio: dpr });
}

// Edge lengths matching the circle radii they replace.
export const STOP_SIZE = { normal: 10, active: 16, nearby: 12 } as const;

// Lucide "bus-front" (24-unit grid); front-on reads better than side-on at badge size.
const BUS_FRONT = [
	'M4 6 2 7',
	'M10 6h4',
	'm22 7-2-1',
	'M6 3h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z',
	'M4 11h16',
	'M8 15h.01',
	'M16 15h.01',
	'M6 19v2',
	'M18 21v-2'
];

export function setStopSignIcon(
	map: MlMap,
	name: string,
	opts: { fill: string; stroke: string; starred?: boolean; active?: boolean }
): void {
	const dpr = Math.min(Math.max(window.devicePixelRatio || 1, 1), 3);
	const d = opts.active ? 28 : 22;
	const pad = 3; // room for the shadow and the star badge
	const size = d + pad * 2;
	const cnv = document.createElement('canvas');
	cnv.width = cnv.height = Math.round(size * dpr);
	const ctx = cnv.getContext('2d');
	if (!ctx) return;
	ctx.scale(dpr, dpr);
	const c = size / 2;

	ctx.save();
	ctx.shadowColor = 'rgba(0,0,0,0.28)';
	ctx.shadowBlur = 3;
	ctx.shadowOffsetY = 1;
	ctx.beginPath();
	ctx.arc(c, c, d / 2, 0, Math.PI * 2);
	ctx.fillStyle = opts.stroke;
	ctx.fill();
	ctx.restore();

	ctx.beginPath();
	ctx.arc(c, c, d / 2 - 2, 0, Math.PI * 2);
	ctx.fillStyle = opts.fill;
	ctx.fill();

	const glyph = d * 0.56;
	ctx.save();
	ctx.translate(c - glyph / 2, c - glyph / 2);
	ctx.scale(glyph / 24, glyph / 24);
	ctx.strokeStyle = '#ffffff';
	ctx.lineWidth = 2.6;
	ctx.lineCap = 'round';
	ctx.lineJoin = 'round';
	for (const p of BUS_FRONT) ctx.stroke(new Path2D(p));
	ctx.restore();

	if (opts.starred) {
		const cx = size - 5.5;
		const cy = 5.5;
		const outer = opts.active ? 5 : 4.5;
		ctx.beginPath();
		for (let i = 0; i < 10; i += 1) {
			const radius = i % 2 === 0 ? outer : outer * 0.45;
			const angle = -Math.PI / 2 + (i * Math.PI) / 5;
			const x = cx + Math.cos(angle) * radius;
			const y = cy + Math.sin(angle) * radius;
			if (i === 0) ctx.moveTo(x, y);
			else ctx.lineTo(x, y);
		}
		ctx.closePath();
		ctx.lineJoin = 'round';
		ctx.lineWidth = 2;
		ctx.strokeStyle = '#ffffff';
		ctx.stroke();
		ctx.fillStyle = '#f59e0b';
		ctx.fill();
	}

	const data = ctx.getImageData(0, 0, cnv.width, cnv.height);
	if (map.hasImage(name)) map.updateImage(name, data);
	else map.addImage(name, data, { pixelRatio: dpr });
}

/** White outline matches the line casing so arrows read as part of the line. */
export function setArrowImage(map: MlMap, name: string, fill: string): void {
	const dpr = Math.min(Math.max(window.devicePixelRatio || 1, 1), 3);
	const s = 20;
	const px = Math.round(s * dpr);
	const cnv = document.createElement('canvas');
	cnv.width = cnv.height = px;
	const ctx = cnv.getContext('2d');
	if (!ctx) return;
	ctx.scale(dpr, dpr);
	ctx.translate(s / 2, s / 2);
	ctx.beginPath();
	ctx.moveTo(-3.5, -5.5);
	ctx.lineTo(5.5, 0);
	ctx.lineTo(-3.5, 5.5);
	ctx.closePath();
	// casing first so the outline sits behind the coloured head
	ctx.lineJoin = 'round';
	ctx.lineWidth = 3;
	ctx.strokeStyle = '#ffffff';
	ctx.stroke();
	ctx.fillStyle = fill;
	ctx.fill();
	const data = ctx.getImageData(0, 0, px, px);
	if (map.hasImage(name)) map.updateImage(name, data);
	else map.addImage(name, data, { pixelRatio: dpr });
}

/** Root font scale (the data-uisize setting) — map labels are canvas-drawn,
 *  so they must follow the app-wide UI size explicitly. */
export function uiFontScale(): number {
	return (parseFloat(getComputedStyle(document.documentElement).fontSize) || 16) / 16;
}

export function stopLabelPaint() {
	return {
		'text-color': isDark() ? '#e6e7ee' : '#2a2d3a',
		'text-halo-color': isDark() ? '#1b1c24' : '#ffffff',
		'text-halo-width': 1.5
	};
}

// `zoom` picks the smoothing LOD; pass the map's current zoom.

export function routeLineFC(route: string, activeStop: string | null = null, zoom = 16) {
	const color = toHex(routeColor(route));
	const dim = dimColor();
	const line = routeShape(route, zoom);
	const stops = routeStops(route);
	const active = activeStop ? stops.find((s) => s.code === activeStop) : undefined;

	// Stop indices don't map onto the dense road shape, so split at the vertex
	// nearest the active stop.
	let splitIdx = -1;
	if (active) {
		let best = Infinity;
		for (let i = 0; i < line.length; i++) {
			const dx = line[i][0] - active.lng;
			const dy = line[i][1] - active.lat;
			const d = dx * dx + dy * dy;
			if (d < best) {
				best = d;
				splitIdx = i;
			}
		}
	}

	const features =
		splitIdx > 0
			? [
					{
						type: 'Feature' as const,
						properties: { color: dim, passed: true },
						geometry: { type: 'LineString' as const, coordinates: line.slice(0, splitIdx + 1) }
					},
					{
						type: 'Feature' as const,
						properties: { color, passed: false },
						geometry: { type: 'LineString' as const, coordinates: line.slice(splitIdx) }
					}
				]
			: [
					{
						type: 'Feature' as const,
						properties: { color, passed: false },
						geometry: { type: 'LineString' as const, coordinates: line }
					}
				];
	return { type: 'FeatureCollection' as const, features };
}

export function routeStopFC(route: string, activeStop: string | null = null) {
	const stops = routeStops(route);
	const activeIdx = activeStop ? stops.findIndex((s) => s.code === activeStop) : -1;
	return {
		type: 'FeatureCollection' as const,
		features: stops.map((s, i) => ({
			type: 'Feature' as const,
			properties: {
				name: s.name,
				code: s.code,
				active: s.code === activeStop,
				passed: activeIdx > 0 && i < activeIdx
			},
			geometry: { type: 'Point' as const, coordinates: [s.lng, s.lat] }
		}))
	};
}
