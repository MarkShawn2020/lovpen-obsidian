import {readFile, stat, writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {dirname, resolve} from 'node:path';

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const assetsRoot = resolve(repositoryRoot, 'packages/assets');
const catalog = JSON.parse(await readFile(resolve(assetsRoot, 'highlights.json'), 'utf8'));

let cached = 0;
let downloaded = 0;
let builtIn = 0;

await Promise.all(catalog.map(async ({name, url}) => {
	if (!url.startsWith('https://')) {
		builtIn += 1;
		return;
	}
	const destination = resolve(assetsRoot, 'highlights', `${name}.css`);
	const existingSize = await stat(destination).then((value) => value.size).catch(() => 0);
	if (existingSize > 0) {
		cached += 1;
		return;
	}
	const response = await fetch(url);
	if (!response.ok) throw new Error(`下载 ${name} 失败: HTTP ${response.status}`);
	await writeFile(destination, Buffer.from(await response.arrayBuffer()));
	downloaded += 1;
}));

console.log(`高亮资源就绪: ${catalog.length}（内置 ${builtIn}，缓存 ${cached}，下载 ${downloaded}）`);
