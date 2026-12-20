import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vite-plus/test';
import { trimUiCss, usedComponents } from './ui-css.ts';

const sheet = `@layer ui-sdk {
  :where(:root) { --ui-radius: 1rem; }
  [data-slot="button"] { color: red; }
  [data-slot="calendar"] { color: blue; }
  [data-slot="field"] [data-slot="input"], [data-slot="input"] { border: 0; }
  :is([data-slot="switch"], [data-slot="slider-thumb"]):focus-visible { outline: 0; }
  @keyframes ui-toast-progress { to { width: 0; } }
  @media (pointer: coarse) { [data-slot="calendar"] { padding: 0; } [data-slot="switch-thumb"] { padding: 1px; } }
}`;

describe('trimUiCss', () => {
	const out = trimUiCss(sheet, ['button', 'input', 'switch']);

	it('keeps tokens and the used components, including their parts', () => {
		expect(out).toContain('--ui-radius');
		expect(out).toContain('[data-slot="button"]');
		expect(out).toContain('[data-slot="switch-thumb"]');
	});

	it('drops unused components, dead selectors and unreferenced keyframes', () => {
		expect(out).not.toContain('calendar');
		expect(out).not.toContain('[data-slot="field"]');
		expect(out).not.toContain('ui-toast-progress');
	});

	it('keeps an :is() list when one alternative is used', () => {
		expect(out).toContain(':is([data-slot="switch"]');
	});

	it('finds components from svelte imports', () => {
		expect(usedComponents([`import { Switch } from '@ui-sdk/svelte/switch';`])).toEqual(['switch']);
	});
});

describe('src/lib/ui-sdk.css', () => {
	it('is up to date with web.css and the components in src (run `pnpm ui-css`)', () => {
		const root = new URL('../../', import.meta.url);
		const src = new URL('src/', root);
		const sources = readdirSync(src, { recursive: true, encoding: 'utf8' })
			.filter((f) => /\.(svelte|ts)$/.test(f))
			.map((f) => readFileSync(new URL(f, src), 'utf8'));
		const webCss = readFileSync(
			createRequire(import.meta.url).resolve('@ui-sdk/core/web.css'),
			'utf8'
		);
		const checkedIn = readFileSync(new URL('lib/ui-sdk.css', src), 'utf8');
		expect(checkedIn).toContain(trimUiCss(webCss, usedComponents(sources)));
	});
});
