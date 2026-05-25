/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// https://github.com/microsoft/vscode/issues/22276
// https://github.com/microsoft/vscode/issues/81498

declare module 'vscode' {

	/**
	 * Information about a single folding region in a {@link TextEditor}.
	 *
	 * Folding regions are produced by {@link FoldingRangeProvider folding range providers}
	 * combined with manual user folds, with the editor tracking which regions are currently
	 * collapsed. The information here reflects the editor's view (collapsed-or-not) rather
	 * than just the provider's output.
	 *
	 * Range coordinates always track the current document version: between provider re-runs,
	 * folds shift in lockstep with text edits, and reads of {@link TextEditor.foldingRegions}
	 * return values consistent with `editor.document.version` at the time of the read.
	 */
	export interface FoldingRegionInfo {

		/**
		 * Identifier for this region. Stable across collapse/expand toggles and across
		 * text edits, but invalidated whenever the folding range provider produces a
		 * new region set (a "structural" change). After such a change, subscribers
		 * should treat the new {@link TextEditor.foldingRegions} array as fresh and
		 * discard any cached ids.
		 *
		 * Ids are unique within a single editor for the lifetime of the current
		 * region set; they are not stable across editors or across structural changes.
		 */
		readonly id: number;

		/**
		 * The range of this fold. `range.start.line` is the header line (the line that
		 * remains visible when the fold is collapsed); `range.end.line` is the last
		 * line that is hidden when the fold is collapsed. `range.start.character` and
		 * `range.end.character` are always 0; folds are line-granular.
		 *
		 * This range mirrors what is shown in the gutter and matches the convention
		 * used by {@link FoldingRange}.
		 */
		readonly range: Range;

		/**
		 * `true` when this fold is currently collapsed in the editor.
		 */
		readonly isCollapsed: boolean;

		/**
		 * Nesting depth of this region. The outermost regions have level `0`; a region
		 * fully contained in another has level one greater than its parent.
		 */
		readonly level: number;
	}

	/**
	 * The kind of {@link TextEditorFoldingRegionsChangeEvent}.
	 *
	 * Note that text edits do not produce events: ranges are shifted by the editor's
	 * mirror in lockstep with {@link workspace.onDidChangeTextDocument}, and a
	 * subsequent read of {@link TextEditor.foldingRegions} returns the shifted
	 * coordinates without any wire traffic.
	 */
	export enum TextEditorFoldingRegionsChangeKind {
		/**
		 * The region set itself changed (provider re-ran, manual fold added/removed,
		 * regions merged after edits settled). Subscribers should treat
		 * {@link TextEditor.foldingRegions} as a fresh snapshot and discard cached ids.
		 */
		Structural = 1,

		/**
		 * One or more existing regions toggled their collapsed state. Ids are preserved;
		 * {@link TextEditorFoldingRegionsChangeEvent.collapseStateChanged} lists the
		 * affected regions with their new state.
		 */
		State = 2,
	}

	export interface TextEditorFoldingRegionsChangeEvent {
		/**
		 * The editor whose folding regions changed.
		 */
		readonly textEditor: TextEditor;

		/**
		 * The `document.version` at the time this event was produced. By this point the
		 * ext-host mirror has already applied any text edits up to and including this
		 * version, so `textEditor.foldingRegions` is consistent with this version.
		 */
		readonly documentVersion: number;

		readonly kind: TextEditorFoldingRegionsChangeKind;

		/**
		 * For {@link TextEditorFoldingRegionsChangeKind.State State} events, the regions
		 * whose `isCollapsed` flipped, with their new values. Empty for structural events
		 * (the snapshot in {@link TextEditor.foldingRegions} reflects the new state).
		 */
		readonly collapseStateChanged: readonly FoldingRegionInfo[];
	}

	export interface TextEditor {

		/**
		 * The folding regions known for this editor, in tree-flatten order (outermost
		 * first; pre-order within siblings).
		 *
		 * Reads are synchronous and reflect the document at `editor.document.version`.
		 *
		 * The first read on an editor implicitly activates a per-editor fold-state
		 * mirror in the editor host. While the mirror is active, the host pushes
		 * structural and state changes for this editor's folds to the extension host;
		 * `window.onDidChangeTextEditorFoldingRegions` then fires for those changes.
		 * Until the mirror is activated, this property returns an empty array and no
		 * change events fire for the editor.
		 *
		 * Returns an empty array if folding information is not yet available for the
		 * editor (for example, the very first read before the folding provider has
		 * produced ranges). Subscribe to
		 * {@link window.onDidChangeTextEditorFoldingRegions} to be notified when
		 * regions become available or change.
		 */
		readonly foldingRegions: readonly FoldingRegionInfo[];
	}

	export namespace window {
		/**
		 * Fires when an editor's set of {@link FoldingRegionInfo folding regions} or
		 * their collapsed state changes. See
		 * {@link TextEditorFoldingRegionsChangeKind} for the two event kinds. Pure
		 * text edits do not fire this event.
		 */
		export const onDidChangeTextEditorFoldingRegions: Event<TextEditorFoldingRegionsChangeEvent>;
	}
}
