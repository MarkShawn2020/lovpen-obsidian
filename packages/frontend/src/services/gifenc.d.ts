declare module 'gifenc' {
	export function GIFEncoder(): {
		writeFrame(indices: Uint8Array, width: number, height: number, options: {
			palette: number[][]; delay: number; repeat: number
		}): void;
		finish(): void;
		bytes(): Uint8Array<ArrayBuffer>;
	};
	export function quantize(pixels: Uint8ClampedArray, colors: number, options: {format: string}): number[][];
	export function applyPalette(pixels: Uint8ClampedArray, palette: number[][], format: string): Uint8Array;
}
