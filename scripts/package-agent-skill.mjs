import {createHash} from 'node:crypto';
import {copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {basename, join, resolve} from 'node:path';
import {execFileSync} from 'node:child_process';

const [outputArgument = 'release-files/lovpen-agent-skill.zip', ref = 'HEAD'] = process.argv.slice(2);
const outputPath = resolve(outputArgument);
const temporaryRoot = mkdtempSync(join(tmpdir(), 'lovpen-agent-skill-'));
const skillRoot = join(temporaryRoot, 'lovpen');
const projectRoot = join(skillRoot, 'project');
const archivePath = join(temporaryRoot, 'project.tar');

try {
	mkdirSync(projectRoot, {recursive: true});
	mkdirSync(resolve(outputPath, '..'), {recursive: true});
	execFileSync('git', ['archive', '--format=tar', '--output', archivePath, ref], {stdio: 'inherit'});
	execFileSync('tar', ['-xf', archivePath, '-C', projectRoot], {stdio: 'inherit'});
	copyFileSync(join(projectRoot, 'skills', 'lovpen', 'SKILL.md'), join(skillRoot, 'SKILL.md'));
	rmSync(join(projectRoot, 'skills', 'lovpen'), {recursive: true, force: true});
	execFileSync('zip', ['-qr', outputPath, 'lovpen'], {cwd: temporaryRoot, stdio: 'inherit'});

	const artifact = readFileSync(outputPath);
	console.log(JSON.stringify({
		artifact: basename(outputPath),
		bytes: artifact.byteLength,
		sha256: createHash('sha256').update(artifact).digest('hex'),
		ref
	}));
} finally {
	rmSync(temporaryRoot, {recursive: true, force: true});
}
