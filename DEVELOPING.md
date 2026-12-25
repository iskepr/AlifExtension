# تطوير إضافة ألف

ملاحظات لكل من يشتغل على المجلد ده. الـREADME اللي بيظهر في صفحة الإضافة هو `README.md`؛ الملف ده مش بيتحزم مع الإضافة.

## ملف واحد، CommonJS، بالعمد

`src/web.js` ملف CommonJS واحد، وده مش اختيار ذوق. في المتصفح، مضيف الإضافة بيشتغل جوه worker بيحمّل ملف البداية بالطريقة دي (في VS Code: `src/vs/workbench/api/worker/extHostExtensionService.ts`):

```js
initFn = new Function('module', 'exports', 'require', fullSource);
```

`require` هناك ما بيعرفش غير الوحدات المدمجة (`vscode` وشوية بدائل لـnode) عن طريق سجل وحدات مزيّف، و`_loadESMModule()` بيرمي `ESM modules are not supported in the web worker extension host`. فـ`require('./hover')` لملف جنبه بيفشل بـ`Cannot load module`، و`import` مش شغال خالص — والإضافة هتفضل واقفة على «Activating...» للأبد. عشان كده كل حاجة في ملف واحد بـ`require('vscode')` واحدة.

**ممنوع أي API من Node.** لا `child_process`، ولا `fs`، ولا `path`، ولا `os`، ولا `process`. أي حاجة محتاجة ملف بتمشي عن طريق `vscode.workspace`. أي API خاص بالديسكتوب مسموح بس جوه حارس `isWeb()`، والحارس لازم يخلّي الميزة شغالة على الديسكتوب وبتقول ليه مش شغالة في المتصفح.

## اللي اتغيّر عن إضافة الديسكتوب

| الديسكتوب (`main: src/extension.js`) | هنا (`browser: src/web.js`) |
| --- | --- |
| `RTL.js` كان بيضيف CSS بـ`direction: rtl` لـ`workbench.desktop.main.css` عن طريق `fs` و`sudo-prompt` | أمر اتجاه النص بيقلب إعداد المحرر `editor.rtlAutoDetect`، ونسخة VS Code دي بتدعمه بالباتش؛ و`configurationDefaults` بيشغّله لـ`[alif]`، و`alif.previewRtl` هو الحل في محرر عادي |
| `runAlif.js` كان بيشغّل `alif <file>` عن طريق `child_process` | أمر التشغيل بيفتح تيرمنال وبيشغّل `alif <file>` على الديسكتوب؛ وفي المتصفح بيقول ليه مش قادر |
| الشرح عند المرور، والمنسّق، والإكمال، والاستيراد التلقائي، والتشخيصات | نفس المنطق، في نفس الملف |
| الاعتماد على `sudo-prompt` | اتشال، ومفيش حاجة في المتصفح تقدر تستخدمه |

إصلاحان وقت النقل:

- `diagnostics.js` كان بينادي `checkTemplateSyntax()`، وتعريفها معلّق في الأصل، فأول تشغيل للتشخيصات كان هيرمي استثناء. النداء اتشال.
- موفّر الشرح عند المرور بقى يرجع بدري لما المؤشر مش على كلمة، بدل ما ينادي `document.getText(undefined)` ويقرا المستند كله.

## تجربتها

```
npx @vscode/vsce@4.1.1 package --no-dependencies
code --install-extension aliflang-*.vsix
```

في نسخة المتصفح الإضافة بتتحزم مع البناء مش بتتثبّت: بناء الويب بيلقطها لأن المانيفست فيه مدخل `browser`.

## الاختبارات

```
node --test test/*.test.mjs
```

الاختبارات بتحمّل `src/web.js` بنفس طريقة مضيف الويب في VS Code (`new Function('module', 'exports', 'require', source)`) مع بديل لوحدة `vscode` في `test/vscode-stub.mjs`، وبعدين بتتأكد إن كل أمر وprovider ومساهمة المانيفست بيوعد بيها متسجّلة فعلًا. ومش بتغلّف حاجة ومش بتلمس حاجة بره المجلد ده، فبتشتغل على Node عادي من غير أي اعتماديات. `.github/workflows/extension-ci.yml` بيشغّلها على كل تغيير في الملفات اللي الإضافة بتشحنها (فلتر `paths` فيه بيسردها)، و`extension-release.yml` بيشغّلها تاني قبل أي إصدار.
