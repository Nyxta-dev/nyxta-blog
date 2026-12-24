import type * as Y from 'yjs';

export type UndoState = { canUndo: boolean; canRedo: boolean };

/**
 * Yjs fills the redo list only after the editor has already reported the undone text,
 * so the state has to be read again once the whole change is finished.
 */
export function watchUndoState(
	manager: Y.UndoManager,
	onChange: (state: UndoState) => void
): () => void {
	const report = () => onChange({ canUndo: manager.canUndo(), canRedo: manager.canRedo() });
	manager.doc.on('afterAllTransactions', report);
	return () => manager.doc.off('afterAllTransactions', report);
}

/**
 * Clears the history instead of marking the change as untracked: the editor may append
 * a paragraph to the loaded text, and that change would be recorded again.
 */
export function loadWithoutUndo(manager: Y.UndoManager | undefined, load: () => void): void {
	load();
	manager?.clear();
}
