/*---------------------------------------------------------------------------------------------
 *  الف: دعم لغة الف في VS Code، في الديسكتوب وفي المتصفح.
 *
 *  ملف واحد CommonJS بالعمد: مضيف الإضافة في المتصفح بيحمّل الملف بـ new Function،
 *  و require هناك ما بيعرفش غير vscode، فأي require نسبي أو ES module بيفشل.
 *  نفس الملف main للديسكتوب و browser للويب، وممنوع فيه أي API من Node.
 *--------------------------------------------------------------------------------------------*/

const vscode = require('vscode');


// ---------- أدوات مشتركة ----------

function isWeb() {
	// uiKind اتضافت في VS Code 1.40؛ على أي نسخة أقدم مفيش متصفح أصلاً فبنعتبرها ديسكتوب
	if (!vscode.env || vscode.env.uiKind === undefined || !vscode.UIKind) {
		return false;
	}
	return vscode.env.uiKind === vscode.UIKind.Web;
}

// `workspace.isTrusted` اتضاف في VS Code 1.56. على أي نسخة أقدم الخاصية مش موجودة،
// فبنعتبر المجلد غير موثوق بدل ما نفترض العكس، والتشغيل بيقف ويطلب تحديث VS Code.
function isWorkspaceTrusted() {
	const trusted = vscode.workspace ? vscode.workspace.isTrusted : undefined;
	return trusted === true;
}

function hasWorkspaceTrustApi() {
	return !!vscode.workspace && typeof vscode.workspace.isTrusted === 'boolean';
}

// نفس نمط الكلمات اللي في language-configuration.json، عشان العربي يتقسم زي ما المحرر بيقسمه
const WORD_AT_POSITION = /(-?\d*\.\d\w*)|([\u0600-\u06FFa-zA-Z_][\u0600-\u06FFa-zA-Z0-9_]*)/;

function activeEditor() {
	const editor = vscode.window.activeTextEditor;
	return editor && editor.document.languageId === 'alif' ? editor : undefined;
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
	لاجل: "حلقة تكرارية تُستخدم لتنفيذ الشفرة عدة مرات بناءً على نطاق محدد.\n\nمثال:\n\nلاجل ب في مدى(10)\n\n    اطبع(ب)\n\nتتكرر الحلقة من 0 إلى 9، أي 10 مرات، وتطبع قيمة ب في كل تكرار.",
	لكل: "حلقة تكرارية تُنفذ الشفرة عدة مرات بناءً على نطاق محدد، وهي الكلمة الحالية بدلًا من 'لاجل'.\n\nمثال:\n\nلكل ب في مدى(10)\n\n    اطبع(ب)",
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
	نهاية: "تُستخدم لإغلاق كتلة صراحةً عند الحاجة.",
	حاول: "تُستخدم لتجربة شفرة قد يحدث فيها خطأ.\n\nمثال:\n\nحاول\n\n    اطبع(1)\n\nخلل\n\n    اطبع('حدث خطأ')",
	خلل: "تُنفّذ إذا حدث خطأ داخل 'حاول'.",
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

// ---------- وثائق اللغة (تغذية الهوفر) ----------

// نفس الملف اللي موقع ألف بيقرا منه. بيتنزّل مرة ويتخزن في globalState بـTTL 7 أيام،
// والتحديث في الخلفية. الهوفر نفسه عمره ما بيستنى الشبكة: بيقرا الكاش أو المحلي بس.
const DOCS_URL =
	'https://raw.githubusercontent.com/alifcommunity/Alif/refs/heads/main/documents/%D8%A5%D8%B1%D8%B4%D8%A7%D8%AF%D8%A7%D8%AA%20%D8%A5%D8%B3%D8%AA%D8%B9%D9%85%D8%A7%D9%84%20%D8%A3%D9%84%D9%81.md';
const DOCS_CACHE_KEY = 'alif.docsCache';
const DOCS_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const DOCS_LINK = 'https://aliflang.org/docs/';
const DOCS_PARAGRAPH_MAX = 700;

let docsCache = null;
let docsFetching = false;

function loadDocsCache(context) {
	const stored = context && context.globalState ? context.globalState.get(DOCS_CACHE_KEY) : undefined;
	if (stored && typeof stored.text === 'string' && stored.text) {
		docsCache = { text: stored.text, fetchedAt: Number(stored.fetchedAt) || 0 };
	}
}

function docsAreStale() {
	return !docsCache || Date.now() - docsCache.fetchedAt > DOCS_TTL_MS;
}

// تنزيل في الخلفية: مفيش await في أي مسار بيوصل للهوفر، وفشل التنزيل مبيغيرش حاجة
function refreshDocsCache(context) {
	if (docsFetching || !docsAreStale() || typeof fetch !== 'function') {
		return;
	}
	docsFetching = true;
	Promise.resolve()
		.then(() => fetch(DOCS_URL))
		.then((response) =>
			response && response.ok !== false && typeof response.text === 'function' ? response.text() : null
		)
		.then((text) => {
			if (!text || typeof text !== 'string') {
				return undefined;
			}
			docsCache = { text, fetchedAt: Date.now() };
			if (context && context.globalState) {
				return context.globalState.update(DOCS_CACHE_KEY, docsCache);
			}
			return undefined;
		})
		.catch(() => {
			// الشبكة مش متاحة: الكاش القديم أو الخريطة المحلية هما اللي بيشتغلوا
		})
		.then(() => {
			docsFetching = false;
		});
}

function escapeRegExp(text) {
	return String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// الفقرة اللي فيها الكلمة: من سطر فاضي قبلها لسطر فاضي بعدها
function docsParagraphFor(word) {
	if (!docsCache || !word) {
		return null;
	}
	const text = docsCache.text;
	// بحث بالكلمة بين حدود كلمات، من غير lookbehind لأنها محتاجة محرّك أحدث من أقل نسخة معلنة
	const isWordChar = (ch) => !!ch && /[\u0600-\u06FFa-zA-Z0-9_]/.test(ch);
	let found = -1;
	for (let index = text.indexOf(word); index !== -1; index = text.indexOf(word, index + 1)) {
		if (!isWordChar(text[index - 1]) && !isWordChar(text[index + word.length])) {
			found = index;
			break;
		}
	}
	if (found === -1) {
		return null;
	}
	const before = text.lastIndexOf('\n\n', found);
	const after = text.indexOf('\n\n', found + word.length);
	const start = before === -1 ? 0 : before + 2;
	const end = after === -1 ? text.length : after;
	let paragraph = text.slice(start, end).trim();
	if (!paragraph) {
		return null;
	}
	if (paragraph.length > DOCS_PARAGRAPH_MAX) {
		paragraph = paragraph.slice(0, DOCS_PARAGRAPH_MAX).trim() + '…';
	}
	return paragraph;
}

function registerHoverProvider(context) {
	loadDocsCache(context);
	refreshDocsCache(context);
	return vscode.languages.registerHoverProvider('alif', {
		provideHover(document, position) {
			const wordRange = document.getWordRangeAtPosition(position, WORD_AT_POSITION);
			if (!wordRange) {
				return undefined;
			}
			const word = document.getText(wordRange);
			const local = hoverContentFor(word);
			const fromDocs = docsParagraphFor(word);
			if (!local && !fromDocs) {
				return undefined;
			}
			const parts = ['**' + word + '**'];
			if (local) {
				parts.push(local);
			}
			if (fromDocs) {
				parts.push(fromDocs);
			}
			parts.push('[الوثائق](' + DOCS_LINK + ')');
			const md = new vscode.MarkdownString(parts.join('\n\n'));
			md.isTrusted = false;
			return new vscode.Hover(md, wordRange);
		},
	});
}

// ---------- مساعدة التوقيع ----------

const SIGNATURES = {
	اطبع: { label: 'اطبع(القيمة)', params: ['القيمة المطلوب طباعتها'] },
	ادخل: { label: 'ادخل(الرسالة)', params: ['الرسالة التي تظهر للمستخدم'] },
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


// تنسيق أثناء الكتابة: عند إغلاق قوس أو كتابة النقطتين آخر فاتحة بلوك.
// بيصلّح السطر الحالي بس، ومش بيلمس حاجة جوه نص أو تعليق.
function provideOnTypeFormattingEdits(document, position, ch) {
	if (ch !== ')' && ch !== ':') {
		return [];
	}
	const lineText = document.lineAt(position.line).text;
	const masked = maskCode(lineText);
	let text = lineText.replace(/[ \t]+$/, '');
	// الموضع اللي شغّل النداء، مش آخر رمز في السطر
	const trigger = Math.min(Math.max(position.character - 1, 0), Math.max(text.length - 1, 0));
	if (ch === ')') {
		const close = text[trigger] === ')' ? trigger : -1;
		if (close !== -1 && masked[close] === ')') {
			// مفيش مسافة قبل القفل ولا بعد الفتح اللي بيقفل عليه
			text = text.slice(0, close).replace(/[ \t]+$/, '') + text.slice(close);
			let depth = 0;
			let open = -1;
			for (let i = close; i >= 0; i--) {
				if (masked[i] === ')') {
					depth++;
				} else if (masked[i] === '(') {
					depth--;
					if (depth === 0) {
						open = i;
						break;
					}
				}
			}
			if (open !== -1) {
				text = text.slice(0, open + 1) + text.slice(open + 1).replace(/^[ \t]+/, '');
			}
		}
	} else if (ch === ':') {
		const colon = text[trigger] === ':' ? trigger : -1;
		if (colon !== -1 && masked[colon] === ':') {
			text = text.slice(0, colon).replace(/[ \t]+$/, '') + ':' + text.slice(colon + 1).replace(/^[ \t]+/, '');
		}
	}
	if (text === lineText) {
		return [];
	}
	return [vscode.TextEdit.replace(new vscode.Range(position.line, 0, position.line, lineText.length), text)];
}

function registerOnTypeFormatter() {
	return vscode.languages.registerOnTypeFormattingEditProvider(
		'alif',
		{ provideOnTypeFormattingEdits },
		')',
		':'
	);
}

function registerFormatCommand() {
	return vscode.commands.registerCommand('alif.formatDocument', async () => {
		if (!activeEditor()) {
			vscode.window.showInformationMessage('افتح ملف الف أولًا.');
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
	// الفاصلة العربية والفاصلة المنقوطة وعلامة الاستفهام علامات ترقيم، فمش جزء من الكلمة
	const words = Array.from(
		new Set((text.match(WORD_PATTERN) || []).map((word) => word.replace(/[،؛؟]+$/u, '')))
	).filter(Boolean);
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

// ---------- الإكمال الأذكى ----------

const LOCAL_SCORE = 1000;
const FILE_SCORE = 950;
const PROJECT_SCORE = 900;
// الترتيب اللي طلبه المستخدم: رموزه أولًا، بعدين المقتطف اللي اسمه هو الكلمة المكتوبة،
// بعدين كلمة اللغة، وأخيرًا الباقي التقريبي
const SNIPPET_EXACT_SCORE = 800;
const KEYWORD_SCORE = 700;
const STDLIB_SCORE = 650;
const SNIPPET_SCORE = 600;
const WORD_SCORE = 500;
// سقف مساهمة عدد الاستخدامات، عشان اسم مستخدم 500 مرة ما يغلبش الأقرب نطاقًا
const USAGE_CAP = 90;

// أسماء المكتبة القياسية والنواة من مستودع اللغة (library/*.aliflib و Objects/clinic/*.cpp.h)
const STDLIB_NAMES = {
	stdlib: [
	'تسوية_الترميز', 'دالة_البحث', 'عزل', 'طول_انتقائي', 'اوجد_انتقائي', 'حقن_غير_مرتب', 'ت_',
	'ولد_عدد_صحيح_عام', 'تكيف', 'ولد_اعداد', 'ترميز_مرمز_سقيم', 'الترميز', 'مرمز_تزايدي',
	'فاك_ترميز_تزايدي', 'تدفق_الكتابة', 'تدفق_القراءة', 'اجلب_مدخل_السجل', 'عشوائية',
	'معلومات_برمجية_الترميز'
	],
	core: [
	'__استورد__', 'اجمع', 'احذف_صفة', 'ادخل', 'اسماء_عامة', 'اسماء_محلية', 'اضف_صفة',
	'تحقق_الكل', 'تحقق_اي', 'ترجم', 'ثماني', 'ثنائي', 'حرف', 'رمز', 'ست_عشري', 'قرب', 'نفذ',
	'هل_نوع', 'يملك_صفة', 'اضف', 'اطل', 'استبدل', 'احضر', 'اسحب', 'عناصر', 'قيم', 'مفاتيح',
	'__تنسيق__', '__قرب__', 'اجلب_كائن_مصرف', 'انشئ_حيوي', 'انشئ_ضمني', 'اوجد_مصرف',
	'لاحقات_الامتداد', 'نفذ_حيوي', 'نفذ_ضمني', 'هل_ضمني', 'هل_مصرف', 'ادرج', 'امسح', 'رتب',
	'طول_الثنائي', 'المضروب', 'حد_ادنى', 'حد_اعلى', 'درجة', 'راديان', 'قم_اصغر', 'قم_اكبر',
	'مسافة', 'اخرج', 'خطاف_الخلل', '__اجلب_وسيطات_جديدة__', '__subclasses__', 'ازل_سابقة',
	'ازل_لاحقة', 'افصل', 'افصل_ع', 'اقسم', 'اقسم_ع', 'اوجد', 'جرد', 'جرد_يسار', 'جرد_يمين',
	'حرف_صغير', 'كم', 'هل_ترميز_بدائي', 'هل_حرف_عدد', 'يبدا_ب', 'ينتهي_ب'
	],
};

// أول سطر من شرح الكلمة، للعمود اللي جنب الاقتراح
function keywordSummary(keyword) {
	const doc = DOCS[keyword] || '';
	const first = doc.split('\n').find((line) => line.trim());
	return first ? first.trim() : '';
}

// تعريفات الملف مع أسطرها، عشان نعرف الاسم اللي في نفس النطاق
function documentDefinitions(lines) {
	const definitions = new Map();
	for (let i = 0; i < lines.length; i++) {
		const trimmed = lines[i].trim();
		if (!trimmed || trimmed.startsWith('#')) {
			continue;
		}
		const match =
			/^(?:دالة|صنف)\s+([\u0600-\u06FFa-zA-Z0-9_]+)/.exec(trimmed) || /^([\u0600-\u06FFa-zA-Z0-9_]+)\s*=(?!=)/.exec(trimmed);
		if (!match) {
			continue;
		}
		if (!definitions.has(match[1])) {
			definitions.set(match[1], []);
		}
		definitions.get(match[1]).push(i);
	}
	return definitions;
}

// مدى البلوك اللي السطر جواه، من التزحزح
function enclosingScope(lines, line) {
	let cursor = Math.min(Math.max(line, 0), lines.length - 1);
	while (cursor > 0 && (lines[cursor] || '').trim() === '') {
		cursor--;
	}
	const indent = indentOf(lines[cursor] || '');
	if (indent === 0) {
		return { first: 0, last: lines.length - 1 };
	}
	let header = cursor - 1;
	while (header >= 0 && ((lines[header] || '').trim() === '' || indentOf(lines[header]) >= indent)) {
		header--;
	}
	if (header < 0) {
		return { first: 0, last: lines.length - 1 };
	}
	const headerIndent = indentOf(lines[header]);
	let last = header;
	for (let i = header + 1; i < lines.length; i++) {
		if ((lines[i] || '').trim() === '') {
			continue;
		}
		if (indentOf(lines[i]) <= headerIndent) {
			break;
		}
		last = i;
	}
	return { first: header + 1, last };
}

// عدد استخدامات الاسم في المشروع من الفهرس المقلوب، من غير أي مسح للمشروع
// نوع الاقتراح من نوع الرمز في الفهرس
function completionKindOf(kind) {
	if (kind === vscode.SymbolKind.Function) {
		return vscode.CompletionItemKind.Function;
	}
	if (kind === vscode.SymbolKind.Class) {
		return vscode.CompletionItemKind.Class;
	}
	return vscode.CompletionItemKind.Variable;
}

function projectUsageOf(name) {
	const entry = projectIndex.symbols.get(name);
	if (!entry) {
		return 0;
	}
	return Math.min(entry.references.length + entry.definitions.length, USAGE_CAP);
}

// مقتطفات ألف: كانت في src/snippets/alif.json، وانتقلت هنا عشان ترتيب الإكمال يبقى تحت سيطرتنا
const SNIPPETS = {
	"إنشاء دالة": {
		"prefix": "دالة",
		"body": [
			"دالة ${1:اسم_الدالة}(${2}):",
			"\t${3}"
		],
		"description": "إنشاء دالة جديدة حيث يمكنك تعريف اسم الدالة والمعاملات التي تحتاجها. تُستخدم الدالة لتنفيذ مجموعة من التعليمات بشكل متكرر بناءً على المعاملات التي تم تمريرها."
	},
	"اطبع شيئًا": {
		"prefix": "اطبع",
		"body": [
			"اطبع(${1:\"السلام عليكم يا عالم\"})"
		],
		"description": "استخدام أمر الطباعة لعرض نص أو قيمة متغير أو رقم أو أي نوع آخر من البيانات على الشاشة. يمكن أن يساعد في عرض نتائج العمليات أو التحقق من القيم أثناء البرمجة."
	},
	"ادخل شيئًا": {
		"prefix": "ادخل",
		"body": [
			"ادخل(${1:\"قم بإدخال نص:\"})"
		],
		"description": "استخدام أمر الإدخال لطلب قيمة من المستخدم. يمكن أن يكون نصًا أو رقمًا ويُستخدم لقراءة مدخلات المستخدم في البرنامج."
	},
	"حالة شرطية": {
		"prefix": "اذا",
		"body": [
			"اذا ${1:الشرط}:",
			"\t${2}"
		],
		"description": "إنشاء جملة شرطية لاختبار شرط معين. إذا تحقق الشرط، سيتم تنفيذ الشفرة الموجود داخل الجملة الشرطية. إذا لم يتحقق، يتم تجاهل الشفرة داخلها."
	},
	"حالة شرطية أخرى": {
		"prefix": "اواذا",
		"body": [
			"اواذا ${1:الشرط}:",
			"\t${2}"
		],
		"description": "إنشاء جملة شرطية لاختبار شرط معين بعد الشرط الأول. إذا تحقق الشرط، سيتم تنفيذ الشفرة الموجود داخل الجملة الشرطية. إذا لم يتحقق، يتم تجاهل الشفرة داخلها."
	},
	"والا": {
		"prefix": "والا",
		"body": [
			"والا:",
			"\t${1}"
		],
		"description": "إنشاء جملة شرطية لتنفيذ شفرة معين إذا لم يتحقق الشرط السابق. يمكن استخدامها لتنفيذ شفرة معين إذا لم يتحقق الشرط السابق."
	},
	"صح": {
		"prefix": "صح",
		"body": [
			"صح"
		],
		"description": "يمثل القيمة الصحيحة في البرمجة. يُستخدم للإشارة إلى حالة تكون صحيحة أو شرط يتحقق."
	},
	"خطأ": {
		"prefix": "خطأ",
		"body": [
			"خطأ"
		],
		"description": "يمثل القيمة غير الصحيحة في البرمجة. يُستخدم للإشارة إلى حالة تكون خاطئة أو شرط لا يتحقق."
	},
	"ثابت": {
		"prefix": "ثابت",
		"body": [
			"ثابت"
		],
		"description": "يستخدم لتعريف القيم التي لا يمكن تغييرها بعد تعيينها. القيمة تبقى ثابتة طوال فترة تنفيذ البرنامج."
	},
	"توقف": {
		"prefix": "توقف",
		"body": [
			"توقف"
		],
		"description": "إيقاف تنفيذ البرنامج في نقطة معينة. يمكن استخدامها لإيقاف تنفيذ البرنامج بشكل مؤقت أثناء التطوير للتحقق من القيم أو النتائج."
	},
	"استمر": {
		"prefix": "استمر",
		"body": [
			"استمر"
		],
		"description": "تُستخدم لتخطي التكرار الحالي في الحلقات والتوجه للتكرار التالي."
	},
	"ليس": {
		"prefix": "ليس",
		"body": [
			"ليس"
		],
		"description": "تُستخدم لعكس قيمة الشرط، بمعنى أن الشروط السلبية تتحقق إذا كانت القيم غير متساوية أو غير صحيحة."
	},
	"احذف": {
		"prefix": "احذف",
		"body": [
			"احذف ${1:اسم_المتغير}"
		],
		"description": "حذف متغير معين من الذاكرة. يمكن استخدامها لتحرير الذاكرة بعد الانتهاء من استخدام المتغير."
	},
	"استورد": {
		"prefix": "استورد",
		"body": [
			"استورد ${1:اسم_المكتبة}"
		],
		"description": "استيراد مكتبة أو ملف خارجي لاستخدامه في البرنامج. يمكن استخدامها لتوسيع قدرات البرنامج أو إضافة وظائف جديدة."
	},
	"تحويل لعدد صحيح": {
		"prefix": "صحيح",
		"body": [
			"صحيح(${1:القيمة})"
		],
		"description": "تحويل قيمة معينة إلى عدد صحيح. يمكن استخدامها لتحويل القيم العشرية إلى أعداد صحيحة."
	},
	"تحويل لعدد عشري": {
		"prefix": "عشري",
		"body": [
			"عشري(${1:القيمة})"
		],
		"description": "تحويل قيمة معينة إلى عدد عشري. يمكن استخدامها لتحويل القيم الصحيحة إلى أعداد عشرية."
	},
	"أضف عنصرًا إلى مصفوفة": {
		"prefix": ".اضف",
		"body": [
			".اضف(${1:القيمة})"
		],
		"description": "إضافة عنصر جديد إلى مصفوفة. يمكن استخدامها لإضافة عنصر جديد إلى مصفوفة بناءً على موقعه."
	},
	"احذف عنصرًا من مصفوفة": {
		"prefix": ".امسح",
		"body": [
			".امسح(${1:القيمة})"
		],
		"description": "حذف عنصر معين من مصفوفة. يمكن استخدامها لحذف عنصر معين من مصفوفة بناءً على موقعه."
	},
	"أدرج عنصرًا في مصفوفة": {
		"prefix": ".ادرج",
		"body": [
			".ادرج(${1:القيمة})"
		],
		"description": "إدراج عنصر جديد في مصفوفة. يمكن استخدامها لإدراج عنصر جديد في مصفوفة بناءً على موقعه."
	},
	"حلقة تكرارية لاجل": {
		"prefix": "لاجل",
		"body": [
			"لاجل ${1:المتغير} في مدى(${2:العدد}):",
			"\t${3}"
		],
		"description": "إنشاء حلقة تكرار تعتمد على عدد معين من المرات. تستخدم لتكرار تنفيذ جزء من الشفرة عدة مرات بناءً على قيم معينة مثل عدد المرات أو عناصر في مجموعة معينة."
	},
	"حلقة تكرارية بينما": {
		"prefix": "بينما",
		"body": [
			"بينما ${1:الشرط}:",
			"\t${2}"
		],
		"description": "إنشاء حلقة تكرار تعمل طالما كان الشرط المحدد صحيحًا. تُستخدم عندما ترغب في تكرار الشفرة بناءً على شرط معين دون معرفة مسبقة بعدد التكرارات."
	},
	"مدى": {
		"prefix": "مدى",
		"body": [
			"مدى(${1:البداية}, ${2:النهاية})"
		],
		"description": "إنشاء مدى من الأرقام بين قيمتين معينتين. يمكن استخدامها لإنشاء مدى من الأرقام بين قيمتين معينتين لاستخدامها في حلقات التكرار."
	},
	"صنف": {
		"prefix": "صنف",
		"body": [
			"صنف ${1:اسم_الصنف}:",
			"\t${2}"
		],
		"description": "يُستخدم لإنشاء كائنات وفق تصاميم محددة (البرمجة الكائنية)."
	},
	"عام": {
		"prefix": "عام",
		"body": [
			"عام ${1:اسم_المتغير}"
		],
		"description": "تُستخدم لجعل المتغير عامًا داخل نطاق معين بحيث يمكن الوصول إليه من أي مكان داخل هذا النطاق."
	},
	"ارجع": {
		"prefix": "ارجع",
		"body": [
			"ارجع ${1:القيمة}"
		],
		"description": "تُستخدم لإرجاع قيمة من دالة. يمكن أن تكون القيمة أي نوع من البيانات مثل نصوص، أرقام، أو حتى كائنات."
	},
	"و": {
		"prefix": "و",
		"body": [
			"و"
		],
		"description": "تُستخدم لربط شرطين معًا بحيث يجب أن يكون كلا الشرطين صحيحين لتنفيذ الشفرة."
	},
	"او": {
		"prefix": "او",
		"body": [
			"او"
		],
		"description": "تُستخدم لربط شرطين معًا بحيث يكفي أن يكون أحد الشرطين صحيحًا لتنفيذ الشفرة."
	},
	"استيراد متقدم": {
		"prefix": "من",
		"body": [
			"من ${1:اسم_المكتبة} استورد ${2:اسم_العنصر}"
		],
		"description": "استيراد عنصر معين من مكتبة أو ملف خارجي."
	},
	"الوقت": {
		"prefix": "الوقت",
		"body": [
			"استورد الوقت",
			"",
			"الوقت.${1:الوظيفة}()"
		],
		"description": "مكتبة مضمنة توفر وظائف متعلقة بالوقت مثل الحصول على الوقت الحالي أو إيقاف التنفيذ لفترة زمنية محددة."
	},
	"غفوة": {
		"prefix": "غفوة",
		"body": [
			"استورد الوقت",
			"",
			"الوقت.غفوة(${1:المدة})"
		],
		"description": "توقف تنفيذ البرنامج لفترة زمنية محددة. يمكن استخدامها لإيقاف التنفيذ لفترة معينة قبل الانتقال إلى الشفرة التالية."
	},
	"الرياضيات": {
		"prefix": "الرياضيات",
		"body": [
			"استورد الرياضيات",
			"الرياضيات.${1:الوظيفة}(${2:المعاملات})"
		],
		"description": "مكتبة مضمنة توفر وظائف رياضية مثل الجيب، التجيب، والظل."
	},
	"حاول وخلل": {
		"prefix": "حاول",
		"body": [
			"حاول:",
			"\t${1:اطبع(\"تم\")}",
			"خلل:",
			"\t${2:اطبع(\"حدث خطأ\")}"
		],
		"description": "كتلة تحاول تنفيذ شفرة، وإذا حدث خطأ يُنفّذ ما في «خلل»."
	},
	"نص منسق": {
		"prefix": "م\"",
		"body": [
			"م\"${1:النص} {${2:القيمة}}\""
		],
		"description": "نص يتضمن قيمة متغير داخله، مثل f-string."
	},
	"مصفوفة": {
		"prefix": "مصفوفة",
		"body": [
			"${1:مصفوفة} = [${2:1, 2, 3}]"
		],
		"description": "تعريف مصفوفة."
	},
	"قاموس": {
		"prefix": "قاموس",
		"body": [
			"${1:س} = {'${2:مفتاح}': ${3:1}}"
		],
		"description": "تعريف كائن (قاموس) بمفتاح وقيمة."
	},
	"برنامج كامل": {
		"prefix": "برنامج",
		"body": [
			"# ${1:برنامج}",
			"",
			"دالة main():",
			"\t${2:اطبع(\"السلام عليكم\")}",
			"",
			"main()"
		],
		"description": "هيكل برنامج الف كامل بدالة main."
	},
	"حلقة على قائمة": {
		"prefix": "لكل",
		"body": [
			"لاجل ${1:العنصر} في ${2:القائمة}:",
			"\t${3}"
		],
		"description": "المرور على كل عنصر في قائمة أو مصفوفة، مع أخذ كل عنصر باسم يختاره المستخدم وتنفيذ الجسم لكل عنصر."
	},
	"حلقة بعداد": {
		"prefix": "لكلمع",
		"body": [
			"لاجل ${1:ف} في مدى(طول(${2:القائمة})):",
			"\t${2:القائمة}[${1:ف}]"
		],
		"description": "حلقة بعداد على قائمة عندما يلزم رقم الموضع نفسه، مثل تعديل العنصر أو المقارنة بين موضعين."
	},
	"دالة ترجع قيمة": {
		"prefix": "دالةر",
		"body": [
			"دالة ${1:اسم_الدالة}(${2}):",
			"\tارجع ${3:القيمة}"
		],
		"description": "دالة تعيد قيمة إلى موضع النداء، ويحتوي جسمها على سطر إرجاع واحد على الأقل."
	},
	"دالة بقيمة افتراضية": {
		"prefix": "دالةب",
		"body": [
			"دالة ${1:اسم_الدالة}(${2:المعامل} = ${3:القيمة}):",
			"\t${4}"
		],
		"description": "دالة بمعامل له قيمة افتراضية، فيمكن نداؤها بالمعامل أو دونه."
	},
	"شرط كامل": {
		"prefix": "اذاكامل",
		"body": [
			"اذا ${1:الشرط}:",
			"\t${2}",
			"اواذا ${3:شرط_آخر}:",
			"\t${4}",
			"والا:",
			"\t${5}"
		],
		"description": "شرط كامل بفروع: اذا، ثم اواذا للشرط التالي، ثم والا للحالة التي لا يتحقق فيها أي شرط."
	},
	"طول شيء": {
		"prefix": "طول",
		"body": [
			"طول(${1:القيمة})"
		],
		"description": "يعيد عدد عناصر القائمة أو النص، ويفيد في الحلقات وفي التحقق من المدخلات."
	},
	"نوع شيء": {
		"prefix": "نوع",
		"body": [
			"نوع(${1:القيمة})"
		],
		"description": "يعيد نوع القيمة، ويفيد في التحقق من المدخلات قبل استخدامها."
	},
	"قاموس فارغ": {
		"prefix": "قاموسف",
		"body": [
			"${1:س} = {}"
		],
		"description": "قاموس فارغ يبدأ المستخدم بتعبئته بمفاتيح وقيم."
	},
	"اطبع نصًا منسقًا": {
		"prefix": "اطبعم",
		"body": [
			"اطبع(م\"${1:النص} {${2:القيمة}}\")"
		],
		"description": "طباعة نص منسق يحتوي قيمة متغير بين الأقواس، بدل تجميع النص يدويًا."
	}
};

function registerWordCompletion() {
	return vscode.languages.registerCompletionItemProvider('alif', {
		provideCompletionItems(document, position) {
			// الفهرس بيتبني في الخلفية، فالإكمال ما بيستناش قراءة ملفات المشروع
			ensureProjectIndex().catch(() => {});
			const { words, variables } = documentWords(document);
			const lines = document.getText().split(/\r?\n/);
			const typedRange = position && document.getWordRangeAtPosition ? document.getWordRangeAtPosition(position, WORD_AT_POSITION) : null;
			const typed = typedRange ? document.getText(typedRange) : '';
			// لو المستخدم كتب النقطتين بنفسه، المقتطف اللي بيكمّل سطر بلوك لازم ياكلها
			// بدل ما يطلع نقطتين ورا بعض. النقطتين ممكن تكون قبل المؤشر أو بعده
			let colonIndex = -1;
			if (position) {
				const line = document.lineAt(position.line).text;
				let candidate = -1;
				if (line.charAt(position.character) === ':') {
					candidate = position.character;
				} else if (line.charAt(position.character - 1) === ':') {
					candidate = position.character - 1;
				}
				// النقطتين دي بتاعة فاتحة كتلة بس: آخر حاجة في السطر، والسطر يبدأ بكلمة فاتحة.
				// كده ما ناكلش مفتاح قاموس ولا حاجة جوه نص
				if (candidate !== -1 && !/[^\s]/.test(line.slice(candidate + 1))) {
					const beforeColon = line.slice(0, candidate).trim();
					if (startsWithKeyword(beforeColon, BLOCK_OPENERS)) {
						colonIndex = candidate;
					}
				}
			}
			const definitions = documentDefinitions(lines);
			const scope = enclosingScope(lines, position ? position.line : 0);
			const inScope = (name) =>
				(definitions.get(name) || []).some((line) => line >= scope.first && line <= scope.last);
			const ranked = [];
			for (const word of words) {
				// الكلمة اللي ليها شرح في وثائق اللغة بتيجي من قايمة الكلمات تحت، مع شرحها
				if (Object.prototype.hasOwnProperty.call(DOCS, word)) {
					continue;
				}
				const kind = variables.has(word) ? vscode.CompletionItemKind.Variable : vscode.CompletionItemKind.Text;
				const item = new vscode.CompletionItem(word, kind);
				// التفصيل بيفرّق الاسم لو اتكرر في نفس القايمة من مصدر تاني
				item.detail = inScope(word) ? 'معرّف في النطاق الحالي' : definitions.has(word) ? 'معرّف في الملف' : 'مستخدم في الملف';
				const base = inScope(word) ? LOCAL_SCORE : definitions.has(word) ? FILE_SCORE : WORD_SCORE;
				ranked.push({ item, score: base + projectUsageOf(word) });
			}
			// كلمات اللغة نفسها، مش كلمات الملف بس
			for (const keyword of Object.keys(DOCS)) {
				if (/^[.\s]/.test(keyword) || /[+*/\\^=<>!]/.test(keyword)) {
					continue;
				}
				const item = new vscode.CompletionItem(keyword, vscode.CompletionItemKind.Keyword);
				item.documentation = new vscode.MarkdownString(DOCS[keyword]);
				item.detail = keywordSummary(keyword);
				ranked.push({ item, score: KEYWORD_SCORE + projectUsageOf(keyword) });
			}
			// المقتطفات: بقت من كود الإضافة نفسه، فالترتيب بينها وبين الكلمات تحت سيطرتنا
			for (const name of Object.keys(SNIPPETS)) {
				const snippet = SNIPPETS[name];
				const body = Array.isArray(snippet.body) ? snippet.body.join('\n') : String(snippet.body);
				const item = new vscode.CompletionItem(name, vscode.CompletionItemKind.Snippet);
				item.insertText = new vscode.SnippetString(body);
				item.detail = 'مقتطف: ' + snippet.prefix;
				if (snippet.description) {
					item.documentation = new vscode.MarkdownString(snippet.description);
				}
				// الاسم والبادئة الاتنين يفتحوا المقتطف، وإلا اللي بيكتب جزء من الاسم ما يشوفهوش
				item.filterText = name + ' ' + snippet.prefix;
				const firstLine = body.split('\n')[0].trim();
				if (colonIndex !== -1 && firstLine.endsWith(':')) {
					// بداية الاستبدال: بداية الكلمة لو معروفة، وإلا أول حرف مش مسافة قبل النقطتين
					let start = typedRange ? typedRange.start.character : colonIndex;
					if (!typedRange) {
						const line = document.lineAt(position.line).text;
						while (start > 0 && /[^\s]/.test(line.charAt(start - 1))) {
							start--;
						}
					}
					item.range = new vscode.Range(new vscode.Position(position.line, start), new vscode.Position(position.line, colonIndex + 1));
				}
				// المقتطف اللي اسمه هو الكلمة المكتوبة بالظبط بيجي قبل كلمة اللغة
				const score = name === typed ? SNIPPET_EXACT_SCORE : SNIPPET_SCORE;
				ranked.push({ item, score: score + projectUsageOf(name) });
			}
			// أسماء الدوال والأصناف من كل ملفات المشروع، من الفهرس المقلوب
			const seen = new Set(words);
			// المكتبة القياسية والنواة: كل اسم بيبان بمصدره، ومن غير تكرار لاسم في الملف
			for (const group of Object.keys(STDLIB_NAMES)) {
				for (const name of STDLIB_NAMES[group]) {
					if (seen.has(name) || Object.prototype.hasOwnProperty.call(DOCS, name)) {
						continue;
					}
					const item = new vscode.CompletionItem(name, vscode.CompletionItemKind.Function);
					item.detail = group;
					ranked.push({ item, score: STDLIB_SCORE + projectUsageOf(name) });
					seen.add(name);
				}
			}
			for (const [name, entry] of projectIndex.symbols) {
				if (!entry.definitions.length || seen.has(name)) {
					continue;
				}
				if (Object.prototype.hasOwnProperty.call(DOCS, name)) {
					continue;
				}
				const item = new vscode.CompletionItem(name, completionKindOf(entry.kind));
				const spec = importSpecFor(document.uri, entry.definitions[0].uri);
				if (spec) {
					item.detail = 'من ' + spec;
				}
				ranked.push({ item, score: PROJECT_SCORE + projectUsageOf(name) });
			}
			ranked.sort((a, b) => {
				if (b.score !== a.score) {
					return b.score - a.score;
				}
				const left = String(a.item.label);
				const right = String(b.item.label);
				return left < right ? -1 : left > right ? 1 : 0;
			});
			// الترتيب اللي حسبناه هو اللي بيتعرض، مش ترتيب VS Code الافتراضي
			ranked.forEach((entry, index) => {
				entry.item.sortText = String(index).padStart(5, '0');
			});
			return ranked.map((entry) => entry.item);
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

// ---------- التعريف والمراجع ----------

// بيمسح النصوص والتعليقات من السطر بمسافات، عشان الفهرسة تفضل بنفس الأعمدة.
// النص المنسّق `م"..."` استثناء: تعبيرات `{...}` جواه شفرة ألف، فبتفضل مكشوفة للفهرسة.
function maskString(line, chars, start, quote, interpolated) {
	let cursor = start + 1;
	let depth = 0;
	while (cursor < line.length) {
		const ch = line[cursor];
		if (ch === '\\') {
			chars[cursor] = ' ';
			if (cursor + 1 < line.length) {
				chars[cursor + 1] = ' ';
			}
			cursor += 2;
			continue;
		}
		if (interpolated && ch === '{') {
			depth++;
			cursor++;
			continue;
		}
		if (interpolated && ch === '}' && depth > 0) {
			depth--;
			cursor++;
			continue;
		}
		if (depth > 0) {
			// جوه تعبير: الشفرة تفضل زي ما هي، بس أي نص جواه بيتحجب
			if (ch === '"' || ch === "'") {
				chars[cursor] = ' ';
				cursor = maskString(line, chars, cursor, ch, false);
				continue;
			}
			cursor++;
			continue;
		}
		if (ch === quote) {
			chars[cursor] = ' ';
			return cursor + 1;
		}
		chars[cursor] = ' ';
		cursor++;
	}
	return cursor;
}

function maskCode(line) {
	const chars = line.split('');
	let index = 0;
	while (index < line.length) {
		const ch = line[index];
		if (ch === '#') {
			for (; index < chars.length; index++) {
				chars[index] = ' ';
			}
			break;
		}
		// النص المنسّق بيفتح بـم قبل علامة التنصيص
		const formatted = ch === 'م' && line[index + 1] === '"';
		const quoteAt = formatted ? index + 1 : ch === '"' || ch === "'" ? index : -1;
		if (quoteAt === -1) {
			index++;
			continue;
		}
		chars[index] = ' ';
		if (quoteAt !== index) {
			chars[quoteAt] = ' ';
		}
		index = maskString(line, chars, quoteAt, line[quoteAt], formatted);
	}
	return chars.join('');
}

// كل كلمة في نص بره النصوص والتعليقات، بموقعها بالظبط
function occurrencesInText(text) {
	const lines = String(text).split(/\r?\n/);
	const pattern = new RegExp(WORD_AT_POSITION.source, 'g');
	const occurrences = [];
	for (let line = 0; line < lines.length; line++) {
		const masked = maskCode(lines[line]);
		pattern.lastIndex = 0;
		let match;
		while ((match = pattern.exec(masked)) !== null) {
			occurrences.push({
				word: match[0],
				line,
				start: match.index,
				end: match.index + match[0].length,
				masked
			});
		}
	}
	return occurrences;
}

function codeOccurrences(document) {
	return occurrencesInText(document.getText());
}

// المدى ده كود فعلًا؟ النصوص والتعليقات بتتقنّع، فمش بتبان في الظهورات
function isCodeRange(document, range) {
	if (!range) {
		return false;
	}
	return codeOccurrences(document).some(
		(occurrence) =>
			occurrence.line === range.start.line &&
			occurrence.start === range.start.character &&
			occurrence.end === range.end.character
	);
}

function locationFor(uri, occurrence) {
	return new vscode.Location(
		uri,
		new vscode.Range(occurrence.line, occurrence.start, occurrence.line, occurrence.end)
	);
}

function isInsideFunctionParams(masked, position) {
	const open = masked.indexOf('(');
	if (open === -1 || position < open) {
		return false;
	}
	const close = masked.indexOf(')', open);
	return close === -1 ? false : position < close;
}

function isDefinitionSite(occurrence) {
	const { masked, start, end } = occurrence;
	const before = masked.slice(0, start);
	// اسم الدالة أو الصنف في سطر تعريفه
	if (/(^|[^\u0600-\u06FF\w])(دالة|صنف)\s+$/.test(before)) {
		return true;
	}
	// معاملات الدالة في سطر تعريفها
	if (/^\s*دالة(?=\s|\()/.test(masked) && isInsideFunctionParams(masked, start)) {
		return true;
	}
	// إسناد مباشر: س = ... (مش == ولا عملية مركبة زي +=)
	return /^\s*=(?!=)/.test(masked.slice(end));
}

// ---------- فهرس المشروع المقلوب ----------

const PROJECT_GLOB = '**/*.{alif,الف,aliflib}';
const PROJECT_EXCLUDE = '**/{node_modules,.git,dist,out}/**';
const PROJECT_SUFFIXES = ['.alif', '.الف', '.aliflib'];
const PROJECT_MAX_FILES = 2000;
const PROJECT_MAX_FILE_CHARS = 512 * 1024;
const PROJECT_MAX_TOTAL_CHARS = 16 * 1024 * 1024;
// وحدات ألف المدمجة في الـC: مفيش لها ملف خالص، فمفيش داعي ندوّر على القرص
const NATIVE_MODULES = ['الوقت', 'الرياضيات', 'واجهة_نظام_يونكس', 'واجهة_نظام_ويندوز', '_ورد'];
// مكتبات مدمجة ليها ملفات في مجلد library جنب المفسّر
const LIBRARY_MODULES = ['العشوائي', 'نظام_التشغيل', 'التبادل', 'برمجيات_الترميز', 'النظام'];
// أي اسم من دول مش ملف مشروع، فمفيش معنى لحله في مساحة العمل
const BUILTIN_MODULES = NATIVE_MODULES.concat(LIBRARY_MODULES);

// فهرس واحد للمشروع: اسم → تعريفاته وظهوراته. بيتبني مرة واحدة بأول طلب من أي provider،
// وبعد كده التعريف بحث هاش والمراجع قائمة جاهزة. التحديث بيتم للملفات اللي اتغيرت بس.
const projectIndex = {
	built: false,
	loading: null,
	files: new Map(),
	symbols: new Map(),
	fileNames: new Map(),
	imports: new Map(),
	chars: 0
};
const moduleCache = new Map();
const importsCache = new Map();

function uriDir(uri) {
	const path = String(uri.path || '');
	const cut = path.lastIndexOf('/');
	return uri.with({ path: cut <= 0 ? '/' : path.slice(0, cut) });
}

function workspaceRootUri(fromUri) {
	// في مساحة متعددة الجذور، الجذر هو مجلد الملف نفسه مش أول جذر
	if (fromUri && typeof vscode.workspace.getWorkspaceFolder === 'function') {
		const folder = vscode.workspace.getWorkspaceFolder(fromUri);
		if (folder && folder.uri) {
			return folder.uri;
		}
	}
	const folders = vscode.workspace.workspaceFolders;
	if (folders && folders.length && folders[0] && folders[0].uri) {
		return folders[0].uri;
	}
	// النسخ اللي قبل multi-root (1.18) عندها rootPath بس
	const rootPath = vscode.workspace.rootPath;
	if (rootPath) {
		return vscode.Uri.file(rootPath);
	}
	return null;
}

// `workspace.fs` اتضافت في VS Code 1.37. على أي نسخة أقدم بنقرا بـopenTextDocument،
// وبنعتبر إن كل ملف موجود لأن مفيش طريقة نتحقق بيها من غير ما نفتحه.
function hasFileSystemApi() {
	return !!(vscode.workspace.fs && typeof vscode.workspace.fs.stat === 'function' && typeof vscode.workspace.fs.readFile === 'function');
}

async function safeStat(uri) {
	if (!hasFileSystemApi()) {
		return { mtime: 0, legacy: true };
	}
	try {
		return (await vscode.workspace.fs.stat(uri)) || null;
	} catch (error) {
		return null;
	}
}

async function safeRead(uri) {
	if (!hasFileSystemApi() || typeof TextDecoder === 'undefined') {
		try {
			const document = await vscode.workspace.openTextDocument(uri);
			return document.getText();
		} catch (error) {
			return null;
		}
	}
	try {
		return new TextDecoder('utf-8').decode(await vscode.workspace.fs.readFile(uri));
	} catch (error) {
		return null;
	}
}

async function fileExists(uri) {
	if (hasFileSystemApi()) {
		return (await safeStat(uri)) !== null;
	}
	return (await safeRead(uri)) !== null;
}

// `Uri.joinPath` اتضافت في 1.45؛ البديل بناء المسار على uri.with
function joinUri(base, part) {
	if (vscode.Uri && typeof vscode.Uri.joinPath === 'function') {
		return vscode.Uri.joinPath(base, part);
	}
	const path = String(base.path || '');
	return base.with({ path: (path === '/' ? '' : path) + '/' + part });
}

function symbolEntry(name) {
	let entry = projectIndex.symbols.get(name);
	if (!entry) {
		entry = { definitions: [], references: [], fileKinds: new Map() };
		projectIndex.symbols.set(name, entry);
	}
	return entry;
}

// مرور واحد على نص الملف: كل كلمة بره النصوص والتعليقات، وتعريفاتها
function definitionKind(occurrence) {
	const before = occurrence.masked.slice(0, occurrence.start);
	if (/(^|[^\u0600-\u06FF\w])دالة\s+$/.test(before)) {
		return vscode.SymbolKind.Function;
	}
	if (/(^|[^\u0600-\u06FF\w])صنف\s+$/.test(before)) {
		return vscode.SymbolKind.Class;
	}
	return vscode.SymbolKind.Variable;
}

function addTextToIndex(uri, text) {
	const path = uri.toString();
	const names = new Set();
	for (const occurrence of occurrencesInText(text)) {
		const entry = symbolEntry(occurrence.word);
		const location = locationFor(uri, occurrence);
		entry.references.push(location);
		if (isDefinitionSite(occurrence)) {
			entry.definitions.push(location);
			// نوع الرمز بيتخزن لكل ملف، عشان يتعاد حسابه لما ملف يتشال أو يتفهرس تاني
			entry.fileKinds.set(path, definitionKind(occurrence));
			if (!entry.kind) {
				entry.kind = entry.fileKinds.get(path);
			}
		}
		names.add(occurrence.word);
	}
	projectIndex.fileNames.set(path, names);
	// أسماء الاستيراد المحلية لكل ملف، عشان إعادة التسمية تعرف مين بيعتمد على الاسم
	const imported = new Set();
	for (const entry of parseImports(text)) {
		const local = importedLocalName(entry);
		if (local) {
			imported.add(local);
		}
	}
	projectIndex.imports.set(path, imported);
}

function removeFileFromIndex(path) {
	const names = projectIndex.fileNames.get(path);
	if (!names) {
		return;
	}
	for (const name of names) {
		const entry = projectIndex.symbols.get(name);
		if (!entry) {
			continue;
		}
		entry.definitions = entry.definitions.filter((location) => location.uri.toString() !== path);
		entry.references = entry.references.filter((location) => location.uri.toString() !== path);
		// النوع بيتعاد حسابه من الملفات اللي لسه فيها تعريف، ما يفضلش نوع ملف اتشال
		entry.fileKinds.delete(path);
		const remainingKind = entry.fileKinds.values().next();
		entry.kind = remainingKind.done ? undefined : remainingKind.value;
		if (!entry.definitions.length && !entry.references.length) {
			projectIndex.symbols.delete(name);
		}
	}
	projectIndex.fileNames.delete(path);
	projectIndex.imports.delete(path);
}

async function indexFile(uri) {
	const path = uri.toString();
	const stat = await safeStat(uri);
	if (!stat) {
		removeFileFromIndex(path);
		projectIndex.files.delete(path);
		return;
	}
	const mtime = typeof stat.mtime === 'number' ? stat.mtime : 0;
	const known = projectIndex.files.get(path);
	if (known && known.mtime === mtime) {
		return;
	}
	if (typeof stat.size === 'number' && stat.size > PROJECT_MAX_FILE_CHARS) {
		removeFileFromIndex(path);
		projectIndex.files.delete(path);
		return;
	}
	if (projectIndex.chars > PROJECT_MAX_TOTAL_CHARS) {
		return;
	}
	const text = await safeRead(uri);
	if (text === null) {
		removeFileFromIndex(path);
		projectIndex.files.delete(path);
		return;
	}
	// على النسخ اللي مفيهاش workspace.fs مفيش stat.size، فبنفحص السقف بعد القراءة
	if (text.length > PROJECT_MAX_FILE_CHARS) {
		removeFileFromIndex(path);
		projectIndex.files.delete(path);
		return;
	}
	removeFileFromIndex(path);
	addTextToIndex(uri, text);
	projectIndex.chars += text.length - (known ? known.chars || 0 : 0);
	projectIndex.files.set(path, { uri, mtime, chars: text.length, version: undefined });
}

async function buildProjectIndex() {
	let files = [];
	try {
		files = (await vscode.workspace.findFiles(PROJECT_GLOB, PROJECT_EXCLUDE, PROJECT_MAX_FILES)) || [];
	} catch (error) {
		files = [];
	}
	for (const uri of files.slice(0, PROJECT_MAX_FILES)) {
		if (projectIndex.chars > PROJECT_MAX_TOTAL_CHARS) {
			break;
		}
		await indexFile(uri);
	}
}

// البناء lazy: أول ما أي provider يتنادى، مش على التفعيل
function ensureProjectIndex() {
	if (projectIndex.built) {
		return Promise.resolve();
	}
	if (projectIndex.loading) {
		return projectIndex.loading;
	}
	projectIndex.loading = buildProjectIndex()
		.catch(() => {})
		.then(() => {
			projectIndex.built = true;
			projectIndex.loading = null;
		});
	return projectIndex.loading;
}

// الملف المفتوح بيتفهرس من نسخته الحالية (document.version)، من غير قراءة من القرص
function refreshDocument(document) {
	const path = document.uri.toString();
	const known = projectIndex.files.get(path);
	if (known && known.version === document.version) {
		return;
	}
	const text = document.getText();
	removeFileFromIndex(path);
	// نفس سقف الحجم بيتطبق على الملف المفتوح كمان
	if (text.length > PROJECT_MAX_FILE_CHARS) {
		projectIndex.files.set(path, {
			uri: document.uri,
			mtime: known ? known.mtime : 0,
			chars: text.length,
			version: document.version
		});
		return;
	}
	addTextToIndex(document.uri, text);
	projectIndex.files.set(path, {
		uri: document.uri,
		mtime: known ? known.mtime : 0,
		chars: text.length,
		version: document.version
	});
}

// استيرادات الملف: `استورد حزمة [ك اسم]` و`من حزمة استورد اسم [ك اسم]`.
// القراءة بالكلمات مش بالسطور، فالاستيراد اللي اتقسم على سطرين بيتقرا عادي.
function parseImports(text) {
	const imports = [];
	const source = String(text);
	// كل سطر بيتقنّع لوحده، وطول السطر بيفضل زي ما هو، فالأعمدة بتتحسب صح حتى مع CRLF
	const maskedLines = source.split(/\r?\n/).map((line) => maskCode(line));
	const masked = maskedLines.join('\n');
	const lineStarts = [];
	let offset = 0;
	for (const line of maskedLines) {
		lineStarts.push(offset);
		offset += line.length + 1;
	}
	// بحث ثنائي على بدايات الأسطر، فحساب الموضع مش بيكبر مع عدد الأسطر
	const lineOf = (index) => {
		let low = 0;
		let high = lineStarts.length - 1;
		while (low < high) {
			const middle = (low + high + 1) >> 1;
			if (lineStarts[middle] <= index) {
				low = middle;
			} else {
				high = middle - 1;
			}
		}
		return low;
	};
	const positionOf = (index) => {
		const line = lineOf(index);
		return { line, character: index - lineStarts[line] };
	};

	const tokens = [];
	const tokenPattern = /\S+/g;
	let found;
	while ((found = tokenPattern.exec(masked)) !== null) {
		tokens.push({ text: found[0], index: found.index });
	}
	// اسم الحزمة أو العنصر: مش كلمة من كلمات الاستيراد، ومفيهوش علامات اقتباس
	const usable = (token) =>
		!!token && !/^(استورد|من|ك)$/.test(token.text) && !/[#"']/.test(token.text);
	// بعد آخر جزء من الاستيراد مفيش كلام تاني على نفس السطر، وإلا يبقى الاستيراد مشوّه
	const lineEndsAfter = (index, token) => !token || lineOf(token.index) !== lineOf(index);

	for (let i = 0; i < tokens.length; i++) {
		const token = tokens[i].text;
		if (token === 'استورد') {
			const spec = tokens[i + 1];
			if (!usable(spec)) {
				continue;
			}
			let alias = null;
			let lastIndex = i + 1;
			const aliasKeyword = tokens[i + 2];
			if (aliasKeyword && aliasKeyword.text === 'ك' && lineOf(aliasKeyword.index) === lineOf(spec.index)) {
				const aliasName = tokens[i + 3];
				if (!usable(aliasName) || lineOf(aliasName.index) !== lineOf(spec.index)) {
					continue;
				}
				alias = aliasName.text;
				lastIndex = i + 3;
			}
			if (!lineEndsAfter(tokens[lastIndex].index, tokens[lastIndex + 1])) {
				continue;
			}
			imports.push({
				kind: 'import',
				spec: spec.text,
				alias,
				at: positionOf(spec.index),
				start: positionOf(tokens[i].index),
				end: positionOf(tokens[lastIndex].index + tokens[lastIndex].text.length)
			});
			continue;
		}
		if (token === 'من') {
			const spec = tokens[i + 1];
			const keyword = tokens[i + 2];
			const name = tokens[i + 3];
			if (!usable(spec) || !keyword || keyword.text !== 'استورد' || !usable(name)) {
				continue;
			}
			let alias = null;
			let lastIndex = i + 3;
			const aliasKeyword = tokens[i + 4];
			if (aliasKeyword && aliasKeyword.text === 'ك' && lineOf(aliasKeyword.index) === lineOf(name.index)) {
				const aliasName = tokens[i + 5];
				if (!usable(aliasName) || lineOf(aliasName.index) !== lineOf(name.index)) {
					continue;
				}
				alias = aliasName.text;
				lastIndex = i + 5;
			}
			if (!lineEndsAfter(tokens[lastIndex].index, tokens[lastIndex + 1])) {
				continue;
			}
			imports.push({
				kind: 'from',
				spec: spec.text,
				name: name.text,
				alias,
				at: positionOf(name.index),
				start: positionOf(tokens[i].index),
				end: positionOf(tokens[lastIndex].index + tokens[lastIndex].text.length)
			});
		}
	}
	return imports;
}

function importsFor(document) {
	const key = document.uri.toString() + ':' + document.version;
	const cached = importsCache.get(key);
	if (cached) {
		return cached;
	}
	const imports = parseImports(document.getText());
	importsCache.set(key, imports);
	return imports;
}

function lastSegmentOfSpec(spec) {
	const parts = String(spec).split('.').filter(Boolean);
	return parts.length ? parts[parts.length - 1] : '';
}

function importedLocalName(entry) {
	if (entry.alias) {
		return entry.alias;
	}
	return entry.kind === 'from' ? entry.name : lastSegmentOfSpec(entry.spec);
}

// النسبي: عدد النقط ناقص واحد طلوع لفوق. النقطي: تدرّج فولدرات من جذر المشروع
function resolveSpecBase(fromUri, spec) {
	const text = String(spec || '');
	let base = null;
	let parts = [];
	if (text.startsWith('.')) {
		let dots = 0;
		while (text.charAt(dots) === '.') {
			dots++;
		}
		const rest = text.slice(dots);
		parts = rest ? rest.split('.').filter(Boolean) : [];
		base = uriDir(fromUri);
		for (let step = 1; step < dots; step++) {
			base = uriDir(base);
		}
	} else {
		parts = text.split('.').filter(Boolean);
		base = workspaceRootUri(fromUri) || uriDir(fromUri);
	}
	if (!base) {
		return null;
	}
	for (const part of parts) {
		base = joinUri(base, part);
	}
	return base;
}

function isBuiltinModule(spec) {
	const text = String(spec || '');
	return text.indexOf('.') === -1 && BUILTIN_MODULES.indexOf(text) !== -1;
}

// وحدة مدمجة في الـC: مفيش ملف، فالتعريف هو سطر الاستيراد على طول
function isNativeModule(spec) {
	return NATIVE_MODULES.indexOf(String(spec || '')) !== -1;
}

// امتدادات ملفات المكتبات المدمجة، بالترتيب اللي بنجرب بيه
const BUILTIN_SUFFIXES = ['.aliflib', '.alif', '.الف', ''];

// كاش مجلد المكتبات المدمجة: بيتحسب مرة لكل قيمة alif.interpreterPath
let builtinLibraryCache = { interpreter: null, dir: null, files: new Map() };

function clearBuiltinLibraryCache() {
	builtinLibraryCache = { interpreter: null, dir: null, files: new Map() };
}

function nodeModule(name) {
	try {
		return require(name);
	} catch (error) {
		return null;
	}
}

// مسار المفسّر الفعلي: المسار المظبوط زي ما هو، والاسم المجرد بيتدوّر عليه في PATH
function interpreterExecutablePath(setting) {
	const nodePath = nodeModule('path');
	const nodeFs = nodeModule('fs');
	if (!nodePath || !nodeFs) {
		return null;
	}
	if (nodePath.isAbsolute(setting) || /[\\/]/.test(setting)) {
		return setting;
	}
	const parts = String(process.env.PATH || '').split(nodePath.delimiter).filter(Boolean);
	const extensions =
		process.platform === 'win32'
			? String(process.env.PATHEXT || '.EXE;.CMD;.BAT').split(';').filter(Boolean)
			: [''];
	// الاسم زي ما هو الأول (عشان alif.exe مثلاً)، وبعد كده بامتدادات PATHEXT
	const candidates = [setting];
	for (const extension of extensions) {
		const name = setting + extension;
		if (!candidates.includes(name)) {
			candidates.push(name);
		}
	}
	for (const part of parts) {
		for (const name of candidates) {
			const candidate = nodePath.join(part, name);
			try {
				if (nodeFs.existsSync(candidate) && nodeFs.statSync(candidate).isFile()) {
					return candidate;
				}
			} catch (error) {
				// مسار مش مقروء: نكمل اللي بعده
			}
		}
	}
	return null;
}

// مجلد المكتبات المدمجة جنب المفسّر (dirname/alif + /library)، أو null لو مش موجود
function builtinLibraryDir() {
	const setting = String(vscode.workspace.getConfiguration('alif').get('interpreterPath', 'alif') || 'alif');
	if (builtinLibraryCache.interpreter === setting) {
		return builtinLibraryCache.dir;
	}
	builtinLibraryCache = { interpreter: setting, dir: null, files: new Map() };
	const nodePath = nodeModule('path');
	const nodeFs = nodeModule('fs');
	const executable = interpreterExecutablePath(setting);
	if (!nodePath || !nodeFs || !executable) {
		return null;
	}
	try {
		const candidate = nodePath.join(nodePath.dirname(executable), 'library');
		if (nodeFs.existsSync(candidate) && nodeFs.statSync(candidate).isDirectory()) {
			builtinLibraryCache.dir = candidate;
		}
	} catch (error) {
		builtinLibraryCache.dir = null;
	}
	return builtinLibraryCache.dir;
}

// ملف المكتبة المدمجة: بنجرب الامتدادات بالترتيب، والنتيجة بتتخزن حتى لو مكانش موجود
async function builtinLibraryUri(name) {
	if (isWeb()) {
		return null;
	}
	const dir = builtinLibraryDir();
	if (!dir) {
		return null;
	}
	if (builtinLibraryCache.files.has(name)) {
		return builtinLibraryCache.files.get(name);
	}
	const nodePath = nodeModule('path');
	let found = null;
	for (const suffix of BUILTIN_SUFFIXES) {
		const file = nodePath ? nodePath.join(dir, name + suffix) : dir + '/' + name + suffix;
		const candidate = vscode.Uri.file(file);
		if (await fileExists(candidate)) {
			found = candidate;
			break;
		}
	}
	builtinLibraryCache.files.set(name, found);
	return found;
}

// تعريف الاسم جوه ملف مكتبة مدمجة، أو أول الملف لو الاسم مش معرّف هناك
async function builtinDefinition(uri, name) {
	const text = await safeRead(uri);
	if (text !== null && name) {
		for (const occurrence of occurrencesInText(text)) {
			if (occurrence.word === name && isDefinitionSite(occurrence)) {
				return locationFor(uri, occurrence);
			}
		}
	}
	return new vscode.Location(uri, new vscode.Range(0, 0, 0, 0));
}

async function resolveModuleFile(fromUri, spec) {
	if (!spec || isBuiltinModule(spec)) {
		return null;
	}
	const base = resolveSpecBase(fromUri, spec);
	if (!base) {
		return null;
	}
	for (const suffix of PROJECT_SUFFIXES) {
		const candidate = base.with({ path: base.path + suffix });
		if (await fileExists(candidate)) {
			return candidate;
		}
	}
	return null;
}

async function resolveImportedFile(fromUri, spec, name) {
	if (!spec || isBuiltinModule(spec) || !name || name === '*') {
		return resolveModuleFile(fromUri, spec);
	}
	const base = resolveSpecBase(fromUri, spec);
	if (base) {
		for (const suffix of PROJECT_SUFFIXES) {
			const candidate = base.with({ path: base.path + '/' + name + suffix });
			if (await fileExists(candidate)) {
				return candidate;
			}
		}
	}
	// الاسم مش وحدة فرعية، فيمكن يكون رمز جوه الحزمة نفسها
	return resolveModuleFile(fromUri, spec);
}

// خريطة الحزمة → ملف بتتحسب مرة واحدة وتتخزن
async function resolveCached(fromUri, spec, name) {
	const key = fromUri.toString() + '|' + spec + '|' + (name || '');
	if (moduleCache.has(key)) {
		return moduleCache.get(key);
	}
	const resolved = name ? await resolveImportedFile(fromUri, spec, name) : await resolveModuleFile(fromUri, spec);
	moduleCache.set(key, resolved);
	return resolved;
}

// لو الكلمة مستوردة: الملف الهدف والاسم اللي بيتدوّر عليه جواه
async function importedTarget(document, word) {
	for (const entry of importsFor(document)) {
		if (importedLocalName(entry) !== word) {
			continue;
		}
		// مكتبة مدمجة: بنحاول نلاقي ملفها جنب المفسّر، وإلا التعريف هو سطر الاستيراد نفسه
		if (isBuiltinModule(entry.spec)) {
			const library = isNativeModule(entry.spec) ? null : await builtinLibraryUri(entry.spec);
			if (library) {
				return {
					builtinFile: library,
					name: entry.kind === 'from' && entry.name !== '*' ? entry.name : '',
					moduleOnly: entry.kind !== 'from' || entry.name === '*'
				};
			}
			return { builtin: true, spec: entry.spec, at: entry.at || { line: 0, character: 0 } };
		}
		const uri =
			entry.kind === 'from'
				? await resolveCached(document.uri, entry.spec, entry.name)
				: await resolveCached(document.uri, entry.spec, null);
		if (!uri) {
			return null;
		}
		const name = entry.kind === 'from' && entry.name !== '*' ? entry.name : lastSegmentOfSpec(entry.spec);
		return { uri, name, moduleOnly: entry.kind !== 'from' || entry.name === '*' };
	}
	return null;
}

function importLocation(document, spec, at) {
	const start = at || { line: 0, character: 0 };
	return new vscode.Location(
		document.uri,
		new vscode.Range(start.line, start.character, start.line, start.character + String(spec).length)
	);
}

function projectDefinition(document, word, imported) {
	if (imported) {
		if (imported.builtinFile) {
			if (imported.moduleOnly) {
				return new vscode.Location(imported.builtinFile, new vscode.Range(0, 0, 0, 0));
			}
			return builtinDefinition(imported.builtinFile, imported.name);
		}
		if (imported.builtin) {
			return importLocation(document, imported.spec, imported.at);
		}
		const entry = projectIndex.symbols.get(imported.name);
		const target = imported.uri.toString();
		if (entry) {
			const inTarget = entry.definitions.find((location) => location.uri.toString() === target);
			if (inTarget) {
				return inTarget;
			}
		}
		// استيراد حزمة كاملة: التعريف هو الحزمة نفسها، فأول الملف مقبول.
		// أما `من ... استورد اسم` فالاسم مش معرّف جوه الملف الهدف، ومنخترعش تعريف.
		if (imported.moduleOnly) {
			return new vscode.Location(imported.uri, new vscode.Range(0, 0, 0, 0));
		}
		return undefined;
	}
	const entry = projectIndex.symbols.get(word);
	if (!entry || !entry.definitions.length) {
		return undefined;
	}
	const self = document.uri.toString();
	return entry.definitions.find((location) => location.uri.toString() === self) || entry.definitions[0];
}

function projectReferences(word) {
	const entry = projectIndex.symbols.get(word);
	return entry ? entry.references.slice() : [];
}

// ---------- تحديث الفهرس تدريجيًا ----------

function isAlifUri(uri) {
	const path = String((uri && (uri.path || uri.fsPath)) || '').toLowerCase();
	return PROJECT_SUFFIXES.some((suffix) => path.endsWith(suffix.toLowerCase()));
}

function registerProjectIndex(context) {
	const reindex = (uri) => {
		indexFile(uri).catch(() => {});
	};
	const forget = (uri) => {
		const path = uri.toString();
		removeFileFromIndex(path);
		projectIndex.files.delete(path);
		moduleCache.clear();
	};
	const resetIndex = () => {
		projectIndex.built = false;
		projectIndex.loading = null;
		projectIndex.files.clear();
		projectIndex.symbols.clear();
		projectIndex.fileNames.clear();
		projectIndex.imports.clear();
		projectIndex.chars = 0;
		moduleCache.clear();
		importsCache.clear();
	};
	const watch = (register, handler) => {
		if (typeof register === 'function') {
			context.subscriptions.push(register(handler));
		}
	};
	watch(vscode.workspace.onDidChangeWorkspaceFolders, () => resetIndex());
	context.subscriptions.push(
		vscode.workspace.onDidSaveTextDocument((document) => {
			if (!projectIndex.built || document.languageId !== 'alif') {
				return;
			}
			const path = document.uri.toString();
			const text = document.getText();
			removeFileFromIndex(path);
			addTextToIndex(document.uri, text);
			projectIndex.files.set(path, {
				uri: document.uri,
				mtime: 0,
				chars: text.length,
				version: document.version
			});
		}),
	);
	// أحداث الملفات (1.41): بتتسجل بس لو موجودة
	watch(vscode.workspace.onDidCreateFiles, (event) => {
		moduleCache.clear();
		for (const uri of (event && event.files) || []) {
			if (isAlifUri(uri)) {
				reindex(uri);
			}
		}
	});
	watch(vscode.workspace.onDidDeleteFiles, (event) => {
		for (const uri of (event && event.files) || []) {
			forget(uri);
		}
	});
	watch(vscode.workspace.onDidRenameFiles, (event) => {
		moduleCache.clear();
		for (const file of (event && event.files) || []) {
			if (file && file.oldUri) {
				forget(file.oldUri);
			}
			if (file && file.newUri && isAlifUri(file.newUri)) {
				reindex(file.newUri);
			}
		}
	});
}

// ---------- تعريف ومراجع المشروع ----------

function registerDefinitionProvider() {
	return vscode.languages.registerDefinitionProvider('alif', {
		async provideDefinition(document, position) {
			const wordRange = document.getWordRangeAtPosition(position, WORD_AT_POSITION);
			if (!wordRange) {
				return undefined;
			}
			const word = document.getText(wordRange);
			try {
				await ensureProjectIndex();
				refreshDocument(document);
				const imported = await importedTarget(document, word);
				return projectDefinition(document, word, imported);
			} catch (error) {
				// أي فشل في الفهرس أو الحل بيرجع فاضي بهدوء
				return undefined;
			}
		},
	});
}

// موقع سطر الاستيراد لو الكلمة جاية من مكتبة مدمجة
function builtinImportLocation(document, word) {
	for (const entry of importsFor(document)) {
		if (importedLocalName(entry) !== word || !isBuiltinModule(entry.spec)) {
			continue;
		}
		return importLocation(document, entry.spec, entry.at);
	}
	return null;
}

// ---------- مخطط الملف ----------

// آخر سطر في البلوك اللي بيبدأ من السطر ده، حسب التزحزح
function blockEndLine(lines, startLine) {
	const baseIndent = indentOf(lines[startLine]);
	let end = startLine;
	for (let i = startLine + 1; i < lines.length; i++) {
		const line = lines[i];
		if (!line.trim() || line.trim().startsWith('#')) {
			continue;
		}
		if (indentOf(line) <= baseIndent) {
			// `نهاية` بنفس تزحزح الفاتحة جزء من البلوك، فمدى الرمز لازم يغطيها
			const keyword = line.trim().split(/[\s(]/)[0];
			if (indentOf(line) === baseIndent && keyword === 'نهاية') {
				end = i;
			}
			break;
		}
		end = i;
	}
	return end;
}

// الرموز الدلالية: تمييز اسم الدالة والصنف والمتغيّر في التلوين
const SEMANTIC_TOKEN_TYPES = ['function', 'class', 'variable'];

function semanticTokensOf(document) {
	const lines = document.getText().split(/\r?\n/);
	const raw = [];
	for (let i = 0; i < lines.length; i++) {
		const masked = maskCode(lines[i]);
		if (!masked.trim()) {
			continue;
		}
		const block = /^\s*(دالة|صنف)\s+([^\s(:]+)/.exec(masked);
		if (block) {
			const start = masked.indexOf(block[2], block.index + block[1].length);
			raw.push({ line: i, start, length: block[2].length, type: block[1] === 'دالة' ? 0 : 1 });
			continue;
		}
		const assign = /^\s*([\u0600-\u06FFa-zA-Z_][\u0600-\u06FFa-zA-Z0-9_]*)\s*=(?!=)/.exec(masked);
		if (assign) {
			const start = masked.indexOf(assign[1]);
			raw.push({ line: i, start, length: assign[1].length, type: 2 });
		}
	}
	raw.sort((first, second) => first.line - second.line || first.start - second.start);
	const data = [];
	let previousLine = 0;
	let previousStart = 0;
	for (const token of raw) {
		const deltaLine = token.line - previousLine;
		const deltaStart = deltaLine === 0 ? token.start - previousStart : token.start;
		data.push(deltaLine, deltaStart, token.length, token.type, 0);
		previousLine = token.line;
		previousStart = token.start;
	}
	return new vscode.SemanticTokens(new Uint32Array(data));
}

function registerSemanticTokensProvider() {
	const legend = new vscode.SemanticTokensLegend(SEMANTIC_TOKEN_TYPES, []);
	return vscode.languages.registerDocumentSemanticTokensProvider('alif', {
		provideDocumentSemanticTokens: (document) => semanticTokensOf(document)
	}, legend);
}

// طي البلوكات: الدالة والصنف والشرط والحلقة، وتعليقات متتالية
function foldingRangesOf(document) {
	const lines = document.getText().split(/\r?\n/);
	const ranges = [];
	const commentKind = vscode.FoldingRangeKind && vscode.FoldingRangeKind.Comment;
	const opener = /^(دالة|صنف|اذا|بينما|لاجل|لكل|حاول|خلل)[\s(]/;
	for (let i = 0; i < lines.length; i++) {
		const trimmed = leadingTrim(lines[i]);
		if (!trimmed) {
			continue;
		}
		// التعليقات بتتقري من السطر نفسه، لأن maskCode بيشيل محتواها
		if (trimmed.startsWith('#')) {
			let last = i;
			while (last + 1 < lines.length && leadingTrim(lines[last + 1]).startsWith('#')) {
				last++;
			}
			if (last > i) {
				ranges.push({ start: i, end: last, kind: commentKind });
			}
			i = last;
			continue;
		}
		// البلوك لازم يفتح بنقطتين في آخر السطر، والسطر اللي بعده متزحزح
		const masked = leadingTrim(maskCode(lines[i])).replace(/[ \t]+$/, '');
		if (!opener.test(masked) || !masked.endsWith(':')) {
			continue;
		}
		let end = blockEndLine(lines, i);
		// فروع السلسلة (اواذا/والا/خلل) بنفس التزحزح جزء من نفس الطي
		const baseIndent = indentOf(lines[i]);
		for (let next = end + 1; next < lines.length; next++) {
			const branch = leadingTrim(maskCode(lines[next])).replace(/[ \t]+$/, '');
			if (!branch) {
				break;
			}
			if (indentOf(lines[next]) !== baseIndent || !/^(اواذا|والا|خلل)([\s:]|$)/.test(branch)) {
				break;
			}
			const branchEnd = blockEndLine(lines, next);
			if (branchEnd <= end) {
				break;
			}
			end = branchEnd;
			next = end;
		}
		if (end > i) {
			ranges.push({ start: i, end });
		}
	}
	return ranges;
}

function registerFoldingRangeProvider() {
	return vscode.languages.registerFoldingRangeProvider('alif', {
		provideFoldingRanges: (document) => foldingRangesOf(document)
	});
}

// رموز الملف: الدوال والأصناف والمتغيرات، متداخلة حسب التزحزح
function documentSymbols(document) {
	const lines = document.getText().split(/\r?\n/);
	const found = [];
	for (let i = 0; i < lines.length; i++) {
		const masked = maskCode(lines[i]);
		if (!masked.trim()) {
			continue;
		}
		const indent = indentOf(lines[i]);
		const block = /^\s*(دالة|صنف)\s+([^\s(:]+)/.exec(masked);
		if (block) {
			const name = block[2];
			const start = masked.indexOf(name, block.index + block[1].length);
			found.push({
				name,
				kind: block[1] === 'دالة' ? vscode.SymbolKind.Function : vscode.SymbolKind.Class,
				line: i,
				start,
				end: start + name.length,
				indent
			});
			continue;
		}
		const assign = /^\s*([\u0600-\u06FFa-zA-Z_][\u0600-\u06FFa-zA-Z0-9_]*)\s*=(?!=)/.exec(masked);
		if (assign) {
			const start = masked.indexOf(assign[1]);
			found.push({
				name: assign[1],
				kind: vscode.SymbolKind.Variable,
				line: i,
				start,
				end: start + assign[1].length,
				indent
			});
		}
	}

	const symbols = [];
	const stack = [];
	const seenVariables = new Set();
	for (const item of found) {
		// إعادة إسناد نفس الاسم في نفس النطاق مش تعريف جديد، فمش بتعمل رمز تاني
		if (item.kind === vscode.SymbolKind.Variable) {
			const key = item.indent + ':' + item.name;
			if (seenVariables.has(key)) {
				continue;
			}
			seenVariables.add(key);
		}
		const lastLine = item.kind === vscode.SymbolKind.Variable ? item.line : blockEndLine(lines, item.line);
		const symbol = new vscode.DocumentSymbol(
			item.name,
			'',
			item.kind,
			new vscode.Range(item.line, 0, lastLine, lines[lastLine].length),
			new vscode.Range(item.line, item.start, item.line, item.end)
		);
		while (stack.length && stack[stack.length - 1].indent >= item.indent) {
			stack.pop();
		}
		if (stack.length) {
			stack[stack.length - 1].symbol.children.push(symbol);
		} else {
			symbols.push(symbol);
		}
		// المتغيرات مش حاويات، فمش بتستقبل اللي بعدها كأولاد
		if (item.kind !== vscode.SymbolKind.Variable) {
			stack.push({ indent: item.indent, symbol });
		}
	}
	return symbols;
}

// ---------- تظليل الظهورات ----------

// ---------- إجراءات الكود ----------

// المسار النقطي من جذر المشروع لملف، من غير امتداد
function importSpecFor(fromUri, targetUri) {
	const root = workspaceRootUri(fromUri);
	if (!root) {
		return null;
	}
	const rootPath = String(root.path || '').replace(/\/+$/, '');
	const targetPath = String(targetUri.path || '');
	if (!targetPath.startsWith(rootPath + '/')) {
		return null;
	}
	let relative = targetPath.slice(rootPath.length + 1);
	for (const suffix of PROJECT_SUFFIXES) {
		if (relative.endsWith(suffix)) {
			relative = relative.slice(0, -suffix.length);
			break;
		}
	}
	return relative.split('/').join('.');
}

// إجراء سريع: استيراد اسم معرّف في ملف تاني
function missingImportAction(document, word) {
	const entry = projectIndex.symbols.get(word);
	if (!entry || !entry.definitions.length) {
		return null;
	}
	const self = document.uri.toString();
	const target = entry.definitions.find((location) => location.uri.toString() !== self);
	if (!target) {
		return null;
	}
	// الاسم مستورد في الملف أصلًا؟ يبقى مفيش استيراد تاني
	if (importsFor(document).some((imported) => importedLocalName(imported) === word)) {
		return null;
	}
	const spec = importSpecFor(document.uri, target.uri);
	if (!spec) {
		return null;
	}
	const moduleName = spec.split('.').pop();
	const statement = moduleName === word ? `استورد ${spec}` : `من ${spec} استورد ${word}`;
	const action = new vscode.CodeAction(`استورد ${word}`, vscode.CodeActionKind.QuickFix);
	action.edit = new vscode.WorkspaceEdit();
	action.edit.insert(document.uri, new vscode.Position(0, 0), statement + '\n');
	return action;
}

// إجراءات سريعة: شيل الاستيرادات اللي الاسم بتاعها مش مستخدم في الملف
function unusedImportActions(document) {
	const occurrences = codeOccurrences(document);
	const lines = document.getText().split(/\r?\n/);
	const actions = [];
	for (const entry of importsFor(document)) {
		const local = importedLocalName(entry);
		const line = entry.at ? entry.at.line : -1;
		if (!local || line < 0) {
			continue;
		}
		const used = occurrences.some((occurrence) => occurrence.word === local && occurrence.line !== line);
		if (used) {
			continue;
		}
		const action = new vscode.CodeAction(
			`احذف الاستيراد غير المستخدم: ${local}`,
			vscode.CodeActionKind.QuickFix
		);
		const first = entry.start ? entry.start.line : line;
		const last = entry.end ? entry.end.line : line;
		action.edit = new vscode.WorkspaceEdit();
		if (last >= lines.length - 1) {
			action.edit.delete(document.uri, new vscode.Range(first, 0, last, lines[last].length));
		} else {
			action.edit.delete(document.uri, new vscode.Range(first, 0, last + 1, 0));
		}
		actions.push(action);
	}
	return actions;
}

// إجراء: رتّب الاستيرادات اللي في أول الملف، من مدى الاستيراد نفسه مش من سطر واحد
function organizeImportsAction(document) {
	const lines = document.getText().split(/\r?\n/);
	const imports = parseImports(document.getText()).filter((entry) => entry.start && entry.end);
	if (imports.length < 2) {
		return null;
	}
	// كل حاجة قبل أول استيراد لازم تكون فاضية، وكل استيراد لازم يبدأ سطر لوحده
	const first = imports[0].start.line;
	for (let i = 0; i < first; i++) {
		if (maskCode(lines[i]).trim()) {
			return null;
		}
	}
	const blocks = [];
	for (const entry of imports) {
		const previous = blocks[blocks.length - 1];
		if (previous && entry.start.line <= previous.last) {
			return null;
		}
		blocks.push({
			first: entry.start.line,
			last: entry.end.line,
			text: lines.slice(entry.start.line, entry.end.line + 1).join('\n')
		});
	}
	// التعليقات بين الاستيرادات حدود، فمفيش ترتيب بيعديها
	const groups = [];
	for (const block of blocks) {
		const group = groups[groups.length - 1];
		if (group && block.first === group[group.length - 1].last + 1) {
			group.push(block);
		} else {
			groups.push([block]);
		}
	}
	let changed = false;
	const ordered = [];
	for (const group of groups) {
		const sorted = group.slice().sort((a, b) => a.text.localeCompare(b.text, 'ar'));
		if (sorted.some((block, index) => block.text !== group[index].text)) {
			changed = true;
		}
		ordered.push(...sorted);
	}
	if (!changed) {
		return null;
	}
	const action = new vscode.CodeAction('رتّب الاستيرادات', vscode.CodeActionKind.SourceOrganizeImports);
	action.edit = new vscode.WorkspaceEdit();
	// كل مجموعة استيرادات متتالية بتتبدل لوحدها، فاللي بينها من تعليق أو سطر فاضي بيفضل زي ما هو
	let cursor = 0;
	for (const group of groups) {
		const sorted = group.slice().sort((a, b) => a.text.localeCompare(b.text, 'ar'));
		const replacement = sorted.map((block) => block.text).join('\n');
		const original = group.map((block) => block.text).join('\n');
		cursor += group.length;
		if (replacement === original) {
			continue;
		}
		const groupLast = group[group.length - 1].last;
		action.edit.replace(
			document.uri,
			new vscode.Range(group[0].first, 0, groupLast, lines[groupLast].length),
			replacement
		);
	}
	return action;
}

function registerCodeActionsProvider() {
	return vscode.languages.registerCodeActionsProvider(
		'alif',
		{
			async provideCodeActions(document, range) {
				try {
					await ensureProjectIndex();
					refreshDocument(document);
					const actions = [];
					const wordRange = document.getWordRangeAtPosition(range.start, WORD_AT_POSITION);
					if (wordRange && isCodeRange(document, wordRange)) {
						const word = document.getText(wordRange);
						const entry = projectIndex.symbols.get(word);
						const self = document.uri.toString();
						const definedHere =
							entry && entry.definitions.some((location) => location.uri.toString() === self);
						if (word && !definedHere) {
							const action = missingImportAction(document, word);
							if (action) {
								actions.push(action);
							}
						}
						// «لاجل» بقت «لكل»: الإصلاح بيتعرض على الكلمة في الكود بس
						if (word === 'لاجل') {
							const fix = new vscode.CodeAction('استبدل «لاجل» بـ«لكل»', vscode.CodeActionKind.QuickFix);
							fix.edit = new vscode.WorkspaceEdit();
							fix.edit.replace(document.uri, wordRange, 'لكل');
							fix.isPreferred = true;
							actions.push(fix);
						}
					}
					actions.push(...unusedImportActions(document));
					const organize = organizeImportsAction(document);
					if (organize) {
						actions.push(organize);
					}
					return actions;
				} catch (error) {
					return [];
				}
			}
		},
		{ providedCodeActionKinds: [vscode.CodeActionKind.QuickFix, vscode.CodeActionKind.SourceOrganizeImports] }
	);
}

// ---------- إعادة التسمية ----------

const NAME_PATTERN = /^[\u0600-\u06FFa-zA-Z_][\u0600-\u06FFa-zA-Z0-9_]*$/;

// الاسم صالح لو مش كلمة من كلمات اللغة ومش اسم مكتبة مدمجة
function isReservedName(name) {
	const text = String(name || '');
	if (!text || /^[.\s]/.test(text) || /[+*/\\^=<>!]/.test(text)) {
		return false;
	}
	return Object.prototype.hasOwnProperty.call(DOCS, text) || isBuiltinModule(text);
}

function registerRenameProvider() {
	return vscode.languages.registerRenameProvider('alif', {
		prepareRename(document, position) {
			const wordRange = document.getWordRangeAtPosition(position, WORD_AT_POSITION);
			if (!wordRange) {
				return null;
			}
			const word = document.getText(wordRange);
			// كلمة محجوزة أو كلمة جوه نص أو تعليق: مفيش تسمية من الأصل
			if (!word || isBuiltinModule(word) || isReservedName(word) || !isCodeRange(document, wordRange)) {
				return null;
			}
			return { range: wordRange, placeholder: word };
		},
		async provideRenameEdits(document, position, newName) {
			const wordRange = document.getWordRangeAtPosition(position, WORD_AT_POSITION);
			if (!wordRange) {
				return null;
			}
			const word = document.getText(wordRange);
			const target = String(newName || '').trim();
			if (!NAME_PATTERN.test(target) || isReservedName(target)) {
				return null;
			}
			if (isBuiltinModule(word) || isReservedName(word) || !isCodeRange(document, wordRange)) {
				return null;
			}
			try {
				await ensureProjectIndex();
				refreshDocument(document);
				const entry = projectIndex.symbols.get(word);
				if (!entry || !entry.definitions.length) {
					return null;
				}
				const self = document.uri.toString();
				const home = entry.definitions.find((location) => location.uri.toString() === self);
				const definingPath = (home || entry.definitions[0]).uri.toString();
				// الاسم اللي بيتغير هو بتاع تعريف الملف ده، والملفات اللي بتستورده بس.
				// ملف تاني فيه نفس الاسم بتعريفه الخاص مالوش علاقة.
				const related = new Set([definingPath]);
				for (const [path, imported] of projectIndex.imports) {
					if (imported.has(word)) {
						related.add(path);
					}
				}
				const locations = projectReferences(word).filter((location) =>
					related.has(location.uri.toString())
				);
				if (!locations.length) {
					return null;
				}
				const edit = new vscode.WorkspaceEdit();
				for (const location of locations) {
					edit.replace(location.uri, location.range, target);
				}
				return edit;
			} catch (error) {
				return null;
			}
		}
	});
}


// ---------- تسلسل النداء ----------

const CALL_HIERARCHY_LIMIT = 100;

// أقرب تعريف دالة فوق السطر (أو السطر نفسه) وبنفس النطاق أو أوسع
function enclosingFunctionOf(lines, line) {
	const target = Math.min(Math.max(line, 0), lines.length - 1);
	const baseIndent = indentOf(lines[target] || '');
	for (let i = target; i >= 0; i--) {
		const match = /^(\s*)دالة\s+([\u0600-\u06FFa-zA-Z0-9_]+)/.exec(lines[i]);
		if (!match) {
			continue;
		}
		if (i === target || indentOf(lines[i]) <= baseIndent) {
			return { name: match[2], line: i, indent: indentOf(lines[i]) };
		}
	}
	return null;
}

function callHierarchyItem(name, uri, line, start, end) {
	const range = new vscode.Range(line, start, line, end);
	const selection = new vscode.Range(line, start, line, end);
	if (typeof vscode.CallHierarchyItem === 'function') {
		return new vscode.CallHierarchyItem(vscode.SymbolKind.Function, name, '', uri, range, selection);
	}
	return { name, kind: vscode.SymbolKind.Function, detail: '', uri, range, selectionRange: selection };
}

// نص الملف محفوظ عشان ما يتقراش مرتين في نفس الطلب، وبيتفضّى أول ما ملف يتغير
const hierarchyTextCache = new Map();

function clearHierarchyTextCache() {
	hierarchyTextCache.clear();
}

async function textOfUri(uri) {
	const key = uri.toString();
	if (hierarchyTextCache.has(key)) {
		return hierarchyTextCache.get(key);
	}
	const text = await safeRead(uri);
	hierarchyTextCache.set(key, text);
	return text;
}

function isCallSite(maskedLine, endCharacter) {
	return leadingTrim(maskedLine.slice(endCharacter)).startsWith('(');
}

function registerCallHierarchyProvider(context) {
	if (context) {
		context.subscriptions.push(
			vscode.workspace.onDidChangeTextDocument(() => clearHierarchyTextCache()),
			vscode.workspace.onDidSaveTextDocument(() => clearHierarchyTextCache()),
			vscode.workspace.onDidCloseTextDocument(() => clearHierarchyTextCache())
		);
	}
	return vscode.languages.registerCallHierarchyProvider('alif', {
		async prepareCallHierarchy(document, position) {
			try {
				const wordRange = document.getWordRangeAtPosition(position, WORD_AT_POSITION);
				if (!wordRange) {
					return null;
				}
				const word = document.getText(wordRange);
				await ensureProjectIndex();
				refreshDocument(document);
				const entry = projectIndex.symbols.get(word);
				if (!entry || !entry.definitions.length) {
					return null;
				}
				const self = document.uri.toString();
				const definition =
					entry.definitions.find((location) => location.uri.toString() === self) || entry.definitions[0];
				return [
					callHierarchyItem(
						word,
						definition.uri,
						definition.range.start.line,
						definition.range.start.character,
						definition.range.end.character
					)
				];
			} catch (error) {
				return null;
			}
		},

		async provideCallHierarchyIncomingCalls(item) {
			try {
				await ensureProjectIndex();
				const entry = projectIndex.symbols.get(item.name);
				if (!entry) {
					return [];
				}
				const groups = new Map();
				const selfPath = item.uri.toString();
				const defLine = item.range ? item.range.start.line : -1;
				for (const location of entry.references) {
					const locationPath = location.uri.toString();
					// النداء بيتحسب للتعريف المختار بس: نفس الملف، أو ملف بيستورد الاسم من هنا
					if (locationPath !== selfPath) {
						const imported = projectIndex.imports.get(locationPath);
						if (!imported || !imported.has(item.name)) {
							continue;
						}
					}
					const text = await textOfUri(location.uri);
					if (text === null) {
						continue;
					}
					const lines = text.split(/\r?\n/);
					const lineText = lines[location.range.start.line];
					if (lineText === undefined) {
						continue;
					}
					const maskedLine = maskCode(lineText);
					// سطر التعريف مش نداء، حتى لو الاسم بعده قوس
					if (leadingTrim(maskedLine).startsWith('دالة ' + item.name)) {
						continue;
					}
					if (!isCallSite(maskedLine, location.range.end.character)) {
						continue;
					}
					let host = enclosingFunctionOf(lines, location.range.start.line);
					// النداء لازم يكون جوه جسم الدالة، مش بعد نهايتها
					if (host && blockEndLine(lines, host.line) < location.range.start.line) {
						host = null;
					}
					// سطر التعريف نفسه مش نداء للتعريف
					if (locationPath === selfPath && defLine === location.range.start.line) {
						continue;
					}
					const key = location.uri.toString() + ':' + (host ? host.line : -1);
					if (!groups.has(key)) {
						groups.set(key, {
							item: callHierarchyItem(
								host ? host.name : item.name,
								location.uri,
								host ? host.line : location.range.start.line,
								host ? indentOf(lines[host.line]) : location.range.start.character,
								host
									? indentOf(lines[host.line]) + host.name.length
									: location.range.end.character
							),
							fromRanges: []
						});
					}
					groups.get(key).fromRanges.push(location.range);
					if (groups.size >= CALL_HIERARCHY_LIMIT) {
						break;
					}
				}
				return [...groups.values()];
			} catch (error) {
				return [];
			}
		},
		async provideCallHierarchyOutgoingCalls(item) {
			try {
				await ensureProjectIndex();
				const text = await textOfUri(item.uri);
				if (text === null) {
					return [];
				}
				const lines = text.split(/\r?\n/);
				const first = item.range.start.line;
				const last = Math.min(blockEndLine(lines, first), lines.length - 1);
				const found = new Map();
				for (let i = first; i <= last; i++) {
					const masked = maskCode(lines[i]);
					const pattern = /([\u0600-\u06FFa-zA-Z0-9_]+)\s*\(/g;
					let match;
					while ((match = pattern.exec(masked)) !== null) {
						const name = match[1];
						const entry = projectIndex.symbols.get(name);
						if (!entry || !entry.definitions.length || name === item.name) {
							continue;
						}
						const definition = entry.definitions[0];
						if (!found.has(name)) {
							found.set(name, {
								item: callHierarchyItem(
									name,
									definition.uri,
									definition.range.start.line,
									definition.range.start.character,
									definition.range.end.character
								),
								fromRanges: []
							});
						}
						found.get(name).fromRanges.push(new vscode.Range(i, match.index, i, match.index + name.length));
						if (found.size >= CALL_HIERARCHY_LIMIT) {
							break;
						}
					}
				}
				return [...found.values()];
			} catch (error) {
				return [];
			}
		}
	});
}

// ---------- رموز مساحة العمل ----------

const WORKSPACE_SYMBOL_LIMIT = 200;

function registerWorkspaceSymbolProvider() {
	return vscode.languages.registerWorkspaceSymbolProvider({
		async provideWorkspaceSymbols(query) {
			try {
				await ensureProjectIndex();
				// الملفات المفتوحة اللي فيها تعديلات لسه ما اتحفظتش لازم تتحدّث في الفهرس
				for (const open of vscode.workspace.textDocuments || []) {
					if (open.languageId === 'alif' && isAlifUri(open.uri)) {
						refreshDocument(open);
					}
				}
				const text = String(query || '').trim();
				const results = [];
				for (const [name, entry] of projectIndex.symbols) {
					if (!entry.definitions.length) {
						continue;
					}
					if (text && name.indexOf(text) === -1) {
						continue;
					}
					results.push(
						new vscode.SymbolInformation(
							name,
							entry.kind || vscode.SymbolKind.Variable,
							'',
							entry.definitions[0]
						)
					);
					if (results.length >= WORKSPACE_SYMBOL_LIMIT) {
						break;
					}
				}
				return results;
			} catch (error) {
				return [];
			}
		}
	});
}

function registerDocumentHighlightProvider() {
	return vscode.languages.registerDocumentHighlightProvider('alif', {
		provideDocumentHighlights(document, position) {
			const wordRange = document.getWordRangeAtPosition(position, WORD_AT_POSITION);
			if (!wordRange) {
				return [];
			}
			const word = document.getText(wordRange);
			// الكلمة اللي تحت المؤشر لازم تكون كود، مش جوه نص ولا تعليق
			if (!word || !isCodeRange(document, wordRange)) {
				return [];
			}
			try {
				const highlights = [];
				for (const occurrence of codeOccurrences(document)) {
					if (occurrence.word !== word) {
						continue;
					}
					highlights.push(
						new vscode.DocumentHighlight(
							new vscode.Range(occurrence.line, occurrence.start, occurrence.line, occurrence.end),
							vscode.DocumentHighlightKind.Text
						)
					);
				}
				return highlights;
			} catch (error) {
				return [];
			}
		}
	});
}

function registerDocumentSymbolProvider() {
	return vscode.languages.registerDocumentSymbolProvider('alif', {
		provideDocumentSymbols(document) {
			try {
				return documentSymbols(document);
			} catch (error) {
				return [];
			}
		}
	});
}

function registerReferenceProvider() {
	return vscode.languages.registerReferenceProvider('alif', {
		async provideReferences(document, position) {
			const wordRange = document.getWordRangeAtPosition(position, WORD_AT_POSITION);
			if (!wordRange) {
				return [];
			}
			const word = document.getText(wordRange);
			try {
				await ensureProjectIndex();
				refreshDocument(document);
				const locations = projectReferences(word);
				const builtin = builtinImportLocation(document, word);
				if (builtin) {
					const known = locations.some(
						(location) =>
							location.uri.toString() === builtin.uri.toString() &&
							location.range.start.line === builtin.range.start.line &&
							location.range.start.character === builtin.range.start.character
					);
					if (!known) {
						locations.push(builtin);
					}
				}
				return locations;
			} catch (error) {
				// الفهرس مش متاح: مفيش مراجع
				return [];
			}
		},
	});
}

// ---------- التشخيصات ----------

const BLOCK_OPENERS = ['دالة', 'اذا', 'اواذا', 'والا', 'بينما', 'لاجل', 'لكل', 'صنف', 'حاول', 'خلل'];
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
	// trimStart اتضافت في Chrome 66، وأقل نسخة معلنة 58، فبنستخدم تعبير نمطي بدالها
	return line.length - line.replace(/^[ \t]+/, '').length;
}

const IDENTIFIER_PATTERN = /[\u0600-\u06FFa-zA-Z0-9_]+/g;

function identifiersOf(line) {
	return line.match(IDENTIFIER_PATTERN) || [];
}

// يقسّم قايمة معاملات على الفاصلة العادية أو العربية، والأقواس اللي جوه بتتحسب مع بعضها
function splitParameters(text) {
	const parts = [];
	let depth = 0;
	let current = '';
	let quote = null;
	for (let i = 0; i < text.length; i++) {
		const ch = text.charAt(i);
		// اللي جوه نص مش معاملات: فاصلة أو قوس جوه نص ما بيقسموش
		if (quote) {
			if (ch === '\\' && i + 1 < text.length) {
				current += ch + text.charAt(++i);
				continue;
			}
			if (text.slice(i, i + quote.length) === quote) {
				current += quote;
				i += quote.length - 1;
				quote = null;
				continue;
			}
			current += ch;
			continue;
		}
		if (ch === '"' || ch === "'") {
			const triple = text.slice(i, i + 3);
			quote = triple === '"""' || triple === "'''" ? triple : ch;
			current += quote;
			i += quote.length - 1;
			continue;
		}
		if (ch === '(' || ch === '[' || ch === '{') {
			depth++;
		} else if (ch === ')' || ch === ']' || ch === '}') {
			depth--;
		}
		if (depth === 0 && (ch === ',' || ch === '،')) {
			parts.push(current);
			current = '';
			continue;
		}
		current += ch;
	}
	parts.push(current);
	return parts.map((part) => part.trim()).filter(Boolean);
}

// اللي جوه الأقواس بداية من openIndex، أو null لو القوس مش مقفول على نفس السطر
function argumentsInside(line, openIndex) {
	let depth = 0;
	let quote = null;
	for (let i = openIndex; i < line.length; i++) {
		const ch = line.charAt(i);
		if (quote) {
			if (ch === '\\') {
				i++;
				continue;
			}
			if (line.slice(i, i + quote.length) === quote) {
				i += quote.length - 1;
				quote = null;
			}
			continue;
		}
		if (ch === '"' || ch === "'") {
			const triple = line.slice(i, i + 3);
			quote = triple === '"""' || triple === "'''" ? triple : ch;
			i += quote.length - 1;
			continue;
		}
		if (ch === '(') {
			depth++;
		} else if (ch === ')') {
			depth--;
			if (depth === 0) {
				return line.slice(openIndex + 1, i);
			}
		}
	}
	return null;
}

// كل تشخيص بياخد كود ثابت ولينك لصفحة الشرح في وثائق ألف
function makeDiagnostic(range, message, severity, code) {
	const diagnostic = new vscode.Diagnostic(range, message, severity);
	// VS Code بيعرض اللينك لما الكود يبقى {value,target}، وcodeDescription مش مدعومة
	diagnostic.code = { value: code, target: vscode.Uri.parse(DOCS_LINK) };
	return diagnostic;
}

const ERROR_DIAGNOSTIC_CODES = new Set([
	'قوس_مفتوح', 'قوس_بلا_فاتح', 'قوس_غير_مطابق', 'نص_غير_منتهي', 'نص_ثلاثي_غير_منتهي',
	'رقم_غير_صالح', 'نقطتان_ناقصة', 'عدد_المعاملات', 'نوع_غير_متوافق', 'تزحزح_ناقص'
]);

function diagnosticAt(line, start, end, message, code) {
	const severity = ERROR_DIAGNOSTIC_CODES.has(code) ? vscode.DiagnosticSeverity.Error : vscode.DiagnosticSeverity.Warning;
	return makeDiagnostic(new vscode.Range(line, start, line, end), message, severity, code);
}

// تزحزح فيه مسافات وتابات مع بعض: بيخبّط البلوكات لأن العرض بيتغير من محرر لمحرر
function mixedIndentDiagnostics(lines) {
	const diagnostics = [];
	for (let i = 0; i < lines.length; i++) {
		if (lines[i].trim() === '') {
			continue;
		}
		const lead = lines[i].slice(0, indentOf(lines[i]));
		if (lead.includes(' ') && lead.includes('\t')) {
			diagnostics.push(diagnosticAt(i, 0, lead.length, 'التزحزح يجمع مسافات ومحارف جدولة معًا، وهذا يُشوّش كتل الشفرة', 'تزحزح_مختلط'));
		}
	}
	return diagnostics;
}

// استيراد الاسم المحلي بتاعه مش ظاهر في أي سطر تاني في الملف
function unusedImportDiagnostics(text, lines, code) {
	const imports = parseImports(text);
	if (!imports.length) {
		return [];
	}
	const localOf = new Map();
	for (const entry of imports) {
		const name = importedLocalName(entry);
		if (name) {
			localOf.set(name, entry);
		}
	}
	const used = new Set();
	for (let i = 0; i < code.length; i++) {
		for (const token of identifiersOf(code[i])) {
			const entry = localOf.get(token);
			if (entry && entry.at.line !== i) {
				used.add(token);
			}
		}
	}
	const diagnostics = [];
	for (const [name, entry] of localOf) {
		if (used.has(name) || name === '*') {
			continue;
		}
		const line = entry.at.line;
		diagnostics.push(diagnosticAt(line, 0, (lines[line] || '').length, `الاستيراد "${name}" غير مستخدم في الملف`, 'استيراد_غير_مستخدم'));
	}
	return diagnostics;
}

// نفس الاسم متعرّف مرتين في نفس النطاق (نفس التزحزح)
function duplicateDefinitionDiagnostics(lines, code) {
	const diagnostics = [];
	const seen = new Map();
	// الصنف نطاق مستقل: دالة بنفس الاسم في صنفين مش تكرار
	const classes = [];
	for (let i = 0; i < code.length; i++) {
		if (!lines[i].trim()) {
			continue;
		}
		const indent = indentOf(lines[i]);
		while (classes.length && indent <= classes[classes.length - 1].indent) {
			classes.pop();
		}
		const match = /^(?:دالة|صنف)\s+([\u0600-\u06FFa-zA-Z0-9_]+)/.exec(leadingTrim(code[i]));
		if (!match) {
			continue;
		}
		if (leadingTrim(code[i]).slice(0, 4) === 'صنف ') {
			classes.push({ indent: indent, name: match[1] });
		}
		// النطاق بيتحدد بالبلوك اللي جواه: نفس الاسم في فرعين مختلفين مش تكرار
		let owner = classes.length ? classes[classes.length - 1].name + '/' : '';
		for (let back = i - 1; back >= 0; back--) {
			if (lines[back].trim() && indentOf(lines[back]) < indent) {
				owner += back + ':';
				break;
			}
		}
		const key = `${owner}${indent}:${match[1]}`;
		const signature = leadingTrim(code[i]).slice(match[1].length).trim();
		const first = seen.get(key);
		if (first === undefined) {
			seen.set(key, { line: i, signature: signature, kind: match[0].slice(0, 4) });
			continue;
		}
		// إعادة الربط مسموحة في ألف: بنبلّغ بس عن دالتين بنفس الاسم ونفس المعاملات في نفس البلوك
		if (first.kind !== 'دالة' || match[0].slice(0, 4) !== 'دالة' || first.signature !== signature) {
			continue;
		}
		diagnostics.push(diagnosticAt(i, 0, lines[i].length, `"${match[1]}" سبق تعريفه في النطاق نفسه (السطر ${first.line + 1})`, 'تعريف_مكرر'));
	}
	return diagnostics;
}

// نداء بعدد معاملات بره المدى اللي التعريف بيسمح بيه، مع كل تعريفات الاسم مش الأول بس
function argumentCountDiagnostics(lines, code) {
	const functions = new Map();
	for (let i = 0; i < code.length; i++) {
		const match = /^دالة\s+([\u0600-\u06FFa-zA-Z0-9_]+)\s*\(/.exec(leadingTrim(code[i]));
		if (!match) {
			continue;
		}
		const openIndex = code[i].indexOf('(', indentOf(lines[i]) + match[0].length - 1);
		const inside = openIndex === -1 ? null : argumentsInside(code[i], openIndex);
		if (inside === null) {
			continue;
		}
		const params = splitParameters(inside);
		const signature = signatureOf(params);
		if (!functions.has(match[1])) {
			functions.set(match[1], []);
		}
		functions.get(match[1]).push({ min: signature.min, max: signature.max, line: i, receiver: signature.receiver });
	}
	const diagnostics = [];
	if (!functions.size) {
		return diagnostics;
	}
	for (let i = 0; i < code.length; i++) {
		if (!code[i].includes('(') || /^(?:دالة|صنف)\s/.test(leadingTrim(lines[i]))) {
			continue;
		}
		const callPattern = /([\u0600-\u06FFa-zA-Z0-9_]+)\s*\(/g;
		let found;
		while ((found = callPattern.exec(code[i])) !== null) {
			const definitions = functions.get(found[1]);
			if (!definitions) {
				continue;
			}
			// القيم نفسها من السطر الأصلي: النصوص متقنّعة في code، فـ(\"س\") كانت بتتحسب صفر معامل
			const inside = argumentsInside(lines[i], found.index + found[0].length - 1);
			if (inside === null) {
				continue;
			}
			const args = splitParameters(inside);
			// نداء بأسماء معاملات: الترتيب مش هو ترتيب التعريف، فما نحكمش
			if (args.some((arg) => isNamedArgument(arg))) {
				continue;
			}
			const member = found.index > 0 && lines[i].charAt(found.index - 1) === '.';
			const count = inside.trim() ? args.length : 0;
			const fits = definitions.some((definition) => {
				if (definition.line === i) {
					return true;
				}
				// نداء على كائن: المستلم ممكن يتحسب معامل أول (دالة صنف) وممكن لأ (دالة وحدة)
				const withReceiver = count + 1;
				const low = member ? count : count;
				const high = member ? withReceiver : count;
				return (low >= definition.min && low <= definition.max) || (high >= definition.min && high <= definition.max);
			});
			if (fits) {
				continue;
			}
			const definition = definitions[0];
			const expected = definition.min === definition.max ? `${definition.min}` : `${definition.min}–${definition.max}`;
			diagnostics.push(diagnosticAt(i, 0, lines[i].length, `"${found[1]}" تأخذ ${expected} معامل، والنداء هنا بـ${count}`, 'عدد_المعاملات'));
		}
	}
	return diagnostics;
}

// المدى الحقيقي للمعاملات: القيم الافتراضية اختيارية، واللي بعد «*» مفتاحي مش مكاني
function signatureOf(params) {
	let positional = 0;
	let optional = 0;
	let receiver = false;
	let keywordOnly = false;
	for (let index = 0; index < params.length; index++) {
		const param = params[index].trim();
		if (!param) {
			continue;
		}
		if (param === '*') {
			keywordOnly = true;
			continue;
		}
		if (param.slice(0, 2) === '**') {
			return { min: positional - optional, max: Infinity, receiver: receiver };
		}
		if (param.charAt(0) === '*') {
			// المعامل المتغير بيسقّط الحد الأقصى بس؛ المطلوب اللي قبله يفضل مطلوب
			return { min: positional - optional, max: Infinity, receiver: receiver };
		}
		if (index === 0 && param === 'هذا') {
			receiver = true;
		}
		if (keywordOnly) {
			continue;
		}
		positional += 1;
		if (param.indexOf('=') !== -1) {
			optional += 1;
		}
	}
	return { min: positional - optional, max: positional, receiver: receiver };
}

function isNamedArgument(arg) {
	const text = String(arg);
	const at = text.indexOf('=');
	if (at <= 0) {
		return false;
	}
	const before = text.slice(at - 1, at + 1);
	const after = text.slice(at, at + 2);
	return before !== '=' && before !== '!' && before !== '<' && before !== '>' && after !== '==';
}

// trimStart محتاجة Chrome 66، وأقل نسخة معلنة 58، فبنستخدم تعبير نمطي بدالها
function leadingTrim(text) {
	return String(text).replace(/^[ \t]+/, '');
}

// نصوص وأرقام: نص مش مقفول، ورقم بصيغة غير صالحة، ونقطتين ناقصة بعد فاتحة كتلة
function literalDiagnostics(lines) {
	const diagnostics = [];
	let quote = null;
	let quoteLine = 0;
	for (let i = 0; i < lines.length; i++) {
		const line = lines[i];
		const openedInside = quote !== null;
		let j = 0;
		while (j < line.length) {
			if (quote) {
				// """ أو \'\'\' مهرّبة جوه النص مش بتقفله
				if (line.charAt(j) === '\\') {
					j += 2;
					continue;
				}
				if (line.slice(j, j + 3) === quote) {
					quote = null;
					j += 3;
					continue;
				}
				j++;
				continue;
			}
			const ch = line.charAt(j);
			if (ch === '#') {
				break;
			}
			const triple = line.slice(j, j + 3);
			if (triple === '"""' || triple === "'''") {
				quote = triple;
				quoteLine = i;
				j += 3;
				continue;
			}
			if (ch === '"' || ch === "'") {
				const start = j;
				j++;
				let closed = false;
				while (j < line.length) {
					if (line.charAt(j) === '\\') {
						j += 2;
						continue;
					}
					if (line.charAt(j) === ch) {
						j++;
						closed = true;
						break;
					}
					j++;
				}
				if (!closed) {
					diagnostics.push(diagnosticAt(i, start, start + 1, 'نص لم يتم إنهاؤه في هذا السطر', 'نص_غير_منتهي'));
				}
				continue;
			}
			j++;
		}
		if (openedInside) {
			continue;
		}
		const masked = maskCode(line);
		numberDiagnostics(masked, i, diagnostics);
	}
	if (quote) {
		diagnostics.push(diagnosticAt(quoteLine, 0, lines[quoteLine].length, 'نص متعدد الأسطر لم يتم إنهاؤه', 'نص_ثلاثي_غير_منتهي'));
	}
	return diagnostics;
}

function numberDiagnostics(masked, line, diagnostics) {
	// بادئات الأنظمة في ألف عربية ولاتينية: س/x للستعشري، ث/b للثنائي، م/o للثماني.
	// بنفحص كل خانات الرقم، مش أول خانة بس، لأن 0b102 خطأ زي 0b2 بالظبط
	const rules = [
		{ prefixes: ['x', 'X', '\u0633'], digits: /[0-9a-fA-F_]/, message: 'رقم ستعشري غير صحيح' },
		{ prefixes: ['b', 'B', '\u062B'], digits: /[01_]/, message: 'رقم ثنائي غير صحيح' },
		{ prefixes: ['o', 'O', '\u0645'], digits: /[0-7_]/, message: 'رقم ثماني غير صحيح' }
	];
	for (const rule of rules) {
		for (const prefix of rule.prefixes) {
			const pattern = new RegExp('(^|[^\\w\\u0600-\\u06FF])0' + prefix + '([0-9A-Za-z_\\u0600-\\u06FF]*)', 'g');
			let found;
			while ((found = pattern.exec(masked)) !== null) {
				const digits = found[2];
				// المحلل اللغوي في ألف بيتخطى الحروف العربية جوه الرقم (أرقام عربية وبادئات عربية)،
				// فما نحكمش عليها هنا؛ الحكم على الخانات اللاتينية بس
				const valid =
					digits.length > 0 &&
					digits.split('').every((ch) => rule.digits.test(ch) || /[\u0600-\u06FF]/.test(ch));
				if (!valid) {
					const start = found.index + found[1].length;
					diagnostics.push(diagnosticAt(line, start, start + 2 + digits.length, rule.message, 'رقم_غير_صالح'));
				}
			}
		}
	}
}

// نقطتين ناقصة بعد فاتحة كتلة: السطر اللي بعده متزحزح، والشرط مش مكمّل على سطر تاني
function colonDiagnostics(lines) {
	const diagnostics = [];
	for (let i = 0; i < lines.length; i++) {
		const masked = maskCode(lines[i]);
		const trimmed = masked.trim();
		if (!trimmed || !startsWithKeyword(trimmed, BLOCK_OPENERS)) {
			continue;
		}
		const last = trimmed.charAt(trimmed.length - 1);
		if (last === ':' || last === ',' || last === '\\') {
			continue;
		}
		// بلوك في سطر واحد: النقطتين موجودة وبعدها شفرة
		const colonAt = trimmed.indexOf(':');
		if (colonAt !== -1 && trimmed.slice(colonAt + 1).trim()) {
			continue;
		}
		if (openBrackets(trimmed) !== 0) {
			continue;
		}
		diagnostics.push(diagnosticAt(i, 0, lines[i].length, `نسيت ':' بعد "${trimmed.split(/[\s(]/)[0]}"`, 'نقطتان_ناقصة'));
	}
	return diagnostics;
}

// ألف بتسمح بضرب النص في رقم (تكرار)، وبتمنع الطرح والقسمة والباقي عليه.
// الفحص ده بيفترض افتراضًا صريحًا: الاسم اللي بيتحط له نص مرة واحدة في الملف ومش بيتغير،
// أو نص ثابت مكتوب في السطر نفسه. أي حالة تانية مش بنحكم عليها.
const STRING_BLOCKED_OPS = { '-': 'الطرح', '/': 'القسمة', '%': 'حساب الباقي' };

function stringLiteralAt(text) {
	const trimmed = text.trim();
	if (trimmed.length < 2) {
		return null;
	}
	const first = trimmed.charAt(0);
	const last = trimmed.charAt(trimmed.length - 1);
	if ((first === '"' || first === "'") && last === first) {
		return trimmed;
	}
	return null;
}

// نصوص السطر وموضع نهايتها، عشان نعرف العامل اللي بعد النص من غير ما نتلخبط في علامات التنصيص
function blockedStringOperations(line) {
	const hits = [];
	let i = 0;
	while (i < line.length) {
		const ch = line.charAt(i);
		if (ch === '#') {
			break;
		}
		if (ch === '"' || ch === "'") {
			const start = i;
			const triple = line.slice(i, i + 3);
			const quote = triple === '"""' || triple === "'''" ? triple : ch;
			i += quote.length;
			while (i < line.length) {
				if (line.charAt(i) === '\\') {
					i += 2;
					continue;
				}
				if (line.slice(i, i + quote.length) === quote) {
					i += quote.length;
					break;
				}
				i++;
			}
			let j = i;
			while (j < line.length && (line.charAt(j) === ' ' || line.charAt(j) === '\t')) {
				j++;
			}
			const op = line.charAt(j);
			if (STRING_BLOCKED_OPS[op] && line.charAt(j + 1) !== '=') {
				let k = j + 1;
				while (k < line.length && (line.charAt(k) === ' ' || line.charAt(k) === '\t')) {
					k++;
				}
				// لازم يبقى بعد العامل قيمة، مش قوس قافل أو نهاية سطر
				if (k < line.length && ')]}'.indexOf(line.charAt(k)) === -1) {
					hits.push({ start: start, end: k, op: op });
				}
			}
			continue;
		}
		i++;
	}
	return hits;
}

// فهرس أول ظهور للنص بداية من موضع، مع تخطي المهرّب بـ backslash
function indexOfUnescaped(line, needle, from) {
	for (let i = from; i <= line.length - needle.length; i++) {
		if (line.charAt(i) === '\\') {
			i++;
			continue;
		}
		if (line.startsWith(needle, i)) {
			return i;
		}
	}
	return -1;
}

// أسطر جوه نص ثلاثي: مش كود، فما ينفعش أي فحص سطري يحكم عليها
function multilineStringLines(lines) {
	const inside = new Set();
	let quote = null;
	for (let i = 0; i < lines.length; i++) {
		const line = lines[i];
		if (quote) {
			inside.add(i);
			if (indexOfUnescaped(line, quote, 0) !== -1) {
				quote = null;
			}
			continue;
		}
		let j = 0;
		while (j < line.length) {
			const ch = line.charAt(j);
			if (ch === '#') {
				break;
			}
			const triple = line.slice(j, j + 3);
			if (triple === '"""' || triple === "'''") {
				const rest = indexOfUnescaped(line, triple, j + 3);
				if (rest === -1) {
					quote = triple;
					inside.add(i);
					break;
				}
				j = rest + 3;
				continue;
			}
			if (ch === '"' || ch === "'") {
				j++;
				while (j < line.length) {
					if (line.charAt(j) === '\\') {
						j += 2;
						continue;
					}
					if (line.charAt(j) === ch) {
						j++;
						break;
					}
					j++;
				}
				continue;
			}
			j++;
		}
	}
	return inside;
}

function typeDiagnostics(lines, code) {
	const diagnostics = [];
	const insideString = multilineStringLines(lines);
	const assignments = new Map();
	const params = new Set();
	for (let i = 0; i < code.length; i++) {
		const definition = /^\s*دالة\s+[\u0600-\u06FFa-zA-Z0-9_]+\s*\(([^)]*)\)/.exec(code[i]);
		if (definition) {
			for (const param of definition[1].split(/[,،]/)) {
				const name = param.trim().split(/[=*\s]/)[0];
				if (name) {
					params.add(name);
				}
			}
		}
		const assign = /^\s*([\u0600-\u06FFa-zA-Z0-9_]+)\s*=\s*(.*)$/.exec(lines[i]);
		if (!assign) {
			continue;
		}
		const name = assign[1];
		const value = assign[2].trim();
		if (!assignments.has(name)) {
			assignments.set(name, { count: 0, stringLine: -1 });
		}
		const entry = assignments.get(name);
		entry.count += 1;
		if (stringLiteralAt(value) !== null) {
			entry.stringLine = i;
		}
	}
	// الاسم اللي بيتحط له نص مرة واحدة بس، ومش معامل دالة، ومش بيتغير في مكان تاني
	const stringNames = new Map();
	for (const [name, entry] of assignments) {
		if (entry.count === 1 && entry.stringLine !== -1 && !params.has(name)) {
			stringNames.set(name, entry.stringLine);
		}
	}

	for (let i = 0; i < code.length; i++) {
		const masked = code[i];
		if (!masked.trim() || masked.trim().startsWith('#') || insideString.has(i)) {
			continue;
		}
		// نص ثابت جنبه عامل ممنوع: "نص" - 1
		for (const hit of blockedStringOperations(lines[i])) {
			diagnostics.push(
				diagnosticAt(i, hit.start, hit.end, `نص ثابت مع ${STRING_BLOCKED_OPS[hit.op]}: ألف بتسمح بضرب النص في رقم للتكرار، ولا تسمح بـ${STRING_BLOCKED_OPS[hit.op]} على النص`, 'نوع_غير_متوافق')
			);
		}
		// اسم مربوط بنص، وجاء بعد عامل ممنوع
		for (const [name, stringLine] of stringNames) {
			if (i === stringLine) {
				continue;
			}
			const pattern = new RegExp('(^|[^\\u0600-\\u06FFa-zA-Z0-9_.])' + name + '\\s*([-\/%])(?!=)', 'g');
			let hit;
			while ((hit = pattern.exec(masked)) !== null) {
				const op = hit[2];
				const at = hit.index + hit[1].length;
				diagnostics.push(
					diagnosticAt(i, at, at + name.length + 1, `"${name}" نص حسب تعريفه في السطر ${stringLine + 1}، و${STRING_BLOCKED_OPS[op]} على النص غير مسموح في ألف`, 'نوع_غير_متوافق')
				);
			}
		}
	}
	return diagnostics;
}

function openBrackets(text) {
	let depth = 0;
	for (let index = 0; index < text.length; index++) {
		const ch = text.charAt(index);
		if (ch === '(' || ch === '[' || ch === '{') {
			depth++;
		} else if (ch === ')' || ch === ']' || ch === '}') {
			depth--;
		}
	}
	return depth;
}

// فحص الأقواس على مستوى الملف كله: القوس ممكن يتقسم على سطور، فالحكم في آخر الملف
function bracketDiagnostics(lines) {
	const stack = [];
	const diagnostics = [];
	let quote = null;
	for (let i = 0; i < lines.length; i++) {
		const line = lines[i];
		let j = 0;
		while (j < line.length) {
			if (quote) {
				// """ أو \'\'\' مهرّبة جوه النص مش بتقفله
				if (line.charAt(j) === '\\') {
					j += 2;
					continue;
				}
				if (line.slice(j, j + 3) === quote) {
					quote = null;
					j += 3;
					continue;
				}
				j++;
				continue;
			}
			const ch = line.charAt(j);
			if (ch === '#') {
				break;
			}
			const triple = line.slice(j, j + 3);
			if (triple === '"""' || triple === "'''") {
				quote = triple;
				j += 3;
				continue;
			}
			if (ch === '"' || ch === "'") {
				j++;
				while (j < line.length) {
					if (line.charAt(j) === '\\') {
						j += 2;
						continue;
					}
					if (line.charAt(j) === ch) {
						j++;
						break;
					}
					j++;
				}
				continue;
			}
			if (ch === '(' || ch === '[' || ch === '{') {
				stack.push({ ch: ch, line: i, col: j });
				j++;
				continue;
			}
			if (ch === ')' || ch === ']' || ch === '}') {
				const open = stack.pop();
				if (!open) {
					diagnostics.push(diagnosticAt(i, j, j + 1, 'قوس غالق بلا فاتح', 'قوس_بلا_فاتح'));
				} else if (!closingMatches(open.ch, ch)) {
					diagnostics.push(diagnosticAt(i, j, j + 1, 'القوس الغالق لا يطابق الفاتح', 'قوس_غير_مطابق'));
				}
				j++;
				continue;
			}
			j++;
		}
	}
	for (const open of stack) {
		diagnostics.push(diagnosticAt(open.line, open.col, open.col + 1, 'قوس غير مغلق', 'قوس_مفتوح'));
	}
	return diagnostics;
}

function closingMatches(open, close) {
	return (
		(open === '(' && close === ')') || (open === '[' && close === ']') || (open === '{' && close === '}')
	);
}

function computeDiagnostics(document) {
	const diagnostics = [];
	const text = document.getText();
	const lines = text.split(/\r?\n/);
	const code = lines.map((line) => maskCode(line));

	for (let i = 0; i < lines.length; i++) {
		const line = lines[i];
		const trimmed = line.trim();
		if (!trimmed || trimmed.startsWith('#')) {
			continue;
		}
		if (!startsWithKeyword(line, BLOCK_OPENERS)) {
			continue;
		}
		// بلوك في سطر واحد: اللي بعد النقطتين شفرة، فمفيش سطر متزحزح بعده
		const colonAt = trimmed.indexOf(':');
		if (colonAt !== -1 && trimmed.slice(colonAt + 1).trim()) {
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
				diagnosticAt(
					next,
					0,
					nextLine.length,
					`السطر التالي لـ"${trimmed.split(/[\s(]/)[0]}" يجب أن يكون متزحزحًا داخل الكتلة`,
					'تزحزح_ناقص'
				)
			);
		}
	}

	diagnostics.push(...mixedIndentDiagnostics(lines));
	diagnostics.push(...legacyKeywordDiagnostics(code));
	diagnostics.push(...bracketDiagnostics(lines));
	diagnostics.push(...literalDiagnostics(lines));
	diagnostics.push(...colonDiagnostics(lines));
	diagnostics.push(...typeDiagnostics(lines, code));
	diagnostics.push(...unusedImportDiagnostics(text, lines, code));
	diagnostics.push(...duplicateDefinitionDiagnostics(lines, code));
	diagnostics.push(...argumentCountDiagnostics(lines, code));
	return diagnostics;
}

// «لاجل» بقت «لكل» في اللغة: بنشخّصها في الكود بس، مش جوه نص ولا تعليق
function legacyKeywordDiagnostics(code) {
	const diagnostics = [];
	const legacy = /لاجل/g;
	const isWordChar = (ch) => !!ch && /[\u0600-\u06FFa-zA-Z0-9_]/.test(ch);
	for (let i = 0; i < code.length; i++) {
		legacy.lastIndex = 0;
		let match;
		// كل تكرار في السطر، وحدود الكلمة أي حاجة مش حرف ولا رقم ولا شرطة سفلية
		while ((match = legacy.exec(code[i])) !== null) {
			const start = match.index;
			if (isWordChar(code[i][start - 1]) || isWordChar(code[i][start + 'لاجل'.length])) {
				continue;
			}
			diagnostics.push(
				makeDiagnostic(
					new vscode.Range(i, start, i, start + 'لاجل'.length),
					'«لاجل» أصبحت «لكل» في اللغة.',
					vscode.DiagnosticSeverity.Warning,
					'كلمة_قديمة'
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
			problemCounts.delete(document.uri.toString());
			renderProblems();
			return;
		}
		const found = computeDiagnostics(document);
		collection.set(document.uri, found);
		problemCounts.set(document.uri.toString(), countsOf(found));
		renderProblems();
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
		vscode.workspace.onDidCloseTextDocument((document) => {
			collection.delete(document.uri);
			problemCounts.delete(document.uri.toString());
			renderProblems();
		})
	);

	if (vscode.window.activeTextEditor) {
		run(vscode.window.activeTextEditor.document);
	}
}

// ---------- تلميحات أسماء المعاملات ----------

const INLAY_SETTING = 'inlayHints.parameterNames';

function inlayHintsEnabled() {
	const config = vscode.workspace.getConfiguration('alif');
	const value = config && typeof config.get === 'function' ? config.get(INLAY_SETTING, true) : true;
	return value !== false;
}

// أسماء معاملات الدوال المعرّفة في الملف، من سطر التعريف نفسه
function functionParametersOf(code) {
	const functions = new Map();
	for (let i = 0; i < code.length; i++) {
		const match = /^دالة\s+([\u0600-\u06FFa-zA-Z0-9_]+)\s*\(/.exec(leadingTrim(code[i]));
		if (!match) {
			continue;
		}
		const openIndex = code[i].indexOf('(', indentOf(code[i]) + match[0].length - 1);
		const inside = openIndex === -1 ? null : argumentsInside(code[i], openIndex);
		if (inside === null) {
			continue;
		}
		const names = [];
		for (const param of splitParameters(inside)) {
			const name = identifiersOf(param)[0];
			// معامل متغيّر العدد مش بنقدر نوزّعه على القيم، فبنسيب الدالة كلها
			if (!name || param.startsWith('...')) {
				names.length = 0;
				break;
			}
			names.push(name);
		}
		if (names.length) {
			functions.set(match[1], names);
		}
	}
	return functions;
}

// حدود كل قيمة جوه النداء على نفس السطر، أو null لو النداء مش مقفول في السطر
function argumentSpans(line, openIndex) {
	const spans = [];
	let depth = 0;
	let start = openIndex + 1;
	for (let i = openIndex + 1; i < line.length; i++) {
		const ch = line[i];
		if (ch === '(' || ch === '[' || ch === '{') {
			depth++;
			continue;
		}
		if (ch === ')' || ch === ']' || ch === '}') {
			if (depth === 0) {
				pushArgumentSpan(spans, line, start, i);
				return spans;
			}
			depth--;
			continue;
		}
		if (depth === 0 && (ch === ',' || ch === '،')) {
			pushArgumentSpan(spans, line, start, i);
			start = i + 1;
		}
	}
	return null;
}

function pushArgumentSpan(spans, line, start, end) {
	while (start < end && /\s/.test(line[start])) {
		start++;
	}
	while (end > start && /\s/.test(line[end - 1])) {
		end--;
	}
	if (end > start) {
		spans.push({ start, end });
	}
}

function makeInlayHint(line, character, label) {
	const position = new vscode.Position(line, character);
	const hint =
		typeof vscode.InlayHint === 'function'
			? new vscode.InlayHint(position, `${label}:`)
			: { position, label: `${label}:` };
	hint.paddingRight = true;
	if (vscode.InlayHintKind && typeof vscode.InlayHintKind.Parameter === 'number') {
		hint.kind = vscode.InlayHintKind.Parameter;
	}
	return hint;
}

function parameterNameHints(document, range) {
	const lines = document.getText().split(/\r?\n/);
	const code = lines.map((line) => maskCode(line));
	const functions = functionParametersOf(code);
	const hints = [];
	if (!functions.size) {
		return hints;
	}
	const first = range && range.start ? Math.max(0, range.start.line) : 0;
	const last = range && range.end ? Math.min(code.length - 1, range.end.line) : code.length - 1;
	for (let i = first; i <= last; i++) {
		if (!code[i].includes('(') || /^(?:دالة|صنف)\s/.test(leadingTrim(lines[i]))) {
			continue;
		}
		const callPattern = /([\u0600-\u06FFa-zA-Z0-9_]+)\s*\(/g;
		let found;
		while ((found = callPattern.exec(code[i])) !== null) {
			const params = functions.get(found[1]);
			if (!params) {
				continue;
			}
			const spans = argumentSpans(code[i], found.index + found[0].length - 1);
			if (!spans) {
				continue;
			}
			// لو النداء مكتوب بأسماء المعاملات، الترتيب مش هو ترتيب التعريف فمنسيب النداء كله
			const named = spans.some((span) => /^[\u0600-\u06FFa-zA-Z0-9_]+\s*=(?!=)/.test(lines[i].slice(span.start, span.end)));
			if (named) {
				continue;
			}
			for (let index = 0; index < spans.length && index < params.length; index++) {
				hints.push(makeInlayHint(i, spans[index].start, params[index]));
			}
		}
	}
	return hints;
}

function registerInlayHints(context) {
	const provider = {
		provideInlayHints(document, range) {
			if (document.languageId !== 'alif' || !inlayHintsEnabled() || document.lineCount > 20000) {
				return [];
			}
			return parameterNameHints(document, range);
		},
	};
	const selector = 'alif';
	let registration = null;
	// الإعداد بيقفل الميزة فعلًا: بنشيل التسجيل بدل ما نسيب التلميحات تترسم
	const sync = () => {
		const wanted = inlayHintsEnabled();
		if (wanted && !registration) {
			registration = vscode.languages.registerInlayHintsProvider(selector, provider);
		} else if (!wanted && registration) {
			registration.dispose();
			registration = null;
		}
	};
	sync();
	context.subscriptions.push(
		new vscode.Disposable(() => {
			if (registration) {
				registration.dispose();
				registration = null;
			}
		})
	);
	if (typeof vscode.workspace.onDidChangeConfiguration === 'function') {
		context.subscriptions.push(
			vscode.workspace.onDidChangeConfiguration((event) => {
				if (!event || typeof event.affectsConfiguration !== 'function' || event.affectsConfiguration('alif.inlayHints')) {
					sync();
				}
			})
		);
	}
}

// ---------- التشغيل ----------

let terminal = null;

function registerRunCommand() {
	return vscode.commands.registerCommand('alif.runCode', async () => {
		// زر واحد: لو فيه برنامج شغال الضغط بيوقفه بدل ما يفتح رسالة
		if (playgroundBusy) {
			stopRun();
			return;
		}
		const editor = activeEditor();
		if (!editor) {
			vscode.window.showInformationMessage('افتح ملف الف أولًا.');
			return;
		}
		if (!isWorkspaceTrusted()) {
			vscode.window.showWarningMessage(
				hasWorkspaceTrustApi()
					? 'الإضافة لا تشغّل الكود في مساحة عمل غير موثوقة. وثّق مساحة العمل (Trust) أولًا ثم شغّل.'
					: 'هذه النسخة من VS Code لا تحتوي على توثيق مساحة العمل (Workspace Trust، منذ الإصدار 1.56). حدّث VS Code أولًا لتتمكن من تشغيل الملف.'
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
			'هذا المستند ليس ملفًا على القرص، لذا لا يمكن تشغيله بالمفسّر المحلي. احفظه في ملف أولًا.'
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
			'لا يوجد مفسّر الف على الجهاز. حدّد مساره في الإعداد alif.interpreterPath، أو شغّل عبر سيرفر التشغيل.',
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
	if (terminal && vscode.window.terminals && vscode.window.terminals.indexOf(terminal) === -1) {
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
	// من غير env.shell (قبل 1.37) مفيش طريقة نعرف بيها الشل، والافتراضي اقتباس POSIX
	// اللي بيشتغل في bash وzsh وPowerShell. على cmd القديم ممكن يحتاج تحديث VS Code.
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

let playgroundSocket = null;
// المقبس اللي لسه بيتصل: الإلغاء لازم يقفله هو كمان مش بس يمنع المحاولة الجاية
let playgroundPending = null;
// رقم لكل محاولة اتصال: الإيقاف بيزوّده فالمحاولات القديمة بتقف بدل ما تفضل تعيد
let playgroundConnectId = 0;
let playgroundBusy = false;
let playgroundRuns = 0;
let runGeneration = 0;

const ERROR_MARK = '\u2716 ';
const ECHO_LINE = /^\s*-{3,}\s*$/;
const INPUT_GUARD = 'ادخل';

// التشغيل في طرفية حقيقية لما المحرر يدعمها، وإلا لوحة مخرجات: المخرج ما يضيعش أبدًا
let runTerminal = null;
let runPty = null;
let runChannel = null;
let runInput = '';
let closingRunTerminal = false;
let runTerminalWatcher = null;

function writeRun(text) {
	if (runPty) {
		// طرفية VS Code محتاجة \r\n: السطر اللي بيجي بـ\n لوحده بينزل سطر مع كل سطر
		runPty.write(String(text).replace(/\r?\n/g, '\r\n'));
	} else if (runChannel) {
		runChannel.append(String(text));
	}
}

function runOutput() {
	return {
		append: (text) => writeRun(text),
		appendLine: (text) => writeRun(String(text) + '\r\n'),
		error: (text) => writeRun(ERROR_MARK + String(text) + '\r\n'),
		clear: () => {},
		show: () => showRunView(),
		dispose: () => disposeRunView()
	};
}

function showRunView() {
	if (runTerminal && runTerminal.show) {
		runTerminal.show();
	} else if (runChannel && runChannel.show) {
		runChannel.show(true);
	}
}

function disposeRunView() {
	runInput = '';
	runPty = null;
	inputPrompt = 0;
	if (runTerminal) {
		const terminal = runTerminal;
		runTerminal = null;
		if (terminal.dispose) {
			terminal.dispose();
		}
	}
	if (runChannel) {
		const channel = runChannel;
		runChannel = null;
		if (channel.dispose) {
			channel.dispose();
		}
	}
}

// الإعداد بيرجّع السلوك القديم (لوحة المخرجات) لو المستخدم عايزه
function runInTerminalEnabled() {
	return vscode.workspace.getConfiguration('alif').get('runInTerminal', false) === true;
}

function openRunView() {
	disposeRunView();
	if (runInTerminalEnabled() && openRunTerminal()) {
		return true;
	}
	openRunChannel();
	return !!runChannel;
}

function openRunChannel() {
	if (!runChannel && vscode.window.createOutputChannel) {
		try {
			runChannel = vscode.window.createOutputChannel('الف');
		} catch (error) {
			runChannel = null;
		}
	}
	if (!runChannel) {
		// مفيش طرفية ولا لوحة: نبلّغ بدل ما يضيع المخرج في صمت
		vscode.window.showErrorMessage('تعذّر فتح لوحة مخرجات التشغيل في هذا المحرر.');
	}
}

// المستخدم قفل الطرفية (أو الإضافة اتخلصت منها) أثناء التشغيل: لازم نقفل الاتصال
// وننضّف حالة «شغال»، وإلا البرنامج بيفضل شغال على السيرفر والواجهة تحجب التشغيل الجاي
function handleRunTerminalClosed() {
	if (closingRunTerminal) {
		return;
	}
	closingRunTerminal = true;
	try {
		disposeRunView();
		if (playgroundBusy) {
			runGeneration += 1;
			closePlayground();
			setRunning(false);
		}
	} finally {
		closingRunTerminal = false;
	}
}

function openRunTerminal() {
	if (runTerminal) {
		return true;
	}
	if (!vscode.window.createTerminal || typeof vscode.EventEmitter !== 'function') {
		return false;
	}
	const writeEmitter = new vscode.EventEmitter();
	const closeEmitter = new vscode.EventEmitter();
	const pty = {
		onDidWrite: writeEmitter.event,
		onDidClose: closeEmitter.event,
		open: () => {},
		close: () => handleRunTerminalClosed(),
		handleInput: (data) => handleRunInput(data)
	};
	try {
		runTerminal = vscode.window.createTerminal({ name: 'الف', pty: pty });
	} catch (error) {
		// مضيف إضافة الويب بيرمي NotSupportedError من غير remote: نكمل على لوحة المخرجات
		if (writeEmitter.dispose) {
			writeEmitter.dispose();
		}
		if (closeEmitter.dispose) {
			closeEmitter.dispose();
		}
		runTerminal = null;
		return false;
	}
	runPty = { write: (text) => writeEmitter.fire(String(text)) };
	if (!runTerminalWatcher && vscode.window.onDidCloseTerminal) {
		runTerminalWatcher = vscode.window.onDidCloseTerminal((closed) => {
			if (closed && closed === runTerminal) {
				handleRunTerminalClosed();
			}
		});
	}
	if (runTerminal.show) {
		runTerminal.show();
	}
	return true;
}

function sendRunInput(text) {
	if (playgroundSocket && playgroundSocket.readyState === 1) {
		playgroundSocket.send(JSON.stringify({ type: 'input', text: text }));
	}
}

// رقم صندوق الإدخال المفتوح، وصفر يعني مفيش: صندوق تشغيل قديم ما يقفلش صندوق التشغيل الجديد
let inputPrompt = 0;

// لوحة المخرجات مالهاش إدخال: بنسأل سطر واحد في صندوق إدخال لما البرنامج يطلب
function askForInput() {
	if (inputPrompt) {
		return;
	}
	const box = ++inputPrompt;
	const generation = runGeneration;
	vscode.window
		.showInputBox({ prompt: 'البرنامج بانتظار إدخال', placeHolder: 'اكتب سطرًا واحدًا' })
		.then(
			(value) => {
				closeInputPrompt(box);
				// تشغيل جديد بدأ والصندوق لسه مفتوح: الإدخال مش بتاعه
				if (generation === runGeneration) {
					sendRunInput(value == null ? '' : value);
				}
			},
			() => closeInputPrompt(box)
		);
}

function closeInputPrompt(box) {
	if (box === inputPrompt) {
		inputPrompt = 0;
	}
}

let lastInputWasCR = false;

function handleRunInput(data) {
	const text = String(data);
	for (let i = 0; i < text.length; i++) {
		const ch = text.charAt(i);
		// \r و \n ممكن ييجوا في استدعاءين: \n اللي بعد \r مباشرة مش سطر جديد
		if (ch === '\n' && lastInputWasCR) {
			lastInputWasCR = false;
			continue;
		}
		lastInputWasCR = ch === '\r';
		if (ch === '\u0003') {
			stopRun();
			return;
		}
		if (ch === '\r' || ch === '\n') {
			// لصق سطر من ويندوز بييجي \r\n، ولو اعتبرناهم اتنين هيتبعت سطر فاضي ورا كل سطر
			if (ch === '\r' && text.charAt(i + 1) === '\n') {
				i += 1;
			}
			writeRun('\r\n');
			sendRunInput(runInput);
			runInput = '';
			continue;
		}
		if (ch === '\u007f' || ch === '\b') {
			if (runInput) {
				runInput = runInput.slice(0, -1);
				writeRun('\b \b');
			}
			continue;
		}
		runInput += ch;
		writeRun(ch);
	}
}

// السيرفر على خطة مجانية وبيصحى بعد سكون، فأول اتصال بياخد وقت: بنستنى ونعيد بدل ما نفشل فورًا
function connectPlayground(output) {
	if (typeof WebSocket === 'undefined') {
		return Promise.reject(new Error('WebSocket غير متاح في هذه البيئة'));
	}
	return new Promise((resolve, reject) => {
		let tries = 0;
		const connectId = ++playgroundConnectId;
		const attempt = () => {
			if (connectId !== playgroundConnectId) {
				reject(new Error('cancelled'));
				return;
			}
			tries += 1;
			let settled = false;
			const socket = new WebSocket(PLAYGROUND_URL);
			playgroundPending = socket;
			socket.onopen = () => {
				// اتلغى وهو لسه بيتصل: يتقفل بدل ما يفضل مفتوح من غير صاحب
				if (connectId !== playgroundConnectId) {
					settled = true;
					playgroundPending = null;
					try {
						socket.close();
					} catch (error) {
						// مقفول خلاص
					}
					reject(new Error('cancelled'));
					return;
				}
				settled = true;
				playgroundPending = null;
				resolve(socket);
			};
			const retry = () => {
				if (settled) {
					return;
				}
				settled = true;
				playgroundPending = null;
				try {
					socket.close();
				} catch (error) {
					// المقبس اللي فشل أصلاً مقفول
				}
				if (connectId !== playgroundConnectId) {
					reject(new Error('cancelled'));
					return;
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

let stopItem = null;

// زر إيقاف ظاهر طول ما في برنامج شغال، عشان ما يبقاش المستخدم محجوز بلا زر
function renderStopControl() {
	if (!vscode.window.createStatusBarItem) {
		return;
	}
	if (!stopItem) {
		const alignment = vscode.StatusBarAlignment ? vscode.StatusBarAlignment.Left : 1;
		stopItem = vscode.window.createStatusBarItem(alignment, 99);
		stopItem.text = '$(debug-stop) إيقاف';
		stopItem.tooltip = 'إيقاف البرنامج الجاري';
		stopItem.command = 'alif.stopRun';
	}
	if (playgroundBusy) {
		stopItem.show();
	} else {
		stopItem.hide();
	}
}

function setRunning(running) {
	playgroundBusy = running;
	vscode.commands.executeCommand('setContext', 'alif.running', running);
	renderStopControl();
}

function closePlayground() {
	playgroundConnectId += 1;
	// مقبس لسه بيتصل مالوش صاحب بعد الإلغاء، فبيتقفل هنا
	if (playgroundPending) {
		const pending = playgroundPending;
		playgroundPending = null;
		try {
			pending.close();
		} catch (error) {
			// مقفول خلاص
		}
	}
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
		output.error('رمز الخروج: ' + exitCode);
	}
}

// البروتوكول مالوش أمر إيقاف، فالإيقاف عندنا معناه نقفل الاتصال بس
function stopRun() {
	// التشغيل عبر السيرفر هو اللي الزر بيمثله، فبيتقفل قبل أي طرفية قديمة
	if (playgroundBusy) {
		runGeneration += 1;
		finishRun(runOutput(), 'أُغلق الاتصال بالسيرفر. لا يتضمن البروتوكول أمر إيقاف، فقد يستمر البرنامج هناك.');
		return;
	}
	// على الديسكتوب: قفل الطرفية بيوقف المفسّر المحلي
	if (terminal) {
		terminal.dispose();
		terminal = null;
		vscode.window.showInformationMessage('أُغلقت طرفية التشغيل، وتوقف المفسّر.');
		return;
	}
	// حالة عالقة: ننضّفها بدل ما تحجب التشغيل لحد ما المستخدم يعيد تحميل المحرر
	closePlayground();
	disposeRunView();
	setRunning(false);
	vscode.window.showInformationMessage('لا يوجد برنامج قيد التشغيل الآن. نُظّفت حالة التشغيل العالقة.');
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

// السيرفر بيبعت سطر صدى فيه اسم الملف والتوقيت، وبنشيله عشان اللوحة تفضل مخرج البرنامج بس
function stripEcho(text) {
	if (!text) {
		return text;
	}
	// تقسيم بعد كل سطر جديد من غير lookbehind، لأنها محتاجة محرّك أحدث من أقل نسخة معلنة
	const lines = text.match(/[^\n]*\n|[^\n]+/g) || [];
	return lines.filter((line) => !ECHO_LINE.test(line.replace(/\r?\n$/, ''))).join('');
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
		// ادخل() بييجي كإطار output من غير سطر جديد، ولوحة المخرجات مالهاش إدخال فبنسأل
		if (!runPty && text && !/\n$/.test(text) && source.indexOf(INPUT_GUARD) !== -1) {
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
	if (playgroundBusy) {
		stopRun();
		return;
	}
	if (!openRunView()) {
		// الرسالة ظهرت من openRunChannel، ومن غير واجهة مفيش تشغيل
		return;
	}
	const output = runOutput();
	output.show();
	setRunning(true);
	playgroundRuns += 1;
	const generation = ++runGeneration;
	try {
		if (!playgroundSocket || playgroundSocket.readyState > 1) {
			playgroundSocket = await connectPlayground(output);
		}
	} catch (error) {
		// اتصال جيل قديم اتلغى: ما نلمسش التشغيل الجديد ولا نطلع رسالة فشل
		if (generation !== runGeneration) {
			return;
		}
		if (String((error && error.message) || error).indexOf('WebSocket') !== -1) {
			finishRun(output, 'هذه البيئة لا تحتوي على WebSocket، لذا التشغيل عبر السيرفر غير متاح فيها. شغّل المفسّر المحلي.');
			return;
		}
		finishRun(output, 'تعذّر الاتصال بسيرفر التشغيل بعد ' + PLAYGROUND_TRIES + ' محاولات. تحقق من الاتصال بالإنترنت وحاول مرة أخرى.');
		return;
	}
	noteServerReachable();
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
			finishRun(output, 'انقطع الاتصال بالسيرفر قبل أن ينتهي البرنامج.');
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
    اطبع("ليس بعد")

# السطر التالي بالإنجليزية، ويجب أن يبقى من اليسار إلى اليمين
اطبع("const total = 1 + 2;")
`;

// قالب ملف ألف جديد: هيكل جاهز فيه مثال استيراد ودالة رئيسية
const NEW_FILE_TEMPLATE = [
	'# ملف ألف جديد',
	'',
	'استورد الرياضيات',
	'',
	'دالة main():',
	'\tاطبع("السلام عليكم")',
	'\tاطبع(الرياضيات.جذر(16))',
	'',
	'main()',
].join('\n');

function registerNewFileCommand() {
	return vscode.commands.registerCommand('alif.newFile', async () => {
		const document = await vscode.workspace.openTextDocument({ language: 'alif', content: NEW_FILE_TEMPLATE });
		await vscode.window.showTextDocument(document, { preview: false });
	});
}

function registerSampleCommand() {
	return vscode.commands.registerCommand('alif.openSample', async () => {
		const document = await vscode.workspace.openTextDocument({ language: 'alif', content: SAMPLE });
		await vscode.window.showTextDocument(document, { preview: false });
	});
}

// ---------- شريط الحالة ----------

// إصدار لغة ألف اللي شغال فعلًا في البيئة دي. على الديسكتوب بنقراه من المفسّر المحلي
// (`alif --version`). في المتصفح بروتوكول سيرفر التشغيل مالوش إصدار، فبنكتب «الف · سيرفر»
// بعد أول اتصال ناجح بدل ما نخترع رقم.
const VERSION_PROBE_TIMEOUT_MS = 4000;
const alifVersion = { known: false, version: null, command: null, source: null };
let statusItem = null;
let problemsItem = null;

function localVersionInfo() {
	let spawnSync = null;
	try {
		// الديسكتوب بس: في المتصفح require مش عارف غير vscode فبيمسك هنا
		spawnSync = require('child_process').spawnSync;
	} catch (error) {
		return null;
	}
	const exe = findInterpreter();
	if (!exe) {
		return null;
	}
	try {
		const probe = spawnSync(exe, ['--version'], {
			timeout: VERSION_PROBE_TIMEOUT_MS,
			windowsHide: true,
			encoding: 'utf8'
		});
		if (!probe || probe.error) {
			return null;
		}
		const text = String(probe.stdout || '').trim() || String(probe.stderr || '').trim();
		const match = text.match(/\d+\.\d+(?:\.\d+)?(?:[-+][0-9A-Za-z.-]+)?/);
		if (!match) {
			return null;
		}
		return { version: match[0], command: exe };
	} catch (error) {
		return null;
	}
}

// بيتنادى عند التفعيل وعند تغيير مسار المفسّر بس، ومفيش أي نداء مع كل حفظ
function refreshAlifVersion() {
	if (isWeb()) {
		// الإصدار في المتصفح مش معروف غير بعد اتصال بالسيرفر، والاتصال بيحصل وقت التشغيل
		return;
	}
	const local = localVersionInfo();
	alifVersion.known = !!local;
	alifVersion.version = local ? local.version : null;
	alifVersion.command = local ? local.command : null;
	alifVersion.source = local ? 'local' : null;
}

// أول اتصال ناجح بسيرفر التشغيل: البروتوكول مش بيرجّع رقم إصدار، فبنكتب مصدر الإصدار من غير رقم
function noteServerReachable() {
	if (alifVersion.source === 'local') {
		return;
	}
	if (alifVersion.source === 'server') {
		return;
	}
	alifVersion.known = true;
	alifVersion.source = 'server';
	renderStatusBar();
}

function statusText() {
	if (alifVersion.source === 'local' && alifVersion.version) {
		return '$(symbol-namespace) الف ' + alifVersion.version;
	}
	if (alifVersion.source === 'server') {
		return '$(symbol-namespace) الف · سيرفر';
	}
	return '';
}

function statusTooltip() {
	if (alifVersion.source === 'local' && alifVersion.version) {
		return 'إصدار لغة ألف قيد التشغيل: ' + alifVersion.version + ' (من المفسّر المحلي: ' + alifVersion.command + ')';
	}
	if (alifVersion.source === 'server') {
		return 'متصل بسيرفر التشغيل. بروتوكول السيرفر لا يعيد رقم إصدار، لذا لا يوجد رقم هنا.';
	}
	return '';
}

// عدّاد المشاكل: عدد الأخطاء والتحذيرات في الملف المفتوح
const problemCounts = new Map();

function countsOf(diagnostics) {
	let errors = 0;
	let warnings = 0;
	const severity = vscode.DiagnosticSeverity || { Error: 0, Warning: 1 };
	for (const diagnostic of diagnostics) {
		if (diagnostic.severity === severity.Error) {
			errors++;
		} else if (diagnostic.severity === severity.Warning) {
			warnings++;
		}
	}
	return { errors, warnings };
}

function renderProblems() {
	if (!problemsItem) {
		return;
	}
	const editor = vscode.window.activeTextEditor;
	if (!editor || editor.document.languageId !== 'alif') {
		problemsItem.hide();
		return;
	}
	const counts = problemCounts.get(editor.document.uri.toString());
	if (!counts || (!counts.errors && !counts.warnings)) {
		problemsItem.hide();
		return;
	}
	const parts = [];
	if (counts.errors) {
		parts.push('$(error) ' + counts.errors);
	}
	if (counts.warnings) {
		parts.push('$(warning) ' + counts.warnings);
	}
	problemsItem.text = parts.join(' ');
	problemsItem.tooltip = 'أخطاء وتحذيرات في الملف المفتوح: ' + counts.errors + ' خطأ، ' + counts.warnings + ' تحذير';
	problemsItem.show();
}

function renderStatusBar() {
	if (!statusItem) {
		return;
	}
	const editor = vscode.window.activeTextEditor;
	const text = statusText();
	if (!editor || editor.document.languageId !== 'alif' || !text) {
		statusItem.hide();
		return;
	}
	statusItem.text = text;
	statusItem.tooltip = statusTooltip();
	statusItem.show();
}

function registerStatusBar(context) {
	statusItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
	context.subscriptions.push(statusItem);
	problemsItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 99);
	context.subscriptions.push(problemsItem);
	refreshAlifVersion();
	renderStatusBar();
	renderProblems();
	context.subscriptions.push(
		vscode.window.onDidChangeActiveTextEditor(() => {
			renderStatusBar();
			renderProblems();
		}),
		vscode.workspace.onDidChangeConfiguration((event) => {
			if (event.affectsConfiguration('alif.interpreterPath')) {
				clearBuiltinLibraryCache();
				refreshAlifVersion();
				renderStatusBar();
			}
		})
	);
}

// ---------- التفعيل ----------

function activate(context) {
	context.subscriptions.push(registerHoverProvider(context));
	// كل تسجيل بيتأكد إن الـAPI موجودة، عشان النسخ القديمة تفضل شغالة بباقي الميزات
	if (typeof vscode.languages.registerCodeActionsProvider === 'function') {
		context.subscriptions.push(registerCodeActionsProvider());
	}
	if (typeof vscode.languages.registerRenameProvider === 'function') {
		context.subscriptions.push(registerRenameProvider());
	}
	if (typeof vscode.languages.registerWorkspaceSymbolProvider === 'function') {
		context.subscriptions.push(registerWorkspaceSymbolProvider());
	}
	if (typeof vscode.languages.registerCallHierarchyProvider === 'function') {
		context.subscriptions.push(registerCallHierarchyProvider(context));
	}
	if (typeof vscode.languages.registerDocumentHighlightProvider === 'function') {
		context.subscriptions.push(registerDocumentHighlightProvider());
	}
	// الرموز الدلالية اتضافت في 1.44: بتتسجل بس لو موجودة
	if (
		typeof vscode.languages.registerDocumentSemanticTokensProvider === 'function' &&
		typeof vscode.SemanticTokens === 'function' &&
		typeof vscode.SemanticTokensLegend === 'function'
	) {
		context.subscriptions.push(registerSemanticTokensProvider());
	}
	if (typeof vscode.languages.registerFoldingRangeProvider === 'function') {
		context.subscriptions.push(registerFoldingRangeProvider());
	}
	if (typeof vscode.languages.registerDocumentSymbolProvider === 'function') {
		context.subscriptions.push(registerDocumentSymbolProvider());
	}
	if (typeof vscode.languages.registerDefinitionProvider === 'function') {
		context.subscriptions.push(registerDefinitionProvider());
	}
	if (typeof vscode.languages.registerReferenceProvider === 'function') {
		context.subscriptions.push(registerReferenceProvider());
	}
	registerProjectIndex(context);
	context.subscriptions.push(registerSignatureHelp());
	context.subscriptions.push(registerFormatter());
	if (typeof vscode.languages.registerOnTypeFormattingEditProvider === 'function') {
		context.subscriptions.push(registerOnTypeFormatter());
	}
	context.subscriptions.push(registerFormatCommand());
	context.subscriptions.push(registerWordCompletion());
	registerAutoImport(context);
	// التشخيصات اتضافت في 1.22: بتتسجل بس لو موجودة، وباقي الميزات بتفضل شغالة
	if (typeof vscode.languages.createDiagnosticCollection === 'function' && typeof vscode.Diagnostic === 'function') {
		registerDiagnostics(context);
	}
	// التلميحات اتضافت في 1.72: بتتسجل بس لو موجودة
	if (typeof vscode.languages.registerInlayHintsProvider === 'function' && typeof vscode.Position === 'function') {
		registerInlayHints(context);
	}
	context.subscriptions.push(registerRunCommand());
	context.subscriptions.push(registerStopCommand());
	context.subscriptions.push(registerSampleCommand());
	context.subscriptions.push(registerNewFileCommand());
	registerStatusBar(context);
}

function deactivate() {
	closePlayground();
	disposeRunView();
	if (terminal) {
		terminal.dispose();
		terminal = null;
	}
}

module.exports = { activate, deactivate };
