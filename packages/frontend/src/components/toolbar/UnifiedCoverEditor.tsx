import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import Cropper from 'react-easy-crop';
import {Check, Copy, Download, FileImage, Image as ImageIcon, Images, RotateCcw, Upload} from 'lucide-react';
import {CoverData} from './CoverData';
import {CoverImageSource} from './cover/types';
import {Slider} from '../ui/slider';
import {Switch} from '../ui/switch';
import {persistentStorageService} from '../../services/persistentStorage';
import {getScopedClientStorageItem, setScopedClientStorageItem} from '../../services/qiniuUpload';

interface CropArea {
	x: number;
	y: number;
	width: number;
	height: number;
}

export interface CoverSourceSelection {
	id: number;
	coverNumber: 1 | 2;
	imageUrl: string;
	source: CoverImageSource;
	originalFileName?: string;
}

interface UnifiedCoverEditorProps {
	cover1?: CoverData;
	cover2?: CoverData;
	incomingSelection?: CoverSourceSelection | null;
	onRequestSource: (coverNumber: 1 | 2, source: 'article' | 'library') => void;
	onCommit: (
		imageUrl: string,
		source: CoverImageSource,
		coverNumber: 1 | 2,
		originalImageUrl: string,
		originalFileName?: string
	) => Promise<void>;
	onClear: (coverNumber: 1 | 2) => void;
	onDownload: (covers: CoverData[]) => Promise<void> | void;
}

interface CoverDraft {
	sourceUrl: string;
	sourceFileId?: string;
	source: CoverImageSource;
	originalFileName?: string;
	crop: {x: number; y: number};
	zoom: number;
	cropArea: CropArea | null;
	logoUrl: string;
	logoFileId?: string;
	logoEnabled: boolean;
	logoScale: number;
	dimEnabled: boolean;
	dimStrength: number;
}

interface PersistedCoverDraft extends Omit<CoverDraft, 'sourceUrl' | 'logoUrl'> {
	sourceUrl: string;
	logoUrl: string;
}

interface PersistedEditorState {
	activeCover: 1 | 2;
	drafts: Record<1 | 2, PersistedCoverDraft>;
}

const COVER_EDITOR_STORAGE_KEY = 'lovpen-unified-cover-editor-v1';

const COVER_FORMATS = {
	1: {label: '公众号首图', ratio: '2.35:1', width: 1645, height: 700, aspect: 2.35},
	2: {label: '分享方图', ratio: '1:1', width: 700, height: 700, aspect: 1},
} as const;

const emptyDraft = (): CoverDraft => ({
	sourceUrl: '',
	source: 'article',
	crop: {x: 0, y: 0},
	zoom: 1,
	cropArea: null,
	logoUrl: '',
	logoEnabled: false,
	logoScale: 0.24,
	dimEnabled: false,
	dimStrength: 0.25,
});

const draftFromCover = (cover?: CoverData): CoverDraft => ({
	...emptyDraft(),
	sourceUrl: cover?.imageUrl || '',
	source: 'covers',
	originalFileName: cover?.originalFileName,
});

const serializableUrl = (url: string): string =>
	url.startsWith('blob:') ? '' : url;

const readPersistedEditorState = (): PersistedEditorState | null => {
	const saved = getScopedClientStorageItem(COVER_EDITOR_STORAGE_KEY);
	return saved ? JSON.parse(saved) as PersistedEditorState : null;
};

const loadImage = (url: string): Promise<HTMLImageElement> =>
	new Promise((resolve, reject) => {
		const image = new Image();
		image.crossOrigin = 'anonymous';
		image.onload = () => resolve(image);
		image.onerror = () => reject(new Error('图片读取失败'));
		image.src = url;
	});

const getCenteredCropArea = (image: HTMLImageElement, aspect: number): CropArea => {
	const sourceWidth = image.naturalWidth;
	const sourceHeight = image.naturalHeight;
	const sourceAspect = sourceWidth / sourceHeight;

	if (sourceAspect > aspect) {
		const width = sourceHeight * aspect;
		return {
			x: (sourceWidth - width) / 2,
			y: 0,
			width,
			height: sourceHeight,
		};
	}

	const height = sourceWidth / aspect;
	return {
		x: 0,
		y: (sourceHeight - height) / 2,
		width: sourceWidth,
		height,
	};
};

export const UnifiedCoverEditor: React.FC<UnifiedCoverEditorProps> = ({
	cover1,
	cover2,
	incomingSelection,
	onRequestSource,
	onCommit,
	onClear,
	onDownload,
}) => {
	const uploadInputRef = useRef<HTMLInputElement>(null);
	const logoInputRef = useRef<HTMLInputElement>(null);
	const [activeCover, setActiveCover] = useState<1 | 2>(1);
	const [drafts, setDrafts] = useState<Record<1 | 2, CoverDraft>>(() => ({
		1: draftFromCover(cover1),
		2: draftFromCover(cover2),
	}));
	const [isHydrated, setIsHydrated] = useState(false);
	const [activeAction, setActiveAction] = useState<'save' | 'copy' | 'download' | null>(null);
	const [error, setError] = useState('');
	const [successMessage, setSuccessMessage] = useState('');

	const draft = drafts[activeCover];
	const format = COVER_FORMATS[activeCover];
	const savedCover = activeCover === 1 ? cover1 : cover2;
	const draftCoverCount = Number(Boolean(drafts[1].sourceUrl)) + Number(Boolean(drafts[2].sourceUrl));

	const updateDraft = useCallback((patch: Partial<CoverDraft>) => {
		setDrafts((current) => ({
			...current,
			[activeCover]: {...current[activeCover], ...patch},
		}));
		setSuccessMessage('');
	}, [activeCover]);

	useEffect(() => {
		let isCurrent = true;

		const restoreEditorState = async () => {
			try {
				const persisted = readPersistedEditorState();
				if (!persisted) return;

				const files = await persistentStorageService.getFiles();
				const restoreDraft = async (savedDraft: PersistedCoverDraft): Promise<CoverDraft> => {
					const sourceFile = savedDraft.sourceFileId
						? files.find((file) => file.id === savedDraft.sourceFileId)
						: undefined;
					const logoFile = savedDraft.logoFileId
						? files.find((file) => file.id === savedDraft.logoFileId)
						: undefined;
					const [sourceUrl, logoUrl] = await Promise.all([
						sourceFile
							? persistentStorageService.getFileUrl(sourceFile)
							: Promise.resolve(savedDraft.sourceUrl),
						logoFile
							? persistentStorageService.getFileUrl(logoFile)
							: Promise.resolve(savedDraft.logoUrl),
					]);

					return {...savedDraft, sourceUrl, logoUrl};
				};

				const [cover1Draft, cover2Draft] = await Promise.all([
					restoreDraft(persisted.drafts[1]),
					restoreDraft(persisted.drafts[2]),
				]);

				if (!isCurrent) return;
				setDrafts({1: cover1Draft, 2: cover2Draft});
				setActiveCover(persisted.activeCover);
			} catch (restoreError) {
				if (isCurrent) {
					setError(restoreError instanceof Error ? restoreError.message : '封面配置读取失败');
				}
			} finally {
				if (isCurrent) setIsHydrated(true);
			}
		};

		void restoreEditorState();
		return () => {
			isCurrent = false;
		};
	}, []);

	useEffect(() => {
		if (!isHydrated) return;
		const persisted: PersistedEditorState = {
			activeCover,
			drafts: {
				1: {
					...drafts[1],
					sourceUrl: serializableUrl(drafts[1].sourceUrl),
					logoUrl: serializableUrl(drafts[1].logoUrl),
				},
				2: {
					...drafts[2],
					sourceUrl: serializableUrl(drafts[2].sourceUrl),
					logoUrl: serializableUrl(drafts[2].logoUrl),
				},
			},
		};
		setScopedClientStorageItem(COVER_EDITOR_STORAGE_KEY, JSON.stringify(persisted));
	}, [activeCover, drafts, isHydrated]);

	useEffect(() => {
		setDrafts((current) => {
			const next = {...current};
			let changed = false;
			if (cover1 && !current[1].sourceUrl) {
				next[1] = draftFromCover(cover1);
				changed = true;
			}
			if (cover2 && !current[2].sourceUrl) {
				next[2] = draftFromCover(cover2);
				changed = true;
			}
			return changed ? next : current;
		});
	}, [cover1, cover2]);

	useEffect(() => {
		if (!incomingSelection || !isHydrated) return;
		let isCurrent = true;

		const selectIncomingImage = async () => {
			try {
				let sourceUrl = incomingSelection.imageUrl;
				let sourceFileId: string | undefined;

				if (sourceUrl.startsWith('blob:') || sourceUrl.startsWith('data:')) {
					const savedFile = await persistentStorageService.saveFileFromUrl(
						sourceUrl,
						`cover-source-${incomingSelection.coverNumber}-${Date.now()}.png`,
						'image/png'
					);
					sourceUrl = await persistentStorageService.getFileUrl(savedFile);
					sourceFileId = savedFile.id;
				}

				if (!isCurrent) return;
				setActiveCover(incomingSelection.coverNumber);
				setDrafts((current) => ({
					...current,
					[incomingSelection.coverNumber]: {
						...current[incomingSelection.coverNumber],
						sourceUrl,
						sourceFileId,
						source: incomingSelection.source,
						originalFileName: incomingSelection.originalFileName,
						crop: {x: 0, y: 0},
						zoom: 1,
						cropArea: null,
					},
				}));
				setError('');
			} catch (selectionError) {
				if (isCurrent) {
					setError(selectionError instanceof Error ? selectionError.message : '封面图片保存失败');
				}
			}
		};

		void selectIncomingImage();
		return () => {
			isCurrent = false;
		};
	}, [incomingSelection, isHydrated]);

	const handleCropComplete = useCallback((_area: CropArea, cropArea: CropArea) => {
		updateDraft({cropArea});
	}, [updateDraft]);

	const handleLocalUpload = useCallback(async (event: React.ChangeEvent<HTMLInputElement>) => {
		const file = event.currentTarget.files?.[0];
		event.currentTarget.value = '';
		if (!file) return;

		try {
			const savedFile = await persistentStorageService.saveFile(
				file,
				`cover-source-${activeCover}-${Date.now()}-${file.name}`
			);
			const sourceUrl = await persistentStorageService.getFileUrl(savedFile);
			updateDraft({
				sourceUrl,
				sourceFileId: savedFile.id,
				source: 'upload',
				originalFileName: file.name,
				crop: {x: 0, y: 0},
				zoom: 1,
				cropArea: null,
			});
			setError('');
		} catch (uploadError) {
			setError(uploadError instanceof Error ? uploadError.message : '本地图片保存失败');
		}
	}, [activeCover, updateDraft]);

	const handleLogoUpload = useCallback(async (event: React.ChangeEvent<HTMLInputElement>) => {
		const file = event.currentTarget.files?.[0];
		event.currentTarget.value = '';
		if (!file) return;

		try {
			const savedFile = await persistentStorageService.saveFile(
				file,
				`cover-logo-${activeCover}-${Date.now()}-${file.name}`
			);
			const logoUrl = await persistentStorageService.getFileUrl(savedFile);
			updateDraft({
				logoUrl,
				logoFileId: savedFile.id,
				logoEnabled: true,
			});
			setError('');
		} catch (uploadError) {
			setError(uploadError instanceof Error ? uploadError.message : 'Logo 保存失败');
		}
	}, [activeCover, updateDraft]);

	const createComposedCover = useCallback(async (coverNumber: 1 | 2): Promise<Blob> => {
		const targetDraft = drafts[coverNumber];
		const targetFormat = COVER_FORMATS[coverNumber];
		if (!targetDraft.sourceUrl) {
			throw new Error('请先选择封面图片');
		}

		const sourceImage = await loadImage(targetDraft.sourceUrl);
		const cropArea = targetDraft.cropArea || getCenteredCropArea(sourceImage, targetFormat.aspect);
		const canvas = document.createElement('canvas');
		const context = canvas.getContext('2d');
		if (!context) throw new Error('封面画布初始化失败');

		canvas.width = targetFormat.width;
		canvas.height = targetFormat.height;
		context.drawImage(
			sourceImage,
			cropArea.x,
			cropArea.y,
			cropArea.width,
			cropArea.height,
			0,
			0,
			targetFormat.width,
			targetFormat.height
		);

		if (targetDraft.dimEnabled) {
			context.fillStyle = `rgba(0, 0, 0, ${targetDraft.dimStrength})`;
			context.fillRect(0, 0, targetFormat.width, targetFormat.height);
		}

		if (targetDraft.logoEnabled && targetDraft.logoUrl) {
			const logoImage = await loadImage(targetDraft.logoUrl);
			const scale = Math.min(
				(targetFormat.width * targetDraft.logoScale) / logoImage.naturalWidth,
				(targetFormat.height * 0.45) / logoImage.naturalHeight
			);
			const logoWidth = logoImage.naturalWidth * scale;
			const logoHeight = logoImage.naturalHeight * scale;
			context.drawImage(
				logoImage,
				(targetFormat.width - logoWidth) / 2,
				(targetFormat.height - logoHeight) / 2,
				logoWidth,
				logoHeight
			);
		}

		return new Promise((resolve, reject) => {
			canvas.toBlob((blob) => {
				if (!blob) {
					reject(new Error('封面生成失败'));
					return;
				}
				resolve(blob);
			}, 'image/png', 1);
		});
	}, [drafts]);

	const handleCommit = useCallback(async () => {
		setActiveAction('save');
		setError('');
		setSuccessMessage('');
		try {
			const blob = await createComposedCover(activeCover);
			const imageUrl = URL.createObjectURL(blob);
			await onCommit(
				imageUrl,
				draft.source,
				activeCover,
				draft.sourceUrl,
				draft.originalFileName
			);
			setSuccessMessage(`${format.label}已保存`);
		} catch (saveError) {
			setError(saveError instanceof Error ? saveError.message : '封面生成失败');
		} finally {
			setActiveAction(null);
		}
	}, [activeCover, createComposedCover, draft, format.label, onCommit]);

	const handleCopy = useCallback(async () => {
		setActiveAction('copy');
		setError('');
		setSuccessMessage('');
		try {
			const blob = await createComposedCover(activeCover);
			await navigator.clipboard.write([
				new ClipboardItem({'image/png': blob}),
			]);
			setSuccessMessage(`已复制${format.label}成品`);
		} catch (copyError) {
			setError(copyError instanceof Error ? copyError.message : '封面复制失败');
		} finally {
			setActiveAction(null);
		}
	}, [activeCover, createComposedCover, format.label]);

	const handleDownload = useCallback(async () => {
		setActiveAction('download');
		setError('');
		setSuccessMessage('');
		const objectUrls: string[] = [];

		try {
			const covers: CoverData[] = [];
			for (const coverNumber of [1, 2] as const) {
				const targetDraft = drafts[coverNumber];
				if (!targetDraft.sourceUrl) continue;

				const targetFormat = COVER_FORMATS[coverNumber];
				const blob = await createComposedCover(coverNumber);
				const imageUrl = URL.createObjectURL(blob);
				objectUrls.push(imageUrl);
				covers.push({
					id: `cover-export-${coverNumber}-${Date.now()}`,
					imageUrl,
					aspectRatio: targetFormat.ratio,
					width: targetFormat.width,
					height: targetFormat.height,
					title: '',
					description: '',
					originalImageUrl: targetDraft.sourceUrl,
					originalFileName: targetDraft.originalFileName,
				});
			}

			await onDownload(covers);
			setSuccessMessage(`已下载 ${covers.length} 张最终封面`);
		} catch (downloadError) {
			setError(downloadError instanceof Error ? downloadError.message : '封面下载失败');
		} finally {
			objectUrls.forEach((url) => URL.revokeObjectURL(url));
			setActiveAction(null);
		}
	}, [createComposedCover, drafts, onDownload]);

	const handleClear = useCallback(() => {
		setDrafts((current) => ({...current, [activeCover]: emptyDraft()}));
		onClear(activeCover);
		setError('');
		setSuccessMessage('');
	}, [activeCover, onClear]);

	const sourceLabel = useMemo(() => {
		if (!draft.sourceUrl) return '尚未选择图片';
		if (draft.source === 'article') return '来自正文';
		if (draft.source === 'library') return '来自素材库';
		if (draft.source === 'upload') return '本地图片';
		if (draft.source === 'ai') return 'AI 生成';
		return '已保存封面';
	}, [draft.source, draft.sourceUrl]);

	return (
		<section className="overflow-hidden rounded-xl border border-[#DED9CE] bg-white shadow-sm">
			<div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E8E6DC] px-4 py-3">
				<div>
					<h4 className="text-sm font-semibold text-[#26231F]">封面编辑</h4>
					<p className="mt-0.5 text-xs text-[#7A7469]">选图、裁切和品牌处理在同一预览中完成</p>
				</div>
				<div className="inline-flex rounded-lg bg-[#F3F0E9] p-1">
					{([1, 2] as const).map((coverNumber) => {
						const item = COVER_FORMATS[coverNumber];
						const isActive = activeCover === coverNumber;
						return (
							<button
								key={coverNumber}
								type="button"
								aria-pressed={isActive}
								onClick={() => setActiveCover(coverNumber)}
								className={`rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors ${
									isActive
										? 'bg-white text-[#A9583F] shadow-sm'
										: 'text-[#746E64] hover:text-[#26231F]'
								}`}
							>
								{item.label}
							</button>
						);
					})}
				</div>
			</div>

			<div className="grid gap-4 p-4 @xl:grid-cols-[minmax(0,1fr)_220px]">
				<div className="min-w-0">
					<div className="mb-2 flex items-center justify-between gap-3 text-[11px] text-[#7A7469]">
						<span>{sourceLabel}</span>
						<span className="font-medium tabular-nums">{format.ratio} · {format.width} × {format.height}</span>
					</div>
					<div
						className={`relative mx-auto overflow-hidden rounded-lg bg-[#282622] ${
							activeCover === 1 ? 'aspect-[2.35/1] w-full' : 'aspect-square w-full max-w-[360px]'
						}`}
					>
						{draft.sourceUrl ? (
							<>
								<Cropper
									image={draft.sourceUrl}
									crop={draft.crop}
									zoom={draft.zoom}
									aspect={format.aspect}
									onCropChange={(crop) => updateDraft({crop})}
									onZoomChange={(zoom) => updateDraft({zoom})}
									onCropComplete={handleCropComplete}
									showGrid={false}
								/>
								{draft.dimEnabled ? (
									<div
										className="pointer-events-none absolute inset-0"
										style={{
											background: `rgba(0, 0, 0, ${draft.dimStrength})`,
										}}
									/>
								) : null}
								{draft.logoEnabled && draft.logoUrl ? (
									<img
										src={draft.logoUrl}
										alt="封面 Logo"
										className="pointer-events-none absolute left-1/2 top-1/2 max-h-[45%] -translate-x-1/2 -translate-y-1/2 object-contain"
										style={{width: `${draft.logoScale * 100}%`}}
									/>
								) : null}
							</>
						) : (
							<div className="absolute inset-0 grid place-items-center bg-[radial-gradient(circle_at_50%_15%,#4A4741,#282622_72%)] px-6 text-center text-white">
								<div>
									<ImageIcon className="mx-auto h-8 w-8 text-white/70" strokeWidth={1.5} />
									<div className="mt-2 text-sm font-medium">选择一张图片开始制作</div>
									<div className="mt-1 text-xs text-white/55">可从正文、素材库或本地选择</div>
								</div>
							</div>
						)}
					</div>
					{draft.sourceUrl ? (
						<p className="mt-2 text-center text-[11px] text-[#8A8175]">拖动调整构图，滚轮或下方滑块缩放</p>
					) : null}
				</div>

				<div className="space-y-4">
					<div>
						<div className="mb-2 text-xs font-medium text-[#4F4B45]">选择图片</div>
						<div className="grid grid-cols-3 gap-1.5 @xl:grid-cols-1">
							<button
								type="button"
								onClick={() => onRequestSource(activeCover, 'article')}
								className="inline-flex min-h-9 items-center justify-center gap-1.5 rounded-md border border-[#D8D2C4] bg-white px-2 text-xs text-[#4F4B45] hover:border-[#C47A61] hover:bg-[#FBF6F2]"
							>
								<FileImage className="h-3.5 w-3.5" />
								正文图片
							</button>
							<button
								type="button"
								onClick={() => onRequestSource(activeCover, 'library')}
								className="inline-flex min-h-9 items-center justify-center gap-1.5 rounded-md border border-[#D8D2C4] bg-white px-2 text-xs text-[#4F4B45] hover:border-[#C47A61] hover:bg-[#FBF6F2]"
							>
								<Images className="h-3.5 w-3.5" />
								素材库
							</button>
							<button
								type="button"
								onClick={() => uploadInputRef.current?.click()}
								className="inline-flex min-h-9 items-center justify-center gap-1.5 rounded-md border border-[#D8D2C4] bg-white px-2 text-xs text-[#4F4B45] hover:border-[#C47A61] hover:bg-[#FBF6F2]"
							>
								<Upload className="h-3.5 w-3.5" />
								本地上传
							</button>
							<input
								ref={uploadInputRef}
								type="file"
								accept="image/png,image/jpeg,image/webp"
								className="hidden"
								onChange={handleLocalUpload}
							/>
						</div>
					</div>

					<div>
						<div className="mb-2 flex items-center justify-between text-xs text-[#6E675D]">
							<span>图片缩放</span>
							<span className="font-medium tabular-nums text-[#26231F]">{Math.round(draft.zoom * 100)}%</span>
						</div>
						<Slider
							min={1}
							max={3}
							step={0.01}
							value={[draft.zoom]}
							disabled={!draft.sourceUrl}
							onValueChange={([zoom]) => updateDraft({zoom})}
						/>
					</div>

					<div className="border-t border-[#EEEAE2] pt-3">
						<div className="flex items-center justify-between gap-3">
							<div>
								<div className="text-xs font-medium text-[#4F4B45]">Logo</div>
								<div className="mt-0.5 text-[11px] text-[#8A8175]">居中覆盖品牌标识</div>
							</div>
							<Switch
								checked={draft.logoEnabled}
								disabled={!draft.logoUrl}
								onCheckedChange={(logoEnabled) => updateDraft({logoEnabled})}
								aria-label="显示 Logo"
							/>
						</div>
						<div className="mt-2 flex items-center gap-2">
							<button
								type="button"
								onClick={() => logoInputRef.current?.click()}
								className="inline-flex h-8 flex-1 items-center justify-center rounded-md border border-[#D8D2C4] bg-white px-2 text-xs text-[#4F4B45] hover:bg-[#F7F4EE]"
							>
								{draft.logoUrl ? '替换 Logo' : '选择 Logo'}
							</button>
							{draft.logoUrl ? (
								<button
									type="button"
									onClick={() => updateDraft({
										logoUrl: '',
										logoFileId: undefined,
										logoEnabled: false,
									})}
									className="h-8 rounded-md px-2 text-xs text-[#8A8175] hover:bg-[#F3F0E9] hover:text-[#A5482D]"
								>
									移除
								</button>
							) : null}
							<input
								ref={logoInputRef}
								type="file"
								accept="image/png,image/jpeg,image/webp"
								className="hidden"
								onChange={handleLogoUpload}
							/>
						</div>
						{draft.logoUrl ? (
							<div className="mt-3">
								<div className="mb-2 flex justify-between text-[11px] text-[#7A7469]">
									<span>Logo 大小</span>
									<span>{Math.round(draft.logoScale * 100)}%</span>
								</div>
								<Slider
									min={0.1}
									max={0.5}
									step={0.01}
									value={[draft.logoScale]}
									onValueChange={([logoScale]) => updateDraft({logoScale})}
								/>
							</div>
						) : null}
					</div>

					<div className="border-t border-[#EEEAE2] pt-3">
						<div className="flex items-center justify-between gap-3">
							<div>
								<div className="text-xs font-medium text-[#4F4B45]">封面底图调暗</div>
								<div className="mt-0.5 text-[11px] text-[#8A8175]">整体压暗封面图片，突出 Logo 与文字</div>
							</div>
							<Switch
								checked={draft.dimEnabled}
								onCheckedChange={(dimEnabled) => updateDraft({dimEnabled})}
								aria-label="调暗封面底图"
							/>
						</div>
						{draft.dimEnabled ? (
							<div className="mt-3">
								<div className="mb-2 flex justify-between text-[11px] text-[#7A7469]">
									<span>调暗强度</span>
									<span>{Math.round(draft.dimStrength * 100)}%</span>
								</div>
								<Slider
									min={0.1}
									max={0.8}
									step={0.01}
									value={[draft.dimStrength]}
									onValueChange={([dimStrength]) => updateDraft({dimStrength})}
								/>
							</div>
						) : null}
					</div>
				</div>
			</div>

			<div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E8E6DC] bg-[#FBFAF7] px-4 py-3">
				<div
					className={`min-h-5 text-xs ${error ? 'text-[#A5482D]' : 'text-[#56715B]'}`}
					role="status"
				>
					{error || successMessage}
				</div>
				<div className="flex flex-wrap items-center gap-2">
					<button
						type="button"
						onClick={handleClear}
						disabled={activeAction !== null || (!draft.sourceUrl && !savedCover)}
						className="inline-flex h-9 items-center gap-1.5 rounded-md px-3 text-xs text-[#6E675D] hover:bg-[#F1EDE5] disabled:opacity-40"
					>
						<RotateCcw className="h-3.5 w-3.5" />
						清空当前
					</button>
					<button
						type="button"
						onClick={handleCopy}
						disabled={!draft.sourceUrl || activeAction !== null}
						className="inline-flex h-9 items-center gap-1.5 rounded-md border border-[#D8D2C4] bg-white px-3 text-xs font-medium text-[#4F4B45] hover:bg-[#F3F0E9] disabled:opacity-40"
					>
						<Copy className="h-3.5 w-3.5" />
						{activeAction === 'copy' ? '正在复制…' : '复制当前'}
					</button>
					<button
						type="button"
						onClick={handleDownload}
						disabled={draftCoverCount === 0 || activeAction !== null}
						className="inline-flex h-9 items-center gap-1.5 rounded-md border border-[#D8D2C4] bg-white px-3 text-xs font-medium text-[#4F4B45] hover:bg-[#F3F0E9] disabled:opacity-40"
					>
						<Download className="h-3.5 w-3.5" />
						{activeAction === 'download'
							? '正在生成…'
							: `下载成品${draftCoverCount ? `（${draftCoverCount}）` : ''}`}
					</button>
					<button
						type="button"
						onClick={handleCommit}
						disabled={!draft.sourceUrl || activeAction !== null}
						className="inline-flex h-9 items-center gap-1.5 rounded-md bg-[#CC785C] px-3.5 text-xs font-medium text-white hover:bg-[#B9654C] disabled:bg-[#D8D2C4]"
					>
						<Check className="h-3.5 w-3.5" />
						{activeAction === 'save' ? '正在保存…' : `保存${format.label}`}
					</button>
				</div>
			</div>
		</section>
	);
};
