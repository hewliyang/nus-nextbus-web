// Written directly as cookies (theme uses a form action instead); the server reads them on next load.
type PrefName = 'uisize' | 'locpref' | 'colortheme' | 'lastloc';

export function setPref(name: PrefName, value: string): void {
	document.cookie = `${name}=${value}; path=/; max-age=${60 * 60 * 24 * 365}; samesite=lax`;
}

export function clearPref(name: PrefName): void {
	document.cookie = `${name}=; path=/; max-age=0; samesite=lax`;
}

/** The data-uisize steps defined in app.css, as user-facing percentages. */
export const UI_SIZES = [100, 115, 130, 145, 160] as const;

export function applyUiSize(step: number): void {
	document.documentElement.setAttribute('data-uisize', String(step));
	setPref('uisize', String(step));
}
