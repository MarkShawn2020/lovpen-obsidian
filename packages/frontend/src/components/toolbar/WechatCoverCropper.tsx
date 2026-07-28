import React, {useCallback, useEffect, useRef, useState} from 'react';
import wechatCoverCropperAppHtml from '../../apps/wechat-cover-cropper.html?raw';

const MIN_FRAME_HEIGHT = 720;

export const WechatCoverCropper: React.FC = () => {
	const resizeObserverRef = useRef<ResizeObserver | null>(null);
	const [frameHeight, setFrameHeight] = useState(MIN_FRAME_HEIGHT);

	const handleFrameLoad = useCallback((event: React.SyntheticEvent<HTMLIFrameElement>) => {
		const frameDocument = event.currentTarget.contentDocument;
		if (!frameDocument) return;

		const updateFrameHeight = () => {
			const contentHeight = Math.ceil(frameDocument.documentElement.scrollHeight);
			setFrameHeight(Math.max(MIN_FRAME_HEIGHT, contentHeight));
		};

		resizeObserverRef.current?.disconnect();
		const resizeObserver = new ResizeObserver(updateFrameHeight);
		resizeObserver.observe(frameDocument.documentElement);
		resizeObserverRef.current = resizeObserver;
		updateFrameHeight();
	}, []);

	useEffect(() => () => {
		resizeObserverRef.current?.disconnect();
	}, []);

	return (
		<div className="overflow-hidden rounded-xl border border-[#E8E6DC] bg-[#F3F0EA] shadow-sm">
			<iframe
				title="公众号封面裁切器"
				sandbox="allow-scripts allow-forms allow-modals allow-downloads allow-same-origin"
				allow="clipboard-write"
				srcDoc={wechatCoverCropperAppHtml}
				className="block w-full border-0 bg-[#F3F0EA]"
				style={{height: frameHeight}}
				onLoad={handleFrameLoad}
			/>
		</div>
	);
};
