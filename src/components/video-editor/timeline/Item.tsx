import type { Span } from "dnd-timeline";
import { useItem } from "dnd-timeline";
import {
	AlertTriangle,
	Blend,
	Captions,
	Gauge,
	Layers,
	MessageSquare,
	MousePointer2,
	Music,
	Scissors,
	ZoomIn,
} from "lucide-react";
import type { CSSProperties } from "react";

interface ItemProps {
	id: string;
	span: Span;
	rowId: string;
	children: React.ReactNode;
	isSelected?: boolean;
	isOverlapping?: boolean;
	onSelect?: () => void;
	zoomDepth?: number;
	zoomCustomScale?: number;
	speedValue?: number;
	isAutoFocus?: boolean;
	colorMark?: string | null;
	variant?:
		| "zoom"
		| "trim"
		| "annotation"
		| "speed"
		| "blur"
		| "subtitle"
		| "video-layer"
		| "audio"
		| "gap";
	easeInMs?: number;
	easeOutMs?: number;
	holdStartMs?: number;
	holdEndMs?: number;
	onContextMenu?: (e: React.MouseEvent) => void;
}

function getContrastTextColor(hexColor: string): string {
	const hex = hexColor.replace("#", "");
	if (hex.length === 6) {
		const r = parseInt(hex.substring(0, 2), 16);
		const g = parseInt(hex.substring(2, 4), 16);
		const b = parseInt(hex.substring(4, 6), 16);
		const yiq = (r * 299 + g * 587 + b * 114) / 1000;
		return yiq >= 160 ? "#09090b" : "#ffffff";
	}
	return "#ffffff";
}

// Map zoom depth to multiplier labels
const ZOOM_LABELS: Record<number, string> = {
	1: "1.25×",
	2: "1.5×",
	3: "1.8×",
	4: "2.2×",
	5: "3.5×",
	6: "5×",
};

function formatMs(ms: number): string {
	const totalSeconds = Math.round(ms / 100) / 10;
	const minutes = Math.floor(totalSeconds / 60);
	const seconds = totalSeconds % 60;
	if (minutes > 0) {
		return `${minutes}:${seconds.toFixed(1).padStart(4, "0")}`;
	}
	return `${seconds.toFixed(1)}s`;
}

export default function Item({
	id,
	span,
	rowId,
	isSelected = false,
	isOverlapping = false,
	onSelect,
	onContextMenu,
	zoomDepth = 1,
	zoomCustomScale,
	speedValue: _speedValue,
	isAutoFocus = false,
	colorMark,
	variant = "zoom",
	easeInMs: _easeInMs = 1000,
	easeOutMs: _easeOutMs = 1000,
	holdStartMs,
	holdEndMs,
	children,
}: ItemProps) {
	const { setNodeRef, attributes, listeners, itemStyle, itemContentStyle } = useItem({
		id,
		span,
		data: { rowId },
	});

	const Icon = {
		zoom: ZoomIn,
		trim: Scissors,
		annotation: MessageSquare,
		speed: Gauge,
		blur: Blend,
		subtitle: Captions,
		"video-layer": Layers,
		audio: Music,
		gap: AlertTriangle,
	}[variant];
	const time = formatMs(span.start) + " – " + formatMs(span.end);
	const zoomLabel =
		zoomCustomScale != null
			? zoomCustomScale.toFixed(2) + "×"
			: ZOOM_LABELS[zoomDepth] || zoomDepth + "×";
	const label = variant === "zoom" ? zoomLabel : children;
	const duration = Math.max(1, span.end - span.start);
	const hasRamp = variant === "zoom" && holdStartMs != null && holdEndMs != null;
	const rampStyle = hasRamp
		? {
				left: Math.max(0, ((holdStartMs - span.start) / duration) * 100) + "%",
				right: Math.max(0, ((span.end - holdEndMs) / duration) * 100) + "%",
			}
		: undefined;
	const marked = colorMark && variant !== "gap";
	const detail = [
		typeof label === "string" ? label : variant,
		time,
		hasRamp && "Ease in " + formatMs(Math.max(0, holdStartMs - span.start)),
		hasRamp && "Hold " + formatMs(holdStartMs) + " – " + formatMs(holdEndMs),
		hasRamp && "Ease out " + formatMs(Math.max(0, span.end - holdEndMs)),
		isAutoFocus && "Cursor follow",
		isOverlapping && "Overlapping clips",
	]
		.filter(Boolean)
		.join(" · ");

	return (
		<div
			ref={setNodeRef}
			style={{ ...itemStyle, minWidth: 3 }}
			{...listeners}
			{...attributes}
			aria-label={detail}
			onPointerDownCapture={() => onSelect?.()}
			className="group timeline-item"
		>
			<div style={itemContentStyle} className="timeline-item-content">
				<div
					className="timeline-clip"
					data-kind={variant}
					data-selected={isSelected}
					data-overlap={isOverlapping}
					title={detail}
					style={
						marked
							? ({
									"--clip-bg": colorMark,
									"--clip-ink": getContrastTextColor(colorMark),
								} as CSSProperties)
							: undefined
					}
					onClick={(event) => {
						event.stopPropagation();
						onSelect?.();
					}}
					onContextMenu={(event) => {
						event.preventDefault();
						event.stopPropagation();
						onContextMenu?.(event);
					}}
				>
					{hasRamp && <div className="clip-hold" style={rampStyle} />}
					<div className="clip-caption">
						<Icon size={14} />
						<span>{label}</span>
						{isAutoFocus && <MousePointer2 size={12} aria-label="Cursor follow" />}
						<small>{time}</small>
					</div>
					{isOverlapping && (
						<span className="clip-conflict" title="Overlapping clips">
							<AlertTriangle size={12} />
							Overlap
						</span>
					)}
					<div className="clip-edge" title="Trim start" />
					<div className="clip-edge" title="Trim end" />
				</div>
			</div>
		</div>
	);
}
