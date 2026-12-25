import { getContext, setContext } from 'svelte';

/**
 * "Relatar bug": the layout holds the one dialog, and every button that opens it (the breadcrumbs,
 * the account menu, the footer) reads this. A context and not a module, so the server never shares
 * it between people. Undefined outside the layout: a component on its own draws no button.
 */
type BugReport = { readonly available: boolean; open: () => void };

const key = Symbol('bug-report');
export const provideBugReport = (value: BugReport) => setContext(key, value);
export const bugReport = () => getContext<BugReport | undefined>(key);
