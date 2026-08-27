import {readFileSync, writeFileSync} from 'fs';
import {resolve} from 'path';
import {execSync} from 'child_process';

// 在 version 生命周期中，npm 会先运行 preversion，然后更新 package.json 的版本号，最后运行 postversion
// 我们需要在 version 生命周期中同步其他文件的版本号

// 获取新的版本号（npm version 已经更新了 package.json）
const packageJson = JSON.parse(readFileSync('package.json', 'utf8'));
const newVersion = packageJson.version;

console.log(`同步版本号: ${newVersion}`);

const workspacePackagePaths = [
	'packages/api/package.json',
	'packages/cli/package.json',
	'packages/desktop/package.json',
	'packages/frontend/package.json',
	'packages/obsidian/package.json',
	'packages/web/package.json'
];

const jsonVersionPaths = [
	'manifest.json',
	'packages/obsidian/manifest.json',
	'packages/desktop/src-tauri/tauri.conf.json',
	'agent-harness/lov-cli.json',
	'agent-harness/src/lovpen_cli/cli_spec.json',
	...workspacePackagePaths
];

for (const jsonVersionPath of jsonVersionPaths) {
	const filePath = resolve(jsonVersionPath);
	const value = JSON.parse(readFileSync(filePath, 'utf8'));
	value.version = newVersion;
	const indentation = jsonVersionPath.startsWith('agent-harness/') ? 2 : '\t';
	writeFileSync(filePath, JSON.stringify(value, null, indentation) + '\n');
}

const replaceVersion = (filePath, pattern, replacement) => {
	const absolutePath = resolve(filePath);
	const source = readFileSync(absolutePath, 'utf8');
	const updated = source.replace(pattern, replacement);
	if (updated === source) throw new Error(`未找到版本字段: ${filePath}`);
	writeFileSync(absolutePath, updated);
};

replaceVersion('packages/desktop/src-tauri/Cargo.toml', /^version = "[^"]+"/m, `version = "${newVersion}"`);
replaceVersion(
	'packages/desktop/src-tauri/Cargo.lock',
	/(\[\[package\]\]\nname = "lovpen-desktop"\nversion = ")[^"]+("\n)/,
	`$1${newVersion}$2`
);
replaceVersion('agent-harness/pyproject.toml', /^version = "[^"]+"/m, `version = "${newVersion}"`);
replaceVersion('agent-harness/setup.py', /version="[^"]+"/, `version="${newVersion}"`);
replaceVersion('agent-harness/src/lovpen_cli/__init__.py', /__version__ = "[^"]+"/, `__version__ = "${newVersion}"`);
replaceVersion('skills/lovpen/SKILL.md', /(metadata:\n  version: ")[^"]+("\n)/, `$1${newVersion}$2`);

const versionPaths = [
	...jsonVersionPaths,
	'packages/desktop/src-tauri/Cargo.toml',
	'packages/desktop/src-tauri/Cargo.lock',
	'agent-harness/pyproject.toml',
	'agent-harness/setup.py',
	'agent-harness/src/lovpen_cli/__init__.py',
	'skills/lovpen/SKILL.md'
];

// 添加修改的文件到 git 暂存区，这样 npm version 的 commit 会包含这些文件
try {
	execSync(`git add ${versionPaths.join(' ')}`, {stdio: 'inherit'});
	console.log('✅ 版本文件已添加到 Git 暂存区');
} catch (error) {
	console.warn('⚠️ 添加文件到 Git 暂存区失败:', error.message);
}

console.log(`✅ 版本同步完成: ${newVersion}`);
