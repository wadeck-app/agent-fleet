import { useOptionalUrlParam } from '@wadeck-app/dsl-ui';

export interface UrlLogFilter {
	/** The `step` URL parameter, null when absent. */
	step: string | null;
	level: string | null;
	setStep: (stepId: string | null) => void;
	setLevel: (level: string | null) => void;
}

/**
 * The step and level filters of the page, which live in the URL (`?step=` and `?level=`, the same parameters the
 * selects above write and the route reads), through the dsl-ui URL parameter service (needs the dsl-ui
 * `RouterProvider`). Setting `null` removes the key (no `?step=` left behind). A change drops `page` in the same URL
 * update, like the selects do, and keeps the other parameters (text, page size).
 */
export function useUrlLogFilter(): UrlLogFilter {
	const [step, setStep] = useOptionalUrlParam('step', { resetUrlParams: ['page'] });
	const [level, setLevel] = useOptionalUrlParam('level', { resetUrlParams: ['page'] });
	return { step, level, setStep, setLevel };
}
