/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable, DisposableStore, IDisposable } from '../../../base/common/lifecycle.js';
import { ICodeEditor } from '../../../editor/browser/editorBrowser.js';
import { FoldingController } from '../../../editor/contrib/folding/browser/folding.js';
import { FoldingModel, FoldingModelChangeEvent } from '../../../editor/contrib/folding/browser/foldingModel.js';
import {
	ExtHostEditorsShape,
	IFoldingCollapseStateChangeDto,
	IFoldingRegionDto,
	IFoldingRegionsCollapseDelta,
	IFoldingRegionsSnapshot,
} from '../common/extHost.protocol.js';
import { MainThreadTextEditor } from './mainThreadEditor.js';

interface TrackedRegion {
	readonly id: number;
	readonly startLineNumber: number;
	readonly endLineNumber: number;
	isCollapsed: boolean;
	readonly level: number;
}

/**
 * Mirrors the {@link FoldingModel} of a single {@link MainThreadTextEditor} to the
 * extension host while activated. Activation/deactivation is driven by
 * `$requestFoldingRegions` / `$releaseFoldingRegions` from the extension host.
 */
export class MainThreadEditorFoldingTracker extends Disposable {

	private _modelSubscription = this._register(new DisposableStore());
	private _editorSubscription = this._register(new DisposableStore());
	private _lastRegions: TrackedRegion[] = [];
	private _nextRegionId = 1;
	private _started = false;

	constructor(
		private readonly _editorId: string,
		private readonly _textEditor: MainThreadTextEditor,
		private readonly _proxy: ExtHostEditorsShape,
	) {
		super();
	}

	start(): void {
		if (this._started) {
			return;
		}
		this._started = true;
		this._attachToCurrentCodeEditor();
	}

	private _attachToCurrentCodeEditor(): void {
		this._editorSubscription.clear();
		this._modelSubscription.clear();
		this._lastRegions = [];

		const codeEditor = this._textEditor.getCodeEditor();
		if (!codeEditor) {
			// No backing code editor; the mirror stays empty until one binds.
			// MainThreadTextEditors creates a fresh tracker when an editor rebinds.
			return;
		}

		this._editorSubscription.add(codeEditor.onDidChangeModel(() => {
			this._attachToFoldingModel(codeEditor);
		}));
		this._attachToFoldingModel(codeEditor);
	}

	private _attachToFoldingModel(codeEditor: ICodeEditor): void {
		this._modelSubscription.clear();
		const controller = FoldingController.get(codeEditor);
		if (!controller) {
			this._publishEmpty(codeEditor);
			return;
		}
		const promise = controller.getFoldingModel();
		if (!promise) {
			this._publishEmpty(codeEditor);
			return;
		}

		let disposed = false;
		this._modelSubscription.add({ dispose: () => { disposed = true; } });

		promise.then(model => {
			if (disposed || !model) {
				if (!disposed) {
					this._publishEmpty(codeEditor);
				}
				return;
			}
			this._modelSubscription.add(model.onDidChange(e => this._onFoldingModelChanged(model, e, codeEditor)));
			// Initial structural snapshot now that we have a model.
			this._publishStructural(model, codeEditor);
		}, () => { /* swallow; activation may race with editor disposal */ });
	}

	private _onFoldingModelChanged(model: FoldingModel, e: FoldingModelChangeEvent, codeEditor: ICodeEditor): void {
		if (e.collapseStateChanged && e.collapseStateChanged.length > 0 && this._regionGeometryUnchanged(model)) {
			this._publishCollapseDelta(model, codeEditor);
		} else {
			this._publishStructural(model, codeEditor);
		}
	}

	private _regionGeometryUnchanged(model: FoldingModel): boolean {
		const regions = model.regions;
		if (regions.length !== this._lastRegions.length) {
			return false;
		}
		for (let i = 0; i < regions.length; i++) {
			const r = this._lastRegions[i];
			if (regions.getStartLineNumber(i) !== r.startLineNumber || regions.getEndLineNumber(i) !== r.endLineNumber) {
				return false;
			}
		}
		return true;
	}

	private _publishEmpty(codeEditor: ICodeEditor): void {
		const documentVersion = codeEditor.getModel()?.getVersionId() ?? 0;
		this._lastRegions = [];
		const snapshot: IFoldingRegionsSnapshot = { documentVersion, regions: [] };
		this._proxy.$acceptEditorFoldingRegions(this._editorId, snapshot);
	}

	private _publishStructural(model: FoldingModel, codeEditor: ICodeEditor): void {
		const documentVersion = codeEditor.getModel()?.getVersionId() ?? model.textModel.getVersionId();
		const regions = model.regions;
		const levels = this._computeLevels(model);
		const tracked: TrackedRegion[] = new Array(regions.length);
		const dtos: IFoldingRegionDto[] = new Array(regions.length);
		for (let i = 0; i < regions.length; i++) {
			const id = this._nextRegionId++;
			const startLineNumber = regions.getStartLineNumber(i);
			const endLineNumber = regions.getEndLineNumber(i);
			const isCollapsed = regions.isCollapsed(i);
			const level = levels[i];
			tracked[i] = { id, startLineNumber, endLineNumber, isCollapsed, level };
			dtos[i] = { id, startLineNumber, endLineNumber, isCollapsed, level };
		}
		this._lastRegions = tracked;
		const snapshot: IFoldingRegionsSnapshot = { documentVersion, regions: dtos };
		this._proxy.$acceptEditorFoldingRegions(this._editorId, snapshot);
	}

	private _publishCollapseDelta(model: FoldingModel, codeEditor: ICodeEditor): void {
		const documentVersion = codeEditor.getModel()?.getVersionId() ?? model.textModel.getVersionId();
		const regions = model.regions;
		const changes: IFoldingCollapseStateChangeDto[] = [];
		for (let i = 0; i < regions.length; i++) {
			const tracked = this._lastRegions[i];
			const isCollapsed = regions.isCollapsed(i);
			if (tracked.isCollapsed !== isCollapsed) {
				tracked.isCollapsed = isCollapsed;
				changes.push({ id: tracked.id, isCollapsed });
			}
		}
		if (changes.length === 0) {
			return;
		}
		const delta: IFoldingRegionsCollapseDelta = { documentVersion, changes };
		this._proxy.$acceptEditorFoldingCollapseState(this._editorId, delta);
	}

	private _computeLevels(model: FoldingModel): number[] {
		const regions = model.regions;
		const levels = new Array<number>(regions.length);
		for (let i = 0; i < regions.length; i++) {
			const parent = regions.getParentIndex(i);
			levels[i] = parent < 0 ? 0 : levels[parent] + 1;
		}
		return levels;
	}

	override dispose(): void {
		super.dispose();
		this._lastRegions = [];
	}
}

/**
 * Manages per-editor {@link MainThreadEditorFoldingTracker} instances. Track
 * activations come from `$requestFoldingRegions`; releases tear the tracker down.
 */
export class MainThreadEditorFoldingActivator implements IDisposable {

	private readonly _trackers = new Map<string, MainThreadEditorFoldingTracker>();

	constructor(private readonly _proxy: ExtHostEditorsShape) { }

	dispose(): void {
		for (const tracker of this._trackers.values()) {
			tracker.dispose();
		}
		this._trackers.clear();
	}

	request(editorId: string, textEditor: MainThreadTextEditor): void {
		if (this._trackers.has(editorId)) {
			return;
		}
		const tracker = new MainThreadEditorFoldingTracker(editorId, textEditor, this._proxy);
		this._trackers.set(editorId, tracker);
		tracker.start();
	}

	release(editorId: string): void {
		const tracker = this._trackers.get(editorId);
		if (tracker) {
			tracker.dispose();
			this._trackers.delete(editorId);
		}
	}

	editorRemoved(editorId: string): void {
		this.release(editorId);
	}
}
