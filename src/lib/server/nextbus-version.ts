// Pure helpers shared by the server (nextbus.ts) and scripts/scrape.ts. Keep this
// free of `$env`/`$lib` imports so plain Node can load it.

export const VERSION_PREFIX = 'univus_android_';
export const PLAY_PACKAGE = 'sg.edu.nus.univus';
export const PLAY_STORE_URL = `https://play.google.com/store/apps/details?id=${PLAY_PACKAGE}&hl=en&gl=SG`;

/** uNivUS ESB expects `univus_android_{versionName}_{versionCode}` (build suffix required). */
export function normalizeAppVersion(raw: string, build = ''): string {
	const trimmed = raw.trim();
	if (!trimmed) return trimmed;

	const withoutPrefix = trimmed.startsWith(VERSION_PREFIX)
		? trimmed.slice(VERSION_PREFIX.length)
		: trimmed.replace(/^v/i, '');

	const full = withoutPrefix.match(/^(\d+\.\d+\.\d+)_(\d+)$/);
	if (full) return `${VERSION_PREFIX}${full[1]}_${full[2]}`;

	const name = withoutPrefix.match(/^(\d+\.\d+\.\d+)$/)?.[1] ?? withoutPrefix;
	// Upstream rejects bare `univus_android_{name}` and low versionCodes (<144 as of
	// 2.60.8). When the build is unknown, use a high sentinel that the ESB accepts.
	const buildPart = build.trim() || '999';
	return `${VERSION_PREFIX}${name}_${buildPart}`;
}

/** The trailing versionCode of a normalized version, if any. */
export function versionBuild(version: string): string | undefined {
	return version.match(/_(\d+)$/)?.[1];
}

/** Live versionName from the Play Store listing HTML. */
export function parsePlayStoreVersion(html: string): string | null {
	return html.match(/\[\[\["(\d+\.\d+\.\d+)"\]\]/)?.[1] ?? null;
}
