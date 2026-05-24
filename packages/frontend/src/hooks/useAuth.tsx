import React, {createContext, useCallback, useContext, useEffect, useMemo, useState} from 'react';
import type {Session, User} from '@supabase/supabase-js';
import {useAtom} from 'jotai';
import {supabase} from '../integrations/supabase/client';
import type {Tables} from '../integrations/supabase/types';
import {guestModeAtom} from '../store/authAtoms';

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

const getAuthRedirectUrl = (mode?: string) => {
	const url = new URL('/auth', window.location.origin);
	const currentRedirect = new URLSearchParams(window.location.search).get('redirect');
	url.searchParams.set('redirect', currentRedirect || `${window.location.pathname}${window.location.search}${window.location.hash}`);
	if (mode) url.searchParams.set('mode', mode);
	return url.toString();
};

export const AuthProvider: React.FC<{children: React.ReactNode}> = ({children}) => {
	const [guestMode, setGuestMode] = useAtom(guestModeAtom);
	const [session, setSession] = useState<Session | null>(null);
	const [user, setUser] = useState<User | null>(null);
	const [profile, setProfile] = useState<Profile | null>(null);
	const [isActualAdmin, setIsActualAdmin] = useState(false);
	const [isLoading, setIsLoading] = useState(true);

	const loadUserData = useCallback(async (currentUser: User | null) => {
		if (!currentUser) {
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
		setIsActualAdmin(Boolean(roleData));
	}, []);

	useEffect(() => {
		let mounted = true;

		supabase.auth.getSession()
			.then(async ({data}) => {
				if (!mounted) return;
				const nextSession = data.session;
				setSession(nextSession);
				setUser(nextSession?.user || null);
				await loadUserData(nextSession?.user || null);
			})
			.catch((error) => {
				console.warn('[useAuth] Failed to load session:', error instanceof Error ? error.message : error);
				setSession(null);
				setUser(null);
				setProfile(null);
				setIsActualAdmin(false);
			})
			.finally(() => {
				if (mounted) setIsLoading(false);
			});

		const {data: {subscription}} = supabase.auth.onAuthStateChange((_event, nextSession) => {
			setSession(nextSession);
			setUser(nextSession?.user || null);
			if (nextSession?.user) setGuestMode(false);
			loadUserData(nextSession?.user || null).finally(() => {
				setIsLoading(false);
			});
		});

		return () => {
			mounted = false;
			subscription.unsubscribe();
		};
	}, [loadUserData, setGuestMode]);

	const refreshProfile = useCallback(async () => {
		await loadUserData(user);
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
		const {error} = await supabase.auth.signInWithOAuth({
			provider: 'google',
			options: {
				redirectTo: getAuthRedirectUrl()
			}
		});
		if (error) throw error;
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
