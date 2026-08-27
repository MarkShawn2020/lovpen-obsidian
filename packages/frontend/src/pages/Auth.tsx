import React, {useEffect, useMemo, useState} from 'react';
import {z} from 'zod';
import {ArrowLeft, KeyRound, LogIn, Mail, UserPlus} from 'lucide-react';
import {useAuth} from '../hooks/useAuth';
import {LovpenLogo} from '../components/ui/LovpenLogo';

type AuthMode = 'signIn' | 'signUp' | 'reset' | 'update-password' | 'verify';

const emailSchema = z.string().email('请输入有效邮箱');
const passwordSchema = z.string().min(8, '密码至少 8 位');

const getRedirectPath = () => {
	const redirect = new URLSearchParams(window.location.search).get('redirect') || '/';
	return redirect.startsWith('/') && !redirect.startsWith('//') ? redirect : '/';
};

const getErrorMessage = (error: unknown) =>
	error instanceof Error ? error.message : '操作失败';

const Auth: React.FC = () => {
	const {
		user,
		isLoading,
		setGuestMode,
		signIn,
		signUp,
		signInWithGoogle,
		resetPassword,
		updatePassword,
		resendVerificationEmail
	} = useAuth();
	const initialMode = useMemo<AuthMode>(() => {
		const mode = new URLSearchParams(window.location.search).get('mode');
		return mode === 'update-password' || window.location.hash.includes('type=recovery')
			? 'update-password'
			: 'signIn';
	}, []);
	const [mode, setMode] = useState<AuthMode>(initialMode);
	const [email, setEmail] = useState('');
	const [password, setPassword] = useState('');
	const [displayName, setDisplayName] = useState('');
	const [message, setMessage] = useState('');
	const [error, setError] = useState(() => new URLSearchParams(window.location.search).get('error') || '');
	const [submitting, setSubmitting] = useState(false);

	useEffect(() => {
		if (!isLoading && user && mode !== 'update-password') {
			window.location.assign(getRedirectPath());
		}
	}, [isLoading, mode, user]);

	const validateEmail = () => emailSchema.parse(email.trim());
	const validatePassword = () => passwordSchema.parse(password);

	const handleSubmit = async (event: React.FormEvent) => {
		event.preventDefault();
		setError('');
		setMessage('');
		setSubmitting(true);

		try {
			if (mode === 'update-password') {
				await updatePassword(validatePassword());
				setMessage('密码已更新');
				window.location.assign(getRedirectPath());
				return;
			}

			const safeEmail = validateEmail();
			if (mode === 'reset') {
				await resetPassword(safeEmail);
				setMode('verify');
				setMessage('重置邮件已发送，请检查邮箱');
				return;
			}

			if (mode === 'signUp') {
				await signUp(safeEmail, validatePassword(), displayName.trim());
				setMode('verify');
				setMessage('验证邮件已发送，请完成邮箱验证');
				return;
			}

			await signIn(safeEmail, validatePassword());
			window.location.assign(getRedirectPath());
		} catch (submitError) {
			setError(getErrorMessage(submitError));
		} finally {
			setSubmitting(false);
		}
	};

	const handleGoogleSignIn = async () => {
		setError('');
		setSubmitting(true);
		try {
			await signInWithGoogle();
			setMessage('已在默认浏览器中打开登录，完成后将自动返回 Lovpen');
		} catch (googleError) {
			setError(getErrorMessage(googleError));
		} finally {
			setSubmitting(false);
		}
	};

	const handleGuestMode = () => {
		setGuestMode(true);
		window.location.assign(getRedirectPath());
	};

	const handleResend = async () => {
		setError('');
		setMessage('');
		try {
			await resendVerificationEmail(validateEmail());
			setMessage('验证邮件已重新发送');
		} catch (resendError) {
			setError(getErrorMessage(resendError));
		}
	};

	const title = mode === 'signUp'
		? '创建 Lovstudio 账号'
		: mode === 'reset'
			? '重置密码'
			: mode === 'update-password'
				? '设置新密码'
				: mode === 'verify'
					? '验证邮箱'
					: '登录 Lovstudio';

	return (
		<div className="min-h-screen bg-[#F2F0EA] text-[#181818]">
			<div className="mx-auto flex min-h-screen w-full max-w-[420px] flex-col justify-center px-5 py-8">
				<a
					href={getRedirectPath()}
					className="mb-6 inline-flex w-fit items-center gap-2 text-sm text-[#6E675D] hover:text-[#181818]"
				>
					<ArrowLeft size={16} strokeWidth={1.8} />
					返回 Lovpen
				</a>

				<div className="rounded-lg border border-[#D8D2C4] bg-[#F9F9F7] shadow-sm">
					<div className="border-b border-[#E8E6DC] px-5 py-5">
						<div className="flex items-center gap-3">
							<LovpenLogo className="h-8 w-8 text-[#D97757]" />
							<div>
								<div className="text-lg font-semibold leading-6">{title}</div>
								<div className="text-sm text-[#7A7469]">统一使用 Lovstudio 用户系统</div>
							</div>
						</div>
					</div>

					<form className="space-y-4 px-5 py-5" onSubmit={handleSubmit}>
						{mode !== 'update-password' && (
							<label className="block">
								<span className="mb-1.5 block text-sm font-medium text-[#4F4B45]">邮箱</span>
								<input
									type="email"
									value={email}
									onChange={(event) => setEmail(event.target.value)}
									className="h-10 w-full rounded-md border border-[#D8D2C4] bg-white px-3 text-sm outline-none focus:border-[#CC785C]"
									autoComplete="email"
								/>
							</label>
						)}

						{mode === 'signUp' && (
							<label className="block">
								<span className="mb-1.5 block text-sm font-medium text-[#4F4B45]">显示名称</span>
								<input
									type="text"
									value={displayName}
									onChange={(event) => setDisplayName(event.target.value)}
									className="h-10 w-full rounded-md border border-[#D8D2C4] bg-white px-3 text-sm outline-none focus:border-[#CC785C]"
									autoComplete="name"
								/>
							</label>
						)}

						{mode !== 'reset' && mode !== 'verify' && (
							<label className="block">
								<span className="mb-1.5 block text-sm font-medium text-[#4F4B45]">
									{mode === 'update-password' ? '新密码' : '密码'}
								</span>
								<input
									type="password"
									value={password}
									onChange={(event) => setPassword(event.target.value)}
									className="h-10 w-full rounded-md border border-[#D8D2C4] bg-white px-3 text-sm outline-none focus:border-[#CC785C]"
									autoComplete={mode === 'signIn' ? 'current-password' : 'new-password'}
								/>
							</label>
						)}

						{message && (
							<div className="rounded-md border border-[#C9D8BF] bg-[#F0F6EC] px-3 py-2 text-sm text-[#4A6842]">
								{message}
							</div>
						)}
						{error && (
							<div className="rounded-md border border-[#E2B9AB] bg-[#FFF3EF] px-3 py-2 text-sm text-[#9B3B22]">
								{error}
							</div>
						)}

						{mode !== 'verify' ? (
							<button
								type="submit"
								disabled={submitting}
								className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-md bg-[#CC785C] px-4 text-sm font-medium text-white hover:bg-[#B9654A] disabled:cursor-not-allowed disabled:opacity-60"
							>
								{mode === 'signUp' ? <UserPlus size={16} strokeWidth={1.8} /> : mode === 'reset' ? <Mail size={16} strokeWidth={1.8} /> : <LogIn size={16} strokeWidth={1.8} />}
								{mode === 'signUp' ? '注册' : mode === 'reset' ? '发送重置邮件' : mode === 'update-password' ? '更新密码' : '登录'}
							</button>
						) : (
							<button
								type="button"
								onClick={handleResend}
								className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-md border border-[#D8D2C4] bg-white px-4 text-sm font-medium text-[#4F4B45] hover:bg-[#F2F0EA]"
							>
								<Mail size={16} strokeWidth={1.8} />
								重新发送验证邮件
							</button>
						)}
					</form>

					<div className="border-t border-[#E8E6DC] px-5 py-4">
						<button
							type="button"
							onClick={handleGoogleSignIn}
							disabled={submitting}
							className="mb-3 inline-flex h-10 w-full items-center justify-center gap-2 rounded-md border border-[#D8D2C4] bg-white px-4 text-sm font-medium text-[#4F4B45] hover:bg-[#F2F0EA] disabled:cursor-not-allowed disabled:opacity-60"
						>
							<KeyRound size={16} strokeWidth={1.8} />
							使用 Google 登录
						</button>
						<div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2 text-sm">
							{mode !== 'signIn' && (
								<button type="button" className="text-[#8F4F3C] hover:text-[#181818]" onClick={() => setMode('signIn')}>
									已有账号登录
								</button>
							)}
							{mode !== 'signUp' && (
								<button type="button" className="text-[#8F4F3C] hover:text-[#181818]" onClick={() => setMode('signUp')}>
									创建账号
								</button>
							)}
							{mode !== 'reset' && mode !== 'update-password' && (
								<button type="button" className="text-[#8F4F3C] hover:text-[#181818]" onClick={() => setMode('reset')}>
									忘记密码
								</button>
							)}
							<button type="button" className="text-[#6E675D] hover:text-[#181818]" onClick={handleGuestMode}>
								稍后登录
							</button>
						</div>
					</div>
				</div>
			</div>
		</div>
	);
};

export default Auth;
