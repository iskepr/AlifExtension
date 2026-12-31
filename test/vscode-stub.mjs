// بديل مبسّط لوحدة `vscode` عشان الاختبارات تقدر تشغّل الإضافة من غير محرر.
// بيسجّل كل حاجة الإضافة بتعملها: أوامر، providers، تشخيصات، شريط الحالة.

function generic(name) {
	return new Proxy(function () {}, {
		get(target, prop) {
			if (prop === Symbol.toPrimitive) return () => '';
			if (prop === Symbol.iterator) return function* () {};
			if (prop === 'then') return undefined;
			if (prop === 'length') return 0;
			return generic(name + '.' + String(prop));
		},
		apply() {
			return generic(name + '()');
		},
		construct() {
			return generic('new ' + name);
		},
	});
}

function disposable(onDispose) {
	return { dispose: onDispose || (() => {}) };
}

// أي حاجة الإضافة تستخدمها ومش موجودة في البديل تترجع دالة فاضية بدل ما الاختبار يقع
function withFallback(namespace, label, log) {
	return new Proxy(namespace, {
		get(target, prop) {
			if (prop in target) return target[prop];
			if (prop === Symbol.toPrimitive) return () => '';
			if (prop === 'then') return undefined;
			log.unknown.push(label + '.' + String(prop));
			return generic(label + '.' + String(prop));
		},
	});
}

export function createVscode() {
	const log = {
		commands: [],
		providers: [],
		diagnostics: [],
		statusBar: [],
		decorations: [],
		listeners: [],
		outputs: [],
		terminals: [],
		opened: [],
		handlers: {},
		notices: [],
		unknown: [],
		configuration: {},
	};

	const event = () => disposable();

	const configuration = () => ({
		get: (key, fallback) => (log.configuration && key in log.configuration ? log.configuration[key] : fallback),
		has: (key) => !!(log.configuration && key in log.configuration),
		inspect: () => undefined,
		update: async () => undefined,
	});

	const record = (list, value) => {
		list.push(value);
		return disposable();
	};

	const uri = (path) => ({
		scheme: 'file',
		fsPath: path,
		path,
		toString: () => 'file://' + path,
		with: (change) => uri(change && change.path !== undefined ? change.path : path),
	});

	const api = {
		version: '1.95.0',

		window: {
			activeTextEditor: undefined,
			visibleTextEditors: [],
			terminals: [],
			showInformationMessage: async (message) => record(log.notices, { kind: 'info', message }),
			showWarningMessage: async (message) => record(log.notices, { kind: 'warning', message }),
			showErrorMessage: async (message) => {
				record(log.notices, { kind: 'error', message });
				return undefined;
			},
			showQuickPick: async () => undefined,
			showInputBox: async () => undefined,
			showTextDocument: async () => generic('showTextDocument'),
			createOutputChannel: (name) => {
				const channel = {
					name,
					lines: [],
					append: (text) => channel.lines.push(String(text)),
					appendLine: (text) => channel.lines.push(String(text)),
					replace: () => {},
					clear: () => {},
					show: () => {},
					hide: () => {},
					dispose: () => {},
				};
				log.outputs.push(channel);
				return channel;
			},
			createStatusBarItem: (...args) => {
				const item = {
					text: '',
					tooltip: '',
					command: undefined,
					visible: false,
					show: function () {
						this.visible = true;
					},
					hide: function () {
						this.visible = false;
					},
					dispose: () => {},
					alignment: args[0],
					priority: args[1],
				};
				log.statusBar.push(item);
				return item;
			},
			createTextEditorDecorationType: (options) => {
				const type = { options, dispose: () => {}, key: 'decoration-' + log.decorations.length };
				log.decorations.push(type);
				return type;
			},
			createWebviewPanel: (viewType, title) => {
				const panel = {
					viewType,
					title,
					webview: {
						html: '',
						options: {},
						cspSource: 'vscode-resource:',
						asWebviewUri: (value) => value,
						onDidReceiveMessage: () => disposable(),
						postMessage: async () => true,
					},
					onDidDispose: () => disposable(),
					onDidChangeViewState: () => disposable(),
					reveal: () => {},
					dispose: () => {},
					visible: true,
				};
				return panel;
			},
			createTerminal: (options) => {
				const pty = options && options.pty ? options.pty : null;
				if (pty && pty.open) pty.open();
				const terminal = {
					name: (options && options.name) || 'alif',
					pty,
					written: [],
					sent: [],
					sendText: (text) => terminal.sent.push(text),
					show: () => {},
					hide: () => {},
					dispose: () => {
						const index = api.window.terminals.indexOf(terminal);
						if (index !== -1) {
							api.window.terminals.splice(index, 1);
						}
						// زي VS Code: قفل الطرفية بينادي close بتاع الـpty وبعدها بيبلّغ المستمعين
						if (pty && pty.close) pty.close();
						if (log.handlers.onDidCloseTerminal) log.handlers.onDidCloseTerminal(terminal);
					},
					exitStatus: undefined,
				};
				if (pty && pty.onDidWrite) pty.onDidWrite((text) => terminal.written.push(text));
				log.terminals.push(terminal);
				api.window.terminals.push(terminal);
				return terminal;
			},
			onDidChangeVisibleTextEditors: () => record(log.listeners, 'onDidChangeVisibleTextEditors'),
			onDidChangeActiveTextEditor: () => record(log.listeners, 'onDidChangeActiveTextEditor'),
			onDidCloseTerminal: (callback) => {
				log.handlers.onDidCloseTerminal = callback;
				return disposable();
			},
			withProgress: (_options, task) =>
				task({ report: () => {} }, { isCancellationRequested: false, onCancellationRequested: () => disposable() }),
			registerWebviewPanelSerializer: () => record(log.providers, { kind: 'webviewSerializer' }),
		},

		workspace: {
			workspaceFolders: undefined,
			textDocuments: [],
			rootPath: undefined,
			name: undefined,
			isTrusted: true,
			getConfiguration: () => configuration(),
			getWorkspaceFolder: () => undefined,
			asRelativePath: (value) => value,
			applyEdit: async () => true,
			openTextDocument: async (path) => {
				log.opened.push(path);
				return {
				uri: uri(typeof path === 'string' ? path : '/sample.alif'),
				fileName: typeof path === 'string' ? path : '/sample.alif',
				languageId: 'alif',
				version: 1,
				lineCount: 0,
				getText: () => '',
				lineAt: () => ({ text: '', range: new api.Range(0, 0, 0, 0) }),
				positionAt: (offset) => new api.Position(offset, 0),
				getWordRangeAtPosition: () => undefined,
					save: async () => true,
				};
			},
			findFiles: async () => [],
			fs: {
				readFile: async () => new Uint8Array(),
				writeFile: async () => {},
				stat: async () => ({ type: 1 }),
				readDirectory: async () => [],
				createDirectory: async () => {},
			},
			onDidChangeTextDocument: () => record(log.listeners, 'onDidChangeTextDocument'),
			onDidOpenTextDocument: (callback) => {
				log.handlers.onDidOpen = callback;
				return record(log.listeners, 'onDidOpenTextDocument');
			},
			onDidCloseTextDocument: () => record(log.listeners, 'onDidCloseTextDocument'),
			onDidSaveTextDocument: (callback) => {
				log.handlers.save = callback;
				return record(log.listeners, 'onDidSaveTextDocument');
			},
			onDidCreateFiles: (callback) => {
				log.handlers.createFiles = callback;
				return record(log.listeners, 'onDidCreateFiles');
			},
			onDidDeleteFiles: (callback) => {
				log.handlers.deleteFiles = callback;
				return record(log.listeners, 'onDidDeleteFiles');
			},
			onDidRenameFiles: (callback) => {
				log.handlers.renameFiles = callback;
				return record(log.listeners, 'onDidRenameFiles');
			},
			onDidChangeConfiguration: (callback) => {
				log.handlers.configChanged = callback;
				return record(log.listeners, 'onDidChangeConfiguration');
			},
			onDidChangeWorkspaceFolders: () => record(log.listeners, 'onDidChangeWorkspaceFolders'),
		},

		FoldingRangeKind: { Comment: 'comment', Imports: 'imports', Region: 'region' },
	SemanticTokens: class SemanticTokens {
		constructor(data) {
			this.data = data;
		}
	},
	SemanticTokensLegend: class SemanticTokensLegend {
		constructor(tokenTypes, tokenModifiers) {
			this.tokenTypes = tokenTypes;
			this.tokenModifiers = tokenModifiers;
		}
	},
	languages: {
			registerHoverProvider: (selector, provider) => {
				log.providers.push({ kind: 'hover', selector, provider });
				return disposable();
			},
			registerSignatureHelpProvider: (selector, provider) => {
				log.providers.push({ kind: 'signatureHelp', selector, provider });
				return disposable();
			},
			registerDocumentFormattingEditProvider: (selector, provider) => {
				log.providers.push({ kind: 'formatting', selector, provider });
				return disposable();
			},
			registerDocumentRangeFormattingEditProvider: (selector, provider) => {
				log.providers.push({ kind: 'rangeFormatting', selector, provider });
				return disposable();
			},
			registerCompletionItemProvider: (selector, provider) => {
				log.providers.push({ kind: 'completion', selector, provider });
				return disposable();
			},
			registerCodeActionsProvider: (selector, provider) => {
				log.providers.push({ kind: 'codeActions', selector, provider });
				return disposable();
			},
			registerCodeLensProvider: (selector, provider) => {
				log.providers.push({ kind: 'codeLens', selector, provider });
				return disposable();
			},
			registerRenameProvider: (selector, provider) => {
				log.providers.push({ kind: 'rename', selector, provider });
				return disposable();
			},
			registerWorkspaceSymbolProvider: (provider) => {
				log.providers.push({ kind: 'workspaceSymbol', provider });
				return disposable();
			},
			registerDocumentHighlightProvider: (selector, provider) => {
				log.providers.push({ kind: 'documentHighlight', selector, provider });
				return disposable();
			},
			registerDocumentSymbolProvider: (selector, provider) => {
				log.providers.push({ kind: 'documentSymbol', selector, provider });
				return disposable();
			},
			registerDocumentSemanticTokensProvider: (selector, provider, legend) => {
				log.providers.push({ kind: 'semanticTokens', selector, provider, legend });
				return disposable();
			},
			registerFoldingRangeProvider: (selector, provider) => {
				log.providers.push({ kind: 'foldingRange', selector, provider });
				return disposable();
			},
			registerDefinitionProvider: (selector, provider) => {
				log.providers.push({ kind: 'definition', selector, provider });
				return disposable();
			},
			registerReferenceProvider: (selector, provider) => {
				log.providers.push({ kind: 'references', selector, provider });
				return disposable();
			},
			registerCallHierarchyProvider: (selector, provider) => {
				log.providers.push({ kind: 'callHierarchy', selector, provider });
				return disposable();
			},
			registerOnTypeFormattingEditProvider: (selector, provider, firstTrigger, moreTriggers) => {
				log.providers.push({ kind: 'onTypeFormatting', selector, provider, triggers: [firstTrigger].concat(moreTriggers || []) });
				return disposable();
			},
			registerInlayHintsProvider: (selector, provider) => {
				log.providers.push({ kind: 'inlayHint', selector, provider });
				return disposable();
			},
			createDiagnosticCollection: (name) => {
				const collection = {
					name,
					sets: [],
					set: (uri, items) => collection.sets.push({ uri, items }),
					delete: () => {},
					clear: () => collection.sets.push({ uri: null, items: [] }),
					dispose: () => {},
				};
				log.diagnostics.push(collection);
				return collection;
			},
			setLanguageConfiguration: () => disposable(),
		},

		commands: {
			registerCommand: (id, callback) => {
				log.commands.push({ id, callback });
				return disposable();
			},
			registerTextEditorCommand: (id, callback) => {
				log.commands.push({ id, callback });
				return disposable();
			},
			executeCommand: async () => undefined,
			getCommands: async () => [],
		},

		env: {
			language: 'ar',
			appName: 'Visual Studio Code',
			appHost: 'desktop',
			uiKind: 1,
			shell: '/bin/bash',
			openExternal: async () => true,
			clipboard: { writeText: async () => {}, readText: async () => '' },
		},

		Uri: {
			file: (path) => uri(path),
			parse: (value) => uri(value),
			joinPath: (base, ...parts) => uri([base && base.path ? base.path : '', ...parts].join('/')),
		},

		Position: class Position {
			constructor(line, character) {
				this.line = line;
				this.character = character;
			}
			isBefore(other) {
				return this.line < other.line || (this.line === other.line && this.character < other.character);
			}
			isAfter(other) {
				return !this.isBefore(other);
			}
			isEqual(other) {
				return this.line === other.line && this.character === other.character;
			}
			translate(lineDelta = 0, characterDelta = 0) {
				return new Position(this.line + lineDelta, this.character + characterDelta);
			}
			with(line, character) {
				return new Position(line === undefined ? this.line : line, character === undefined ? this.character : character);
			}
			compareTo(other) {
				if (this.line !== other.line) return this.line - other.line;
				return this.character - other.character;
			}
		},

		CallHierarchyItem: class CallHierarchyItem {
			constructor(kind, name, detail, uri, range, selectionRange) {
				this.kind = kind;
				this.name = name;
				this.detail = detail;
				this.uri = uri;
				this.range = range;
				this.selectionRange = selectionRange;
			}
		},

		InlayHintKind: { Type: 1, Parameter: 2 },

		InlayHint: class InlayHint {
			constructor(position, label, kind) {
				this.position = position;
				this.label = label;
				this.kind = kind;
				this.paddingLeft = false;
				this.paddingRight = false;
			}
		},

		Range: class Range {
			constructor(startLine, startCharacter, endLine, endCharacter) {
				if (startLine instanceof api.Position) {
					this.start = startLine;
					this.end = startCharacter;
				} else if (typeof startLine === 'object' && startLine !== null) {
					this.start = startLine.start;
					this.end = startLine.end;
				} else {
					this.start = new api.Position(startLine, startCharacter);
					this.end = new api.Position(endLine, endCharacter);
				}
			}
			get isEmpty() {
				return this.start.isEqual(this.end);
			}
			get isSingleLine() {
				return this.start.line === this.end.line;
			}
			contains() {
				return false;
			}
			with() {
				return this;
			}
		},

		Selection: class Selection {
			constructor(anchor, active) {
				this.anchor = anchor;
				this.active = active;
				this.start = anchor;
				this.end = active;
			}
			get isEmpty() {
				return true;
			}
		},

		Disposable: class Disposable {
			constructor(callOnDispose) {
				this.dispose = callOnDispose || (() => {});
			}
			static from() {
				return disposable();
			}
		},

		EventEmitter: class EventEmitter {
			constructor() {
				this.listeners = [];
				this.event = (listener) => {
					this.listeners.push(listener);
					return disposable(() => {
						const index = this.listeners.indexOf(listener);
						if (index !== -1) this.listeners.splice(index, 1);
					});
				};
			}
			fire(value) {
				for (const listener of this.listeners.slice()) listener(value);
			}
			dispose() {
				this.listeners.length = 0;
			}
		},

		CompletionItem: class CompletionItem {
			constructor(label, kind) {
				this.label = label;
				this.kind = kind;
			}
		},

		CompletionItemKind: {
			Text: 0,
			Method: 1,
			Function: 2,
			Constructor: 3,
			Field: 4,
			Variable: 5,
			Class: 6,
			Interface: 7,
			Module: 8,
			Property: 9,
			Unit: 10,
			Value: 11,
			Enum: 12,
			Keyword: 13,
			Snippet: 14,
			Color: 15,
			File: 16,
			Reference: 17,
			Folder: 18,
			EnumMember: 19,
			Constant: 20,
			Struct: 21,
			Event: 22,
			Operator: 23,
			TypeParameter: 24,
		},

		MarkdownString: class MarkdownString {
			constructor(value) {
				this.value = value || '';
			}
			appendText(value) {
				this.value += value;
				return this;
			}
			appendMarkdown(value) {
				this.value += value;
				return this;
			}
			appendCodeblock(value, language) {
				this.value += '```' + (language || '') + '\n' + value + '\n```';
				return this;
			}
			isTrusted = false;
		},

		Location: class Location {
			constructor(uri, range) {
				this.uri = uri;
				this.range = range;
			}
		},

		DocumentHighlightKind: { Text: 0, Read: 1, Write: 2 },

		DocumentHighlight: class DocumentHighlight {
			constructor(range, kind) {
				this.range = range;
				this.kind = kind;
			}
		},

		SymbolKind: {
			File: 0,
			Module: 1,
			Namespace: 2,
			Package: 3,
			Class: 4,
			Method: 5,
			Property: 6,
			Field: 7,
			Constructor: 8,
			Enum: 9,
			Interface: 10,
			Function: 11,
			Variable: 12,
			Constant: 13,
			String: 14,
			Number: 15,
			Boolean: 16,
			Array: 17,
			Object: 18,
			Key: 19,
			Null: 20,
			EnumMember: 21,
			Struct: 22,
			Event: 23,
			Operator: 24,
			TypeParameter: 25,
		},

		DocumentSymbol: class DocumentSymbol {
			constructor(name, detail, kind, range, selectionRange) {
				this.name = name;
				this.detail = detail;
				this.kind = kind;
				this.range = range;
				this.selectionRange = selectionRange;
				this.children = [];
			}
		},

		SymbolInformation: class SymbolInformation {
			constructor(name, kind, containerName, location) {
				this.name = name;
				this.kind = kind;
				this.containerName = containerName;
				this.location = location;
			}
		},

		Hover: class Hover {
			constructor(contents, range) {
				this.contents = contents;
				this.range = range;
			}
		},

		SignatureHelp: class SignatureHelp {
			constructor() {
				this.signatures = [];
				this.activeSignature = 0;
				this.activeParameter = 0;
			}
		},

		SignatureInformation: class SignatureInformation {
			constructor(label, documentation) {
				this.label = label;
				this.documentation = documentation;
				this.parameters = [];
			}
		},

		ParameterInformation: class ParameterInformation {
			constructor(label, documentation) {
				this.label = label;
				this.documentation = documentation;
			}
		},

		SnippetString: class SnippetString {
			constructor(value) {
				this.value = value || '';
			}
		},

		Diagnostic: class Diagnostic {
			constructor(range, message, severity) {
				this.range = range;
				this.message = message;
				this.severity = severity;
			}
		},

		DiagnosticSeverity: { Error: 0, Warning: 1, Information: 2, Hint: 3 },

		TextEdit: {
			replace: (range, newText) => ({ range, newText }),
			insert: (position, newText) => ({ position, newText }),
			delete: (range) => ({ range }),
		},

		CodeActionKind: {
			Empty: '',
			QuickFix: 'quickfix',
			Refactor: 'refactor',
			RefactorExtract: 'refactor.extract',
			RefactorInline: 'refactor.inline',
			RefactorRewrite: 'refactor.rewrite',
			Source: 'source',
			SourceOrganizeImports: 'source.organizeImports',
			SourceFixAll: 'source.fixAll',
		},

		CodeAction: class CodeAction {
			constructor(title, kind) {
				this.title = title;
				this.kind = kind;
				this.edit = undefined;
				this.diagnostics = [];
			}
		},

		WorkspaceEdit: class WorkspaceEdit {
			constructor() {
				this.edits = [];
			}
			replace(uri, range, newText) {
				this.edits.push({ uri, range, newText });
			}
			insert(uri, position, newText) {
				this.edits.push({ uri, position, newText, insert: true });
			}
			delete(uri, range) {
				this.edits.push({ uri, range, deleted: true });
			}
		},

		ThemeColor: class ThemeColor {
			constructor(id) {
				this.id = id;
			}
		},

		UIKind: { Desktop: 1, Web: 2 },
		StatusBarAlignment: { Left: 1, Right: 2 },
		ViewColumn: { Active: -1, Beside: -2, One: 1, Two: 2, Three: 3 },
		ConfigurationTarget: { Global: 1, Workspace: 2, WorkspaceFolder: 3 },
		TextEditorRevealType: { Default: 0, InCenter: 1, InCenterIfOutsideViewport: 2, AtTop: 3 },
		RelativePattern: class RelativePattern {
			constructor(base, pattern) {
				this.base = base;
				this.pattern = pattern;
			}
		},
		FileType: { Unknown: 0, File: 1, Directory: 2, SymbolicLink: 64 },
	};

	api.window = withFallback(api.window, 'window', log);
	api.workspace = withFallback(api.workspace, 'workspace', log);
	api.languages = withFallback(api.languages, 'languages', log);
	api.commands = withFallback(api.commands, 'commands', log);
	api.env = withFallback(api.env, 'env', log);

	return {
		api: new Proxy(api, {
			get(target, prop) {
				if (prop in target) return target[prop];
				log.unknown.push(String(prop));
				return generic('vscode.' + String(prop));
			},
		}),
		log,
	};
}
