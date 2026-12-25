import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { pathToFileURL } from 'node:url';
import { fileURLToPath } from 'node:url';
import { compareVersions, isMainModule, pickLatest, prefixList, versionOfTag } from '../scripts/version.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SCRIPT = join(ROOT, 'scripts', 'version.mjs');

test('prefixList بيشيل التكرار والفراغات', () => {
	assert.deepEqual(prefixList('v', 'aliflang-v'), ['v', 'aliflang-v']);
	assert.deepEqual(prefixList('v', ' aliflang-v , v , '), ['v', 'aliflang-v']);
	assert.deepEqual(prefixList('v', ''), ['v']);
});

test('versionOfTag بيشيل البادئة الصح', () => {
	assert.equal(versionOfTag('v0.8.0', ['v']), '0.8.0');
	assert.equal(versionOfTag('aliflang-v0.8.0', ['v', 'aliflang-v']), '0.8.0');
	assert.equal(versionOfTag('alif-latest', ['v', 'aliflang-v']), null);
	assert.equal(versionOfTag('release-1.0.0', ['v']), null);
});

test('pickLatest بيقرا البادئتين وياخد الأعلى', () => {
	const prefixes = prefixList('v', 'aliflang-v');
	const tags = ['aliflang-v0.8.0', 'v0.7.9', 'v0.6.0', 'alif-latest'];
	assert.deepEqual(pickLatest(tags, prefixes), { tag: 'aliflang-v0.8.0', version: '0.8.0' });
});

test('pickLatest بياخد التاج الجديد لو أعلى من القديم', () => {
	const prefixes = prefixList('v', 'aliflang-v');
	const tags = ['aliflang-v0.8.0', 'v0.9.0'];
	assert.deepEqual(pickLatest(tags, prefixes), { tag: 'v0.9.0', version: '0.9.0' });
});

test('pickLatest بيستثني التاج الحالي لما ندور على اللي قبله', () => {
	const prefixes = prefixList('v', 'aliflang-v');
	const tags = ['v0.8.0', 'aliflang-v0.7.1', 'aliflang-v0.7.0'];
	assert.deepEqual(pickLatest(tags, prefixes, { exclude: 'v0.8.0' }), {
		tag: 'aliflang-v0.7.1',
		version: '0.7.1',
	});
	assert.equal(pickLatest(['v0.8.0'], prefixes, { exclude: 'v0.8.0' }), null);
});

test('compareVersions بيرتب النسخ التجريبية تحت النهائية', () => {
	assert.equal(compareVersions('0.8.0', '0.7.9'), 1);
	assert.equal(compareVersions('0.8.0-rc.1', '0.8.0'), -1);
	assert.equal(compareVersions('0.8.0-rc.10', '0.8.0-rc.9'), 1);
	assert.equal(compareVersions('0.8.0', '0.8.0+build.5'), 0);
});

test('السكربت بيطلع is_newer=false لما الإصدار متساوي مع تاج بالبادئة القديمة', () => {
	const dir = mkdtempSync(join(tmpdir(), 'alif-ver-'));
	const tagsFile = join(dir, 'tags.txt');
	writeFileSync(tagsFile, 'aliflang-v0.8.0\nv0.7.9\n');
	const out = execFileSync(
		process.execPath,
		[
			SCRIPT,
			'--version',
			'0.8.0',
			'--prefix',
			'v',
			'--legacy',
			'aliflang-v',
			'--tags-file',
			tagsFile,
			'--format',
			'github',
		],
		{ encoding: 'utf8' }
	);
	assert.match(out, /^latest_tag=aliflang-v0\.8\.0$/m);
	assert.match(out, /^latest_version=0\.8\.0$/m);
	assert.match(out, /^is_newer=false$/m);
});

test('السكربت بيطلع is_newer=true لإصدار أعلى من كل التاجات', () => {
	const dir = mkdtempSync(join(tmpdir(), 'alif-ver-'));
	const tagsFile = join(dir, 'tags.txt');
	writeFileSync(tagsFile, 'aliflang-v0.8.0\nv0.7.9\n');
	const out = execFileSync(
		process.execPath,
		[
			SCRIPT,
			'--version',
			'0.9.0',
			'--prefix',
			'v',
			'--legacy',
			'aliflang-v',
			'--tags-file',
			tagsFile,
			'--format',
			'github',
		],
		{ encoding: 'utf8' }
	);
	assert.match(out, /^is_newer=true$/m);
});

test('السكربت بيطلع التاج السابق بصيغة plain', () => {
	const dir = mkdtempSync(join(tmpdir(), 'alif-ver-'));
	const tagsFile = join(dir, 'tags.txt');
	writeFileSync(tagsFile, 'v0.8.0\naliflang-v0.7.1\n');
	const out = execFileSync(
		process.execPath,
		[
			SCRIPT,
			'--prefix',
			'v',
			'--legacy',
			'aliflang-v',
			'--tags-file',
			tagsFile,
			'--exclude-tag',
			'v0.8.0',
			'--format',
			'plain',
		],
		{ encoding: 'utf8' }
	);
	assert.equal(out.trim(), 'aliflang-v0.7.1');
});

test('السكربت بيفشل لو مفيش بادئة', () => {
	assert.throws(() =>
		execFileSync(process.execPath, [SCRIPT, '--version', '0.8.0'], { encoding: 'utf8', stdio: 'pipe' })
	);
});

test('compareVersions بيقارن الأرقام الكبيرة بدقة', () => {
	assert.equal(compareVersions('9007199254740993.0.0', '9007199254740992.0.0'), 1);
	assert.equal(compareVersions('1.0.0', '9007199254740993.0.0'), -1);
	assert.equal(
		compareVersions('99999999999999999999.0.0', '99999999999999999998.0.0'),
		1
	);
	assert.equal(compareVersions('1.0.0-rc.9007199254740993', '1.0.0-rc.9007199254740992'), 1);
});

test('versionOfTag بيرفض التاجات المشوّهة', () => {
	const prefixes = prefixList('v', 'aliflang-v');
	assert.equal(versionOfTag('v999junk', prefixes), null);
	assert.equal(versionOfTag('v1.2', prefixes), null);
	assert.equal(versionOfTag('v1.2.3.4', prefixes), null);
	assert.equal(versionOfTag('v-1.2.3', prefixes), null);
	assert.equal(versionOfTag('v1.2.3-', prefixes), null);
	assert.equal(versionOfTag('v0.8.0', prefixes), '0.8.0');
	assert.equal(versionOfTag('v1.0.0-rc.1+build.7', prefixes), '1.0.0-rc.1+build.7');
});

test('pickLatest بيتجاهل التاج المشوّه ولو كان أعلى رقميًا', () => {
	const prefixes = prefixList('v', 'aliflang-v');
	const tags = ['v999junk', 'aliflang-v0.8.0', 'v1.2'];
	assert.deepEqual(pickLatest(tags, prefixes), { tag: 'aliflang-v0.8.0', version: '0.8.0' });
});

test('isMainModule بيطابق المسار بعد تحويله لـURL', () => {
	const url = pathToFileURL(SCRIPT).href;
	assert.equal(isMainModule(url, SCRIPT), true);
	assert.equal(isMainModule(url, SCRIPT + '.other'), false);
	assert.equal(isMainModule(url, ''), false);
});

test('السكربت بيشتغل من مسار فيه مسافة وعربي', () => {
	const base = mkdtempSync(join(tmpdir(), 'alif-ver-'));
	const dir = join(base, 'مجلد فيه مسافة');
	mkdirSync(dir);
	const script = join(dir, 'version.mjs');
	copyFileSync(SCRIPT, script);
	const tagsFile = join(dir, 'tags.txt');
	writeFileSync(tagsFile, 'aliflang-v0.8.0\n');
	const out = execFileSync(
		process.execPath,
		[script, '--version', '0.8.0', '--prefix', 'v', '--legacy', 'aliflang-v', '--tags-file', tagsFile],
		{ encoding: 'utf8' }
	);
	assert.match(out, /^latest_tag=aliflang-v0\.8\.0$/m);
	assert.match(out, /^is_newer=false$/m);
});
