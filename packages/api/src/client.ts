import {createClient} from '@supabase/supabase-js';
import type {Database} from './types';

const SUPABASE_PROXY_PATH = '/supabase';
const DEFAULT_SUPABASE_URL = 'https://nouchjcfeoobplxkwasg.supabase.co';
const DEFAULT_SUPABASE_PUBLISHABLE_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im5vdWNoamNmZW9vYnBseGt3YXNnIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NjYxNjI1OTMsImV4cCI6MjA4MTczODU5M30.P3A_AoAjp0EXIafeBBeqp972h_lO7oXjbKgu0OdMsjA';
const SUPABASE_UPSTREAM_URL = import.meta.env.VITE_SUPABASE_URL || DEFAULT_SUPABASE_URL;
const SUPABASE_PUBLISHABLE_KEY = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || DEFAULT_SUPABASE_PUBLISHABLE_KEY;
const LOCAL_SUPABASE_PROXY_URL = import.meta.env.VITE_SUPABASE_LOCAL_PROXY_URL;
const SUPABASE_STORAGE_KEY = 'sb-nouchjcfeoobplxkwasg-auth-token';

const isLocalHost = () => {
	if (typeof window === 'undefined') return false;
	return ['localhost', '127.0.0.1', '::1', '[::1]'].includes(window.location.hostname);
};

const trimTrailingSlash = (value: string) => value.replace(/\/$/, '');

const getSupabaseUrl = () => {
	if (typeof window === 'undefined') return SUPABASE_UPSTREAM_URL;
	if (isLocalHost() && LOCAL_SUPABASE_PROXY_URL) return trimTrailingSlash(LOCAL_SUPABASE_PROXY_URL);
	if (!['http:', 'https:'].includes(window.location.protocol)) return trimTrailingSlash(SUPABASE_UPSTREAM_URL);
	return `${window.location.origin}${SUPABASE_PROXY_PATH}`;
};

const SUPABASE_URL = getSupabaseUrl();

export const supabase = createClient<Database>(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
	auth: {
		storage: localStorage,
		storageKey: SUPABASE_STORAGE_KEY,
		persistSession: true,
		autoRefreshToken: true,
		detectSessionInUrl: true,
		flowType: 'pkce',
	}
});
