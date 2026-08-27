interface ImportMetaEnv {
	readonly VITE_SUPABASE_LOCAL_PROXY_URL?: string;
	readonly VITE_SUPABASE_PUBLISHABLE_KEY?: string;
	readonly VITE_SUPABASE_URL?: string;
}

interface ImportMeta {
	readonly env: ImportMetaEnv;
}
