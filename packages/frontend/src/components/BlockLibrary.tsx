import React, {useLayoutEffect, useMemo, useRef, useState} from 'react';
import {ArrowDownToLine, Check, Code2, Copy, Eye, Search, X} from 'lucide-react';
import {blockToolbar, contentBlockCSS, renderContentBlock, type ContentBlock} from '@lovpen/shared';
import {mountPlatformBlocks} from '../services/platformMedia';
import {Dialog, DialogContent, DialogDescription, DialogTitle} from './ui/dialog';
import {availableSources, blockCatalog, makeSample} from './blockCatalog';
import './BlockLibrary.css';

type LibraryProps = {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	onInsert: (markdown: string) => void;
	assets: Map<string, string>;
};

function ComponentDemo({block, platform}: {block: ContentBlock; platform: React.MutableRefObject<string>}) {
	const root = useRef<HTMLDivElement>(null);
	const markup = useMemo(() => ({__html: blockToolbar + renderContentBlock(block)}), [block]);
	useLayoutEffect(() => {
		const host = root.current!;
		for (const tab of host.querySelectorAll<HTMLButtonElement>('[data-platform]')) {
			tab.setAttribute('aria-pressed', String(tab.dataset.platform === platform.current));
		}
		return mountPlatformBlocks(host);
	}, [markup, platform]);
	return <div ref={root} className="lp-library-demo" dangerouslySetInnerHTML={markup}
		onClick={e => {
			const tab = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-platform]');
			if (tab?.dataset.platform) platform.current = tab.dataset.platform;
		}}/>;
}

function MarkdownSample({value}: {value: string}) {
	const [status, setStatus] = useState('复制代码');
	const source = useRef<HTMLTextAreaElement>(null);
	const copy = async () => {
		try {
			await navigator.clipboard.writeText(value);
			setStatus('已复制');
		} catch {
			source.current?.select();
			setStatus('已选中，请手动复制');
		}
	};
	return <div className="lp-library-source">
		<div><span>Markdown</span><button type="button" onClick={copy}>
			{status === '已复制' ? <Check size={15}/> : <Copy size={15}/>} {status}
		</button></div>
		<textarea ref={source} aria-label="组件代码" readOnly value={value} spellCheck={false}/>
	</div>;
}

function Catalog({assets, onInsert}: Pick<LibraryProps, 'assets' | 'onInsert'>) {
	const [query, setQuery] = useState('');
	const [selected, setSelected] = useState(blockCatalog[0]);
	const [code, setCode] = useState(false);
	const [sources, setSources] = useState<Record<string, string[]>>({});
	const platform = useRef('web');
	const matches = blockCatalog.filter(item => [item.name, item.kind, item.kind === 'media-clip' ? '音频 视频' : '', item.description]
		.join(' ').toLowerCase().includes(query.trim().toLowerCase()));
	const item = matches.includes(selected) ? selected : matches[0];
	const current = sources[item?.name];
	const choices = useMemo(() => item ? availableSources(item.kind, [...assets.keys()]) : [], [item, assets]);
	const sample = useMemo(() => item && makeSample(item,
		(current || []).map(src => choices.includes(src) ? src : ''), assets), [item, current, choices, assets]);
	return <>
		<aside className="lp-library-rail">
			<label className="lp-library-search">
				<Search size={16}/>
				<input aria-label="搜索组件" value={query} onChange={e => setQuery(e.target.value)} placeholder="搜索组件"/>
				{query && <button type="button" aria-label="清空搜索" onClick={()=>setQuery('')}><X size={15}/></button>}
			</label>
			<nav aria-label="内容组件">
				{matches.map((entry, index) => {
					const Icon = entry.icon;
					return <React.Fragment key={entry.name}>
						{entry.group !== matches[index-1]?.group && <div className="lp-library-group">{entry.group}</div>}
						<button type="button" aria-pressed={entry === item} onClick={()=>setSelected(entry)}>
							<Icon size={18} strokeWidth={1.7}/>{entry.name}
						</button>
					</React.Fragment>;
				})}
			</nav>
		</aside>
		{item ? <div className="lp-library-body">
			<div className="lp-library-detail" key={item.name}>
				<header>
					<h2>{item.name}</h2>
					<button type="button" className="lp-library-switch" onClick={() => setCode(!code)}>
						{code ? <><Eye size={16}/>查看效果</> : <><Code2 size={16}/>查看代码</>}
					</button>
					<p>{item.description}</p>
				</header>
				{code ? <MarkdownSample key={sample.snippet} value={sample.snippet}/> :
					<ComponentDemo block={sample.block} platform={platform}/>}
			</div>
			{choices.length > 0 && <div className="lp-library-assets">
				{Array.from({length:item.kind === 'media-clip' ? 1 : 2}, (_,index) =>
					<label key={index}>素材 {index+1}
						<select value={choices.includes(current?.[index]) ? current[index] : ''} onChange={event=>{
							const next = [...(current || [])];
							next[index] = event.target.value;
							setSources({...sources, [item.name]: next});
						}}>
							<option value="">内置示例</option>
							{choices.map(src => <option key={src} value={src}>{src}</option>)}
						</select>
					</label>)}
			</div>}
			<footer>
				<span>{item.kind === 'prompt' ? '用【】标记可填写的变量' : '插入后可在正文中修改标题和素材路径'}</span>
				<button type="button" className="lp-library-insert" onClick={() => onInsert(sample.snippet)}>
					<ArrowDownToLine size={16}/>插入文档
				</button>
			</footer>
		</div> : <div className="lp-library-empty">
			<p>没有找到匹配的组件</p>
			<button type="button" onClick={() => setQuery('')}>查看全部组件</button>
		</div>}
	</>;
}

export function BlockLibrary({open, onOpenChange, assets, onInsert}: LibraryProps) {
	const inserting = useRef(false);
	return <Dialog open={open} onOpenChange={onOpenChange}>
		<DialogContent className="lp-library" onCloseAutoFocus={event => {
			if (inserting.current) event.preventDefault();
			inserting.current = false;
		}} onOpenAutoFocus={event => {
			if (window.matchMedia('(max-width: 700px)').matches) {
				event.preventDefault();
				(event.currentTarget as HTMLElement).focus();
			}
		}}>
			<style>{contentBlockCSS}</style>
			<DialogTitle className="lp-library-title">组件库</DialogTitle>
			<DialogDescription className="sr-only">搜索组件，切换平台预览效果，查看代码或插入当前文档。</DialogDescription>
			<Catalog assets={assets} onInsert={snippet => {
				inserting.current = true;
				onInsert(snippet);
				onOpenChange(false);
			}}/>
		</DialogContent>
	</Dialog>;
}
