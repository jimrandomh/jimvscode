/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import assert from 'assert';
import { Lazy } from '../../../../base/common/lazy.js';
import { URI } from '../../../../base/common/uri.js';
import { mock } from '../../../../base/test/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../base/test/common/utils.js';
import { RenderLineNumbersType, TextEditorCursorStyle } from '../../../../editor/common/config/editorOptions.js';
import { NullLogService } from '../../../../platform/log/common/log.js';
import { IFoldingRegionsCollapseDelta, IFoldingRegionsSnapshot, IResolvedTextEditorConfiguration, ITextEditorConfigurationUpdate, MainThreadTextEditorsShape } from '../../common/extHost.protocol.js';
import { ExtHostDocumentData } from '../../common/extHostDocumentData.js';
import { ExtHostTextEditor, ExtHostTextEditorOptions, shiftRegionsForChange } from '../../common/extHostTextEditor.js';
import { Range, TextEditorLineNumbersStyle } from '../../common/extHostTypes.js';
import type * as vscode from 'vscode';

suite('ExtHostTextEditor', () => {

	let editor: ExtHostTextEditor;
	const doc = new ExtHostDocumentData(undefined!, URI.file(''), [
		'aaaa bbbb+cccc abc'
	], '\n', 1, 'text', false, 'utf8');

	setup(() => {
		editor = new ExtHostTextEditor('fake', null!, new NullLogService(), new Lazy(() => doc.document), [], { cursorStyle: TextEditorCursorStyle.Line, insertSpaces: true, lineNumbers: 1, tabSize: 4, indentSize: 4, originalIndentSize: 'tabSize' }, [], 1);
	});

	test('disposed editor', () => {

		assert.ok(editor.value.document);
		editor._acceptViewColumn(3);
		assert.strictEqual(3, editor.value.viewColumn);

		editor.dispose();

		assert.throws(() => editor._acceptViewColumn(2));
		assert.strictEqual(3, editor.value.viewColumn);

		assert.ok(editor.value.document);
		assert.throws(() => editor._acceptOptions(null!));
		assert.throws(() => editor._acceptSelections([]));
	});

	test('API [bug]: registerTextEditorCommand clears redo stack even if no edits are made #55163', async function () {
		let applyCount = 0;
		const editor = new ExtHostTextEditor('edt1',
			new class extends mock<MainThreadTextEditorsShape>() {
				override $tryApplyEdits(): Promise<boolean> {
					applyCount += 1;
					return Promise.resolve(true);
				}
			}, new NullLogService(), new Lazy(() => doc.document), [], { cursorStyle: TextEditorCursorStyle.Line, insertSpaces: true, lineNumbers: 1, tabSize: 4, indentSize: 4, originalIndentSize: 'tabSize' }, [], 1);

		await editor.value.edit(edit => { });
		assert.strictEqual(applyCount, 0);

		await editor.value.edit(edit => { edit.setEndOfLine(1); });
		assert.strictEqual(applyCount, 1);

		await editor.value.edit(edit => { edit.delete(new Range(0, 0, 1, 1)); });
		assert.strictEqual(applyCount, 2);
	});

	ensureNoDisposablesAreLeakedInTestSuite();
});

suite('ExtHostTextEditorOptions', () => {

	let opts: ExtHostTextEditorOptions;
	let calls: ITextEditorConfigurationUpdate[] = [];

	setup(() => {
		calls = [];
		const mockProxy: MainThreadTextEditorsShape = {
			dispose: undefined!,
			$trySetOptions: (id: string, options: ITextEditorConfigurationUpdate) => {
				assert.strictEqual(id, '1');
				calls.push(options);
				return Promise.resolve(undefined);
			},
			$tryShowTextDocument: undefined!,
			$registerTextEditorDecorationType: undefined!,
			$removeTextEditorDecorationType: undefined!,
			$tryShowEditor: undefined!,
			$tryHideEditor: undefined!,
			$trySetDecorations: undefined!,
			$trySetDecorationsFast: undefined!,
			$tryRevealRange: undefined!,
			$trySetSelections: undefined!,
			$tryApplyEdits: undefined!,
			$tryInsertSnippet: undefined!,
			$getDiffInformation: undefined!,
			$requestFoldingRegions: undefined!,
			$releaseFoldingRegions: undefined!
		};
		opts = new ExtHostTextEditorOptions(mockProxy, '1', {
			tabSize: 4,
			indentSize: 4,
			originalIndentSize: 'tabSize',
			insertSpaces: false,
			cursorStyle: TextEditorCursorStyle.Line,
			lineNumbers: RenderLineNumbersType.On
		}, new NullLogService());
	});

	teardown(() => {
		opts = null!;
		calls = null!;
	});

	function assertState(opts: ExtHostTextEditorOptions, expected: Omit<IResolvedTextEditorConfiguration, 'originalIndentSize'>): void {
		const actual = {
			tabSize: opts.value.tabSize,
			indentSize: opts.value.indentSize,
			insertSpaces: opts.value.insertSpaces,
			cursorStyle: opts.value.cursorStyle,
			lineNumbers: opts.value.lineNumbers
		};
		assert.deepStrictEqual(actual, expected);
	}

	test('can set tabSize to the same value', () => {
		opts.value.tabSize = 4;
		assertState(opts, {
			tabSize: 4,
			indentSize: 4,
			insertSpaces: false,
			cursorStyle: TextEditorCursorStyle.Line,
			lineNumbers: RenderLineNumbersType.On
		});
		assert.deepStrictEqual(calls, []);
	});

	test('can change tabSize to positive integer', () => {
		opts.value.tabSize = 1;
		assertState(opts, {
			tabSize: 1,
			indentSize: 4,
			insertSpaces: false,
			cursorStyle: TextEditorCursorStyle.Line,
			lineNumbers: RenderLineNumbersType.On
		});
		assert.deepStrictEqual(calls, [{ tabSize: 1 }]);
	});

	test('can change tabSize to positive float', () => {
		opts.value.tabSize = 2.3;
		assertState(opts, {
			tabSize: 2,
			indentSize: 4,
			insertSpaces: false,
			cursorStyle: TextEditorCursorStyle.Line,
			lineNumbers: RenderLineNumbersType.On
		});
		assert.deepStrictEqual(calls, [{ tabSize: 2 }]);
	});

	test('can change tabSize to a string number', () => {
		opts.value.tabSize = '2';
		assertState(opts, {
			tabSize: 2,
			indentSize: 4,
			insertSpaces: false,
			cursorStyle: TextEditorCursorStyle.Line,
			lineNumbers: RenderLineNumbersType.On
		});
		assert.deepStrictEqual(calls, [{ tabSize: 2 }]);
	});

	test('tabSize can request indentation detection', () => {
		opts.value.tabSize = 'auto';
		assertState(opts, {
			tabSize: 4,
			indentSize: 4,
			insertSpaces: false,
			cursorStyle: TextEditorCursorStyle.Line,
			lineNumbers: RenderLineNumbersType.On
		});
		assert.deepStrictEqual(calls, [{ tabSize: 'auto' }]);
	});

	test('ignores invalid tabSize 1', () => {
		opts.value.tabSize = null!;
		assertState(opts, {
			tabSize: 4,
			indentSize: 4,
			insertSpaces: false,
			cursorStyle: TextEditorCursorStyle.Line,
			lineNumbers: RenderLineNumbersType.On
		});
		assert.deepStrictEqual(calls, []);
	});

	test('ignores invalid tabSize 2', () => {
		opts.value.tabSize = -5;
		assertState(opts, {
			tabSize: 4,
			indentSize: 4,
			insertSpaces: false,
			cursorStyle: TextEditorCursorStyle.Line,
			lineNumbers: RenderLineNumbersType.On
		});
		assert.deepStrictEqual(calls, []);
	});

	test('ignores invalid tabSize 3', () => {
		opts.value.tabSize = 'hello';
		assertState(opts, {
			tabSize: 4,
			indentSize: 4,
			insertSpaces: false,
			cursorStyle: TextEditorCursorStyle.Line,
			lineNumbers: RenderLineNumbersType.On
		});
		assert.deepStrictEqual(calls, []);
	});

	test('ignores invalid tabSize 4', () => {
		opts.value.tabSize = '-17';
		assertState(opts, {
			tabSize: 4,
			indentSize: 4,
			insertSpaces: false,
			cursorStyle: TextEditorCursorStyle.Line,
			lineNumbers: RenderLineNumbersType.On
		});
		assert.deepStrictEqual(calls, []);
	});

	test('can set indentSize to the same value', () => {
		opts.value.indentSize = 4;
		assertState(opts, {
			tabSize: 4,
			indentSize: 4,
			insertSpaces: false,
			cursorStyle: TextEditorCursorStyle.Line,
			lineNumbers: RenderLineNumbersType.On
		});
		assert.deepStrictEqual(calls, [{ indentSize: 4 }]);
	});

	test('can change indentSize to positive integer', () => {
		opts.value.indentSize = 1;
		assertState(opts, {
			tabSize: 4,
			indentSize: 1,
			insertSpaces: false,
			cursorStyle: TextEditorCursorStyle.Line,
			lineNumbers: RenderLineNumbersType.On
		});
		assert.deepStrictEqual(calls, [{ indentSize: 1 }]);
	});

	test('can change indentSize to positive float', () => {
		opts.value.indentSize = 2.3;
		assertState(opts, {
			tabSize: 4,
			indentSize: 2,
			insertSpaces: false,
			cursorStyle: TextEditorCursorStyle.Line,
			lineNumbers: RenderLineNumbersType.On
		});
		assert.deepStrictEqual(calls, [{ indentSize: 2 }]);
	});

	test('can change indentSize to a string number', () => {
		// eslint-disable-next-line local/code-no-any-casts
		opts.value.indentSize = <any>'2';
		assertState(opts, {
			tabSize: 4,
			indentSize: 2,
			insertSpaces: false,
			cursorStyle: TextEditorCursorStyle.Line,
			lineNumbers: RenderLineNumbersType.On
		});
		assert.deepStrictEqual(calls, [{ indentSize: 2 }]);
	});

	test('indentSize can request to use tabSize', () => {
		opts.value.indentSize = 'tabSize';
		assertState(opts, {
			tabSize: 4,
			indentSize: 4,
			insertSpaces: false,
			cursorStyle: TextEditorCursorStyle.Line,
			lineNumbers: RenderLineNumbersType.On
		});
		assert.deepStrictEqual(calls, [{ indentSize: 'tabSize' }]);
	});

	test('indentSize cannot request indentation detection', () => {
		// eslint-disable-next-line local/code-no-any-casts
		opts.value.indentSize = <any>'auto';
		assertState(opts, {
			tabSize: 4,
			indentSize: 4,
			insertSpaces: false,
			cursorStyle: TextEditorCursorStyle.Line,
			lineNumbers: RenderLineNumbersType.On
		});
		assert.deepStrictEqual(calls, []);
	});

	test('ignores invalid indentSize 1', () => {
		opts.value.indentSize = null!;
		assertState(opts, {
			tabSize: 4,
			indentSize: 4,
			insertSpaces: false,
			cursorStyle: TextEditorCursorStyle.Line,
			lineNumbers: RenderLineNumbersType.On
		});
		assert.deepStrictEqual(calls, []);
	});

	test('ignores invalid indentSize 2', () => {
		opts.value.indentSize = -5;
		assertState(opts, {
			tabSize: 4,
			indentSize: 4,
			insertSpaces: false,
			cursorStyle: TextEditorCursorStyle.Line,
			lineNumbers: RenderLineNumbersType.On
		});
		assert.deepStrictEqual(calls, []);
	});

	test('ignores invalid indentSize 3', () => {
		// eslint-disable-next-line local/code-no-any-casts
		opts.value.indentSize = <any>'hello';
		assertState(opts, {
			tabSize: 4,
			indentSize: 4,
			insertSpaces: false,
			cursorStyle: TextEditorCursorStyle.Line,
			lineNumbers: RenderLineNumbersType.On
		});
		assert.deepStrictEqual(calls, []);
	});

	test('ignores invalid indentSize 4', () => {
		// eslint-disable-next-line local/code-no-any-casts
		opts.value.indentSize = <any>'-17';
		assertState(opts, {
			tabSize: 4,
			indentSize: 4,
			insertSpaces: false,
			cursorStyle: TextEditorCursorStyle.Line,
			lineNumbers: RenderLineNumbersType.On
		});
		assert.deepStrictEqual(calls, []);
	});

	test('can set insertSpaces to the same value', () => {
		opts.value.insertSpaces = false;
		assertState(opts, {
			tabSize: 4,
			indentSize: 4,
			insertSpaces: false,
			cursorStyle: TextEditorCursorStyle.Line,
			lineNumbers: RenderLineNumbersType.On
		});
		assert.deepStrictEqual(calls, []);
	});

	test('can set insertSpaces to boolean', () => {
		opts.value.insertSpaces = true;
		assertState(opts, {
			tabSize: 4,
			indentSize: 4,
			insertSpaces: true,
			cursorStyle: TextEditorCursorStyle.Line,
			lineNumbers: RenderLineNumbersType.On
		});
		assert.deepStrictEqual(calls, [{ insertSpaces: true }]);
	});

	test('can set insertSpaces to false string', () => {
		opts.value.insertSpaces = 'false';
		assertState(opts, {
			tabSize: 4,
			indentSize: 4,
			insertSpaces: false,
			cursorStyle: TextEditorCursorStyle.Line,
			lineNumbers: RenderLineNumbersType.On
		});
		assert.deepStrictEqual(calls, []);
	});

	test('can set insertSpaces to truey', () => {
		opts.value.insertSpaces = 'hello';
		assertState(opts, {
			tabSize: 4,
			indentSize: 4,
			insertSpaces: true,
			cursorStyle: TextEditorCursorStyle.Line,
			lineNumbers: RenderLineNumbersType.On
		});
		assert.deepStrictEqual(calls, [{ insertSpaces: true }]);
	});

	test('insertSpaces can request indentation detection', () => {
		opts.value.insertSpaces = 'auto';
		assertState(opts, {
			tabSize: 4,
			indentSize: 4,
			insertSpaces: false,
			cursorStyle: TextEditorCursorStyle.Line,
			lineNumbers: RenderLineNumbersType.On
		});
		assert.deepStrictEqual(calls, [{ insertSpaces: 'auto' }]);
	});

	test('can set cursorStyle to same value', () => {
		opts.value.cursorStyle = TextEditorCursorStyle.Line;
		assertState(opts, {
			tabSize: 4,
			indentSize: 4,
			insertSpaces: false,
			cursorStyle: TextEditorCursorStyle.Line,
			lineNumbers: RenderLineNumbersType.On
		});
		assert.deepStrictEqual(calls, []);
	});

	test('can change cursorStyle', () => {
		opts.value.cursorStyle = TextEditorCursorStyle.Block;
		assertState(opts, {
			tabSize: 4,
			indentSize: 4,
			insertSpaces: false,
			cursorStyle: TextEditorCursorStyle.Block,
			lineNumbers: RenderLineNumbersType.On
		});
		assert.deepStrictEqual(calls, [{ cursorStyle: TextEditorCursorStyle.Block }]);
	});

	test('can set lineNumbers to same value', () => {
		opts.value.lineNumbers = TextEditorLineNumbersStyle.On;
		assertState(opts, {
			tabSize: 4,
			indentSize: 4,
			insertSpaces: false,
			cursorStyle: TextEditorCursorStyle.Line,
			lineNumbers: RenderLineNumbersType.On
		});
		assert.deepStrictEqual(calls, []);
	});

	test('can change lineNumbers', () => {
		opts.value.lineNumbers = TextEditorLineNumbersStyle.Off;
		assertState(opts, {
			tabSize: 4,
			indentSize: 4,
			insertSpaces: false,
			cursorStyle: TextEditorCursorStyle.Line,
			lineNumbers: RenderLineNumbersType.Off
		});
		assert.deepStrictEqual(calls, [{ lineNumbers: RenderLineNumbersType.Off }]);
	});

	test('can do bulk updates 0', () => {
		opts.assign({
			tabSize: 4,
			indentSize: 4,
			insertSpaces: false,
			cursorStyle: TextEditorCursorStyle.Line,
			lineNumbers: TextEditorLineNumbersStyle.On
		});
		assertState(opts, {
			tabSize: 4,
			indentSize: 4,
			insertSpaces: false,
			cursorStyle: TextEditorCursorStyle.Line,
			lineNumbers: RenderLineNumbersType.On
		});
		assert.deepStrictEqual(calls, [{ indentSize: 4 }]);
	});

	test('can do bulk updates 1', () => {
		opts.assign({
			tabSize: 'auto',
			insertSpaces: true
		});
		assertState(opts, {
			tabSize: 4,
			indentSize: 4,
			insertSpaces: true,
			cursorStyle: TextEditorCursorStyle.Line,
			lineNumbers: RenderLineNumbersType.On
		});
		assert.deepStrictEqual(calls, [{ tabSize: 'auto', insertSpaces: true }]);
	});

	test('can do bulk updates 2', () => {
		opts.assign({
			tabSize: 3,
			insertSpaces: 'auto'
		});
		assertState(opts, {
			tabSize: 3,
			indentSize: 4,
			insertSpaces: false,
			cursorStyle: TextEditorCursorStyle.Line,
			lineNumbers: RenderLineNumbersType.On
		});
		assert.deepStrictEqual(calls, [{ tabSize: 3, insertSpaces: 'auto' }]);
	});

	test('can do bulk updates 3', () => {
		opts.assign({
			cursorStyle: TextEditorCursorStyle.Block,
			lineNumbers: TextEditorLineNumbersStyle.Relative
		});
		assertState(opts, {
			tabSize: 4,
			indentSize: 4,
			insertSpaces: false,
			cursorStyle: TextEditorCursorStyle.Block,
			lineNumbers: RenderLineNumbersType.Relative
		});
		assert.deepStrictEqual(calls, [{ cursorStyle: TextEditorCursorStyle.Block, lineNumbers: RenderLineNumbersType.Relative }]);
	});

	ensureNoDisposablesAreLeakedInTestSuite();
});

suite('ExtHostTextEditor folding mirror', () => {

	function makeDoc(): ExtHostDocumentData {
		return new ExtHostDocumentData(undefined!, URI.file(''), [
			'line 0', 'line 1', 'line 2', 'line 3', 'line 4', 'line 5', 'line 6', 'line 7',
		], '\n', 1, 'text', false, 'utf8');
	}

	function makeEditor(doc: ExtHostDocumentData, proxy?: MainThreadTextEditorsShape): ExtHostTextEditor {
		const realProxy = proxy ?? new class extends mock<MainThreadTextEditorsShape>() {
			override $requestFoldingRegions(): void { }
			override $releaseFoldingRegions(): void { }
		};
		return new ExtHostTextEditor('fake', realProxy, new NullLogService(), new Lazy(() => doc.document), [], { cursorStyle: TextEditorCursorStyle.Line, insertSpaces: true, lineNumbers: 1, tabSize: 4, indentSize: 4, originalIndentSize: 'tabSize' }, [], 1);
	}

	function snapshot(regions: ReadonlyArray<{ id: number; start: number; end: number; isCollapsed?: boolean; level?: number }>): IFoldingRegionsSnapshot {
		return {
			documentVersion: 1,
			regions: regions.map(r => ({
				id: r.id,
				startLineNumber: r.start,
				endLineNumber: r.end,
				isCollapsed: r.isCollapsed ?? false,
				level: r.level ?? 0,
			})),
		};
	}

	function fakeChange(startLine: number, startChar: number, endLine: number, endChar: number, text: string): vscode.TextDocumentContentChangeEvent {
		return {
			range: new Range(startLine, startChar, endLine, endChar),
			rangeOffset: 0,
			rangeLength: 0,
			text,
		};
	}

	test('accept structural snapshot converts to 0-based ranges', () => {
		const editor = makeEditor(makeDoc());
		editor._acceptFoldingRegions(snapshot([
			{ id: 1, start: 2, end: 5, level: 0 },
		]));
		const regions = editor.value.foldingRegions;
		assert.strictEqual(regions.length, 1);
		assert.strictEqual(regions[0].id, 1);
		assert.strictEqual(regions[0].range.start.line, 1);
		assert.strictEqual(regions[0].range.end.line, 4);
		assert.strictEqual(regions[0].isCollapsed, false);
	});

	test('collapse delta updates by id, preserves others', () => {
		const editor = makeEditor(makeDoc());
		editor._acceptFoldingRegions(snapshot([
			{ id: 1, start: 1, end: 3, level: 0 },
			{ id: 2, start: 5, end: 7, level: 0 },
		]));
		const delta: IFoldingRegionsCollapseDelta = {
			documentVersion: 2,
			changes: [{ id: 2, isCollapsed: true }],
		};
		const changed = editor._acceptFoldingCollapseState(delta);
		assert.strictEqual(changed.length, 1);
		assert.strictEqual(changed[0].id, 2);
		assert.strictEqual(changed[0].isCollapsed, true);

		const regions = editor.value.foldingRegions;
		assert.strictEqual(regions[0].isCollapsed, false);
		assert.strictEqual(regions[1].isCollapsed, true);
		// IDs preserved across collapse delta
		assert.strictEqual(regions[0].id, 1);
		assert.strictEqual(regions[1].id, 2);
	});

	test('collapse delta ignores unknown ids', () => {
		const editor = makeEditor(makeDoc());
		editor._acceptFoldingRegions(snapshot([
			{ id: 1, start: 1, end: 3, level: 0 },
		]));
		const changed = editor._acceptFoldingCollapseState({
			documentVersion: 2,
			changes: [{ id: 999, isCollapsed: true }],
		});
		assert.strictEqual(changed.length, 0);
		assert.strictEqual(editor.value.foldingRegions[0].isCollapsed, false);
	});

	test('reading foldingRegions activates the mirror exactly once', () => {
		let requestCount = 0;
		const proxy = new class extends mock<MainThreadTextEditorsShape>() {
			override $requestFoldingRegions(): void { requestCount++; }
			override $releaseFoldingRegions(): void { }
		};
		const editor = makeEditor(makeDoc(), proxy);

		assert.strictEqual(editor.isFoldingMirrorActive(), false);
		void editor.value.foldingRegions;
		assert.strictEqual(editor.isFoldingMirrorActive(), true);
		assert.strictEqual(requestCount, 1);
		void editor.value.foldingRegions;
		void editor.value.foldingRegions;
		assert.strictEqual(requestCount, 1, 'subsequent reads should not re-activate');
	});

	test('shiftRegionsForChange: insert lines above a fold shifts both ends', () => {
		const editor = makeEditor(makeDoc());
		editor._acceptFoldingRegions(snapshot([
			{ id: 1, start: 4, end: 7, level: 0 },  // 0-based: [3, 6]
		]));
		editor._activateFoldingMirror();
		// Insert two newlines at start of line 1 (0-based) => +2 lines above the fold.
		editor._shiftFoldingRanges([fakeChange(1, 0, 1, 0, '\n\n')]);
		const regions = editor.value.foldingRegions;
		assert.strictEqual(regions[0].range.start.line, 5);
		assert.strictEqual(regions[0].range.end.line, 8);
	});

	test('shiftRegionsForChange: insert inside a fold extends its end only', () => {
		const editor = makeEditor(makeDoc());
		editor._acceptFoldingRegions(snapshot([
			{ id: 1, start: 2, end: 6, level: 0 },  // 0-based: [1, 5]
		]));
		editor._activateFoldingMirror();
		editor._shiftFoldingRanges([fakeChange(3, 0, 3, 0, '\n')]);
		const regions = editor.value.foldingRegions;
		assert.strictEqual(regions[0].range.start.line, 1);
		assert.strictEqual(regions[0].range.end.line, 6);
	});

	test('shiftRegionsForChange: delete lines below a fold leaves it alone', () => {
		const editor = makeEditor(makeDoc());
		editor._acceptFoldingRegions(snapshot([
			{ id: 1, start: 1, end: 3, level: 0 },  // 0-based: [0, 2]
		]));
		editor._activateFoldingMirror();
		editor._shiftFoldingRanges([fakeChange(5, 0, 7, 0, '')]);
		const regions = editor.value.foldingRegions;
		assert.strictEqual(regions[0].range.start.line, 0);
		assert.strictEqual(regions[0].range.end.line, 2);
	});

	test('shiftRegionsForChange: edit fully consuming a fold drops it', () => {
		const editor = makeEditor(makeDoc());
		editor._acceptFoldingRegions(snapshot([
			{ id: 1, start: 2, end: 4, level: 0 },  // 0-based: [1, 3]
		]));
		editor._activateFoldingMirror();
		editor._shiftFoldingRanges([fakeChange(0, 0, 5, 0, '')]);
		assert.strictEqual(editor.value.foldingRegions.length, 0);
	});

	test('shiftRegionsForChange: no-op when no edits or no regions', () => {
		const noRegions = shiftRegionsForChange([], fakeChange(0, 0, 0, 0, 'x'));
		assert.strictEqual(noRegions.length, 0);
	});

	test('shifting is idempotent w.r.t. structure event arrival order', () => {
		// Shift then receive corrected structural; ensure the new snapshot fully
		// replaces local shifted state (fresh IDs, fresh coords).
		const editor = makeEditor(makeDoc());
		editor._acceptFoldingRegions(snapshot([
			{ id: 1, start: 3, end: 6, level: 0 },
		]));
		editor._activateFoldingMirror();
		editor._shiftFoldingRanges([fakeChange(0, 0, 0, 0, '\n')]);  // shifts to [3,6] in 0-based
		editor._acceptFoldingRegions(snapshot([
			{ id: 99, start: 4, end: 7, level: 0 },  // 0-based: [3, 6]
		]));
		const regions = editor.value.foldingRegions;
		assert.strictEqual(regions.length, 1);
		assert.strictEqual(regions[0].id, 99, 'structural event must assign fresh ids');
	});

	ensureNoDisposablesAreLeakedInTestSuite();
});
