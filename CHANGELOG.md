# Changelog

كل التغييرات المهمة في إضافة ألف (`aliflang`) بتتسجل هنا.

الصيغة ماشية على [Keep a Changelog](https://keepachangelog.com/en/1.1.0/)، وأرقام الإصدارات على [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.9.2] - 2026-12-25

### Fixed

- التشغيل على الديسكتوب رجع للمفسّر المحلي في التيرمنال. الملف كان بيعدّي كل بيئة على إنها متصفح، فأمر "تشغيل الملف" على الديسكتوب كان بيروح لسيرفر التشغيل بدل `alif` المحلي. البيئة بتتحدد دلوقتي من `vscode.env.uiKind`: ويب على المتصفح، وديسكتوب على المحرر العادي.
- تشغيل الكود بيتوقف في مجلد مش موثوق لحد ما توثّقه، والملف بيتحفظ قبل التشغيل المحلي عشان يتشغّل اللي المستخدم شايفه، والمسار بيتقتبس صح للشل النشط بدل ما يتزرع في نص الأمر.
- تشخيص كل مستند بقى له مؤقته لوحده، وشريط الحالة بيظهر لملفات ألف بس، والتشغيل في المتصفح بينضّف اللوحة قبل كل تشغيل، والإيقاف وقت إعادة المحاولة بيمنع إرسال البرنامج فعلًا.
- المثال اللي بيفتحه "افتح مثال" بقى يمشي على مفسّر ألف: علامة `:` بعد فاتحة البلوك (`دالة`، `بينما`، `اذا`، `والا`) زي المقاطع، و`اطبع(س)` بدل `"العدد: " + نص(س)` لأن `نص()` بيرمي خطأ نظام على السيرفر، وسطر إنجليزي جوه نص بدل `const total = 1 + 2;` اللي كان بيكسر النسق.

## [0.9.1] - 2026-12-24

### Changed

- ناتج التشغيل في لوحة "الف" بقى مخرج البرنامج بس: اتشالت سطور الفواصل والتوقيتات، وهيدر "تشغيل ... · السيرفر" قبل كل تشغيل، وسطر "خلص."، وسطر الصدى اللي السيرفر بيبعته فيه اسم الملف والتوقيت.

### Fixed

- الأخطاء بقت تبدأ بعلامة ✖ في سطر لوحدها، وكود الخروج غير الصفري بيطلع سطر واحد صريح في آخر التشغيل.
- **ملاحظة:** الأخطاء مش ملوّنة: لوحة المخرج في VS Code نص عادي مالوش ألوان، والتيرمنال (اللي بيدعم الألوان) بيرسم العربي بالترتيب المنطقي من غير bidi فيطلع مقلوب، فاتفضّل النص العادي.

## [0.9.0] - 2026-12-24

### Added

- اتجاه النص من اليمين للشمال في VS Code العادي، من غير باتش: كل سطر فيه عربي بيتعرض من اليمين للشمال ومحاذي يمين، والسطور اللاتينية تفضل زي ما هي. decorations على مستوى السطر، والنص نفسه ما بيتغيّرش. الخيار `alif.rtlText` (افتراضي مفعّل)، و`alif.rtlTextAllFiles` يفرضه على أي ملف، وأمر "Alif: تشغيل/إيقاف اتجاه النص من اليمين".
- الخيار بيتجاهل نفسه في نسخة ألف المعدّلة، لأن المحرر بيعمل الاتجاه بنفسه هناك.

### Fixed

- **حد معروف:** VS Code بيحسب مكان المؤشر والنقر من يسار السطر، ففي السطور المعروضة من اليمين المؤشر والنقر بيتحسبوا بالمقلوب. العرض سليم، لكن تحريك المؤشر بالماوس على سطر عربي بيحط المؤشر في المكان المقابل من الناحية التانية.

## [0.8.0] - 2026-12-24

### Added

- "Alif: تشغيل الملف" runs the active file. In the browser it runs on the playground server over its WebSocket: output in an "الف" panel, `ادخل()` asks for a line, errors jump to the line the server names, and a separator marks each run. On the desktop it runs the local interpreter from `alif.interpreterPath` (or `alif` on PATH) in a terminal, and says so instead of falling back to the server when there is none.
- "Alif: إيقاف التشغيل" stops the browser run by closing the socket.

## [0.7.0] - 2026-12-23

First release meant for the Open VSX listing.

### Added

- `LICENSE` (MIT), matching the manifest.
- A 256x256 icon, so the listing is not a blank tile.
- `CHANGELOG.md`, `homepage`, `bugs`, and `repository` pointing at this repo.
- README with a screenshot, what the extension does, and how to use it.
- Hover documentation for the keywords and built-ins that were missing: `طول`, `مدى`, `نهاية`, `حاول`, `خلل`, `من`, `الرياضيات`, `صح`, `خطأ`, `.هذا`.
- Hover now finds member functions too: `.اضف`, `.امسح`, `.ادرج`, `.مفاتيح` (they were unreachable before).
- Signature help for the built-ins, `(` and `,` as triggers.
- Keyword completion next to the words already in the file.
- "Alif: معاينة من اليمين لليسار": a preview panel that lays out every line by its own direction. This is what makes RTL usable in a stock VS Code, where `editor.rtlAutoDetect` does not exist.
- "Alif: نسّق الملف" command.
- Status bar item: RTL state, or a shortcut to the preview when the patched build is not there.
- `alif.interpreterPath` setting.
- A wider snippet library: try/catch, formatted strings, arrays, a full program.
- Language configuration: word pattern, bracket pairs, folding markers, auto-closing for `م"`, and real indentation rules based on the block keywords instead of a trailing colon.

### Changed

- The extension no longer writes the editor's global chrome into `configurationDefaults`. Installing it from a marketplace used to turn off tabs, move the activity bar, change the theme and turn on autosave for every file in the editor. Those defaults now belong to the app build (`app.defaults.json`, merged into the built-in copy by the workflow); the extension only sets `[alif]`-scoped editor defaults.
- Diagnostics are debounced (250 ms) instead of running a full-document scan on every keystroke, and the heuristic indentation check is a warning, not an error.
- Word completion caches its word list per document version instead of re-scanning the whole file on every keystroke.
- The formatter no longer adds 4 spaces before `ارجع`/`استمر` on every run. It was not idempotent: saving twice indented those lines twice. It now only trims trailing whitespace and collapses blank lines, so running it twice changes nothing.
- The run command opens a terminal and runs `alif <file>` on desktop. In the browser it says why it cannot, once, instead of failing.
- The RTL command says plainly that per-line RTL needs the patched build, and does not write an unknown setting into `settings.json`.
- One-time notice on first activation when the editor has no `editor.rtlAutoDetect`, instead of a warning every time the command is used.

### Fixed

- `showAllWords` registered its provider twice.
- The hover provider threw on `.مفاتيح()`-style entries it could never reach.

## [0.6.7] - 2025

### Changed

- Web build of the desktop extension: one CommonJS file, `editor.rtlAutoDetect` instead of CSS injection, no `child_process`.

[Unreleased]: https://github.com/iskepr/AlifExtension/compare/aliflang-v0.9.2...HEAD
[0.9.2]: https://github.com/iskepr/AlifExtension/releases/tag/aliflang-v0.9.2
[0.9.1]: https://github.com/iskepr/AlifExtension/releases/tag/aliflang-v0.9.1
[0.9.0]: https://github.com/iskepr/AlifExtension/compare/aliflang-v0.8.0...aliflang-v0.9.0
[0.8.0]: https://github.com/iskepr/AlifExtension/releases/tag/aliflang-v0.8.0
[0.7.0]: https://github.com/iskepr/AlifExtension/releases/tag/aliflang-v0.7.0
