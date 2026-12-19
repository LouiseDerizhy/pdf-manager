// UI language (SPEC G8: English + Bahasa Indonesia). No library: the dictionaries are
// typed objects, so a missing Indonesian text is a type error, and parameters are plain
// function arguments. The choice is kept in localStorage (like the theme) so the very
// first render is already in the right language.
import { en, type Messages } from './en.ts';
import { id } from './id.ts';

export type Locale = 'en' | 'id';
export type LocaleChoice = 'system' | Locale;

const KEY = 'pdfm.locale';
const dictionaries: Record<Locale, Messages> = { en, id };

/** Indonesian when the system prefers it (`id`, or the legacy `in`), English otherwise. */
export function systemLocale(languages: readonly string[] = browserLanguages()): Locale {
	for (const l of languages) {
		const base = l.toLowerCase().split(/[-_]/)[0];
		if (base === 'id' || base === 'in') return 'id';
		if (base === 'en') return 'en';
	}
	return 'en';
}

function browserLanguages(): readonly string[] {
	if (typeof navigator === 'undefined') return [];
	return navigator.languages?.length ? navigator.languages : [navigator.language];
}

function readStored(): LocaleChoice {
	if (typeof localStorage === 'undefined') return 'system';
	const v = localStorage.getItem(KEY);
	return v === 'en' || v === 'id' ? v : 'system';
}

class I18n {
	choice = $state<LocaleChoice>(readStored());
	readonly locale = $derived<Locale>(this.choice === 'system' ? systemLocale() : this.choice);
	readonly m = $derived<Messages>(dictionaries[this.locale]);

	set(choice: LocaleChoice) {
		this.choice = choice;
		if (typeof localStorage !== 'undefined') {
			if (choice === 'system') localStorage.removeItem(KEY);
			else localStorage.setItem(KEY, choice);
		}
		this.apply();
	}

	/** Keep `<html lang>` in step (screen readers, hyphenation). */
	apply() {
		if (typeof document !== 'undefined') document.documentElement.lang = this.locale;
	}
}

export const i18n = new I18n();

/** The messages in the current language. Reactive inside components and $derived. */
export const t = (): Messages => i18n.m;

/** Locale-aware number, e.g. 1,234.5 (en) or 1.234,5 (id). */
export function formatNumber(n: number, digits = 0): string {
	return new Intl.NumberFormat(i18n.locale, {
		minimumFractionDigits: digits,
		maximumFractionDigits: digits
	}).format(n);
}

export function formatDate(at: number): string {
	return new Intl.DateTimeFormat(i18n.locale, {
		day: 'numeric',
		month: 'short',
		year: 'numeric'
	}).format(at);
}

export type { Messages };
