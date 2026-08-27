import {defineConfig} from 'vite'
import react from '@vitejs/plugin-react'
import path from "path"
// @ts-ignore
import tailwindcss from "@tailwindcss/vite"
import { lovinspPlugin } from 'lovinsp'

const supabaseUpstreamUrl = 'https://nouchjcfeoobplxkwasg.supabase.co';

export default defineConfig(({ mode }) => {
	const isDev = mode === 'development';
	const isDesktop = mode === 'desktop';
	const isStandalone = mode === 'standalone' || isDesktop;
	const serverPort = isDesktop ? 3413 : 3403;
	const serverHost = isDesktop ? '127.0.0.1' : 'localhost';

	return {
		define: {
			'process.env.NODE_ENV': JSON.stringify(mode),
			'__STANDALONE_MODE__': isStandalone
		},
		plugins: [
			lovinspPlugin({
				bundler: 'vite',
				sourcePriority: [
					{match: /src\/components\/ui\//, priority: -10},
					{match: /src\/providers\/ShadowRootProvider\.tsx/, priority: -20},
				]
			}),
			react({
				// Use automatic runtime for better HMR
				jsxRuntime: 'automatic',
				// Fast refresh enabled
				fastRefresh: true,
				// Include all JSX/TSX files
				include: '**/*.{jsx,tsx,js,ts}'
			}),
			tailwindcss()
		],
		resolve: {
			alias: {
				"@": path.resolve(__dirname, "./src"),
			},
		},

		// Dev server configuration for HMR
		server: {
			port: serverPort,
			host: serverHost,
			open: isStandalone && !isDesktop,
			cors: {
				origin: '*',
				credentials: true,
				methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS', 'HEAD']
			},
			headers: {
				'Access-Control-Allow-Origin': '*',
				'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS, HEAD',
				'Access-Control-Allow-Headers': '*',
				'Access-Control-Expose-Headers': '*'
			},
			// HMR configuration
			hmr: {
				protocol: 'ws',
				host: serverHost
			},
			proxy: {
				'/supabase': {
					target: supabaseUpstreamUrl,
					changeOrigin: true,
					secure: true,
					rewrite: (requestPath) => requestPath.replace(/^\/supabase/, '')
				}
			}
		},
		
		// Optimizations for better HMR
		optimizeDeps: {
			include: ['react', 'react-dom', 'react/jsx-runtime'],
			exclude: ['@lovpen/obsidian']
		},

		build: isStandalone ? {
			outDir: './dist-web',
			emptyOutDir: true,
			minify: false,
		} : {
			outDir: './dist',
			emptyOutDir: true,
			lib: {
				entry: 'src/main.tsx',
				name: 'LovpenReact',
				fileName: 'lovpen-react',
				formats: ['iife']
			},
			rollupOptions: {
				output: {
					inlineDynamicImports: true,
					exports: "named",
				}
			},
			minify: false,
		}
	}
})
