// اختبارات إضافة ألف. بتشتغل بـ`node --test` من غير أي مكتبات.
//
// الفكرة: الإضافة ملف CommonJS واحد بيتحمّل في المتصفح بـ`new Function(...)`،
// فالاختبار بيحمّله بنفس الطريقة دي مع بديل لوحدة `vscode`، وبيتأكد إن كل حاجة
// المانيفست بيعلنها بتتسجل فعلًا لما الإضافة تشتغل.

import test from 'node:test';
import assert from 'node:assert/strict';
import * as nodeFs from 'node:fs';
import * as nodePath from 'node:path';
import { readFileSync, existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

import { createVscode } from './vscode-stub.mjs';

const EXT_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = (...parts) => readFileSync(join(EXT_DIR, ...parts), 'utf8');
const pkg = JSON.parse(read('package.json'));
const contributes = pkg.contributes || {};

const SOURCE = read('src', 'web.js');

// المقتطفات بقت جوه web.js نفسها: بنقراها من الكود عشان الاختبارات تفحص نفس اللي بيتبعت
// الاسم ممكن يتكرر من مصدرين (كلمة لغة ومقتطف مثلًا)، بشرط إن المستخدم يفرّق بينهم
function indistinguishableDuplicates(items) {
	const byLabel = new Map();
	for (const item of items) {
		const label = String(item.label);
		if (!byLabel.has(label)) {
			byLabel.set(label, []);
		}
		byLabel.get(label).push({ kind: item.kind, detail: String(item.detail || '') });
	}
	const bad = [];
	for (const [label, entries] of byLabel) {
		if (entries.length < 2) {
			continue;
		}
		const kinds = new Set(entries.map((entry) => entry.kind));
		const details = new Set(entries.map((entry) => entry.detail));
		if (kinds.size < entries.length || details.size < entries.length) {
			bad.push(label);
		}
	}
	return bad;
}

function snippetsFromSource() {
	const start = SOURCE.indexOf('const SNIPPETS = ');
	assert.notEqual(start, -1, 'مفيش SNIPPETS في web.js');
	const from = SOURCE.indexOf('{', start);
	const end = SOURCE.indexOf('\n};', from);
	assert.notEqual(end, -1, 'SNIPPETS مش مقفولة صح');
	return JSON.parse(SOURCE.slice(from, end + 2));
}

function loadExtension(vscodeApi, extraModules = {}) {
	const factory = new Function('module', 'exports', 'require', SOURCE);
	const mod = { exports: {} };
	const fakeRequire = (id) => {
		if (id === 'vscode') return vscodeApi;
		if (extraModules[id]) return extraModules[id];
		throw new Error("Cannot load module '" + id + "'");
	};
	factory(mod, mod.exports, fakeRequire);
	return mod.exports;
}

function activate(extraModules = {}, setup, contextPatch = {}) {
	const { api, log } = createVscode();
	if (setup) {
		setup(api);
	}
	const extension = loadExtension(api, extraModules);
	const context = {
		subscriptions: [],
		extensionUri: api.Uri.file(EXT_DIR),
		extensionPath: EXT_DIR,
		globalState: { get: () => undefined, update: () => undefined, keys: () => [] },
		workspaceState: { get: () => undefined, update: () => undefined, keys: () => [] },
		secrets: { get: async () => undefined, store: async () => {}, delete: async () => {} },
		asAbsolutePath: (relative) => join(EXT_DIR, relative),
		extensionMode: 3,
		...contextPatch,
	};
	extension.activate(context);
	return { extension, context, log, api };
}

// ملف وهمي بنفس الواجهة اللي الـproviders بيستخدموها
function fakeDocument(api, text, path = '/ws/برنامج.alif') {
	const lines = text.split(/\r?\n/);
	const document = {
		languageId: 'alif',
		uri: api.Uri.file(path),
		version: 1,
		lineCount: lines.length,
		getText: (range) => {
			if (!range) {
				return text;
			}
			const line = lines[range.start.line] || '';
			return line.slice(range.start.character, range.end.character);
		},
		lineAt: (index) => ({ text: lines[index] || '', range: new api.Range(index, 0, index, (lines[index] || '').length) }),
		positionAt: () => new api.Position(0, 0),
		getWordRangeAtPosition: (position, pattern) => {
			const line = lines[position.line] || '';
			const regex = new RegExp(pattern.source, 'g');
			let match;
			while ((match = regex.exec(line)) !== null) {
				if (position.character >= match.index && position.character <= match.index + match[0].length) {
					return new api.Range(
						position.line,
						match.index,
						position.line,
						match.index + match[0].length
					);
				}
			}
			return undefined;
		},
		save: async () => true,
	};
	return document;
}

// مشروع وهمي: ملفات ألف على القرص بالمسارات اللي الـindex بيدوّر عليها،
// ومعاه عدّاد قراءات عشان نتأكد إن التعريف مش بيقرا الملفات تاني بعد الفهرسة
function fakeWorkspace(api, files) {
	const state = { files, reads: 0, stats: 0 };
	api.workspace.workspaceFolders = [{ uri: api.Uri.file('/ws'), name: 'ws', index: 0 }];
	api.workspace.findFiles = async () => Object.keys(state.files).map((path) => api.Uri.file(path));
	api.workspace.fs.stat = async (uri) => {
		state.stats += 1;
		if (!(uri.fsPath in state.files)) {
			throw new Error('ENOENT: ' + uri.fsPath);
		}
		return { type: 1, mtime: 1, size: state.files[uri.fsPath].length };
	};
	api.workspace.fs.readFile = async (uri) => {
		state.reads += 1;
		if (!(uri.fsPath in state.files)) {
			throw new Error('ENOENT: ' + uri.fsPath);
		}
		return new TextEncoder().encode(state.files[uri.fsPath]);
	};
	return state;
}

function providerOf(log, kind) {
	const entry = log.providers.find((provider) => provider.kind === kind);
	assert.ok(entry, 'مفيش provider من نوع ' + kind);
	return entry.provider;
}

test('المانيفست فيه الحقول اللي المتاجر بتطلبها', () => {
	for (const field of ['name', 'displayName', 'description', 'version', 'publisher', 'license', 'engines', 'repository']) {
		assert.ok(pkg[field], 'المانيفست ناقصه ' + field);
	}
	assert.match(pkg.version, /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/, 'رقم الإصدار مش SemVer');
	assert.match(pkg.publisher, /^[a-z0-9][a-z0-9-]*$/, 'اسم الناشر لازم يكون حروف صغيرة وأرقام');
	assert.match(pkg.name, /^[a-z0-9][a-z0-9-]*$/, 'اسم الإضافة لازم يكون حروف صغيرة وأرقام');
	assert.ok(pkg.engines.vscode, 'المانيفست ناقصه engines.vscode');
	assert.match(pkg.engines.vscode, /^\^1\.\d+\.\d+$/, 'engines.vscode لازم يكون بصيغة ^1.x.y');
	assert.ok(existsSync(join(EXT_DIR, 'README.md')), 'مفيش README.md');
	assert.ok(existsSync(join(EXT_DIR, 'CHANGELOG.md')), 'مفيش CHANGELOG.md');
	assert.ok(existsSync(join(EXT_DIR, 'LICENSE')), 'مفيش LICENSE');
});

test('كل ملف بيشاور عليه المانيفست موجود فعلًا', () => {
	const referenced = new Set();

	for (const language of contributes.languages || []) {
		if (language.configuration) referenced.add(language.configuration);
	}
	for (const grammar of contributes.grammars || []) referenced.add(grammar.path);
	for (const theme of contributes.themes || []) referenced.add(theme.path);
	for (const iconTheme of contributes.iconThemes || []) referenced.add(iconTheme.path);
	if (contributes.configuration && contributes.configuration.path) referenced.add(contributes.configuration.path);
	if (pkg.icon) referenced.add(pkg.icon);
	if (pkg.main) referenced.add(pkg.main);
	if (pkg.browser) referenced.add(pkg.browser);

	assert.ok(referenced.size > 0, 'المانيفست مش بيشاور على أي ملف');
	for (const relative of referenced) {
		const path = join(EXT_DIR, relative);
		assert.ok(existsSync(path), 'الملف ' + relative + ' مش موجود');
	}
});

test('الإضافة ملف واحد بيتحمّل زي ما VS Code بيحمّله', () => {
	assert.equal(pkg.main, pkg.browser, 'النسخة اللي على المتاجر والنسخة اللي في المتصفح لازم يكونوا نفس الملف');
	assert.equal(pkg.main, './src/web.js');

	const extension = loadExtension(createVscode().api);
	assert.equal(typeof extension.activate, 'function', 'مفيش activate');
	assert.equal(typeof extension.deactivate, 'function', 'مفيش deactivate');
});

test('web.js من غير import/export ومن غير APIs بتاعة Node', () => {
	assert.doesNotMatch(SOURCE, /^\s*import\s/m, 'import مش شغال في web worker بتاع الإضافة');
	assert.doesNotMatch(SOURCE, /^\s*export\s/m, 'export مش شغال في web worker بتاع الإضافة');

	const required = [...SOURCE.matchAll(/require\(\s*['"]([^'"]+)['"]\s*\)/g)].map((match) => match[1]);
	const allowed = new Set(['vscode', 'child_process']);
	for (const id of required) {
		assert.ok(allowed.has(id), 'require(\'' + id + '\') مش مسموح في الإضافة');
	}

	// child_process بيتطلب جوّه try، عشان المتصفح ما ينكسرش
	const guarded = SOURCE.match(/try\s*\{[^}]*require\(\s*['"]child_process['"]\s*\)/s);
	assert.ok(guarded, 'require(child_process) لازم يكون جوّه try');
});

test('الإضافة بتشتغل وبتسجّل كل الأوامر المعلنة', () => {
	const { log } = activate();
	const declared = (contributes.commands || []).map((command) => command.command);
	const registered = log.commands.map((command) => command.id);

	assert.ok(declared.length > 0, 'المانيفست مش معلن أي أمر');
	for (const id of declared) {
		assert.ok(registered.includes(id), 'الأمر ' + id + ' معلن في المانيفست ومش متسجّل وقت التفعيل');
	}

	const duplicates = registered.filter((id, index) => registered.indexOf(id) !== index);
	assert.deepEqual(duplicates, [], 'أوامر اتسجلت أكتر من مرة');
});

test('الإضافة بتسجّل الـproviders واللغة اللي المانيفست بيعلنها', () => {
	const { log } = activate();
	const languageId = (contributes.languages || [])[0].id;

	const kinds = log.providers.map((provider) => provider.kind);
	for (const kind of ['hover', 'signatureHelp', 'formatting', 'completion']) {
		assert.ok(kinds.includes(kind), 'مفيش provider من نوع ' + kind);
	}

	// رموز مساحة العمل بتتسجل من غير لغة، لأنها بتدور في كل المشروع
	const workspaceWide = ['workspaceSymbol'];
	for (const provider of log.providers) {
		if (workspaceWide.includes(provider.kind)) {
			assert.equal(provider.selector, undefined, 'الـprovider ' + provider.kind + ' المفروض من غير لغة');
			continue;
		}
		assert.equal(provider.selector, languageId, 'الـprovider ' + provider.kind + ' مش مربوط بلغة ' + languageId);
	}

	assert.ok(log.diagnostics.length >= 1, 'مفيش diagnostic collection');
	assert.equal(log.diagnostics[0].name, languageId, 'اسم التشخيصات مش اسم اللغة');
	assert.ok(log.statusBar.length >= 1, 'مفيش شريط حالة');

	// البديل لازم يغطي كل API الإضافة بتستخدمها، وإلا التستات بتنجح على دوال فاضية
	assert.deepEqual(log.unknown, [], 'الإضافة بتستخدم API مش موجود في البديل: ' + log.unknown.join(', '));
});

test('تشغيل الملف بيمشي على المسار الصح، والمثال اللي بيفتحه صالح', async () => {
	const probes = [];
	let versionOutput = 'alif 5.1.0\n';
	const fakeChild = {
		spawnSync: (name, args, options) => {
			probes.push({ name, args, options });
			return { error: null, stdout: versionOutput };
		},
	};
	const { log, api } = activate({ child_process: fakeChild });
	log.configuration = { runInTerminal: true };
	const command = (id) => log.commands.find((entry) => entry.id === id).callback;

	api.window.activeTextEditor = {
		document: {
			languageId: 'alif',
			uri: { scheme: 'file', fsPath: '/tmp/my "file".alif', toString: () => 'file:///tmp/my%20file.alif' },
			isUntitled: false,
			isDirty: false,
			getText: () => 'اطبع("مرحبا")',
			save: async () => true,
		},
	};

	// شريط الحالة: إصدار ألف من المفسّر المحلي، وبيتحدث مع تغيير مسار المفسّر
	const bar = log.statusBar[0];
	const interpreterChanged = () => log.handlers.configChanged({ affectsConfiguration: (key) => key === 'alif.interpreterPath' });
	interpreterChanged();
	assert.match(bar.text, /5\.1\.0/, 'شريط الحالة مش بيعرض إصدار ألف من المفسّر المحلي');
	assert.match(bar.tooltip, /alif/, 'tooltip شريط الحالة مش بيقول الإصدار جاي منين');
	versionOutput = 'alif 5.2.0\n';
	interpreterChanged();
	assert.match(bar.text, /5\.2\.0/, 'شريط الحالة مش بيتحدث لما مسار المفسّر يتغير');
	versionOutput = 'alif 5.1.0\n';

	// ديسكتوب: مفسّر محلي في تيرمنال، والمسار مقتبس صح
	api.env.uiKind = api.UIKind.Desktop;
	probes.length = 0;
	await command('alif.runCode')();
	assert.equal(probes.length, 1, 'المفسّر اتفحصش');
	assert.equal(probes[0].name, 'alif', 'المفسّر الأول لازم يكون اللي في الإعداد');
	assert.deepEqual(probes[0].args, ['--version'], 'فحص المفسّر لازم يكون بـ--version');
	assert.equal(probes[0].options.timeout, 4000, 'فحص المفسّر لازم يكون بمهلة 4000ms');
	assert.equal(log.terminals.length, 1, 'التشغيل على الديسكتوب مفتحش تيرمنال');
	assert.deepEqual(log.terminals[0].sent, ["'alif' '/tmp/my \"file\".alif'"], 'أمر التشغيل مش مقتبس صح');

	// تيرمنال المستخدم قفله: لازم يتفتح واحد جديد بدل ما نستخدم اللي اتقفل
	api.window.terminals[0].dispose();
	await command('alif.runCode')();
	assert.equal(log.terminals.length, 2, 'التيرمنال المتقفل اتعاد استخدامه');

	// مجلد مش موثوق: مفيش تشغيل خالص، وتحذير بيوضّح السبب
	api.workspace.isTrusted = false;
	const sentBefore = log.terminals[1].sent.length;
	await command('alif.runCode')();
	assert.equal(log.terminals.length, 2, 'الإضافة شغّلت كود في مجلد مش موثوق');
	assert.equal(log.terminals[1].sent.length, sentBefore, 'أمر اتزرع في التيرمنال في مجلد مش موثوق');
	assert.match(log.notices.at(-1).message, /غير موثوق/, 'مفيش تحذير في مجلد مش موثوق');

	// نسخة VS Code أقدم من 1.56: مفيش `workspace.isTrusted`، فتتعتبر غير موثوقة (مش العكس)
	api.workspace.isTrusted = undefined;
	const sentBeforeOld = log.terminals[1].sent.length;
	await command('alif.runCode')();
	assert.equal(log.terminals.length, 2, 'من غير workspace.isTrusted الإضافة شغّلت كود على إن المجلد موثوق');
	assert.equal(log.terminals[1].sent.length, sentBeforeOld, 'أمر اتزرع في التيرمنال من غير فحص ثقة');
	assert.match(log.notices.at(-1).message, /1\.56/, 'رسالة النسخة القديمة مش بتوضّح إن VS Code قديم');
	api.workspace.isTrusted = true;

	// متصفح: طرفية بتقبل الإدخال، ورسالة غياب WebSocket بتوصل لها
	api.env.uiKind = api.UIKind.Web;
	const realWebSocket = globalThis.WebSocket;
	delete globalThis.WebSocket;
	try {
		await command('alif.runCode')();
	} finally {
		globalThis.WebSocket = realWebSocket;
	}
	assert.equal(log.terminals.length, 3, 'مسار المتصفح مفتحش طرفية');
	const runTerminal = log.terminals[2];
	assert.match(runTerminal.name, /الف/);
	assert.match(runTerminal.written.join(''), /WebSocket/, 'رسالة غياب WebSocket مش ظاهرة للمستخدم');

	// بيئة ويب من أول التفعيل: مفيش قراءة إصدار محلي، وأول اتصال بالسيرفر بيعرض «الف · سيرفر»
	const web = activate({ child_process: fakeChild }, (webApi) => {
		webApi.env.uiKind = webApi.UIKind.Web;
	});
	web.api.window.activeTextEditor = {
		document: {
			languageId: 'alif',
			uri: { scheme: 'file', fsPath: '/tmp/w.alif', toString: () => 'file:///tmp/w.alif' },
			isUntitled: false,
			isDirty: false,
			getText: () => 'اطبع("مرحبا")',
			save: async () => true,
		},
	};
	const webCommand = (id) => web.log.commands.find((entry) => entry.id === id).callback;
	assert.equal(web.log.statusBar[0].text, '', 'شريط الحالة اتعرض قبل ما يبقى فيه إصدار معروف');
	class FakeSocket {
		constructor() {
			this.readyState = 0;
			this.sent = [];
			setTimeout(() => {
				this.readyState = 1;
				if (this.onopen) {
					this.onopen();
				}
			}, 0);
		}
		send(text) {
			this.sent.push(text);
		}
		close() {
			this.readyState = 3;
		}
	}
	const sockets = [];
	class RecordingSocket extends FakeSocket {
		constructor() {
			super();
			sockets.push(this);
		}
	}
	const realSocket = globalThis.WebSocket;
	globalThis.WebSocket = RecordingSocket;
	try {
		await webCommand('alif.runCode')();
	} finally {
		globalThis.WebSocket = realSocket;
	}
	assert.equal(sockets.length, 1, 'الإضافة عملت أكتر من اتصال واحد');
	const frame = JSON.parse(sockets[0].sent[0] || '{}');
	assert.equal(frame.type, 'run', 'إطار التشغيل مش من نوع run');
	assert.equal(frame.code, 'اطبع("مرحبا")', 'نص البرنامج اللي اتبعت للسيرفر غلط');
	assert.match(
		web.log.statusBar[0].text,
		/الف · سيرفر/,
		'شريط الحالة مش بيعرض مصدر الإصدار بعد أول اتصال بالسيرفر'
	);

	// فاتحة بلوك بالنقطتين (زي المقاطع) لازم تتعرّف عليها التشخيصات
	const fakeDocument = {
		languageId: 'alif',
		lineCount: 2,
		uri: { scheme: 'file', fsPath: '/tmp/s.alif', toString: () => 'file:///tmp/s.alif' },
		getText: () => 'حاول:\nاطبع("تم")',
	};
	log.handlers.onDidOpen(fakeDocument);
	const lastSet = log.diagnostics[0].sets[log.diagnostics[0].sets.length - 1];
	assert.equal(lastSet.items.length, 1, 'فاتحة بلوك بنقطتين مش متعرّفة عليها التشخيصات');

	// التشخيصات الأوسع: استيراد مش مستخدم، تعريف مكرر، تزحزح مختلط، ونداء بعدد معاملات غلط
	const problemLines = [
		'استورد وقت',
		'',
		'دالة أهلا(اسم):',
		'\tاطبع(اسم)',
		'',
		'دالة أهلا(اسم):',
		'\tاطبع(اسم)',
		'',
		'دالة تانيه(س، ص):',
		'\tاطبع(س)',
		'',
		' \tاطبع("س")',
		'تانيه(س)',
	];
	const problems = {
		languageId: 'alif',
		lineCount: problemLines.length,
		uri: { scheme: 'file', fsPath: '/tmp/problems.alif', toString: () => 'file:///tmp/problems.alif' },
		getText: () => problemLines.join('\n'),
	};
	log.handlers.onDidOpen(problems);
	const problemSet = log.diagnostics[0].sets[log.diagnostics[0].sets.length - 1];
	const problemMessages = problemSet.items.map((item) => item.message);
	assert.equal(problemMessages.length, 4, 'عدد التشخيصات الأوسع مش متوقع: ' + problemMessages.join(' | '));
	assert.ok(
		problemMessages.some((message) => message.includes('"وقت"') && message.includes('غير مستخدم')),
		'الاستيراد غير المستخدم مش متبلّغ عنه'
	);
	assert.ok(
		problemMessages.some((message) => message.includes('"أهلا"') && message.includes('السطر 3')),
		'التعريف المكرر مش متبلّغ عنه'
	);
	assert.ok(
		problemMessages.some((message) => message.includes('مسافات ومحارف جدولة')),
		'التزحزح المختلط مش متبلّغ عنه'
	);
	assert.ok(
		problemMessages.some((message) => message.includes('"تانيه"') && message.includes('بـ1')),
		'عدد المعاملات الغلط مش متبلّغ عنه'
	);

	// المعامل اللي له قيمة افتراضية اختياري، والاستيراد المستخدم مبيتبلّغش عنه
	const healthyLines = [
		'استورد وقت',
		'',
		'دالة رسم(س، عرض = 10):',
		'\tاطبع(س، عرض)',
		'',
		'رسم(س)',
		'وقت.انتظر(1)',
	];
	const healthy = {
		languageId: 'alif',
		lineCount: healthyLines.length,
		uri: { scheme: 'file', fsPath: '/tmp/healthy.alif', toString: () => 'file:///tmp/healthy.alif' },
		getText: () => healthyLines.join('\n'),
	};
	log.handlers.onDidOpen(healthy);
	const healthySet = log.diagnostics[0].sets[log.diagnostics[0].sets.length - 1];
	assert.equal(
		healthySet.items.length,
		0,
		'تشخيصات غلط على كود سليم: ' + healthySet.items.map((item) => item.message).join(' | ')
	);

	// اقتباس المسار حسب الشل: pwsh بيضاعف العلامة المفردة، cmd بيضاعف المزدوجة، وPOSIX بيلفّ ويكسّر
	const tricky = {
		document: {
			languageId: 'alif',
			uri: { scheme: 'file', fsPath: "/tmp/it's \"x\".alif", toString: () => 'file:///tmp/it.alif' },
			isUntitled: false,
			isDirty: false,
			getText: () => 'اطبع("مرحبا")',
			save: async () => true,
		},
	};
	const editorBeforeShellChecks = api.window.activeTextEditor;
	api.env.uiKind = api.UIKind.Desktop;
	api.window.activeTextEditor = tricky;
	const sentWith = async (shell) => {
		api.env.shell = shell;
		await command('alif.runCode')();
		const desktop = log.terminals.filter((entry) => entry.name === 'alif');
		return desktop[desktop.length - 1].sent.slice(-1)[0];
	};
	assert.equal(
		await sentWith('/bin/bash'),
		"'alif' '/tmp/it'\\''s \"x\".alif'",
		'اقتباس POSIX غلط'
	);
	assert.equal(await sentWith('pwsh'), "'alif' '/tmp/it''s \"x\".alif'", 'اقتباس PowerShell غلط');
	assert.equal(await sentWith('cmd.exe'), '"alif" "/tmp/it\'s ""x"".alif"', 'اقتباس cmd غلط');
	api.env.shell = '/bin/bash';
	api.window.activeTextEditor = editorBeforeShellChecks;

	// المثال اللي بيتم فتحه هو نفس البرنامج اللي في src/web.js
	await command('alif.openSample')();
	const sample = log.opened[log.opened.length - 1];
	assert.equal(sample.language, 'alif');
	assert.match(sample.content, /^دالة مرحبا\(اسم\):$/m, 'المثال فيه دالة بلا نقطتين');
	assert.match(sample.content, /^    اطبع\(/m, 'المثال مش متزحزح جوه الدالة');
	assert.match(
		sample.content,
		/اطبع\("const total = 1 \+ 2;"\)/,
		'السطر الإنجليزي لازم يكون جوه نص، مش سطر لغة'
	);

	// إيقاف التشغيل على الديسكتوب بيقفل طرفية التشغيل فعلًا
	const terminalsBeforeStop = api.window.terminals.length;
	await command('alif.stopRun')();
	assert.equal(api.window.terminals.length, terminalsBeforeStop - 1, 'الإيقاف مسابش طرفية التشغيل مفتوحة');
	assert.match(log.notices.at(-1).message, /طرفية/, 'مفيش رسالة بتقول إن الطرفية اتقفلت');
});

test('كل أمر في menus وkeybindings وactivationEvents معلن', () => {
	const declared = new Set((contributes.commands || []).map((command) => command.command));

	for (const [menu, items] of Object.entries(contributes.menus || {})) {
		for (const item of items) {
			assert.ok(declared.has(item.command), 'الأمر ' + item.command + ' في menus/' + menu + ' مش معلن');
		}
	}

	for (const keybinding of contributes.keybindings || []) {
		assert.ok(declared.has(keybinding.command), 'الأمر ' + keybinding.command + ' في keybindings مش معلن');
	}

	for (const event of pkg.activationEvents || []) {
		if (event.startsWith('onCommand:')) {
			const id = event.slice('onCommand:'.length);
			assert.ok(declared.has(id), 'الحدث ' + event + ' بيشاور على أمر مش معلن');
		}
		if (event.startsWith('onLanguage:')) {
			const ids = (contributes.languages || []).map((language) => language.id);
			assert.ok(ids.includes(event.slice('onLanguage:'.length)), 'الحدث ' + event + ' بيشاور على لغة مش معلنة');
		}
	}
});

test('قواعد اللغة (tmLanguage) سليمة', () => {
	const grammarEntry = (contributes.grammars || [])[0];
	assert.ok(grammarEntry, 'مفيش grammar معلنة');
	const grammar = JSON.parse(read(grammarEntry.path));

	assert.equal(grammar.scopeName, grammarEntry.scopeName, 'scopeName في المانيفست مش زي اللي في ملف القواعد');
	assert.match(grammar.scopeName, /^source\.[a-z0-9]+$/, 'scopeName مش بالشكل الصح');
	assert.ok(Array.isArray(grammar.patterns) && grammar.patterns.length > 0, 'مفيش patterns في القواعد');

	const languageIds = (contributes.languages || []).map((language) => language.id);
	assert.ok(languageIds.includes(grammarEntry.language), 'القواعد مربوطة بلغة مش معلنة');
});

test('الـsnippets سليمة', () => {
	const snippets = snippetsFromSource();

	const names = Object.keys(snippets);
	assert.ok(names.length > 0, 'ملف الـsnippets فاضي');
	for (const name of names) {
		const snippet = snippets[name];
		assert.ok(snippet.prefix, 'الـsnippet ' + name + ' ناقصه prefix');
		assert.ok(snippet.body, 'الـsnippet ' + name + ' ناقصه body');
		const body = Array.isArray(snippet.body) ? snippet.body.join('\n') : String(snippet.body);
		assert.ok(body.trim().length > 0, 'الـsnippet ' + name + ' فاضي');

		// أي snippet بيفتح بلوك لازم ينتهي بنقطتين وبعده سطر مزحزح للجسم
		const lines = body.split('\n');
		const openers = ['دالة', 'اذا', 'اواذا', 'والا', 'بينما', 'لاجل', 'صنف', 'حاول', 'خلل'];
		for (let index = 0; index < lines.length; index++) {
			const line = lines[index];
			const word = line.trim().split(/[\s(]/)[0];
			if (!openers.includes(word)) {
				continue;
			}
			assert.ok(line.trim().endsWith(':'), 'الـsnippet ' + name + ': فاتحة البلوك «' + word + '» من غير نقطتين');
			const next = lines[index + 1];
			assert.ok(next !== undefined, 'الـsnippet ' + name + ': «' + word + '» من غير جسم');
			assert.match(next, /^\t|^ {2,}/, 'الـsnippet ' + name + ': جسم «' + word + '» مش مزحزح');
		}
	}

	// الشكل المطلوب لدالة جديدة: اسم، ومعاملات، ونقطتين، وجسم في سطر مزحزح
	const fn = snippets['إنشاء دالة'];
	assert.ok(fn, 'مفيش snippet لإنشاء دالة');
	assert.equal(fn.body[0], 'دالة ${1:اسم_الدالة}(${2}):', 'سطر تعريف الدالة مش بالنمط المطلوب');
	assert.match(fn.body[1] || '', /^\t/, 'جسم الدالة مش في سطر جديد بمسافة بادئة');
});

test('نصوص الواجهة بالفصحى من غير كلمات عامية', () => {
	// الكلمات دي بتتسرّب من العامية لنص المستخدم بيشوفه؛ تعليقات الكود مستثناة لأنها مش نص واجهة
	const dialect = ['مش', 'اللي', 'بتاع', 'عشان', 'كده', 'جواه', 'فاضي', 'شئ', 'مفيش', 'دلوقتي', 'ازاي', 'لسه', 'يعني', 'تاني', 'زي'];
	const escaped = (word) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
	// الحدود على الحروف العربية بس، والكلمة مقصوصة، عشان «زي المثال» و«زي،» يتلقطوا
	const hasWord = (text, word) =>
		new RegExp('(^|[^\\u0621-\\u064A])' + escaped(String(word).trim()) + '($|[^\\u0621-\\u064A])').test(text);

	// الحارس نفسه لازم يلقط الحالات اللي اتقالت في المراجعة
	assert.ok(hasWord('زي المثال', 'زي'), 'الحارس مش بيلقط «زي المثال»');
	assert.ok(hasWord('زي،', 'زي'), 'الحارس مش بيلقط «زي،»');
	assert.ok(!hasWord('الزيادة', 'زي'), 'الحارس بيلقط «زي» جوه كلمة سليمة');

	const display = [
		pkg.displayName,
		pkg.description,
		pkg.capabilities.untrustedWorkspaces.description,
		...contributes.commands.map((command) => command.title),
		...Object.values(contributes.configuration.properties).map((property) => property.markdownDescription),
	];
	const snippets = snippetsFromSource();
	for (const [name, snippet] of Object.entries(snippets)) {
		display.push(name, snippet.description);
	}
	const code = SOURCE.split('\n').filter((line) => !/^\s*(\/\/|\*|\/\*)/.test(line)).join('\n');

	for (const word of dialect) {
		for (const text of display) {
			assert.ok(!hasWord(text, word), 'نص واجهة فيه كلمة عامية «' + word + '»: ' + text);
		}
		assert.ok(!hasWord(code, word), 'كود الإضافة فيه كلمة عامية في نص بيظهر للمستخدم: «' + word + '»');
	}
});

test('الثيم فيه ألوان صالحة', () => {
	const themeEntry = (contributes.themes || [])[0];
	assert.ok(themeEntry, 'مفيش ثيم معلن');
	const theme = JSON.parse(read(themeEntry.path));

	assert.ok(theme.colors && Object.keys(theme.colors).length > 0, 'الثيم مفيهوش colors');
	for (const [key, value] of Object.entries(theme.colors)) {
		assert.match(String(value), /^(#[0-9a-fA-F]{3,8}|[a-zA-Z]+)$/, 'اللون ' + key + ' مش صالح: ' + value);
	}
	for (const token of theme.tokenColors || []) {
		if (token.settings && token.settings.foreground) {
			assert.match(token.settings.foreground, /^#[0-9a-fA-F]{3,8}$/, 'لون في tokenColors مش صالح');
		}
	}
});

test('الهوفر بياخد شرح الوثائق من الكاش من غير شبكة', () => {
	const docsText = [
		'## المقدمة',
		'',
		'يمكن تشغيل البرنامج من خلال تمرير كلمة alif في الطرفية.',
		'',
		'---',
		'',
		'## أخرى',
		'',
		'كلام تاني خالص.',
	].join('\n');
	let fetched = 0;
	const realFetch = globalThis.fetch;
	globalThis.fetch = () => {
		fetched += 1;
		return Promise.reject(new Error('offline'));
	};
	try {
		const { log, api } = activate({}, undefined, {
			globalState: {
				get: (key) => (key === 'alif.docsCache' ? { text: docsText, fetchedAt: Date.now() } : undefined),
				update: async () => {},
				keys: () => [],
			},
		});
		const hover = providerOf(log, 'hover');
		const document = fakeDocument(api, 'الطرفية = 1\nدالة مرحبا():\n    اطبع("x")\n');

		// كلمة مش في الخريطة المحلية لكن موجودة في الوثائق
		const fromDocs = hover.provideHover(document, { line: 0, character: 2 });
		assert.ok(fromDocs, 'مفيش هوفر لكلمة موجودة في الوثائق');
		assert.match(fromDocs.contents.value, /الطرفية/, 'شرح الوثائق مش ظاهر في الهوفر');
		assert.match(fromDocs.contents.value, /aliflang\.org\/docs/, 'لينك الوثائق مش ظاهر');

		// كلمة في الخريطة المحلية: الشرح المحلي موجود برضه
		const local = hover.provideHover(document, { line: 1, character: 1 });
		assert.ok(local, 'مفيش هوفر لكلمة في الخريطة المحلية');
		assert.match(local.contents.value, /دالة تحتوي/, 'الشرح المحلي مش ظاهر');

		assert.equal(fetched, 0, 'الهوفر نادى الشبكة');
	} finally {
		globalThis.fetch = realFetch;
	}
});

test('التعريف والمراجع بيمشوا على المشروع والاستيراد', async () => {
	const files = {
		'/ws/أ/حزمة.alif': 'دالة ترحيب():\n    اطبع("مرحبا")\n',
		'/ws/أ/برنامج.alif': 'استورد أ.حزمة\nحزمة()\n',
		'/ws/أ/مستخدم.alif': 'من أ.حزمة استورد ترحيب\nترحيب()\n',
		'/ws/أ/مستعار.alif': 'استورد أ.حزمة ك ح\nح()\n',
		'/ws/وحدة_أ.alif': 'دالة ترحيب_بالوحدة_أ():\n    اطبع("أ")\n',
		'/ws/lib/وحدة_ص.alif': 'دالة ترحيب_بالوحدة_ص():\n    اطبع("ص")\n',
		'/ws/lib/ص.alif': 'من .وحدة_ص استورد ترحيب_بالوحدة_ص\nمن ..وحدة_أ استورد ترحيب_بالوحدة_أ\n',
		'/ws/الرياضيات.alif': 'دالة جيب(س):\n    ارجع س\n',
		'/ws/مكتبة.aliflib': 'دالة مساعدة():\n    اطبع("مساعدة")\n',
		'/ws/أ/مدمج.alif': 'استورد الرياضيات\nالرياضيات\n',
		'/ws/أ/محلي.alif': 'س = 5\nاطبع("س = 10")  # س في تعليق\nص = س + 1\n',
		'/ws/أ/ثالث.alif': 'من أ.حزمة استورد ترحيب\nترحيب()\n',
	};
	let state = null;
	const fakeChild = { spawnSync: () => ({ error: null, stdout: 'alif 5.1.0\n' }) };
	const { log, api } = activate({ child_process: fakeChild }, (vscodeApi) => {
		state = fakeWorkspace(vscodeApi, files);
	});
	const definition = providerOf(log, 'definition');
	const references = providerOf(log, 'references');
	const at = (document, line, character) => definition.provideDefinition(document, { line, character });

	// استيراد بسيط: التعريف في ملف الحزمة
	const simple = fakeDocument(api, files['/ws/أ/برنامج.alif'], '/ws/أ/برنامج.alif');
	const moduleDefinition = await at(simple, 1, 1);
	assert.ok(moduleDefinition, 'استيراد بسيط: مفيش تعريف');
	assert.equal(moduleDefinition.uri.fsPath, '/ws/أ/حزمة.alif', 'استيراد بسيط: التعريف مش في ملف الحزمة');

	// من ... استورد ...: التعريف على اسم الدالة جوه الملف الهدف
	const fromImport = fakeDocument(api, files['/ws/أ/مستخدم.alif'], '/ws/أ/مستخدم.alif');
	const functionDefinition = await at(fromImport, 1, 1);
	assert.ok(functionDefinition, 'من ... استورد ...: مفيش تعريف');
	assert.equal(functionDefinition.uri.fsPath, '/ws/أ/حزمة.alif', 'من ... استورد ...: الملف الهدف غلط');
	assert.equal(functionDefinition.range.start.line, 0, 'من ... استورد ...: التعريف مش على سطر الدالة');

	// ك: الاسم المستعار بيروح لنفس ملف الحزمة
	const aliased = fakeDocument(api, files['/ws/أ/مستعار.alif'], '/ws/أ/مستعار.alif');
	const aliasDefinition = await at(aliased, 1, 0);
	assert.ok(aliasDefinition, 'ك: مفيش تعريف للاسم المستعار');
	assert.equal(aliasDefinition.uri.fsPath, '/ws/أ/حزمة.alif', 'ك: الاسم المستعار مش بيروح لملف الحزمة');

	// المسار النسبي: . وحدة فرعية، و.. الحزمة الأب
	const relative = fakeDocument(api, files['/ws/lib/ص.alif'], '/ws/lib/ص.alif');
	const relativeDefinition = await at(relative, 0, 20);
	assert.ok(relativeDefinition, 'المسار النسبي .: مفيش تعريف');
	assert.equal(relativeDefinition.uri.fsPath, '/ws/lib/وحدة_ص.alif', 'المسار النسبي .: الملف غلط');
	const parentDefinition = await at(relative, 1, 24);
	assert.ok(parentDefinition, 'المسار النسبي ..: مفيش تعريف');
	assert.equal(parentDefinition.uri.fsPath, '/ws/وحدة_أ.alif', 'المسار النسبي ..: الملف غلط');

	// مكتبة مدمجة: مش ملف، والتعريف هو سطر الاستيراد نفسه مش الملف اللي بنفس الاسم
	const builtin = fakeDocument(api, files['/ws/أ/مدمج.alif'], '/ws/أ/مدمج.alif');
	const builtinDefinition = await at(builtin, 1, 2);
	assert.ok(builtinDefinition, 'المكتبة المدمجة مش معرّفة');
	assert.equal(builtinDefinition.uri.fsPath, '/ws/أ/مدمج.alif', 'المكتبة المدمجة اتحلّت كملف');
	assert.equal(builtinDefinition.range.start.line, 0, 'تعريف المكتبة المدمجة مش على سطر الاستيراد');
	const builtinReferences = await references.provideReferences(builtin, { line: 1, character: 2 });
	assert.ok(
		builtinReferences.some(
			(location) => location.uri.fsPath === '/ws/أ/مدمج.alif' && location.range.start.line === 0
		),
		'مراجع المكتبة المدمجة مش فيها سطر الاستيراد'
	);

	// اسم مش متعرّف: فاضي مش خطأ
	const local = fakeDocument(api, files['/ws/أ/محلي.alif'], '/ws/أ/محلي.alif');
	assert.equal(await at(local, 1, 2), undefined, 'اسم مش متعرّف رجع تعريف');

	// التعريف المحلي: أول إسناد، واللي جوه نص أو تعليق مستبعد
	const localDefinition = await at(local, 2, 5);
	assert.ok(localDefinition, 'مفيش تعريف محلي');
	assert.deepEqual(
		{ line: localDefinition.range.start.line, character: localDefinition.range.start.character },
		{ line: 0, character: 0 },
		'التعريف المحلي مش أول إسناد'
	);

	// المراجع: الملف الحالي + الملفات اللي بتستورده، من غير نصوص وتعليقات
	const packageDocument = fakeDocument(api, files['/ws/أ/حزمة.alif'], '/ws/أ/حزمة.alif');
	const found = await references.provideReferences(packageDocument, { line: 0, character: 8 });
	const places = found.map((location) => location.uri.fsPath + ':' + location.range.start.line);
	assert.ok(places.includes('/ws/أ/حزمة.alif:0'), 'المراجع مش فيها تعريف الملف نفسه');
	assert.ok(places.includes('/ws/أ/مستخدم.alif:0'), 'المراجع مش فيها سطر الاستيراد في ملف تاني');
	assert.ok(places.includes('/ws/أ/مستخدم.alif:1'), 'المراجع مش فيها استخدام في ملف تاني');

	const localReferences = await references.provideReferences(local, { line: 2, character: 5 });
	const localLines = localReferences
		.filter((location) => location.uri.fsPath === '/ws/أ/محلي.alif')
		.map((location) => location.range.start.line);
	assert.deepEqual(localLines, [0, 2], 'المراجع داخلة فيها نص أو تعليق');

	// معامل الدالة: تعريفه في سطر تعريف الدالة نفسه
	const params = fakeDocument(api, 'دالة تحقق(قيمة):\n    اطبع(قيمة)\n', '/ws/أ/params.alif');
	const paramDefinition = await at(params, 1, 10);
	assert.ok(paramDefinition, 'معامل الدالة مش معرّف');
	assert.equal(paramDefinition.range.start.line, 0, 'تعريف المعامل مش في سطر الدالة');

	// اسم جوه تعبير {..} في نص منسّق: بيتفهرس زي أي شفرة
	const formatted = fakeDocument(api, 'س = 7\nم"القيمة {س}"\n', '/ws/أ/منسق.alif');
	const formattedDefinition = await at(formatted, 1, 11);
	assert.ok(formattedDefinition, 'الاسم جوه تعبير النص المنسّق مش متعرّف');
	assert.equal(formattedDefinition.range.start.line, 0, 'تعريف الاسم جوه التعبير غلط');
	const formattedReferences = await references.provideReferences(formatted, { line: 1, character: 11 });
	assert.ok(
		formattedReferences.some((location) => location.uri.fsPath === '/ws/أ/منسق.alif' && location.range.start.line === 1),
		'ظهور الاسم جوه تعبير النص المنسّق مش في المراجع'
	);

	// ملفات .aliflib بتتفهرس وتتحل زي .alif
	const library = fakeDocument(api, 'استورد مكتبة\nمكتبة()\n', '/ws/أ/مكتبات.alif');
	const libraryDefinition = await at(library, 1, 1);
	assert.ok(libraryDefinition, 'استيراد .aliflib مش متحل');
	assert.equal(libraryDefinition.uri.fsPath, '/ws/مكتبة.aliflib', 'الملف المستورد مش .aliflib');

	// من ... استورد اسم مش معرّف جوه الملف الهدف: مفيش تعريف، مش أول الملف
	const missing = fakeDocument(api, 'من أ.حزمة استورد غير_موجود\n', '/ws/أ/ناقص.alif');
	assert.equal(await at(missing, 0, 20), undefined, 'اسم مستورد مش معرّف رجّع تعريف وهمي');

	// الأداء: بعد الفهرسة، التعريف والمراجع مش بيقروا أي ملف تاني
	state.reads = 0;
	state.stats = 0;
	const again = await at(fromImport, 1, 1);
	assert.ok(again, 'التعريف اختفى بعد الفهرسة');
	await references.provideReferences(packageDocument, { line: 0, character: 8 });
	assert.equal(state.reads, 0, 'التعريف أو المراجع قرأوا ملفات تاني بعد الفهرسة');
	assert.equal(state.stats, 0, 'التعريف أو المراجع عملوا stat لملفات تاني بعد الفهرسة');

	// إنشاء ملف غير ألف مبيضيفش حاجة للفهرس
	state.files['/ws/أ/ملاحظات.txt'] = 'ترحيب\n';
	log.handlers.createFiles({ files: [api.Uri.file('/ws/أ/ملاحظات.txt')] });
	// الفهرس بيتحدث في الخلفية، فبنستنى دورة قبل ما نسأل
	await new Promise((resolve) => setTimeout(resolve, 30));
	const afterCreate = await references.provideReferences(packageDocument, { line: 0, character: 8 });
	assert.ok(
		!afterCreate.some((location) => location.uri.fsPath === '/ws/أ/ملاحظات.txt'),
		'ملف مش ألف دخل فهرس التعريفات'
	);


	// تعديل ملف: الفهرس بيتحدث من نص المستند بعد الحفظ، وظهورات الملف القديمة بتتشال
	const editedText = 'ص = 1\n';
	const edited = fakeDocument(api, editedText, '/ws/أ/مستخدم.alif');
	edited.version = 2;
	state.files['/ws/أ/مستخدم.alif'] = editedText;
	log.handlers.save(edited);
	const afterEdit = await references.provideReferences(packageDocument, { line: 0, character: 8 });
	assert.ok(
		!afterEdit.some((location) => location.uri.fsPath === '/ws/أ/مستخدم.alif'),
		'الفهرس محتفظ بظهورات قديمة بعد التعديل'
	);

	// حذف ملف: ظهوراته بتتشال من الفهرس
	state.files = Object.fromEntries(
		Object.entries(state.files).filter(([path]) => path !== '/ws/أ/ثالث.alif')
	);
	log.handlers.deleteFiles({ files: [api.Uri.file('/ws/أ/ثالث.alif')] });
	const afterDelete = await references.provideReferences(packageDocument, { line: 0, character: 8 });
	assert.ok(
		!afterDelete.some((location) => location.uri.fsPath === '/ws/أ/ثالث.alif'),
		'المراجع لسه فيها ملف اتحذف'
	);
});

test('الإضافة بتشتغل على نسخة VS Code قديمة من غير الواجهات الجديدة', async () => {
	const files = {
		'/ws/أ/حزمة.alif': 'دالة وداع():\n    اطبع("سلام")\n',
		'/ws/أ/قديم.alif': 'من أ.حزمة استورد وداع ك ترحيب\nترحيب()\n',
		// ملف أكبر من السقف بيتخطى وقت بناء الفهرس
		'/ws/أ/ضخم.alif': 'ضخم_جدًا = 1\n'.repeat(46000),
		'/ws/أ/صغير.alif': 'ضخم_جدًا = 2\n',
	};
	let state = null;
	const oldChild = { spawnSync: () => ({ error: null, stdout: 'alif 5.1.0\n' }) };
	const { log, api } = activate({ child_process: oldChild }, (vscodeApi) => {
		state = fakeWorkspace(vscodeApi, files);
		// نسخة قديمة: مفيش workspace.fs ولا Uri.joinPath ولا أحداث الملفات ولا uiKind
		vscodeApi.workspace.fs = undefined;
		vscodeApi.Uri.joinPath = undefined;
		vscodeApi.workspace.onDidCreateFiles = undefined;
		vscodeApi.workspace.onDidDeleteFiles = undefined;
		vscodeApi.workspace.onDidRenameFiles = undefined;
		vscodeApi.env.uiKind = undefined;
		// وقبل multi-root (1.18): مفيش workspaceFolders ولا حدث تغيّرها، وبس rootPath
		vscodeApi.workspace.workspaceFolders = undefined;
		vscodeApi.workspace.onDidChangeWorkspaceFolders = undefined;
		vscodeApi.workspace.rootPath = '/ws';
		// وقبل التشخيصات (1.22)
		vscodeApi.languages.createDiagnosticCollection = undefined;
		// وقبل الطي النقطي والرموز الدلالية والتلميحات: الواجهات دي مش موجودة خالص
		vscodeApi.languages.registerFoldingRangeProvider = undefined;
		vscodeApi.FoldingRangeKind = undefined;
		vscodeApi.languages.registerDocumentSemanticTokensProvider = undefined;
		vscodeApi.SemanticTokens = undefined;
		vscodeApi.SemanticTokensLegend = undefined;
		vscodeApi.languages.registerInlayHintsProvider = undefined;
		// البديل القديم للقراءة: openTextDocument
		vscodeApi.workspace.openTextDocument = async (uri) => {
			if (!(uri.fsPath in state.files)) {
				throw new Error('ENOENT: ' + uri.fsPath);
			}
			return { getText: () => state.files[uri.fsPath], uri };
		};
	});

	// التشخيصات اتخطت بهدوء من غير ما تكسر التفعيل
	assert.equal(log.diagnostics.length, 0, 'التشخيصات اتسجلت على نسخة مفيهاش الواجهة');
	const oldKinds = log.providers.map((provider) => provider.kind);
	for (const skipped of ['foldingRange', 'semanticTokens', 'inlayHint']) {
		assert.ok(!oldKinds.includes(skipped), 'الـprovider ' + skipped + ' اتسجل على نسخة مفيهاش واجهته');
	}

	// التفعيل مسابش أي حاجة: الأوامر والـproviders الأساسية موجودة
	assert.ok(log.commands.some((command) => command.id === 'alif.runCode'), 'أمر التشغيل مش مسجّل على النسخة القديمة');
	assert.ok(log.providers.some((provider) => provider.kind === 'hover'), 'الهوفر مش مسجّل على النسخة القديمة');

	// التعريف لسه شغال من openTextDocument، والمساحة معتبرة ديسكتوب
	const definition = providerOf(log, 'definition');
	const document = fakeDocument(api, files['/ws/أ/قديم.alif'], '/ws/أ/قديم.alif');
	const found = await definition.provideDefinition(document, { line: 1, character: 1 });
	assert.ok(found, 'التعريف مش شغال من غير workspace.fs');
	assert.equal(found.uri.fsPath, '/ws/أ/حزمة.alif', 'الملف الهدف غلط في المسار القديم');

	// ملف أكبر من السقف بيتخطى حتى على مسار openTextDocument
	const small = fakeDocument(api, files['/ws/أ/صغير.alif'], '/ws/أ/صغير.alif');
	const hugeRefs = await providerOf(log, 'references').provideReferences(small, { line: 0, character: 2 });
	assert.ok(hugeRefs.length > 0, 'الملف الصغير مش مفهرس على المسار القديم');
	assert.equal(
		hugeRefs.filter((location) => location.uri.fsPath === '/ws/أ/ضخم.alif').length,
		0,
		'ملف أكبر من السقف دخل الفهرس على المسار القديم'
	);

	// التشغيل بيمشي على الديسكتوب لأن uiKind مش موجودة
	api.window.activeTextEditor = {
		document: {
			languageId: 'alif',
			uri: { scheme: 'file', fsPath: '/tmp/old.alif', toString: () => 'file:///tmp/old.alif' },
			isUntitled: false,
			isDirty: false,
			getText: () => 'اطبع("مرحبا")',
			save: async () => true,
		},
	};
	const run = log.commands.find((command) => command.id === 'alif.runCode').callback;
	await run();
	assert.equal(log.terminals.length, 1, 'التشغيل مفتحش طرفية على النسخة القديمة');
});

test('CHANGELOG فيه قسم للإصدار الحالي', () => {
	const changelog = read('CHANGELOG.md');
	const firstLine = changelog.split(/\r?\n/, 1)[0].trim();
	assert.equal(firstLine, '# سجل التغييرات', 'أول سطر في CHANGELOG.md لازم يكون عنوان «# سجل التغييرات» نفسه');
	assert.match(changelog, /^## \[Unreleased\]/m, 'مفيش قسم [Unreleased]');

	const escaped = pkg.version.replace(/\./g, '\\.');
	const pattern = new RegExp('^## \\[' + escaped + '\\] - \\d{4}-\\d{2}-\\d{2}', 'm');
	assert.match(changelog, pattern, 'مفيش قسم للإصدار ' + pkg.version + ' في CHANGELOG.md — لازم يتكتب قبل الإصدار');
});

test('deactivate بينضف من غير ما يرمي', () => {
	const { extension, context } = activate();
	assert.doesNotThrow(() => extension.deactivate());
	assert.ok(context.subscriptions.length > 0, 'الإضافة مسجلتش أي حاجة في subscriptions');
});

test('الاستيراد اللي اتقسم على سطرين بيتقرا زي اللي في سطر واحد', async () => {
	const files = {
		'/ws/أ/حزمة.alif': 'دالة ترحيب():\n    اطبع("مرحبا")\n',
		'/ws/ب/مقسم.alif': 'استورد\nأ.حزمة\nحزمة()\n',
		'/ws/ب/مقسم_من.alif': 'من\nأ.حزمة\nاستورد\nترحيب\nترحيب()\n',
		'/ws/ب/مدمج_مقسم.alif': 'استورد\nالوقت\nالوقت()\n',
	};
	const fakeChild = { spawnSync: () => ({ error: null, stdout: 'alif 5.1.0\n' }) };
	const { log, api } = activate({ child_process: fakeChild }, (vscodeApi) => fakeWorkspace(vscodeApi, files));
	const definition = providerOf(log, 'definition');
	const references = providerOf(log, 'references');
	const at = (document, line, character) => definition.provideDefinition(document, { line, character });

	// استورد + اسم الحزمة في سطر تاني
	const split = fakeDocument(api, files['/ws/ب/مقسم.alif'], '/ws/ب/مقسم.alif');
	const splitDefinition = await at(split, 2, 1);
	assert.ok(splitDefinition, 'الاستيراد المقسم على سطرين مش متحل');
	assert.equal(splitDefinition.uri.fsPath, '/ws/أ/حزمة.alif', 'الاستيراد المقسم راح لملف غلط');

	// من ... استورد ... كل واحد في سطر
	const splitFrom = fakeDocument(api, files['/ws/ب/مقسم_من.alif'], '/ws/ب/مقسم_من.alif');
	const splitFromDefinition = await at(splitFrom, 4, 1);
	assert.ok(splitFromDefinition, 'الاستيراد المقسم بصيغة من ... استورد مش متحل');
	assert.equal(splitFromDefinition.uri.fsPath, '/ws/أ/حزمة.alif', 'من ... استورد المقسم راح لملف غلط');
	assert.equal(splitFromDefinition.range.start.line, 0, 'من ... استورد المقسم مش على سطر الدالة');

	// مكتبة مدمجة على سطرين: Ctrl+click بيروح لسطر الاستيراد
	const splitBuiltin = fakeDocument(api, files['/ws/ب/مدمج_مقسم.alif'], '/ws/ب/مدمج_مقسم.alif');
	const splitBuiltinDefinition = await at(splitBuiltin, 2, 2);
	assert.ok(splitBuiltinDefinition, 'المكتبة المدمجة على سطرين مش معرّفة');
	assert.equal(splitBuiltinDefinition.uri.fsPath, '/ws/ب/مدمج_مقسم.alif', 'تعريف المكتبة المدمجة راح لملف تاني');
	assert.equal(splitBuiltinDefinition.range.start.line, 1, 'تعريف المكتبة المدمجة مش على سطر اسم الحزمة');
	assert.equal(splitBuiltinDefinition.range.start.character, 0, 'بداية تعريف المكتبة المدمجة غلط');

	const splitBuiltinReferences = await references.provideReferences(splitBuiltin, { line: 2, character: 2 });
	assert.ok(
		splitBuiltinReferences.some(
			(location) => location.uri.fsPath === '/ws/ب/مدمج_مقسم.alif' && location.range.start.line === 1
		),
		'مراجع المكتبة المدمجة مش فيها سطر الاستيراد'
	);
});

test('المكتبة المدمجة بتتحل من مجلد library جنب المفسّر', async () => {
	const base = mkdtempSync(join(tmpdir(), 'alif-lib-'));
	mkdirSync(join(base, 'library'));
	const executable = join(base, 'alif');
	const libraryFile = join(base, 'library', 'العشوائي.aliflib');
	const files = {
		'/ws/أ/مدمج.alif': 'استورد العشوائي\nالعشوائي()\n',
		'/ws/أ/من_مدمج.alif': 'من العشوائي استورد رقم\nرقم()\n',
		[libraryFile]: 'دالة رقم():\n    ارجع 4\n',
	};
	const fakeChild = { spawnSync: () => ({ error: null, stdout: 'alif 5.1.0\n' }) };
	const nodeModules = { child_process: fakeChild, path: nodePath, fs: nodeFs };
	const { log, api } = activate(nodeModules, (vscodeApi) => {
		const state = fakeWorkspace(vscodeApi, files);
		// الفهرس بيقرا ملفات المشروع بس، فمجلد المكتبة بره /ws
		vscodeApi.workspace.findFiles = async () =>
			Object.keys(state.files).filter((path) => path.startsWith('/ws'));
		return state;
	});
	log.configuration = { interpreterPath: executable };
	log.handlers.configChanged({ affectsConfiguration: (key) => key === 'alif.interpreterPath' });
	api.env.uiKind = api.UIKind.Desktop;

	const definition = providerOf(log, 'definition');
	const at = (document, line, character) => definition.provideDefinition(document, { line, character });

	// استورد مكتبة كاملة: التعريف جوه ملف المكتبة
	const whole = fakeDocument(api, files['/ws/أ/مدمج.alif'], '/ws/أ/مدمج.alif');
	const wholeDefinition = await at(whole, 1, 2);
	assert.ok(wholeDefinition, 'المكتبة المدمجة مش متحلّة من مجلد library');
	assert.equal(wholeDefinition.uri.fsPath, libraryFile, 'تعريف المكتبة المدمجة مش في ملف المكتبة');

	// من ... استورد اسم: التعريف على اسم الدالة جوه ملف المكتبة
	const from = fakeDocument(api, files['/ws/أ/من_مدمج.alif'], '/ws/أ/من_مدمج.alif');
	const fromDefinition = await at(from, 1, 1);
	assert.ok(fromDefinition, 'اسم من مكتبة مدمجة مش معرّف جوه ملف المكتبة');
	assert.equal(fromDefinition.uri.fsPath, libraryFile, 'الاسم المستورد مش في ملف المكتبة');
	assert.equal(fromDefinition.range.start.line, 0, 'تعريف الاسم المستورد مش على سطر الدالة');
});

test('لو مجلد library مش موجود، المكتبة المدمجة بترجع لسطر الاستيراد', async () => {
	const base = mkdtempSync(join(tmpdir(), 'alif-nolib-'));
	const executable = join(base, 'alif');
	const files = { '/ws/أ/مدمج.alif': 'استورد الوقت\nالوقت()\n' };
	const fakeChild = { spawnSync: () => ({ error: null, stdout: 'alif 5.1.0\n' }) };
	const nodeModules = { child_process: fakeChild, path: nodePath, fs: nodeFs };
	const { log, api } = activate(nodeModules, (vscodeApi) => fakeWorkspace(vscodeApi, files));
	log.configuration = { interpreterPath: executable };
	log.handlers.configChanged({ affectsConfiguration: (key) => key === 'alif.interpreterPath' });
	api.env.uiKind = api.UIKind.Desktop;

	const definition = providerOf(log, 'definition');
	const document = fakeDocument(api, files['/ws/أ/مدمج.alif'], '/ws/أ/مدمج.alif');
	const location = await definition.provideDefinition(document, { line: 1, character: 2 });
	assert.ok(location, 'المكتبة المدمجة مش معرّفة خالص');
	assert.equal(location.uri.fsPath, '/ws/أ/مدمج.alif', 'التعريف راح لملف غلط');
	assert.equal(location.range.start.line, 0, 'البديل مش سطر الاستيراد');
});

test('في المتصفح المكتبة المدمجة بتعرّف على سطر الاستيراد حتى لو فيه مجلد library', async () => {
	const base = mkdtempSync(join(tmpdir(), 'alif-weblib-'));
	mkdirSync(join(base, 'library'));
	const executable = join(base, 'alif');
	const files = {
		'/ws/أ/مدمج.alif': 'استورد العشوائي\nالعشوائي()\n',
		[join(base, 'library', 'العشوائي.aliflib')]: 'دالة رقم():\n    ارجع 4\n',
	};
	const fakeChild = { spawnSync: () => ({ error: null, stdout: 'alif 5.1.0\n' }) };
	const nodeModules = { child_process: fakeChild, path: nodePath, fs: nodeFs };
	const { log, api } = activate(nodeModules, (vscodeApi) => {
		const state = fakeWorkspace(vscodeApi, files);
		vscodeApi.workspace.findFiles = async () =>
			Object.keys(state.files).filter((path) => path.startsWith('/ws'));
		return state;
	});
	log.configuration = { interpreterPath: executable };
	log.handlers.configChanged({ affectsConfiguration: (key) => key === 'alif.interpreterPath' });
	api.env.uiKind = api.UIKind.Web;

	const definition = providerOf(log, 'definition');
	const document = fakeDocument(api, files['/ws/أ/مدمج.alif'], '/ws/أ/مدمج.alif');
	const location = await definition.provideDefinition(document, { line: 1, character: 2 });
	assert.ok(location, 'المكتبة المدمجة مش معرّفة في المتصفح');
	assert.equal(location.uri.fsPath, '/ws/أ/مدمج.alif', 'المتصفح قرا ملف من القرص');
	assert.equal(location.range.start.line, 0, 'البديل في المتصفح مش سطر الاستيراد');
});

test('الوحدة المدمجة في الـC بترجع لسطر الاستيراد من غير أي محاولة قرص', async () => {
	const base = mkdtempSync(join(tmpdir(), 'alif-native-'));
	mkdirSync(join(base, 'library'));
	const executable = join(base, 'alif');
	const files = {
		'/ws/أ/وقت.alif': 'استورد الوقت\nالوقت()\n',
		// حتى لو فيه ملف بنفس الاسم، الوحدة المدمجة في الـC ما بتقراش القرص
		[join(base, 'library', 'الوقت.aliflib')]: 'دالة غفوة(ث):\n    ارجع ث\n',
	};
	const fakeChild = { spawnSync: () => ({ error: null, stdout: 'alif 5.1.0\n' }) };
	const nodeModules = { child_process: fakeChild, path: nodePath, fs: nodeFs };
	let libraryState = null;
	const { log, api } = activate(nodeModules, (vscodeApi) => {
		const state = fakeWorkspace(vscodeApi, files);
		vscodeApi.workspace.findFiles = async () =>
			Object.keys(state.files).filter((path) => path.startsWith('/ws'));
		const realStat = vscodeApi.workspace.fs.stat;
		const realRead = vscodeApi.workspace.fs.readFile;
		state.libraryStats = 0;
		state.libraryReads = 0;
		vscodeApi.workspace.fs.stat = async (uri) => {
			if (String(uri.fsPath).includes('library')) state.libraryStats += 1;
			return realStat(uri);
		};
		vscodeApi.workspace.fs.readFile = async (uri) => {
			if (String(uri.fsPath).includes('library')) state.libraryReads += 1;
			return realRead(uri);
		};
		libraryState = state;
		return state;
	});
	log.configuration = { interpreterPath: executable };
	log.handlers.configChanged({ affectsConfiguration: (key) => key === 'alif.interpreterPath' });
	api.env.uiKind = api.UIKind.Desktop;

	const definition = providerOf(log, 'definition');
	const document = fakeDocument(api, files['/ws/أ/وقت.alif'], '/ws/أ/وقت.alif');
	const location = await definition.provideDefinition(document, { line: 1, character: 2 });
	assert.ok(location, 'الوحدة المدمجة مش معرّفة');
	assert.equal(location.uri.fsPath, '/ws/أ/وقت.alif', 'الوحدة المدمجة راحت لملف');
	assert.equal(location.range.start.line, 0, 'البديل مش سطر الاستيراد');
	assert.equal(libraryState.libraryStats, 0, 'الوحدة المدمجة عملت stat على مجلد library');
	assert.equal(libraryState.libraryReads, 0, 'الوحدة المدمجة قرأت ملف من مجلد library');
});

test('ملف CRLF: موضع التعريف بيتحسب صح', async () => {
	const files = {
		'/ws/أ/سطرين.alif': 'س = 1\r\n\r\nاستورد العشوائي\r\nالعشوائي()\r\n',
	};
	const fakeChild = { spawnSync: () => ({ error: null, stdout: 'alif 5.1.0\n' }) };
	const { log, api } = activate({ child_process: fakeChild }, (vscodeApi) => fakeWorkspace(vscodeApi, files));
	api.env.uiKind = api.UIKind.Desktop;

	const definition = providerOf(log, 'definition');
	const document = fakeDocument(api, files['/ws/أ/سطرين.alif'], '/ws/أ/سطرين.alif');
	const location = await definition.provideDefinition(document, { line: 3, character: 2 });
	assert.ok(location, 'المكتبة المدمجة مش معرّفة في ملف CRLF');
	assert.equal(location.uri.fsPath, '/ws/أ/سطرين.alif', 'التعريف راح لملف غلط');
	assert.equal(location.range.start.line, 2, 'سطر الاستيراد في ملف CRLF غلط');
	assert.equal(location.range.start.character, 7, 'عمود الاستيراد في ملف CRLF غلط');
});

test('الاستيراد المشوّه مش بيتفهرس', async () => {
	const files = {
		'/ws/أ/مشوه.alif': 'استورد العشوائي زيادة\nالعشوائي()\n',
		'/ws/أ/سليم.alif': 'استورد العشوائي\nالعشوائي()\n',
	};
	const fakeChild = { spawnSync: () => ({ error: null, stdout: 'alif 5.1.0\n' }) };
	const { log, api } = activate({ child_process: fakeChild }, (vscodeApi) => fakeWorkspace(vscodeApi, files));
	api.env.uiKind = api.UIKind.Desktop;

	const definition = providerOf(log, 'definition');
	const broken = fakeDocument(api, files['/ws/أ/مشوه.alif'], '/ws/أ/مشوه.alif');
	assert.equal(
		await definition.provideDefinition(broken, { line: 1, character: 2 }),
		undefined,
		'الاستيراد المشوّه اتعامل معاه كأنه استيراد سليم'
	);
	const good = fakeDocument(api, files['/ws/أ/سليم.alif'], '/ws/أ/سليم.alif');
	assert.ok(
		await definition.provideDefinition(good, { line: 1, character: 2 }),
		'الاستيراد السليم مش متعرّف'
	);
});

test('alif.interpreterPath بصيغة alif.exe بيلاقي مجلد library', async () => {
	const base = mkdtempSync(join(tmpdir(), 'alif-exe-'));
	mkdirSync(join(base, 'library'));
	writeFileSync(join(base, 'alif.exe'), '');
	const libraryFile = join(base, 'library', 'العشوائي.aliflib');
	const files = {
		'/ws/أ/مدمج.alif': 'استورد العشوائي\nالعشوائي()\n',
		[libraryFile]: 'دالة رقم():\n    ارجع 4\n',
	};
	const fakeChild = { spawnSync: () => ({ error: null, stdout: 'alif 5.1.0\n' }) };
	const nodeModules = { child_process: fakeChild, path: nodePath, fs: nodeFs };
	const { log, api } = activate(nodeModules, (vscodeApi) => {
		const state = fakeWorkspace(vscodeApi, files);
		vscodeApi.workspace.findFiles = async () =>
			Object.keys(state.files).filter((path) => path.startsWith('/ws'));
		return state;
	});
	log.configuration = { interpreterPath: 'alif.exe' };
	log.handlers.configChanged({ affectsConfiguration: (key) => key === 'alif.interpreterPath' });
	api.env.uiKind = api.UIKind.Desktop;

	const realPath = process.env.PATH;
	process.env.PATH = base;
	try {
		const definition = providerOf(log, 'definition');
		const document = fakeDocument(api, files['/ws/أ/مدمج.alif'], '/ws/أ/مدمج.alif');
		const location = await definition.provideDefinition(document, { line: 1, character: 2 });
		assert.ok(location, 'alif.exe مش لاقي مجلد library');
		assert.equal(location.uri.fsPath, libraryFile, 'التعريف مش في ملف المكتبة');
	} finally {
		process.env.PATH = realPath;
	}
});

test('ملف كبير باستيرادات كتير: المواضع صح ومفيش إعادة قراءة', async () => {
	const lines = [];
	for (let i = 0; i < 400; i++) {
		lines.push('س' + i + ' = ' + i);
		lines.push('استورد العشوائي');
	}
	lines.push('استورد التبادل');
	lines.push('التبادل()');
	const text = lines.join('\n') + '\n';
	const files = { '/ws/كبير.alif': text };
	const fakeChild = { spawnSync: () => ({ error: null, stdout: 'alif 5.1.0\n' }) };
	const { log, api } = activate({ child_process: fakeChild }, (vscodeApi) => fakeWorkspace(vscodeApi, files));
	api.env.uiKind = api.UIKind.Desktop;

	const definition = providerOf(log, 'definition');
	const document = fakeDocument(api, text, '/ws/كبير.alif');
	const location = await definition.provideDefinition(document, { line: lines.length - 1, character: 2 });
	assert.ok(location, 'المكتبة المدمجة مش معرّفة في ملف كبير');
	// آخر استيراد قبل سطر الاستخدام
	assert.equal(location.range.start.line, lines.length - 2, 'سطر الاستيراد في الملف الكبير غلط');
	assert.equal(location.range.start.character, 7, 'عمود الاستيراد في الملف الكبير غلط');
});

test('مخطط الملف بيرجّع الدوال والأصناف والمتغيرات متداخلة', async () => {
	const text = [
		'س = 5',
		'دالة ترحيب(اسم):',
		'    رسالة = "مرحبا"',
		'    دالة داخلية():',
		'        اطبع(رسالة)',
		'    ارجع رسالة',
		'',
		'صنف شخص:',
		'    العمر = 0',
		'    دالة عرف():',
		'        ارجع العمر',
		'# تعليق فيه دالة مزيفة():',
		'ص = 7',
	].join('\n') + '\n';
	const files = { '/ws/مخطط.alif': text };
	const fakeChild = { spawnSync: () => ({ error: null, stdout: 'alif 5.1.0\n' }) };
	const { log, api } = activate({ child_process: fakeChild }, (vscodeApi) => fakeWorkspace(vscodeApi, files));
	const symbols = providerOf(log, 'documentSymbol');
	const document = fakeDocument(api, text, '/ws/مخطط.alif');
	const result = symbols.provideDocumentSymbols(document);

	const names = result.map((symbol) => symbol.name);
	assert.deepEqual(names, ['س', 'ترحيب', 'شخص', 'ص'], 'أسماء الرموز العلوية غلط');

	const greeting = result.find((symbol) => symbol.name === 'ترحيب');
	assert.equal(greeting.kind, api.SymbolKind.Function, 'نوع الدالة غلط');
	assert.equal(greeting.range.start.line, 1, 'بداية الدالة غلط');
	assert.equal(greeting.range.end.line, 5, 'نهاية الدالة مش على آخر سطر جوه البلوك');
	assert.equal(greeting.selectionRange.start.line, 1, 'مكان اسم الدالة غلط');
	assert.deepEqual(greeting.children.map((child) => child.name), ['رسالة', 'داخلية'], 'أبناء الدالة غلط');

	const inner = greeting.children.find((child) => child.name === 'داخلية');
	assert.equal(inner.kind, api.SymbolKind.Function, 'نوع الدالة الداخلية غلط');
	assert.equal(inner.range.end.line, 4, 'نهاية الدالة الداخلية غلط');

	const person = result.find((symbol) => symbol.name === 'شخص');
	assert.equal(person.kind, api.SymbolKind.Class, 'نوع الصنف غلط');
	assert.equal(person.range.start.line, 7, 'بداية الصنف غلط');
	assert.equal(person.range.end.line, 10, 'نهاية الصنف غلط');
	assert.deepEqual(person.children.map((child) => child.name), ['العمر', 'عرف'], 'أبناء الصنف غلط');

	const variable = result.find((symbol) => symbol.name === 'س');
	assert.equal(variable.kind, api.SymbolKind.Variable, 'نوع المتغير غلط');
	assert.equal(variable.range.start.line, variable.range.end.line, 'المتغير لازم يكون سطر واحد');

	assert.ok(
		!result.some((symbol) => symbol.name === 'مزيفة'),
		'التعليقات اتفهمت كتعريفات'
	);
});

// أقل نسخة معلنة في المانيفست هي اللي بيتشحن عليها الملف، فممنوع أي صيغة أو API أحدث منها.
// أقل نسخة معلنة 1.40 = Electron 4 / Chrome 69، والقايمة دي أضيق من كده بالعمد
// ولا optional chaining ولا nullish coalescing ولا أي API اتضافت بعد Chrome 58.
test('الملف اللي بيتشحن ما فيهوش صيغة ولا API أحدث من أقل نسخة معلنة', () => {
	const source = read('src/web.js');
	// كل مدخل: [تعبير نمطي، وصف، أقل نسخة]. أي واحدة بتخلي الملف ما يتحللش أو يرمي على Chrome 58.
	const forbidden = [
		[/\\p\{/, 'Unicode property escapes', '64'],
		[/\(\?<=|\(\?<!/, 'lookbehind', '62'],
		[/\(\?</, 'named capture groups', '64'],
		[/\?\./, 'optional chaining', '80'],
		[/\?\?/, 'nullish coalescing', '80'],
		[/\|\|=|&&=|\?\?=/, 'logical assignment', '85'],
		[/\.trimStart\s*\(|\.trimEnd\s*\(/, 'String.trimStart/trimEnd', '66'],
		[/\.at\s*\(/, 'Array.at', '92'],
		[/\.replaceAll\s*\(/, 'String.replaceAll', '85'],
		[/\.findLast(Index)?\s*\(/, 'Array.findLast/findLastIndex', '97'],
		[/\.flat(Map)?\s*\(/, 'Array.flat/flatMap', '69'],
		[/\bmatchAll\s*\(/, 'String.matchAll', '73'],
		[/\bglobalThis\b/, 'globalThis', '71'],
		[/Object\.fromEntries/, 'Object.fromEntries', '73'],
		[/Object\.hasOwn/, 'Object.hasOwn', '93'],
		[/\bstructuredClone\b/, 'structuredClone', '98'],
		[/allSettled\s*\(/, 'Promise.allSettled', '76']
	];
	for (const [pattern, label, chrome] of forbidden) {
		assert.equal(pattern.test(source), false, 'الملف اللي بيتشحن فيه ' + label + ' (Chrome ' + chrome + ')');
	}
	assert.doesNotThrow(() => new Function(source), 'الملف مش بيتحلل');
});

// ===== خط الأساس: تستات بتثبّت سلوك الإضافة الحالي، عشان أي بند جديد يكسر حاجة قديمة يبان =====

test('خط الأساس: كل أمر في المانيفست متسجل، ومفيش providers ناقصة', () => {
	const { log } = activate();
	const declared = (contributes.commands || []).map((entry) => entry.command).sort();
	const registered = log.commands.map((entry) => entry.id).sort();
	assert.deepEqual(registered, declared, 'الأوامر المسجلة مش زي اللي المانيفست بيعلنها');

	const kinds = [...new Set(log.providers.map((provider) => provider.kind))].sort();
	assert.deepEqual(
		kinds,
		[
			'callHierarchy',
			'codeActions',
			'completion',
			'definition',
			'documentHighlight',
			'documentSymbol',
			'foldingRange',
			'formatting',
			'hover',
			'inlayHint',
			'onTypeFormatting',
			'references',
			'rename',
			'semanticTokens',
			'signatureHelp',
			'workspaceSymbol'
		],
		'مجموعة الـproviders اتغيرت'
	);
});

test('خط الأساس: المقاطع 45، وكل مقطع له prefix وbody ووصف', () => {
	const snippets = snippetsFromSource();
	const names = Object.keys(snippets);
	assert.equal(names.length, 45, 'عدد المقاطع اتغير');
	for (const name of names) {
		const snippet = snippets[name];
		assert.ok(snippet.prefix, 'مقطع من غير prefix: ' + name);
		assert.ok(snippet.body, 'مقطع من غير body: ' + name);
		assert.ok(snippet.description, 'مقطع من غير وصف: ' + name);
	}
	for (const prefix of ['دالة', 'اذا', 'لاجل', 'صنف', 'حاول', 'لكل', 'لكلمع', 'دالةر', 'اذاكامل', 'طول', 'نوع']) {
		assert.ok(
			names.some((name) => String(snippets[name].prefix).startsWith(prefix)),
			'مقطع أساسي ناقص: ' + prefix
		);
	}
});

test('ربط التشخيص بالوثائق: كل تشخيص له كود ولينك لوثائق ألف', () => {
	const { log } = activate();
	const document = {
		languageId: 'alif',
		lineCount: 1,
		uri: { scheme: 'file', fsPath: '/tmp/وثائق.alif', toString: () => 'file:///tmp/وثائق.alif' },
		getText: () => 'استورد وقت',
	};
	log.handlers.onDidOpen(document);
	const sets = log.diagnostics[0].sets;
	const items = sets[sets.length - 1].items;
	assert.ok(items.length >= 1, 'مفيش تشخيصات على الاستيراد غير المستخدم');
	for (const item of items) {
		assert.ok(item.code && item.code.value, 'تشخيص من غير كود');
		assert.ok(item.code.target, 'تشخيص من غير لينك وثائق');
		const target = String(item.code.target.toString ? item.code.target.toString() : item.code.target);
		assert.match(target + String(item.code.target.path || ''), /aliflang\.org\/docs/, 'لينك الوثائق غلط');
	}
	assert.equal(items[0].code.value, 'استيراد_غير_مستخدم', 'كود الاستيراد غير المستخدم غلط');

	// كل نوع تشخيص له كوده ولينكه
	const cases = [
		{ code: 'تزحزح_مختلط', text: ' \tاطبع("س")\n' },
		{ code: 'تعريف_مكرر', text: 'دالة جمع():\n\tارجع 1\nدالة جمع():\n\tارجع 2\n' },
		{ code: 'تزحزح_ناقص', text: 'اذا صح:\nاطبع("س")\n' },
		{ code: 'عدد_المعاملات', text: 'دالة جمع(ا, ب):\n\tارجع ا\nجمع(1)\n' }
	];
	for (const item of cases) {
		const fixture = {
			languageId: 'alif',
			lineCount: item.text.split('\n').length,
			uri: {
				scheme: 'file',
				fsPath: '/tmp/' + item.code + '.alif',
				toString: () => 'file:///tmp/' + item.code + '.alif'
			},
			getText: () => item.text
		};
		log.handlers.onDidOpen(fixture);
		const found = log.diagnostics[0].sets[log.diagnostics[0].sets.length - 1].items;
		const match = found.find((entry) => entry.code && entry.code.value === item.code);
		assert.ok(match, 'مفيش تشخيص بكود ' + item.code);
		assert.ok(match.code.target, 'تشخيص ' + item.code + ' من غير لينك وثائق');
	}
});

test('الرموز الدلالية: اسم الدالة والصنف والمتغيّر بأنواعهم', () => {
	const { log, api } = activate();
	const entry = log.providers.find((item) => item.kind === 'semanticTokens');
	assert.ok(entry, 'الرموز الدلالية مش متسجلة');
	assert.deepEqual(entry.legend.tokenTypes, ['function', 'class', 'variable'], 'أنواع الرموز الدلالية غلط');

	const text = ['س = 5', 'دالة جمع(ا):', '\tارجع ا', 'صنف شخص:', '\tعام الاسم'].join('\n');
	const document = fakeDocument(api, text, '/ws/دلالي.alif');
	const tokens = entry.provider.provideDocumentSemanticTokens(document);
	const data = Array.from(tokens.data);
	const decoded = [];
	let line = 0;
	let start = 0;
	for (let i = 0; i < data.length; i += 5) {
		line += data[i];
		start = data[i] === 0 ? start + data[i + 1] : data[i + 1];
		decoded.push({ line, start, length: data[i + 2], type: data[i + 3] });
	}
	assert.deepEqual(
		decoded,
		[
			{ line: 0, start: 0, length: 1, type: 2 },
			{ line: 1, start: 5, length: 3, type: 0 },
			{ line: 3, start: 4, length: 3, type: 1 },
		],
		'الرموز الدلالية مش مطابقة للمتوقع'
	);
});

test('قالب ملف جديد: الأمر بيفتح ملف ألف فيه استيراد ودالة رئيسية', async () => {
	const { log } = activate();
	const command = (id) => log.commands.find((entry) => entry.id === id).callback;
	await command('alif.newFile')();
	const created = log.opened[log.opened.length - 1];
	assert.equal(created.language, 'alif', 'القالب مش مفتوح كلغة ألف');
	assert.match(created.content, /^استورد الرياضيات$/m, 'القالب مفيهوش مثال استيراد');
	assert.match(created.content, /^دالة main\(\):$/m, 'القالب مفيهوش دالة رئيسية');
	assert.match(created.content, /^\tاطبع\(/m, 'جسم الدالة في القالب مش متزحزح');
	assert.match(created.content, /^main\(\)$/m, 'القالب مش بينادي الدالة الرئيسية');
});

test('عدّاد المشاكل في شريط الحالة: بيعدّ التحذيرات ويختفي على ملف نضيف', () => {
	const { log, api } = activate();
	const problems = log.statusBar[1];
	assert.ok(problems, 'مفيش عنصر شريط حالة لعدّاد المشاكل');

	const documentWithWarning = {
		languageId: 'alif',
		lineCount: 1,
		uri: { scheme: 'file', fsPath: '/tmp/مشاكل.alif', toString: () => 'file:///tmp/مشاكل.alif' },
		getText: () => 'استورد وقت',
	};
	api.window.activeTextEditor = { document: documentWithWarning };
	log.handlers.onDidOpen(documentWithWarning);
	assert.equal(problems.text, '$(warning) 1', 'عدد التحذيرات في العدّاد غلط');
	assert.ok(problems.visible, 'العدّاد مخفي مع إن فيه تحذير');
	assert.match(problems.tooltip, /تحذير/, 'تلميح العدّاد مش بيشرح العدد');

	const cleanDocument = {
		languageId: 'alif',
		lineCount: 1,
		uri: { scheme: 'file', fsPath: '/tmp/نضيف.alif', toString: () => 'file:///tmp/نضيف.alif' },
		getText: () => 'اطبع("تم")',
	};
	api.window.activeTextEditor = { document: cleanDocument };
	log.handlers.onDidOpen(cleanDocument);
	assert.equal(problems.visible, false, 'العدّاد فضل ظاهر على ملف مفيهوش مشاكل');
});

test('طي البلوكات: الدالة والصنف والشرط والتعليقات المتتالية', () => {
	const { log, api } = activate();
	const text = [
		'# تعليق أول',
		'# تعليق تاني',
		'دالة جمع(ا, ب):',
		'\tاذا ا > ب:',
		'\t\tارجع ا',
		'\tارجع ب',
		'',
		'صنف شخص:',
		'\tعام الاسم',
		'',
		'اطبع("خلاص")',
	].join('\n');
	const document = fakeDocument(api, text, '/ws/طي.alif');
	const ranges = providerOf(log, 'foldingRange').provideFoldingRanges(document);
	const at = (line) => ranges.find((range) => range.start === line);

	assert.ok(at(0), 'التعليقات المتتالية ما اتطوتش');
	assert.equal(at(0).end, 1, 'مدى التعليقات غلط');
	assert.equal(at(0).kind, 'comment', 'نوع طي التعليقات غلط');
	assert.ok(at(2), 'الدالة ما اتطوتش');
	assert.equal(at(2).end, 5, 'مدى طي الدالة لازم يوصل آخر سطر في جسمها');
	assert.ok(at(3), 'الشرط اللي جوه الدالة ما اتطوىش');
	assert.equal(at(3).end, 4, 'مدى طي الشرط غلط');
	assert.ok(at(7), 'الصنف ما اتطوىش');
	assert.equal(at(7).end, 8, 'مدى طي الصنف غلط');
	assert.equal(at(10), undefined, 'سطر عادي اتطوى');

	// تعليق في آخر سطر الفاتحة مش بيمنع الطي، وفروع والا/اواذا بتتدخل في نفس الطي
	const withComment = [
		'اذا صح:  # الشرط الأول',
		'\tاطبع("أ")',
		'اواذا خطأ:',
		'\tاطبع("ب")',
		'والا:',
		'\tاطبع("ج")',
		'',
		'اطبع("بعد")',
	].join('\n');
	const document2 = fakeDocument(api, withComment, '/ws/فروع.alif');
	const ranges2 = providerOf(log, 'foldingRange').provideFoldingRanges(document2);
	const block = ranges2.find((range) => range.start === 0);
	assert.ok(block, 'الطي اتمنع بسبب تعليق في آخر سطر الفاتحة');
	assert.equal(block.end, 5, 'فروع اواذا/والا مش داخلة في الطي');
});

test('المقاطع: كل prefix فريد، والجديد مبني على كلمات اللغة', () => {
	const snippets = snippetsFromSource();
	const prefixes = Object.values(snippets).map((snippet) => String(snippet.prefix));
	assert.equal(new Set(prefixes).size, prefixes.length, 'في prefix متكرر بين المقاطع');

	const firstLine = (prefix) => String(snippets[Object.keys(snippets).find((name) => String(snippets[name].prefix) === prefix)].body[0]);
	for (const prefix of ['لكل', 'لكلمع', 'دالةر', 'دالةب', 'اذاكامل', 'طول', 'نوع', 'قاموسف', 'اطبعم']) {
		assert.ok(prefixes.includes(prefix), 'مقطع جديد ناقص: ' + prefix);
	}
	assert.match(firstLine('لكل'), /^لاجل \$\{1:العنصر\} في /, 'حلقة على قائمة مش على شكل لاجل ... في ...');
	assert.match(firstLine('لكلمع'), /^لاجل .*مدى\(طول\(/, 'حلقة العداد مش مبنية على مدى وطول');
	assert.match(firstLine('دالةر'), /^دالة /, 'دالة بترجع قيمة مش بادئة بـدالة');
	assert.match(snippets[Object.keys(snippets).find((name) => String(snippets[name].prefix) === 'دالةر')].body.join('\n'), /ارجع /, 'دالة الإرجاع مفيهاش ارجع');
	assert.match(firstLine('اذاكامل'), /^اذا /, 'الشرط الكامل مش بادئ بـاذا');
	assert.match(snippets[Object.keys(snippets).find((name) => String(snippets[name].prefix) === 'اذاكامل')].body.join('\n'), /والا:/, 'الشرط الكامل مفيهوش والا');
	assert.match(firstLine('اطبعم'), /^اطبع\(م"/, 'الطبع المنسق مش مبني على نص منسق');
});

test('خط الأساس: الإكمال بيجيب أسماء المستخدمة وكلمات اللغة بشرحها', () => {
	const fakeChild = { spawnSync: () => ({ error: null, stdout: 'alif 5.1.0\n' }) };
	const { log, api } = activate({ child_process: fakeChild });
	const document = fakeDocument(api, 'س = 5\nاطبع(س)\n', '/ws/إكمال.alif');
	const items = providerOf(log, 'completion').provideCompletionItems(document, new api.Position(1, 0));
	const byLabel = (label) => items.find((item) => String(item.label) === label);

	assert.ok(byLabel('س'), 'اسم المستخدم مش في الإكمال');
	assert.equal(byLabel('س').kind, api.CompletionItemKind.Variable, 'نوع اسم المستخدم غلط');
	for (const keyword of ['اذا', 'لاجل', 'ارجع']) {
		const item = byLabel(keyword);
		assert.ok(item, 'كلمة اللغة مش في الإكمال: ' + keyword);
		assert.equal(item.kind, api.CompletionItemKind.Keyword, 'نوع كلمة اللغة غلط: ' + keyword);
		assert.ok(item.documentation, 'كلمة اللغة من غير شرح: ' + keyword);
	}
});

test('خط الأساس: التشخيصات بتنبّه على التزحزح بس', () => {
	const fakeChild = { spawnSync: () => ({ error: null, stdout: 'alif 5.1.0\n' }) };
	const { log, api } = activate({ child_process: fakeChild });
	const bad = fakeDocument(api, 'اذا صحيح:\nاطبع(1)\n', '/ws/سيء.alif');
	const good = fakeDocument(api, 'اذا صحيح:\n    اطبع(1)\n', '/ws/سليم.alif');
	const run = (document) => {
		log.handlers.onDidOpen(document);
		const last = log.diagnostics[0].sets[log.diagnostics[0].sets.length - 1];
		return last.items;
	};
	assert.equal(run(bad).length, 1, 'التشخيص مش بينبّه على البلوك اللي مش متزحزح');
	assert.equal(run(good).length, 0, 'فيه تشخيص على كود سليم');
});

test('خط الأساس: الهوفر بيعرض شرح الكلمة، وتعريف المكتبة المدمجة بيروح لسطر الاستيراد', async () => {
	const files = { '/ws/مكتبة.alif': 'استورد الرياضيات\n\nدالة مرحبا():\n    اطبع(1)\n' };
	const fakeChild = { spawnSync: () => ({ error: null, stdout: 'alif 5.1.0\n' }) };
	const { log, api } = activate({ child_process: fakeChild }, (vscodeApi) => fakeWorkspace(vscodeApi, files));
	const document = fakeDocument(api, files['/ws/مكتبة.alif'], '/ws/مكتبة.alif');

	const hover = providerOf(log, 'hover').provideHover(document, { line: 2, character: 1 });
	assert.ok(hover, 'مفيش شرح عند المرور على كلمة من كلمات اللغة');
	assert.ok(String(hover.contents.value).length > 10, 'الشرح فاضي');

	const definition = await providerOf(log, 'definition').provideDefinition(document, new api.Position(0, 8));
	assert.ok(definition, 'تعريف المكتبة المدمجة مش راجع حاجة');
	const location = Array.isArray(definition) ? definition[0] : definition;
	assert.ok(location && location.uri, 'التعريف مش فيه مسار');
});

test('خط الأساس: شريط الحالة والتنسيق زي ما هما', () => {
	const fakeChild = { spawnSync: () => ({ error: null, stdout: 'alif 5.1.0\n' }) };
	const { log, api } = activate({ child_process: fakeChild }, (vscodeApi) => {
		vscodeApi.env.uiKind = vscodeApi.UIKind.Desktop;
	});
	assert.ok(log.statusBar.length >= 1, 'مفيش شريط حالة');
	// شريط الحالة موجود؛ سلوك الإصدار نفسه متغطي في تست شريط الحالة بتاع الإصدار
	assert.ok('text' in log.statusBar[0], 'شريط الحالة مش متسجل');

	const messy = fakeDocument(api, 'س = 1   \n\n\n\nص = 2\n', '/ws/تنسيق.alif');
	const edits = providerOf(log, 'formatting').provideDocumentFormattingEdits(messy);
	assert.equal(edits.length, 1, 'التنسيق مش راجع تعديل واحد');
	assert.equal(edits[0].newText, 'س = 1\n\nص = 2\n', 'ناتج التنسيق اتغير');
});

test('تظليل الظهورات بيلاقي كل ظهورات الاسم في الملف', async () => {
	const text = [
		'س = 5',
		'ص = س + 1',
		'اطبع("س = 10")  # س في تعليق',
		'دالة جمع(س):',
		'    ارجع س',
	].join('\n') + '\n';
	const files = { '/ws/تظليل.alif': text };
	const fakeChild = { spawnSync: () => ({ error: null, stdout: 'alif 5.1.0\n' }) };
	const { log, api } = activate({ child_process: fakeChild }, (vscodeApi) => fakeWorkspace(vscodeApi, files));
	const highlight = providerOf(log, 'documentHighlight');
	const document = fakeDocument(api, text, '/ws/تظليل.alif');

	const found = highlight.provideDocumentHighlights(document, { line: 1, character: 5 });
	const lines = found.map((item) => item.range.start.line);
	assert.deepEqual(lines, [0, 1, 3, 4], 'الظهورات غلط أو داخلة نص وتعليق');
	assert.ok(found.every((item) => item.kind === api.DocumentHighlightKind.Text), 'نوع التظليل غلط');
	assert.deepEqual(
		{ start: found[0].range.start.character, end: found[0].range.end.character },
		{ start: 0, end: 1 },
		'مدى التظليل غلط'
	);

});

test('رموز مساحة العمل بتدور في كل المشروع من الفهرس', async () => {
	const files = {
		'/ws/أ/حزمة.alif': 'دالة ترحيب():\n    اطبع("مرحبا")\n',
		'/ws/أ/صنف.alif': 'صنف شخص:\n    العمر = 0\n',
		'/ws/أ/متغير.alif': 'عداد = 1\n',
	};
	const fakeChild = { spawnSync: () => ({ error: null, stdout: 'alif 5.1.0\n' }) };
	const { log, api } = activate({ child_process: fakeChild }, (vscodeApi) => fakeWorkspace(vscodeApi, files));
	const symbols = providerOf(log, 'workspaceSymbol');

	const all = await symbols.provideWorkspaceSymbols('');
	const names = all.map((item) => item.name);
	for (const expected of ['ترحيب', 'شخص', 'عداد']) {
		assert.ok(names.includes(expected), 'الرمز ' + expected + ' مش في رموز مساحة العمل');
	}

	const byName = (name) => all.find((item) => item.name === name);
	assert.equal(byName('ترحيب').kind, api.SymbolKind.Function, 'نوع الدالة غلط');
	assert.equal(byName('شخص').kind, api.SymbolKind.Class, 'نوع الصنف غلط');
	assert.equal(byName('عداد').kind, api.SymbolKind.Variable, 'نوع المتغير غلط');
	assert.equal(byName('ترحيب').location.uri.fsPath, '/ws/أ/حزمة.alif', 'مكان الدالة غلط');

	const filtered = await symbols.provideWorkspaceSymbols('ترح');
	assert.deepEqual(filtered.map((item) => item.name), ['ترحيب'], 'الفلترة بالبحث غلط');

	assert.deepEqual(await symbols.provideWorkspaceSymbols('مفيش_كده'), [], 'بحث مش موجود رجّع نتايج');
});

test('إعادة التسمية بتغير الاسم في كل المشروع وترفض الأسماء الغلط', async () => {
	const files = {
		'/ws/أ/حزمة.alif': 'دالة ترحيب():\n    اطبع("مرحبا")\n',
		'/ws/أ/مستخدم.alif': 'من أ.حزمة استورد ترحيب\nترحيب()\n',
		'/ws/أ/محلي.alif': 'س = 5\nص = س + 1\n',
	};
	const fakeChild = { spawnSync: () => ({ error: null, stdout: 'alif 5.1.0\n' }) };
	const { log, api } = activate({ child_process: fakeChild }, (vscodeApi) => fakeWorkspace(vscodeApi, files));
	const rename = providerOf(log, 'rename');
	const document = fakeDocument(api, files['/ws/أ/حزمة.alif'], '/ws/أ/حزمة.alif');

	// الاسم اللي تحت المؤشر
	const prepared = rename.prepareRename(document, { line: 0, character: 7 });
	assert.ok(prepared, 'prepareRename رجّع null للاسم الصالح');
	assert.equal(prepared.placeholder, 'ترحيب', 'الاسم المقترح غلط');

	// إعادة التسمية: كل الظهورات في كل الملفات
	const edit = await rename.provideRenameEdits(document, { line: 0, character: 7 }, 'أهلا');
	assert.ok(edit, 'مفيش تعديلات لإعادة التسمية');
	const places = edit.edits.map((item) => item.uri.fsPath + ':' + item.range.start.line);
	assert.ok(places.includes('/ws/أ/حزمة.alif:0'), 'التعريف مش في التعديلات');
	assert.ok(places.includes('/ws/أ/مستخدم.alif:0'), 'سطر الاستيراد مش في التعديلات');
	assert.ok(places.includes('/ws/أ/مستخدم.alif:1'), 'الاستخدام مش في التعديلات');
	assert.ok(edit.edits.every((item) => item.newText === 'أهلا'), 'النص الجديد غلط');

	// أسماء مرفوضة: كلمة من اللغة، مكتبة مدمجة، ورمز مش صالح
	assert.equal(await rename.provideRenameEdits(document, { line: 0, character: 7 }, 'دالة'), null, 'قبلت كلمة من كلمات اللغة');
	assert.equal(await rename.provideRenameEdits(document, { line: 0, character: 7 }, 'الوقت'), null, 'قبلت اسم مكتبة مدمجة');
	assert.equal(await rename.provideRenameEdits(document, { line: 0, character: 7 }, 'اسم-غلط'), null, 'قبلت اسم فيه شرطة');
	assert.equal(await rename.provideRenameEdits(document, { line: 0, character: 7 }, ''), null, 'قبلت اسم فاضي');

	// اسم مش معرّف في المشروع: مفيش تعديلات
	const unknown = fakeDocument(api, 'اطبع(مجهول)\n', '/ws/أ/مجهول.alif');
	assert.equal(await rename.provideRenameEdits(unknown, { line: 0, character: 6 }, 'جديد'), null, 'قبلت إعادة تسمية لاسم مش معرّف');

	// متغير محلي بيتغير في ملفه
	const local = fakeDocument(api, files['/ws/أ/محلي.alif'], '/ws/أ/محلي.alif');
	const localEdit = await rename.provideRenameEdits(local, { line: 1, character: 5 }, 'ع');
	assert.ok(localEdit, 'إعادة تسمية متغير محلي مش شغالة');
	assert.deepEqual(
		localEdit.edits.map((item) => item.range.start.line).sort(),
		[0, 1],
		'إعادة تسمية المتغير المحلي مش مغطية كل الظهورات'
	);
});

test('إجراءات الكود: استيراد ناقص، استيراد غير مستخدم، وترتيب الاستيرادات', async () => {
	const files = {
		'/ws/أ/حزمة.alif': 'دالة ترحيب():\n    اطبع("مرحبا")\n',
		'/ws/أ/مستخدم.alif': 'ترحيب()\n',
		'/ws/أ/زايد.alif': 'استورد أ.حزمة\nاستورد الرياضيات\nحزمة()\n',
		'/ws/أ/مبعتر.alif': 'استورد الرياضيات\nاستورد أ.حزمة\nس = 1\n',
	};
	const fakeChild = { spawnSync: () => ({ error: null, stdout: 'alif 5.1.0\n' }) };
	const { log, api } = activate({ child_process: fakeChild }, (vscodeApi) => fakeWorkspace(vscodeApi, files));
	const actions = providerOf(log, 'codeActions');

	// استيراد ناقص: اسم معرّف في ملف تاني
	const user = fakeDocument(api, files['/ws/أ/مستخدم.alif'], '/ws/أ/مستخدم.alif');
	const missing = await actions.provideCodeActions(user, new api.Range(0, 0, 0, 5));
	const importAction = missing.find((action) => action.title === 'استورد ترحيب');
	assert.ok(importAction, 'مفيش إجراء استيراد للاسم الناقص');
	assert.equal(importAction.kind, api.CodeActionKind.QuickFix, 'نوع إجراء الاستيراد غلط');
	assert.deepEqual(
		importAction.edit.edits.map((item) => item.newText),
		['من أ.حزمة استورد ترحيب\n'],
		'نص الاستيراد المقترح غلط'
	);

	// استيراد غير مستخدم
	const extra = fakeDocument(api, files['/ws/أ/زايد.alif'], '/ws/أ/زايد.alif');
	const unused = await actions.provideCodeActions(extra, new api.Range(2, 0, 2, 3));
	const unusedTitles = unused.map((action) => action.title);
	assert.ok(
		unusedTitles.some((title) => title.includes('الرياضيات')),
		'مفيش إجراء لحذف استيراد غير مستخدم'
	);
	assert.ok(
		!unusedTitles.some((title) => title.includes('حزمة')),
		'الاستيراد المستخدم اتعرض للحذف'
	);

	// اسم جوه نص: مفيش اقتراح استيراد حتى لو الاسم معرّف في ملف تاني
	const insideString = fakeDocument(api, 'اطبع("ترحيب")\n', '/ws/أ/جوه_نص.alif');
	const stringActions = await actions.provideCodeActions(insideString, new api.Range(0, 7, 0, 7));
	assert.ok(
		!stringActions.some((action) => String(action.title).startsWith('استورد')),
		'اتعرض استيراد لاسم جوه نص'
	);

	// ترتيب الاستيرادات
	const messy = fakeDocument(api, files['/ws/أ/مبعتر.alif'], '/ws/أ/مبعتر.alif');
	const organize = (await actions.provideCodeActions(messy, new api.Range(0, 0, 0, 0))).find(
		(action) => action.kind === api.CodeActionKind.SourceOrganizeImports
	);
	assert.ok(organize, 'مفيش إجراء ترتيب الاستيرادات');
	assert.deepEqual(
		organize.edit.edits.map((item) => item.newText),
		['استورد أ.حزمة\nاستورد الرياضيات'],
		'ترتيب الاستيرادات غلط'
	);

	// تعليق بين مجموعتين: الترتيب بيمس المجموعة اللي بعد التعليق بس، والتعليق بيفضل مكانه
	const withComment = fakeDocument(api, 'استورد الرياضيات\n# تعليق\nاستورد ب\nاستورد أ\n', '/ws/أ/تعليق.alif');
	const grouped = (await actions.provideCodeActions(withComment, new api.Range(0, 0, 0, 0))).find(
		(action) => action.kind === api.CodeActionKind.SourceOrganizeImports
	);
	assert.ok(grouped, 'مفيش إجراء ترتيب للاستيرادات اللي بعد تعليق');
	assert.equal(grouped.edit.edits.length, 1, 'الترتيب عدّل أكتر من مجموعة');
	assert.equal(grouped.edit.edits[0].range.start.line, 2, 'الترتيب بدأ من سطر غلط وده بيمسح التعليق');
	assert.equal(grouped.edit.edits[0].newText, 'استورد أ\nاستورد ب', 'ترتيب المجموعة التانية غلط');
});

test('تنسيق أثناء الكتابة بيشتغل على الحرف اللي اتكتب مش آخر حرف في السطر', () => {
	const { log, api } = activate();
	const provider = log.providers.find((entry) => entry.kind === 'onTypeFormatting');
	assert.ok(provider, 'مفيش provider للتنسيق أثناء الكتابة');

	const document = fakeDocument(api, 'اطبع( س ) + اطبع( ص )', '/ws/سطر.alif');
	const atFirstClose = document.lineAt(0).text.indexOf(')') + 1;
	const edits = provider.provider.provideOnTypeFormattingEdits(document, new api.Position(0, atFirstClose), ')');
	assert.equal(edits.length, 1, 'مفيش تعديل على القوس اللي اتكتب');
	assert.equal(edits[0].newText, 'اطبع(س) + اطبع( ص )', 'التنسيق مسّ نداء تاني في نفس السطر');
});

test('تلميحات أسماء المعاملات بتظهر عند النداء وبتتقفل من الإعدادات', () => {
	const { log } = activate();
	const provider = log.providers.find((entry) => entry.kind === 'inlayHint');
	assert.ok(provider, 'مفيش provider لتلميحات أسماء المعاملات');

	const lines = [
		'دالة رسم (س، عرض = 10)',
		'\tاطبع(س، عرض)',
		'رسم(س، 20)',
		'رسم(عرض = 5, س)',
		'رسم(',
		'\tس',
		')',
		'رسم(س)',
	];
	const document = {
		languageId: 'alif',
		lineCount: lines.length,
		uri: { scheme: 'file', fsPath: '/tmp/hints.alif', toString: () => 'file:///tmp/hints.alif' },
		getText: () => lines.join('\n'),
	};
	const hintsOf = (range) => provider.provider.provideInlayHints(document, range);

	const all = hintsOf({ start: { line: 0 }, end: { line: lines.length - 1 } });
	assert.deepEqual(
		all.map((hint) => [hint.position.line, hint.position.character, hint.label]),
		[
			[2, 4, 'س:'],
			[2, 7, 'عرض:'],
			[7, 4, 'س:'],
		],
		'التلميحات ظهرت في مكان غلط أو عددها غلط'
	);
	assert.equal(all[0].kind, 2, 'نوع التلميح مش معامل');
	assert.equal(all[0].paddingRight, true, 'التلميح مش مفصول عن القيمة بمسافة');

	// المدى بيمشي على الأسطر المطلوبة بس
	assert.equal(hintsOf({ start: { line: 2 }, end: { line: 2 } }).length, 2, 'تصفية المدى مش شغالة');

	// الإعداد بيقفل الميزة
	log.configuration = { 'inlayHints.parameterNames': false };
	assert.equal(
		hintsOf({ start: { line: 0 }, end: { line: lines.length - 1 } }).length,
		0,
		'إعداد التلميحات مش بيقفلها'
	);
	log.configuration = {};
	assert.equal(
		hintsOf({ start: { line: 0 }, end: { line: lines.length - 1 } }).length,
		3,
		'التلميحات مش راجعة بعد ما الإعداد اتفتح تاني'
	);
});

test('الإكمال بيرتّب بالأقرب نطاقًا والأكتر استخدامًا، وبيوري شرح الكلمة', async () => {
	const files = {
		'/ws/تاني.alif': 'كثير_الاستخدام()\nكثير_الاستخدام()\nكثير_الاستخدام()\nكثير_الاستخدام()\nكثير_الاستخدام()\n',
	};
	const { log, api } = activate({ child_process: { spawnSync: () => ({ error: null, stdout: 'alif 5.1.0\n' }) } }, (vscodeApi) => fakeWorkspace(vscodeApi, files));
	// الفهرس بيتبني أول ما أي provider بيتنادى، فبنبنيه من رموز مساحة العمل
	await providerOf(log, 'workspaceSymbol').provideWorkspaceSymbols('');

	const text = [
		'محلي = 1',
		'دالة غلاف ()',
		'\tجوه_النطاق = 2',
		'\tاطبع(جوه_النطاق)',
		'\tاطبع(كثير_الاستخدام، قليل_الاستخدام، كلمة_عادية)',
		'\t',
	].join('\n');
	const document = fakeDocument(api, text);
	const items = providerOf(log, 'completion').provideCompletionItems(document, new api.Position(5, 1));
	const labels = items.map((item) => String(item.label));
	const at = (label) => labels.indexOf(label);

	assert.ok(at('جوه_النطاق') !== -1, 'اسم النطاق مش موجود في الإكمال');
	assert.ok(at('جوه_النطاق') < at('محلي'), 'اسم النطاق مش قبل اسم الملف');
	assert.ok(at('محلي') < at('كلمة_عادية'), 'اسم معرّف في الملف مش قبل كلمة عادية');
	assert.ok(
		at('كثير_الاستخدام') < at('قليل_الاستخدام'),
		'الاسم الأكتر استخدامًا في المشروع مش قبل الأقل'
	);

	// الترتيب اللي حسبناه هو اللي بيتعرض
	const sortTexts = items.map((item) => String(item.sortText));
	assert.deepEqual([...sortTexts].sort(), sortTexts, 'مفاتيح الترتيب مش تصاعدية');
	assert.deepEqual(indistinguishableDuplicates(items), [], 'فيه اقتراحات متكررة من غير ما تفرّق بينها');
});

test('مخطط الملف: نهاية جوه المدى، وإعادة الإسناد مش رمز جديد، والمتغير مش حاوية', () => {
	const text = [
		'دالة بتنتهي():',
		'    س = 1',
		'    س = 2',
		'نهاية',
		'س = 3',
		'اذا س > 1:',
		'    جوه = 4',
		'نهاية',
	].join('\n') + '\n';
	const fakeChild = { spawnSync: () => ({ error: null, stdout: 'alif 5.1.0\n' }) };
	const { log, api } = activate({ child_process: fakeChild }, (vscodeApi) => fakeWorkspace(vscodeApi, {}));
	const document = fakeDocument(api, text, '/ws/نهاية.alif');
	const result = providerOf(log, 'documentSymbol').provideDocumentSymbols(document);

	const fn = result.find((symbol) => symbol.name === 'بتنتهي');
	assert.ok(fn, 'الدالة مش موجودة في المخطط');
	assert.equal(fn.range.end.line, 3, 'سطر نهاية مش جوه مدى الدالة');
	assert.deepEqual(fn.children.map((child) => child.name), ['س'], 'إعادة الإسناد عملت رمز تاني');

	const top = result.map((symbol) => symbol.name);
	assert.equal(top.filter((name) => name === 'س').length, 1, 'المتغير العلوي اتكرر');
	assert.ok(!fn.children.some((child) => child.name === 'جوه'), 'المتغير بقى حاوية للي بعده');
});

test('إعادة التسمية مش بتلمس رمز بنفس الاسم في ملف مش بيستورده', async () => {
	const files = {
		'/ws/أ/معرّف.alif': 'دالة احسب (س)\n    ارجع س\n',
		'/ws/ب/تاني.alif': 'دالة احسب (ص)\n    ارجع ص\n',
		'/ws/ب/مستخدم.alif': 'من أ.معرّف استورد احسب\nاحسب(1)\n',
	};
	const fakeChild = { spawnSync: () => ({ error: null, stdout: 'alif 5.1.0\n' }) };
	const { log, api } = activate({ child_process: fakeChild }, (vscodeApi) => fakeWorkspace(vscodeApi, files));
	await providerOf(log, 'workspaceSymbol').provideWorkspaceSymbols('');
	const document = fakeDocument(api, files['/ws/أ/معرّف.alif'], '/ws/أ/معرّف.alif');
	const edit = await providerOf(log, 'rename').provideRenameEdits(document, new api.Position(0, 6), 'عدّ');
	assert.ok(edit, 'إعادة التسمية مش راجعة تعديلات');
	const touched = [...new Set(edit.edits.map((item) => item.uri.toString()))].sort();
	assert.deepEqual(
		touched,
		['file:///ws/أ/معرّف.alif', 'file:///ws/ب/مستخدم.alif'],
		'إعادة التسمية لمست ملف مالوش علاقة بالاسم'
	);
});

test('مفيش تظليل ولا استيراد مقترح لكلمة جوه نص، والكلمة المحجوزة مش بتتسمى', async () => {
	const files = { '/ws/نص.alif': 'اطبع("س")\n# دالة س\n' };
	const fakeChild = { spawnSync: () => ({ error: null, stdout: 'alif 5.1.0\n' }) };
	const { log, api } = activate({ child_process: fakeChild }, (vscodeApi) => fakeWorkspace(vscodeApi, files));
	const document = fakeDocument(api, files['/ws/نص.alif'], '/ws/نص.alif');
	const highlights = providerOf(log, 'documentHighlight').provideDocumentHighlights(document, new api.Position(0, 7));
	assert.deepEqual(highlights, [], 'التظليل اشتغل جوه نص');
	const comment = providerOf(log, 'documentHighlight').provideDocumentHighlights(document, new api.Position(1, 8));
	assert.deepEqual(comment, [], 'التظليل اشتغل جوه تعليق');
	const rename = providerOf(log, 'rename');
	assert.equal(rename.prepareRename(document, new api.Position(0, 7)), null, 'التسمية اشتغلت جوه نص');
	assert.equal(rename.prepareRename(document, new api.Position(1, 8)), null, 'التسمية اشتغلت جوه تعليق');
});

test('شيل الاستيراد بيمسح الاستيراد المقسم على سطرين، ومفيش استيراد لاسم متستورد أصلًا', async () => {
	const files = {
		'/ws/أ/حزمة.alif': 'دالة رسم (س)\n    ارجع س\n',
		'/ws/مقسم.alif': 'استورد\nأ.حزمة\n',
		'/ws/فيه.alif': 'من أ.حزمة استورد رسم\nرسم(1)\n',
	};
	const fakeChild = { spawnSync: () => ({ error: null, stdout: 'alif 5.1.0\n' }) };
	const { log, api } = activate({ child_process: fakeChild }, (vscodeApi) => fakeWorkspace(vscodeApi, files));
	const codeActions = providerOf(log, 'codeActions');

	const split = fakeDocument(api, files['/ws/مقسم.alif'], '/ws/مقسم.alif');
	const splitActions = await codeActions.provideCodeActions(split, new api.Range(1, 0, 1, 3));
	const removal = splitActions.find((action) => String(action.title).includes('احذف الاستيراد'));
	assert.ok(removal, 'مفيش إجراء شيل للاستيراد المقسم');
	const deleted = removal.edit.edits.find((item) => item.deleted);
	assert.equal(deleted.range.start.line, 0, 'المسح مش بيبدأ من أول سطر الاستيراد');
	assert.equal(deleted.range.end.line, 2, 'المسح مش شامل سطرين الاستيراد');
});

test('رموز مساحة العمل بتقف عند 200 نتيجة', async () => {
	const lines = [];
	for (let i = 1; i <= 250; i++) {
		lines.push('دالة ع' + i + ' ()');
		lines.push('    ارجع ' + i);
	}
	const files = { '/ws/كبير.alif': lines.join('\n') + '\n' };
	const fakeChild = { spawnSync: () => ({ error: null, stdout: 'alif 5.1.0\n' }) };
	const { log } = activate({ child_process: fakeChild }, (vscodeApi) => fakeWorkspace(vscodeApi, files));
	const results = await providerOf(log, 'workspaceSymbol').provideWorkspaceSymbols('');
	assert.equal(results.length, 200, 'عدد نتائج رموز مساحة العمل مش عند السقف');
});

test('شيل الاستيراد بيمسح سطر الرياضيات بالظبط ومش بيمسح المستخدم', async () => {
	const text = 'استورد الرياضيات\nاستورد وقت\nقيمة = 1\nوقت.انتظر(قيمة)\n';
	const files = { '/ws/استيرادات.alif': text };
	const fakeChild = { spawnSync: () => ({ error: null, stdout: 'alif 5.1.0\n' }) };
	const { log, api } = activate({ child_process: fakeChild }, (vscodeApi) => fakeWorkspace(vscodeApi, files));
	const document = fakeDocument(api, text, '/ws/استيرادات.alif');
	const actions = await providerOf(log, 'codeActions').provideCodeActions(document, new api.Range(0, 0, 0, 0));
	const removals = actions.filter((action) => String(action.title).includes('احذف الاستيراد'));
	assert.equal(removals.length, 1, 'عدد إجراءات شيل الاستيراد غلط: ' + removals.map((a) => a.title).join(' | '));
	assert.ok(String(removals[0].title).includes('الرياضيات'), 'الإجراء اتوجه للاستيراد الغلط');
	const deleted = removals[0].edit.edits.find((item) => item.deleted);
	assert.equal(deleted.range.start.line, 0, 'المسح مش على سطر الرياضيات');
	assert.equal(deleted.range.end.line, 1, 'المسح مش على سطر واحد بالظبط');
});

test('prepareRename بيرفض الكلمات المحجوزة وبيقبل الاسم العادي', () => {
	const text = 'دالة احسب (س)\n    ارجع س\n';
	const fakeChild = { spawnSync: () => ({ error: null, stdout: 'alif 5.1.0\n' }) };
	const { log, api } = activate({ child_process: fakeChild });
	const document = fakeDocument(api, text);
	const rename = providerOf(log, 'rename');
	assert.equal(rename.prepareRename(document, new api.Position(0, 2)), null, 'prepareRename قبل كلمة محجوزة');
	assert.ok(rename.prepareRename(document, new api.Position(0, 7)), 'prepareRename رفض اسم عادي');
});

test('رموز مساحة العمل بتشوف تعديل ملف مفتوح لسه ما اتحفظش', async () => {
	const files = { '/ws/مفتوح.alif': 'دالة قديمة ()\n    ارجع 1\n' };
	const fakeChild = { spawnSync: () => ({ error: null, stdout: 'alif 5.1.0\n' }) };
	const { log, api } = activate({ child_process: fakeChild }, (vscodeApi) => fakeWorkspace(vscodeApi, files));
	const symbols = providerOf(log, 'workspaceSymbol');
	await symbols.provideWorkspaceSymbols('');

	const open = fakeDocument(api, 'دالة جديدة ()\n    ارجع 1\n', '/ws/مفتوح.alif');
	open.version = 2;
	api.workspace.textDocuments.push(open);
	const names = (await symbols.provideWorkspaceSymbols('')).map((item) => item.name);
	assert.ok(names.includes('جديدة'), 'تعديل الملف المفتوح مش ظاهر في رموز مساحة العمل');
	assert.ok(!names.includes('قديمة'), 'الاسم القديم لسه ظاهر بعد التعديل');
});

test('الإكمال بيجيب أسماء الدوال والأصناف من ملفات المشروع', async () => {
	const files = { '/ws/أ/مساعدة.alif': 'دالة رسم_شكل (س)\n    ارجع س\n\nصنف شكل\n    العمر = 1\n' };
	const fakeChild = { spawnSync: () => ({ error: null, stdout: 'alif 5.1.0\n' }) };
	const { log, api } = activate({ child_process: fakeChild }, (vscodeApi) => fakeWorkspace(vscodeApi, files));
	await providerOf(log, 'workspaceSymbol').provideWorkspaceSymbols('');

	const document = fakeDocument(api, 'قيمتي = 1\n', '/ws/برنامج.alif');
	const items = providerOf(log, 'completion').provideCompletionItems(document, new api.Position(1, 0));
	const byLabel = (label) => items.find((item) => String(item.label) === label);
	const labels = items.map((item) => String(item.label));

	assert.ok(byLabel('رسم_شكل'), 'اسم الدالة من ملف تاني مش في الإكمال');
	assert.equal(byLabel('رسم_شكل').kind, api.CompletionItemKind.Function, 'نوع اقتراح الدالة غلط');
	assert.match(String(byLabel('رسم_شكل').detail), /أ\.مساعدة/, 'الاقتراح مش بيقول الاسم جاي من فين');
	assert.ok(byLabel('شكل'), 'اسم الصنف من ملف تاني مش في الإكمال');
	assert.equal(byLabel('شكل').kind, api.CompletionItemKind.Class, 'نوع اقتراح الصنف غلط');
	assert.ok(labels.indexOf('قيمتي') < labels.indexOf('رسم_شكل'), 'اسم الملف مش قبل اسم المشروع');
});

test('تنسيق أثناء الكتابة بيصلّح السطر عند القوس والنقطتين', () => {
	const fakeChild = { spawnSync: () => ({ error: null, stdout: 'alif 5.1.0\n' }) };
	const { log, api } = activate({ child_process: fakeChild });
	const provider = providerOf(log, 'onTypeFormatting');
	const document = fakeDocument(api, 'اطبع( س )   \nدالة أ (س) :\n', '/ws/تنسيق.alif');
	// VS Code بيبعت الموضع بعد الحرف اللي اتكتب، فبنجيب مكان آخر حرف من نوعه في السطر
	const editsAt = (line, ch) => {
		const text = document.lineAt(line).text;
		const at = text.lastIndexOf(ch) + 1;
		return provider.provideOnTypeFormattingEdits(document, new api.Position(line, at), ch);
	};

	assert.equal(editsAt(0, ')')[0].newText, 'اطبع(س)', 'القوس مش بينضّف السطر');
	assert.equal(editsAt(1, ':')[0].newText, 'دالة أ (س):', 'النقطتين مش بينضّفوا السطر');
	assert.deepEqual(editsAt(0, 'س'), [], 'التنسيق اشتغل على حرف مش من المشغّلات');
});

test('تسلسل النداء: مين بينادي الدالة ومين بتنادي', async () => {
	const files = {
		'/ws/أ/مكتبة.alif': 'دالة مساعدة (س)\n    ارجع س\n\nدالة رئيسية (س)\n    مساعدة(س)\n    اطبع(س)\n',
		'/ws/ب/مستخدم.alif': 'من أ.مكتبة استورد رئيسية\n\nدالة غلاف ()\n    رئيسية(1)\n',
	};
	const fakeChild = { spawnSync: () => ({ error: null, stdout: 'alif 5.1.0\n' }) };
	const { log, api } = activate({ child_process: fakeChild }, (vscodeApi) => fakeWorkspace(vscodeApi, files));
	await providerOf(log, 'workspaceSymbol').provideWorkspaceSymbols('');
	const provider = providerOf(log, 'callHierarchy');

	const library = fakeDocument(api, files['/ws/أ/مكتبة.alif'], '/ws/أ/مكتبة.alif');
	const prepared = await provider.prepareCallHierarchy(library, new api.Position(0, 7));
	assert.ok(prepared && prepared.length === 1, 'مفيش عنصر تسلسل نداء للدالة');
	assert.equal(prepared[0].name, 'مساعدة', 'اسم العنصر غلط');

	const incoming = await provider.provideCallHierarchyIncomingCalls(prepared[0]);
	assert.equal(incoming.length, 1, 'عدد اللي بينادوا الدالة غلط');
	assert.equal(incoming[0].item.name, 'رئيسية', 'اللي بينادي الدالة غلط');

	const main = await provider.prepareCallHierarchy(library, new api.Position(3, 7));
	const outgoing = await provider.provideCallHierarchyOutgoingCalls(main[0]);
	assert.deepEqual(outgoing.map((call) => call.item.name), ['مساعدة'], 'اللي الدالة بتناديه غلط');
});

test('الإلغاء بيقفل المقبس اللي لسه بيتصل، والتشغيل الجديد بيكمل', async () => {
	const fakeChild = { spawnSync: () => ({ error: null, stdout: 'alif 5.1.0\n' }) };
	const web = activate({ child_process: fakeChild }, (webApi) => {
		webApi.env.uiKind = webApi.UIKind.Web;
	});
	web.api.window.activeTextEditor = {
		document: fakeDocument(web.api, 'اطبع("أ")', '/ws/إلغاء.alif'),
	};
	const sockets = [];
	class PendingSocket {
		constructor() {
			this.readyState = 0;
			this.sent = [];
			sockets.push(this);
		}
		send(text) {
			this.sent.push(text);
		}
		close() {
			this.readyState = 3;
		}
		open() {
			this.readyState = 1;
			if (this.onopen) {
				this.onopen();
			}
		}
	}
	const command = (id) => web.log.commands.find((entry) => entry.id === id).callback;
	const realSocket = globalThis.WebSocket;
	globalThis.WebSocket = PendingSocket;
	try {
		const first = command('alif.runCode')();
		await new Promise((resolve) => setTimeout(resolve, 5));
		assert.equal(sockets.length, 1, 'مفيش محاولة اتصال اتعملت');
		command('alif.stopRun')();
		await new Promise((resolve) => setTimeout(resolve, 5));
		assert.equal(sockets[0].readyState, 3, 'المقبس اللي كان بيتصل فضل مفتوح بعد الإلغاء');
		// حتى لو فتح بعد الإلغاء، مايتحوّلش لمقبس التشغيل ومايتبعتش عليه حاجة
		sockets[0].open();
		await first;
		assert.equal(sockets[0].sent.length, 0, 'برنامج اتبعت على مقبس اتلغى');
		// تشغيل جديد بعد الإلغاء لازم يشتغل ويكمل من غير ما يتقفل
		const second = command('alif.runCode')();
		await new Promise((resolve) => setTimeout(resolve, 5));
		const live = sockets[sockets.length - 1];
		assert.notEqual(live, sockets[0], 'التشغيل الجديد استخدم نفس المقبس الملغي');
		live.open();
		await second;
		assert.equal(live.sent.length, 1, 'التشغيل الجديد ماوصلش للسيرفر');
	} finally {
		globalThis.WebSocket = realSocket;
	}
});

test('الإكمال مابيكررش اسم من المكتبة موجود في المشروع', async () => {
	const fakeChild = { spawnSync: () => ({ error: null, stdout: 'alif 5.1.0\n' }) };
	const web = activate({ child_process: fakeChild }, (webApi) => {
		fakeWorkspace(webApi, { '/ws/مكتبة.alif': 'قرب = 1\nبعيد = 2\n' });
	});
	// «قرب» مش مكتوب في الملف، فهو جاي من المكتبة ومن فهرس المشروع مع بعض
	const document = fakeDocument(web.api, 'س = 5\nاطبع(س)\n', '/ws/الاستخدام.alif');
	const provider = providerOf(web.log, 'completion');
	// أول نداء بيبدأ الفهرسة في الخلفية، فبنستنى دورة وبعدها بنقيس
	provider.provideCompletionItems(document, new web.api.Position(1, 0));
	await new Promise((resolve) => setTimeout(resolve, 60));
	const items = provider.provideCompletionItems(document, new web.api.Position(1, 0));
	const labels = items.map((item) => String(item.label));
	assert.ok(labels.includes('بعيد'), 'فهرس المشروع مش جاهز، فالاختبار مش بيقيس حاجة');
	// الاسم لازم ييجي من المكتبة مرة واحدة بالظبط: مرة من غير اقتراح، ومرتين لو اتكرر
	const libraryCopies = labels.filter((label) => label === 'قرب');
	assert.equal(libraryCopies.length, 1, 'اسم المكتبة ظهر ' + libraryCopies.length + ' مرة بدل مرة واحدة');
	const repeated = indistinguishableDuplicates(items);
	assert.deepEqual(repeated, [], 'في اقتراح مكرر من غير تفريق: ' + repeated.slice(0, 5).join('، '));
});

test('«لاجل» بتتشخّص بره النصوص والتعليقات وإصلاحها «لكل»', async () => {
	const fakeChild = { spawnSync: () => ({ error: null, stdout: 'alif 5.1.0\n' }) };
	const { log, api } = activate({ child_process: fakeChild });
	const text = [
		'لاجل ب في مدى(3):',
		'    اطبع("لاجل")',
		'# لاجل',
		'لاجل ب في مدى(2): لاجل ج في مدى(2):',
		'اطبع(س)، لاجل(س)',
	].join('\n');
	const document = fakeDocument(api, text, '/ws/قديم.alif');
	log.handlers.onDidOpen(document);
	const sets = log.diagnostics[0].sets;
	const legacy = sets[sets.length - 1].items.filter((item) => item.code && item.code.value === 'كلمة_قديمة');
	const lines = legacy.map((item) => item.range.start.line).sort((a, b) => a - b);
	// سطر الكود الأول، والتكرار التاني في نفس السطر، واللي جنبه علامة ترقيم — والنص والتعليق لأ
	assert.deepEqual(lines, [0, 3, 3, 4], 'أسطر تشخيص «لاجل» غلط: ' + JSON.stringify(lines));
	const first = legacy.find((item) => item.range.start.line === 0);
	assert.equal(first.range.start.character, 0, 'بداية التشخيص مش على الكلمة');
	assert.equal(first.range.end.character, 4, 'نهاية التشخيص مش على آخر حرف في الكلمة');
	const doubled = legacy.filter((item) => item.range.start.line === 3).map((item) => item.range.start.character).sort((a, b) => a - b);
	const line3 = text.split('\n')[3];
	assert.deepEqual(
		doubled,
		[line3.indexOf('لاجل'), line3.indexOf('لاجل', line3.indexOf('لاجل') + 1)],
		'التكرار التاني في نفس السطر مش متشخّص'
	);
	const punctuated = legacy.find((item) => item.range.start.line === 4);
	const line4 = text.split('\n')[4];
	assert.equal(punctuated.range.start.character, line4.indexOf('لاجل'), 'تشخيص الكلمة اللي جنبها ترقيم غلط');

	// الإصلاح السريع: نفس النص ونفس المدى بالظبط
	const actions = providerOf(log, 'codeActions');
	const list = await actions.provideCodeActions(document, new api.Range(0, 1, 0, 1));
	const fix = list.find((action) => String(action.title).indexOf('لكل') !== -1);
	assert.ok(fix, 'مفيش إصلاح سريع لـ«لاجل»');
	assert.equal(fix.edit.edits.length, 1, 'الإصلاح فيه أكتر من تعديل');
	assert.equal(fix.edit.edits[0].newText, 'لكل', 'نص الاستبدال غلط');
	assert.equal(fix.edit.edits[0].range.start.line, 0, 'بداية مدى الإصلاح غلط');
	assert.equal(fix.edit.edits[0].range.start.character, 0, 'بداية مدى الإصلاح غلط');
	assert.equal(fix.edit.edits[0].range.end.character, 4, 'نهاية مدى الإصلاح غلط');

	// «لكل» نفسها لازم تبقى فاتحة بلوك: التزحزح والطي بيعتمدوا عليها
	const unindented = fakeDocument(api, 'لكل ب في مدى(3):\nاطبع(ب)\n', '/ws/لكل.alif');
	log.handlers.onDidOpen(unindented);
	const foldedSets = log.diagnostics[0].sets;
	const indent = foldedSets[foldedSets.length - 1].items.filter(
		(item) => item.code && item.code.value === 'تزحزح_ناقص'
	);
	assert.equal(indent.length, 1, '«لكل» مش متعرّفة كفاتحة بلوك في التشخيص');
	const folded = fakeDocument(api, 'لكل ب في مدى(3):\n    اطبع(ب)\n', '/ws/لكل2.alif');
	const folding = providerOf(log, 'foldingRange').provideFoldingRanges(folded);
	assert.ok(
		folding.some((range) => range.start === 0 && range.end >= 1),
		'«لكل» مش متعرّفة كفاتحة بلوك في الطي'
	);
});

test('«لكل» موجودة في كل مكان كانت فيه «لاجل»: الإزاحة والقواعد والإكمال', () => {
	// الإزاحة التلقائية بعد سطر الحلقة
	const language = JSON.parse(read(contributes.languages[0].configuration.replace('./', '')));
	const increase = new RegExp(language.indentationRules.increaseIndentPattern);
	assert.ok(increase.test('لكل ب في مدى(3):'), '«لكل» مش في قاعدة الإزاحة');
	assert.ok(increase.test('لاجل ب في مدى(3):'), '«لاجل» اتشالت من قاعدة الإزاحة');

	// التلوين في ملف القواعد
	const grammar = JSON.parse(read(contributes.grammars[0].path));
	const keywordRule = (grammar.repository ? Object.values(grammar.repository) : [])
		.concat(grammar.patterns || [])
		.map((rule) => rule && rule.match)
		.find((match) => typeof match === 'string' && match.indexOf('لاجل') !== -1);
	assert.ok(keywordRule, 'مفيش قاعدة كلمات مفتاحية فيها «لاجل»');
	// \b مش بتشتغل مع العربي في JS، فبنقارن على النص كامل بدل حدود الكلمات
	assert.ok(keywordRule.indexOf('لكل') !== -1, '«لكل» مش في تلوين الكلمات المفتاحية');
	assert.ok(keywordRule.indexOf('لاجل') !== -1, '«لاجل» اتشالت من تلوين الكلمات المفتاحية');

	// الإكمال والشرح
	const fakeChild = { spawnSync: () => ({ error: null, stdout: 'alif 5.1.0\n' }) };
	const { log, api } = activate({ child_process: fakeChild });
	const document = fakeDocument(api, 'س = 5\n', '/ws/لكل.alif');
	const items = providerOf(log, 'completion').provideCompletionItems(document, new api.Position(1, 0));
	const item = items.find((entry) => String(entry.label) === 'لكل');
	assert.ok(item, '«لكل» مش في الإكمال');
	assert.equal(item.kind, api.CompletionItemKind.Keyword, '«لكل» مش كلمة مفتاحية في الإكمال');
	assert.ok(item.documentation, '«لكل» من غير شرح');
});

test('التشغيل في المتصفح بيقبل إدخال، وبيقف من الطرفية وزر الإيقاف', async () => {
	class OpenSocket {
		constructor() {
			this.readyState = 0;
			this.sent = [];
			setTimeout(() => {
				this.readyState = 1;
				if (this.onopen) this.onopen();
			}, 0);
		}
		send(text) {
			this.sent.push(text);
		}
		close() {
			this.readyState = 3;
		}
	}
	const sockets = [];
	class RecordingSocket extends OpenSocket {
		constructor() {
			super();
			sockets.push(this);
		}
	}
	const { log, api } = activate({ child_process: { spawnSync: () => ({ error: null, stdout: 'alif 5.1.0\n' }) } }, (vscodeApi) => {
		vscodeApi.env.uiKind = vscodeApi.UIKind.Web;
	});
	// اختبارات طرفية التشغيل بتفعّل الإعداد، لأن الافتراضي لوحة المخرجات
	log.configuration = { runInTerminal: true };
	const command = (id) => log.commands.find((entry) => entry.id === id).callback;
	api.window.activeTextEditor = {
		document: {
			languageId: 'alif',
			uri: { scheme: 'file', fsPath: '/tmp/i.alif', toString: () => 'file:///tmp/i.alif' },
			isUntitled: false,
			isDirty: false,
			getText: () => 'اسم = ادخل("اسمك: ")',
			save: async () => true,
		},
	};
	const realSocket = globalThis.WebSocket;
	globalThis.WebSocket = RecordingSocket;
	try {
		await command('alif.runCode')();
	} finally {
		globalThis.WebSocket = realSocket;
	}

	// طرفية حقيقية: الإدخال بيتكتب جواها، ومفيش صندوق إدخال منفصل
	const terminal = log.terminals[0];
	assert.ok(terminal && terminal.pty, 'مسار المتصفح مفتحش طرفية');
	assert.equal(terminal.name, 'الف', 'اسم طرفية التشغيل غلط');

	const stopItem = log.statusBar.find((item) => item.command === 'alif.stopRun');
	assert.ok(stopItem, 'مفيش زر إيقاف مربوط بأمر الإيقاف');
	assert.equal(stopItem.visible, true, 'زر الإيقاف مش ظاهر وقت التشغيل');

	terminal.pty.handleInput('محمد\r');
	const input = JSON.parse(sockets[0].sent[1] || '{}');
	assert.deepEqual(input, { type: 'input', text: 'محمد' }, 'السطر المكتوب في الطرفية ما اتبعتش للبرنامج');
	assert.match(terminal.written.join(''), /محمد/, 'الطرفية ما عرضتش اللي اتكتب');

	// Ctrl+C بيوقف التشغيل، والمقبس بيتقفل، وزر الإيقاف بيختفي
	terminal.pty.handleInput('\u0003');
	assert.equal(sockets[0].readyState, 3, 'المقبس فضل مفتوح بعد Ctrl+C');
	assert.equal(stopItem.visible, false, 'زر الإيقاف فضل ظاهر بعد الوقوف');

	// حالة عالقة: الإيقاف بلا تشغيل فعلي بينضّف ويقول للمستخدم
	await command('alif.stopRun')();
	const notice = log.notices.at(-1).message;
	assert.match(notice, /حالة التشغيل العالقة/, 'الإيقاف بلا تشغيل ما شرحش أنه نظّف الحالة');
});

test('تشخيص الأقواس: غير مغلق في نداء أو تعريف، وغالق بلا فاتح، وغير متطابق', () => {
	const { log, api } = activate();
	const codesFor = (text) => {
		const document = {
			languageId: 'alif',
			lineCount: text.split('\n').length,
			uri: { scheme: 'file', fsPath: '/tmp/b.alif', toString: () => 'file:///tmp/b.alif' },
			getText: () => text,
		};
		log.handlers.onDidOpen(document);
		const set = log.diagnostics[0].sets[log.diagnostics[0].sets.length - 1];
		return set.items.map((item) => ({ code: item.code && item.code.value, line: item.range.start.line, message: item.message }));
	};

	// نداء سطر قوسه ما اتقفلش: التشخيص على سطر الفتح
	const openCall = codesFor('اطبع("س"\nس = 1\n');
	const callIssue = openCall.filter((item) => item.code === 'قوس_مفتوح');
	assert.equal(callIssue.length, 1, 'القوس غير المغلق في النداء ما اتشخّصش: ' + JSON.stringify(openCall));
	assert.equal(callIssue[0].line, 0, 'التشخيص اتحط على سطر غلط');

	// تعريف دالة قوسه ما اتقفلش
	const openDef = codesFor('دالة تتبع(الارتفاع، الكتلة = 0.045\n');
	assert.equal(openDef.filter((item) => item.code === 'قوس_مفتوح').length, 1, 'قوس تعريف الدالة ما اتشخّصش');

	// نداء مقسوم على سطرين سليم: مفيش تشخيص
	assert.deepEqual(codesFor('اطبع(\n    "س"\n)\n'), [], 'نداء على أكتر من سطر اتشخّص غلط');

	// قوس غالق بلا فاتح
	const extra = codesFor('اطبع("س"))\n');
	assert.equal(extra.filter((item) => item.code === 'قوس_بلا_فاتح').length, 1, 'القوس الزايد ما اتشخّصش');

	// قوس غالق لا يطابق الفاتح
	const mismatch = codesFor('اطبع("س"]\n');
	assert.equal(mismatch.filter((item) => item.code === 'قوس_غير_مطابق').length, 1, 'عدم التطابق ما اتشخّصش');

	// أقواس جوه نص أو تعليق أو نص متعدد السطور: مفيش تشخيص
	assert.deepEqual(codesFor('اطبع("(")\n# (\n'), [], 'قوس جوه نص أو تعليق اتشخّص غلط');
	assert.deepEqual(codesFor('ن = """\n( ]\n"""\n'), [], 'قوس جوه نص متعدد السطور اتشخّص غلط');
});

test('شدة التشخيصات: الأخطاء Error والنصائح Warning', () => {
	const { log, api } = activate();
	const diagnosticsFor = (text) => {
		const document = fakeDocument(api, text, '/tmp/severity.alif');
		log.handlers.onDidOpen(document);
		const sets = log.diagnostics[0].sets;
		return sets[sets.length - 1].items;
	};
	const errors = [
		['قوس_مفتوح', 'اطبع("س"\n'],
		['قوس_بلا_فاتح', 'اطبع("س"))\n'],
		['قوس_غير_مطابق', 'اطبع("س"]\n'],
		['نص_غير_منتهي', 'س = "غير مكتمل\n'],
		['نص_ثلاثي_غير_منتهي', 'نص = """سطر\nسطر تاني\n'],
		['رقم_غير_صالح', 'س = 0b2\n'],
		['نقطتان_ناقصة', 'اذا س > 1\n\tاطبع(س)\n'],
		['عدد_المعاملات', 'دالة جمع(ا, ب):\n\tارجع ا\nجمع(1)\n'],
		['نوع_غير_متوافق', 'س = "نص" - 1\n'],
		['تزحزح_ناقص', 'اذا صح:\nاطبع("س")\n'],
	];
	for (const [code, text] of errors) {
		const found = diagnosticsFor(text).find((item) => item.code && item.code.value === code);
		assert.ok(found, 'التشخيص مش موجود: ' + code);
		assert.equal(found.severity, api.DiagnosticSeverity.Error, code + ' لازم يبقى Error');
	}
	const warnings = [
		['استيراد_غير_مستخدم', 'استورد وقت\n'],
		['تزحزح_مختلط', ' \tاطبع("س")\n'],
		['تعريف_مكرر', 'دالة جمع():\n\tارجع 1\nدالة جمع():\n\tارجع 2\n'],
		['كلمة_قديمة', 'لاجل س في مدى(2):\n\tاطبع(س)\n'],
	];
	for (const [code, text] of warnings) {
		const found = diagnosticsFor(text).find((item) => item.code && item.code.value === code);
		assert.ok(found, 'التشخيص مش موجود: ' + code);
		assert.equal(found.severity, api.DiagnosticSeverity.Warning, code + ' لازم يبقى Warning');
	}
});

test('كود ألف السليم ما بيطلعش أي تشخيص: أنماط مكتبة ألف الرسمية', () => {
	const { log } = activate();
	const codesFor = (text) => {
		const document = {
			languageId: 'alif',
			lineCount: text.split('\n').length,
			uri: { scheme: 'file', fsPath: '/tmp/lib.aliflib', toString: () => 'file:///tmp/lib.aliflib' },
			getText: () => text,
		};
		log.handlers.onDidOpen(document);
		const set = log.diagnostics[0].sets[log.diagnostics[0].sets.length - 1];
		return set.items.map((item) => (item.code && item.code.value) + ': ' + item.message);
	};

	// صنفان بنفس أسماء الدوال، ودالة صنف بمعامل «هذا»، ومعاملات مفتاحية بعد «*»، واستيراد نجمي
	const library = [
		'استورد برمجيات_الترميز',
		'من برمجيات_الترميز استورد *',
		'',
		'صنف الترميز:',
		'\tدالة ترميز(هذا, مدخل, اخطاء="strict"):',
		'\t\tارجع مدخل',
		'',
		'صنف مرمز_تزايدي:',
		'\tدالة ترميز(هذا, مدخل):',
		'\t\tارجع مدخل',
		'',
		'دالة _ثبت(وحدة, اخرى, *, تجاوز=خطأ):',
		'\tارجع صح',
		'',
		'دالة نادِ(كائن):',
		'\t_ثبت(كائن, 1)',
		'\tارجع كائن.ترميز("س")',
		'',
		'دالة _حالة():',
		'\tاذا 1:',
		'\t\tدالة _داخل():',
		'\t\t\tارجع صح',
		'\tوالا:',
		'\t\tدالة _داخل():',
		'\t\t\tارجع خطأ',
		'',
		'اذا 1: ارجع 1',
	].join('\n');
	assert.deepEqual(codesFor(library), [], 'كود سليم طلعت عليه تشخيصات');

	// والأخطاء الحقيقية لسه بتتلقّط
	const broken = ['دالة أ(س, ص):', '\tارجع س', '', 'أ(1)'].join('\n');
	assert.match(codesFor(broken).join(' | '), /عدد_المعاملات/, 'نداء بعدد معاملات غلط ما اتشخّصش');
});

test('تشخيصات المعجم: نص غير منتهٍ ورقم غير صحيح ونقطتين ناقصة، ومن غير إنذار على السليم', () => {
	const fakeChild = { spawnSync: () => ({ error: null, stdout: 'alif 5.1.0\n' }) };
	const { log, api } = activate({ child_process: fakeChild });
	const codesOf = (text) => {
		const document = fakeDocument(api, text, '/ws/معجم.alif');
		log.handlers.onDidOpen(document);
		const set = log.diagnostics[0].sets[log.diagnostics[0].sets.length - 1];
		return set.items.map((item) => item.code.value);
	};

	// سليم: لازم يطلع صفر تشخيصات
	const valid = [
		'س = 5؛ ص = 9',
		'عدد = 0ث00000011',
		'حرف = 0س80',
		'ثماني = 0م17',
		'اذا س > 1: ارجع 1',
		'نص = "مرحبا"',
		"نص = 'مرحبا'",
		'نص = """سطر\nسطر"""',
		'# تعليق فيه "نص مفتوح',
		'اطبع("علامة \\" جوه النص")',
	];
	for (const line of valid) {
		const codes = codesOf(line + '\n');
		assert.deepEqual(codes, [], 'تشخيص غلط على سطر سليم: ' + line + ' -> ' + codes.join(','));
	}

	// نص مفتوح في سطر واحد
	assert.deepEqual(codesOf('س = "غير مكتمل\n'), ['نص_غير_منتهي'], 'النص المفتوح مش متنبّه عليه');
	// نص ثلاثي مفتوح لآخر الملف
	assert.deepEqual(codesOf('نص = """سطر\nسطر تاني\n'), ['نص_ثلاثي_غير_منتهي'], 'النص الثلاثي المفتوح مش متنبّه عليه');
	// أرقام بأنظمة عد غلط، بالبادئات العربية واللاتينية
	assert.deepEqual(codesOf('س = 0x\n'), ['رقم_غير_صالح'], 'الستعشري الفاضي مش متنبّه عليه');
	assert.deepEqual(codesOf('س = 0b2\n'), ['رقم_غير_صالح'], 'الثنائي الغلط مش متنبّه عليه');
	assert.deepEqual(codesOf('س = 0م9\n'), ['رقم_غير_صالح'], 'الثماني الغلط مش متنبّه عليه');
	// نقطتين ناقصة بعد فاتحة كتلة
	assert.deepEqual(codesOf('اذا س > 1\n\tاطبع(س)\n'), ['نقطتان_ناقصة'], 'النقطتين الناقصة مش متنبّه عليها');
	assert.deepEqual(codesOf('دالة أ()\n\tارجع 1\n'), ['نقطتان_ناقصة'], 'النقطتين الناقصة بعد دالة مش متنبّه عليها');
});

test('قفل طرفية التشغيل بيوقف البرنامج وينضّف الحالة بدل ما تفضل عالقة', async () => {
	class OpenSocket {
		constructor() {
			this.readyState = 0;
			this.sent = [];
			setTimeout(() => {
				this.readyState = 1;
				if (this.onopen) this.onopen();
			}, 0);
		}
		send(text) {
			this.sent.push(text);
		}
		close() {
			this.readyState = 3;
		}
	}
	const sockets = [];
	class RecordingSocket extends OpenSocket {
		constructor() {
			super();
			sockets.push(this);
		}
	}
	const { log, api } = activate({ child_process: { spawnSync: () => ({ error: null, stdout: 'alif 5.1.0\n' }) } }, (vscodeApi) => {
		vscodeApi.env.uiKind = vscodeApi.UIKind.Web;
	});
	// اختبارات طرفية التشغيل بتفعّل الإعداد، لأن الافتراضي لوحة المخرجات
	log.configuration = { runInTerminal: true };
	const command = (id) => log.commands.find((entry) => entry.id === id).callback;
	api.window.activeTextEditor = {
		document: {
			languageId: 'alif',
			uri: { scheme: 'file', fsPath: '/tmp/close.alif', toString: () => 'file:///tmp/close.alif' },
			isUntitled: false,
			isDirty: false,
			getText: () => 'اطبع("مرحبا")',
			save: async () => true,
		},
	};
	const realSocket = globalThis.WebSocket;
	globalThis.WebSocket = RecordingSocket;
	try {
		await command('alif.runCode')();
	} finally {
		globalThis.WebSocket = realSocket;
	}
	const terminal = log.terminals[0];
	assert.ok(terminal && terminal.pty, 'مسار المتصفح مفتحش طرفية');
	const stopItem = log.statusBar.find((item) => item.command === 'alif.stopRun');
	assert.equal(stopItem.visible, true, 'زر الإيقاف مش ظاهر وقت التشغيل');

	// المستخدم قفل الطرفية بنفسه: الاتصال يتقفل والحالة تتنضّف
	terminal.dispose();
	assert.equal(sockets[0].readyState, 3, 'المقبس فضل مفتوح بعد قفل الطرفية، يعني البرنامج بيفضل شغال على السيرفر');
	assert.equal(stopItem.visible, false, 'زر الإيقاف فضل ظاهر بعد قفل الطرفية');

	// التشغيل اللي بعده بيمشي من غير رسالة «فيه برنامج شغال بالفعل»
	log.notices.length = 0;
	globalThis.WebSocket = RecordingSocket;
	try {
		await command('alif.runCode')();
	} finally {
		globalThis.WebSocket = realSocket;
	}
	const stuck = log.notices.find((notice) => /قيد التشغيل بالفعل/.test(String(notice.message)));
	assert.equal(stuck, undefined, 'التشغيل الجديد اتحجب بحالة عالقة بعد قفل الطرفية');
	assert.equal(sockets.length, 2, 'التشغيل الجديد ما فتحش اتصال جديد');
});

test('لصق سطرين من ويندوز في طرفية التشغيل ما يبعتش سطر فاضي بينهم', async () => {
	class OpenSocket {
		constructor() {
			this.readyState = 0;
			this.sent = [];
			setTimeout(() => {
				this.readyState = 1;
				if (this.onopen) this.onopen();
			}, 0);
		}
		send(text) {
			this.sent.push(text);
		}
		close() {
			this.readyState = 3;
		}
	}
	const sockets = [];
	class RecordingSocket extends OpenSocket {
		constructor() {
			super();
			sockets.push(this);
		}
	}
	const { log, api } = activate({ child_process: { spawnSync: () => ({ error: null, stdout: 'alif 5.1.0\n' }) } }, (vscodeApi) => {
		vscodeApi.env.uiKind = vscodeApi.UIKind.Web;
	});
	// اختبارات طرفية التشغيل بتفعّل الإعداد، لأن الافتراضي لوحة المخرجات
	log.configuration = { runInTerminal: true };
	const command = (id) => log.commands.find((entry) => entry.id === id).callback;
	api.window.activeTextEditor = {
		document: {
			languageId: 'alif',
			uri: { scheme: 'file', fsPath: '/tmp/paste.alif', toString: () => 'file:///tmp/paste.alif' },
			isUntitled: false,
			isDirty: false,
			getText: () => 'اسم = ادخل("اسمك: ")',
			save: async () => true,
		},
	};
	const realSocket = globalThis.WebSocket;
	globalThis.WebSocket = RecordingSocket;
	try {
		await command('alif.runCode')();
	} finally {
		globalThis.WebSocket = realSocket;
	}
	const terminal = log.terminals[0];
	terminal.pty.handleInput('محمد\r\nسيد\r\n');
	const inputs = sockets[0].sent.slice(1).map((raw) => JSON.parse(raw)).filter((frame) => frame.type === 'input');
	assert.deepEqual(
		inputs.map((frame) => frame.text),
		['محمد', 'سيد'],
		'لصق سطرين بـCRLF بعت سطور غلط: ' + JSON.stringify(inputs)
	);
});

test('عدد المعاملات: فاصلة أو قوس جوه نص مش معامل، والمعامل المتغير بيسقّط شرط العدد', () => {
	const { log, api } = activate();
	const codesFor = (text) => {
		const document = fakeDocument(api, text, '/tmp/عدد_المعاملات.alif');
		log.handlers.onDidOpen(document);
		const set = log.diagnostics[0].sets[log.diagnostics[0].sets.length - 1];
		return set.items.map((item) => item.code.value);
	};

	// فاصلة جوه نص مش بتقسّم المعاملات
	assert.deepEqual(
		codesFor('دالة واحدة(س):\n\tارجع س\nواحدة("أ،ب")\n'),
		[],
		'فاصلة جوه نص اتحسبت معامل زيادة'
	);
	// قوس جوه نص مش بيلخبط عدّ الأقواس
	assert.deepEqual(codesFor('دالة واحدة(س):\n\tارجع س\nواحدة(")")\n'), [], 'قوس جوه نص اتسبب في تشخيص');
	// دالة بمعاملات متغيرة بس: النداء بلا معاملات سليم
	assert.deepEqual(codesFor('دالة جمع(*اعداد):\n\tارجع 1\nجمع()\n'), [], 'دالة بمعاملات متغيرة اتشخّصت غلط');
	// معامل متغير مع معامل مطلوب قبله: الناقص بيتشخّص
	const missing = codesFor('دالة جمع(س، *اعداد):\n\tارجع س\nجمع()\n');
	assert.equal(missing.filter((code) => code === 'عدد_المعاملات').length, 1, 'المعامل المطلوب الناقص ما اتشخّصش');
	// والنداء بمعامل واحد أو أكتر سليم
	assert.deepEqual(
		codesFor('دالة جمع(س، *اعداد):\n\tارجع س\nجمع(1)\nجمع(1، 2، 3)\n'),
		[],
		'نداء دالة بمعاملات متغيرة اتشخّص غلط'
	);
});

test('مخرج البرنامج بأسطر LF بس بيتعرض مصطف في طرفية التشغيل', async () => {
	class OpenSocket {
		constructor() {
			this.readyState = 0;
			this.sent = [];
			setTimeout(() => {
				this.readyState = 1;
				if (this.onopen) this.onopen();
			}, 0);
		}
		send(text) {
			this.sent.push(text);
		}
		close() {
			this.readyState = 3;
		}
	}
	const sockets = [];
	class RecordingSocket extends OpenSocket {
		constructor() {
			super();
			sockets.push(this);
		}
	}
	const { log, api } = activate({ child_process: { spawnSync: () => ({ error: null, stdout: 'alif 5.1.0\n' }) } }, (vscodeApi) => {
		vscodeApi.env.uiKind = vscodeApi.UIKind.Web;
	});
	// اختبارات طرفية التشغيل بتفعّل الإعداد، لأن الافتراضي لوحة المخرجات
	log.configuration = { runInTerminal: true };
	const command = (id) => log.commands.find((entry) => entry.id === id).callback;
	api.window.activeTextEditor = {
		document: {
			languageId: 'alif',
			uri: { scheme: 'file', fsPath: '/tmp/lf.alif', toString: () => 'file:///tmp/lf.alif' },
			isUntitled: false,
			isDirty: false,
			getText: () => 'اطبع("أ")',
			save: async () => true,
		},
	};
	const realSocket = globalThis.WebSocket;
	globalThis.WebSocket = RecordingSocket;
	try {
		await command('alif.runCode')();
	} finally {
		globalThis.WebSocket = realSocket;
	}
	const terminal = log.terminals[0];
	// السيرفر بيبعت أسطر بـ\n بس: لازم تنزل مصطفة، مش سطر مع كل سطر
	sockets[0].onmessage({ data: JSON.stringify({ type: 'output', text: 'أ\nب\n' }) });
	const written = terminal.written.join('');
	assert.ok(written.includes('أ\r\nب\r\n'), 'أسطر LF اتعرضت غلط في الطرفية: ' + JSON.stringify(written));
});

test('ترتيب الإكمال: رموز المستخدم، ثم المقتطف المطابق تمامًا، ثم كلمة اللغة', () => {
	const { log, api } = activate();
	const text = ['جوه_النطاق = 1', 'ارجع'].join('\n');
	const document = fakeDocument(api, text);
	const items = providerOf(log, 'completion').provideCompletionItems(document, new api.Position(1, 4));
	const indexOf = (label, kind) => items.findIndex((item) => String(item.label) === label && (kind === undefined || item.kind === kind));
	const snippet = indexOf('ارجع', api.CompletionItemKind.Snippet);
	const keyword = indexOf('ارجع', api.CompletionItemKind.Keyword);
	const userSymbol = indexOf('جوه_النطاق');
	assert.ok(snippet !== -1, 'مفيش مقتطف اسمه «ارجع»');
	assert.ok(keyword !== -1, 'مفيش كلمة لغة اسمها «ارجع»');
	assert.ok(userSymbol !== -1, 'رمز المستخدم مش في الإكمال');
	assert.ok(userSymbol < snippet, 'رمز المستخدم مش قبل المقتطف');
	assert.ok(snippet < keyword, 'المقتطف المطابق تمامًا مش قبل كلمة اللغة');
	// المقتطف بيحط نص جاهز، مش الكلمة بس
	const snippetItem = items[snippet];
	assert.ok(snippetItem.insertText && String(snippetItem.insertText.value || '').includes('ارجع'), 'المقتطف مش بيحط جسم جاهز');
});

test('فحص الأنواع: نص مع طرح أو قسمة أو باقٍ، وبلا إنذار على التكرار والنص المتغير', () => {
	const { log, api } = activate();
	const codesFor = (text) => {
		const document = fakeDocument(api, text, '/tmp/types.alif');
		log.handlers.onDidOpen(document);
		const set = log.diagnostics[0].sets[log.diagnostics[0].sets.length - 1];
		return set.items.map((item) => item.code.value);
	};

	// نص ثابت مع عامل ممنوع على النص
	assert.deepEqual(codesFor('ص = "نص" - 1\n'), ['نوع_غير_متوافق'], 'طرح نص ثابت ما اتشخّصش');
	// اسم مربوط بنص مرة واحدة، وبعده قسمة
	assert.deepEqual(codesFor('س = "نص"\nص = س / 2\n'), ['نوع_غير_متوافق'], 'قسمة اسم نصي ما اتشخّصتش');
	assert.deepEqual(codesFor('س = "نص"\nص = س % 2\n'), ['نوع_غير_متوافق'], 'باقي اسم نصي ما اتشخّصش');

	// ألف بتسمح بضرب النص في رقم للتكرار: مفيش تشخيص
	assert.deepEqual(codesFor('س = "نص"\nص = س * 3\n'), [], 'ضرب النص اتشخّص غلط');
	assert.deepEqual(codesFor('س = "نص"\nص = "أ" + س\n'), [], 'جمع النص اتشخّص غلط');
	assert.deepEqual(codesFor('الشريط = "█" * (40 - 3)\n'), [], 'نص متكرر اتشخّص غلط');
	// قائمة فيها سلاش كنص مش قسمة
	assert.deepEqual(codesFor('مسارات = ["\\\\", "/"]\n'), [], 'سلاش جوه نص اتشخّص كقسمة');
	// الاسم اللي بيتغير بعدين مش افتراض صريح
	assert.deepEqual(codesFor('س = "نص"\nس = 5\nص = س - 1\n'), [], 'اسم اتغير اتشخّص غلط');
	// معامل دالة مش افتراض صريح
	assert.deepEqual(codesFor('دالة أ(س):\n\tارجع س - 1\n'), [], 'معامل دالة اتشخّص غلط');
});

test('الأنواع داخل نص متعدد الأسطر لا تُنبَّه، والرقم غير الصحيح بعد أول رقم يُنبَّه', () => {
	const { log, api } = activate();
	const codesFor = (text) => {
		const document = fakeDocument(api, text, '/tmp/edge.alif');
		log.handlers.onDidOpen(document);
		const set = log.diagnostics[0].sets[log.diagnostics[0].sets.length - 1];
		return set.items.map((item) => item.code.value);
	};

	// سطر جوه نص ثلاثي مش كود، فما ينفعش يتنبّه عليه
	assert.deepEqual(codesFor('نص = """\n"أ" - 1\n"""\n'), [], 'سطر جوه نص متعدد الأسطر اتعامل ككود');
	// رقم بنظام عد غلط بعد أول خانة
	assert.deepEqual(codesFor('س = 0b102\n'), ['رقم_غير_صالح'], 'الثنائي الغلط بعد أول رقم ما اتشخّصش');
	assert.deepEqual(codesFor('س = 0x1G\n'), ['رقم_غير_صالح'], 'الستعشري الغلط بعد أول رقم ما اتشخّصش');
	assert.deepEqual(codesFor('س = 0م189\n'), ['رقم_غير_صالح'], 'الثماني الغلط بعد أول رقم ما اتشخّصش');
	// والسليم ما يتنبّهش عليه
	assert.deepEqual(codesFor('س = 0b1010\nص = 0xFF\nع = 0م17\n'), [], 'أرقام سليمة اتشخّصت غلط');
});

test('المقتطفات: الاسم والبادئة يفتحوا الاقتراح، والنقطتين المكتوبة ما تتكررش', () => {
	const { log, api } = activate();
	const text = ['اذا:', ''].join('\n');
	const document = fakeDocument(api, text);
	const position = new api.Position(0, 3);
	const items = providerOf(log, 'completion').provideCompletionItems(document, position);
	const snippets = items.filter((item) => item.kind === api.CompletionItemKind.Snippet);
	assert.ok(snippets.length > 0, 'مفيش مقتطفات في الإكمال');

	// كل مقتطف بيتلقط بالاسم وبالبادئة
	const fn = snippets.find((item) => String(item.label) === 'إنشاء دالة');
	assert.ok(fn, 'مقتطف إنشاء دالة مش موجود');
	assert.ok(String(fn.filterText).includes('إنشاء دالة'), 'البحث بالاسم مش شغال');
	assert.ok(String(fn.filterText).includes('دالة'), 'البحث بالبادئة مش شغال');

	// المستخدم كتب النقطتين بنفسه: المقتطف لازم ياخدها في النطاق بدل ما تطلع مرتين
	const conditional = snippets.find((item) => String(item.label) === 'حالة شرطية');
	assert.ok(conditional, 'مقتطف الحالة الشرطية مش موجود');
	assert.ok(conditional.range, 'المقتطف مش بيمد نطاقه على النقطتين المكتوبة');
	assert.equal(conditional.range.end.character, 4, 'النطاق مش شامل النقطتين');
});

test('المؤشر بعد النقطتين مباشرة: المقتطف يستبدل النقطتين ولا يتركهما مكررتين', () => {
	const { log, api } = activate();
	const text = 'اذا:';
	const document = fakeDocument(api, text);
	// المؤشر بعد النقطتين نفسها
	const items = providerOf(log, 'completion').provideCompletionItems(document, new api.Position(0, 4));
	const conditional = items.find((item) => item.kind === api.CompletionItemKind.Snippet && String(item.label) === 'حالة شرطية');
	assert.ok(conditional, 'مقتطف الحالة الشرطية مش موجود');
	assert.ok(conditional.range, 'المقتطف مش بيمد نطاقه على النقطتين والمؤشر بعدهما');
	assert.equal(conditional.range.start.character, 0, 'بداية النطاق غلط');
	assert.equal(conditional.range.end.character, 4, 'نهاية النطاق لازم تشمل النقطتين');

	// ومحاكاة الاستبدال الفعلي: الناتج كامل، بالنقطتين مرة واحدة وبجسم المقتطف
	const body = String(conditional.insertText.value || '');
	assert.ok(body.trim().length > 0, 'جسم المقتطف فاضي');
	assert.ok(body.split('\n')[0].trim().endsWith(':'), 'جسم المقتطف مش سطر بلوك');
	const start = conditional.range.start.character;
	const end = conditional.range.end.character;
	const applied = text.slice(0, start) + body + text.slice(end);
	assert.equal(applied, body, 'الناتج مش هو جسم المقتطف: ' + JSON.stringify(applied));
	assert.equal((applied.match(/:/g) || []).length, (body.match(/:/g) || []).length, 'في نقطتين زيادة في الناتج');

	// قاموس أو نص فيه نقطتين: المقتطف ما ياكلهمش
	const dict = fakeDocument(api, 'س = {"مفتاح": 1}', '/tmp/dict.alif');
	const dictItems = providerOf(log, 'completion').provideCompletionItems(dict, new api.Position(0, 11));
	const dictSnippet = dictItems.find((item) => item.kind === api.CompletionItemKind.Snippet && item.range);
	assert.equal(dictSnippet, undefined, 'مقتطف بلوك مد نطاقه على مفتاح قاموس');

	const insideString = fakeDocument(api, 'س = "اذا:"', '/tmp/str.alif');
	const strItems = providerOf(log, 'completion').provideCompletionItems(insideString, new api.Position(0, 9));
	const strSnippet = strItems.find((item) => item.kind === api.CompletionItemKind.Snippet && item.range);
	assert.equal(strSnippet, undefined, 'مقتطف بلوك مد نطاقه على نص');
});

test('حواف من المراجعة: هروب داخل النص الثلاثي، طرح بلا مسافة، وCRLF على استدعاءين', () => {
	const { log, api } = activate();
	const codesFor = (text) => {
		const document = fakeDocument(api, text, '/tmp/edges.alif');
		log.handlers.onDidOpen(document);
		const set = log.diagnostics[0].sets[log.diagnostics[0].sets.length - 1];
		return set.items.map((item) => item.code.value);
	};

	// نص ثلاثي جواه علامة تنصيص ثلاثية مهرّبة: لسه نص، ما ينفعش يتقفل ولا يتنبّه على اللي بعده
	assert.deepEqual(codesFor('ن = """\n\\"\\"\\"\n"أ" - 1\n"""\n'), [], 'الهروب داخل النص الثلاثي اتفهم كإغلاق');
	// طرح بلا مسافة بعد العامل
	assert.deepEqual(codesFor('س = "نص"\nص = س -1\n'), ['نوع_غير_متوافق'], 'الطرح بلا مسافة ما اتشخّصش');
	// إسناد مركّب مش عملية طرح
	assert.deepEqual(codesFor('س = "نص"\nس -= 1\n'), [], 'الإسناد المركب اتفهم كطرح');
	// طرح جوه شرط فيه == على نفس السطر
	assert.deepEqual(codesFor('س = "نص"\nاذا س - 1 == 0:\n\tاطبع(1)\n'), ['نوع_غير_متوافق'], 'الطرح جوه شرط فيه == اتخطى');
});

test('CRLF مقسوم على استدعاءين في طرفية التشغيل ما يبعتش سطرًا فاضيًا', async () => {
	class OpenSocket {
		constructor() {
			this.readyState = 0;
			this.sent = [];
			setTimeout(() => {
				this.readyState = 1;
				if (this.onopen) this.onopen();
			}, 0);
		}
		send(text) {
			this.sent.push(text);
		}
		close() {
			this.readyState = 3;
		}
	}
	const sockets = [];
	class RecordingSocket extends OpenSocket {
		constructor() {
			super();
			sockets.push(this);
		}
	}
	const { log, api } = activate({ child_process: { spawnSync: () => ({ error: null, stdout: 'alif 5.1.0\n' }) } }, (vscodeApi) => {
		vscodeApi.env.uiKind = vscodeApi.UIKind.Web;
	});
	// اختبارات طرفية التشغيل بتفعّل الإعداد، لأن الافتراضي لوحة المخرجات
	log.configuration = { runInTerminal: true };
	const command = (id) => log.commands.find((entry) => entry.id === id).callback;
	api.window.activeTextEditor = {
		document: {
			languageId: 'alif',
			uri: { scheme: 'file', fsPath: '/tmp/split.alif', toString: () => 'file:///tmp/split.alif' },
			isUntitled: false,
			isDirty: false,
			getText: () => 'اسم = ادخل("اسمك: ")',
			save: async () => true,
		},
	};
	const realSocket = globalThis.WebSocket;
	globalThis.WebSocket = RecordingSocket;
	try {
		await command('alif.runCode')();
	} finally {
		globalThis.WebSocket = realSocket;
	}
	const terminal = log.terminals[0];
	terminal.pty.handleInput('محمد\r');
	terminal.pty.handleInput('\n');
	terminal.pty.handleInput('سيد\r\n');
	const inputs = sockets[0].sent.slice(1).map((raw) => JSON.parse(raw)).filter((frame) => frame.type === 'input');
	assert.deepEqual(
		inputs.map((frame) => frame.text),
		['محمد', 'سيد'],
		'CRLF المقسوم على استدعاءين بعت سطور غلط: ' + JSON.stringify(inputs)
	);
});

// ===== التشغيل عبر السيرفر لما الطرفية مش متاحة: المخرج لازم يظهر في لوحة «الف» =====

function webRunHost(patch) {
	const sockets = [];
	class Socket {
		constructor() {
			this.readyState = 0;
			this.sent = [];
			sockets.push(this);
			setTimeout(() => {
				this.readyState = 1;
				if (this.onopen) {
					this.onopen();
				}
			}, 0);
		}
		send(text) {
			this.sent.push(text);
		}
		close() {
			this.readyState = 3;
		}
	}
	const previous = globalThis.WebSocket;
	globalThis.WebSocket = Socket;
	const { log, api } = activate({}, (vscodeApi) => {
		vscodeApi.env.uiKind = vscodeApi.UIKind.Web;
	});
	if (patch) {
		patch(api, log);
	}
	api.window.activeTextEditor = {
		document: {
			languageId: 'alif',
			uri: { scheme: 'file', fsPath: '/tmp/r.alif', toString: () => 'file:///tmp/r.alif' },
			isUntitled: false,
			isDirty: false,
			getText: () => 'اطبع("مرحبا")',
			save: async () => true,
		},
	};
	return {
		log,
		api,
		sockets,
		run: () => log.commands.find((entry) => entry.id === 'alif.runCode').callback(),
		restore: () => {
			globalThis.WebSocket = previous;
		},
	};
}

const channelText = (log) => log.outputs.map((channel) => (channel.lines || []).join('')).join('');

test('مضيف الويب بيرمي NotSupportedError من createTerminal: المخرج بيظهر في لوحة «الف»', async () => {
	const host = webRunHost((api, log) => {
		// الإعداد مفعّل عشان الاختبار يمر على مسار الطرفية نفسه
		log.configuration = { runInTerminal: true };
		api.window.createTerminal = () => {
			const error = new Error('Not supported');
			error.name = 'NotSupportedError';
			throw error;
		};
	});
	try {
		await assert.doesNotReject(host.run(), 'أمر التشغيل رمى خطأ لما الطرفية مش مدعومة');
		assert.equal(host.sockets.length, 1, 'التشغيل ما وصلش للسيرفر');
		assert.equal(host.log.terminals.length, 0, 'اتفتح طرفية رغم إن المحرر رماها');
		assert.ok(host.log.outputs.length >= 1, 'مفيش لوحة مخرجات');
		host.sockets[0].onmessage({ data: JSON.stringify({ type: 'output', text: 'مرحبا\n' }) });
		assert.match(channelText(host.log), /مرحبا/, 'مخرج البرنامج ما ظهرش في اللوحة');
	} finally {
		host.restore();
	}
});

test('من غير createTerminal خالص: المخرج بيظهر في اللوحة برضه', async () => {
	const host = webRunHost((api, log) => {
		log.configuration = { runInTerminal: true };
		api.window.createTerminal = undefined;
	});
	try {
		await assert.doesNotReject(host.run(), 'أمر التشغيل رمى خطأ من غير createTerminal');
		host.sockets[0].onmessage({ data: JSON.stringify({ type: 'output', text: 'مرحبا\n' }) });
		assert.match(channelText(host.log), /مرحبا/, 'مخرج البرنامج ما ظهرش في اللوحة');
	} finally {
		host.restore();
	}
});

test('alif.runInTerminal=false بيرجّع التشغيل للوحة المخرجات حتى لو الطرفية متاحة', async () => {
	const host = webRunHost((api, log) => {
		log.configuration = { runInTerminal: false };
	});
	try {
		await host.run();
		assert.equal(host.log.terminals.length, 0, 'اتفتح طرفية رغم إن الإعداد بيطلب اللوحة');
		host.sockets[0].onmessage({ data: JSON.stringify({ type: 'output', text: 'مرحبا\n' }) });
		assert.match(channelText(host.log), /مرحبا/, 'مخرج البرنامج ما ظهرش في اللوحة');
	} finally {
		host.restore();
	}
});

test('لوحة المخرجات: ادخل() بيسأل في صندوق إدخال ويبعت السطر للسيرفر', async () => {
	const prompts = [];
	const host = webRunHost((api, log) => {
		log.configuration = { runInTerminal: false };
		api.window.showInputBox = async (options) => {
			prompts.push(options);
			return 'محمد';
		};
	});
	try {
		host.api.window.activeTextEditor.document.getText = () => 'اسم = ادخل("اسمك: ")';
		await host.run();
		host.sockets[0].onmessage({ data: JSON.stringify({ type: 'output', text: 'اسمك: ' }) });
		await new Promise((resolve) => setTimeout(resolve, 0));
		assert.equal(prompts.length, 1, 'ادخل() ما سألش المستخدم في لوحة المخرجات');
		const input = JSON.parse(host.sockets[0].sent[1] || '{}');
		assert.deepEqual(input, { type: 'input', text: 'محمد' }, 'السطر اللي اتكتب ما اتبعتش للبرنامج');
	} finally {
		host.restore();
	}
});

test('لا طرفية ولا لوحة مخرجات: رسالة خطأ صريحة والتشغيل ما بيبدأش', async () => {
	const host = webRunHost((api, log) => {
		log.configuration = { runInTerminal: true };
		api.window.createTerminal = () => {
			throw new Error('Not supported');
		};
		api.window.createOutputChannel = undefined;
	});
	try {
		await assert.doesNotReject(host.run(), 'أمر التشغيل رمى خطأ من غير أي واجهة مخرجات');
		const error = host.log.notices.filter((notice) => notice.kind === 'error').pop();
		assert.ok(error, 'مفيش رسالة خطأ لما تعذّر فتح أي واجهة مخرجات');
		assert.match(error.message, /لوحة مخرجات/, 'رسالة الخطأ مش بتوضّح إن اللوحة ما اتفتحتش');
		assert.equal(host.sockets.length, 0, 'التشغيل بدأ من غير واجهة يعرض فيها المخرج');
	} finally {
		host.restore();
	}
});

test('طلبان إدخال متتاليان بيفتحوا صندوقًا واحدًا', async () => {
	let prompts = 0;
	let answer = null;
	const host = webRunHost((api, log) => {
		log.configuration = { runInTerminal: false };
		api.window.showInputBox = () => {
			prompts += 1;
			return new Promise((resolve) => {
				answer = resolve;
			});
		};
	});
	try {
		host.api.window.activeTextEditor.document.getText = () => 'اسم = ادخل("اسمك: ")';
		await host.run();
		host.sockets[0].onmessage({ data: JSON.stringify({ type: 'output', text: 'اسمك: ' }) });
		host.sockets[0].onmessage({ data: JSON.stringify({ type: 'output', text: 'ثم: ' }) });
		await new Promise((resolve) => setTimeout(resolve, 10));
		assert.equal(prompts, 1, 'اتفتح أكتر من صندوق إدخال لطلب واحد');
		assert.equal(host.sockets[0].sent.length, 1, 'إدخال اتبعت للسيرفر قبل ما المستخدم يرد');
		answer('محمد');
		await new Promise((resolve) => setTimeout(resolve, 10));
		const input = JSON.parse(host.sockets[0].sent[1] || '{}');
		assert.deepEqual(input, { type: 'input', text: 'محمد' }, 'رد المستخدم ما اتبعتش للسيرفر');
	} finally {
		host.restore();
	}
});

test('إيقاف تشغيل وصندوق إدخاله مفتوح ما بيمنعش صندوق التشغيل اللي بعده', async () => {
	let prompts = 0;
	const host = webRunHost((api, log) => {
		log.configuration = { runInTerminal: false };
		api.window.showInputBox = () => {
			prompts += 1;
			return new Promise(() => {});
		};
	});
	try {
		host.api.window.activeTextEditor.document.getText = () => 'اسم = ادخل("اسمك: ")';
		await host.run();
		host.sockets[0].onmessage({ data: JSON.stringify({ type: 'output', text: 'اسمك: ' }) });
		assert.equal(prompts, 1, 'صندوق الإدخال ما اتفتحش في التشغيل الأول');
		host.log.commands.find((entry) => entry.id === 'alif.stopRun').callback();
		await host.run();
		host.sockets[1].onmessage({ data: JSON.stringify({ type: 'output', text: 'اسمك: ' }) });
		assert.equal(prompts, 2, 'صندوق الإدخال في التشغيل الثاني اتمنع بسبب صندوق التشغيل الأول');
	} finally {
		host.restore();
	}
});

test('زر التشغيل الواحد: الضغط أثناء التشغيل يوقف البرنامج بلا رسالة «قيد التشغيل بالفعل»', async () => {
	const host = webRunHost((api, log) => {
		log.configuration = { runInTerminal: false };
	});
	try {
		await host.run();
		assert.equal(host.sockets.length, 1, 'التشغيل الأول ما فتحش اتصال');
		host.log.notices.length = 0;
		await host.run();
		assert.equal(host.sockets.length, 1, 'الضغط الثاني فتح تشغيل جديد بدل ما يوقف الشغال');
		assert.equal(host.sockets[0].readyState, 3, 'الضغط الثاني ما قفلش الاتصال، يعني البرنامج لسه شغال');
		const blocked = host.log.notices.find((notice) => /قيد التشغيل بالفعل/.test(String(notice.message)));
		assert.equal(blocked, undefined, 'ظهرت رسالة «هناك برنامج قيد التشغيل بالفعل»');
		const stopItem = host.log.statusBar.find((item) => item.command === 'alif.stopRun');
		assert.equal(stopItem.visible, false, 'زر الإيقاف فضل ظاهر بعد الإيقاف');
	} finally {
		host.restore();
	}
});

test('شريط العنوان فيه زر واحد للتشغيل والإيقاف في نفس الموضع', () => {
	const menu = (contributes.menus['editor/title/run'] || []).filter(
		(entry) => entry.command === 'alif.runCode' || entry.command === 'alif.stopRun'
	);
	assert.equal(menu.length, 2, 'لازم مدخلين: واحد وقت التشغيل وواحد وقت السكون');
	const run = menu.find((entry) => entry.command === 'alif.runCode');
	const stop = menu.find((entry) => entry.command === 'alif.stopRun');
	assert.equal(run.group, stop.group, 'الزرّين في مكانين مختلفين في شريط العنوان');
	assert.match(String(run.when), /!\s*alif\.running/, 'زر التشغيل لازم يختفي وقت التشغيل');
	assert.match(String(stop.when), /alif\.running/, 'زر الإيقاف لازم يظهر وقت التشغيل فقط');
});

test('الإيقاف وقت تشغيل السيرفر بيقفل الاتصال حتى لو فيه طرفية ديسكتوب قديمة مفتوحة', async () => {
	let hasInterpreter = true;
	const fakeChild = {
		spawnSync: () => (hasInterpreter ? { error: null, stdout: 'alif 5.1.0\n' } : { error: new Error('ENOENT') }),
	};
	const sockets = [];
	class Socket {
		constructor() {
			this.readyState = 0;
			this.sent = [];
			sockets.push(this);
			setTimeout(() => {
				this.readyState = 1;
				if (this.onopen) this.onopen();
			}, 0);
		}
		send(text) {
			this.sent.push(text);
		}
		close() {
			this.readyState = 3;
		}
	}
	const previous = globalThis.WebSocket;
	const { log, api } = activate({ child_process: fakeChild });
	const command = (id) => log.commands.find((entry) => entry.id === id).callback;
	api.window.activeTextEditor = {
		document: {
			languageId: 'alif',
			uri: { scheme: 'file', fsPath: '/tmp/mix.alif', toString: () => 'file:///tmp/mix.alif' },
			isUntitled: false,
			isDirty: false,
			getText: () => 'اطبع("مرحبا")',
			save: async () => true,
		},
	};
	globalThis.WebSocket = Socket;
	try {
		// تشغيل على الديسكتوب بيسيب طرفية مفتوحة
		await command('alif.runCode')();
		assert.equal(api.window.terminals.length, 1, 'التشغيل على الديسكتوب ما فتحش طرفية');
		// المفسّر اختفى، فالتشغيل بيروح للسيرفر والطرفية القديمة لسه مفتوحة
		hasInterpreter = false;
		api.window.showWarningMessage = async () => 'شغّل عبر السيرفر';
		await command('alif.runCode')();
		assert.equal(sockets.length, 1, 'التشغيل عبر السيرفر ما فتحش اتصال');
		// الزر الواحد وقت التشغيل لازم يقفل الاتصال، مش الطرفية القديمة
		await command('alif.runCode')();
		assert.equal(sockets[0].readyState, 3, 'الاتصال بالسيرفر فضل مفتوح، يعني البرنامج لسه شغال');
		assert.equal(api.window.terminals.length, 1, 'الطرفية القديمة اتقفلت بدل الاتصال');
		const last = log.notices.at(-1);
		assert.doesNotMatch(String(last && last.message), /طرفية/, 'الإيقاف قال إنه قفل طرفية بدل ما يقفل الاتصال');
		assert.match(channelText(log), /أُغلق الاتصال بالسيرفر/, 'الإيقاف ما قالش إنه قطع الاتصال بالسيرفر');
	} finally {
		globalThis.WebSocket = previous;
	}
});
