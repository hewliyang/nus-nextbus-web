import type { Bookmark, ColorTheme } from '$lib/types';

function isBookmark(value: unknown): value is Bookmark {
	return (
		typeof value === 'object' &&
		value !== null &&
		typeof (value as Bookmark).name === 'string' &&
		typeof (value as Bookmark).caption === 'string'
	);
}

export function parseBookmarks(raw: string): Bookmark[] {
	try {
		const parsed: unknown = JSON.parse(raw);
		if (!Array.isArray(parsed)) return [];
		return parsed.filter(isBookmark);
	} catch {
		return [];
	}
}

export function parseAlert(raw: string | undefined): boolean {
	if (raw === undefined) return true;
	try {
		return JSON.parse(raw) !== false;
	} catch {
		return true;
	}
}

export function parseTheme(raw: string | undefined): ColorTheme {
	return raw === 'dark' ? 'dark' : 'light';
}

/** UI-size step 0-4 (see the data-uisize scale in app.css). */
export function parseUiSize(raw: string | undefined): number {
	const n = Number(raw);
	return Number.isInteger(n) && n >= 0 && n <= 4 ? n : 0;
}

export type LatLng = { lat: number; lng: number };

/** Last GPS fix saved by the client ("lat,lng"), used to server-render Nearby. */
export function parseLastLoc(raw: string | undefined): LatLng | null {
	const m = raw?.match(/^(-?\d{1,2}\.\d{1,6}),(-?\d{1,3}\.\d{1,6})$/);
	if (!m) return null;
	const lat = Number(m[1]);
	const lng = Number(m[2]);
	return Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : null;
}

export type LocPref = 'on' | 'off' | 'hide' | null;

/** The user's saved location decision: enabled, disabled, or banner hidden. */
export function parseLocPref(raw: string | undefined): LocPref {
	return raw === 'on' || raw === 'off' || raw === 'hide' ? raw : null;
}
