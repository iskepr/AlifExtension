// اختبارات إضافة ألف. بتشتغل بـ`node --test` من غير أي مكتبات.
//
// الفكرة: الإضافة ملف CommonJS واحد بيتحمّل في المتصفح بـ`new Function(...)`،
// فالاختبار بيحمّله بنفس الطريقة دي مع بديل لوحدة `vscode`، وبيتأكد إن كل حاجة
// المانيفست بيعلنها بتتسجل فعلًا لما الإضافة تشتغل.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createVscode } from './vscode-stub.mjs';

const EXT_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = (...parts) => readFileSync(join(EXT_DIR, ...parts), 'utf8');
const pkg = JSON.parse(read('package.json'));
const contributes = pkg.contributes || {};

const SOURCE = read('src', 'web.js');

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

function activate(extraModules = {}, setup) {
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
	};
	extension.activate(context);
	return { extension, context, log, api };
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
	for (const snippet of contributes.snippets || []) referenced.add(snippet.path);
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

	for (const provider of log.providers) {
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
	let versionOutput = 'alif 0.9.2\n';
	const fakeChild = {
		spawnSync: (name, args, options) => {
			probes.push({ name, args, options });
			return { error: null, stdout: versionOutput };
		},
	};
	const { log, api } = activate({ child_process: fakeChild });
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
	assert.match(bar.text, /0\.9\.2/, 'شريط الحالة مش بيعرض إصدار ألف من المفسّر المحلي');
	assert.match(bar.tooltip, /alif/, 'tooltip شريط الحالة مش بيقول الإصدار جاي منين');
	versionOutput = 'alif 0.9.3\n';
	interpreterChanged();
	assert.match(bar.text, /0\.9\.3/, 'شريط الحالة مش بيتحدث لما مسار المفسّر يتغير');
	versionOutput = 'alif 0.9.2\n';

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
	assert.match(log.notices.at(-1).message, /مش موثوق/, 'مفيش تحذير في مجلد مش موثوق');

	// نسخة VS Code أقدم من 1.56: مفيش `workspace.isTrusted`، فتتعتبر غير موثوقة (مش العكس)
	delete api.workspace.isTrusted;
	const sentBeforeOld = log.terminals[1].sent.length;
	await command('alif.runCode')();
	assert.equal(log.terminals.length, 2, 'من غير workspace.isTrusted الإضافة شغّلت كود على إن المجلد موثوق');
	assert.equal(log.terminals[1].sent.length, sentBeforeOld, 'أمر اتزرع في التيرمنال من غير فحص ثقة');
	assert.match(log.notices.at(-1).message, /1\.56/, 'رسالة النسخة القديمة مش بتوضّح إن VS Code قديم');
	api.workspace.isTrusted = true;

	// متصفح: مفيش تيرمنال، والناتج في لوحة "الف"
	api.env.uiKind = api.UIKind.Web;
	const realWebSocket = globalThis.WebSocket;
	delete globalThis.WebSocket;
	try {
		await command('alif.runCode')();
	} finally {
		globalThis.WebSocket = realWebSocket;
	}
	assert.equal(log.terminals.length, 2, 'مسار المتصفح فتح تيرمنال');
	assert.equal(log.outputs.length, 1, 'مسار المتصفح مفتحش لوحة المخرجات');
	assert.match(log.outputs[0].name, /الف/);
	assert.match(
		log.outputs[0].lines.join('\n'),
		/WebSocket/,
		'رسالة غياب WebSocket مش ظاهرة للمستخدم'
	);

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
	const realSocket = globalThis.WebSocket;
	globalThis.WebSocket = FakeSocket;
	try {
		await webCommand('alif.runCode')();
	} finally {
		globalThis.WebSocket = realSocket;
	}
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
	const snippetEntry = (contributes.snippets || [])[0];
	assert.ok(snippetEntry, 'مفيش snippets معلنة');
	const snippets = JSON.parse(read(snippetEntry.path));

	const names = Object.keys(snippets);
	assert.ok(names.length > 0, 'ملف الـsnippets فاضي');
	for (const name of names) {
		const snippet = snippets[name];
		assert.ok(snippet.prefix, 'الـsnippet ' + name + ' ناقصه prefix');
		assert.ok(snippet.body, 'الـsnippet ' + name + ' ناقصه body');
		const body = Array.isArray(snippet.body) ? snippet.body.join('\n') : String(snippet.body);
		assert.ok(body.trim().length > 0, 'الـsnippet ' + name + ' فاضي');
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
