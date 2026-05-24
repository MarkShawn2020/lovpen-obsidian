import {createClient} from '@supabase/supabase-js';
import type {Database} from './types';

const SUPABASE_PROXY_PATH = '/supabase';
const DIRECT_SUPABASE_URL = import.meta.env.VITE_LOVSTUDIO_SUPABASE_URL ?? import.meta.env.VITE_SUPABASE_URL;
const LOCAL_SUPABASE_PROXY_URL = import.meta.env.VITE_SUPABASE_LOCAL_PROXY_URL;
const SUPABASE_PUBLISHABLE_KEY = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;

const isLocalHost = () => {
	if (typeof window === 'undefined') return false;
	return ['localhost', '127.0.0.1', '::1', '[::1]'].includes(window.location.hostname);
};

const trimTrailingSlash = (value: string) => value.replace(/\/$/, '');

const getSupabaseUrl = () => {
	if (typeof window === 'undefined') return DIRECT_SUPABASE_URL;
	if (isLocalHost() && LOCAL_SUPABASE_PROXY_URL) return trimTrailingSlash(LOCAL_SUPABASE_PROXY_URL);
	return `${window.location.origin}${SUPABASE_PROXY_PATH}`;
};

const SUPABASE_URL = getSupabaseUrl();

export const supabase = createClient<Database>(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
	auth: {
		storage: localStorage,
		persistSession: true,
		autoRefreshToken: true,
		flowType: 'pkce',
	}
});
