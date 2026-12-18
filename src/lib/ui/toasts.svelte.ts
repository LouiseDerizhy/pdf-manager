export type ToastKind = 'info' | 'success' | 'error';

export interface ToastItem {
	id: number;
	kind: ToastKind;
	message: string;
	action?: { label: string; run: () => void };
}

class Toasts {
	items = $state<ToastItem[]>([]);
	#next = 1;

	push(kind: ToastKind, message: string, action?: ToastItem['action'], timeoutMs = 5000) {
		const id = this.#next++;
		this.items.push({ id, kind, message, action });
		// Errors stay until dismissed: the user must be able to read them.
		if (kind !== 'error') setTimeout(() => this.dismiss(id), timeoutMs);
		return id;
	}

	dismiss(id: number) {
		this.items = this.items.filter((t) => t.id !== id);
	}
}

export const toasts = new Toasts();
