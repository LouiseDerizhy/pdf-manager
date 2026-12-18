export type ThemeChoice = 'system' | 'light' | 'dark';

const KEY = 'pdfm.theme';

function readStored(): ThemeChoice {
	if (typeof localStorage === 'undefined') return 'system';
	const v = localStorage.getItem(KEY);
	return v === 'light' || v === 'dark' ? v : 'system';
}

class Theme {
	choice = $state<ThemeChoice>(readStored());

	/** Apply the current choice to <html data-theme>. `system` removes the attribute. */
	apply() {
		const root = document.documentElement;
		if (this.choice === 'system') root.removeAttribute('data-theme');
		else root.dataset.theme = this.choice;
	}

	set(choice: ThemeChoice) {
		this.choice = choice;
		if (choice === 'system') localStorage.removeItem(KEY);
		else localStorage.setItem(KEY, choice);
		this.apply();
	}

	/** Theme currently on screen, resolving `system` via media query. */
	resolved(): 'light' | 'dark' {
		if (this.choice !== 'system') return this.choice;
		return matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
	}

	toggle() {
		this.set(this.resolved() === 'dark' ? 'light' : 'dark');
	}
}

export const theme = new Theme();
