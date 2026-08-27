import React, {useState} from 'react';
import {Button} from './button';
import {Select, SelectContent, SelectItem, SelectTrigger, SelectValue} from './select';

export interface CopyOption {
	id: string;
	name: string;
	description: string;
	icon: string;
}

const EXPORT_OPTION_IDS = new Set(['pdf', 'arxiv']);

interface CopySplitButtonProps {
	onCopy: (option: CopyOption) => void;
	children: React.ReactElement<CopySplitButtonOptionProps>[];
	currentOption?: CopyOption;
	className?: string;
	iconOnly?: boolean;
}

export interface CopySplitButtonOptionProps {
	option: CopyOption;
	isSelected?: boolean;
	onPointerUp?: React.PointerEventHandler<HTMLDivElement>;
	'data-insp-path'?: string;
}

export const CopySplitButtonOption: React.FC<CopySplitButtonOptionProps> = ({
	option,
	isSelected = false,
	onPointerUp,
	'data-insp-path': inspectorPath,
}) => (
	<SelectItem value={option.id} onPointerUp={onPointerUp} data-insp-path={inspectorPath}>
		<div className="pointer-events-none flex items-start gap-3 py-1">
			<span className="text-lg flex-shrink-0">{option.icon}</span>
			<div className="flex-1 min-w-0">
				<div className="flex items-center gap-2 mb-1">
					<span className="font-medium text-gray-900 text-sm">{option.name}</span>
					{isSelected && (
						<span className="inline-block w-2 h-2 bg-[#D97757] rounded-full flex-shrink-0"></span>
					)}
				</div>
				<div className="text-xs text-gray-500 leading-relaxed">
					{option.description}
				</div>
			</div>
		</div>
	</SelectItem>
);

export const CopySplitButton: React.FC<CopySplitButtonProps> = ({
	onCopy,
	children,
	currentOption,
	className = '',
	iconOnly = false
}) => {
	const options = children.map(child => child.props.option);
	const [selectedOption, setSelectedOption] = useState<CopyOption>(currentOption || options[0]);

	const handleMainClick = () => {
		console.log('🎯 [CopySplitButton] Main button clicked, selectedOption:', selectedOption);
		onCopy(selectedOption);
	};

	const isExportOption = EXPORT_OPTION_IDS.has(selectedOption.id);

	const handleValueChange = (value: string) => {
		console.log('🎯 [CopySplitButton] Dropdown value changed to:', value);
		const option = options.find(o => o.id === value);
		console.log('🎯 [CopySplitButton] Found option:', option);
		if (option) {
			setSelectedOption(option);
			onCopy(option);
		}
	};

	const handleOptionPointerUp = (event: React.PointerEvent<HTMLDivElement>) => {
		// Radix selects on pointerup before Lovinsp can consume the following click.
		if (event.altKey && event.shiftKey) event.preventDefault();
	};

	return (
		<div className={`flex ${className}`}>
			{/* 主复制按钮 */}
			<Button
				onClick={handleMainClick}
				size="sm"
				className={`${iconOnly ? 'w-8 px-0' : ''} rounded-r-none border-r-0 bg-white/60 backdrop-blur-sm border border-[#E8E6DC]/50 text-[#87867F]/70 transition-all hover:bg-[#D97757] hover:text-white hover:scale-105 hover:shadow-md hover:border-[#D97757] focus:outline-none focus:ring-2 focus:ring-[#D97757]/50 focus:ring-offset-2`}
				title={isExportOption ? `导出为${selectedOption.name}` : `复制到${selectedOption.name}`}
			>
				<span className={iconOnly ? '' : 'mr-1.5'}>{selectedOption.icon}</span>
				{iconOnly ? (
					<span className="sr-only">{isExportOption ? `导出为${selectedOption.name}` : `复制到${selectedOption.name}`}</span>
				) : (
					isExportOption ? '导出' : '复制'
				)}
			</Button>

			{/* Select 下拉菜单 */}
			<Select value="" onValueChange={handleValueChange}>
				<SelectTrigger
					size="sm"
					title="选择复制格式"
					aria-label="选择复制格式"
					className="w-8 rounded-l-none px-1 border-l-0 bg-white/60 backdrop-blur-sm border border-[#E8E6DC]/50 text-[#87867F]/70 hover:bg-[#D97757] hover:text-white hover:border-[#D97757]"
				>
					<SelectValue/>
				</SelectTrigger>
				<SelectContent align="end" className="w-72">
					{children.map(child => React.cloneElement(child, {
						key: child.props.option.id,
						isSelected: selectedOption.id === child.props.option.id,
						onPointerUp: handleOptionPointerUp,
					}))}
				</SelectContent>
			</Select>
		</div>
	);
};
