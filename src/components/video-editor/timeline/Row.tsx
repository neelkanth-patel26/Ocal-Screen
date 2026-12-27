import type { RowDefinition } from "dnd-timeline";
import { useRow, useTimelineContext } from "dnd-timeline";
import { Eye, EyeOff, Lock, Plus, Unlock, Volume2, VolumeX } from "lucide-react";

interface RowProps extends RowDefinition {
	children: React.ReactNode;
	hint?: string;
	isEmpty?: boolean;
	background?: React.ReactNode;
	label?: string;
	icon?: React.ReactNode;
	shortcutKey?: string;
	onAddClick?: () => void;
	isVisible?: boolean;
	onToggleVisible?: () => void;
	isLocked?: boolean;
	onToggleLock?: () => void;
	isMuted?: boolean;
	onToggleMute?: () => void;
}

export default function Row({
	id,
	children,
	background,
	label,
	icon,
	hint,
	shortcutKey,
	onAddClick,
	isVisible = true,
	onToggleVisible,
	isLocked = false,
	onToggleLock,
	isMuted = false,
	onToggleMute,
}: RowProps) {
	const { setNodeRef, rowStyle } = useRow({ id });
	const { sidebarWidth } = useTimelineContext();

	const width = label ? sidebarWidth : 0;
	return (
		<div className="timeline-track" data-hidden={!isVisible} data-locked={isLocked}>
			{background}
			{label && (
				<div
					className="track-header"
					style={{ width }}
					data-track-header
					title={hint || label}
					onClick={(event) => event.stopPropagation()}
				>
					<div className="track-name" title={label}>
						{icon}
						{onAddClick ? (
							<button type="button" onClick={onAddClick} title={hint}>
								{label}
							</button>
						) : (
							<span>{label}</span>
						)}
					</div>
					<div className="track-actions">
						{onToggleVisible && (
							<button
								type="button"
								aria-pressed={!isVisible}
								title={isVisible ? "Hide track" : "Show track"}
								onClick={onToggleVisible}
							>
								{isVisible ? <Eye /> : <EyeOff />}
							</button>
						)}
						{onToggleLock && (
							<button
								type="button"
								aria-pressed={isLocked}
								title={isLocked ? "Unlock track" : "Lock track"}
								onClick={onToggleLock}
							>
								{isLocked ? <Lock /> : <Unlock />}
							</button>
						)}
						{onToggleMute && (
							<button
								type="button"
								aria-pressed={isMuted}
								title={isMuted ? "Unmute track" : "Mute track"}
								onClick={onToggleMute}
							>
								{isMuted ? <VolumeX /> : <Volume2 />}
							</button>
						)}
						{onAddClick && (
							<button
								type="button"
								title={"Add item to " + label + (shortcutKey ? " (" + shortcutKey + ")" : "")}
								onClick={onAddClick}
							>
								<Plus />
							</button>
						)}
					</div>
				</div>
			)}
			<div
				ref={setNodeRef}
				className="track-lane"
				{...(isLocked ? { inert: "" } : {})}
				style={{ ...rowStyle, marginLeft: width, width: "calc(100% - " + width + "px)" }}
			>
				{children}
			</div>
		</div>
	);
}
