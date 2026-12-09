import { Check, Music, Play, Plus, Search, Square } from "lucide-react";

import { useEffect, useMemo, useRef, useState } from "react";

import { toast } from "sonner";

import { getPresetAudioUrl } from "@/lib/audio/presetMusicGenerator";

import { AudioInspectorTab } from "./AudioInspectorTab";

import { type AudioSettingsState } from "./FilmoraAudioInspector";

import type { AudioPreset } from "./FilmoraMediaLibrary";

export interface MusicCenterTabProps {
	audioTrackName?: string | null;

	settings?: AudioSettingsState;

	onSettingsChange?: (settings: AudioSettingsState) => void;

	onResetAudioSettings?: () => void;

	onSelectAudioPreset?: (preset: AudioPreset) => void;

	isLight: boolean;

	activeAccent: { hex: string; textHex: string };
}

export const AUDIO_PRESETS: AudioPreset[] = [
	{
		id: "sem-demora",

		title: "SEM DEMORA (Slowed)",

		name: "SEM DEMORA (Slowed)",

		duration: "00:05:31",

		durationSec: 331,

		genre: "Lofi / Ambient",

		color: "#10b981",
	},

	{
		id: "upbeat-vlog",

		title: "Upbeat Horizon",

		name: "Upbeat Horizon",

		duration: "00:02:45",

		durationSec: 165,

		genre: "Vlog / Pop",

		color: "#06b6d4",
	},

	{
		id: "chill-lofi",

		title: "Midnight Study Lofi",

		name: "Midnight Study Lofi",

		duration: "00:03:15",

		durationSec: 195,

		genre: "Chillhop",

		color: "#8b5cf6",
	},

	{
		id: "tech-future",

		title: "Cyber Tech Minimal",

		name: "Cyber Tech Minimal",

		duration: "00:02:20",

		durationSec: 140,

		genre: "Corporate / Electronic",

		color: "#3b82f6",
	},

	{
		id: "whoosh-sfx",

		title: "Smooth Whoosh SFX",

		name: "Smooth Whoosh SFX",

		duration: "00:00:02",

		durationSec: 2,

		genre: "Sound Effect",

		color: "#f59e0b",
	},

	{
		id: "mouse-click",

		title: "Mechanical Click SFX",

		name: "Mechanical Click SFX",

		duration: "00:00:01",

		durationSec: 1,

		genre: "Sound Effect",

		color: "#ec4899",
	},

	{
		id: "deep-bass-drop",

		title: "Cinematic Bass Drop",

		name: "Cinematic Bass Drop",

		duration: "00:00:03",

		durationSec: 3,

		genre: "Sound Effect",

		color: "#ef4444",
	},

	{
		id: "pop-notification",

		title: "Pop Bubble Alert",

		name: "Pop Bubble Alert",

		duration: "00:00:01",

		durationSec: 1,

		genre: "Sound Effect",

		color: "#8b5cf6",
	},
];

export function MusicCenterTab({
	audioTrackName,

	settings,

	onSettingsChange,

	onResetAudioSettings,

	onSelectAudioPreset,

	isLight,

	activeAccent,
}: MusicCenterTabProps) {
	const [activeSubTab, setActiveSubTab] = useState<"library" | "controls">("library");

	const [activeCategory, setActiveCategory] = useState<"all" | "music" | "sfx">("all");

	const [searchQuery, setSearchQuery] = useState("");

	const [previewingPresetId, setPreviewingPresetId] = useState<string | null>(null);

	const previewAudioRef = useRef<HTMLAudioElement | null>(null);

	useEffect(() => {
		return () => {
			if (previewAudioRef.current) {
				previewAudioRef.current.pause();

				previewAudioRef.current = null;
			}
		};
	}, []);

	const handleTogglePreviewAudio = async (preset: AudioPreset, e: React.MouseEvent) => {
		e.stopPropagation();

		if (previewingPresetId === preset.id) {
			previewAudioRef.current?.pause();

			setPreviewingPresetId(null);

			return;
		}

		try {
			const url = await getPresetAudioUrl(preset.id);

			if (!url) return;

			if (!previewAudioRef.current) {
				previewAudioRef.current = new Audio();

				previewAudioRef.current.onended = () => setPreviewingPresetId(null);
			}

			previewAudioRef.current.src = url;

			previewAudioRef.current.currentTime = 0;

			await previewAudioRef.current.play();

			setPreviewingPresetId(preset.id);
		} catch (err) {
			console.warn("Could not preview audio:", err);
		}
	};

	const filteredAudio = useMemo(() => {
		return AUDIO_PRESETS.filter((p) => {
			const isSfx = p.genre.toLowerCase().includes("sound effect") || p.durationSec <= 5;

			if (activeCategory === "music" && isSfx) return false;

			if (activeCategory === "sfx" && !isSfx) return false;

			if (!searchQuery.trim()) return true;

			const q = searchQuery.toLowerCase();

			return p.name.toLowerCase().includes(q) || p.genre.toLowerCase().includes(q);
		});
	}, [activeCategory, searchQuery]);

	const handleAddAudioPreset = async (preset: AudioPreset) => {
		const url = await getPresetAudioUrl(preset.id);

		if (onSelectAudioPreset) {
			onSelectAudioPreset({ ...preset, url });

			toast.success(`Assigned "${preset.name}" to Audio Track 1`);
		}
	};

	return (
		<div className="desktop-library">
			<div className="desktop-commandbar" aria-label="Audio view">
				<button
					type="button"
					aria-pressed={activeSubTab === "library"}
					onClick={() => setActiveSubTab("library")}
				>
					Sound library
				</button>
				<button
					type="button"
					aria-pressed={activeSubTab === "controls"}
					onClick={() => setActiveSubTab("controls")}
				>
					Audio properties
				</button>
			</div>
			{activeSubTab === "library" ? (
				<>
					<div className="desktop-library-search">
						<Search size={14} />
						<input
							aria-label="Search sounds"
							placeholder="Search sounds"
							value={searchQuery}
							onChange={(e) => setSearchQuery(e.target.value)}
						/>
					</div>
					<div className="desktop-list-tools">
						<label>
							Show{" "}
							<select
								aria-label="Sound category"
								value={activeCategory}
								onChange={(e) => setActiveCategory(e.target.value as "all" | "music" | "sfx")}
							>
								<option value="all">All sounds</option>
								<option value="music">Music</option>
								<option value="sfx">Sound effects</option>
							</select>
						</label>
						<span>{filteredAudio.length} items</span>
					</div>
					<div className="desktop-list-heading">
						<span>Name</span>
						<span>Preview / Insert</span>
					</div>
					<div className="desktop-sound-list">
						{filteredAudio.map((preset) => {
							const isCurrent = audioTrackName === preset.name || audioTrackName === preset.title;

							return (
								<div key={preset.id} className="desktop-sound-row" data-current={isCurrent}>
									<Music size={16} className="desktop-file-icon" />
									<div className="desktop-file-name">
										<strong title={preset.name}>{preset.name}</strong>
										<small>
											{preset.duration} · {preset.genre}
										</small>
									</div>
									<button
										type="button"
										className="desktop-icon-command"
										aria-label={`${previewingPresetId === preset.id ? "Stop" : "Preview"} ${preset.name}`}
										onClick={(e) => handleTogglePreviewAudio(preset, e)}
									>
										{previewingPresetId === preset.id ? <Square size={13} /> : <Play size={13} />}
									</button>
									<button
										type="button"
										className="desktop-icon-command"
										aria-label={`Insert ${preset.name}`}
										title={isCurrent ? "Current soundtrack" : "Insert soundtrack"}
										onClick={() => handleAddAudioPreset(preset)}
									>
										{isCurrent ? <Check size={15} /> : <Plus size={15} />}
									</button>
								</div>
							);
						})}
						{filteredAudio.length === 0 && (
							<p className="desktop-list-empty">No sounds match “{searchQuery}”.</p>
						)}
					</div>
					<div className="desktop-library-status">
						{audioTrackName
							? `Audio 1: ${audioTrackName}`
							: "Choose a sound to preview or insert on Audio 1."}
					</div>
				</>
			) : (
				<AudioInspectorTab
					audioTrackName={audioTrackName}
					settings={settings}
					onSettingsChange={onSettingsChange}
					onReset={onResetAudioSettings}
					isLight={isLight}
					activeAccent={activeAccent}
				/>
			)}
		</div>
	);
}
