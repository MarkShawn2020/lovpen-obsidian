import React, {useEffect, useState} from "react";
import {CoverDesigner} from "./CoverDesigner";
import {LogsPanel} from "./LogsPanel";
import {PlaygroundPanel} from "./PlaygroundPanel";
import {ArticleInfo, ArticleInfoData} from "./ArticleInfo";
import {Tabs, TabsContent, TabsList, TabsTrigger} from "../ui/tabs";
import {ConfigComponent} from "./PluginConfigComponent";
import {PersonalInfoSettings} from "../settings/PersonalInfoSettings";
import {AISettings} from "../settings/AISettings";
import {PersonalInfo, UnifiedPluginData, ViteReactSettings, CloudStorageSettings, defaultCloudStorageSettings, UploadedImage} from "../../types";
import {CoverData} from "@/components/toolbar/CoverData";
import {logger} from "../../../../shared/src/logger";
import {Plug, Zap, Cloud, Eye, EyeOff, AlertCircle, ChevronDown, CheckCircle2, XCircle, Loader2, Trash2, Copy, ExternalLink, ImagePlus} from "lucide-react";
import {
	getUploadedImages,
	saveUploadedImages,
	uploadToQiniu as qiniuUpload,
	isCloudConfigComplete,
} from "../../services/qiniuUpload";

const gradientStyle = (from: string, to: string) => ({
	backgroundImage: `linear-gradient(135deg, ${from}, ${to})`,
	backgroundColor: from,
});

// 七牛云区域配置
const QINIU_REGIONS: Array<{
	value: CloudStorageSettings['qiniu']['region'];
	label: string;
	description: string;
}> = [
	{value: 'z0', label: '华东', description: 'East China (z0)'},
	{value: 'z1', label: '华北', description: 'North China (z1)'},
	{value: 'z2', label: '华南', description: 'South China (z2)'},
	{value: 'na0', label: '北美', description: 'North America (na0)'},
	{value: 'as0', label: '东南亚', description: 'Southeast Asia (as0)'},
];

// 云存储设置组件
const CloudStorageSettingsSection: React.FC<{
	cloudSettings: CloudStorageSettings;
	onSettingsChange: (settings: CloudStorageSettings) => void;
}> = ({cloudSettings, onSettingsChange}) => {
	const [showSecretKey, setShowSecretKey] = useState(false);
	const [expanded, setExpanded] = useState(cloudSettings.enabled);
	const [testStatus, setTestStatus] = useState<'idle' | 'testing' | 'success' | 'error'>('idle');
	const [testMessage, setTestMessage] = useState('');

	const updateQiniuField = (field: keyof CloudStorageSettings['qiniu'], value: string) => {
		onSettingsChange({
			...cloudSettings,
			qiniu: {...cloudSettings.qiniu, [field]: value}
		});
	};

	const isConfigComplete = cloudSettings.qiniu.accessKey &&
		cloudSettings.qiniu.secretKey &&
		cloudSettings.qiniu.bucket &&
		cloudSettings.qiniu.domain;

	// 测试配置
	const testConnection = async () => {
		if (!isConfigComplete) {
			setTestStatus('error');
			setTestMessage('请先填写所有配置项');
			return;
		}

		setTestStatus('testing');
		setTestMessage('正在测试域名连通性...');

		try {
			// 规范化域名
			let domain = cloudSettings.qiniu.domain.trim();
			if (!domain.startsWith('http://') && !domain.startsWith('https://')) {
				domain = 'https://' + domain;
			}
			domain = domain.replace(/\/$/, '');

			// 使用 Obsidian 的 requestUrl API（如果可用）或 fetch
			const requestUrl = window.lovpenReactAPI?.requestUrl;

			if (requestUrl) {
				// Obsidian 环境 - 使用 GET 请求测试
				try {
					const response = await requestUrl({url: domain, method: 'GET'});
					// 任何 HTTP 响应都说明域名可访问（包括 404）
					setTestStatus('success');
					setTestMessage('域名连接正常');
				} catch (reqError: any) {
					// 检查是否是 HTTP 错误（有状态码说明域名可访问）
					if (reqError?.status) {
						setTestStatus('success');
						setTestMessage('域名连接正常');
					} else {
						throw reqError;
					}
				}
			} else {
				// Web 环境 - 简单检查
				setTestStatus('success');
				setTestMessage('配置已保存');
			}
		} catch (error) {
			setTestStatus('error');
			setTestMessage(`测试失败: ${error instanceof Error ? error.message : '未知错误'}`);
		}

		// 5秒后重置状态
		setTimeout(() => {
			setTestStatus('idle');
			setTestMessage('');
		}, 5000);
	};

	return (
		<div className="space-y-3">
			<p className="text-xs text-[#87867F] uppercase tracking-wide px-1">云存储</p>
			<div className="bg-white rounded-xl border border-[#E8E6DC] overflow-hidden">
				{/* 标题栏 - 点击展开/收起 */}
				<div
					className="flex items-center justify-between px-4 py-3 cursor-pointer hover:bg-[#F9F9F7] select-none"
					onClick={() => setExpanded(!expanded)}
				>
					<div className="flex items-center gap-3">
						<div
							className="w-7 h-7 rounded-md flex items-center justify-center"
							style={gradientStyle('#97B5D5', '#7095B5')}
						>
							<Cloud className="h-4 w-4" style={{ color: '#fff' }}/>
						</div>
						<div>
							<span className="text-[#181818] text-sm block">七牛云存储</span>
							<span className="text-[#87867F] text-xs">
								{cloudSettings.enabled && isConfigComplete ? '已启用' : cloudSettings.enabled ? '配置不完整' : '点击配置'}
							</span>
						</div>
					</div>
					<div className="flex items-center gap-2">
						<Switch
							checked={cloudSettings.enabled}
							onCheckedChange={(checked) => {
								onSettingsChange({
									...cloudSettings,
									enabled: checked,
									provider: checked ? 'qiniu' : 'local'
								});
								if (checked) setExpanded(true);
							}}
							onClick={(e) => e.stopPropagation()}
						/>
						<ChevronDown
							className={`h-4 w-4 text-[#87867F] transition-transform duration-200 ${expanded ? 'rotate-180' : ''}`}
						/>
					</div>
				</div>

				{/* 展开配置区域 */}
				{expanded && (
					<div className="border-t border-[#E8E6DC] p-4 space-y-4 bg-[#F9F9F7]/50">
						<div className="flex items-center justify-between gap-4 rounded-lg border border-[#E1DCCC] bg-white/70 p-3">
							<div className="min-w-0">
								<p className="text-xs font-medium text-[#181818]">自动上传文档素材</p>
								<p className="mt-0.5 text-[11px] leading-relaxed text-[#6E675D]">
									导入或粘贴 Markdown 后，在后台上传已找到的本地依赖
								</p>
							</div>
							<Switch
								checked={cloudSettings.autoUploadLocalAssets ?? false}
								disabled={!cloudSettings.enabled || !isConfigComplete}
								onCheckedChange={(checked) => onSettingsChange({
									...cloudSettings,
									autoUploadLocalAssets: checked
								})}
							/>
						</div>
						{/* 配置不完整警告 */}
						{cloudSettings.enabled && !isConfigComplete && (
							<div className="flex items-start gap-2 p-3 bg-amber-50 border border-amber-200 rounded-lg">
								<AlertCircle className="h-4 w-4 text-amber-600 mt-0.5 flex-shrink-0"/>
								<p className="text-xs text-amber-800">
									云存储已启用但配置不完整，请填写以下所有字段
								</p>
							</div>
						)}

						{/* 新手指引 */}
						<div className="rounded-lg border border-[#E1DCCC] bg-white/70 p-3 space-y-1.5">
							<p className="text-xs font-medium text-[#181818]">还没有七牛云账号？</p>
							<p className="text-[11px] leading-relaxed text-[#5F5C57]">
								七牛云提供 10GB 免费对象存储 + 每月 10GB 免费下载流量，足够个人写作使用。整个流程约 5 分钟：
							</p>
							<ol className="text-[11px] leading-relaxed text-[#5F5C57] list-decimal pl-4 space-y-0.5">
								<li>
									<a href="https://portal.qiniu.com/signup" target="_blank" rel="noopener noreferrer"
										className="text-[#D97757] hover:underline inline-flex items-center gap-0.5">
										注册账号<ExternalLink className="h-3 w-3"/>
									</a>
									并完成实名认证（必须，否则不能创建空间）
								</li>
								<li>
									<a href="https://portal.qiniu.com/kodo/bucket" target="_blank" rel="noopener noreferrer"
										className="text-[#D97757] hover:underline inline-flex items-center gap-0.5">
										新建存储空间<ExternalLink className="h-3 w-3"/>
									</a>
									（访问控制选「公开」，区域记下来）
								</li>
								<li>在该空间「域名管理」中绑定一个 CDN 加速域名（测试可用临时域名，30 天有效）</li>
								<li>
									<a href="https://portal.qiniu.com/developer/user/key" target="_blank" rel="noopener noreferrer"
										className="text-[#D97757] hover:underline inline-flex items-center gap-0.5">
										获取密钥对<ExternalLink className="h-3 w-3"/>
									</a>
									（AK / SK）填入下方
								</li>
							</ol>
						</div>

						{/* Access Key */}
						<div>
							<div className="flex items-center justify-between mb-1.5">
								<label className="block text-xs font-medium text-[#181818]">Access Key</label>
								<a href="https://portal.qiniu.com/developer/user/key" target="_blank" rel="noopener noreferrer"
									className="text-[10px] text-[#87867F] hover:text-[#D97757] inline-flex items-center gap-0.5">
									从控制台获取<ExternalLink className="h-3 w-3"/>
								</a>
							</div>
							<input
								type="text"
								value={cloudSettings.qiniu.accessKey}
								onChange={(e) => updateQiniuField('accessKey', e.target.value)}
								placeholder="个人中心 → 密钥管理 → AK"
								className="w-full px-3 py-2 bg-white border border-[#E8E6DC] rounded-lg text-sm text-[#181818] placeholder:text-[#87867F]/50 focus:outline-none focus:border-[#D97757] focus:ring-1 focus:ring-[#D97757]"
							/>
						</div>

						{/* Secret Key */}
						<div>
							<div className="flex items-center justify-between mb-1.5">
								<label className="block text-xs font-medium text-[#181818]">Secret Key</label>
								<a href="https://portal.qiniu.com/developer/user/key" target="_blank" rel="noopener noreferrer"
									className="text-[10px] text-[#87867F] hover:text-[#D97757] inline-flex items-center gap-0.5">
									从控制台获取<ExternalLink className="h-3 w-3"/>
								</a>
							</div>
							<div className="relative">
								<input
									type={showSecretKey ? 'text' : 'password'}
									value={cloudSettings.qiniu.secretKey}
									onChange={(e) => updateQiniuField('secretKey', e.target.value)}
									placeholder="同上密钥管理页 → SK（点击查看）"
									className="w-full px-3 py-2 pr-10 bg-white border border-[#E8E6DC] rounded-lg text-sm text-[#181818] placeholder:text-[#87867F]/50 focus:outline-none focus:border-[#D97757] focus:ring-1 focus:ring-[#D97757]"
								/>
								<button
									type="button"
									onClick={() => setShowSecretKey(!showSecretKey)}
									className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-[#87867F] hover:text-[#181818] transition-colors"
								>
									{showSecretKey ? <EyeOff className="h-4 w-4"/> : <Eye className="h-4 w-4"/>}
								</button>
							</div>
							<p className="mt-1 text-[10px] text-[#87867F]">Secret Key 仅存储在本地浏览器，不会上传到任何服务器</p>
						</div>

						{/* Bucket */}
						<div>
							<div className="flex items-center justify-between mb-1.5">
								<label className="block text-xs font-medium text-[#181818]">Bucket 名称</label>
								<a href="https://portal.qiniu.com/kodo/bucket" target="_blank" rel="noopener noreferrer"
									className="text-[10px] text-[#87867F] hover:text-[#D97757] inline-flex items-center gap-0.5">
									查看空间列表<ExternalLink className="h-3 w-3"/>
								</a>
							</div>
							<input
								type="text"
								value={cloudSettings.qiniu.bucket}
								onChange={(e) => updateQiniuField('bucket', e.target.value)}
								placeholder="对象存储 → 空间管理 → 空间名"
								className="w-full px-3 py-2 bg-white border border-[#E8E6DC] rounded-lg text-sm text-[#181818] placeholder:text-[#87867F]/50 focus:outline-none focus:border-[#D97757] focus:ring-1 focus:ring-[#D97757]"
							/>
							<p className="mt-1 text-[10px] text-[#87867F]">访问控制需选「公开」，否则图片链接无法在公众号 / 知乎中显示</p>
						</div>

						{/* Domain */}
						<div>
							<div className="flex items-center justify-between mb-1.5">
								<label className="block text-xs font-medium text-[#181818]">CDN 域名</label>
								<a href="https://portal.qiniu.com/kodo/bucket" target="_blank" rel="noopener noreferrer"
									className="text-[10px] text-[#87867F] hover:text-[#D97757] inline-flex items-center gap-0.5">
									去绑定域名<ExternalLink className="h-3 w-3"/>
								</a>
							</div>
							<input
								type="text"
								value={cloudSettings.qiniu.domain}
								onChange={(e) => updateQiniuField('domain', e.target.value)}
								placeholder="例: https://cdn.example.com"
								className="w-full px-3 py-2 bg-white border border-[#E8E6DC] rounded-lg text-sm text-[#181818] placeholder:text-[#87867F]/50 focus:outline-none focus:border-[#D97757] focus:ring-1 focus:ring-[#D97757]"
							/>
							<p className="mt-1 text-[10px] text-[#87867F]">进入对应 Bucket → 域名管理 → 复制「外链域名」，记得带 https://</p>
						</div>

						{/* Region */}
						<div>
							<label className="block text-xs font-medium text-[#181818] mb-1.5">存储区域</label>
							<select
								value={cloudSettings.qiniu.region}
								onChange={(e) => updateQiniuField('region', e.target.value)}
								className="w-full px-3 py-2 bg-white border border-[#E8E6DC] rounded-lg text-sm text-[#181818] focus:outline-none focus:border-[#D97757] focus:ring-1 focus:ring-[#D97757] cursor-pointer"
							>
								{QINIU_REGIONS.map((region) => (
									<option key={region.value} value={region.value}>
										{region.label} - {region.description}
									</option>
								))}
							</select>
							<p className="mt-1 text-[10px] text-[#87867F]">必须与你创建 Bucket 时选择的区域一致，否则上传会失败</p>
						</div>

						{/* 测试按钮 */}
						<div className="pt-2 border-t border-[#E8E6DC]">
							<button
								onClick={testConnection}
								disabled={testStatus === 'testing' || !isConfigComplete}
								className={`w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-sm font-medium transition-all ${
									testStatus === 'testing'
										? 'bg-[#E8E6DC] text-[#87867F] cursor-wait'
										: testStatus === 'success'
										? 'bg-green-50 text-green-700 border border-green-200'
										: testStatus === 'error'
										? 'bg-red-50 text-red-700 border border-red-200'
										: isConfigComplete
										? 'bg-[#D97757] text-white hover:bg-[#C96747]'
										: 'bg-[#E8E6DC] text-[#87867F] cursor-not-allowed'
								}`}
							>
								{testStatus === 'testing' ? (
									<>
										<Loader2 className="h-4 w-4 animate-spin"/>
										测试中...
									</>
								) : testStatus === 'success' ? (
									<>
										<CheckCircle2 className="h-4 w-4"/>
										{testMessage}
									</>
								) : testStatus === 'error' ? (
									<>
										<XCircle className="h-4 w-4"/>
										{testMessage}
									</>
								) : (
									<>
										<Cloud className="h-4 w-4"/>
										测试配置
									</>
								)}
							</button>
							{!isConfigComplete && testStatus === 'idle' && (
								<p className="mt-2 text-[10px] text-[#87867F] text-center">
									请填写所有必填项后测试
								</p>
							)}
						</div>
					</div>
				)}
			</div>
		</div>
	);
};

// 云存储面板组件（内容部分，不含标题）
const CloudStoragePanelContent: React.FC<{
	cloudSettings: CloudStorageSettings;
	onSettingsChange: (settings: CloudStorageSettings) => void;
}> = ({cloudSettings, onSettingsChange}) => {
	const [uploadedImages, setUploadedImages] = useState<UploadedImage[]>(() => getUploadedImages());
	const [uploading, setUploading] = useState(false);
	const [uploadProgress, setUploadProgress] = useState(0);
	const [dragOver, setDragOver] = useState(false);
	const fileInputRef = React.useRef<HTMLInputElement>(null);

	// 监听 storage 变化刷新列表
	useEffect(() => {
		const handleStorageChange = () => {
			setUploadedImages(getUploadedImages());
		};
		window.addEventListener('storage', handleStorageChange);
		window.addEventListener('lovpen-images-updated', handleStorageChange);
		return () => {
			window.removeEventListener('storage', handleStorageChange);
			window.removeEventListener('lovpen-images-updated', handleStorageChange);
		};
	}, []);

	const isConfigComplete = isCloudConfigComplete(cloudSettings);

	// 处理文件上传
	const handleUpload = async (files: FileList | File[]) => {
		if (!isConfigComplete) {
			alert('请先完成云存储配置');
			return;
		}

		const imageFiles = Array.from(files).filter(f => f.type.startsWith('image/'));
		if (imageFiles.length === 0) {
			alert('请选择图片文件');
			return;
		}

		setUploading(true);
		setUploadProgress(0);

		const newImages: UploadedImage[] = [];
		for (let i = 0; i < imageFiles.length; i++) {
			try {
				const image = await qiniuUpload(imageFiles[i], cloudSettings);
				newImages.push(image);
			} catch (error) {
				console.error('上传失败:', error);
			}
			setUploadProgress(Math.round(((i + 1) / imageFiles.length) * 100));
		}

		if (newImages.length > 0) {
			const updated = [...newImages, ...uploadedImages];
			setUploadedImages(updated);
			saveUploadedImages(updated);
		}

		setUploading(false);
		setUploadProgress(0);
	};

	// 删除图片记录
	const handleDelete = (id: string) => {
		const updated = uploadedImages.filter(img => img.id !== id);
		setUploadedImages(updated);
		saveUploadedImages(updated);
	};

	// 复制 URL
	const handleCopyUrl = async (url: string) => {
		await navigator.clipboard.writeText(url);
	};

	// 格式化文件大小
	const formatSize = (bytes: number): string => {
		if (bytes < 1024) return bytes + ' B';
		if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
		return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
	};

	// 格式化日期
	const formatDate = (dateStr: string): string => {
		const date = new Date(dateStr);
		return date.toLocaleDateString('zh-CN', {month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit'});
	};

	return (
		<>
			{/* 云存储配置 */}
			<CloudStorageSettingsSection
				cloudSettings={cloudSettings}
				onSettingsChange={onSettingsChange}
			/>

			{/* 上传区域 */}
			{isConfigComplete && (
				<div className="space-y-3">
					<p className="text-xs text-[#87867F] uppercase tracking-wide px-1">上传图片</p>
					<div
						className={`relative border-2 border-dashed rounded-xl p-6 transition-all cursor-pointer ${
							dragOver
								? 'border-[#D97757] bg-[#D97757]/5'
								: 'border-[#E8E6DC] hover:border-[#D97757]/50 bg-white'
						}`}
						onDragOver={(e) => {e.preventDefault(); setDragOver(true);}}
						onDragLeave={() => setDragOver(false)}
						onDrop={(e) => {
							e.preventDefault();
							setDragOver(false);
							handleUpload(e.dataTransfer.files);
						}}
						onClick={() => fileInputRef.current?.click()}
					>
						<input
							ref={fileInputRef}
							type="file"
							accept="image/*"
							multiple
							className="hidden"
							onChange={(e) => e.target.files && handleUpload(e.target.files)}
						/>
						<div className="flex flex-col items-center gap-2">
							{uploading ? (
								<>
									<Loader2 className="h-8 w-8 text-[#D97757] animate-spin"/>
									<p className="text-sm text-[#181818]">上传中 {uploadProgress}%</p>
								</>
							) : (
								<>
									<ImagePlus className="h-8 w-8 text-[#87867F]"/>
									<p className="text-sm text-[#181818]">点击或拖拽图片到这里</p>
									<p className="text-xs text-[#87867F]">支持 JPG、PNG、GIF 等格式</p>
								</>
							)}
						</div>
					</div>
				</div>
			)}

			{/* 已上传图片列表 */}
			{uploadedImages.length > 0 && (
				<div className="space-y-3">
					<div className="flex items-center justify-between px-1">
						<p className="text-xs text-[#87867F] uppercase tracking-wide">已上传 ({uploadedImages.length})</p>
						<button
							onClick={() => {
								if (confirm('确定清空所有上传记录吗？')) {
									setUploadedImages([]);
									saveUploadedImages([]);
								}
							}}
							className="text-xs text-[#87867F] hover:text-red-500 transition-colors"
						>
							清空
						</button>
					</div>
					<div className="bg-white rounded-xl border border-[#E8E6DC] overflow-hidden">
						<div className="divide-y divide-[#E8E6DC] max-h-[300px] overflow-y-auto">
							{uploadedImages.map((img) => (
								<div key={img.id} className="flex items-center gap-3 p-3 hover:bg-[#F9F9F7]">
									<img
										src={img.url}
										alt={img.name}
										className="w-12 h-12 object-cover rounded-lg flex-shrink-0"
									/>
									<div className="flex-1 min-w-0">
										<p className="text-sm text-[#181818] truncate">{img.name}</p>
										<p className="text-xs text-[#87867F]">
											{formatSize(img.size)} · {formatDate(img.uploadedAt)}
										</p>
									</div>
									<div className="flex items-center gap-1">
										<button
											onClick={() => handleCopyUrl(img.url)}
											className="p-1.5 rounded-md text-[#87867F] hover:bg-[#E8E6DC] hover:text-[#181818] transition-all"
											title="复制链接"
										>
											<Copy className="h-4 w-4"/>
										</button>
										<a
											href={img.url}
											target="_blank"
											rel="noopener noreferrer"
											className="p-1.5 rounded-md text-[#87867F] hover:bg-[#E8E6DC] hover:text-[#181818] transition-all"
											title="打开"
										>
											<ExternalLink className="h-4 w-4"/>
										</a>
										<button
											onClick={() => handleDelete(img.id)}
											className="p-1.5 rounded-md text-[#87867F] hover:bg-red-50 hover:text-red-500 transition-all"
											title="删除"
										>
											<Trash2 className="h-4 w-4"/>
										</button>
									</div>
								</div>
							))}
						</div>
					</div>
				</div>
			)}

			{/* 未配置提示 */}
			{!isConfigComplete && (
				<div className="flex items-start gap-2 p-3 bg-amber-50 border border-amber-200 rounded-lg">
					<AlertCircle className="h-4 w-4 text-amber-600 mt-0.5 flex-shrink-0"/>
					<p className="text-xs text-amber-800">
						请先启用并完成七牛云配置，然后即可上传图片
					</p>
				</div>
			)}
		</>
	);
};

import JSZip from 'jszip';
import {Checkbox} from "../ui/checkbox";
import {Switch} from "../ui/switch";
import {useSettings} from "../../hooks/useSettings";

// Unified section layout for all menu panels - DRY
const SectionLayout: React.FC<{
	title: string;
	children: React.ReactNode;
	withCard?: boolean;
}> = ({ title, children, withCard = true }) => (
	<div className="space-y-4">
		<h3 className="text-lg font-semibold text-[#181818]">{title}</h3>
		{withCard ? (
			<div className="bg-white rounded-xl border border-[#E8E6DC] p-4 shadow-sm">
				{children}
			</div>
		) : children}
	</div>
);

export type NavSection = 'preview' | 'article' | 'cover' | 'plugins' | 'playground' | 'logs' | 'cloud' | 'personal' | 'ai';
export const NAV_SECTIONS: NavSection[] = ['preview', 'article', 'cover', 'plugins', 'playground', 'logs', 'cloud', 'personal', 'ai'];
export const TOOLBAR_SECTION_STORAGE_KEY = 'lovpen-toolbar-section-v2';

interface ToolbarProps {
	settings: ViteReactSettings;
	plugins: UnifiedPluginData[];
	articleHTML: string;
	previewContent?: React.ReactNode;
	onRenderArticle: () => void;
	onSaveSettings: () => void;
	onPluginToggle?: (pluginName: string, enabled: boolean) => void;
	onPluginConfigChange?: (pluginName: string, key: string, value: string | boolean) => void;
	onArticleInfoChange?: (info: ArticleInfoData) => void;
	onPersonalInfoChange?: (info: PersonalInfo) => void;
	onSettingsChange?: (settings: Partial<ViteReactSettings>) => void;
	activeSection: NavSection;
	onSectionChange?: (section: NavSection) => void;
}

export const Toolbar: React.FC<ToolbarProps> = ({
													settings,
													plugins,
													articleHTML,
													previewContent,
													onRenderArticle,
													onSaveSettings,
													onPluginToggle,
													onPluginConfigChange,
													onArticleInfoChange,
													onPersonalInfoChange,
													onSettingsChange,
													activeSection,
													onSectionChange,
												}) => {

	// 使用 useSettings hook 获取设置更新方法
	const {settings: atomSettings, updateSettings, saveSettings} = useSettings(onSaveSettings, onPersonalInfoChange, onSettingsChange);

	const handleSectionChange = (section: NavSection) => {
		onSectionChange?.(section);
	};

	// 插件管理中的子tab状态
	const [pluginTab, setPluginTab] = useState<string>(() => {
		try {
			const saved = localStorage.getItem('lovpen-toolbar-plugin-tab');
			if (saved) return saved;
		} catch {}
		return plugins.some(p => p.type === 'rehype') ? 'rehype' : 'remark';
	});

	// 插件展开状态管理
	const [pluginExpandedSections, setPluginExpandedSections] = useState<string[]>(
		settings.expandedAccordionSections || []
	);



	// 同步插件展开状态
	useEffect(() => {
		setPluginExpandedSections(settings.expandedAccordionSections || []);
	}, [settings.expandedAccordionSections]);

	const remarkPlugins = plugins.filter(p => p.type === 'remark');
	const rehypePlugins = plugins.filter(p => p.type === 'rehype');

	const handleBatchToggle = (pluginType: 'remark' | 'rehype', enabled: boolean) => {
		(pluginType === 'remark' ? remarkPlugins : rehypePlugins)
			.forEach(plugin => onPluginToggle?.(plugin.name, enabled));
		onRenderArticle();
	};

	// 计算插件的全选状态
	const getPluginsCheckState = (plugins: UnifiedPluginData[]): boolean | 'indeterminate' => {
		const enabledCount = plugins.filter(p => p.enabled).length;
		if (enabledCount === 0) return false;
		if (enabledCount === plugins.length) return true;
		return 'indeterminate';
	};

	// 处理全选checkbox点击
	const handleSelectAllToggle = (pluginType: 'remark' | 'rehype') => {
		const plugins = pluginType === 'remark' ? remarkPlugins : rehypePlugins;
		const currentState = getPluginsCheckState(plugins);
		// 如果当前是全选或部分选中，则取消全选；如果是全不选，则全选
		const newState = currentState === false;
		handleBatchToggle(pluginType, newState);
	};

	// 处理插件展开/折叠
	const handlePluginToggle = (sectionId: string, isExpanded: boolean) => {
		let newSections: string[];
		if (isExpanded) {
			newSections = pluginExpandedSections.includes(sectionId)
				? pluginExpandedSections
				: [...pluginExpandedSections, sectionId];
		} else {
			newSections = pluginExpandedSections.filter(id => id !== sectionId);
		}

		// 更新本地状态
		setPluginExpandedSections(newSections);
		onSaveSettings();
	};

	// 获取图片数据的通用函数
	const getImageArrayBuffer = async (imageUrl: string): Promise<ArrayBuffer> => {
		if (imageUrl.startsWith('http://') || imageUrl.startsWith('https://')) {
			// HTTP/HTTPS URL - 使用Obsidian的requestUrl API
			if (!window.lovpenReactAPI || typeof window.lovpenReactAPI.requestUrl === 'undefined') {
				throw new Error('此功能仅在Obsidian环境中可用');
			}
			const requestUrl = window.lovpenReactAPI.requestUrl;
			const response = await requestUrl({url: imageUrl, method: 'GET'});
			return response.arrayBuffer;
		} else if (imageUrl.startsWith('blob:') || imageUrl.startsWith('data:')) {
			// Blob URL 或 Data URL - 使用fetch API
			const response = await fetch(imageUrl);
			if (!response.ok) {
				throw new Error(`Failed to fetch image: ${response.status}`);
			}
			return await response.arrayBuffer();
		} else {
			throw new Error(`不支持的URL协议: ${imageUrl}`);
		}
	};

	const triggerBrowserDownload = (blob: Blob, fileName: string) => {
		const url = URL.createObjectURL(blob);
		const link = document.createElement('a');
		link.href = url;
		link.download = fileName;
		link.style.display = 'none';
		document.body.appendChild(link);
		link.click();
		window.setTimeout(() => {
			link.remove();
			URL.revokeObjectURL(url);
		}, 0);
	};

	// 单张直接下载，多张打包下载
	const downloadWithBrowserDownload = async (covers: CoverData[]) => {
		const cover1 = covers.find(c => c.aspectRatio === '2.35:1' || c.aspectRatio === '2.25:1');
		const cover2 = covers.find(c => c.aspectRatio === '1:1');

		try {
			const preparedCovers: Array<{
				arrayBuffer: ArrayBuffer;
				fileName: string;
			}> = [];
			for (const [index, cover] of covers.entries()) {
				try {
					const arrayBuffer = await getImageArrayBuffer(cover.imageUrl);
					const aspectStr = cover.aspectRatio.replace(':', '-').replace('.', '_');
					const fileName = `lovpen-cover-${index + 1}-${aspectStr}.png`;
					preparedCovers.push({arrayBuffer, fileName});
				} catch (error) {
					console.error(`准备封面 ${index + 1} 失败:`, error);
				}
			}

			if (preparedCovers.length === 0) {
				alert('没有有效的封面可以下载');
				return;
			}

			if (preparedCovers.length === 1) {
				const [{arrayBuffer, fileName}] = preparedCovers;
				triggerBrowserDownload(new Blob([arrayBuffer], {type: 'image/png'}), fileName);
				return;
			}

			const zip = new JSZip();
			for (const preparedCover of preparedCovers) {
				zip.file(preparedCover.fileName, preparedCover.arrayBuffer);
			}

			if (cover1 && cover2) {
				try {
					const combinedBlob = await createCombinedCoverBlob(cover1, cover2);
					const arrayBuffer = await combinedBlob.arrayBuffer();
					const fileName = 'lovpen-cover-combined-3_35_1.jpg';
					zip.file(fileName, arrayBuffer);
				} catch (error) {
					console.error("准备拼接封面失败:", error);
				}
			}

			const zipBlob = await zip.generateAsync({type: 'blob'});
			triggerBrowserDownload(zipBlob, `lovpen-covers-${Date.now()}.zip`);
		} catch (error) {
			console.error('创建zip文件失败:', error);
			alert('下载失败，请重试');
		}
	};

	// 处理封面下载
	const handleDownloadCovers = async (covers: CoverData[]) => {
		logger.info("[Toolbar] 下载封面", {count: covers.length});
		// 直接使用简单的下载方式，避免复杂的弹窗和权限问题
		await downloadWithBrowserDownload(covers);
	};

	// 创建拼接封面Blob的通用函数
	const createCombinedCoverBlob = async (cover1: CoverData, cover2: CoverData): Promise<Blob> => {
		// 下载两张图片的数据
		const [arrayBuffer1, arrayBuffer2] = await Promise.all([
			getImageArrayBuffer(cover1.imageUrl),
			getImageArrayBuffer(cover2.imageUrl)
		]);

		// 创建blob URL
		const blob1 = new Blob([arrayBuffer1], {type: 'image/png'});
		const blob2 = new Blob([arrayBuffer2], {type: 'image/png'});
		const url1 = URL.createObjectURL(blob1);
		const url2 = URL.createObjectURL(blob2);

		const canvas = document.createElement('canvas');
		const ctx = canvas.getContext('2d');

		// 公众号首图与分享方图并排拼接
		const height = 700;
		const width = height * 3.35;
		canvas.width = width;
		canvas.height = height;

		// 加载图片
		const img1 = document.createElement('img');
		const img2 = document.createElement('img');

		const loadImage = (img: HTMLImageElement, url: string): Promise<void> => {
			return new Promise((resolve, reject) => {
				img.onload = () => resolve();
				img.onerror = reject;
				img.src = url;
			});
		};

		await Promise.all([
			loadImage(img1, url1),
			loadImage(img2, url2)
		]);

		// 绘制公众号首图 (2.35:1)
		const img1Width = height * 2.35;
		ctx?.drawImage(img1, 0, 0, img1Width, height);

		// 绘制第二张图 (1:1 比例)
		const img2Width = height;
		ctx?.drawImage(img2, img1Width, 0, img2Width, height);

		// 清理blob URL
		URL.revokeObjectURL(url1);
		URL.revokeObjectURL(url2);

		// 转换为blob
		return new Promise((resolve) => {
			canvas.toBlob((blob) => {
				resolve(blob!);
			}, 'image/jpeg', 0.95);
		});
	};

	try {
		return (
			<div
				id="lovpen-toolbar-container"
				className="h-full w-full bg-[#F9F9F7] relative"
				style={{
					minWidth: 0,
					width: '100%',
					maxWidth: '100%',
					overflow: 'hidden',
					boxSizing: 'border-box'
				}}>
				<div
					id="lovpen-toolbar-content"
					className={`${activeSection === 'preview' ? 'overflow-hidden' : 'overflow-y-auto'} h-full w-full bg-[#F9F9F7] relative min-w-0`}
					style={{
						flex: '1 1 0%'
					}}
				>
					{activeSection === 'preview' ? (
						<div className="h-full min-w-0">
							{previewContent}
						</div>
					) : (
					<div className="p-4 sm:p-5">
						{/* 文章信息 */}
						{activeSection === 'article' && (
							<SectionLayout title="文章信息">
								<ArticleInfo
									settings={atomSettings}
									onSaveSettings={onSaveSettings}
									onInfoChange={onArticleInfoChange || (() => {})}
									onRenderArticle={onRenderArticle}
									onSettingsChange={onSettingsChange}
									onOpenAISettings={() => handleSectionChange('ai')}
								/>
							</SectionLayout>
						)}

						{/* 封面设计 */}
						{activeSection === 'cover' && (
							<SectionLayout title="封面设计" withCard={false}>
								<CoverDesigner
									articleHTML={articleHTML}
									onDownloadCovers={handleDownloadCovers}
									onClose={() => {}}
									settings={atomSettings}
									onOpenAISettings={() => handleSectionChange('ai')}
								/>
							</SectionLayout>
						)}

						{/* 插件管理 */}
						{activeSection === 'plugins' && (
							<SectionLayout title="插件管理">
								{plugins.length > 0 ? (
									<Tabs value={pluginTab} onValueChange={(value) => {
										setPluginTab(value);
										try {
											localStorage.setItem('lovpen-toolbar-plugin-tab', value);
										} catch {}
									}}>
										<TabsList className="bg-muted rounded-xl p-0.5 mb-4 w-full sm:w-auto">
											{remarkPlugins.length > 0 && (
												<TabsTrigger value="remark"
													className="flex items-center gap-1 sm:gap-1.5 text-xs data-[state=active]:bg-card data-[state=active]:shadow-sm data-[state=active]:text-primary text-muted-foreground px-2 sm:px-3 py-1.5 rounded-lg flex-1 sm:flex-none">
													<Plug className="h-3.5 w-3.5 shrink-0"/>
													<span className="hidden sm:inline">Remark</span>
													<span className="bg-accent text-accent-foreground text-[10px] px-1.5 py-0.5 rounded-full">{remarkPlugins.length}</span>
												</TabsTrigger>
											)}
											{rehypePlugins.length > 0 && (
												<TabsTrigger value="rehype"
													className="flex items-center gap-1 sm:gap-1.5 text-xs data-[state=active]:bg-card data-[state=active]:shadow-sm data-[state=active]:text-primary text-muted-foreground px-2 sm:px-3 py-1.5 rounded-lg flex-1 sm:flex-none">
													<Zap className="h-3.5 w-3.5 shrink-0"/>
													<span className="hidden sm:inline">Rehype</span>
													<span className="bg-secondary text-secondary-foreground text-[10px] px-1.5 py-0.5 rounded-full">{rehypePlugins.length}</span>
												</TabsTrigger>
											)}
										</TabsList>

										{remarkPlugins.length > 0 && (
											<TabsContent value="remark" className="mt-0">
												<div className="space-y-3">
													<div className="flex items-center p-2.5 sm:p-3 bg-muted border border-border rounded-lg gap-2 sm:gap-2.5">
														<Checkbox
															checked={getPluginsCheckState(remarkPlugins)}
															onCheckedChange={() => handleSelectAllToggle('remark')}
															className="border-primary data-[state=checked]:bg-primary shrink-0"
														/>
														<div className="min-w-0">
															<h4 className="font-medium text-foreground text-sm truncate">全选 Remark</h4>
															<p className="text-xs text-muted-foreground truncate">Markdown 语法解析插件</p>
														</div>
													</div>
													<div className="space-y-1">
														{remarkPlugins.map(plugin =>
															<ConfigComponent key={plugin.name} item={plugin} type="plugin"
																expandedSections={pluginExpandedSections} onToggle={handlePluginToggle}
																onEnabledChange={(name, enabled) => onPluginToggle?.(name, enabled)}
																onConfigChange={async (name, key, value) => {
																	onPluginConfigChange && await onPluginConfigChange(name, key, value);
																	onRenderArticle();
																}}/>
														)}
													</div>
												</div>
											</TabsContent>
										)}

										{rehypePlugins.length > 0 && (
											<TabsContent value="rehype" className="mt-0">
												<div className="space-y-3">
													<div className="flex items-center p-2.5 sm:p-3 bg-muted border border-border rounded-lg gap-2 sm:gap-2.5">
														<Checkbox
															checked={getPluginsCheckState(rehypePlugins)}
															onCheckedChange={() => handleSelectAllToggle('rehype')}
															className="border-primary data-[state=checked]:bg-primary shrink-0"
														/>
														<div className="min-w-0">
															<h4 className="font-medium text-foreground text-sm truncate">全选 Rehype</h4>
															<p className="text-xs text-muted-foreground truncate">HTML 处理和转换插件</p>
														</div>
													</div>
													<div className="space-y-1">
														{rehypePlugins.map(plugin =>
															<ConfigComponent key={plugin.name} item={plugin} type="plugin"
																expandedSections={pluginExpandedSections} onToggle={handlePluginToggle}
																onEnabledChange={(name, enabled) => onPluginToggle?.(name, enabled)}
																onConfigChange={async (name, key, value) => {
																	onPluginConfigChange && await onPluginConfigChange(name, key, value);
																	onRenderArticle();
																}}/>
														)}
													</div>
												</div>
											</TabsContent>
										)}
									</Tabs>
								) : (
									<div className="text-center py-8">
										<Plug className="h-10 w-10 text-muted-foreground mx-auto mb-3"/>
										<h4 className="font-medium text-foreground mb-1">暂无插件</h4>
										<p className="text-sm text-muted-foreground">当前没有可用的 Markdown 处理插件</p>
									</div>
								)}
							</SectionLayout>
						)}

						{/* 个人信息 */}
						{activeSection === 'personal' && (
							<SectionLayout title="个人信息">
								<PersonalInfoSettings
									onClose={() => handleSectionChange('preview')}
									onPersonalInfoChange={onPersonalInfoChange}
									onSaveSettings={onSaveSettings}
								/>
							</SectionLayout>
						)}

						{/* AI 设置 */}
						{activeSection === 'ai' && (
							<SectionLayout title="AI 设置">
								<AISettings
									onClose={() => handleSectionChange('preview')}
									onSettingsChange={onSettingsChange}
									onSaveSettings={onSaveSettings}
								/>
							</SectionLayout>
						)}

						{/* 云存储 */}
						{activeSection === 'cloud' && (
							<SectionLayout title="云存储" withCard={false}>
								<CloudStoragePanelContent
									cloudSettings={atomSettings.cloudStorage ?? defaultCloudStorageSettings}
									onSettingsChange={(newCloudSettings) => {
										updateSettings({cloudStorage: newCloudSettings});
										saveSettings();
									}}
								/>
							</SectionLayout>
						)}

						{/* 实验室 Playground */}
						{activeSection === 'playground' && (
							<SectionLayout title="实验室">
								<PlaygroundPanel
									settings={atomSettings}
									onOpenAISettings={() => handleSectionChange('ai')}
								/>
							</SectionLayout>
						)}

						{/* AI 日志 */}
						{activeSection === 'logs' && (
							<SectionLayout title="AI 日志">
								<LogsPanel/>
							</SectionLayout>
						)}

					</div>
					)}
				</div>
			</div>
		);
	} catch (error) {
		logger.error("[Toolbar] 完整工具栏渲染错误:", error);
		return (
			<div className="h-full flex flex-col bg-[#F9F9F7] p-6">
				<div className="bg-white border border-[#E8E6DC] rounded-2xl p-6">
					<h3 className="text-lg font-semibold text-[#D97757] mb-2">完整工具栏渲染失败</h3>
					<p className="text-sm text-[#87867F]">错误信息: {error instanceof Error ? error.message : String(error)}</p>
				</div>
			</div>
		);
	}
};
