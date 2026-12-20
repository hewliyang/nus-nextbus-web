import type { LayerSpecification, StyleSpecification } from 'maplibre-gl';

// Positron for both themes: it has the cleanest layer split, and every colour
// is replaced below anyway. Dark Matter uses different layer ids.
export const BASE_STYLE = 'https://basemaps.cartocdn.com/gl/positron-gl-style/style.json';

type Palette = Record<
	| 'land'
	| 'residential'
	| 'green'
	| 'water'
	| 'waterText'
	| 'building'
	| 'buildingTop'
	| 'road'
	| 'roadCase'
	| 'highway'
	| 'highwayCase'
	| 'path'
	| 'rail'
	| 'aeroway'
	| 'boundary'
	| 'placeText'
	| 'roadText'
	| 'parkText'
	| 'halo',
	string
>;

const LIGHT: Palette = {
	land: '#f6f2ea',
	residential: '#f1ece3',
	green: '#cfe7bd',
	water: '#a3cff3',
	waterText: '#3d78ad',
	building: '#e6e1d8',
	buildingTop: '#eeeae3',
	road: '#ffffff',
	roadCase: '#ddd6ca',
	highway: '#fbd872',
	highwayCase: '#e2b44f',
	path: '#e3ddd2',
	rail: '#d4cec4',
	aeroway: '#e5dfd4',
	boundary: '#d8c8d4',
	placeText: '#4a4e56',
	roadText: '#6e6a63',
	parkText: '#44853a',
	halo: '#ffffff'
};

const DARK: Palette = {
	land: '#232528',
	residential: '#26282b',
	green: '#24352a',
	water: '#1b3550',
	waterText: '#7ea7d4',
	building: '#303236',
	buildingTop: '#36383c',
	road: '#55585e',
	roadCase: '#2e3033',
	highway: '#7d6537',
	highwayCase: '#574628',
	path: '#44464b',
	rail: '#3a3c40',
	aeroway: '#333539',
	boundary: '#4b4552',
	placeText: '#d2d4d8',
	roadText: '#a3a6ac',
	parkText: '#88b47b',
	halo: '#1b1c1e'
};

type Rule = [RegExp, (p: Palette) => Record<string, unknown> | 'hide'];

// First match wins, so specific ids come before the general road rules.
const RULES: Rule[] = [
	[/^background$/, (p) => ({ 'background-color': p.land })],
	[/^water_shadow$/, () => 'hide'],
	[/^landuse_residential$/, (p) => ({ 'fill-color': p.residential, 'fill-opacity': 1 })],
	[/^(landcover|park_|landuse$)/, (p) => ({ 'fill-color': p.green, 'fill-opacity': 0.9 })],
	[/^water$/, (p) => ({ 'fill-color': p.water })],
	[/^waterway$/, (p) => ({ 'line-color': p.water })],
	[/^aeroway/, (p) => ({ 'line-color': p.aeroway })],
	[/_(mot|trunk)_case/, (p) => ({ 'line-color': p.highwayCase })],
	[/_(mot|trunk)_fill/, (p) => ({ 'line-color': p.highway })],
	[/_case/, (p) => ({ 'line-color': p.roadCase })],
	[/_fill/, (p) => ({ 'line-color': p.road })],
	[/_path/, (p) => ({ 'line-color': p.path })],
	[/rail_dash$/, (p) => ({ 'line-color': p.land })],
	[/rail$/, (p) => ({ 'line-color': p.rail })],
	[/^building-top$/, (p) => ({ 'fill-color': p.buildingTop, 'fill-outline-color': p.building })],
	[/^building$/, (p) => ({ 'fill-color': p.building, 'fill-outline-color': p.building })],
	[/^boundary/, (p) => ({ 'line-color': p.boundary })],
	[/^(watername|waterway_label)/, (p) => text(p.waterText, p.halo)],
	[/^poi_/, (p) => text(p.parkText, p.halo)],
	[/^roadname/, (p) => text(p.roadText, p.halo)],
	[/^place_/, (p) => text(p.placeText, p.halo)]
];

function text(color: string, halo: string) {
	return { 'text-color': color, 'text-halo-color': halo, 'text-halo-width': 1.4 };
}

export function restyle(style: StyleSpecification, dark: boolean): StyleSpecification {
	const p = dark ? DARK : LIGHT;
	const layers = style.layers.map((layer): LayerSpecification => {
		const rule = RULES.find(([re]) => re.test(layer.id));
		if (!rule) return layer;
		const out = rule[1](p);
		if (out === 'hide') return { ...layer, layout: { ...layer.layout, visibility: 'none' } };
		return { ...layer, paint: { ...layer.paint, ...out } } as LayerSpecification;
	});
	return { ...style, layers };
}
