/*---------------------------------------------------------------------------------------------
 *  الف: دعم لغة الف في VS Code، في الديسكتوب وفي المتصفح.
 *
 *  ملف واحد CommonJS بالعمد: مضيف الإضافة في المتصفح بيحمّل الملف بـ new Function،
 *  و require هناك ما بيعرفش غير vscode، فأي require نسبي أو ES module بيفشل.
 *  نفس الملف main للديسكتوب و browser للويب، وممنوع فيه أي API من Node.
 *--------------------------------------------------------------------------------------------*/

const vscode = require('vscode');

const RTL_SETTING = 'rtlAutoDetect';
const RTL_NOTICE_KEY = 'alif.rtlNoticeShown';

// ---------- أدوات مشتركة ----------

function isWeb() {
	// VS Code في المتصفح بيعرّف نفسه Web، وعلى الديسكتوب Desktop
	return !!(vscode.env && vscode.env.uiKind === vscode.UIKind.Web);
}

function activeEditor() {
	const editor = vscode.window.activeTextEditor;
	return editor && editor.document.languageId === 'alif' ? editor : undefined;
}

// الخيار مسجل لو المحرر مبني بالباتش: ساعتها له قيمة افتراضية منطقية
function rtlSupported(uri) {
	const inspect = vscode.workspace.getConfiguration('editor', uri).inspect(RTL_SETTING);
	return !!inspect && typeof inspect.defaultValue === 'boolean';
}

function rtlEnabled(uri) {
	return vscode.workspace.getConfiguration('editor', uri).get(RTL_SETTING, false) === true;
}

// ---------- التوثيق اللي يظهر عند المرور ----------

const DOCS = {
	دالة: "دالة تحتوي على مجموعة من الأوامر تُنفذ بالتسلسل.\n\nمثال:\n\nدالة مرحبا(اسم)\n\n    اطبع('السلام عليكم')\n\n    ارجع اسم",
	اطبع: "دالة لطباعة النصوص في الطرفية.\n\nمثال: اطبع('مرحبا')",
	ادخل: "دالة لقراءة مدخلات المستخدم.\n\nمثال:\n\nاسم = ادخل('أدخل اسمك: ')",
	اذا: "أداة لتنفيذ شرط معين، فإذا تحقق يتم تنفيذ الشفرة داخلها.\n\nمثال:\n\nاذا س < ص\n\n    اطبع('س أصغر من ص')",
	اواذا:
		"أداة تُستخدم بعد 'اذا' لإضافة شرط جديد يُنفذ في حال لم يتحقق الشرط الأول.\n\nمثال:\n\nاذا س < ص\n\n    اطبع('س أصغر من ص')\n\nاواذا س = ص\n\n    اطبع('س تساوي ص')",
	والا: "أداة تُستخدم مع 'اذا' و 'اواذا' لتنفيذ شفرة معين في حال لم تتحقق أي من الشروط السابقة.\n\nمثال:\n\nاذا س < ص\n\n    اطبع('س أصغر من ص')\n\nوالا\n\n    اطبع('س أكبر من أو يساوي ص')",
	لاجل: "حلقة تكرارية تُستخدم لتنفيذ الشفرة عدة مرات بناءً على نطاق محدد.\n\nمثال:\n\nلاجل ب في مدى(10)\n\n    اطبع(ب)\n\nتتكرر الحلقة من 0 إلى 9 يعني 10 مرات، وتطبع قيمة ب في كل تكرار.",
	ارجع: "دالة تُستخدم داخل الدوال لإرجاع قيمة معينة عند استدعاء الدالة.",
	استمر:
		"تُستخدم داخل الحلقات لتخطي التكرار الحالي والانتقال إلى التكرار التالي.\n\nمثال:\n\nاذا س == 4\n\n    س += 3\n\n    استمر",
	توقف: "تُستخدم داخل الحلقات لإنهاء تنفيذ الحلقة بالكامل عند تحقق شرط معين.\n\nمثال:\n\nاذا س == 4\n\n    س += 3\n\n    توقف",
	بينما:
		"حلقة تكرارية تستمر في التنفيذ طالما تحقق الشرط المحدد.\n\nمثال:\n\nس = 0\n\nبينما س < 5\n\n    اطبع(س)\n\n    س += 1",
	صنف: "يُستخدم لإنشاء كائنات وفق تصاميم محددة (البرمجة الكائنية).\n\nمثال:\n\nصنف شخص\n\n    دالة _تهيئة_(اسم)\n\n        هذا.الاسم = اسم",
	استورد: "يُستخدم لاستيراد مكتبات خارجية.\n\nمثال:\n\nاستورد تاريخ_هجري",
	من: "يُستخدم لاستيراد عنصر معين من مكتبة.\n\nمثال:\n\nاستورد غفوة من وقت",
	نوع: "دالة تُستخدم لمعرفة نوع المتغير.\n\nمثال:\n\nاطبع(نوع(5))",
	صحيح: "دالة لتحويل النص إلى عدد صحيح.\n\nمثال:\n\nرقم = صحيح('123')",
	عشري: "دالة لتحويل النص إلى عدد عشري (كسري).\n\nمثال:\n\nرقم = عشري('12.34')",
	نص: "دالة لتحويل أي قيمة إلى نص.\n\nمثال:\n\nاطبع(نص(123))",
	طول: "ترجع عدد عناصر النص أو المصفوفة.\n\nمثال:\n\nاطبع(طول('الف'))",
	مدى: "تُنشئ مدى من الأرقام يُستخدم في الحلقات.\n\nمثال:\n\nلاجل ب في مدى(0, 10)",
	نهاية: "تُستخدم لإغلاق بلوك صراحةً عند الحاجة.",
	حاول: "تُستخدم لتجربة شفرة قد يحدث فيها خطأ.\n\nمثال:\n\nحاول\n\n    اطبع(1)\n\nخلل\n\n    اطبع('حصل خطأ')",
	خلل: "تُنفذ لو حصل خطأ داخل 'حاول'.",
	".اضف":
		"يُستخدم لإضافة عنصر جديد إلى المصفوفة.\n\nمثال:\n\nمصفوفة = [4, 'سلام']\n\nمصفوفة.اضف(5)\n\nالنتيجة: [4, 'سلام', 5]",
	".امسح":
		"يُستخدم لحذف عنصر معين من المصفوفة.\n\nمثال:\n\nمصفوفة = [4, 'سلام', 5]\n\nمصفوفة.امسح(5)\n\nالنتيجة: [4, 'سلام']",
	".ادرج":
		"يُستخدم لإضافة عنصر في موقع معين داخل المصفوفة.\n\nمثال:\n\nمصفوفة = [4, 'سلام']\n\nمصفوفة.ادرج(1, 'صح')\n\nالنتيجة: [4, 'صح', 'سلام']",
	".مفاتيح":
		"تُستخدم لاسترجاع مفاتيح الكائن (الفهرس).\n\nمثال:\n\nس = {'أ': 5, 'ب': 7, 'ت': 9}\n\nاطبع(س.مفاتيح())",
	".هذا": "يشير إلى الكائن الحالي داخل الصنف.",
	احذف: "يُستخدم لحذف متغير من الذاكرة.\n\nمثال:\n\nس = 5\n\nاحذف س",
	"+": "عملية حسابية تُستخدم للجمع بين قيمتين.\n\nمثال: 1 + 2 = 3",
	"-": "عملية حسابية تُستخدم للطرح بين قيمتين.\n\nمثال: 9 - 3 = 6",
	"*": "عملية حسابية تُستخدم للضرب بين قيمتين.\n\nمثال: 2 * 8 = 16",
	"\\": "عملية حسابية تُستخدم للقسمة بين قيمتين.\n\nمثال: 9 \\ 3 = 3",
	"\\\\": "عملية حسابية تُستخدم لإيجاد باقي القسمة.\n\nمثال: 8 \\\\ 5 = 3",
	"\\*": "عملية حسابية تُستخدم لإيجاد ناتج القسمة بدون باقي.\n\nمثال: 8 \\* 3 = 2",
	"^": "عملية حسابية تُستخدم لإيجاد القوة.\n\nمثال: 4 ^ 2 = 16",
	"\\^": "عملية حسابية تُستخدم لإيجاد الجذر.\n\nمثال: \\^ 4 = 2",
	"==": "عملية مقارنة تُستخدم للتحقق من التساوي بين قيمتين.\n\nمثال: 9 == 9",
	"!=": "عملية مقارنة تُستخدم للتحقق من عدم التساوي بين قيمتين.\n\nمثال: 9 != 9",
	">": "عملية مقارنة تُستخدم للتحقق إذا كانت القيمة الأولى أكبر من الثانية.\n\nمثال: 3 > 6",
	"<": "عملية مقارنة تُستخدم للتحقق إذا كانت القيمة الأولى أصغر من الثانية.\n\nمثال: 6 < 9",
	">=": "عملية مقارنة تُستخدم للتحقق إذا كانت القيمة الأولى أكبر من أو تساوي الثانية.\n\nمثال: 6 >= 6",
	"<=": "عملية مقارنة تُستخدم للتحقق إذا كانت القيمة الأولى أصغر من أو تساوي الثانية.\n\nمثال: 9 <= 3",
	و: "عملية منطقية تُستخدم لربط شرطين بحيث يكون الناتج صحيحًا إذا تحقق الشرطان.\n\nمثال: صح و صح",
	او: "عملية منطقية تُستخدم لربط شرطين بحيث يكون الناتج صحيحًا إذا تحقق أحد الشرطين.\n\nمثال: صح او خطأ",
	ليس: "عملية منطقية تُستخدم لعكس قيمة شرط معين.\n\nمثال: ليس خطأ",
	"=": "تُستخدم لإسناد قيمة إلى متغير.\n\nمثال: س = 9",
	"+=": "تُستخدم لإعادة الإسناد بإضافة قيمة معينة للمتغير.\n\nمثال: س += 5",
	"-=": "تُستخدم لإعادة الإسناد بطرح قيمة معينة من المتغير.\n\nمثال: س -= 3",
	"*=": "تُستخدم لإعادة الإسناد بضرب قيمة معينة في المتغير.\n\nمثال: س *= 2",
	"\\=": "تُستخدم لإعادة الإسناد بقسمة قيمة معينة على المتغير.\n\nمثال: س \\= 7",
	"^=": "تُستخدم لإعادة الإسناد برفع المتغير إلى قوة معينة.\n\nمثال: س ^= 3",
	"\\*=": "تُستخدم لإعادة الإسناد بإيجاد ناتج القسمة بدون باقي.\n\nمثال: س \\*= 7",
	"\\\\=": "تُستخدم لإعادة الإسناد بإيجاد باقي القسمة.\n\nمثال: س \\\\= 9",
	في: "تُستخدم للتحقق من وجود عنصر ضمن مجموعة، أو للمرور على عناصرها.\n\nمثال: 7 في [3, 2, 9]",
	عام: "تُستخدم لجعل متغير عام داخل نطاق معين.\n\nمثال: عام عدد",
	اصل: "تُستخدم للإشارة إلى الصنف الأب في حالة الوراثة.\n\nمثال: اصل()._تهيئة_(المعاملات)",
	غفوة: "تُستخدم لتأخير تنفيذ الشفرة لفترة زمنية معينة.\n\nمثال: غفوة(2) # تأخير لمدة ثانيتين",
	الوقت: "مكتبة الوقت: الوقت.الوقت() ترجع الوقت الحالي بالثواني.",
	الرياضيات: "مكتبة رياضية: جيب، تجيب، ظل.\n\nمثال:\n\nاستورد جيب من الرياضيات",
	صح: "القيمة الصحيحة.",
	خطأ: "القيمة غير الصحيحة.",
	خطا: "القيمة غير الصحيحة.",
};

// أسماء الدوال بتتكتب بأشكال مختلفة: .اضف / مفاتيح / الوقت()
function hoverContentFor(word) {
	return DOCS['.' + word] || DOCS[word + '()'] || DOCS['.' + word + '()'] || DOCS[word];
}

function registerHoverProvider() {
	return vscode.languages.registerHoverProvider('alif', {
		provideHover(document, position) {
			const wordRange = document.getWordRangeAtPosition(position);
			if (!wordRange) {
				return undefined;
			}
			const word = document.getText(wordRange);
			const content = hoverContentFor(word);
			if (!content) {
				return undefined;
			}
			const md = new vscode.MarkdownString(
				`**${word}**\n\n${content}\n\n[الوثائق](https://aliflang.org/)`
			);
			md.isTrusted = false;
			return new vscode.Hover(md, wordRange);
		},
	});
}

// ---------- مساعدة التوقيع ----------

const SIGNATURES = {
	اطبع: { label: 'اطبع(القيمة)', params: ['القيمة المطلوب طباعتها'] },
	ادخل: { label: 'ادخل(الرسالة)', params: ['الرسالة اللي تظهر للمستخدم'] },
	مدى: { label: 'مدى(النهاية) أو مدى(البداية, النهاية)', params: ['البداية', 'النهاية'] },
	نوع: { label: 'نوع(القيمة)', params: ['القيمة'] },
	طول: { label: 'طول(القيمة)', params: ['النص أو المصفوفة'] },
	نص: { label: 'نص(القيمة)', params: ['القيمة'] },
	صحيح: { label: 'صحيح(القيمة)', params: ['النص أو الرقم'] },
	عشري: { label: 'عشري(القيمة)', params: ['النص أو الرقم'] },
	غفوة: { label: 'غفوة(الثواني)', params: ['عدد الثواني'] },
	'الوقت.الوقت': { label: 'الوقت.الوقت()', params: [] },
};

function registerSignatureHelp() {
	return vscode.languages.registerSignatureHelpProvider(
		'alif',
		{
			provideSignatureHelp(document, position) {
				// اسم الدالة اللي قبل القوس الأخير في نفس السطر
				const line = document.lineAt(position.line).text.slice(0, position.character);
				const match = /([\u0600-\u06FFA-Za-z_][\u0600-\u06FFA-Za-z0-9_.]*)\s*\(([^()]*)$/.exec(line);
				if (!match) {
					return undefined;
				}
				const full = match[1];
				const last = full.split('.').pop();
				const signature = SIGNATURES[full] || SIGNATURES[last];
				if (!signature) {
					return undefined;
				}
				const info = new vscode.SignatureInformation(
					signature.label,
					new vscode.MarkdownString(DOCS[last] || DOCS['.' + last] || '')
				);
				info.parameters = signature.params.map((p) => new vscode.ParameterInformation(p));
				const help = new vscode.SignatureHelp();
				help.signatures = [info];
				help.activeSignature = 0;
				help.activeParameter = Math.min(
					(match[2].match(/,/g) || []).length,
					Math.max(signature.params.length - 1, 0)
				);
				return help;
			},
		},
		'(',
		','
	);
}

// ---------- التنسيق ----------

// تنسيق آمن: بيشيل المسافات في آخر السطور ويضغط السطور الفاضية، وبيتكرر بنفس النتيجة
function provideDocumentFormattingEdits(document) {
	const text = document.getText();
	const endsWithNewline = /\r?\n$/.test(text);
	const lines = text.split(/\r?\n/);
	const out = [];
	let blanks = 0;

	for (const line of lines) {
		const trimmed = line.replace(/[ \t]+$/, '');
		if (trimmed.trim() === '') {
			blanks++;
			if (blanks > 1) {
				continue;
			}
			out.push('');
			continue;
		}
		blanks = 0;
		out.push(trimmed);
	}
	while (out.length && out[out.length - 1] === '') {
		out.pop();
	}

	const formatted = out.join('\n') + (endsWithNewline ? '\n' : '');
	if (formatted === text) {
		return [];
	}
	const full = new vscode.Range(document.positionAt(0), document.positionAt(text.length));
	return [vscode.TextEdit.replace(full, formatted)];
}

function registerFormatter() {
	return vscode.languages.registerDocumentFormattingEditProvider('alif', {
		provideDocumentFormattingEdits,
	});
}

function registerFormatCommand() {
	return vscode.commands.registerCommand('alif.formatDocument', async () => {
		if (!activeEditor()) {
			vscode.window.showInformationMessage('افتح ملف الف الأول.');
			return;
		}
		await vscode.commands.executeCommand('editor.action.formatDocument');
	});
}

// ---------- الإكمال ----------

const WORD_PATTERN = /[\u0600-\u06FFa-zA-Z_][\u0600-\u06FFa-zA-Z0-9_]*/g;

// كلمات الملف محفوظة لحد ما الملف يتغير، عشان ما نمرش على النص في كل حرف
const wordCache = new Map();

function documentWords(document) {
	const key = document.uri.toString() + ':' + document.version;
	const cached = wordCache.get(key);
	if (cached) {
		return cached;
	}
	const text = document.getText();
	const words = Array.from(new Set(text.match(WORD_PATTERN) || []));
	const variables = new Set();
	for (const line of text.split(/\r?\n/)) {
		const match = /^([\u0600-\u06FFa-zA-Z_][\u0600-\u06FFa-zA-Z0-9_]*)\s*=/.exec(line.trim());
		if (match) {
			variables.add(match[1]);
		}
	}
	const result = { words, variables };
	if (wordCache.size > 40) {
		wordCache.clear();
	}
	wordCache.set(key, result);
	return result;
}

function registerWordCompletion() {
	return vscode.languages.registerCompletionItemProvider('alif', {
		provideCompletionItems(document) {
			const { words, variables } = documentWords(document);
			const items = words.map((word) => {
				const item = new vscode.CompletionItem(word, vscode.CompletionItemKind.Text);
				if (variables.has(word)) {
					item.kind = vscode.CompletionItemKind.Variable;
				}
				return item;
			});
			// كلمات اللغة نفسها، مش كلمات الملف بس
			for (const keyword of Object.keys(DOCS)) {
				if (/^[.\s]/.test(keyword) || /[+*/\\^=<>!]/.test(keyword)) {
					continue;
				}
				const item = new vscode.CompletionItem(keyword, vscode.CompletionItemKind.Keyword);
				item.documentation = new vscode.MarkdownString(DOCS[keyword]);
				items.push(item);
			}
			return items;
		},
	});
}

function registerAutoImport(context) {
	const importsMap = {
		الوقت: 'استورد الوقت',
		غفوة: 'استورد غفوة من وقت',
		تاريخ: 'استورد تاريخ',
		ظل: 'استورد ظل من الرياضيات',
		جيب: 'استورد جيب من الرياضيات',
		تجيب: 'استورد تجيب من الرياضيات',
	};

	context.subscriptions.push(
		vscode.languages.registerCompletionItemProvider(
			'alif',
			{
				provideCompletionItems(document) {
					const suggestions = [];
					const text = document.getText();

					for (const func in importsMap) {
						const completion = new vscode.CompletionItem(
							func,
							vscode.CompletionItemKind.Function
						);
						completion.insertText = func + '()';
						completion.detail = 'مع ' + importsMap[func];

						if (!text.includes(importsMap[func])) {
							completion.additionalTextEdits = [
								vscode.TextEdit.insert(
									new vscode.Position(0, 0),
									importsMap[func] + '\n'
								),
							];
						}

						suggestions.push(completion);
					}

					return suggestions;
				},
			},
			'.'
		)
	);
}

// ---------- التشخيصات ----------

const BLOCK_OPENERS = ['دالة', 'اذا', 'اواذا', 'والا', 'بينما', 'لاجل', 'صنف', 'حاول', 'خلل'];
const DEDENT_KEYWORDS = ['والا', 'اواذا', 'خلل', 'نهاية'];

function startsWithKeyword(line, keywords) {
	const trimmed = line.trim();
	return keywords.some(
		(k) =>
			trimmed === k ||
			trimmed.startsWith(k + ' ') ||
			trimmed.startsWith(k + '(') ||
			trimmed.startsWith(k + ':')
	);
}

function indentOf(line) {
	return line.length - line.trimStart().length;
}

function computeDiagnostics(document) {
	const diagnostics = [];
	const lines = document.getText().split(/\r?\n/);

	for (let i = 0; i < lines.length; i++) {
		const line = lines[i];
		const trimmed = line.trim();
		if (!trimmed || trimmed.startsWith('#')) {
			continue;
		}
		if (!startsWithKeyword(line, BLOCK_OPENERS)) {
			continue;
		}
		// السطر اللي بعد فاتحة البلوك لازم يكون متزحزح، إلا لو البلوك فاضي
		let next = i + 1;
		while (next < lines.length && lines[next].trim() === '') {
			next++;
		}
		if (next >= lines.length) {
			continue;
		}
		const nextLine = lines[next];
		if (startsWithKeyword(nextLine, DEDENT_KEYWORDS)) {
			continue;
		}
		if (indentOf(nextLine) <= indentOf(line)) {
			diagnostics.push(
				new vscode.Diagnostic(
					new vscode.Range(next, 0, next, nextLine.length),
					`السطر اللي بعد "${trimmed.split(/[\s(]/)[0]}" لازم يكون متزحزح جوه البلوك`,
					vscode.DiagnosticSeverity.Warning
				)
			);
		}
	}
	return diagnostics;
}

function registerDiagnostics(context) {
	const collection = vscode.languages.createDiagnosticCollection('alif');
	context.subscriptions.push(collection);

	const timers = new Map();
	const run = (document) => {
		if (document.languageId !== 'alif') {
			return;
		}
		if (document.lineCount > 20000) {
			collection.delete(document.uri);
			return;
		}
		collection.set(document.uri, computeDiagnostics(document));
	};
	// مستنية 250 مللي بعد آخر تعديل، عشان الكتابة السريعة ما تعملش حساب لكل حرف
	const schedule = (document) => {
		const key = document.uri.toString();
		const pending = timers.get(key);
		if (pending) {
			clearTimeout(pending);
		}
		timers.set(
			key,
			setTimeout(() => {
				timers.delete(key);
				run(document);
			}, 250)
		);
	};

	context.subscriptions.push(
		new vscode.Disposable(() => {
			for (const pending of timers.values()) {
				clearTimeout(pending);
			}
			timers.clear();
		}),
		vscode.workspace.onDidChangeTextDocument((event) => schedule(event.document)),
		vscode.workspace.onDidOpenTextDocument((document) => run(document)),
		vscode.workspace.onDidCloseTextDocument((document) => collection.delete(document.uri))
	);

	if (vscode.window.activeTextEditor) {
		run(vscode.window.activeTextEditor.document);
	}
}

// ---------- الاتجاه من اليمين لليسار ----------

// النسخة العادية من VS Code ما فيهاش editor.rtlAutoDetect، فالمعاينة هي البديل
function registerRtlCommand() {
	return vscode.commands.registerCommand('rtl-alif.rtl', async () => {
		const uri = vscode.window.activeTextEditor && vscode.window.activeTextEditor.document.uri;
		if (!rtlSupported(uri)) {
			vscode.window.showInformationMessage(
				'اتجاه النص لكل سطر محتاج نسخة المحرر المعدّلة. استخدم "معاينة من اليمين لليسار" بدالها.'
			);
			return;
		}

		const config = vscode.workspace.getConfiguration('editor', uri);
		const current = rtlEnabled(uri);
		try {
			await config.update(RTL_SETTING, !current, vscode.ConfigurationTarget.Global);
			vscode.window.showInformationMessage(
				!current
					? 'اتفعل اتجاه النص من اليمين لليسار للأسطر العربي.'
					: 'اتقفل اتجاه النص من اليمين لليسار.'
			);
		} catch (error) {
			vscode.window.showErrorMessage(`مش قادر أغير الإعداد: ${error}`);
		}
	});
}

function escapeHtml(text) {
	return text
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;');
}

function previewHtml(document) {
	const lines = document.getText().split(/\r?\n/);
	const body = lines
		.map((line) => {
			const html = escapeHtml(line);
			// dir=auto بيخلي السطر العربي من اليمين والإنجليزي من الشمال، سطر بسطر
			return `<div class="line" dir="auto">${html || '&nbsp;'}</div>`;
		})
		.join('\n');
	return `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline';">
<style>
	body { margin: 0; padding: 16px 20px; background: #1e1e1e; color: #d4d4d4;
		font-family: 'MiSans Arabic', 'DejaVu Sans Mono', 'Noto Sans Mono', 'Liberation Mono', Consolas, monospace;
		font-size: 15px; line-height: 1.6; }
	.line { white-space: pre-wrap; text-align: start; }
</style>
</head>
<body>
${body}
</body>
</html>`;
}

function registerRtlPreview(context) {
	return vscode.commands.registerCommand('alif.previewRtl', () => {
		const editor = activeEditor();
		if (!editor) {
			vscode.window.showInformationMessage('افتح ملف الف الأول.');
			return;
		}
		const document = editor.document;
		const panel = vscode.window.createWebviewPanel(
			'alifRtlPreview',
			'الف: من اليمين لليسار',
			{ viewColumn: vscode.ViewColumn.Beside, preserveFocus: true },
			{ enableScripts: false, retainContextWhenHidden: true }
		);
		const render = () => {
			panel.webview.html = previewHtml(document);
		};
		render();

		let timer = null;
		const sub = vscode.workspace.onDidChangeTextDocument((event) => {
			if (event.document !== document) {
				return;
			}
			if (timer) {
				clearTimeout(timer);
			}
			timer = setTimeout(render, 150);
		});
		panel.onDidDispose(() => {
			if (timer) {
				clearTimeout(timer);
			}
			sub.dispose();
		});
		context.subscriptions.push(panel);
	});
}

// ---------- التشغيل ----------

let terminal = null;

function registerRunCommand() {
	return vscode.commands.registerCommand('alif.runCode', async () => {
		const editor = activeEditor();
		if (!editor) {
			vscode.window.showInformationMessage('افتح ملف الف الأول.');
			return;
		}
		if (vscode.workspace.isTrusted === false) {
			vscode.window.showWarningMessage(
				'الإضافة مش بتشغّل كود في مجلد مش موثوق. وثّق المجلد (Trust) الأول وبعدين شغّل.'
			);
			return;
		}
		if (isWeb()) {
			await runInBrowser(editor);
			return;
		}
		await runOnDesktop(editor);
	});
}

// على الديسكتوب: مفسّر محلي، ومفيش رجوع صامت للسيرفر لو مش موجود
async function runOnDesktop(editor) {
	const document = editor.document;
	if (document.uri.scheme !== 'file') {
		vscode.window.showInformationMessage(
			'المستند ده مش ملف على القرص، فمينفعش يتشغّل بالمفسّر المحلي. احفظه في ملف الأول.'
		);
		return;
	}
	// المفسّر بيقرا الملف من القرص، فالتعديلات اللي لسه ما اتحفظتش لازم تتحفظ الأول
	if (document.isUntitled || document.isDirty) {
		const saved = await document.save();
		if (!saved) {
			return;
		}
	}
	const exe = findInterpreter();
	if (!exe) {
		const choice = await vscode.window.showWarningMessage(
			'مفيش مفسّر الف على الجهاز. حدّد مساره في الإعداد alif.interpreterPath، أو شغّل على سيرفر التشغيل.',
			'افتح الإعداد',
			'شغّل عبر السيرفر'
		);
		if (choice === 'افتح الإعداد') {
			vscode.commands.executeCommand('workbench.action.openSettings', 'alif.interpreterPath');
		} else if (choice === 'شغّل عبر السيرفر') {
			await runInBrowser(editor);
		}
		return;
	}
	// المستخدم ممكن يقفل التيرمنال، فبنفتح واحد جديد بدل ما نستخدم اللي اتقفل
	if (terminal && vscode.window.terminals.indexOf(terminal) === -1) {
		terminal = null;
	}
	if (!terminal) {
		terminal = vscode.window.createTerminal('الف');
	}
	terminal.show();
	terminal.sendText(shellQuote(exe) + ' ' + shellQuote(document.uri.fsPath));
}

// اقتباس آمن لمعاملات الشل: cmd بندبل علامة التنصيص، وباورشل بيلفّ بعلامة واحدة، وشل POSIX كمان
function shellQuote(value) {
	const text = String(value);
	const shell = String((vscode.env && vscode.env.shell) || '').toLowerCase();
	if (/pwsh|powershell/.test(shell)) {
		return "'" + text.replace(/'/g, "''") + "'";
	}
	if (/cmd(\.exe)?$/.test(shell)) {
		return '"' + text.replace(/"/g, '""') + '"';
	}
	return "'" + text.replace(/'/g, "'\\''") + "'";
}

// المفسّر المحلي: الإعداد الأول، وبعده أسماء الأداة المعروفة على PATH
function findInterpreter() {
	const configured = vscode.workspace.getConfiguration('alif').get('interpreterPath', 'alif') || 'alif';
	const names = [configured];
	for (const name of ['alif', 'aliflang', 'alif-lang', 'alef', 'Alef']) {
		if (names.indexOf(name) === -1) {
			names.push(name);
		}
	}
	let spawnSync = null;
	try {
		// الديسكتوب بس: في المتصفح require مش عارف غير vscode فبيمسك هنا
		spawnSync = require('child_process').spawnSync;
	} catch (error) {
		return null;
	}
	for (const name of names) {
		try {
			const probe = spawnSync(name, ['--version'], { timeout: 4000, windowsHide: true });
			if (probe && !probe.error) {
				return name;
			}
		} catch (error) {
			// جرب الاسم اللي بعده
		}
	}
	return null;
}

// ---------- التشغيل في المتصفح ----------

const PLAYGROUND_URL = 'wss://alif-playground.onrender.com';
const PLAYGROUND_TRIES = 4;
const PLAYGROUND_RETRY_MS = 3000;
const INPUT_GUARD = 'ادخل';

let playgroundSocket = null;
let playgroundBusy = false;
let playgroundRuns = 0;
let runGeneration = 0;

// اللوحة: مخرج البرنامج بس، من غير فواصل ولا هيدر. لوحة عادية مش تيرمنال،
// لأن تيرمنال VS Code بيرسم العربي بالترتيب المنطقي من غير bidi فيطلع مقلوب.
const ERROR_MARK = '\u2716 ';
const ECHO_LINE = /^\s*-{3,}\s*$/;

let outputChannel = null;

function playgroundChannel() {
	if (!outputChannel) {
		outputChannel = vscode.window.createOutputChannel('الف');
	}
	return {
		append: (text) => outputChannel.append(String(text)),
		appendLine: (text) => outputChannel.appendLine(String(text)),
		error: (text) => outputChannel.appendLine(ERROR_MARK + String(text)),
		clear: () => outputChannel.clear(),
		show: () => outputChannel.show(true),
		dispose: () => outputChannel.dispose()
	};
}

// السيرفر على خطة مجانية وبيصحى بعد سكون، فأول اتصال بياخد وقت: بنستنى ونعيد بدل ما نفشل فورًا
function connectPlayground(output) {
	if (typeof WebSocket === 'undefined') {
		return Promise.reject(new Error('WebSocket مش متاح في البيئة دي'));
	}
	return new Promise((resolve, reject) => {
		let tries = 0;
		const attempt = () => {
			tries += 1;
			let settled = false;
			const socket = new WebSocket(PLAYGROUND_URL);
			socket.onopen = () => {
				settled = true;
				resolve(socket);
			};
			const retry = () => {
				if (settled) {
					return;
				}
				settled = true;
				try {
					socket.close();
				} catch (error) {
					// المقبس اللي فشل أصلاً مقفول
				}
				if (tries >= PLAYGROUND_TRIES) {
					reject(new Error('connect'));
					return;
				}
				setTimeout(attempt, PLAYGROUND_RETRY_MS);
			};
			socket.onerror = retry;
			socket.onclose = retry;
		};
		attempt();
	});
}

function setRunning(running) {
	playgroundBusy = running;
	vscode.commands.executeCommand('setContext', 'alif.running', running);
}

function closePlayground() {
	if (playgroundSocket) {
		const socket = playgroundSocket;
		playgroundSocket = null;
		socket.onmessage = null;
		socket.onclose = null;
		socket.onerror = null;
		try {
			socket.close();
		} catch (error) {
			// مقفول خلاص
		}
	}
}

function finishRun(output, notice, exitCode) {
	closePlayground();
	setRunning(false);
	if (notice) {
		output.error(notice);
	}
	if (typeof exitCode === 'number' && exitCode !== 0) {
		output.error('كود الخروج: ' + exitCode);
	}
}

// البروتوكول مالوش أمر إيقاف، فالإيقاف عندنا معناه نقفل الاتصال بس
function stopRun() {
	const output = playgroundChannel();
	if (!playgroundBusy) {
		vscode.window.showInformationMessage('مفيش برنامج شغال دلوقتي.');
		return;
	}
	runGeneration += 1;
	finishRun(output, 'اتقفل الاتصال. البرنامج بيكمل على السيرفر لحد ما يخلص، مفيش أمر إيقاف في بروتوكول التشغيل.');
}

function markErrorLine(editor, text) {
	if (!editor) {
		return;
	}
	// السطر اللي في أول الرسالة بيطلع 0 في أخطاء النسق، فبنرجع لرقم السطر اللي جوه الأقواس
	const direct = /السطر\s*(\d+)/.exec(text);
	const tuple = /\.alif'\s*,\s*(\d+)\s*,\s*(\d+)/.exec(text);
	const number = direct && Number(direct[1]) > 0 ? Number(direct[1]) : tuple ? Number(tuple[1]) : 0;
	if (!number) {
		return;
	}
	const line = number - 1;
	if (!(line >= 0 && line < editor.document.lineCount)) {
		return;
	}
	const decoration = vscode.window.createTextEditorDecorationType({ isWholeLine: true, backgroundColor: 'rgba(255, 80, 80, 0.18)' });
	editor.setDecorations(decoration, [new vscode.Range(line, 0, line, 0)]);
	setTimeout(() => decoration.dispose(), 6000);
	const position = new vscode.Position(line, 0);
	editor.selection = new vscode.Selection(position, position);
	editor.revealRange(new vscode.Range(position, position), vscode.TextEditorRevealType.InCenterIfOutsideViewport);
}

function askForInput() {
	vscode.window
		.showInputBox({ prompt: 'البرنامج مستني إدخال', placeHolder: 'اكتب سطر واحد' })
		.then((value) => {
			if (playgroundSocket && playgroundSocket.readyState === 1) {
				playgroundSocket.send(JSON.stringify({ type: 'input', text: value == null ? '' : value }));
			}
		});
}

// السيرفر بيبعت سطر صدى فيه اسم الملف والتوقيت، وبنشيله عشان اللوحة تفضل مخرج البرنامج بس
function stripEcho(text) {
	if (!text) {
		return text;
	}
	return text
		.split(/(?<=\n)/)
		.filter((line) => !ECHO_LINE.test(line.replace(/\r?\n$/, '')))
		.join('');
}

function handleFrame(raw, editor, output, source) {
	let frame;
	try {
		frame = JSON.parse(raw);
	} catch (error) {
		output.append(String(raw));
		return;
	}
	const text = frame && frame.text != null ? String(frame.text) : '';
	if (frame.type === 'output') {
		const clean = stripEcho(text);
		if (clean) {
			output.append(clean);
		}
		// ادخل() بييجي كإطار output من غير سطر جديد، وبنستنى رد المستخدم
		if (source.indexOf(INPUT_GUARD) !== -1 && text && !/\n$/.test(text)) {
			askForInput();
		}
		return;
	}
	if (frame.type === 'error') {
		output.error(text);
		markErrorLine(editor, text);
		return;
	}
	if (frame.type === 'done') {
		const code = frame.exitCode != null ? Number(frame.exitCode) : frame.code != null ? Number(frame.code) : 0;
		finishRun(output, '', code);
	}
}

async function runInBrowser(editor) {
	const output = playgroundChannel();
	output.show(true);
	if (playgroundBusy) {
		output.appendLine('فيه برنامج شغال بالفعل. اضغط إيقاف الأول.');
		return;
	}
	output.clear();
	setRunning(true);
	playgroundRuns += 1;
	const generation = ++runGeneration;
	try {
		if (!playgroundSocket || playgroundSocket.readyState > 1) {
			playgroundSocket = await connectPlayground(output);
		}
	} catch (error) {
		if (String((error && error.message) || error).indexOf('WebSocket') !== -1) {
			finishRun(output, 'البيئة دي ما فيهاش WebSocket، فالتشغيل عبر السيرفر مش متاح فيها. شغّل المفسّر المحلي.');
			return;
		}
		finishRun(output, 'مش قادر أوصل بسيرفر التشغيل بعد ' + PLAYGROUND_TRIES + ' محاولات. اتأكد من الإنترنت وجرب تاني.');
		return;
	}
	if (generation !== runGeneration) {
		// المستخدم ضغط إيقاف وهو لسه بيحاول يتصل، فمفيش حاجة تتبعت
		return;
	}
	const socket = playgroundSocket;
	const source = editor.document.getText();
	socket.onmessage = (event) => handleFrame(event.data, editor, output, source);
	socket.onclose = () => {
		playgroundSocket = null;
		if (playgroundBusy) {
			finishRun(output, 'الاتصال بالسيرفر اتقطع قبل ما البرنامج يخلص.');
		}
	};
	socket.send(JSON.stringify({ type: 'run', code: source }));
}

function registerStopCommand() {
	return vscode.commands.registerCommand('alif.stopRun', () => stopRun());
}

// ---------- مثال ----------

const SAMPLE = `# مثال بلغة الف
اطبع("السلام عليكم يا عالم")

دالة مرحبا(اسم):
    اطبع("أهلاً يا " + اسم)
    ارجع صح

مرحبا("محمد")

س = 0
بينما س < 3:
    اطبع("العدد:")
    اطبع(س)
    س += 1

اذا س == 3:
    اطبع("تم")
والا:
    اطبع("لسه")

# السطر اللي تحت إنجليزي، لازم يفضل من الشمال لليمين
اطبع("const total = 1 + 2;")
`;

function registerSampleCommand() {
	return vscode.commands.registerCommand('alif.openSample', async () => {
		const document = await vscode.workspace.openTextDocument({ language: 'alif', content: SAMPLE });
		await vscode.window.showTextDocument(document, { preview: false });
	});
}

// ---------- اتجاه النص لكل سطر، من غير باتش المحرر ----------

// VS Code بيحط قيمة textDecoration جوه قاعدة CSS زي ما هي، فاللي بعد الفاصلة المنقوطة
// بيتنفذ كـCSS عادي على السطر كله: اتجاه rtl ومحاذاة يمين. و unicode-bidi: plaintext
// عشان الأرقام والكود اللاتيني يفضلوا بترتيبهم الصح جوه السطر العربي.
const RTL_TEXT_CSS = 'none; direction: rtl; text-align: right;';
const ARABIC_LETTER = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/;

function rtlTextOptions(uri) {
	const config = vscode.workspace.getConfiguration('alif', uri);
	return {
		on: config.get('rtlText', true) === true,
		everywhere: config.get('rtlTextAllFiles', false) === true
	};
}

function rtlTextApplies(uri, languageId) {
	// المحرر المعدّل (ألف) بيعمل الاتجاه بنفسه وبشكل صح مع المؤشر، فمنعرضش الاتنين مع بعض
	if (rtlSupported(uri)) {
		return false;
	}
	const { on, everywhere } = rtlTextOptions(uri);
	return on && (everywhere || languageId === 'alif');
}

function registerRtlText(context) {
	const decoration = vscode.window.createTextEditorDecorationType({
		isWholeLine: true,
		textDecoration: RTL_TEXT_CSS
	});
	context.subscriptions.push(decoration);

	const timers = new Map();
	const apply = (editor) => {
		if (!editor) {
			return;
		}
		const document = editor.document;
		if (!rtlTextApplies(document.uri, document.languageId)) {
			editor.setDecorations(decoration, []);
			return;
		}
		const ranges = [];
		for (let i = 0; i < document.lineCount; i++) {
			const line = document.lineAt(i);
			if (ARABIC_LETTER.test(line.text)) {
				ranges.push(new vscode.Range(i, 0, i, line.text.length));
			}
		}
		editor.setDecorations(decoration, ranges);
	};

	const schedule = (editor) => {
		if (!editor) {
			return;
		}
		const key = editor.document.uri.toString();
		clearTimeout(timers.get(key));
		timers.set(key, setTimeout(() => {
			timers.delete(key);
			apply(editor);
		}, 60));
	};

	const applyAll = () => {
		for (const editor of vscode.window.visibleTextEditors) {
			apply(editor);
		}
	};

	if (vscode.window.activeTextEditor) {
		schedule(vscode.window.activeTextEditor);
	}
	context.subscriptions.push(
		vscode.window.onDidChangeActiveTextEditor((editor) => schedule(editor)),
		vscode.window.onDidChangeVisibleTextEditors(() => applyAll()),
		vscode.workspace.onDidChangeTextDocument((event) => {
			for (const editor of vscode.window.visibleTextEditors) {
				if (editor.document === event.document) {
					schedule(editor);
				}
			}
		}),
		vscode.workspace.onDidChangeConfiguration((event) => {
			if (event.affectsConfiguration('alif.rtlText') || event.affectsConfiguration('alif.rtlTextAllFiles')) {
				applyAll();
			}
		}),
		vscode.commands.registerCommand('alif.toggleRtlText', async () => {
			const config = vscode.workspace.getConfiguration('alif');
			const now = config.get('rtlText', true) === true;
			await config.update('rtlText', !now, vscode.ConfigurationTarget.Global);
			vscode.window.showInformationMessage(now ? 'اتجاه النص لكل سطر اتوقف.' : 'اتجاه النص لكل سطر اشتغل.');
		})
	);
}

// ---------- شريط الحالة ----------

function registerStatusBar(context) {
	const item = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
	context.subscriptions.push(item);

	const update = () => {
		const editor = vscode.window.activeTextEditor;
		if (!editor || editor.document.languageId !== 'alif') {
			item.hide();
			return;
		}
		const uri = editor.document.uri;
		if (rtlSupported(uri)) {
			item.text = rtlEnabled(uri) ? '$(arrow-swap) RTL' : '$(circle-slash) RTL';
			item.tooltip = rtlEnabled(uri)
				? 'اتجاه النص لكل سطر مفعّل. اضغط لإيقافه.'
				: 'اتجاه النص لكل سطر متوقف. اضغط لتشغيله.';
			item.command = 'rtl-alif.rtl';
		} else {
			item.text = '$(eye) RTL معاينة';
			item.tooltip =
				'النسخة دي من المحرر ما فيهاش اتجاه النص لكل سطر. اضغط لفتح معاينة من اليمين لليسار.';
			item.command = 'alif.previewRtl';
		}
		item.show();
	};

	update();
	context.subscriptions.push(
		vscode.window.onDidChangeActiveTextEditor(update),
		vscode.workspace.onDidChangeConfiguration((event) => {
			if (event.affectsConfiguration('editor.' + RTL_SETTING)) {
				update();
			}
		})
	);
}

// ---------- تنبيه مرة واحدة ----------

function announceRtlOnce(context) {
	if (rtlSupported(vscode.window.activeTextEditor && vscode.window.activeTextEditor.document.uri)) {
		return;
	}
	if (context.globalState.get(RTL_NOTICE_KEY)) {
		return;
	}
	context.globalState.update(RTL_NOTICE_KEY, true);
	vscode.window.showInformationMessage(
		'اتجاه النص لكل سطر محتاج نسخة المحرر المعدّلة (Alif). باقي الإضافة شغال عادي، وفيه "معاينة من اليمين لليسار" تعرض الملف بالاتجاه الصح.'
	);
}

// ---------- التفعيل ----------

function activate(context) {
	context.subscriptions.push(registerHoverProvider());
	context.subscriptions.push(registerSignatureHelp());
	context.subscriptions.push(registerFormatter());
	context.subscriptions.push(registerFormatCommand());
	context.subscriptions.push(registerWordCompletion());
	registerAutoImport(context);
	registerDiagnostics(context);
	context.subscriptions.push(registerRtlCommand());
	context.subscriptions.push(registerRtlPreview(context));
	context.subscriptions.push(registerRunCommand());
	context.subscriptions.push(registerStopCommand());
	context.subscriptions.push(registerSampleCommand());
	registerRtlText(context);
	registerStatusBar(context);
	announceRtlOnce(context);
}

function deactivate() {
	closePlayground();
	if (terminal) {
		terminal.dispose();
		terminal = null;
	}
}

module.exports = { activate, deactivate };
