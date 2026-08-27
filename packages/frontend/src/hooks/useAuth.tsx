import React, {createContext, useCallback, useContext, useEffect, useMemo, useRef, useState} from 'react';
import type {Session, Tables, User} from '@lovpen/api';
import {useAtom} from 'jotai';
import {supabase} from '@lovpen/api';
import {guestModeAtom} from '../store/authAtoms';
import {
	connectDesktopAuthCallback,
	DESKTOP_AUTH_CALLBACK_URL,
	isDesktopRuntime,
	openDesktopAuthUrl,
	startDesktopAuthCallback
} from '../services/desktopBridge';

export type Profile = Tables<'profiles'>;

interface AuthContextValue {
	user: User | null;
	session: Session | null;
	profile: Profile | null;
	isLoading: boolean;
	guestMode: boolean;
	isGuest: boolean;
	isAuthenticated: boolean;
	isActualAdmin: boolean;
	isAdmin: boolean;
	setGuestMode: (enabled: boolean) => void;
	signUp: (email: string, password: string, displayName?: string) => Promise<void>;
	signIn: (email: string, password: string) => Promise<void>;
	signInWithGoogle: () => Promise<void>;
	signOut: () => Promise<void>;
	resetPassword: (email: string) => Promise<void>;
	updatePassword: (password: string) => Promise<void>;
	resendVerificationEmail: (email: string) => Promise<void>;
	refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);
const SESSION_REFRESH_WINDOW_SECONDS = 10 * 60;
const DESKTOP_AUTH_STATE_KEY = 'lovpen-desktop-auth-state';

interface DesktopAuthState {
	redirect: string;
	mode?: string;
}

const getRequestedRedirect = () => {
	const currentRedirect = new URLSearchParams(window.location.search).get('redirect');
	return currentRedirect || `${window.location.pathname}${window.location.search}${window.location.hash}`;
};

const getAuthRedirectUrl = (mode?: string) => {
	if (isDesktopRuntime()) {
		writeDesktopAuthState(mode);
		return DESKTOP_AUTH_CALLBACK_URL;
	}

	const url = new URL('/auth', window.location.origin);
	url.searchParams.set('redirect', getRequestedRedirect());
	if (mode) url.searchParams.set('mode', mode);
	return url.toString();
};

const writeDesktopAuthState = (mode?: string) => {
	localStorage.setItem(DESKTOP_AUTH_STATE_KEY, JSON.stringify({redirect: getRequestedRedirect(), mode}));
};

const isDesktopAuthCallback = (url: URL) =>
	(url.protocol === 'lovpen:' && url.hostname === 'auth' && url.pathname === '/callback') ||
	(url.protocol === 'http:' && url.hostname === 'localhost' && url.pathname === '/auth/callback');

const readDesktopAuthState = (): DesktopAuthState => {
	const value = localStorage.getItem(DESKTOP_AUTH_STATE_KEY);
	if (!value) return {redirect: '/'};
	try {
		const state = JSON.parse(value) as DesktopAuthState;
		return {
			redirect: typeof state.redirect === 'string' ? state.redirect : '/',
			mode: typeof state.mode === 'string' ? state.mode : undefined
		};
	} catch {
		return {redirect: '/'};
	}
};

const getSafeRedirectPath = (redirect: string) => {
	return redirect.startsWith('/') && !redirect.startsWith('//') ? redirect : '/';
};

const getCallbackParams = (url: URL) => {
	const params = new URLSearchParams(url.search);
	const hashParams = new URLSearchParams(url.hash.replace(/^#/, ''));
	hashParams.forEach((value, key) => {
		if (!params.has(key)) params.set(key, value);
	});
	return params;
};

export const AuthProvider: React.FC<{children: React.ReactNode}> = ({children}) => {
	const [guestMode, setGuestMode] = useAtom(guestModeAtom);
	const [session, setSession] = useState<Session | null>(null);
	const [user, setUser] = useState<User | null>(null);
	const [profile, setProfile] = useState<Profile | null>(null);
	const [isActualAdmin, setIsActualAdmin] = useState(false);
	const [isLoading, setIsLoading] = useState(true);
	const mountedRef = useRef(false);
	const profileLoadIdRef = useRef(0);

	const isCurrentProfileLoad = useCallback((loadId?: number) =>
		mountedRef.current && (loadId === undefined || profileLoadIdRef.current === loadId),
	[]);

	const loadUserData = useCallback(async (currentUser: User | null, loadId?: number) => {
		if (!currentUser) {
			if (!isCurrentProfileLoad(loadId)) return;
			setProfile(null);
			setIsActualAdmin(false);
			return;
		}

		const {data: profileData, error: profileError} = await supabase
			.from('profiles')
			.select('*')
			.eq('id', currentUser.id)
			.maybeSingle();

		if (profileError) {
			console.warn('[useAuth] Failed to load profile:', profileError.message);
		}
		if (!isCurrentProfileLoad(loadId)) return;
		setProfile(profileData || null);

		const {data: roleData, error: roleError} = await supabase
			.from('user_roles')
			.select('role')
			.eq('user_id', currentUser.id)
			.eq('role', 'admin')
			.maybeSingle();

		if (roleError) {
			console.warn('[useAuth] Failed to load role:', roleError.message);
		}
		if (!isCurrentProfileLoad(loadId)) return;
		setIsActualAdmin(Boolean(roleData));
	}, [isCurrentProfileLoad]);

	const applyAuthSession = useCallback((nextSession: Session | null) => {
		const nextUser = nextSession?.user || null;
		setSession(nextSession);
		setUser(nextUser);
		if (nextUser) setGuestMode(false);

		const loadId = profileLoadIdRef.current + 1;
		profileLoadIdRef.current = loadId;

		if (!nextUser) {
			loadUserData(null);
			setIsLoading(false);
			return;
		}

		window.setTimeout(() => {
			loadUserData(nextUser, loadId).finally(() => {
				if (mountedRef.current && profileLoadIdRef.current === loadId) setIsLoading(false);
			});
		}, 0);
	}, [loadUserData, setGuestMode]);

	const shouldRefreshSession = useCallback((currentSession: Session | null) => {
		if (!currentSession?.refresh_token || !currentSession.expires_at) return false;
		return currentSession.expires_at - Math.floor(Date.now() / 1000) <= SESSION_REFRESH_WINDOW_SECONDS;
	}, []);

	useEffect(() => {
		mountedRef.current = true;
		return () => {
			mountedRef.current = false;
		};
	}, []);

	useEffect(() => {
		let mounted = true;
		supabase.auth.getSession()
			.then(({data}) => {
				if (!mounted) return;
				applyAuthSession(data.session);
			})
			.catch((error) => {
				if (!mounted) return;
				console.warn('[useAuth] Failed to load session:', error instanceof Error ? error.message : error);
				setSession(null);
				setUser(null);
				setProfile(null);
				setIsActualAdmin(false);
				setIsLoading(false);
			});

		const {data: {subscription}} = supabase.auth.onAuthStateChange((_event, nextSession) => {
			if (mounted) applyAuthSession(nextSession);
		});

		return () => {
			mounted = false;
			subscription.unsubscribe();
		};
	}, [applyAuthSession]);

	useEffect(() => {
		if (!isDesktopRuntime()) return;

		let disposed = false;
		let disconnect: (() => void) | undefined;
		const handledCallbacks = new Set<string>();
		const handleCallback = async (callback: string) => {
			if (handledCallbacks.has(callback)) return;
			const callbackUrl = new URL(callback);
			if (!isDesktopAuthCallback(callbackUrl)) return;
			handledCallbacks.add(callback);
			const callbackParams = getCallbackParams(callbackUrl);
			const authState = readDesktopAuthState();
			const redirect = getSafeRedirectPath(authState.redirect);

			const authError = callbackParams.get('error_description') || callbackParams.get('error');
			if (authError) {
				const authUrl = new URL('/auth', window.location.origin);
				authUrl.searchParams.set('redirect', redirect);
				authUrl.searchParams.set('error', authError);
				localStorage.removeItem(DESKTOP_AUTH_STATE_KEY);
				window.location.assign(authUrl);
				return;
			}

			const code = callbackParams.get('code');
			if (!code) return;
			const {error} = await supabase.auth.exchangeCodeForSession(code);
			if (error) {
				const authUrl = new URL('/auth', window.location.origin);
				authUrl.searchParams.set('redirect', redirect);
				authUrl.searchParams.set('error', error.message);
				localStorage.removeItem(DESKTOP_AUTH_STATE_KEY);
				window.location.assign(authUrl);
				return;
			}

			localStorage.removeItem(DESKTOP_AUTH_STATE_KEY);
			if (authState.mode === 'update-password') {
				const authUrl = new URL('/auth', window.location.origin);
				authUrl.searchParams.set('redirect', redirect);
				authUrl.searchParams.set('mode', authState.mode);
				window.location.assign(authUrl);
				return;
			}
			window.location.assign(redirect);
		};

		connectDesktopAuthCallback((callback) => {
			void handleCallback(callback).catch((error) => {
				console.warn('[useAuth] Failed to complete desktop auth:', error instanceof Error ? error.message : error);
			});
		}).then((unlisten) => {
			if (disposed) unlisten();
			else disconnect = unlisten;
		}).catch((error) => {
			console.warn('[useAuth] Failed to connect desktop auth callback:', error instanceof Error ? error.message : error);
		});

		return () => {
			disposed = true;
			disconnect?.();
		};
	}, []);

	useEffect(() => {
		let mounted = true;

		const refreshVisibleSession = () => {
			if (document.visibilityState !== 'visible') return;

			supabase.auth.getSession()
				.then(async ({data}) => {
					if (!mounted) return;
					const currentSession = data.session;
					if (!shouldRefreshSession(currentSession)) {
						applyAuthSession(currentSession);
						return;
					}

					const {data: refreshedData, error} = await supabase.auth.refreshSession();
					if (error) {
						console.warn('[useAuth] Failed to refresh session:', error.message);
						return;
					}
					if (mounted) applyAuthSession(refreshedData.session);
				})
				.catch((error) => {
					console.warn('[useAuth] Failed to sync session:', error instanceof Error ? error.message : error);
				});
		};

		window.addEventListener('focus', refreshVisibleSession);
		document.addEventListener('visibilitychange', refreshVisibleSession);

		return () => {
			mounted = false;
			window.removeEventListener('focus', refreshVisibleSession);
			document.removeEventListener('visibilitychange', refreshVisibleSession);
		};
	}, [applyAuthSession, shouldRefreshSession]);

	const refreshProfile = useCallback(async () => {
		const loadId = profileLoadIdRef.current + 1;
		profileLoadIdRef.current = loadId;
		await loadUserData(user, loadId);
	}, [loadUserData, user]);

	const signUp = useCallback(async (email: string, password: string, displayName?: string) => {
		const {data, error} = await supabase.auth.signUp({
			email,
			password,
			options: {
				emailRedirectTo: getAuthRedirectUrl(),
				data: {
					display_name: displayName || email.split('@')[0]
				}
			}
		});

		if (error) throw error;

		if (data.user) {
			await supabase.from('profiles').upsert({
				id: data.user.id,
				email,
				display_name: displayName || email.split('@')[0],
				updated_at: new Date().toISOString()
			}, {onConflict: 'id'});
		}
	}, []);

	const signIn = useCallback(async (email: string, password: string) => {
		const {error} = await supabase.auth.signInWithPassword({email, password});
		if (error) throw error;
		setGuestMode(false);
	}, [setGuestMode]);

	const signInWithGoogle = useCallback(async () => {
		const desktop = isDesktopRuntime();
		if (desktop) writeDesktopAuthState();
		const redirectTo = desktop ? await startDesktopAuthCallback() : getAuthRedirectUrl();
		const {data, error} = await supabase.auth.signInWithOAuth({
			provider: 'google',
			options: {
				redirectTo,
				skipBrowserRedirect: desktop
			}
		});
		if (error) throw error;
		if (desktop) {
			if (!data.url) throw new Error('未收到 Google 授权地址');
			await openDesktopAuthUrl(data.url);
		}
	}, []);

	const signOut = useCallback(async () => {
		const {error} = await supabase.auth.signOut();
		if (error) throw error;
		setGuestMode(false);
		setSession(null);
		setUser(null);
		setProfile(null);
		setIsActualAdmin(false);
	}, [setGuestMode]);

	const resetPassword = useCallback(async (email: string) => {
		const {error} = await supabase.auth.resetPasswordForEmail(email, {
			redirectTo: getAuthRedirectUrl('update-password')
		});
		if (error) throw error;
	}, []);

	const updatePassword = useCallback(async (password: string) => {
		const {error} = await supabase.auth.updateUser({password});
		if (error) throw error;
	}, []);

	const resendVerificationEmail = useCallback(async (email: string) => {
		const {error} = await supabase.auth.resend({
			type: 'signup',
			email,
			options: {
				emailRedirectTo: getAuthRedirectUrl()
			}
		});
		if (error) throw error;
	}, []);

	const value = useMemo<AuthContextValue>(() => ({
		user,
		session,
		profile,
		isLoading,
		guestMode,
		isGuest: guestMode && !user,
		isAuthenticated: Boolean(user),
		isActualAdmin,
		isAdmin: isActualAdmin || guestMode,
		setGuestMode,
		signUp,
		signIn,
		signInWithGoogle,
		signOut,
		resetPassword,
		updatePassword,
		resendVerificationEmail,
		refreshProfile
	}), [
		guestMode,
		isActualAdmin,
		isLoading,
		profile,
		refreshProfile,
		resendVerificationEmail,
		resetPassword,
		session,
		setGuestMode,
		signIn,
		signInWithGoogle,
		signOut,
		signUp,
		updatePassword,
		user
	]);

	return (
		<AuthContext.Provider value={value}>
			{children}
		</AuthContext.Provider>
	);
};

export const useAuth = () => {
	const context = useContext(AuthContext);
	if (!context) {
		throw new Error('useAuth must be used within AuthProvider');
	}
	return context;
};
