import { pushState } from '$app/navigation';

/**
 * The Android back button reaches the web view as history navigation, so a dialog or an
 * overlay (Compare, a presentation) would otherwise leave the whole page. Each open layer
 * owns one shallow history entry: Back pops it and closes the top layer only; closing a
 * layer another way (Esc, its close button) drops the entry again.
 */
export interface BackLayer {
	/** The layer appeared. Does nothing if it is already open. */
	open(): void;
	/** The layer went away by other means than Back. Does nothing if it is not open. */
	close(): void;
}

export interface HistoryPort {
	push(): void;
	back(): void;
	onPop(handler: () => void): void;
}

export function createBackStack(port: HistoryPort) {
	const stack: { onBack: () => void }[] = [];
	/** Pops caused by our own `close()`, which must not close another layer. */
	let ownPops = 0;
	let listening = false;

	function handlePop() {
		if (ownPops > 0) {
			ownPops--;
			return;
		}
		stack.pop()?.onBack();
	}

	return {
		layer(onBack: () => void): BackLayer {
			const entry = { onBack };
			return {
				open() {
					if (stack.includes(entry)) return;
					if (!listening) {
						port.onPop(handlePop);
						listening = true;
					}
					stack.push(entry);
					port.push();
				},
				close() {
					const i = stack.indexOf(entry);
					if (i < 0) return;
					stack.splice(i, 1);
					// The entries are identical shallow states, so dropping the top one is the
					// same as dropping this layer's own.
					ownPops++;
					port.back();
				}
			};
		},
		get depth() {
			return stack.length;
		}
	};
}

let browserStack: ReturnType<typeof createBackStack> | undefined;

/** A layer that closes on the back button; see {@link BackLayer}. */
export function backLayer(onBack: () => void): BackLayer {
	browserStack ??= createBackStack({
		push: () => pushState('', { layer: true }),
		back: () => history.back(),
		onPop: (handler) => window.addEventListener('popstate', handler)
	});
	return browserStack.layer(onBack);
}
