import {fileURLToPath, URL} from 'node:url';
import {defineConfig, loadEnv} from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import {lovinspPlugin} from 'lovinsp';

const frontendRoot = fileURLToPath(new URL('../frontend', import.meta.url));
const frontendSource = fileURLToPath(new URL('../frontend/src', import.meta.url));

export default defineConfig(({mode}) => {
	const env = loadEnv(mode, frontendRoot, 'VITE_');
	const isDesktop = mode === 'desktop';
	const serverHost = isDesktop ? '127.0.0.1' : 'localhost';
	const serverPort = isDesktop ? 3413 : 3403;

	return {
		define: {
			'process.env.NODE_ENV': JSON.stringify(mode),
			'__STANDALONE_MODE__': true
		},
		plugins: [
			lovinspPlugin({bundler: 'vite'}),
			react({jsxRuntime: 'automatic'}),
			tailwindcss()
		],
		envDir: frontendRoot,
		publicDir: fileURLToPath(new URL('../frontend/public', import.meta.url)),
		resolve: {
			alias: {'@': frontendSource}
		},
		server: {
			host: serverHost,
			port: serverPort,
			open: !isDesktop,
			fs: {allow: [frontendRoot, fileURLToPath(new URL('../..', import.meta.url))]},
			hmr: {protocol: 'ws', host: serverHost},
			proxy: {
				'/supabase': {
					target: env.VITE_SUPABASE_URL || 'https://nouchjcfeoobplxkwasg.supabase.co',
					changeOrigin: true,
					secure: true,
					rewrite: (requestPath) => requestPath.replace(/^\/supabase/, '')
				}
			}
		},
		build: {
			outDir: './dist',
			emptyOutDir: true,
			minify: false
		}
	};
});
