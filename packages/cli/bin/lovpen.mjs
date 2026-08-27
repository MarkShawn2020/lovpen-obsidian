#!/usr/bin/env node

import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {dirname, resolve} from 'node:path';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const targets = {
	api: '@lovpen/api',
	cli: '@lovpen/cli',
	desktop: '@lovpen/desktop',
	obsidian: '@lovpen/obsidian',
	tauri: '@lovpen/desktop',
	tuari: '@lovpen/desktop',
	web: '@lovpen/web'
};

const printHelp = () => {
	console.log(`Lovpen workspace command router

Usage:
  lovpen <target> <command> [...args]

Targets:
  tauri | tuari | desktop
  web
  obsidian
  api
  cli

Examples:
  lovpen tauri dev
  lovpen web dev
  lovpen obsidian check`);
};

const [requestedTarget, command, ...args] = process.argv.slice(2);
if (!requestedTarget || requestedTarget === '--help' || requestedTarget === '-h') {
	printHelp();
	process.exit(0);
}

const packageName = targets[requestedTarget];
if (!packageName) {
	console.error(`未知 target: ${requestedTarget}`);
	printHelp();
	process.exit(2);
}
if (!command || command === '--help' || command === '-h') {
	console.log(`${requestedTarget} -> ${packageName}`);
	console.log(`用法: lovpen ${requestedTarget} <command> [...args]`);
	process.exit(0);
}

const child = spawn('pnpm', ['--filter', packageName, command, ...args], {
	cwd: root,
	stdio: 'inherit'
});

child.on('error', (error) => {
	console.error(`无法运行 ${packageName}: ${error.message}`);
	process.exitCode = 1;
});
child.on('exit', (code, signal) => {
	if (signal) process.kill(process.pid, signal);
	else process.exitCode = code ?? 1;
});
