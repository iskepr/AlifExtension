#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

// حساب التاج التالي: يقرا كل التاجات الموجودة، ويشيل البادئة الحالية والبادئات القديمة،
// ويقارن الإصدارات SemVer عشان يعرف أحدث إصدار منشور فعلًا.

// شكل الإصدار اللي بنقبله: ثلاثة أرقام، وبعدهم نسخة تجريبية أو بناء اختياري
const SEMVER = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;

// مقارنة رقمين صحيحين مكتوبين كنص، من غير تحويل لرقم عشان ما نفقدش دقة الأرقام الكبيرة
function compareNumeric(a, b) {
	const left = String(a).replace(/^0+(?=\d)/, '');
	const right = String(b).replace(/^0+(?=\d)/, '');
	if (left.length !== right.length) {
		return left.length < right.length ? -1 : 1;
	}
	if (left === right) {
		return 0;
	}
	return left < right ? -1 : 1;
}

// يفصل إصدار SemVer إلى ثلاثة أرقام وبادئة ما قبل الإصدار النهائي، والأرقام بتفضل نصوص
export function parseVersion(version) {
	const core = String(version).split('+')[0];
	const dash = core.indexOf('-');
	const main = dash === -1 ? core : core.slice(0, dash);
	const pre = dash === -1 ? '' : core.slice(dash + 1);
	const nums = main.split('.').slice(0, 3);
	while (nums.length < 3) {
		nums.push('0');
	}
	return { nums, pre };
}

// يقارن إصدارين: سالب لو a أقدم، وصفر لو متساويين، وموجب لو a أحدث
export function compareVersions(a, b) {
	const left = parseVersion(a);
	const right = parseVersion(b);
	for (let i = 0; i < 3; i++) {
		const order = compareNumeric(left.nums[i], right.nums[i]);
		if (order !== 0) {
			return order;
		}
	}
	if (left.pre === right.pre) {
		return 0;
	}
	// الإصدار النهائي أحدث من أي نسخة تجريبية
	if (!left.pre) {
		return 1;
	}
	if (!right.pre) {
		return -1;
	}
	const lp = left.pre.split('.');
	const rp = right.pre.split('.');
	for (let i = 0; i < Math.min(lp.length, rp.length); i++) {
		const ln = /^\d+$/.test(lp[i]);
		const rn = /^\d+$/.test(rp[i]);
		if (ln && rn) {
			const order = compareNumeric(lp[i], rp[i]);
			if (order !== 0) {
				return order;
			}
		} else if (ln !== rn) {
			return ln ? -1 : 1;
		} else if (lp[i] !== rp[i]) {
			return lp[i] < rp[i] ? -1 : 1;
		}
	}
	if (lp.length !== rp.length) {
		return lp.length < rp.length ? -1 : 1;
	}
	return 0;
}

// يشيل أول بادئة تناسب التاج، ويرجّع الإصدار أو null لو التاج مش إصدار صالح
export function versionOfTag(tag, prefixes) {
	for (const prefix of prefixes) {
		if (prefix && tag.startsWith(prefix)) {
			const version = tag.slice(prefix.length);
			return SEMVER.test(version) ? version : null;
		}
	}
	return null;
}

// أعلى تاج بين كل البادئات، أو null لو مفيش تاجات مطابقة
export function pickLatest(tags, prefixes, options = {}) {
	const exclude = options.exclude || null;
	let best = null;
	for (const tag of tags) {
		if (exclude && tag === exclude) {
			continue;
		}
		const version = versionOfTag(tag, prefixes);
		if (version === null) {
			continue;
		}
		if (best === null || compareVersions(version, best.version) > 0) {
			best = { tag, version };
		}
	}
	return best;
}

// يحوّل نص الإدخال إلى قائمة بادئات، من غير تكرار ومن غير فراغات
export function prefixList(prefix, legacy) {
	const all = [prefix, ...String(legacy || '').split(',')];
	const out = [];
	for (const item of all) {
		const value = String(item || '').trim();
		if (value && !out.includes(value)) {
			out.push(value);
		}
	}
	return out;
}

// هل السكربت هو اللي اتشغّل مباشرة؟ المقارنة بتحويل المسار لـURL، فبتشتغل على ويندوز كمان
export function isMainModule(moduleUrl, entryPath) {
	if (!entryPath) {
		return false;
	}
	try {
		return moduleUrl === pathToFileURL(entryPath).href;
	} catch {
		return false;
	}
}

function parseArgs(argv) {
	const args = { format: 'github', legacy: '', exclude: '' };
	for (let i = 0; i < argv.length; i++) {
		const key = argv[i];
		const value = argv[i + 1];
		if (key === '--version') {
			args.version = value;
			i++;
		} else if (key === '--prefix') {
			args.prefix = value;
			i++;
		} else if (key === '--legacy') {
			args.legacy = value;
			i++;
		} else if (key === '--tags-file') {
			args.tagsFile = value;
			i++;
		} else if (key === '--exclude-tag') {
			args.exclude = value;
			i++;
		} else if (key === '--format') {
			args.format = value;
			i++;
		} else {
			throw new Error(`خيار غير معروف: ${key}`);
		}
	}
	if (!args.prefix) {
		throw new Error('لازم --prefix');
	}
	return args;
}

function main() {
	const args = parseArgs(process.argv.slice(2));
	const prefixes = prefixList(args.prefix, args.legacy);
	const tags = readFileSync(args.tagsFile || '/tmp/tags.txt', 'utf8')
		.split('\n')
		.map((line) => line.trim())
		.filter(Boolean);
	const latest = pickLatest(tags, prefixes, { exclude: args.exclude });

	if (args.format === 'plain') {
		process.stdout.write((latest ? latest.tag : '') + '\n');
		return;
	}

	const lines = [
		`latest_tag=${latest ? latest.tag : ''}`,
		`latest_version=${latest ? latest.version : ''}`,
	];
	if (args.version) {
		const newer = latest === null || compareVersions(args.version, latest.version) > 0;
		lines.push(`is_newer=${newer ? 'true' : 'false'}`);
	}
	if (args.exclude) {
		lines.push(`prev_tag=${latest ? latest.tag : ''}`);
	}
	process.stdout.write(lines.join('\n') + '\n');
}

if (isMainModule(import.meta.url, process.argv[1])) {
	main();
}
