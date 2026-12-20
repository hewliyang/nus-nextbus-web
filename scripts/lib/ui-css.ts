// Trims ui-sdk's all-in-one web.css down to the components this app renders.
//
// web.css styles every ui-sdk component (~92 KB) and is render-blocking, but the
// app uses a handful. Rules are kept by the `data-slot` values they target, so a
// component's parts (`switch-thumb`, `toggle-group`, …) come along with it.

const IMPORT = /@ui-sdk\/svelte\/([a-z0-9-]+)/g;

/** Component names imported from `@ui-sdk/svelte/<name>` across the given sources. */
export function usedComponents(sources: string[]): string[] {
	const names = new Set<string>();
	for (const src of sources) for (const m of src.matchAll(IMPORT)) names.add(m[1]);
	return [...names].sort();
}

/** Splits a block body into its top-level statements and rules. */
function split(css: string): string[] {
	const out: string[] = [];
	let depth = 0;
	let start = 0;
	let comment = false;
	for (let i = 0; i < css.length; i++) {
		if (comment) {
			if (css[i] === '*' && css[i + 1] === '/') {
				comment = false;
				i++;
			}
			continue;
		}
		const c = css[i];
		if (c === '/' && css[i + 1] === '*') {
			comment = true;
			i++;
		} else if (c === '{') depth++;
		else if (c === '}' && --depth === 0) {
			out.push(css.slice(start, i + 1).trim());
			start = i + 1;
		} else if (c === ';' && depth === 0) {
			out.push(css.slice(start, i + 1).trim());
			start = i + 1;
		}
	}
	return out.filter(Boolean);
}

/** Splits a selector list on its top-level commas, leaving `:is(a, b)` intact. */
function selectorList(head: string): string[] {
	const out: string[] = [];
	let depth = 0;
	let start = 0;
	for (let i = 0; i < head.length; i++) {
		const c = head[i];
		if (c === '(' || c === '[') depth++;
		else if (c === ')' || c === ']') depth--;
		else if (c === ',' && depth === 0) {
			out.push(head.slice(start, i).trim());
			start = i + 1;
		}
	}
	out.push(head.slice(start).trim());
	return out.filter(Boolean);
}

/**
 * Whether a selector can match a page that only renders the kept slots. Every
 * slot outside parentheses must be there; inside `:is()`/`:where()` one is enough.
 * Errs toward keeping, since an extra rule costs bytes but a missing one breaks styling.
 */
function canMatch(selector: string, keep: (slot: string) => boolean): boolean {
	const outer: string[] = [];
	const inner: string[] = [];
	let depth = 0;
	for (let i = 0; i < selector.length; i++) {
		const c = selector[i];
		if (c === '(') depth++;
		else if (c === ')') depth--;
		else if (c === '[') {
			const m = /^\[data-slot=["']?([a-z0-9-]+)/.exec(selector.slice(i));
			if (m) (depth === 0 ? outer : inner).push(m[1]);
		}
	}
	if (!outer.every(keep)) return false;
	return outer.length > 0 || inner.length === 0 || inner.some(keep);
}

const prelude = (rule: string) => rule.slice(0, rule.indexOf('{')).replace(/\/\*[\s\S]*?\*\//g, '');
const body = (rule: string) => rule.slice(rule.indexOf('{') + 1, rule.lastIndexOf('}'));

function filter(rules: string[], keep: (slot: string) => boolean): string[] {
	const out: string[] = [];
	for (const rule of rules) {
		const head = prelude(rule).trim();
		if (/^@(media|supports|container|layer)\b/.test(head) && rule.includes('{')) {
			const inner = filter(split(body(rule)), keep);
			if (inner.length)
				out.push(`${rule.slice(0, rule.indexOf('{')).trim()} {\n${inner.join('\n')}\n}`);
			continue;
		}
		if (head.startsWith('@keyframes')) {
			out.push(rule);
			continue;
		}
		const selectors = selectorList(head).filter((sel) => canMatch(sel, keep));
		if (selectors.length === 0) continue;
		out.push(`${selectors.join(',\n')} {${body(rule)}}`);
	}
	return out;
}

/** Returns web.css with only the rules for the given components (plus the shared tokens and base rules). */
export function trimUiCss(webCss: string, components: string[]): string {
	const keep = (slot: string) => components.some((c) => slot === c || slot.startsWith(`${c}-`));
	const open = webCss.indexOf('{');
	const layer = webCss.slice(0, open).trim();
	let rules = filter(split(webCss.slice(open + 1, webCss.lastIndexOf('}'))), keep);
	// Keyframes are only worth shipping when a kept rule animates with them.
	const text = rules.join('\n');
	rules = rules.filter((r) => {
		const m = /^@keyframes\s+([\w-]+)/.exec(prelude(r).trim());
		return !m || text.replace(r, '').includes(m[1]);
	});
	return `${layer} {\n${rules.join('\n')}\n}\n`;
}
