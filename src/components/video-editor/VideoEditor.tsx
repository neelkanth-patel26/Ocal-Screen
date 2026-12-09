import type { Span } from "dnd-timeline";
import {
	Check,
	ChevronDown,
	Columns2,
	Crop,
	Film,
	FolderOpen,
	Languages,
	LayoutGrid,
	Moon,
	Rows3,
	Save,
	Settings,
	Sparkles,
	Sun,
	Upload,
	Video,
} from "lucide-react";
import { type CSSProperties, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Panel, PanelGroup, PanelResizeHandle } from "react-resizable-panels";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Label } from "@/components/ui/label";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";
import { useI18n, useScopedT } from "@/contexts/I18nContext";
import { useShortcuts } from "@/contexts/ShortcutsContext";
import { INITIAL_EDITOR_STATE, useEditorHistory } from "@/hooks/useEditorHistory";
import { getAvailableLocales, getLocaleName } from "@/i18n/loader";
import { getPresetAudioUrl } from "@/lib/audio/presetMusicGenerator";
import {
	captionSegmentsToAnnotationRegions,
	extractMono16kFromVideoUrl,
	MAX_CAPTION_AUDIO_SEC,
	reconcileAutoCaptionTimelineGaps,
	shiftTrimRegionsMsForCaptionBuffer,
	transcribeMono16kToSegments,
	trimLeadingSilenceMono16k,
} from "@/lib/captioning";
import type {
	CaptionPositionPreset,
	CaptionStylePreset,
} from "@/lib/captioning/annotationsFromCaptions";
import { hasNativeCursorRecordingData } from "@/lib/cursor/nativeCursor";
import {
	calculateEffectiveSourceDimensions,
	calculateMp4ExportSettings,
	calculateOutputDimensions,
	type ExportFormat,
	type ExportProgress,
	type ExportQuality,
	type ExportSettings,
	GIF_SIZE_PRESETS,
	GifExporter,
	type GifFrameRate,
	type GifSizePreset,
	VideoExporter,
} from "@/lib/exporter";
import { computeFrameStepTime } from "@/lib/frameStep";
import type { CursorCaptureMode, ProjectMedia } from "@/lib/recordingSession";
import { matchesShortcut } from "@/lib/shortcuts";
import {
	ACCENT_COLOR_MAP,
	type AccentColor,
	getExportFolder,
	getProjectFolder,
	hasSeenTutorialVersion,
	loadUserPreferences,
	parentDirectoryOf,
	saveUserPreferences,
} from "@/lib/userPreferences";
import { cn } from "@/lib/utils";
import { BackgroundLoadError } from "@/lib/wallpaper";
import { nativeBridgeClient, useCursorRecordingData, useCursorTelemetry } from "@/native";
import {
	getAspectRatioValue,
	getNativeAspectRatioValue,
	isPortraitAspectRatio,
} from "@/utils/aspectRatioUtils";
import { AssetManagerDialog } from "./AssetManagerDialog";
import { CropControl } from "./CropControl";
import { EditorEmptyState } from "./EditorEmptyState";
import { ExportDialog } from "./ExportDialog";
import {
	DEFAULT_CURSOR_SETTINGS,
	DEFAULT_EXPORT_SETTINGS,
	DEFAULT_GIF_SETTINGS,
	DEFAULT_SOURCE_DIMENSIONS,
} from "./editorDefaults";
import { type AudioSettingsState, DEFAULT_AUDIO_SETTINGS } from "./FilmoraAudioInspector";
import type { AudioPreset, EffectPreset, TitlePreset } from "./FilmoraMediaLibrary";
import { buildProjectMediaAssets, type MediaAsset, saveMediaAsset } from "./mediaAssetStore";
import PlaybackControls from "./PlaybackControls";
import { ProjectInSituTour } from "./ProjectInSituTour";
import {
	createProjectData,
	createProjectSnapshot,
	deriveNextId,
	fromFileUrl,
	hasProjectUnsavedChanges,
	normalizeProjectEditor,
	resolveProjectMedia,
	toFileUrl,
	validateProjectData,
} from "./projectPersistence";
import { SettingsPanel } from "./SettingsPanel";
import { StudioSettingsDialog } from "./StudioSettingsDialog";
import TimelineEditor from "./timeline/TimelineEditor";
import {
	type AutoZoomFraming,
	type AutoZoomIntensity,
	buildAutoZoomSuggestions,
	isClickInteractionType,
} from "./timeline/zoomSuggestionUtils";
import {
	type AnnotationRegion,
	type BlurData,
	COLOR_FILTER_PRESETS,
	type ColorFilterPreset,
	clampFocusToDepth,
	DEFAULT_ANNOTATION_POSITION,
	DEFAULT_ANNOTATION_SIZE,
	DEFAULT_ANNOTATION_STYLE,
	DEFAULT_BLUR_DATA,
	DEFAULT_FIGURE_DATA,
	DEFAULT_PLAYBACK_SPEED,
	DEFAULT_ZOOM_DEPTH,
	type FigureData,
	type PlaybackSpeed,
	type Rotation3DPreset,
	type SpeedRegion,
	type TrimRegion,
	ZOOM_DEPTH_SCALES,
	type ZoomDepth,
	type ZoomFocus,
	type ZoomFocusMode,
	type ZoomRegion,
} from "./types";
import { UnsavedChangesDialog } from "./UnsavedChangesDialog";
import VideoPlayback, { VideoPlaybackRef } from "./VideoPlayback";

/** Single Sonner slot so auto-caption phases update in place instead of stacking. */
const AUTO_CAPTION_PROGRESS_TOAST_ID = "auto-caption-progress";

interface ExportDiagnostics {
	formatLabel: "GIF" | "Video";
	reason?: string;
	sourcePath?: string | null;
	width?: number;
	height?: number;
	frameRate?: number;
	codec?: string;
	bitrate?: number;
}

function getFileNameForDiagnostics(filePath?: string | null) {
	if (!filePath) return "unknown";

	try {
		const url = new URL(filePath);
		if (url.protocol === "file:") {
			return decodeURIComponent(url.pathname).split(/[\\/]/).pop() || filePath;
		}
	} catch {
		// Treat non-URL values as filesystem paths.
	}

	return filePath.split(/[\\/]/).pop() || filePath;
}

function buildExportDiagnosticMessage(diagnostics: ExportDiagnostics) {
	const details = [
		diagnostics.reason ? `Reason: ${diagnostics.reason}` : null,
		`Source: ${getFileNameForDiagnostics(diagnostics.sourcePath)}`,
		diagnostics.width && diagnostics.height
			? `Output: ${diagnostics.width}x${diagnostics.height}${
					diagnostics.frameRate ? ` @ ${diagnostics.frameRate} fps` : ""
				}`
			: null,
		diagnostics.codec ? `Codec: ${diagnostics.codec}` : null,
		diagnostics.bitrate ? `Bitrate: ${Math.round(diagnostics.bitrate / 1_000_000)} Mbps` : null,
		`VideoEncoder: ${"VideoEncoder" in window ? "available" : "unavailable"}`,
	].filter(Boolean);

	return `${diagnostics.formatLabel} export failed\n${details.join("\n")}`;
}

function buildSaveDiagnosticMessage(formatLabel: "GIF" | "Video", reason?: string) {
	return `${formatLabel} export save failed${reason ? `\nReason: ${reason}` : ""}`;
}

const CAPTION_WORD_CHOICES = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] as const;

export default function VideoEditor() {
	const isWin =
		typeof window !== "undefined" && window.navigator?.platform?.toLowerCase().includes("win");

	const [themeMode, setThemeMode] = useState<"dark" | "light">(() => loadUserPreferences().theme);
	const [accentColor, setAccentColor] = useState<AccentColor>(
		() => loadUserPreferences().accentColor,
	);
	const [userName, setUserName] = useState<string>(() => loadUserPreferences().userName);
	const [showAccentPicker, setShowAccentPicker] = useState(false);
	const [showSettingsDialog, setShowSettingsDialog] = useState(false);

	const isLight = themeMode === "light";
	const activeAccent = ACCENT_COLOR_MAP[accentColor] || ACCENT_COLOR_MAP.lime;

	useEffect(() => {
		if (isLight) {
			document.documentElement.classList.add("light");
			document.documentElement.classList.remove("dark");
			document.documentElement.setAttribute("data-theme", "light");
		} else {
			document.documentElement.classList.add("dark");
			document.documentElement.classList.remove("light");
			document.documentElement.setAttribute("data-theme", "dark");
		}
	}, [isLight]);

	const toggleThemeMode = () => {
		const next = themeMode === "dark" ? "light" : "dark";
		setThemeMode(next);
		saveUserPreferences({ theme: next });
	};

	const selectAccentColor = (color: AccentColor) => {
		setAccentColor(color);
		saveUserPreferences({ accentColor: color });
		setShowAccentPicker(false);
	};

	const {
		state: editorState,
		pushState,
		updateState,
		commitState,
		undo,
		redo,
		canUndo,
		canRedo,
		resetState,
	} = useEditorHistory(INITIAL_EDITOR_STATE);

	const {
		zoomRegions,
		autoZoomEnabled,
		autoFocusAll,
		trimRegions,
		speedRegions,
		annotationRegions,
		cropRegion,
		wallpaper,
		shadowIntensity,
		showBlur,
		showTrimWaveform,
		motionBlurAmount,
		borderRadius,
		padding,
		aspectRatio,
		webcamLayoutPreset,
		webcamMaskShape,
		webcamMirrored,
		webcamReactiveZoom,
		webcamSizePreset,
		webcamPosition,
		videoLayers,
		colorFilterPreset,
		brightness,
		contrast,
		saturation,
		vignette,
		cursorSpotlight,
		cursorSpotlightRadius,
		clickRipple,
		mainVideoSplitPoints = [],
		mainAudioSplitPoints = [],
		trackVisibility = {},
		trackMuted = {},
		trackLocked = {},
		clipColorMarks = {},
	} = editorState;

	const handleAddVideoLayer = useCallback(
		(customLayer?: Partial<import("./types").VideoLayerTrack>) => {
			const newLayerId = `layer-video-${Date.now()}`;
			const curMs = Math.round((currentTimeRef.current || 0) * 1000);
			const durMs = Math.round((durationRef.current || 0) * 1000);
			const clipDur =
				customLayer?.endMs !== undefined && customLayer?.startMs !== undefined
					? customLayer.endMs - customLayer.startMs
					: 5000;
			const startMs =
				customLayer?.startMs !== undefined
					? customLayer.startMs
					: durMs > 0
						? Math.min(curMs, Math.max(0, durMs - 1000))
						: curMs;
			const endMs =
				customLayer?.endMs !== undefined
					? customLayer.endMs
					: durMs > 0
						? Math.min(durMs, startMs + clipDur)
						: startMs + clipDur;

			const newLayer: import("./types").VideoLayerTrack = {
				id: newLayerId,
				name: customLayer?.name || `Video Track ${videoLayers.length + 2}`,
				type: customLayer?.type || "overlay-video",
				enabled: true,
				opacity: customLayer?.opacity ?? 1.0,
				x: customLayer?.x ?? 0,
				y: customLayer?.y ?? 0,
				width: customLayer?.width ?? 100,
				height: customLayer?.height ?? 100,
				zIndex: videoLayers.length + 5,
				maskShape: customLayer?.maskShape || "rectangle",
				borderWidth: 0,
				borderColor: "#06b6d4",
				shadowGlow: false,
				volume: 1.0,
				muted: false,
				startMs,
				endMs,
				src: customLayer?.src,
			};
			updateState({ videoLayers: [...videoLayers, newLayer] });
			toast.success(`Added ${newLayer.name}`);
		},
		[videoLayers, updateState],
	);

	const handleUpdateVideoLayer = useCallback(
		(id: string, updates: Partial<import("./types").VideoLayerTrack>) => {
			const updated = videoLayers.map((layer) =>
				layer.id === id ? { ...layer, ...updates } : layer,
			);
			updateState({ videoLayers: updated });
		},
		[videoLayers, updateState],
	);

	const handleDeleteVideoLayer = useCallback(
		(id: string) => {
			const updated = videoLayers.filter((layer) => layer.id !== id);
			updateState({ videoLayers: updated });
			toast.info("Video layer removed");
		},
		[videoLayers, updateState],
	);

	const handleClipColorChange = useCallback(
		(clipId: string, color: string | null) => {
			const nextColorMarks = { ...(clipColorMarks || {}) };
			if (color) {
				nextColorMarks[clipId] = color;
			} else {
				delete nextColorMarks[clipId];
			}
			updateState({ clipColorMarks: nextColorMarks });
			toast.success(color ? "Color mark updated" : "Color mark reset");
		},
		[clipColorMarks, updateState],
	);

	const handleSetClipSpeed = useCallback(
		(span: Span, speed: PlaybackSpeed) => {
			const existingIndex = (speedRegions || []).findIndex(
				(r) => !(r.endMs <= span.start || r.startMs >= span.end),
			);
			if (speed === 1) {
				if (existingIndex >= 0) {
					const updated = speedRegions.filter((_, idx) => idx !== existingIndex);
					updateState({ speedRegions: updated });
				}
				toast.success("Playback speed reset to 1x");
				return;
			}
			if (existingIndex >= 0) {
				const updated = speedRegions.map((r, idx) => (idx === existingIndex ? { ...r, speed } : r));
				updateState({ speedRegions: updated });
			} else {
				const newSpeedRegion: SpeedRegion = {
					id: `speed-${Date.now()}`,
					startMs: Math.round(span.start),
					endMs: Math.round(span.end),
					speed,
				};
				updateState({ speedRegions: [...(speedRegions || []), newSpeedRegion] });
			}
			toast.success(`Clip playback speed set to ${speed}x`);
		},
		[speedRegions, updateState],
	);

	// Non-undoable state
	const [videoPath, setVideoPath] = useState<string | null>(null);
	const [videoSourcePath, setVideoSourcePath] = useState<string | null>(null);
	const [webcamVideoPath, setWebcamVideoPath] = useState<string | null>(null);
	const [webcamVideoSourcePath, setWebcamVideoSourcePath] = useState<string | null>(null);
	const [currentProjectPath, setCurrentProjectPath] = useState<string | null>(null);
	const [loading, setLoading] = useState(true);
	const [error, setError] = useState<string | null>(null);
	const [isPlaying, setIsPlaying] = useState(false);
	const [currentTime, setCurrentTime] = useState(0);
	const [duration, setDuration] = useState(0);
	const currentTimeRef = useRef(currentTime);
	currentTimeRef.current = currentTime;
	const durationRef = useRef(duration);
	durationRef.current = duration;
	const [selectedZoomId, setSelectedZoomId] = useState<string | null>(null);
	const [isPreviewingZoom, setIsPreviewingZoom] = useState(false);
	const [selectedTrimId, setSelectedTrimId] = useState<string | null>(null);
	const [selectedSpeedId, setSelectedSpeedId] = useState<string | null>(null);
	const [selectedAnnotationId, setSelectedAnnotationId] = useState<string | null>(null);
	const [selectedBlurId, setSelectedBlurId] = useState<string | null>(null);
	const [selectedVideoLayerId, setSelectedVideoLayerId] = useState<string | null>(null);
	const [selectedAudioId, setSelectedAudioId] = useState<string | null>(null);
	const [audioTrackName, setAudioTrackName] = useState<string | null>(null);
	const [backgroundAudioUrl, setBackgroundAudioUrl] = useState<string | null>(null);
	const [audioSettings, setAudioSettings] = useState<AudioSettingsState>(DEFAULT_AUDIO_SETTINGS);
	const [inspectorPanelMode, setInspectorPanelMode] = useState<
		import("./SettingsPanel").SettingsPanelMode | undefined
	>(undefined);
	const [isExporting, setIsExporting] = useState(false);
	const [exportProgress, setExportProgress] = useState<ExportProgress | null>(null);
	const [exportError, setExportError] = useState<string | null>(null);
	const [showExportDialog, setShowExportDialog] = useState(false);
	const [showNewRecordingDialog, setShowNewRecordingDialog] = useState(false);
	const [exportQuality, setExportQuality] = useState<ExportQuality>(
		DEFAULT_EXPORT_SETTINGS.quality,
	);
	const [exportFormat, setExportFormat] = useState<ExportFormat>(DEFAULT_EXPORT_SETTINGS.format);
	const [gifFrameRate, setGifFrameRate] = useState<GifFrameRate>(DEFAULT_GIF_SETTINGS.frameRate);
	const [gifLoop, setGifLoop] = useState(DEFAULT_GIF_SETTINGS.loop);
	const [gifSizePreset, setGifSizePreset] = useState<GifSizePreset>(
		DEFAULT_GIF_SETTINGS.sizePreset,
	);
	const [exportedFilePath, setExportedFilePath] = useState<string | null>(null);
	const [lastSavedSnapshot, setLastSavedSnapshot] = useState<string | null>(null);
	const [unsavedExport, setUnsavedExport] = useState<{
		arrayBuffer: ArrayBuffer;
		fileName: string;
		format: string;
	} | null>(null);
	const [isFullscreen, setIsFullscreen] = useState(false);
	const [autoZoomIntensity, setAutoZoomIntensity] = useState<AutoZoomIntensity>("balanced");
	const [autoZoomFraming, setAutoZoomFraming] = useState<AutoZoomFraming>("rule-of-thirds");
	const [cursorTrackingMode, setCursorTrackingMode] = useState<"cinematic" | "adaptive" | "direct">(
		"adaptive",
	);
	const [cursorSnapToClicks, setCursorSnapToClicks] = useState<boolean>(true);
	const [layoutMode, setLayoutMode] = useState<"auto" | "portrait-pro" | "landscape-stack">("auto");
	const isPortrait = isPortraitAspectRatio(aspectRatio);
	const effectiveIsPortraitLayout =
		layoutMode === "portrait-pro" ? true : layoutMode === "landscape-stack" ? false : isPortrait;
	const [showCloseConfirmDialog, setShowCloseConfirmDialog] = useState(false);
	const [showAssetManager, setShowAssetManager] = useState(false);
	const [projectCustomAssets, setProjectCustomAssets] = useState<MediaAsset[]>([]);

	const handleImportProjectAsset = useCallback((asset: MediaAsset) => {
		setProjectCustomAssets((prev) => [
			asset,
			...prev.filter((a) => a.id !== asset.id && a.path !== asset.path),
		]);
	}, []);

	const handleDeleteProjectAsset = useCallback((assetId: string) => {
		setProjectCustomAssets((prev) => prev.filter((a) => a.id !== assetId));
	}, []);

	const activeProjectAssets = useMemo(() => {
		return buildProjectMediaAssets({
			videoSourcePath,
			videoPath,
			videoDuration: duration,
			webcamVideoSourcePath,
			webcamVideoPath,
			backgroundAudioUrl,
			audioTrackName,
			projectCustomAssets,
			videoLayers,
		});
	}, [
		videoSourcePath,
		videoPath,
		duration,
		webcamVideoSourcePath,
		webcamVideoPath,
		backgroundAudioUrl,
		audioTrackName,
		projectCustomAssets,
		videoLayers,
	]);
	const [showCropModal, setShowCropModal] = useState(false);
	const [captionStylePreset, setCaptionStylePreset] = useState<CaptionStylePreset>("filmora-neon");
	const [captionPositionPreset, setCaptionPositionPreset] =
		useState<CaptionPositionPreset>("bottom");
	// Unsaved-changes confirmation for New Project / Load Project.
	// The window-close flow uses showCloseConfirmDialog above.
	const [confirmDialogVariant, setConfirmDialogVariant] = useState<
		"newProject" | "loadProject" | null
	>(null);
	const [showFeatureTutorial, setShowFeatureTutorial] = useState(false);
	const hasCheckedTutorialForVideoRef = useRef<string | null>(null);

	// Automatically open feature tutorial when a project is loaded if on v3.2.0 and not yet seen
	useEffect(() => {
		if (videoPath && duration > 0 && hasCheckedTutorialForVideoRef.current !== videoPath) {
			hasCheckedTutorialForVideoRef.current = videoPath;
			if (!hasSeenTutorialVersion("3.2.0")) {
				setShowFeatureTutorial(true);
			}
		}
	}, [videoPath, duration]);

	const tutorialProjectStats = useMemo(
		() => ({
			projectName: videoSourcePath || videoPath,
			duration,
			audioTrackName,
			hasBackgroundMusic: Boolean(backgroundAudioUrl),
			trimCount: trimRegions.length,
			speedCount: speedRegions.length,
			zoomCount: zoomRegions.length,
			annotationCount: annotationRegions.length,
			splitCount: mainVideoSplitPoints.length,
		}),
		[
			videoSourcePath,
			videoPath,
			duration,
			audioTrackName,
			backgroundAudioUrl,
			trimRegions.length,
			speedRegions.length,
			zoomRegions.length,
			annotationRegions.length,
			mainVideoSplitPoints.length,
		],
	);

	const handleAddVideoLayerWithAsset = useCallback(
		(asset: { name: string; url: string; path?: string; duration?: number }) => {
			const newLayerId = `layer-video-${Date.now()}`;
			const curMs = Math.round((currentTimeRef.current || 0) * 1000);
			const durMs = Math.round((durationRef.current || 0) * 1000);
			const clipDur = asset.duration ? Math.round(asset.duration * 1000) : 5000;
			const startMs = durMs > 0 ? Math.min(curMs, Math.max(0, durMs - 1000)) : curMs;
			const endMs = durMs > 0 ? Math.min(durMs, startMs + clipDur) : startMs + clipDur;

			const newLayer: import("./types").VideoLayerTrack = {
				id: newLayerId,
				name: asset.name,
				type: "pip",
				enabled: true,
				src: asset.url || asset.path,
				opacity: 1.0,
				x: 10 + ((videoLayers.length * 15) % 60),
				y: 10 + ((videoLayers.length * 15) % 60),
				width: 30,
				height: 30,
				zIndex: videoLayers.length + 5,
				maskShape: "rounded",
				borderWidth: 2,
				borderColor: "#d4f933",
				shadowGlow: true,
				volume: 1.0,
				muted: false,
				startMs,
				endMs,
			};
			updateState({ videoLayers: [...videoLayers, newLayer] });
			toast.success(`Added layer: ${asset.name}`);
		},
		[videoLayers, updateState],
	);
	const playerContainerRef = useRef<HTMLDivElement | null>(null);
	const cursorTelemetrySourcePath = videoSourcePath ?? (videoPath ? fromFileUrl(videoPath) : null);
	const { samples: cursorTelemetry, error: cursorTelemetryError } =
		useCursorTelemetry(cursorTelemetrySourcePath);
	const { data: cursorRecordingData, error: cursorRecordingDataError } =
		useCursorRecordingData(cursorTelemetrySourcePath);
	const cursorClickTimestamps = useMemo<number[]>(() => {
		const recordingClicks =
			cursorRecordingData?.samples
				.filter((sample) => isClickInteractionType(sample))
				.map((sample) => sample.timeMs) ?? [];
		if (recordingClicks.length > 0) {
			return recordingClicks;
		}

		return cursorTelemetry
			.filter((sample) => isClickInteractionType(sample))
			.map((sample) => sample.timeMs);
	}, [cursorRecordingData, cursorTelemetry]);

	// Cursor & motion blur visual settings (non-undoable preferences)
	const [showCursor, setShowCursor] = useState(DEFAULT_CURSOR_SETTINGS.show);
	const [cursorSize, setCursorSize] = useState(DEFAULT_CURSOR_SETTINGS.size);
	const [cursorSmoothing, setCursorSmoothing] = useState(DEFAULT_CURSOR_SETTINGS.smoothing);
	const [cursorMotionBlur, setCursorMotionBlur] = useState(DEFAULT_CURSOR_SETTINGS.motionBlur);
	const [cursorClickBounce, setCursorClickBounce] = useState(DEFAULT_CURSOR_SETTINGS.clickBounce);
	const [cursorClipToBounds, setCursorClipToBounds] = useState(
		DEFAULT_CURSOR_SETTINGS.clipToBounds,
	);
	const [cursorTheme, setCursorTheme] = useState(DEFAULT_CURSOR_SETTINGS.theme);
	const [recordingCursorCaptureMode, setRecordingCursorCaptureMode] =
		useState<CursorCaptureMode | null>(null);

	const videoPlaybackRef = useRef<VideoPlaybackRef>(null);

	const nextZoomIdRef = useRef(1);
	const nextTrimIdRef = useRef(1);
	const nextSpeedIdRef = useRef(1);

	const { shortcuts, isMac } = useShortcuts();
	// Windows recordings include captured cursor assets. macOS hides the system
	// cursor in ScreenCaptureKit and renders telemetry samples with OpenScreen's
	// default arrow asset for the editable overlay.
	const isSystemCursorEmbedded = recordingCursorCaptureMode === "system";
	const hasEditableCursorRecording =
		hasNativeCursorRecordingData(cursorRecordingData) &&
		(isMac || Boolean(cursorRecordingData?.assets && cursorRecordingData.assets.length > 0));
	const effectiveShowCursor = showCursor;
	const showCursorSettings = hasEditableCursorRecording && !isSystemCursorEmbedded;
	const { locale, setLocale, t: rawT } = useI18n();
	const t = useScopedT("editor");
	const ts = useScopedT("settings");
	const availableLocales = getAvailableLocales();

	const nextAnnotationIdRef = useRef(1);
	const nextAnnotationZIndexRef = useRef(1);
	const isAutoCaptioningRef = useRef(false);
	const [isAutoCaptioning, setIsAutoCaptioning] = useState(false);
	const [showAutoCaptionsDialog, setShowAutoCaptionsDialog] = useState(false);
	const [captionWordsMin, setCaptionWordsMin] = useState(2);
	const [captionWordsMax, setCaptionWordsMax] = useState(7);
	const exporterRef = useRef<VideoExporter | null>(null);

	const annotationOnlyRegions = useMemo(
		() => annotationRegions.filter((region) => region.type !== "blur"),
		[annotationRegions],
	);
	const blurRegions = useMemo(
		() => annotationRegions.filter((region) => region.type === "blur"),
		[annotationRegions],
	);

	const currentProjectMedia = useMemo<ProjectMedia | null>(() => {
		const screenVideoPath = videoSourcePath ?? (videoPath ? fromFileUrl(videoPath) : null);
		if (!screenVideoPath) {
			return null;
		}

		const webcamSourcePath =
			webcamVideoSourcePath ?? (webcamVideoPath ? fromFileUrl(webcamVideoPath) : null);
		return {
			screenVideoPath,
			...(webcamSourcePath ? { webcamVideoPath: webcamSourcePath } : {}),
			...(recordingCursorCaptureMode ? { cursorCaptureMode: recordingCursorCaptureMode } : {}),
		};
	}, [
		videoPath,
		videoSourcePath,
		webcamVideoPath,
		webcamVideoSourcePath,
		recordingCursorCaptureMode,
	]);

	const applyLoadedProject = useCallback(
		async (candidate: unknown, path?: string | null) => {
			if (!validateProjectData(candidate)) {
				return false;
			}

			const project = candidate;
			const projectMedia = resolveProjectMedia(project);
			if (!projectMedia) {
				return false;
			}
			const sourcePath = projectMedia.screenVideoPath;
			const webcamSourcePath = projectMedia.webcamVideoPath ?? null;
			const projectCursorCaptureMode = projectMedia.cursorCaptureMode ?? null;
			const normalizedEditor = normalizeProjectEditor(project.editor);
			const inferredDurationMs = Math.max(
				0,
				...normalizedEditor.zoomRegions.map((region) => region.endMs),
				...normalizedEditor.trimRegions.map((region) => region.endMs),
				...normalizedEditor.speedRegions.map((region) => region.endMs),
				...normalizedEditor.annotationRegions.map((region) => region.endMs),
			);

			try {
				videoPlaybackRef.current?.pause();
			} catch {
				// no-op
			}
			setIsPlaying(false);
			setCurrentTime(0);
			setDuration(inferredDurationMs > 0 ? inferredDurationMs / 1000 : 0);

			setError(null);
			setVideoSourcePath(sourcePath);
			setVideoPath(toFileUrl(sourcePath));
			setWebcamVideoSourcePath(webcamSourcePath);
			setWebcamVideoPath(webcamSourcePath ? toFileUrl(webcamSourcePath) : null);
			setRecordingCursorCaptureMode(projectCursorCaptureMode);
			setCurrentProjectPath(path ?? null);
			setProjectCustomAssets(normalizedEditor.mediaAssets || []);

			// A loaded project keeps its zooms exactly as saved, so never auto-suggest
			// over it (even if it has zero zooms because the user deleted them all).
			autoProcessedSourceRef.current = sourcePath;

			pushState({
				wallpaper: normalizedEditor.wallpaper,
				shadowIntensity: normalizedEditor.shadowIntensity,
				showBlur: normalizedEditor.showBlur,
				showTrimWaveform: normalizedEditor.showTrimWaveform,
				motionBlurAmount: normalizedEditor.motionBlurAmount,
				borderRadius: normalizedEditor.borderRadius,
				padding: normalizedEditor.padding,
				cropRegion: normalizedEditor.cropRegion,
				zoomRegions: normalizedEditor.zoomRegions,
				autoZoomEnabled: normalizedEditor.autoZoomEnabled,
				autoFocusAll: normalizedEditor.autoFocusAll,
				trimRegions: normalizedEditor.trimRegions,
				speedRegions: normalizedEditor.speedRegions,
				annotationRegions: normalizedEditor.annotationRegions,
				aspectRatio: normalizedEditor.aspectRatio,
				webcamLayoutPreset: normalizedEditor.webcamLayoutPreset,
				webcamMaskShape: normalizedEditor.webcamMaskShape,
				webcamMirrored: normalizedEditor.webcamMirrored,
				webcamReactiveZoom: normalizedEditor.webcamReactiveZoom,
				webcamSizePreset: normalizedEditor.webcamSizePreset,
				webcamPosition: normalizedEditor.webcamPosition,
				videoLayers: normalizedEditor.videoLayers || [],
				backgroundAudioUrl: normalizedEditor.backgroundAudioUrl ?? null,
				audioTrackName:
					normalizedEditor.audioTrackName ??
					(normalizedEditor.backgroundAudioUrl ? "Audio 1" : null),
				audioSettings: normalizedEditor.audioSettings,
			});
			setBackgroundAudioUrl(normalizedEditor.backgroundAudioUrl ?? null);
			setAudioTrackName(
				normalizedEditor.audioTrackName ?? (normalizedEditor.backgroundAudioUrl ? "Audio 1" : null),
			);
			if (normalizedEditor.audioSettings) {
				setAudioSettings(normalizedEditor.audioSettings);
			}
			setExportQuality(normalizedEditor.exportQuality);
			setExportFormat(normalizedEditor.exportFormat);
			setGifFrameRate(normalizedEditor.gifFrameRate);
			setGifLoop(normalizedEditor.gifLoop);
			setGifSizePreset(normalizedEditor.gifSizePreset);
			setCursorTheme(normalizedEditor.cursorTheme);

			setSelectedZoomId(null);
			setSelectedTrimId(null);
			setSelectedSpeedId(null);
			setSelectedAnnotationId(null);
			setSelectedBlurId(null);

			nextZoomIdRef.current = deriveNextId(
				"zoom",
				normalizedEditor.zoomRegions.map((region) => region.id),
			);
			nextTrimIdRef.current = deriveNextId(
				"trim",
				normalizedEditor.trimRegions.map((region) => region.id),
			);
			nextSpeedIdRef.current = deriveNextId(
				"speed",
				normalizedEditor.speedRegions.map((region) => region.id),
			);
			nextAnnotationIdRef.current = deriveNextId(
				"annotation",
				normalizedEditor.annotationRegions.map((region) => region.id),
			);
			nextAnnotationZIndexRef.current =
				normalizedEditor.annotationRegions.reduce(
					(max, region) => Math.max(max, region.zIndex),
					0,
				) + 1;

			setLastSavedSnapshot(
				createProjectSnapshot(
					{
						screenVideoPath: sourcePath,
						...(webcamSourcePath ? { webcamVideoPath: webcamSourcePath } : {}),
						...(projectCursorCaptureMode ? { cursorCaptureMode: projectCursorCaptureMode } : {}),
					},
					normalizedEditor,
				),
			);
			return true;
		},
		[pushState],
	);

	const currentProjectSnapshot = useMemo(() => {
		if (!currentProjectMedia) {
			return null;
		}
		return createProjectSnapshot(currentProjectMedia, {
			wallpaper,
			shadowIntensity,
			showBlur,
			showTrimWaveform,
			motionBlurAmount,
			borderRadius,
			padding,
			cropRegion,
			zoomRegions,
			autoZoomEnabled,
			autoFocusAll,
			trimRegions,
			speedRegions,
			annotationRegions,
			aspectRatio,
			webcamLayoutPreset,
			webcamMaskShape,
			webcamMirrored,
			webcamReactiveZoom,
			webcamSizePreset,
			webcamPosition,
			exportQuality,
			exportFormat,
			gifFrameRate,
			gifLoop,
			gifSizePreset,
			cursorTheme,
			colorFilterPreset,
			brightness,
			contrast,
			saturation,
			vignette,
			cursorSpotlight,
			cursorSpotlightRadius,
			clickRipple,
			backgroundAudioUrl,
			audioTrackName,
			audioSettings,
			mediaAssets: projectCustomAssets,
			videoLayers,
		});
	}, [
		currentProjectMedia,
		cursorTheme,
		wallpaper,
		shadowIntensity,
		showBlur,
		showTrimWaveform,
		motionBlurAmount,
		borderRadius,
		padding,
		cropRegion,
		zoomRegions,
		autoZoomEnabled,
		autoFocusAll,
		trimRegions,
		speedRegions,
		annotationRegions,
		aspectRatio,
		webcamLayoutPreset,
		webcamMaskShape,
		webcamMirrored,
		webcamReactiveZoom,
		webcamSizePreset,
		webcamPosition,
		exportQuality,
		exportFormat,
		gifFrameRate,
		gifLoop,
		gifSizePreset,
		colorFilterPreset,
		brightness,
		contrast,
		saturation,
		vignette,
		cursorSpotlight,
		cursorSpotlightRadius,
		clickRipple,
		backgroundAudioUrl,
		audioTrackName,
		audioSettings,
		projectCustomAssets,
		videoLayers,
	]);

	const hasUnsavedChanges = hasProjectUnsavedChanges(currentProjectSnapshot, lastSavedSnapshot);

	useEffect(() => {
		async function loadInitialData() {
			try {
				const currentProjectResult = await nativeBridgeClient.project.loadCurrentProjectFile();
				if (currentProjectResult.success && currentProjectResult.project) {
					const restored = await applyLoadedProject(
						currentProjectResult.project,
						currentProjectResult.path ?? null,
					);
					if (restored) {
						return;
					}
				}

				const currentSessionResult = await window.electronAPI.getCurrentRecordingSession();
				if (currentSessionResult.success && currentSessionResult.session) {
					const session = currentSessionResult.session;
					const sourcePath = fromFileUrl(session.screenVideoPath);
					const webcamSourcePath = session.webcamVideoPath
						? fromFileUrl(session.webcamVideoPath)
						: null;
					setVideoSourcePath(sourcePath);
					setVideoPath(toFileUrl(sourcePath));
					setWebcamVideoSourcePath(webcamSourcePath);
					setRecordingCursorCaptureMode(session.cursorCaptureMode ?? null);
					if (session.cursorCaptureMode === "system") {
						setShowCursor(false);
					}
					setCurrentProjectPath(null);
					setProjectCustomAssets([]);
					setLastSavedSnapshot(
						createProjectSnapshot(
							{
								screenVideoPath: sourcePath,
								...(webcamSourcePath ? { webcamVideoPath: webcamSourcePath } : {}),
								...(session.cursorCaptureMode
									? { cursorCaptureMode: session.cursorCaptureMode }
									: {}),
							},
							INITIAL_EDITOR_STATE,
						),
					);
					return;
				}

				const result = await nativeBridgeClient.project.getCurrentVideoPath();
				if (result.success && result.path) {
					setVideoSourcePath(result.path);
					setVideoPath(toFileUrl(result.path));
					setRecordingCursorCaptureMode(null);
					setCurrentProjectPath(null);
					setProjectCustomAssets([]);
					setLastSavedSnapshot(
						createProjectSnapshot({ screenVideoPath: result.path }, INITIAL_EDITOR_STATE),
					);
				}
				// No video/project/session, so leave videoPath null and let the
				// EditorEmptyState dashboard render instead of an error screen.
			} catch (err) {
				setError("Error loading video: " + String(err));
			} finally {
				setLoading(false);
			}
		}

		loadInitialData();
	}, [applyLoadedProject]);

	// Avoid overwriting saved prefs with defaults before they've loaded.
	const [prefsHydrated, setPrefsHydrated] = useState(false);

	// Load persisted user preferences on mount (intentionally runs once)
	useEffect(() => {
		const prefs = loadUserPreferences();
		updateState({
			padding: prefs.padding,
			aspectRatio: prefs.aspectRatio,
		});
		setExportQuality(prefs.exportQuality);
		setExportFormat(prefs.exportFormat);
		setPrefsHydrated(true);
	}, [updateState]);

	// Auto-save user preferences when settings change
	useEffect(() => {
		if (!prefsHydrated) return;
		saveUserPreferences({ padding, aspectRatio, exportQuality, exportFormat });
	}, [prefsHydrated, padding, aspectRatio, exportQuality, exportFormat]);

	const saveProject = useCallback(
		async (forceSaveAs: boolean) => {
			if (!videoPath) {
				toast.error(t("errors.noVideoLoaded"));
				return false;
			}

			if (!currentProjectMedia) {
				toast.error(t("errors.unableToDetermineSourcePath"));
				return false;
			}

			const editorState = {
				wallpaper,
				shadowIntensity,
				showBlur,
				showTrimWaveform,
				motionBlurAmount,
				borderRadius,
				padding,
				cropRegion,
				zoomRegions,
				autoZoomEnabled,
				autoFocusAll,
				trimRegions,
				speedRegions,
				annotationRegions,
				aspectRatio,
				webcamLayoutPreset,
				webcamMaskShape,
				webcamMirrored,
				webcamReactiveZoom,
				webcamSizePreset,
				webcamPosition,
				exportQuality,
				exportFormat,
				gifFrameRate,
				gifLoop,
				gifSizePreset,
				cursorTheme,
				colorFilterPreset,
				brightness,
				contrast,
				saturation,
				vignette,
				cursorSpotlight,
				cursorSpotlightRadius,
				clickRipple,
				backgroundAudioUrl,
				audioTrackName,
				audioSettings,
				mediaAssets: projectCustomAssets,
				videoLayers,
			};
			const projectData = createProjectData(currentProjectMedia, editorState);

			const fileNameBase =
				currentProjectMedia.screenVideoPath
					.split(/[\\/]/)
					.pop()
					?.replace(/\.[^.]+$/, "") || `project-${Date.now()}`;
			// Normalize the same way as currentProjectSnapshot so the post-save
			// baseline compares equal and hasUnsavedChanges clears.
			const projectSnapshot = createProjectSnapshot(currentProjectMedia, editorState);
			const result = await nativeBridgeClient.project.saveProjectFile(
				projectData,
				fileNameBase,
				forceSaveAs ? undefined : (currentProjectPath ?? undefined),
			);

			if (result.canceled) {
				toast.info(t("project.saveCanceled"));
				return false;
			}

			if (!result.success) {
				toast.error(result.message || t("project.failedToSave"));
				return false;
			}

			if (result.path) {
				setCurrentProjectPath(result.path);
			}
			setLastSavedSnapshot(projectSnapshot);

			const savedFileName = result.path ? result.path.split(/[\\/]/).pop() || result.path : "";
			toast.success(t("project.savedTo", { path: savedFileName }));
			return true;
		},
		[
			currentProjectMedia,
			currentProjectPath,
			wallpaper,
			shadowIntensity,
			showBlur,
			showTrimWaveform,
			motionBlurAmount,
			borderRadius,
			padding,
			cropRegion,
			zoomRegions,
			autoZoomEnabled,
			autoFocusAll,
			trimRegions,
			speedRegions,
			annotationRegions,
			aspectRatio,
			webcamLayoutPreset,
			webcamMaskShape,
			webcamMirrored,
			webcamReactiveZoom,
			webcamSizePreset,
			webcamPosition,
			exportQuality,
			exportFormat,
			gifFrameRate,
			gifLoop,
			gifSizePreset,
			cursorTheme,
			colorFilterPreset,
			brightness,
			contrast,
			saturation,
			vignette,
			cursorSpotlight,
			cursorSpotlightRadius,
			clickRipple,
			backgroundAudioUrl,
			audioTrackName,
			audioSettings,
			projectCustomAssets,
			videoLayers,
			videoPath,
			t,
		],
	);

	useEffect(() => {
		window.electronAPI.setHasUnsavedChanges(hasUnsavedChanges);
	}, [hasUnsavedChanges]);

	useEffect(() => {
		const cleanup = window.electronAPI.onRequestSaveBeforeClose(async () => {
			return saveProject(false);
		});
		return () => cleanup();
	}, [saveProject]);

	useEffect(() => {
		const cleanup = window.electronAPI.onRequestCloseConfirm(() => {
			setShowCloseConfirmDialog(true);
		});
		return () => cleanup();
	}, []);

	const handleCloseConfirmSave = useCallback(() => {
		setShowCloseConfirmDialog(false);
		window.electronAPI.sendCloseConfirmResponse("save");
	}, []);

	const handleCloseConfirmDiscard = useCallback(() => {
		setShowCloseConfirmDialog(false);
		window.electronAPI.sendCloseConfirmResponse("discard");
	}, []);

	const handleCloseConfirmCancel = useCallback(() => {
		setShowCloseConfirmDialog(false);
		window.electronAPI.sendCloseConfirmResponse("cancel");
	}, []);

	const handleSaveProject = useCallback(async () => {
		await saveProject(false);
	}, [saveProject]);

	const handleSaveProjectAs = useCallback(async () => {
		await saveProject(true);
	}, [saveProject]);

	const handleNewRecordingConfirm = useCallback(async () => {
		const result = await window.electronAPI.startNewRecording();
		if (result.success) {
			setShowNewRecordingDialog(false);
		} else {
			console.error("Failed to start new recording:", result.error);
			setError("Failed to start new recording: " + (result.error || "Unknown error"));
		}
	}, []);

	const doLoadProject = useCallback(async () => {
		const result = await nativeBridgeClient.project.loadProjectFile(getProjectFolder());

		if (result.canceled) {
			return;
		}

		if (!result.success) {
			toast.error(result.message || t("project.failedToLoad"));
			return;
		}

		const restored = await applyLoadedProject(result.project, result.path ?? null);
		if (!restored) {
			toast.error(t("project.invalidFormat"));
			return;
		}

		if (result.path) {
			const folder = parentDirectoryOf(result.path);
			if (folder) {
				saveUserPreferences({ projectFolder: folder });
			}
		}

		const loadedFileName = result.path ? result.path.split(/[\\/]/).pop() || result.path : "";
		toast.success(t("project.loadedFrom", { path: loadedFileName }));
	}, [applyLoadedProject, t]);

	const handleLoadProject = useCallback(async () => {
		if (hasUnsavedChanges) {
			setConfirmDialogVariant("loadProject");
			return;
		}
		await doLoadProject();
	}, [hasUnsavedChanges, doLoadProject]);

	const handleLoadProjectConfirmSave = useCallback(async () => {
		setConfirmDialogVariant(null);
		const saved = await saveProject(false);
		if (saved) {
			await doLoadProject();
		}
	}, [saveProject, doLoadProject]);

	const handleLoadProjectConfirmDiscard = useCallback(async () => {
		setConfirmDialogVariant(null);
		await doLoadProject();
	}, [doLoadProject]);

	// New Project: clear all media/project/editor state back to the empty
	// Studio dashboard. Prompts to save first when there are unsaved changes.
	const doNewProject = useCallback(async () => {
		await nativeBridgeClient.project.clearCurrentVideoPath();
		setVideoPath(null);
		setVideoSourcePath(null);
		setWebcamVideoPath(null);
		setWebcamVideoSourcePath(null);
		setCurrentProjectPath(null);
		setLastSavedSnapshot(null);
		setProjectCustomAssets([]);
		// Reset undoable editor state + undo/redo history to a clean slate.
		resetState();
		// Reset non-undoable selection state.
		setSelectedZoomId(null);
		setSelectedTrimId(null);
		setSelectedSpeedId(null);
		setSelectedAnnotationId(null);
		setSelectedBlurId(null);
		// Reset playback.
		setCurrentTime(0);
		setIsPlaying(false);
		// Reset cursor preferences to defaults.
		setShowCursor(DEFAULT_CURSOR_SETTINGS.show);
		setCursorSize(DEFAULT_CURSOR_SETTINGS.size);
		setCursorSmoothing(DEFAULT_CURSOR_SETTINGS.smoothing);
		setCursorMotionBlur(DEFAULT_CURSOR_SETTINGS.motionBlur);
		setCursorClickBounce(DEFAULT_CURSOR_SETTINGS.clickBounce);
		setCursorClipToBounds(DEFAULT_CURSOR_SETTINGS.clipToBounds);
		setCursorTheme(DEFAULT_CURSOR_SETTINGS.theme);
		// Reset region ID counters.
		nextZoomIdRef.current = 1;
		nextTrimIdRef.current = 1;
		nextSpeedIdRef.current = 1;
		nextAnnotationIdRef.current = 1;
		nextAnnotationZIndexRef.current = 1;
		// Reset audio track.
		setAudioTrackName(null);
		setSelectedAudioId(null);
	}, [resetState]);

	const handleDeleteAudio = useCallback(() => {
		setAudioTrackName(null);
		setSelectedAudioId(null);
		toast.info("Audio track removed");
	}, []);

	const handleNewProject = useCallback(async () => {
		if (hasUnsavedChanges) {
			setConfirmDialogVariant("newProject");
			return;
		}
		await doNewProject();
	}, [hasUnsavedChanges, doNewProject]);

	const handleNewProjectConfirmSave = useCallback(async () => {
		setConfirmDialogVariant(null);
		const saved = await saveProject(false);
		if (saved) {
			await doNewProject();
		}
	}, [saveProject, doNewProject]);

	const handleNewProjectConfirmDiscard = useCallback(async () => {
		setConfirmDialogVariant(null);
		await doNewProject();
	}, [doNewProject]);

	useEffect(() => {
		const removeNewProjectListener = window.electronAPI.onMenuNewProject(handleNewProject);
		const removeLoadListener = window.electronAPI.onMenuLoadProject(handleLoadProject);
		const removeSaveListener = window.electronAPI.onMenuSaveProject(handleSaveProject);
		const removeSaveAsListener = window.electronAPI.onMenuSaveProjectAs(handleSaveProjectAs);

		return () => {
			removeNewProjectListener?.();
			removeLoadListener?.();
			removeSaveListener?.();
			removeSaveAsListener?.();
		};
	}, [handleNewProject, handleLoadProject, handleSaveProject, handleSaveProjectAs]);

	useEffect(() => {
		if (cursorTelemetryError) {
			console.warn("Unable to load cursor telemetry:", cursorTelemetryError);
		}
	}, [cursorTelemetryError]);

	useEffect(() => {
		if (cursorRecordingDataError) {
			console.warn("Unable to load cursor recording data:", cursorRecordingDataError);
		}
	}, [cursorRecordingDataError]);

	function togglePlayPause() {
		const playback = videoPlaybackRef.current;
		const video = playback?.video;
		if (!playback || !video) return;

		if (isPlaying) {
			playback.pause();
		} else {
			playback.play().catch((err) => console.error("Video play failed:", err));
		}
	}

	const toggleFullscreen = useCallback(() => {
		setIsFullscreen((prev) => !prev);
	}, []);

	useEffect(() => {
		if (!isFullscreen) return;
		const handleKeyDown = (e: KeyboardEvent) => {
			if (e.key === "Escape") {
				setIsFullscreen(false);
			}
		};
		window.addEventListener("keydown", handleKeyDown);
		return () => window.removeEventListener("keydown", handleKeyDown);
	}, [isFullscreen]);

	function handleSeek(time: number) {
		setCurrentTime(time);
		const video = videoPlaybackRef.current?.video;
		if (!video) return;
		video.currentTime = time;
	}

	const handleSelectZoom = useCallback((id: string | null) => {
		setSelectedZoomId(id);
		if (id) {
			setSelectedTrimId(null);
			setSelectedSpeedId(null);
			setSelectedAnnotationId(null);
			setSelectedBlurId(null);
			setSelectedAudioId(null);
		}
	}, []);

	const handleSelectTrim = useCallback((id: string | null) => {
		setSelectedTrimId(id);
		if (id) {
			setSelectedZoomId(null);
			setSelectedSpeedId(null);
			setSelectedAnnotationId(null);
			setSelectedBlurId(null);
			setSelectedAudioId(null);
		}
	}, []);

	const handleSelectAnnotation = useCallback((id: string | null) => {
		setSelectedAnnotationId(id);
		if (id) {
			setSelectedZoomId(null);
			setSelectedTrimId(null);
			setSelectedSpeedId(null);
			setSelectedBlurId(null);
			setSelectedAudioId(null);
		}
	}, []);

	const handleSelectBlur = useCallback((id: string | null) => {
		setSelectedBlurId(id);
		if (id) {
			setSelectedZoomId(null);
			setSelectedTrimId(null);
			setSelectedAnnotationId(null);
			setSelectedSpeedId(null);
			setSelectedAudioId(null);
		}
	}, []);

	const handleSelectAudio = useCallback((id: string | null) => {
		setSelectedAudioId(id);
		if (id) {
			setSelectedZoomId(null);
			setSelectedTrimId(null);
			setSelectedAnnotationId(null);
			setSelectedBlurId(null);
			setSelectedSpeedId(null);
		}
	}, []);

	const handleSelectAudioPreset = useCallback(
		async (preset: AudioPreset) => {
			const displayName =
				preset.title || (preset as unknown as { name?: string }).name || "Audio Track";
			setAudioTrackName(displayName);
			setInspectorPanelMode("audio");
			let url =
				preset.url ||
				(preset as unknown as { path?: string }).path ||
				(await getPresetAudioUrl(preset.id));
			if (
				url &&
				!url.startsWith("blob:") &&
				!url.startsWith("data:") &&
				!url.startsWith("http:") &&
				!url.startsWith("https:") &&
				!url.startsWith("file:")
			) {
				url = toFileUrl(url);
			}
			setBackgroundAudioUrl(url);
			setAudioTrackName(displayName);
			setAudioSettings((prev) => ({
				...prev,
				trackName: displayName,
			}));
			pushState({
				backgroundAudioUrl: url,
				audioTrackName: displayName,
				audioSettings: {
					...audioSettings,
					trackName: displayName,
				},
			});
			handleSelectAudio("main-audio-clip-1");
			toast.success(`Assigned ${displayName} to Audio 1`);
		},
		[handleSelectAudio, pushState, audioSettings],
	);

	const handleAddAnnotationWithText = useCallback(
		(text: string, preset?: Partial<TitlePreset>) => {
			const curMs = Math.round(currentTime * 1000);
			const spanEnd = Math.min(Math.round(duration * 1000), curMs + 3000);
			const id = `annotation-${nextAnnotationIdRef.current++}`;
			const zIndex = nextAnnotationZIndexRef.current++;
			const contentToUse = preset?.text || text;
			const width = DEFAULT_ANNOTATION_SIZE.width;
			const height = DEFAULT_ANNOTATION_SIZE.height;
			const posX = Math.round((100 - width) / 2);
			const posY = Math.round((100 - height) / 2);
			const newRegion: AnnotationRegion = {
				id,
				startMs: curMs,
				endMs: spanEnd > curMs ? spanEnd : curMs + 3000,
				type: "text",
				content: contentToUse,
				position: { x: posX, y: posY },
				size: { ...DEFAULT_ANNOTATION_SIZE },
				style: {
					...DEFAULT_ANNOTATION_STYLE,
					...(preset?.color ? { color: preset.color } : {}),
					...(preset?.bg ? { backgroundColor: preset.bg } : {}),
					...(preset?.fontSize ? { fontSize: preset.fontSize } : {}),
					...(preset?.fontFamily ? { fontFamily: preset.fontFamily } : {}),
					...(preset?.fontWeight ? { fontWeight: preset.fontWeight } : {}),
					...(preset?.fontStyle ? { fontStyle: preset.fontStyle } : {}),
					...(preset?.textDecoration ? { textDecoration: preset.textDecoration } : {}),
					...(preset?.textAlign ? { textAlign: preset.textAlign } : {}),
					...(preset?.textAnimation ? { textAnimation: preset.textAnimation } : {}),
					...(preset?.borderRadius ? { borderRadius: preset.borderRadius } : {}),
					...(preset?.padding ? { padding: preset.padding } : {}),
					...(preset?.border ? { border: preset.border } : {}),
					...(preset?.boxShadow ? { boxShadow: preset.boxShadow } : {}),
					...(preset?.textShadow ? { textShadow: preset.textShadow } : {}),
					...(preset?.letterSpacing ? { letterSpacing: preset.letterSpacing } : {}),
				},
				zIndex,
			};
			pushState((prev) => ({
				annotationRegions: [...prev.annotationRegions, newRegion],
			}));
			setSelectedAnnotationId(id);
			setSelectedAudioId(null);
			toast.success(`Added title: "${contentToUse}"`);
		},
		[currentTime, duration, pushState],
	);

	const handleZoomAdded = useCallback(
		(span: Span) => {
			const id = `zoom-${nextZoomIdRef.current++}`;
			const newRegion: ZoomRegion = {
				id,
				startMs: Math.round(span.start),
				endMs: Math.round(span.end),
				depth: DEFAULT_ZOOM_DEPTH,
				customScale: ZOOM_DEPTH_SCALES[DEFAULT_ZOOM_DEPTH],
				focus: { cx: 0.5, cy: 0.5 },
				// Auto-Focus on means new zooms follow the cursor too.
				focusMode: autoFocusAll ? "auto" : undefined,
				source: "manual",
			};
			pushState((prev) => ({ zoomRegions: [...prev.zoomRegions, newRegion] }));
			setSelectedZoomId(id);
			setSelectedTrimId(null);
			setSelectedSpeedId(null);
			setSelectedAnnotationId(null);
			setSelectedBlurId(null);
		},
		[pushState, autoFocusAll],
	);

	// Builds fresh "auto" zoom regions from cursor telemetry without overlapping
	// existing ones. Used by both the on-load auto-suggest pass and the wand toggle.
	const buildAutoZoomRegions = useCallback(
		(existingRegions: ZoomRegion[]): ZoomRegion[] => {
			const effectiveDuration =
				duration > 0
					? duration
					: videoPlaybackRef.current?.video?.duration &&
							Number.isFinite(videoPlaybackRef.current.video.duration)
						? videoPlaybackRef.current.video.duration
						: 10;
			const totalMs = Math.round(effectiveDuration * 1000);
			const suggestions = buildAutoZoomSuggestions({
				cursorTelemetry,
				cursorClickTimestamps,
				totalMs,
				existingRegions,
				defaultDurationMs: Math.max(2800, Math.round(totalMs * 0.08)),
				intensity: autoZoomIntensity,
				framing: autoZoomFraming,
			});
			return suggestions.map((suggestion) => {
				const scale = suggestion.customScale ?? ZOOM_DEPTH_SCALES[DEFAULT_ZOOM_DEPTH];
				const depth = scale >= 1.8 ? 3 : scale >= 1.45 ? 2 : 1;
				return {
					id: `zoom-${nextZoomIdRef.current++}`,
					startMs: Math.round(suggestion.span.start),
					endMs: Math.round(suggestion.span.end),
					depth,
					customScale: scale,
					focus: clampFocusToDepth(suggestion.focus, depth),
					focusMode: autoFocusAll || suggestion.intent === "flow" ? ("auto" as const) : undefined,
					easeInMs: 650,
					easeOutMs: 750,
					source: "auto" as const,
				};
			});
		},
		[
			cursorTelemetry,
			cursorClickTimestamps,
			duration,
			autoFocusAll,
			autoZoomIntensity,
			autoZoomFraming,
		],
	);

	// Direct manual trigger to generate AI click-zooms on timeline
	const handleGenerateAIZooms = useCallback(() => {
		const newRegions = buildAutoZoomRegions([]);
		if (newRegions.length > 0) {
			pushState((prev) => ({
				autoZoomEnabled: true,
				zoomRegions: [...prev.zoomRegions.filter((r) => r.source !== "auto"), ...newRegions],
			}));
			toast.success("AI Auto-Zoom Generated", {
				description: `Placed ${newRegions.length} click-zoom region${newRegions.length > 1 ? "s" : ""} on timeline (${autoZoomIntensity} intensity, ${autoZoomFraming === "predictive" ? "predictive lead" : autoZoomFraming === "rule-of-thirds" ? "rule of thirds" : "centered"})`,
			});
		} else {
			toast.info("Auto-Zoom", {
				description: "No click events or zoom candidates found.",
			});
		}
	}, [buildAutoZoomRegions, pushState, autoZoomIntensity, autoZoomFraming]);

	const handleClearAutoZooms = useCallback(() => {
		pushState((prev) => ({
			zoomRegions: prev.zoomRegions.filter((r) => r.source !== "auto"),
		}));
		toast.info("Auto-Zooms Cleared", {
			description: "Removed all automatically generated zoom regions.",
		});
	}, [pushState]);

	// Auto-suggest zooms once per fresh recording (no existing zooms, telemetry
	// Auto-suggest zooms once per fresh recording or imported video.
	// NOTE: cursor telemetry loads asynchronously — only mark the source as
	// processed once we have actual cursor data so the effect retries until data
	// is ready, preventing empty suggestion sets when data arrives late.
	const autoProcessedSourceRef = useRef<string | null>(null);
	useEffect(() => {
		if (!autoZoomEnabled || duration <= 0) return;
		const sourceKey = cursorTelemetrySourcePath || videoPath || "current-source";
		if (autoProcessedSourceRef.current === sourceKey) return;
		if (zoomRegions.length > 0) {
			autoProcessedSourceRef.current = sourceKey;
			return;
		}
		// If cursor data hasn't loaded yet, wait — don't mark as processed.
		const hasCursorData = cursorTelemetry.length > 0 || cursorClickTimestamps.length > 0;
		if (!hasCursorData) return;
		const newRegions = buildAutoZoomRegions([]);
		autoProcessedSourceRef.current = sourceKey;
		if (newRegions.length === 0) return;
		pushState((prev) => ({ zoomRegions: [...prev.zoomRegions, ...newRegions] }));
		toast.success("AI Auto-Zoom Generated", {
			description: `Placed ${newRegions.length} smart zoom region${newRegions.length > 1 ? "s" : ""} on timeline`,
		});
	}, [
		autoZoomEnabled,
		cursorTelemetrySourcePath,
		videoPath,
		duration,
		zoomRegions,
		buildAutoZoomRegions,
		cursorTelemetry,
		cursorClickTimestamps,
		pushState,
	]);

	// Wand toggle: ON regenerates suggestions; OFF removes auto zooms.
	const handleToggleAutoZoom = useCallback(
		(enabled: boolean) => {
			if (enabled) {
				const sourceKey = cursorTelemetrySourcePath || videoPath || "current-source";
				autoProcessedSourceRef.current = sourceKey;
				const newRegions = buildAutoZoomRegions(zoomRegions);
				if (newRegions.length > 0) {
					pushState((prev) => ({
						autoZoomEnabled: true,
						zoomRegions: [...prev.zoomRegions, ...newRegions],
					}));
					toast.success("AI Auto-Zoom Enabled", {
						description: `Placed ${newRegions.length} click-zoom region${newRegions.length > 1 ? "s" : ""} on timeline`,
					});
				} else {
					pushState(() => ({ autoZoomEnabled: true }));
					toast.info("AI Auto-Zoom", {
						description: "Auto-zoom mode enabled.",
					});
				}
			} else {
				pushState((prev) => ({
					autoZoomEnabled: false,
					zoomRegions: prev.zoomRegions.filter((region) => region.source !== "auto"),
				}));
				toast.info("AI Auto-Zoom", {
					description: "Auto-zoom mode disabled.",
				});
			}
		},
		[pushState, buildAutoZoomRegions, cursorTelemetrySourcePath, videoPath, zoomRegions],
	);

	// Flip every zoom between auto (cursor-follow) and manual at once.
	const handleToggleAutoFocusAll = useCallback(
		(on: boolean) => {
			pushState((prev) => ({
				autoFocusAll: on,
				zoomRegions: prev.zoomRegions.map((region) => ({
					...region,
					focusMode: on ? "auto" : "manual",
				})),
			}));
		},
		[pushState],
	);

	const handleTrimAdded = useCallback(
		(span: Span & { source?: "manual" | "clip-cut" }) => {
			const id = `trim-${nextTrimIdRef.current++}`;
			const newRegion: TrimRegion = {
				id,
				startMs: Math.round(span.start),
				endMs: Math.round(span.end),
				source: span.source ?? "manual",
			};
			pushState((prev) => ({ trimRegions: [...prev.trimRegions, newRegion] }));
			if (span.source !== "clip-cut") {
				setSelectedTrimId(id);
			}
			setSelectedZoomId(null);
			setSelectedSpeedId(null);
			setSelectedAnnotationId(null);
			setSelectedBlurId(null);
		},
		[pushState],
	);

	const handleZoomSpanChange = useCallback(
		(id: string, span: Span) => {
			pushState((prev) => ({
				zoomRegions: prev.zoomRegions.map((region) => {
					if (region.id !== id) return region;
					const easeInMs = region.easeInMs ?? 1000;
					const easeOutMs = region.easeOutMs ?? 1000;
					const newHoldStart = Math.max(0, Math.round(span.start + easeInMs));
					const newHoldEnd = Math.max(newHoldStart + 100, Math.round(span.end - easeOutMs));
					return {
						...region,
						startMs: newHoldStart,
						endMs: newHoldEnd,
						source: "manual",
					};
				}),
			}));
		},
		[pushState],
	);

	const handleTrimSpanChange = useCallback(
		(id: string, span: Span) => {
			pushState((prev) => ({
				trimRegions: prev.trimRegions.map((region) =>
					region.id === id
						? {
								...region,
								startMs: Math.round(span.start),
								endMs: Math.round(span.end),
							}
						: region,
				),
			}));
		},
		[pushState],
	);

	// Focus drag: updateState for live preview, commitState on pointer-up.
	const handleZoomFocusChange = useCallback(
		(id: string, focus: ZoomFocus) => {
			updateState((prev) => ({
				zoomRegions: prev.zoomRegions.map((region) =>
					region.id === id
						? { ...region, focus: clampFocusToDepth(focus, region.depth), source: "manual" }
						: region,
				),
			}));
		},
		[updateState],
	);

	const handleZoomDepthChange = useCallback(
		(depth: ZoomDepth) => {
			if (!selectedZoomId) return;
			pushState((prev) => ({
				zoomRegions: prev.zoomRegions.map((region) =>
					region.id === selectedZoomId
						? {
								...region,
								depth,
								customScale: ZOOM_DEPTH_SCALES[depth],
								focus: clampFocusToDepth(region.focus, depth),
								source: "manual",
							}
						: region,
				),
			}));
		},
		[selectedZoomId, pushState],
	);

	const handleZoomCustomScaleChange = useCallback(
		(scale: number) => {
			if (!selectedZoomId) return;
			const rounded = Math.round(scale * 100) / 100;
			if (!Number.isFinite(rounded)) return;
			updateState((prev) => ({
				zoomRegions: prev.zoomRegions.map((region) =>
					region.id === selectedZoomId
						? { ...region, customScale: rounded, source: "manual" }
						: region,
				),
			}));
		},
		[selectedZoomId, updateState],
	);

	const handleZoomCustomScaleCommit = useCallback(() => {
		commitState();
	}, [commitState]);

	const handleZoomFocusModeChange = useCallback(
		(focusMode: ZoomFocusMode) => {
			if (!selectedZoomId) return;
			pushState((prev) => ({
				zoomRegions: prev.zoomRegions.map((region) =>
					region.id === selectedZoomId ? { ...region, focusMode, source: "manual" } : region,
				),
			}));
		},
		[selectedZoomId, pushState],
	);

	const handleZoomDelete = useCallback(
		(id: string) => {
			pushState((prev) => ({
				zoomRegions: prev.zoomRegions.filter((r) => r.id !== id),
			}));
			if (selectedZoomId === id) {
				setSelectedZoomId(null);
			}
		},
		[selectedZoomId, pushState],
	);

	const handleZoomRotationPresetChange = useCallback(
		(preset: Rotation3DPreset | null) => {
			if (!selectedZoomId) return;
			pushState((prev) => ({
				zoomRegions: prev.zoomRegions.map((region) => {
					if (region.id !== selectedZoomId) return region;
					if (preset === null) {
						const { rotationPreset: _p, ...rest } = region;
						return { ...rest, source: "manual" };
					}
					return { ...region, rotationPreset: preset, source: "manual" };
				}),
			}));
		},
		[selectedZoomId, pushState],
	);

	const handleTrimDelete = useCallback(
		(id: string) => {
			pushState((prev) => ({
				trimRegions: prev.trimRegions.filter((r) => r.id !== id),
			}));
			if (selectedTrimId === id) {
				setSelectedTrimId(null);
			}
		},
		[selectedTrimId, pushState],
	);

	const handleKeepBlankScreen = useCallback(
		(id: string) => {
			pushState((prev) => ({
				trimRegions: prev.trimRegions.map((r) =>
					r.id === id ? { ...r, keepBlankScreen: true } : r,
				),
			}));
		},
		[pushState],
	);

	const handleSelectSpeed = useCallback((id: string | null) => {
		setSelectedSpeedId(id);
		if (id) {
			setSelectedZoomId(null);
			setSelectedTrimId(null);
			setSelectedAnnotationId(null);
			setSelectedBlurId(null);
			setSelectedVideoLayerId(null);
		}
	}, []);

	const handleSelectVideoLayer = useCallback((id: string | null) => {
		setSelectedVideoLayerId(id);
		if (id) {
			setSelectedZoomId(null);
			setSelectedTrimId(null);
			setSelectedSpeedId(null);
			setSelectedAnnotationId(null);
			setSelectedBlurId(null);
		}
	}, []);

	const handleSplitAllAtPlayhead = useCallback(() => {
		const playheadMs = Math.round(currentTime * 1000);
		if (duration <= 0) return;
		const totalMs = Math.round(duration * 1000);
		if (playheadMs <= 100 || playheadMs >= totalMs - 100) return;

		const insideTrim = trimRegions.some((t) => playheadMs >= t.startMs && playheadMs <= t.endMs);
		if (insideTrim) {
			toast.error("Cannot split inside a trimmed gap");
			return;
		}

		// 1. Split main video
		const existingVideo = mainVideoSplitPoints || [];
		const nextVideoSplits = existingVideo.some((p) => Math.abs(p - playheadMs) < 100)
			? existingVideo
			: [...existingVideo, playheadMs].sort((a, b) => a - b);

		// 2. Split audio
		const existingAudio = mainAudioSplitPoints || [];
		const nextAudioSplits = existingAudio.some((p) => Math.abs(p - playheadMs) < 100)
			? existingAudio
			: [...existingAudio, playheadMs].sort((a, b) => a - b);

		// 3. Split any active video layers at playhead
		let updatedLayers = [...videoLayers];
		for (const layer of videoLayers) {
			const start = layer.startMs || 0;
			const end = layer.endMs ?? totalMs;
			if (playheadMs > start + 100 && playheadMs < end - 100) {
				const layer1 = { ...layer, endMs: playheadMs };
				const layer2: import("./types").VideoLayerTrack = {
					...layer,
					id: `layer-video-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
					name: `${layer.name || "Video Track"} (Part 2)`,
					startMs: playheadMs,
					endMs: end,
				};
				updatedLayers = updatedLayers.map((l) => (l.id === layer.id ? layer1 : l)).concat(layer2);
			}
		}

		pushState({
			mainVideoSplitPoints: nextVideoSplits,
			mainAudioSplitPoints: nextAudioSplits,
			videoLayers: updatedLayers,
		});
		toast.success("Split all tracks at playhead");
	}, [
		currentTime,
		duration,
		trimRegions,
		mainVideoSplitPoints,
		mainAudioSplitPoints,
		videoLayers,
		pushState,
	]);

	const handleSplitAtPlayhead = useCallback(() => {
		const playheadMs = Math.round(currentTime * 1000);
		if (duration <= 0) return;
		const totalMs = Math.round(duration * 1000);

		if (selectedVideoLayerId) {
			const layer = videoLayers.find((l) => l.id === selectedVideoLayerId);
			if (layer) {
				const start = layer.startMs || 0;
				const end = layer.endMs ?? (duration > 0 ? Math.round(duration * 1000) : 10000);
				if (playheadMs > start + 100 && playheadMs < end - 100) {
					const layer1 = { ...layer, endMs: playheadMs };
					const layer2: import("./types").VideoLayerTrack = {
						...layer,
						id: `layer-video-${Date.now()}`,
						name: `${layer.name || "Video Track"} (Part 2)`,
						startMs: playheadMs,
						endMs: end,
					};
					pushState({
						videoLayers: videoLayers.map((l) => (l.id === layer.id ? layer1 : l)).concat(layer2),
					});
					toast.success("Split video layer at playhead");
					return;
				}
			}
		}

		if (selectedAudioId) {
			if (playheadMs > 100 && playheadMs < totalMs - 100) {
				const existing = mainAudioSplitPoints || [];
				if (existing.some((p) => Math.abs(p - playheadMs) < 100)) return;
				const nextSplitPoints = [...existing, playheadMs].sort((a, b) => a - b);
				pushState({ mainAudioSplitPoints: nextSplitPoints });
				toast.success("Split audio clip at playhead");
				return;
			}
		}

		// Split main video seamlessly at playhead (Filmora Razor tool)
		if (playheadMs > 100 && playheadMs < totalMs - 100) {
			const insideTrim = trimRegions.some((t) => playheadMs >= t.startMs && playheadMs <= t.endMs);
			if (insideTrim) {
				toast.error("Cannot split inside a trimmed gap");
				return;
			}
			const existing = mainVideoSplitPoints || [];
			if (existing.some((p) => Math.abs(p - playheadMs) < 100)) {
				return;
			}
			const nextSplitPoints = [...existing, playheadMs].sort((a, b) => a - b);
			pushState({ mainVideoSplitPoints: nextSplitPoints });
			toast.success("Split video at playhead");
		}
	}, [
		currentTime,
		selectedVideoLayerId,
		selectedAudioId,
		videoLayers,
		duration,
		trimRegions,
		mainVideoSplitPoints,
		mainAudioSplitPoints,
		pushState,
	]);

	const handleUpdateMainVideoSplitPoints = useCallback(
		(points: number[]) => {
			pushState({ mainVideoSplitPoints: points });
		},
		[pushState],
	);

	const handleUpdateMainAudioSplitPoints = useCallback(
		(points: number[]) => {
			pushState({ mainAudioSplitPoints: points });
		},
		[pushState],
	);

	const handleToggleTrackVisibility = useCallback(
		(trackId: string) => {
			pushState((prev) => ({
				trackVisibility: {
					...(prev.trackVisibility || {}),
					[trackId]: prev.trackVisibility?.[trackId] === false ? true : false,
				},
			}));
		},
		[pushState],
	);

	const handleToggleTrackLock = useCallback(
		(trackId: string) => {
			pushState((prev) => ({
				trackLocked: {
					...(prev.trackLocked || {}),
					[trackId]: !prev.trackLocked?.[trackId],
				},
			}));
		},
		[pushState],
	);

	const handleToggleTrackMute = useCallback(
		(trackId: string) => {
			pushState((prev) => ({
				trackMuted: {
					...(prev.trackMuted || {}),
					[trackId]: !prev.trackMuted?.[trackId],
				},
			}));
		},
		[pushState],
	);

	const handleSpeedAdded = useCallback(
		(span: Span) => {
			const id = `speed-${nextSpeedIdRef.current++}`;
			const newRegion: SpeedRegion = {
				id,
				startMs: Math.round(span.start),
				endMs: Math.round(span.end),
				speed: DEFAULT_PLAYBACK_SPEED,
			};
			pushState((prev) => ({
				speedRegions: [...prev.speedRegions, newRegion],
			}));
			setSelectedSpeedId(id);
			setSelectedZoomId(null);
			setSelectedTrimId(null);
			setSelectedAnnotationId(null);
			setSelectedBlurId(null);
		},
		[pushState],
	);

	const handleSpeedSpanChange = useCallback(
		(id: string, span: Span) => {
			pushState((prev) => ({
				speedRegions: prev.speedRegions.map((region) =>
					region.id === id
						? {
								...region,
								startMs: Math.round(span.start),
								endMs: Math.round(span.end),
							}
						: region,
				),
			}));
		},
		[pushState],
	);

	const handleSpeedDelete = useCallback(
		(id: string) => {
			pushState((prev) => ({
				speedRegions: prev.speedRegions.filter((region) => region.id !== id),
			}));
			if (selectedSpeedId === id) {
				setSelectedSpeedId(null);
			}
		},
		[selectedSpeedId, pushState],
	);

	const handleSpeedChange = useCallback(
		(speed: PlaybackSpeed) => {
			if (!selectedSpeedId) return;
			pushState((prev) => ({
				speedRegions: prev.speedRegions.map((region) =>
					region.id === selectedSpeedId ? { ...region, speed } : region,
				),
			}));
		},
		[selectedSpeedId, pushState],
	);

	const handleAnnotationAdded = useCallback(
		(span: Span) => {
			const id = `annotation-${nextAnnotationIdRef.current++}`;
			const zIndex = nextAnnotationZIndexRef.current++;
			const newRegion: AnnotationRegion = {
				id,
				startMs: Math.round(span.start),
				endMs: Math.round(span.end),
				type: "text",
				content: "Enter text...",
				position: { ...DEFAULT_ANNOTATION_POSITION },
				size: { ...DEFAULT_ANNOTATION_SIZE },
				style: { ...DEFAULT_ANNOTATION_STYLE },
				zIndex,
			};
			pushState((prev) => ({
				annotationRegions: [...prev.annotationRegions, newRegion],
			}));
			setSelectedAnnotationId(id);
			setSelectedZoomId(null);
			setSelectedTrimId(null);
			setSelectedSpeedId(null);
			setSelectedBlurId(null);
		},
		[pushState],
	);

	const handleBlurAdded = useCallback(
		(span: Span) => {
			const id = `annotation-${nextAnnotationIdRef.current++}`;
			const zIndex = nextAnnotationZIndexRef.current++;
			const newRegion: AnnotationRegion = {
				id,
				startMs: Math.round(span.start),
				endMs: Math.round(span.end),
				type: "blur",
				content: "",
				position: { ...DEFAULT_ANNOTATION_POSITION },
				size: { ...DEFAULT_ANNOTATION_SIZE },
				style: { ...DEFAULT_ANNOTATION_STYLE },
				zIndex,
				blurData: { ...DEFAULT_BLUR_DATA },
			};
			pushState((prev) => ({
				annotationRegions: [...prev.annotationRegions, newRegion],
			}));
			setSelectedBlurId(id);
			setSelectedAnnotationId(null);
			setSelectedZoomId(null);
			setSelectedTrimId(null);
			setSelectedSpeedId(null);
		},
		[pushState],
	);

	const handleAnnotationSpanChange = useCallback(
		(id: string, span: Span) => {
			pushState((prev) => {
				const editedAutoCaption =
					prev.annotationRegions.find((region) => region.id === id)?.annotationSource ===
					"auto-caption";
				const next = prev.annotationRegions.map((region) =>
					region.id === id
						? {
								...region,
								startMs: Math.round(span.start),
								endMs: Math.round(span.end),
							}
						: region,
				);
				return {
					annotationRegions: editedAutoCaption ? reconcileAutoCaptionTimelineGaps(next) : next,
				};
			});
		},
		[pushState],
	);

	const handleAnnotationDuplicate = useCallback(
		(id: string) => {
			const duplicateId = `annotation-${nextAnnotationIdRef.current++}`;
			const duplicateZIndex = nextAnnotationZIndexRef.current++;
			pushState((prev) => {
				const source = prev.annotationRegions.find((region) => region.id === id);
				if (!source) return {};

				const { annotationSource: _stripCaptionLink, ...sourceWithoutCaptionLink } = source;

				const duplicate: AnnotationRegion = {
					...sourceWithoutCaptionLink,
					id: duplicateId,
					zIndex: duplicateZIndex,
					position: { x: source.position.x + 4, y: source.position.y + 4 },
					size: { ...source.size },
					style: { ...source.style },
					figureData: source.figureData ? { ...source.figureData } : undefined,
				};

				return { annotationRegions: [...prev.annotationRegions, duplicate] };
			});
			setSelectedAnnotationId(duplicateId);
			setSelectedZoomId(null);
			setSelectedTrimId(null);
			setSelectedSpeedId(null);
			setSelectedBlurId(null);
		},
		[pushState],
	);

	const handleAnnotationDelete = useCallback(
		(id: string) => {
			pushState((prev) => ({
				annotationRegions: prev.annotationRegions.filter((r) => r.id !== id),
			}));
			if (selectedAnnotationId === id) {
				setSelectedAnnotationId(null);
			}
			if (selectedBlurId === id) {
				setSelectedBlurId(null);
			}
		},
		[selectedAnnotationId, selectedBlurId, pushState],
	);

	const handleAnnotationContentChange = useCallback(
		(id: string, content: string) => {
			pushState((prev) => ({
				annotationRegions: prev.annotationRegions.map((region) => {
					if (region.id !== id) return region;
					if (region.type === "text") {
						return { ...region, content, textContent: content };
					} else if (region.type === "image") {
						return { ...region, content, imageContent: content };
					}
					return { ...region, content };
				}),
			}));
		},
		[pushState],
	);

	const handleAnnotationTypeChange = useCallback(
		(id: string, type: AnnotationRegion["type"]) => {
			pushState((prev) => ({
				annotationRegions: prev.annotationRegions.map((region) => {
					if (region.id !== id) return region;
					const updatedRegion = { ...region, type };
					if (type === "text") {
						updatedRegion.content = region.textContent || "Enter text...";
					} else if (type === "image") {
						updatedRegion.content = region.imageContent || "";
					} else if (type === "figure") {
						updatedRegion.content = "";
						if (!region.figureData) {
							updatedRegion.figureData = { ...DEFAULT_FIGURE_DATA };
						}
					} else if (type === "blur") {
						updatedRegion.content = "";
						if (!region.blurData) {
							updatedRegion.blurData = { ...DEFAULT_BLUR_DATA };
						}
					}
					return updatedRegion;
				}),
			}));

			if (type === "blur" && selectedAnnotationId === id) {
				setSelectedAnnotationId(null);
				setSelectedBlurId(id);
				setSelectedSpeedId(null);
			} else if (type !== "blur" && selectedBlurId === id) {
				setSelectedBlurId(null);
				setSelectedAnnotationId(id);
			}
		},
		[pushState, selectedAnnotationId, selectedBlurId],
	);

	const handleColorFilterPresetChange = useCallback(
		(preset: ColorFilterPreset) => {
			const config = COLOR_FILTER_PRESETS.find((p) => p.id === preset);
			if (config) {
				pushState({
					colorFilterPreset: preset,
					brightness: config.brightness,
					contrast: config.contrast,
					saturation: config.saturation,
					vignette: config.vignette,
				});
			} else {
				pushState({ colorFilterPreset: preset });
			}
		},
		[pushState],
	);

	const handleAnnotationStyleChange = useCallback(
		(id: string, style: Partial<AnnotationRegion["style"]>) => {
			pushState((prev) => {
				const touched = prev.annotationRegions.find((r) => r.id === id);
				const syncAutoCaptions = touched?.annotationSource === "auto-caption";
				return {
					annotationRegions: prev.annotationRegions.map((region) => {
						if (syncAutoCaptions && region.annotationSource === "auto-caption") {
							return { ...region, style: { ...region.style, ...style } };
						}
						return region.id === id ? { ...region, style: { ...region.style, ...style } } : region;
					}),
				};
			});
		},
		[pushState],
	);

	const handleAnnotationFigureDataChange = useCallback(
		(id: string, figureData: FigureData) => {
			pushState((prev) => ({
				annotationRegions: prev.annotationRegions.map((region) =>
					region.id === id ? { ...region, figureData } : region,
				),
			}));
		},
		[pushState],
	);

	const handleBlurDataPreviewChange = useCallback(
		(id: string, blurData: BlurData) => {
			updateState((prev) => ({
				annotationRegions: prev.annotationRegions.map((region) =>
					region.id === id
						? {
								...region,
								blurData,
								// Freehand drawing area is the full video surface.
								...(blurData.shape === "freehand"
									? {
											position: { x: 0, y: 0 },
											size: { width: 100, height: 100 },
										}
									: {}),
							}
						: region,
				),
			}));
		},
		[updateState],
	);

	const handleBlurDataPanelChange = useCallback(
		(id: string, blurData: BlurData) => {
			pushState((prev) => ({
				annotationRegions: prev.annotationRegions.map((region) =>
					region.id === id
						? {
								...region,
								blurData,
								...(blurData.shape === "freehand"
									? {
											position: { x: 0, y: 0 },
											size: { width: 100, height: 100 },
										}
									: {}),
							}
						: region,
				),
			}));
		},
		[pushState],
	);

	const handleAnnotationPositionChange = useCallback(
		(id: string, position: { x: number; y: number }) => {
			pushState((prev) => {
				const moved = prev.annotationRegions.find((r) => r.id === id);
				const syncAutoCaptions = moved?.annotationSource === "auto-caption";
				return {
					annotationRegions: prev.annotationRegions.map((region) => {
						if (syncAutoCaptions && region.annotationSource === "auto-caption") {
							return { ...region, position };
						}
						return region.id === id ? { ...region, position } : region;
					}),
				};
			});
		},
		[pushState],
	);

	const handleAnnotationSizeChange = useCallback(
		(id: string, size: { width: number; height: number }) => {
			pushState((prev) => {
				const resized = prev.annotationRegions.find((r) => r.id === id);
				const syncAutoCaptions = resized?.annotationSource === "auto-caption";
				return {
					annotationRegions: prev.annotationRegions.map((region) => {
						if (syncAutoCaptions && region.annotationSource === "auto-caption") {
							return { ...region, size };
						}
						return region.id === id ? { ...region, size } : region;
					}),
				};
			});
		},
		[pushState],
	);

	useEffect(() => {
		const handleKeyDown = (e: KeyboardEvent) => {
			const mod = e.ctrlKey || e.metaKey;
			const key = e.key.toLowerCase();

			if (mod && key === "z" && !e.shiftKey) {
				e.preventDefault();
				e.stopPropagation();
				undo();
				return;
			}
			if (mod && (key === "y" || (key === "z" && e.shiftKey))) {
				e.preventDefault();
				e.stopPropagation();
				redo();
				return;
			}

			// Frame-step navigation (arrow keys, no modifiers)
			if (
				(e.key === "ArrowLeft" || e.key === "ArrowRight") &&
				!e.ctrlKey &&
				!e.metaKey &&
				!e.shiftKey &&
				!e.altKey
			) {
				const target = e.target;
				if (
					target instanceof HTMLInputElement ||
					target instanceof HTMLTextAreaElement ||
					target instanceof HTMLSelectElement ||
					(target instanceof HTMLElement &&
						(target.isContentEditable ||
							target.closest('[role="separator"], [role="slider"], [role="spinbutton"]')))
				) {
					return;
				}
				e.preventDefault();
				const video = videoPlaybackRef.current?.video;
				if (!video) {
					return;
				}
				const direction = e.key === "ArrowLeft" ? "backward" : "forward";
				const newTime = computeFrameStepTime(
					video.currentTime,
					Number.isFinite(video.duration) ? video.duration : durationRef.current,
					direction,
				);
				video.currentTime = newTime;
				return;
			}

			const isInput =
				e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement;

			if (e.key === "Tab" && !isInput) {
				e.preventDefault();
			}

			if (matchesShortcut(e, shortcuts.playPause, isMac)) {
				// Let space pass through inside inputs/textareas.
				if (isInput) {
					return;
				}
				e.preventDefault();
				const playback = videoPlaybackRef.current;
				if (playback?.video) {
					playback.video.paused ? playback.play().catch(console.error) : playback.pause();
				}
			}
		};

		window.addEventListener("keydown", handleKeyDown, { capture: true });
		return () => window.removeEventListener("keydown", handleKeyDown, { capture: true });
	}, [undo, redo, shortcuts, isMac]);

	useEffect(() => {
		if (selectedZoomId && !zoomRegions.some((region) => region.id === selectedZoomId)) {
			setSelectedZoomId(null);
		}
	}, [selectedZoomId, zoomRegions]);

	useEffect(() => {
		if (selectedTrimId && !trimRegions.some((region) => region.id === selectedTrimId)) {
			setSelectedTrimId(null);
		}
	}, [selectedTrimId, trimRegions]);

	useEffect(() => {
		if (
			selectedAnnotationId &&
			!annotationOnlyRegions.some((region) => region.id === selectedAnnotationId)
		) {
			setSelectedAnnotationId(null);
		}
		if (selectedBlurId && !blurRegions.some((region) => region.id === selectedBlurId)) {
			setSelectedBlurId(null);
		}
	}, [selectedAnnotationId, selectedBlurId, annotationOnlyRegions, blurRegions]);

	useEffect(() => {
		if (selectedSpeedId && !speedRegions.some((region) => region.id === selectedSpeedId)) {
			setSelectedSpeedId(null);
		}
	}, [selectedSpeedId, speedRegions]);

	const handleShowExportedFile = useCallback(async (filePath: string) => {
		try {
			const result = await window.electronAPI.revealInFolder(filePath);
			if (!result.success) {
				const errorMessage = result.error || result.message || "Failed to reveal item in folder.";
				console.error("Failed to reveal in folder:", errorMessage);
				toast.error(errorMessage);
			}
		} catch (error) {
			const errorMessage = String(error);
			console.error("Error calling revealInFolder IPC:", errorMessage);
			toast.error(`Error revealing in folder: ${errorMessage}`);
		}
	}, []);

	const handleExportSaved = useCallback(
		(formatLabel: "GIF" | "Video", filePath: string) => {
			setExportedFilePath(filePath);
			const folder = parentDirectoryOf(filePath);
			if (folder) {
				saveUserPreferences({ exportFolder: folder });
			}
			toast.success(
				t("export.exportedSuccessfully", {
					format: formatLabel,
				}),
				{
					description: filePath,
					action: {
						label: rawT("common.actions.showInFolder"),
						onClick: () => {
							void handleShowExportedFile(filePath);
						},
					},
				},
			);
		},
		[handleShowExportedFile, t, rawT],
	);

	const handleSaveUnsavedExport = useCallback(async () => {
		if (!unsavedExport) return;
		try {
			const pickResult = await window.electronAPI.pickExportSavePath(
				unsavedExport.fileName,
				getExportFolder(),
			);
			if (pickResult.canceled || !pickResult.success || !pickResult.path) {
				toast.info("Export canceled");
				return;
			}
			const saveResult = await window.electronAPI.writeExportToPath(
				unsavedExport.arrayBuffer,
				pickResult.path,
			);
			if (saveResult.success && saveResult.path) {
				setUnsavedExport(null);
				handleExportSaved(unsavedExport.format === "gif" ? "GIF" : "Video", saveResult.path);
			} else {
				toast.error(
					buildSaveDiagnosticMessage(
						unsavedExport.format === "gif" ? "GIF" : "Video",
						saveResult.message || "Failed to save export",
					),
				);
			}
		} catch (error) {
			console.error("Error saving unsaved export:", error);
			toast.error(
				buildSaveDiagnosticMessage(
					unsavedExport.format === "gif" ? "GIF" : "Video",
					error instanceof Error ? error.message : "Failed to save exported video",
				),
			);
		}
	}, [unsavedExport, handleExportSaved]);

	const handleExport = useCallback(
		async (settings: ExportSettings) => {
			if (!videoPath) {
				toast.error("No video loaded");
				return;
			}

			const video = videoPlaybackRef.current?.video;
			if (!video) {
				toast.error("Video not ready");
				return;
			}

			// Pick the save path before exporting, otherwise the save dialog can end up
			// hidden behind other windows after a long-running export.
			const isGifFormat = settings.format === "gif";
			const targetFileName = `export-${Date.now()}.${isGifFormat ? "gif" : "mp4"}`;
			const pickResult = await window.electronAPI.pickExportSavePath(
				targetFileName,
				getExportFolder(),
			);
			if (pickResult.canceled || !pickResult.success || !pickResult.path) {
				setShowExportDialog(false);
				return;
			}
			const targetPath = pickResult.path;

			setIsExporting(true);
			setExportProgress(null);
			setExportError(null);
			setExportedFilePath(null);

			try {
				const wasPlaying = isPlaying;
				if (wasPlaying) {
					videoPlaybackRef.current?.pause();
				}

				const sourceWidth = video.videoWidth || DEFAULT_SOURCE_DIMENSIONS.width;
				const sourceHeight = video.videoHeight || DEFAULT_SOURCE_DIMENSIONS.height;
				const effectiveSourceDimensions = calculateEffectiveSourceDimensions(
					sourceWidth,
					sourceHeight,
					cropRegion,
				);
				const aspectRatioValue =
					aspectRatio === "native"
						? getNativeAspectRatioValue(sourceWidth, sourceHeight, cropRegion)
						: getAspectRatioValue(aspectRatio);

				// Preview container dimensions, used for scaling.
				const playbackRef = videoPlaybackRef.current;
				const containerElement = playbackRef?.containerRef?.current;
				const previewWidth = containerElement?.clientWidth || DEFAULT_SOURCE_DIMENSIONS.width;
				const previewHeight = containerElement?.clientHeight || DEFAULT_SOURCE_DIMENSIONS.height;

				if (settings.format === "gif" && settings.gifConfig) {
					// GIF Export
					const gifExporter = new GifExporter({
						videoUrl: videoPath,
						webcamVideoUrl: webcamVideoPath || undefined,
						width: settings.gifConfig.width,
						height: settings.gifConfig.height,
						frameRate: settings.gifConfig.frameRate,
						loop: settings.gifConfig.loop,
						sizePreset: settings.gifConfig.sizePreset,
						wallpaper,
						zoomRegions,
						trimRegions,
						speedRegions,
						showShadow: shadowIntensity > 0,
						shadowIntensity,
						showBlur,
						motionBlurAmount,
						borderRadius,
						padding,
						videoPadding: padding,
						cropRegion,
						cursorRecordingData,
						cursorScale: effectiveShowCursor ? cursorSize : 0,
						cursorSmoothing,
						cursorMotionBlur,
						cursorClickBounce,
						cursorClipToBounds,
						cursorTheme,
						annotationRegions,
						webcamLayoutPreset,
						webcamMaskShape,
						webcamMirrored,
						webcamReactiveZoom,
						webcamSizePreset,
						webcamPosition,
						previewWidth,
						previewHeight,
						cursorTelemetry,
						cursorClickTimestamps,
						colorFilterPreset,
						brightness,
						contrast,
						saturation,
						vignette,
						cursorSpotlight,
						cursorSpotlightRadius,
						clickRipple,
						onProgress: (progress: ExportProgress) => {
							setExportProgress(progress);
						},
					});

					exporterRef.current = gifExporter as unknown as VideoExporter;
					const result = await gifExporter.export();

					if (result.success && result.blob) {
						const arrayBuffer = await result.blob.arrayBuffer();

						if (result.warnings) {
							for (const warning of result.warnings) {
								toast.warning(warning);
							}
						}

						const saveResult = await window.electronAPI.writeExportToPath(arrayBuffer, targetPath);

						if (saveResult.success && saveResult.path) {
							setUnsavedExport(null);
							handleExportSaved("GIF", saveResult.path);
						} else {
							setUnsavedExport({ arrayBuffer, fileName: targetFileName, format: "gif" });
							const message = buildSaveDiagnosticMessage(
								"GIF",
								saveResult.message || "Failed to save GIF",
							);
							setExportError(message);
							toast.error(message);
						}
					} else {
						const message = buildExportDiagnosticMessage({
							formatLabel: "GIF",
							reason: result.error || "GIF export failed",
							sourcePath: videoSourcePath ?? videoPath,
							width: settings.gifConfig.width,
							height: settings.gifConfig.height,
							frameRate: settings.gifConfig.frameRate,
						});
						setExportError(message);
						toast.error(message);
					}
				} else {
					// MP4 Export
					const quality = settings.quality || exportQuality;
					const {
						width: exportWidth,
						height: exportHeight,
						bitrate,
					} = calculateMp4ExportSettings({
						quality,
						sourceWidth: effectiveSourceDimensions.width,
						sourceHeight: effectiveSourceDimensions.height,
						aspectRatioValue,
					});

					const exporter = new VideoExporter({
						videoUrl: videoPath,
						webcamVideoUrl: webcamVideoPath || undefined,
						backgroundAudioUrl: backgroundAudioUrl || undefined,
						audioSettings,
						width: exportWidth,
						height: exportHeight,
						frameRate: 60,
						bitrate,
						codec: "avc1.640033",
						wallpaper,
						zoomRegions,
						trimRegions,
						speedRegions,
						showShadow: shadowIntensity > 0,
						shadowIntensity,
						showBlur,
						motionBlurAmount,
						borderRadius,
						padding,
						cropRegion,
						cursorRecordingData,
						cursorScale: effectiveShowCursor ? cursorSize : 0,
						cursorSmoothing,
						cursorMotionBlur,
						cursorClickBounce,
						cursorClipToBounds,
						cursorTheme,
						annotationRegions,
						webcamLayoutPreset,
						webcamMaskShape,
						webcamMirrored,
						webcamReactiveZoom,
						webcamSizePreset,
						webcamPosition,
						previewWidth,
						previewHeight,
						cursorTelemetry,
						cursorClickTimestamps,
						colorFilterPreset,
						brightness,
						contrast,
						saturation,
						vignette,
						cursorSpotlight,
						cursorSpotlightRadius,
						clickRipple,
						onProgress: (progress: ExportProgress) => {
							setExportProgress(progress);
						},
					});

					exporterRef.current = exporter;
					const result = await exporter.export();

					if (result.success && (result.arrayBuffer || result.blob)) {
						const arrayBuffer = result.arrayBuffer ?? (await result.blob!.arrayBuffer());

						if (result.warnings) {
							for (const warning of result.warnings) {
								toast.warning(warning);
							}
						}

						const saveResult = await window.electronAPI.writeExportToPath(arrayBuffer, targetPath);

						if (saveResult.success && saveResult.path) {
							setUnsavedExport(null);
							handleExportSaved("Video", saveResult.path);
						} else {
							setUnsavedExport({ arrayBuffer, fileName: targetFileName, format: "mp4" });
							const message = buildSaveDiagnosticMessage(
								"Video",
								saveResult.message || "Failed to save video",
							);
							setExportError(message);
							toast.error(message);
						}
					} else {
						const message = buildExportDiagnosticMessage({
							formatLabel: "Video",
							reason: result.error || "Export failed",
							sourcePath: videoSourcePath ?? videoPath,
							width: exportWidth,
							height: exportHeight,
							frameRate: 60,
							codec: "avc1.640033",
							bitrate,
						});
						setExportError(message);
						toast.error(message);
					}
				}

				if (wasPlaying) {
					videoPlaybackRef.current?.play();
				}
			} catch (error) {
				console.error("Export error:", error);
				if (error instanceof BackgroundLoadError) {
					const message = t("errors.exportBackgroundLoadFailed", { url: error.displayUrl });
					setExportError(message);
					toast.error(message);
				} else {
					const errorMessage = error instanceof Error ? error.message : "Unknown error";
					const message = buildExportDiagnosticMessage({
						formatLabel: settings.format === "gif" ? "GIF" : "Video",
						reason: errorMessage,
						sourcePath: videoSourcePath ?? videoPath,
					});
					setExportError(message);
					toast.error(t("errors.exportFailedWithError", { error: message }));
				}
			} finally {
				setIsExporting(false);
				exporterRef.current = null;
				// Reset so the next export can reopen the dialog (second export
				// otherwise wouldn't show the save dialog).
				setShowExportDialog(false);
				setExportProgress(null);
			}
		},
		[
			videoPath,
			videoSourcePath,
			webcamVideoPath,
			wallpaper,
			zoomRegions,
			trimRegions,
			speedRegions,
			shadowIntensity,
			showBlur,
			motionBlurAmount,
			borderRadius,
			padding,
			cropRegion,
			cursorRecordingData,
			annotationRegions,
			isPlaying,
			aspectRatio,
			webcamLayoutPreset,
			webcamMaskShape,
			webcamMirrored,
			webcamReactiveZoom,
			webcamSizePreset,
			webcamPosition,
			exportQuality,
			handleExportSaved,
			cursorTelemetry,
			cursorClickTimestamps,
			effectiveShowCursor,
			cursorSize,
			cursorSmoothing,
			cursorMotionBlur,
			cursorClickBounce,
			cursorClipToBounds,
			cursorTheme,
			colorFilterPreset,
			brightness,
			contrast,
			saturation,
			vignette,
			cursorSpotlight,
			cursorSpotlightRadius,
			clickRipple,
			audioSettings,
			backgroundAudioUrl,
			t,
		],
	);

	const handleOpenExportDialog = useCallback(() => {
		if (!videoPath) {
			toast.error("No video loaded");
			return;
		}

		const video = videoPlaybackRef.current?.video;
		if (!video) {
			toast.error("Video not ready");
			return;
		}

		// Build export settings from current state
		const sourceWidth = video.videoWidth || DEFAULT_SOURCE_DIMENSIONS.width;
		const sourceHeight = video.videoHeight || DEFAULT_SOURCE_DIMENSIONS.height;
		const effectiveSourceDimensions = calculateEffectiveSourceDimensions(
			sourceWidth,
			sourceHeight,
			cropRegion,
		);
		const aspectRatioValue =
			aspectRatio === "native"
				? getNativeAspectRatioValue(sourceWidth, sourceHeight, cropRegion)
				: getAspectRatioValue(aspectRatio);
		const gifDimensions = calculateOutputDimensions(
			effectiveSourceDimensions.width,
			effectiveSourceDimensions.height,
			gifSizePreset,
			GIF_SIZE_PRESETS,
			aspectRatioValue,
		);

		const settings: ExportSettings = {
			format: exportFormat,
			quality: exportFormat === "mp4" ? exportQuality : undefined,
			gifConfig:
				exportFormat === "gif"
					? {
							frameRate: gifFrameRate,
							loop: gifLoop,
							sizePreset: gifSizePreset,
							width: gifDimensions.width,
							height: gifDimensions.height,
						}
					: undefined,
		};

		setShowExportDialog(true);
		setExportError(null);
		setExportedFilePath(null);

		// Start export immediately
		handleExport(settings);
	}, [
		videoPath,
		exportFormat,
		exportQuality,
		gifFrameRate,
		gifLoop,
		gifSizePreset,
		aspectRatio,
		cropRegion,
		handleExport,
	]);

	const handleCancelExport = useCallback(() => {
		if (exporterRef.current) {
			exporterRef.current.cancel();
			toast.info("Export canceled");
			setShowExportDialog(false);
			setIsExporting(false);
			setExportProgress(null);
			setExportError(null);
			setExportedFilePath(null);
		}
	}, []);

	const generateAutoCaptions = useCallback(
		async (minWords: number, maxWords: number) => {
			if (!videoPath) {
				toast.error(t("errors.noVideoLoaded"));
				return;
			}
			if (isAutoCaptioningRef.current) {
				toast.error(t("autoCaptions.busy"));
				return;
			}
			const minW = Math.max(1, Math.min(minWords, maxWords));
			const maxW = Math.max(minW, maxWords);

			isAutoCaptioningRef.current = true;
			setIsAutoCaptioning(true);
			toast.loading(t("autoCaptions.generating"), { id: AUTO_CAPTION_PROGRESS_TOAST_ID });
			try {
				const { samples, truncated, durationSec } = await extractMono16kFromVideoUrl(videoPath);
				if (!Number.isFinite(durationSec) || durationSec <= 0 || samples.length < 800) {
					toast.dismiss(AUTO_CAPTION_PROGRESS_TOAST_ID);
					toast.error(t("autoCaptions.noAudio"));
					return;
				}

				const { samples: speechSamples, trimSec } = trimLeadingSilenceMono16k(samples);
				if (speechSamples.length < 800) {
					toast.dismiss(AUTO_CAPTION_PROGRESS_TOAST_ID);
					toast.error(t("autoCaptions.noAudio"));
					return;
				}

				const trimMs = Math.round(trimSec * 1000);
				const trimRegionsForTranscribe = shiftTrimRegionsMsForCaptionBuffer(trimRegions, trimMs);

				const transcribeOptions = {
					onStatus: (phase: "model" | "transcribe") => {
						if (phase === "model") {
							toast.loading(t("autoCaptions.loadingModel"), {
								id: AUTO_CAPTION_PROGRESS_TOAST_ID,
							});
						} else {
							toast.loading(t("autoCaptions.transcribing"), {
								id: AUTO_CAPTION_PROGRESS_TOAST_ID,
							});
						}
					},
				};

				let { segments: segmentsRaw, granularity } = await transcribeMono16kToSegments(
					speechSamples,
					{
						trimRegions: trimRegionsForTranscribe,
						...transcribeOptions,
					},
				);
				let transcribedFromTrimmedBuffer = true;

				// Leading-silence trimming can return empty even when the full source has
				// speech. Retry once against the untrimmed buffer before giving up.
				if (segmentsRaw.length === 0 && trimSec > 0) {
					({ segments: segmentsRaw, granularity } = await transcribeMono16kToSegments(samples, {
						trimRegions,
						...transcribeOptions,
					}));
					transcribedFromTrimmedBuffer = false;
				}

				const segments =
					transcribedFromTrimmedBuffer && trimSec > 0
						? segmentsRaw.map((s) => ({
								...s,
								startSec: s.startSec + trimSec,
								endSec: s.endSec + trimSec,
							}))
						: segmentsRaw;

				let { regions, nextNumericId, nextZIndex } = captionSegmentsToAnnotationRegions(
					segments,
					nextAnnotationIdRef.current,
					nextAnnotationZIndexRef.current,
					{
						minWordsPerCaption: minW,
						maxWordsPerCaption: maxW,
						timestampGranularity: granularity,
						stylePreset: captionStylePreset,
						positionPreset: captionPositionPreset,
					},
				);

				if (regions.length === 0 && segments.length > 0) {
					({ regions, nextNumericId, nextZIndex } = captionSegmentsToAnnotationRegions(
						segments,
						nextAnnotationIdRef.current,
						nextAnnotationZIndexRef.current,
						{
							minWordsPerCaption: 1,
							maxWordsPerCaption: Number.MAX_SAFE_INTEGER,
							timestampGranularity: granularity,
							stylePreset: captionStylePreset,
							positionPreset: captionPositionPreset,
						},
					));
				}

				if (regions.length === 0) {
					toast.dismiss(AUTO_CAPTION_PROGRESS_TOAST_ID);
					toast.info(t("autoCaptions.noneHeard"));
					return;
				}

				pushState((prev) => ({ annotationRegions: [...prev.annotationRegions, ...regions] }));
				nextAnnotationIdRef.current = nextNumericId;
				nextAnnotationZIndexRef.current = nextZIndex;

				toast.dismiss(AUTO_CAPTION_PROGRESS_TOAST_ID);
				const minutesTrunc = String(Math.round(MAX_CAPTION_AUDIO_SEC / 60));
				if (truncated) {
					toast.success(t("autoCaptions.done", { count: String(regions.length) }), {
						description: t("autoCaptions.truncated", { minutes: minutesTrunc }),
					});
				} else {
					toast.success(t("autoCaptions.done", { count: String(regions.length) }));
				}
			} catch (e) {
				console.error(e);
				toast.dismiss(AUTO_CAPTION_PROGRESS_TOAST_ID);
				const detail = e instanceof Error ? e.message : String(e);
				toast.error(t("autoCaptions.failed"), { description: detail });
			} finally {
				isAutoCaptioningRef.current = false;
				setIsAutoCaptioning(false);
			}
		},
		[videoPath, trimRegions, captionStylePreset, captionPositionPreset, pushState, t],
	);

	const handleSaveDiagnostic = useCallback(async () => {
		const result = await window.electronAPI.saveDiagnostic({
			error: exportError ?? "Manual diagnostic export",
			projectState: editorState,
			logs: [],
		});
		if (result.success) {
			toast.success("Diagnostic file saved");
		} else if (!result.canceled) {
			toast.error("Failed to save diagnostic file");
		}
	}, [exportError, editorState]);

	if (loading) {
		return (
			<div className="flex flex-col items-center justify-center h-screen bg-[#0b0c10] gap-4">
				{/* Animated spinner */}
				<div className="relative w-12 h-12">
					<div className="absolute inset-0 rounded-full border-2 border-white/10" />
					<div className="absolute inset-0 rounded-full border-2 border-t-[#e8ff47] border-r-transparent border-b-transparent border-l-transparent animate-spin" />
				</div>
				<p className="text-sm font-medium text-slate-300">{t("loadingVideo")}</p>
				<p className="text-xs text-slate-500">Setting up your workspace…</p>
			</div>
		);
	}
	if (error) {
		return (
			<div className="flex items-center justify-center h-screen bg-background">
				<div className="flex flex-col items-center gap-3">
					<div className="text-destructive">{error}</div>
					<button
						type="button"
						onClick={handleLoadProject}
						className="px-4 py-2 rounded-full bg-[#e8ff47] hover:bg-[#d9ff00] text-black text-xs font-extrabold cursor-pointer active:scale-95 transition-all"
					>
						{ts("project.load")}
					</button>
				</div>
			</div>
		);
	}

	return (
		<div
			className={`flex flex-col h-screen overflow-hidden selection:bg-white/20 transition-colors duration-200 ${
				isLight ? "bg-[#edf0f2] text-zinc-900" : "bg-[#0b0c10] text-zinc-200"
			}`}
		>
			<Dialog open={showNewRecordingDialog} onOpenChange={setShowNewRecordingDialog}>
				<DialogContent
					className={`sm:max-w-[425px] rounded-3xl p-6 gap-0 shadow-2xl transition-colors duration-200 ${
						isLight
							? "bg-[#ffffff] border-[#e4e4e7] text-[#18181b]"
							: "bg-[#0c0c0c] border-[#252525] text-[#e8e8e8]"
					}`}
					style={{ WebkitAppRegion: "no-drag" } as CSSProperties}
				>
					<DialogHeader className="mb-4">
						<DialogTitle
							className={`text-base font-extrabold leading-tight ${isLight ? "text-[#18181b]" : "text-[#e8e8e8]"}`}
						>
							{t("newRecording.title")}
						</DialogTitle>
						<DialogDescription className="text-xs text-[#888888] leading-relaxed">
							{t("newRecording.description")}
						</DialogDescription>
					</DialogHeader>
					<DialogFooter className="flex gap-2 sm:justify-end mt-4">
						<button
							type="button"
							onClick={() => setShowNewRecordingDialog(false)}
							className={`px-4 py-2 rounded-full font-bold text-xs transition-all cursor-pointer outline-none ${
								isLight
									? "bg-[#f4f4f5] hover:bg-[#e4e4e7] border border-[#e4e4e7] text-[#18181b]"
									: "bg-[#141414] hover:bg-[#202020] border border-[#252525] text-[#e8e8e8]"
							}`}
						>
							{t("newRecording.cancel")}
						</button>
						<button
							type="button"
							onClick={handleNewRecordingConfirm}
							style={{ backgroundColor: activeAccent.hex, color: activeAccent.textHex }}
							className="px-5 py-2 rounded-full text-xs font-extrabold cursor-pointer active:scale-95 transition-all hover:opacity-90 shadow-md outline-none"
						>
							{t("newRecording.confirm")}
						</button>
					</DialogFooter>
				</DialogContent>
			</Dialog>

			<Dialog open={showAutoCaptionsDialog} onOpenChange={setShowAutoCaptionsDialog}>
				<DialogContent
					className={`sm:max-w-md rounded-3xl p-6 gap-0 shadow-2xl transition-colors duration-200 ${
						isLight
							? "bg-[#ffffff] border-[#e4e4e7] text-[#18181b]"
							: "bg-[#0c0c0c] border-[#252525] text-[#e8e8e8]"
					}`}
					style={{ WebkitAppRegion: "no-drag" } as CSSProperties}
				>
					<DialogHeader className="mb-4">
						<DialogTitle
							className={`text-base font-extrabold leading-tight ${isLight ? "text-[#18181b]" : "text-[#e8e8e8]"}`}
						>
							{t("autoCaptions.dialogTitle")}
						</DialogTitle>
						<DialogDescription className="text-xs text-[#888888] leading-relaxed">
							{t("autoCaptions.dialogDescription")}
						</DialogDescription>
					</DialogHeader>
					<div className="grid gap-4 py-2">
						<div className="grid gap-2">
							<Label htmlFor="caption-min-words" className="text-xs font-semibold">
								{t("autoCaptions.minWords")}
							</Label>
							<Select
								value={String(captionWordsMin)}
								onValueChange={(v) => {
									const n = Number.parseInt(v, 10);
									setCaptionWordsMin(n);
									if (n > captionWordsMax) setCaptionWordsMax(n);
								}}
							>
								<SelectTrigger
									id="caption-min-words"
									className={`h-9 text-xs rounded-xl ${isLight ? "bg-[#f4f4f5] border-[#e4e4e7] text-[#18181b]" : "bg-[#141414] border-[#252525] text-[#e8e8e8]"}`}
								>
									<SelectValue />
								</SelectTrigger>
								<SelectContent
									className={
										isLight
											? "bg-white border-[#e4e4e7] text-[#18181b]"
											: "bg-[#0c0c0c] border-[#252525] text-[#e8e8e8]"
									}
								>
									{CAPTION_WORD_CHOICES.map((n) => (
										<SelectItem key={`min-${n}`} value={String(n)}>
											{t("autoCaptions.wordsCount", { count: String(n) })}
										</SelectItem>
									))}
								</SelectContent>
							</Select>
						</div>
						<div className="grid gap-2">
							<Label htmlFor="caption-max-words" className="text-xs font-semibold">
								{t("autoCaptions.maxWords")}
							</Label>
							<Select
								value={String(captionWordsMax)}
								onValueChange={(v) => {
									const n = Number.parseInt(v, 10);
									setCaptionWordsMax(n);
									if (n < captionWordsMin) setCaptionWordsMin(n);
								}}
							>
								<SelectTrigger
									id="caption-max-words"
									className={`h-9 text-xs rounded-xl ${isLight ? "bg-[#f4f4f5] border-[#e4e4e7] text-[#18181b]" : "bg-[#141414] border-[#252525] text-[#e8e8e8]"}`}
								>
									<SelectValue />
								</SelectTrigger>
								<SelectContent
									className={
										isLight
											? "bg-white border-[#e4e4e7] text-[#18181b]"
											: "bg-[#0c0c0c] border-[#252525] text-[#e8e8e8]"
									}
								>
									{CAPTION_WORD_CHOICES.map((n) => (
										<SelectItem key={`max-${n}`} value={String(n)}>
											{t("autoCaptions.wordsCount", { count: String(n) })}
										</SelectItem>
									))}
								</SelectContent>
							</Select>
						</div>
						<div className="grid gap-2">
							<Label htmlFor="caption-style-preset" className="text-xs font-semibold">
								Subtitle Style Preset
							</Label>
							<Select
								value={captionStylePreset}
								onValueChange={(v) => setCaptionStylePreset(v as CaptionStylePreset)}
							>
								<SelectTrigger
									id="caption-style-preset"
									className={`h-9 text-xs rounded-xl ${isLight ? "bg-[#f4f4f5] border-[#e4e4e7] text-[#18181b]" : "bg-[#141414] border-[#252525] text-[#e8e8e8]"}`}
								>
									<SelectValue />
								</SelectTrigger>
								<SelectContent
									className={
										isLight
											? "bg-white border-[#e4e4e7] text-[#18181b]"
											: "bg-[#0c0c0c] border-[#252525] text-[#e8e8e8]"
									}
								>
									<SelectItem value="filmora-neon">Filmora Studio Neon (#d4f933)</SelectItem>
									<SelectItem value="glass-pill">Frosted Glass Pill (High Contrast)</SelectItem>
									<SelectItem value="cinematic-outline">Cinematic Thick Outline</SelectItem>
									<SelectItem value="karaoke-pop">Karaoke Pop Highlighting</SelectItem>
								</SelectContent>
							</Select>
						</div>
						<div className="grid gap-2">
							<Label htmlFor="caption-position-preset" className="text-xs font-semibold">
								Subtitle Position
							</Label>
							<Select
								value={captionPositionPreset}
								onValueChange={(v) => setCaptionPositionPreset(v as CaptionPositionPreset)}
							>
								<SelectTrigger
									id="caption-position-preset"
									className={`h-9 text-xs rounded-xl ${isLight ? "bg-[#f4f4f5] border-[#e4e4e7] text-[#18181b]" : "bg-[#141414] border-[#252525] text-[#e8e8e8]"}`}
								>
									<SelectValue />
								</SelectTrigger>
								<SelectContent
									className={
										isLight
											? "bg-white border-[#e4e4e7] text-[#18181b]"
											: "bg-[#0c0c0c] border-[#252525] text-[#e8e8e8]"
									}
								>
									<SelectItem value="bottom">Bottom (Standard Video)</SelectItem>
									<SelectItem value="center">Center (Shorts & Reels)</SelectItem>
									<SelectItem value="top">Top (Header Banner)</SelectItem>
								</SelectContent>
							</Select>
						</div>
					</div>
					<DialogFooter className="gap-2 sm:gap-0 mt-4">
						<Button
							type="button"
							variant="outline"
							onClick={() => setShowAutoCaptionsDialog(false)}
							className={`rounded-full px-4 text-xs font-semibold ${isLight ? "border-[#e4e4e7] bg-[#f4f4f5] text-[#18181b] hover:bg-[#e4e4e7]" : "border-[#252525] bg-[#141414] text-[#e8e8e8] hover:bg-[#202020]"}`}
						>
							{t("autoCaptions.dialogCancel")}
						</Button>
						<Button
							type="button"
							disabled={isAutoCaptioning}
							onClick={() => {
								setShowAutoCaptionsDialog(false);
								void generateAutoCaptions(captionWordsMin, captionWordsMax);
							}}
							style={{ backgroundColor: activeAccent.hex, color: activeAccent.textHex }}
							className="font-extrabold rounded-full px-5 cursor-pointer active:scale-95 transition-all hover:opacity-90 shadow-md"
						>
							{t("autoCaptions.generate")}
						</Button>
					</DialogFooter>
				</DialogContent>
			</Dialog>

			<div
				className={`win-command-bar h-15 pt-2.5 pb-1.5 flex-shrink-0 border-b flex items-center justify-between px-4.5 z-50 backdrop-blur-2xl transition-colors duration-200 select-none ${
					isLight
						? "bg-white/85 border-black/[0.05] text-zinc-900 shadow-[0_4px_20px_-4px_rgba(0,0,0,0.03)]"
						: "bg-[#0e1017]/85 border-white/[0.06] text-zinc-100 shadow-[0_4px_24px_-4px_rgba(0,0,0,0.5)]"
				}`}
				style={{ WebkitAppRegion: "drag" } as CSSProperties}
			>
				{/* Brand Lockup (Left) */}
				<div
					className={`flex items-center gap-3 ${isMac ? "ml-16" : "ml-3.5"}`}
					style={{ WebkitAppRegion: "no-drag" } as CSSProperties}
				>
					<div className="flex items-center gap-2.5">
						<span
							className={`text-[13px] font-bold tracking-tight ${
								isLight ? "text-zinc-950" : "text-white"
							}`}
						>
							ocal screen
						</span>
						<span
							className={cn(
								"flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[9px] font-bold tracking-wider uppercase border shadow-2xs",
								isLight
									? "bg-zinc-100/80 border-black/[0.06] text-zinc-700"
									: "bg-white/[0.06] border-white/10 text-zinc-300",
							)}
						>
							<span
								className="w-1.5 h-1.5 rounded-full animate-pulse shadow-sm"
								style={{ backgroundColor: activeAccent.hex }}
							/>
							<span>Studio</span>
						</span>
					</div>

					{/* Active Project / Video Breadcrumb */}
					{videoPath && (
						<div className="flex items-center gap-1.5 pl-2.5 ml-1 border-l border-black/[0.06] dark:border-white/[0.08]">
							<div
								className={cn(
									"flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-xs font-semibold max-w-[240px] truncate shadow-2xs transition-colors",
									isLight
										? "bg-zinc-100/70 border-black/[0.05] text-zinc-700"
										: "bg-white/[0.04] border-white/[0.07] text-zinc-300",
								)}
								title={currentProjectPath || videoSourcePath || ""}
							>
								<Film size={11} className="text-zinc-400 shrink-0" />
								<span className="truncate">
									{(currentProjectPath || videoSourcePath || "").split(/[\\/]/).pop()}
								</span>
							</div>
						</div>
					)}
				</div>

				{/* Actions & Controls (Right) - Unified Segmented Glass Docks */}
				<div
					className={`flex items-center gap-2.5 ${isWin ? "mr-36" : ""}`}
					style={{ WebkitAppRegion: "no-drag" } as CSSProperties}
				>
					{/* Dock 1: Primary Workspace Actions Dock */}
					<div
						className={cn(
							"flex items-center p-0.5 rounded-full border backdrop-blur-xl shadow-2xs transition-colors",
							isLight
								? "bg-zinc-100/80 border-black/[0.06]"
								: "bg-white/[0.04] border-white/[0.08]",
						)}
					>
						{/* Recorder Button */}
						<button
							type="button"
							onClick={() => setShowNewRecordingDialog(true)}
							title={t("newRecording.title") || "Return to Recorder"}
							className={cn(
								"flex items-center gap-1.5 h-7 px-3 rounded-full text-xs font-semibold transition-all cursor-pointer active:scale-95",
								isLight
									? "text-zinc-700 hover:text-zinc-950 hover:bg-white shadow-2xs"
									: "text-zinc-300 hover:text-white hover:bg-white/10",
							)}
						>
							<Video size={12.5} style={{ color: activeAccent.hex }} />
							<span className="hidden sm:inline">Recorder</span>
						</button>

						{/* Segment Divider */}
						<span className={cn("w-px h-3 mx-0.5", isLight ? "bg-black/10" : "bg-white/10")} />

						{/* Open Project / Video */}
						<button
							type="button"
							onClick={handleLoadProject}
							title={ts("project.load") || "Load Project"}
							className={cn(
								"flex items-center gap-1.5 h-7 px-3 rounded-full text-xs font-semibold transition-all cursor-pointer active:scale-95",
								isLight
									? "text-zinc-700 hover:text-zinc-950 hover:bg-white shadow-2xs"
									: "text-zinc-300 hover:text-white hover:bg-white/10",
							)}
						>
							<FolderOpen size={12.5} />
							<span className="hidden sm:inline">Open</span>
						</button>

						{/* Save (Only if video loaded) */}
						{videoPath && (
							<>
								<span className={cn("w-px h-3 mx-0.5", isLight ? "bg-black/10" : "bg-white/10")} />
								<button
									type="button"
									onClick={handleSaveProject}
									title={ts("project.save") || "Save Project"}
									className={cn(
										"flex items-center gap-1.5 h-7 px-3 rounded-full text-xs font-semibold transition-all cursor-pointer active:scale-95",
										isLight
											? "text-zinc-700 hover:text-zinc-950 hover:bg-white shadow-2xs"
											: "text-zinc-300 hover:text-white hover:bg-white/10",
									)}
								>
									<Save size={12.5} />
									<span>Save</span>
								</button>

								{/* Crop Tool */}
								<span className={cn("w-px h-3 mx-0.5", isLight ? "bg-black/10" : "bg-white/10")} />
								<button
									type="button"
									onClick={() => setShowCropModal(true)}
									title="Crop Video"
									className={cn(
										"flex items-center gap-1.5 h-7 px-3 rounded-full text-xs font-semibold transition-all cursor-pointer active:scale-95",
										cropRegion
											? isLight
												? "bg-zinc-200 text-zinc-950 font-bold border border-zinc-300 shadow-2xs"
												: "bg-white/15 text-white font-bold border border-white/20"
											: isLight
												? "text-zinc-700 hover:text-zinc-950 hover:bg-white shadow-2xs"
												: "text-zinc-300 hover:text-white hover:bg-white/10",
									)}
								>
									<Crop size={12.5} />
									<span>Crop</span>
								</button>
							</>
						)}

						{/* Layout Switcher (Only if video loaded) */}
						{videoPath && (
							<>
								<span className={cn("w-px h-3 mx-0.5", isLight ? "bg-black/10" : "bg-white/10")} />
								<DropdownMenu>
									<DropdownMenuTrigger asChild>
										<button
											type="button"
											title={`Layout Mode: ${
												layoutMode === "auto"
													? `Auto (${effectiveIsPortraitLayout ? "Portrait Pro" : "Standard"})`
													: layoutMode === "portrait-pro"
														? "Portrait Pro (Max View)"
														: "Standard"
											}`}
											className={cn(
												"flex h-7 items-center gap-1.5 px-2.5 rounded-full transition-all cursor-pointer text-xs font-semibold outline-none active:scale-95",
												isLight
													? "text-zinc-700 hover:text-zinc-950 hover:bg-white shadow-2xs"
													: "text-zinc-300 hover:text-white hover:bg-white/10",
											)}
										>
											{effectiveIsPortraitLayout ? (
												<Columns2 size={12} style={{ color: activeAccent.hex }} />
											) : (
												<Rows3 size={12} style={{ color: activeAccent.hex }} />
											)}
											<span className="text-[11px] font-bold">
												{layoutMode === "auto"
													? effectiveIsPortraitLayout
														? "Portrait"
														: "Standard"
													: layoutMode === "portrait-pro"
														? "Portrait"
														: "Standard"}
											</span>
											<ChevronDown size={10} className="opacity-60" />
										</button>
									</DropdownMenuTrigger>
									<DropdownMenuContent
										align="end"
										className={cn(
											"min-w-[210px] rounded-2xl p-1.5 border z-50 transition-all",
											isLight
												? "bg-white border-zinc-200 text-zinc-900 shadow-lg"
												: "bg-[#0e0f14] border-white/10 text-zinc-100 shadow-2xl",
										)}
									>
										<DropdownMenuItem
											onClick={() => setLayoutMode("auto")}
											className={cn(
												"flex items-center justify-between px-3 py-2 text-xs font-semibold rounded-xl cursor-pointer transition-all my-0.5",
												layoutMode === "auto" &&
													(isLight ? "bg-zinc-100 font-bold" : "bg-white/10 font-bold"),
											)}
										>
											<div className="flex items-center gap-2">
												<LayoutGrid size={13} style={{ color: activeAccent.hex }} />
												<span>Auto ({isPortrait ? "Portrait Pro" : "Standard"})</span>
											</div>
											{layoutMode === "auto" && (
												<Check size={13} style={{ color: activeAccent.hex }} />
											)}
										</DropdownMenuItem>
										<DropdownMenuItem
											onClick={() => setLayoutMode("portrait-pro")}
											className={cn(
												"flex items-center justify-between px-3 py-2 text-xs font-semibold rounded-xl cursor-pointer transition-all my-0.5",
												layoutMode === "portrait-pro" &&
													(isLight ? "bg-zinc-100 font-bold" : "bg-white/10 font-bold"),
											)}
										>
											<div className="flex items-center gap-2">
												<Columns2 size={13} style={{ color: activeAccent.hex }} />
												<span>Portrait Pro (Max View)</span>
											</div>
											{layoutMode === "portrait-pro" && (
												<Check size={13} style={{ color: activeAccent.hex }} />
											)}
										</DropdownMenuItem>
										<DropdownMenuItem
											onClick={() => setLayoutMode("landscape-stack")}
											className={cn(
												"flex items-center justify-between px-3 py-2 text-xs font-semibold rounded-xl cursor-pointer transition-all my-0.5",
												layoutMode === "landscape-stack" &&
													(isLight ? "bg-zinc-100 font-bold" : "bg-white/10 font-bold"),
											)}
										>
											<div className="flex items-center gap-2">
												<Rows3 size={13} style={{ color: activeAccent.hex }} />
												<span>Standard Stacked</span>
											</div>
											{layoutMode === "landscape-stack" && (
												<Check size={13} style={{ color: activeAccent.hex }} />
											)}
										</DropdownMenuItem>
									</DropdownMenuContent>
								</DropdownMenu>
							</>
						)}
					</div>

					{/* Dock 2: Utility, Profile & Preferences Dock */}
					<div
						className={cn(
							"flex items-center gap-1 p-0.5 rounded-full border backdrop-blur-xl shadow-2xs transition-colors",
							isLight
								? "bg-zinc-100/80 border-black/[0.06]"
								: "bg-white/[0.04] border-white/[0.08]",
						)}
					>
						{/* Theme Mode Toggle (Sun / Moon) */}
						<button
							type="button"
							onClick={toggleThemeMode}
							title={isLight ? "Switch to Dark Mode" : "Switch to Light Mode"}
							className={cn(
								"flex h-7 w-7 items-center justify-center rounded-full transition-all cursor-pointer active:scale-90",
								isLight
									? "text-zinc-600 hover:text-zinc-950 hover:bg-white shadow-2xs"
									: "text-zinc-400 hover:text-white hover:bg-white/10",
							)}
						>
							{isLight ? (
								<Moon size={12.5} />
							) : (
								<Sun size={12.5} style={{ color: activeAccent.hex }} />
							)}
						</button>

						{/* Accent Color Picker Popover */}
						<div className="relative">
							<button
								type="button"
								onClick={() => setShowAccentPicker((prev) => !prev)}
								title="Select Accent Color"
								className={cn(
									"flex h-7 items-center gap-1.5 px-2 rounded-full transition-all cursor-pointer active:scale-95",
									isLight
										? "text-zinc-700 hover:text-zinc-950 hover:bg-white shadow-2xs"
										: "text-zinc-300 hover:text-white hover:bg-white/10",
								)}
							>
								<div
									className="h-2.5 w-2.5 rounded-full shadow-2xs"
									style={{ backgroundColor: activeAccent.hex }}
								/>
								<span className="text-[9.5px] font-extrabold uppercase tracking-wider">
									{accentColor}
								</span>
							</button>

							{showAccentPicker && (
								<>
									<div className="fixed inset-0 z-40" onClick={() => setShowAccentPicker(false)} />
									<div
										className={`absolute right-0 top-9 z-50 w-[208px] p-3 rounded-[24px] border shadow-2xl ${
											isLight
												? "bg-white border-black/[0.06] text-zinc-900 shadow-zinc-300/60"
												: "bg-[#0e0f14] border-white/10 text-white shadow-black/80"
										}`}
									>
										<div className="grid grid-cols-6 gap-2 place-items-center">
											{(Object.keys(ACCENT_COLOR_MAP) as AccentColor[]).map((colKey) => {
												const colData = ACCENT_COLOR_MAP[colKey];
												const isSelected = accentColor === colKey;
												return (
													<button
														key={colKey}
														type="button"
														onClick={() => selectAccentColor(colKey)}
														title={colData.label}
														className={`h-6 w-6 rounded-full shrink-0 transition-all duration-150 hover:scale-110 flex items-center justify-center cursor-pointer relative ${
															isSelected
																? isLight
																	? "ring-2 ring-zinc-900 ring-offset-2 ring-offset-white scale-105 shadow-sm"
																	: "ring-2 ring-white ring-offset-2 ring-offset-[#0e0f14] scale-105 shadow-md"
																: "hover:opacity-90"
														}`}
														style={{ backgroundColor: colData.hex }}
													>
														{isSelected && (
															<Check size={11} strokeWidth={3} style={{ color: colData.textHex }} />
														)}
													</button>
												);
											})}
										</div>
									</div>
								</>
							)}
						</div>

						{/* Settings Button */}
						<button
							type="button"
							onClick={() => setShowSettingsDialog(true)}
							title="Studio Settings"
							className={cn(
								"flex h-7 w-7 items-center justify-center rounded-full transition-all cursor-pointer active:scale-90",
								isLight
									? "text-zinc-600 hover:text-zinc-950 hover:bg-white shadow-2xs"
									: "text-zinc-400 hover:text-white hover:bg-white/10",
							)}
						>
							<Settings size={12.5} />
						</button>

						{/* Segment Divider */}
						<span className={cn("w-px h-3.5 mx-0.5", isLight ? "bg-black/10" : "bg-white/10")} />

						{/* Language Selector Dropdown */}
						<DropdownMenu>
							<DropdownMenuTrigger asChild>
								<button
									type="button"
									className={cn(
										"flex items-center gap-1 h-7 px-2.5 rounded-full transition-all text-[11px] font-semibold cursor-pointer outline-none active:scale-95",
										isLight
											? "text-zinc-700 hover:text-zinc-950 hover:bg-white shadow-2xs"
											: "text-zinc-300 hover:text-white hover:bg-white/10",
									)}
								>
									<Languages size={12} className="text-zinc-400" />
									<span>{getLocaleName(locale)}</span>
									<ChevronDown size={9} className="opacity-60" />
								</button>
							</DropdownMenuTrigger>
							<DropdownMenuContent
								align="end"
								className={cn(
									"min-w-[180px] max-h-[290px] overflow-y-auto custom-scrollbar rounded-2xl p-1.5 border z-50 backdrop-blur-3xl shadow-2xl transition-all",
									isLight
										? "bg-white/95 border-zinc-200/80 text-zinc-900 shadow-zinc-900/10"
										: "bg-[#0c0d12]/95 border-white/10 text-zinc-100 shadow-2xl shadow-black/80",
								)}
							>
								{availableLocales.map((loc) => {
									const isSelected = loc === locale;
									return (
										<DropdownMenuItem
											key={loc}
											onClick={() => setLocale(loc)}
											className={cn(
												"flex items-center justify-between px-3 py-2 text-xs font-semibold rounded-xl cursor-pointer transition-all my-0.5",
												isSelected
													? isLight
														? "bg-zinc-100 font-bold"
														: "bg-white/10 font-bold"
													: isLight
														? "hover:bg-zinc-50"
														: "hover:bg-white/5",
											)}
											style={{ color: isSelected ? activeAccent.hex : undefined }}
										>
											<span>{getLocaleName(loc)}</span>
											{isSelected && <Check size={12} style={{ color: activeAccent.hex }} />}
										</DropdownMenuItem>
									);
								})}
							</DropdownMenuContent>
						</DropdownMenu>

						{/* 3.2.0 Interactive Feature Guide Button */}
						<button
							type="button"
							onClick={() => setShowFeatureTutorial(true)}
							title="Ocal Screen 3.2.0 Interactive Feature Guide"
							className={cn(
								"flex items-center gap-1.5 h-7 px-2.5 rounded-full font-semibold text-xs cursor-pointer border select-none transition-all shadow-xs",
								isLight
									? "bg-white hover:bg-zinc-100 text-zinc-900 border-zinc-300"
									: "bg-zinc-800 hover:bg-zinc-700 text-zinc-100 border-zinc-700",
							)}
						>
							<Sparkles size={12} className="text-amber-400" />
							<span>Tour</span>
							<span
								className="text-[9px] font-black px-1.5 py-0.5 rounded-full leading-none shadow-xs"
								style={{ backgroundColor: activeAccent.hex, color: activeAccent.textHex }}
							>
								3.2
							</span>
						</button>

						{/* Segment Divider */}
						<span className={cn("w-px h-3.5 mx-0.5", isLight ? "bg-black/10" : "bg-white/10")} />

						{/* User Profile Badge */}
						<div
							className={cn(
								"studio-profile flex h-7 items-center gap-1.5 pl-1 pr-2 rounded-full transition-all cursor-default select-none",
								isLight ? "text-zinc-800" : "text-zinc-200",
							)}
						>
							<div
								className="flex h-5 w-5 items-center justify-center rounded-full font-black text-[9.5px] shadow-2xs"
								style={{ backgroundColor: activeAccent.hex, color: activeAccent.textHex }}
							>
								{userName[0]?.toUpperCase() || "U"}
							</div>
							<span className="text-[11px] font-bold truncate max-w-[70px]">{userName}</span>
						</div>

						{/* Filmora Primary Export Button */}
						{videoPath && (
							<button
								id="tour-export-button"
								type="button"
								onClick={handleOpenExportDialog}
								title="Export Video"
								className="win-export-button flex items-center gap-1.5 h-7 px-3.5 rounded-full font-bold text-xs bg-[#00e59b] hover:bg-[#00c988] text-black shadow-[0_0_12px_rgba(0,229,155,0.4)] transition-all cursor-pointer active:scale-95 ml-1"
							>
								<Upload size={12.5} className="stroke-[2.5]" />
								<span>Export</span>
							</button>
						)}
					</div>
				</div>
			</div>

			{/* Empty state shown when no video is loaded */}
			{!videoPath && (
				<div className="flex-1 min-h-0 relative">
					<EditorEmptyState
						themeMode={themeMode}
						accentColor={accentColor}
						userName={userName}
						onVideoImported={(path) => {
							const url = toFileUrl(path);
							setVideoPath(url);
							setVideoSourcePath(path);
							setWebcamVideoPath(null);
							setWebcamVideoSourcePath(null);
							saveMediaAsset({
								name: getFileNameForDiagnostics(path),
								path,
								url,
								type: "video",
							});
						}}
						onProjectOpened={async (project, path) => {
							const restored = await applyLoadedProject(project, path);
							if (!restored) {
								toast.error(t("project.invalidFormat"));
							}
						}}
						onStartRecording={() => {
							window.electronAPI.startNewRecording();
						}}
					/>
				</div>
			)}

			{videoPath && (
				<div className="editor-workspace flex-1 min-h-0 relative">
					{effectiveIsPortraitLayout ? (
						/* Portrait Pro Mode: Left Full-Height Maximized Video Preview, Right Stacked Inspector & Timeline */
						<PanelGroup direction="horizontal" className="gap-2 min-h-0">
							{/* Left: Full Height 9:16 Portrait Preview Deck (Maximum Viewable Height) */}
							<Panel defaultSize={42} minSize={26} maxSize={65} className="min-w-[300px]">
								<div
									id="tour-preview-deck"
									ref={playerContainerRef}
									className={
										isFullscreen
											? "fixed inset-0 z-[99999] w-full h-full flex flex-col items-center justify-center bg-[#09090b]"
											: `editor-preview-panel w-full h-full flex flex-col items-center justify-between overflow-hidden relative transition-colors ${
													isLight ? "bg-[#f4f4f5]" : "bg-[#08080a]"
												}`
									}
								>
									{/* Video preview: takes maximum vertical space */}
									<div className="w-full min-h-0 flex justify-center items-center flex-1 p-3 md:p-4">
										<div
											className="relative flex justify-center items-center w-auto h-full max-w-full box-border rounded-2xl overflow-hidden shadow-2xl transition-all duration-300 ring-1 ring-white/10"
											style={{
												aspectRatio:
													aspectRatio === "native"
														? getNativeAspectRatioValue(
																videoPlaybackRef.current?.video?.videoWidth ||
																	DEFAULT_SOURCE_DIMENSIONS.width,
																videoPlaybackRef.current?.video?.videoHeight ||
																	DEFAULT_SOURCE_DIMENSIONS.height,
																cropRegion,
															)
														: getAspectRatioValue(aspectRatio),
											}}
										>
											<VideoPlayback
												key={`${videoPath || "no-video"}:${webcamVideoPath || "no-webcam"}`}
												aspectRatio={aspectRatio}
												ref={videoPlaybackRef}
												videoPath={videoPath || ""}
												webcamVideoPath={webcamVideoPath || undefined}
												videoLayers={videoLayers}
												webcamLayoutPreset={webcamLayoutPreset}
												webcamMaskShape={webcamMaskShape}
												webcamMirrored={webcamMirrored}
												webcamReactiveZoom={webcamReactiveZoom}
												webcamSizePreset={webcamSizePreset}
												webcamPosition={webcamPosition}
												onWebcamPositionChange={(pos) => updateState({ webcamPosition: pos })}
												onWebcamPositionDragEnd={commitState}
												onDurationChange={setDuration}
												onTimeUpdate={setCurrentTime}
												currentTime={currentTime}
												audioSettings={audioSettings}
												backgroundAudioUrl={backgroundAudioUrl}
												trackMuted={trackMuted}
												onPlayStateChange={setIsPlaying}
												onError={setError}
												wallpaper={wallpaper}
												zoomRegions={zoomRegions}
												selectedZoomId={selectedZoomId}
												onSelectZoom={handleSelectZoom}
												onZoomFocusChange={handleZoomFocusChange}
												onZoomFocusDragEnd={commitState}
												isPlaying={isPlaying}
												showShadow={shadowIntensity > 0}
												shadowIntensity={shadowIntensity}
												showBlur={showBlur}
												motionBlurAmount={motionBlurAmount}
												borderRadius={borderRadius}
												padding={padding}
												cropRegion={cropRegion}
												cursorRecordingData={cursorRecordingData}
												trimRegions={trimRegions}
												onTrimDelete={handleTrimDelete}
												onKeepBlankScreen={handleKeepBlankScreen}
												speedRegions={speedRegions}
												annotationRegions={annotationOnlyRegions}
												selectedAnnotationId={selectedAnnotationId}
												onSelectAnnotation={handleSelectAnnotation}
												onAnnotationPositionChange={handleAnnotationPositionChange}
												onAnnotationSizeChange={handleAnnotationSizeChange}
												blurRegions={blurRegions}
												selectedBlurId={selectedBlurId}
												onSelectBlur={handleSelectBlur}
												onBlurPositionChange={handleAnnotationPositionChange}
												onBlurSizeChange={handleAnnotationSizeChange}
												onBlurDataChange={handleBlurDataPreviewChange}
												onBlurDataCommit={commitState}
												cursorTelemetry={cursorTelemetry}
												cursorClickTimestamps={cursorClickTimestamps}
												showCursor={effectiveShowCursor}
												cursorSize={cursorSize}
												cursorSmoothing={cursorSmoothing}
												cursorMotionBlur={cursorMotionBlur}
												cursorClickBounce={cursorClickBounce}
												cursorClipToBounds={cursorClipToBounds}
												cursorTheme={cursorTheme}
												colorFilterPreset={colorFilterPreset}
												brightness={brightness}
												contrast={contrast}
												saturation={saturation}
												vignette={vignette}
												cursorSpotlight={cursorSpotlight}
												cursorSpotlightRadius={cursorSpotlightRadius}
												cursorTrackingMode={cursorTrackingMode}
												clickRipple={clickRipple}
												isPreviewingZoom={isPreviewingZoom}
											/>
										</div>
									</div>

									{/* Playback Controls (compact inside vertical card) */}
									<div className="w-full flex justify-center items-center flex-shrink-0 px-3 pt-1 pb-5">
										<div className="w-full max-w-[500px]">
											<PlaybackControls
												isPlaying={isPlaying}
												currentTime={currentTime}
												duration={duration}
												isFullscreen={isFullscreen}
												onToggleFullscreen={toggleFullscreen}
												onTogglePlayPause={togglePlayPause}
												onSeek={handleSeek}
											/>
										</div>
									</div>
								</div>
							</Panel>

							<PanelResizeHandle className="editor-resize-handle-col group cursor-col-resize px-0.5 flex items-center justify-center">
								<div
									className="w-1 h-10 bg-white/20 rounded-full transition-all group-hover:h-14 group-hover:bg-white/40"
									style={{ backgroundColor: isLight ? "rgba(0,0,0,0.15)" : undefined }}
								/>
							</PanelResizeHandle>

							{/* Right: Stacked Settings Inspector & Timeline */}
							<Panel defaultSize={58} minSize={35} className="min-w-[380px]">
								<PanelGroup direction="vertical" className="gap-2 min-h-0">
									{/* Top Right: Settings & Inspector Panel */}
									<Panel defaultSize={52} minSize={28} maxSize={72} className="min-h-[220px]">
										<div
											id="tour-inspector-deck"
											className="editor-inspector-shell min-w-0 h-full overflow-hidden"
										>
											<SettingsPanel
												selected={wallpaper}
												onWallpaperChange={(w) => pushState({ wallpaper: w })}
												videoPath={videoPath}
												videoDuration={duration}
												currentTime={currentTime}
												onImportMedia={() => setShowAssetManager(true)}
												projectAssets={activeProjectAssets}
												onImportAsset={handleImportProjectAsset}
												onDeleteAsset={handleDeleteProjectAsset}
												onSelectAudioPreset={handleSelectAudioPreset}
												onSelectTitlePreset={(titlePreset: TitlePreset) => {
													handleAddAnnotationWithText(
														titlePreset.text || titlePreset.title,
														titlePreset,
													);
												}}
												onSelectEffectPreset={(effectPreset: EffectPreset) => {
													if (effectPreset.id === "blur") {
														pushState({ showBlur: !showBlur });
														toast.info("Toggled Studio Blur effect");
													} else if (effectPreset.id === "spotlight") {
														pushState({ cursorSpotlight: !cursorSpotlight });
														toast.info("Toggled Spotlight Glow");
													} else if (effectPreset.id === "zoom") {
														const curMs = Math.round(currentTime * 1000);
														handleZoomAdded({
															start: curMs,
															end: Math.min(Math.round(duration * 1000), curMs + 2000),
														});
													}
												}}
												audioTrackName={audioTrackName}
												audioSettings={audioSettings}
												onAudioSettingsChange={setAudioSettings}
												onResetAudioSettings={() => {
													setAudioSettings(DEFAULT_AUDIO_SETTINGS);
													toast.info("Audio settings reset to default");
												}}
												selectedAudioId={selectedAudioId}
												initialPanelMode={inspectorPanelMode}
												selectedZoomDepth={
													selectedZoomId
														? zoomRegions.find((z) => z.id === selectedZoomId)?.depth
														: null
												}
												onZoomDepthChange={(depth) =>
													selectedZoomId && handleZoomDepthChange(depth)
												}
												selectedZoomCustomScale={
													selectedZoomId
														? (zoomRegions.find((z) => z.id === selectedZoomId)?.customScale ??
															null)
														: null
												}
												onZoomCustomScaleChange={handleZoomCustomScaleChange}
												onZoomCustomScaleCommit={handleZoomCustomScaleCommit}
												onZoomPreviewStart={() => setIsPreviewingZoom(true)}
												onZoomPreviewEnd={() => setIsPreviewingZoom(false)}
												selectedZoomFocusMode={
													selectedZoomId
														? (zoomRegions.find((z) => z.id === selectedZoomId)?.focusMode ??
															"manual")
														: null
												}
												onZoomFocusModeChange={(mode) =>
													selectedZoomId && handleZoomFocusModeChange(mode)
												}
												focusModeLocked={autoFocusAll}
												selectedZoomFocus={
													selectedZoomId
														? (zoomRegions.find((z) => z.id === selectedZoomId)?.focus ?? null)
														: null
												}
												onZoomFocusCoordinateChange={(focus) =>
													selectedZoomId && handleZoomFocusChange(selectedZoomId, focus)
												}
												onZoomFocusCoordinateCommit={commitState}
												hasCursorTelemetry={cursorTelemetry.length > 0}
												selectedZoomId={selectedZoomId}
												onZoomDelete={handleZoomDelete}
												selectedZoomRotationPreset={
													selectedZoomId
														? (zoomRegions.find((z) => z.id === selectedZoomId)?.rotationPreset ??
															null)
														: null
												}
												onZoomRotationPresetChange={handleZoomRotationPresetChange}
												selectedTrimId={selectedTrimId}
												onTrimDelete={handleTrimDelete}
												shadowIntensity={shadowIntensity}
												onShadowChange={(v) => updateState({ shadowIntensity: v })}
												onShadowCommit={commitState}
												showBlur={showBlur}
												onBlurChange={(v) => pushState({ showBlur: v })}
												showTrimWaveform={showTrimWaveform}
												onTrimWaveformChange={(v) => pushState({ showTrimWaveform: v })}
												motionBlurAmount={motionBlurAmount}
												onMotionBlurChange={(v) => updateState({ motionBlurAmount: v })}
												onMotionBlurCommit={commitState}
												borderRadius={borderRadius}
												onBorderRadiusChange={(v) => updateState({ borderRadius: v })}
												onBorderRadiusCommit={commitState}
												padding={padding}
												onPaddingChange={(v) => updateState({ padding: v })}
												onPaddingCommit={commitState}
												cropRegion={cropRegion}
												onCropChange={(r) => pushState({ cropRegion: r })}
												colorFilterPreset={colorFilterPreset}
												onColorFilterPresetChange={handleColorFilterPresetChange}
												brightness={brightness}
												onBrightnessChange={(v) => updateState({ brightness: v })}
												onBrightnessCommit={commitState}
												contrast={contrast}
												onContrastChange={(v) => updateState({ contrast: v })}
												onContrastCommit={commitState}
												saturation={saturation}
												onSaturationChange={(v) => updateState({ saturation: v })}
												onSaturationCommit={commitState}
												vignette={vignette}
												onVignetteChange={(v) => updateState({ vignette: v })}
												onVignetteCommit={commitState}
												cursorSpotlight={cursorSpotlight}
												onCursorSpotlightChange={(v) => pushState({ cursorSpotlight: v })}
												cursorSpotlightRadius={cursorSpotlightRadius}
												onCursorSpotlightRadiusChange={(v) =>
													updateState({ cursorSpotlightRadius: v })
												}
												onCursorSpotlightRadiusCommit={commitState}
												clickRipple={clickRipple}
												onClickRippleChange={(v) => pushState({ clickRipple: v })}
												aspectRatio={aspectRatio}
												hasWebcam={Boolean(webcamVideoPath)}
												webcamLayoutPreset={webcamLayoutPreset}
												onWebcamLayoutPresetChange={(preset) =>
													pushState({
														webcamLayoutPreset: preset,
														webcamPosition: preset === "picture-in-picture" ? webcamPosition : null,
													})
												}
												webcamMaskShape={webcamMaskShape}
												onWebcamMaskShapeChange={(shape) => pushState({ webcamMaskShape: shape })}
												webcamMirrored={webcamMirrored}
												webcamReactiveZoom={webcamReactiveZoom}
												onWebcamMirroredChange={(mirrored) =>
													pushState({ webcamMirrored: mirrored })
												}
												onWebcamReactiveZoomChange={(reactive) =>
													pushState({ webcamReactiveZoom: reactive })
												}
												webcamSizePreset={webcamSizePreset}
												onWebcamSizePresetChange={(v) => updateState({ webcamSizePreset: v })}
												onWebcamSizePresetCommit={commitState}
												videoElement={videoPlaybackRef.current?.video || null}
												exportQuality={exportQuality}
												onExportQualityChange={setExportQuality}
												exportFormat={exportFormat}
												onExportFormatChange={setExportFormat}
												gifFrameRate={gifFrameRate}
												onGifFrameRateChange={setGifFrameRate}
												gifLoop={gifLoop}
												onGifLoopChange={setGifLoop}
												gifSizePreset={gifSizePreset}
												onGifSizePresetChange={setGifSizePreset}
												gifOutputDimensions={calculateOutputDimensions(
													calculateEffectiveSourceDimensions(
														videoPlaybackRef.current?.video?.videoWidth ||
															DEFAULT_SOURCE_DIMENSIONS.width,
														videoPlaybackRef.current?.video?.videoHeight ||
															DEFAULT_SOURCE_DIMENSIONS.height,
														cropRegion,
													).width,
													calculateEffectiveSourceDimensions(
														videoPlaybackRef.current?.video?.videoWidth ||
															DEFAULT_SOURCE_DIMENSIONS.width,
														videoPlaybackRef.current?.video?.videoHeight ||
															DEFAULT_SOURCE_DIMENSIONS.height,
														cropRegion,
													).height,
													gifSizePreset,
													GIF_SIZE_PRESETS,
													aspectRatio === "native"
														? getNativeAspectRatioValue(
																videoPlaybackRef.current?.video?.videoWidth ||
																	DEFAULT_SOURCE_DIMENSIONS.width,
																videoPlaybackRef.current?.video?.videoHeight ||
																	DEFAULT_SOURCE_DIMENSIONS.height,
																cropRegion,
															)
														: getAspectRatioValue(aspectRatio),
												)}
												onExport={handleOpenExportDialog}
												onExportPanelOpen={() => {
													setSelectedZoomId(null);
													setSelectedTrimId(null);
													setSelectedSpeedId(null);
												}}
												selectedAnnotationId={selectedAnnotationId}
												annotationRegions={annotationOnlyRegions}
												onAnnotationContentChange={handleAnnotationContentChange}
												onAnnotationTypeChange={handleAnnotationTypeChange}
												onAnnotationStyleChange={handleAnnotationStyleChange}
												onAnnotationFigureDataChange={handleAnnotationFigureDataChange}
												onAnnotationDuplicate={handleAnnotationDuplicate}
												onAnnotationDelete={handleAnnotationDelete}
												selectedBlurId={selectedBlurId}
												blurRegions={blurRegions}
												onBlurDataChange={handleBlurDataPanelChange}
												onBlurDataCommit={commitState}
												onBlurDelete={handleAnnotationDelete}
												selectedSpeedId={selectedSpeedId}
												selectedSpeedValue={
													selectedSpeedId
														? (speedRegions.find((r) => r.id === selectedSpeedId)?.speed ?? null)
														: null
												}
												onSpeedChange={handleSpeedChange}
												onSpeedDelete={handleSpeedDelete}
												unsavedExport={unsavedExport}
												onSaveUnsavedExport={handleSaveUnsavedExport}
												onSaveDiagnostic={handleSaveDiagnostic}
												showCursor={showCursor}
												onShowCursorChange={setShowCursor}
												cursorSize={cursorSize}
												onCursorSizeChange={setCursorSize}
												cursorSmoothing={cursorSmoothing}
												onCursorSmoothingChange={setCursorSmoothing}
												cursorMotionBlur={cursorMotionBlur}
												onCursorMotionBlurChange={setCursorMotionBlur}
												cursorClickBounce={cursorClickBounce}
												onCursorClickBounceChange={setCursorClickBounce}
												cursorClipToBounds={cursorClipToBounds}
												onCursorClipToBoundsChange={setCursorClipToBounds}
												cursorTheme={cursorTheme}
												onCursorThemeChange={setCursorTheme}
												hasCursorData={
													cursorTelemetry.length > 0 ||
													hasNativeCursorRecordingData(cursorRecordingData)
												}
												showCursorSettings={showCursorSettings}
												videoLayers={videoLayers}
												onAddVideoLayer={handleAddVideoLayer}
												onUpdateVideoLayer={handleUpdateVideoLayer}
												onDeleteVideoLayer={handleDeleteVideoLayer}
												autoZoomEnabled={autoZoomEnabled}
												onToggleAutoZoom={handleToggleAutoZoom}
												onGenerateAIZooms={handleGenerateAIZooms}
												onClearAutoZooms={handleClearAutoZooms}
												autoZoomIntensity={autoZoomIntensity}
												onAutoZoomIntensityChange={setAutoZoomIntensity}
												autoZoomFraming={autoZoomFraming}
												onAutoZoomFramingChange={setAutoZoomFraming}
												autoFocusAll={autoFocusAll}
												onToggleAutoFocusAll={handleToggleAutoFocusAll}
												cursorTrackingMode={cursorTrackingMode}
												onCursorTrackingModeChange={setCursorTrackingMode}
												cursorSnapToClicks={cursorSnapToClicks}
												onCursorSnapToClicksChange={setCursorSnapToClicks}
											/>
										</div>
									</Panel>

									<PanelResizeHandle className="editor-resize-handle group cursor-row-resize py-0.5 flex items-center justify-center">
										<div
											className="w-10 h-1 bg-white/20 rounded-full transition-all group-hover:w-16 group-hover:bg-white/40"
											style={{ backgroundColor: isLight ? "rgba(0,0,0,0.15)" : undefined }}
										/>
									</PanelResizeHandle>

									{/* Bottom Right: Timeline Editor & Tracks */}
									<Panel defaultSize={48} minSize={28} className="min-h-[220px]">
										<div
											id="tour-timeline-deck"
											className="editor-timeline-panel h-full overflow-hidden flex flex-col"
										>
											<TimelineEditor
												videoDuration={duration}
												currentTime={currentTime}
												onSeek={handleSeek}
												zoomRegions={zoomRegions}
												onZoomAdded={handleZoomAdded}
												autoZoomEnabled={autoZoomEnabled}
												onToggleAutoZoom={handleToggleAutoZoom}
												onGenerateAIZooms={handleGenerateAIZooms}
												autoFocusAll={autoFocusAll}
												onToggleAutoFocusAll={handleToggleAutoFocusAll}
												onZoomSpanChange={handleZoomSpanChange}
												onZoomDelete={handleZoomDelete}
												selectedZoomId={selectedZoomId}
												onSelectZoom={handleSelectZoom}
												trimRegions={trimRegions}
												onTrimAdded={handleTrimAdded}
												onTrimSpanChange={handleTrimSpanChange}
												onTrimDelete={handleTrimDelete}
												onKeepBlankScreen={handleKeepBlankScreen}
												selectedTrimId={selectedTrimId}
												onSelectTrim={handleSelectTrim}
												speedRegions={speedRegions}
												onSpeedAdded={handleSpeedAdded}
												onSpeedSpanChange={handleSpeedSpanChange}
												onSpeedDelete={handleSpeedDelete}
												selectedSpeedId={selectedSpeedId}
												onSelectSpeed={handleSelectSpeed}
												annotationRegions={annotationOnlyRegions}
												onAnnotationAdded={handleAnnotationAdded}
												onAnnotationSpanChange={handleAnnotationSpanChange}
												onAnnotationDelete={handleAnnotationDelete}
												selectedAnnotationId={selectedAnnotationId}
												onSelectAnnotation={handleSelectAnnotation}
												blurRegions={blurRegions}
												onBlurAdded={handleBlurAdded}
												onBlurSpanChange={handleAnnotationSpanChange}
												onBlurDelete={handleAnnotationDelete}
												selectedBlurId={selectedBlurId}
												onSelectBlur={handleSelectBlur}
												aspectRatio={aspectRatio}
												onAspectRatioChange={(ar) =>
													pushState({
														aspectRatio: ar,
														webcamLayoutPreset:
															(isPortraitAspectRatio(ar) && webcamLayoutPreset === "dual-frame") ||
															(!isPortraitAspectRatio(ar) &&
																webcamLayoutPreset === "vertical-stack")
																? "picture-in-picture"
																: webcamLayoutPreset,
													})
												}
												videoUrl={videoPath ?? undefined}
												showTrimWaveform={showTrimWaveform}
												captionsLabel={t("autoCaptions.button")}
												isGeneratingCaptions={isAutoCaptioning}
												onGenerateCaptions={() => {
													if (!videoPath) {
														toast.error(t("errors.noVideoLoaded"));
														return;
													}
													if (isAutoCaptioningRef.current) {
														toast.error(t("autoCaptions.busy"));
														return;
													}
													setShowAutoCaptionsDialog(true);
												}}
												videoLayers={videoLayers}
												onAddVideoLayer={handleAddVideoLayer}
												onUpdateVideoLayer={handleUpdateVideoLayer}
												selectedVideoLayerId={selectedVideoLayerId}
												onSelectVideoLayer={handleSelectVideoLayer}
												onSplitAtPlayhead={handleSplitAtPlayhead}
												onSplitAllAtPlayhead={handleSplitAllAtPlayhead}
												onUndo={undo}
												onRedo={redo}
												canUndo={canUndo}
												canRedo={canRedo}
												mainVideoSplitPoints={mainVideoSplitPoints}
												onUpdateMainVideoSplitPoints={handleUpdateMainVideoSplitPoints}
												mainAudioSplitPoints={mainAudioSplitPoints}
												onUpdateMainAudioSplitPoints={handleUpdateMainAudioSplitPoints}
												trackVisibility={trackVisibility}
												onToggleTrackVisibility={handleToggleTrackVisibility}
												trackLocked={trackLocked}
												onToggleTrackLock={handleToggleTrackLock}
												trackMuted={trackMuted}
												onToggleTrackMute={handleToggleTrackMute}
												selectedAudioId={selectedAudioId}
												onSelectAudio={handleSelectAudio}
												audioTrackName={audioTrackName}
												onDeleteAudio={handleDeleteAudio}
												onCropAndZoom={() => setShowCropModal(true)}
												onAdjustAudio={() => handleSelectAudio("main-audio-clip-1")}
												onSelectAudioPreset={handleSelectAudioPreset}
												clipColorMarks={clipColorMarks}
												onClipColorChange={handleClipColorChange}
												onSetClipSpeed={handleSetClipSpeed}
												onDeleteVideoLayer={handleDeleteVideoLayer}
											/>
										</div>
									</Panel>
								</PanelGroup>
							</Panel>
						</PanelGroup>
					) : (
						/* Standard Landscape Mode */
						<PanelGroup direction="vertical" className="gap-2 min-h-0">
							{/* Top section: 3-column Filmora NLE workspace (Media Library | Video Player | Inspector) */}
							<Panel defaultSize={67} maxSize={78} minSize={44} className="min-h-[280px]">
								<PanelGroup direction="horizontal" className="gap-2 min-h-0 h-full">
									{/* Right: Resizable Settings / Inspector Panel */}
									<Panel defaultSize={28} minSize={24} maxSize={40} className="min-w-[340px]">
										<div id="tour-inspector-deck" className="editor-settings-rail min-w-0 h-full">
											<SettingsPanel
												selected={wallpaper}
												onWallpaperChange={(w) => pushState({ wallpaper: w })}
												videoPath={videoPath}
												videoDuration={duration}
												currentTime={currentTime}
												onImportMedia={() => setShowAssetManager(true)}
												projectAssets={activeProjectAssets}
												onImportAsset={handleImportProjectAsset}
												onDeleteAsset={handleDeleteProjectAsset}
												onSelectAudioPreset={handleSelectAudioPreset}
												onSelectTitlePreset={(titlePreset: TitlePreset) => {
													handleAddAnnotationWithText(
														titlePreset.text || titlePreset.title,
														titlePreset,
													);
												}}
												onSelectEffectPreset={(effectPreset: EffectPreset) => {
													if (effectPreset.id === "blur") {
														pushState({ showBlur: !showBlur });
														toast.info("Toggled Studio Blur effect");
													} else if (effectPreset.id === "spotlight") {
														pushState({ cursorSpotlight: !cursorSpotlight });
														toast.info("Toggled Spotlight Glow");
													} else if (effectPreset.id === "zoom") {
														const curMs = Math.round(currentTime * 1000);
														handleZoomAdded({
															start: curMs,
															end: Math.min(Math.round(duration * 1000), curMs + 2000),
														});
													}
												}}
												audioTrackName={audioTrackName}
												audioSettings={audioSettings}
												onAudioSettingsChange={setAudioSettings}
												onResetAudioSettings={() => {
													setAudioSettings(DEFAULT_AUDIO_SETTINGS);
													toast.info("Audio settings reset to default");
												}}
												selectedAudioId={selectedAudioId}
												initialPanelMode={inspectorPanelMode}
												selectedZoomDepth={
													selectedZoomId
														? zoomRegions.find((z) => z.id === selectedZoomId)?.depth
														: null
												}
												onZoomDepthChange={(depth) =>
													selectedZoomId && handleZoomDepthChange(depth)
												}
												selectedZoomCustomScale={
													selectedZoomId
														? (zoomRegions.find((z) => z.id === selectedZoomId)?.customScale ??
															null)
														: null
												}
												onZoomCustomScaleChange={handleZoomCustomScaleChange}
												onZoomCustomScaleCommit={handleZoomCustomScaleCommit}
												onZoomPreviewStart={() => setIsPreviewingZoom(true)}
												onZoomPreviewEnd={() => setIsPreviewingZoom(false)}
												selectedZoomFocusMode={
													selectedZoomId
														? (zoomRegions.find((z) => z.id === selectedZoomId)?.focusMode ??
															"manual")
														: null
												}
												onZoomFocusModeChange={(mode) =>
													selectedZoomId && handleZoomFocusModeChange(mode)
												}
												focusModeLocked={autoFocusAll}
												selectedZoomFocus={
													selectedZoomId
														? (zoomRegions.find((z) => z.id === selectedZoomId)?.focus ?? null)
														: null
												}
												onZoomFocusCoordinateChange={(focus) =>
													selectedZoomId && handleZoomFocusChange(selectedZoomId, focus)
												}
												onZoomFocusCoordinateCommit={commitState}
												hasCursorTelemetry={cursorTelemetry.length > 0}
												selectedZoomId={selectedZoomId}
												onZoomDelete={handleZoomDelete}
												selectedZoomRotationPreset={
													selectedZoomId
														? (zoomRegions.find((z) => z.id === selectedZoomId)?.rotationPreset ??
															null)
														: null
												}
												onZoomRotationPresetChange={handleZoomRotationPresetChange}
												selectedTrimId={selectedTrimId}
												onTrimDelete={handleTrimDelete}
												shadowIntensity={shadowIntensity}
												onShadowChange={(v) => updateState({ shadowIntensity: v })}
												onShadowCommit={commitState}
												showBlur={showBlur}
												onBlurChange={(v) => pushState({ showBlur: v })}
												showTrimWaveform={showTrimWaveform}
												onTrimWaveformChange={(v) => pushState({ showTrimWaveform: v })}
												motionBlurAmount={motionBlurAmount}
												onMotionBlurChange={(v) => updateState({ motionBlurAmount: v })}
												onMotionBlurCommit={commitState}
												borderRadius={borderRadius}
												onBorderRadiusChange={(v) => updateState({ borderRadius: v })}
												onBorderRadiusCommit={commitState}
												padding={padding}
												onPaddingChange={(v) => updateState({ padding: v })}
												onPaddingCommit={commitState}
												cropRegion={cropRegion}
												onCropChange={(r) => pushState({ cropRegion: r })}
												colorFilterPreset={colorFilterPreset}
												onColorFilterPresetChange={handleColorFilterPresetChange}
												brightness={brightness}
												onBrightnessChange={(v) => updateState({ brightness: v })}
												onBrightnessCommit={commitState}
												contrast={contrast}
												onContrastChange={(v) => updateState({ contrast: v })}
												onContrastCommit={commitState}
												saturation={saturation}
												onSaturationChange={(v) => updateState({ saturation: v })}
												onSaturationCommit={commitState}
												vignette={vignette}
												onVignetteChange={(v) => updateState({ vignette: v })}
												onVignetteCommit={commitState}
												cursorSpotlight={cursorSpotlight}
												onCursorSpotlightChange={(v) => pushState({ cursorSpotlight: v })}
												cursorSpotlightRadius={cursorSpotlightRadius}
												onCursorSpotlightRadiusChange={(v) =>
													updateState({ cursorSpotlightRadius: v })
												}
												onCursorSpotlightRadiusCommit={commitState}
												clickRipple={clickRipple}
												onClickRippleChange={(v) => pushState({ clickRipple: v })}
												aspectRatio={aspectRatio}
												hasWebcam={Boolean(webcamVideoPath)}
												webcamLayoutPreset={webcamLayoutPreset}
												onWebcamLayoutPresetChange={(preset) =>
													pushState({
														webcamLayoutPreset: preset,
														webcamPosition: preset === "picture-in-picture" ? webcamPosition : null,
													})
												}
												webcamMaskShape={webcamMaskShape}
												onWebcamMaskShapeChange={(shape) => pushState({ webcamMaskShape: shape })}
												webcamMirrored={webcamMirrored}
												webcamReactiveZoom={webcamReactiveZoom}
												onWebcamMirroredChange={(mirrored) =>
													pushState({ webcamMirrored: mirrored })
												}
												onWebcamReactiveZoomChange={(reactive) =>
													pushState({ webcamReactiveZoom: reactive })
												}
												webcamSizePreset={webcamSizePreset}
												onWebcamSizePresetChange={(v) => updateState({ webcamSizePreset: v })}
												onWebcamSizePresetCommit={commitState}
												videoElement={videoPlaybackRef.current?.video || null}
												exportQuality={exportQuality}
												onExportQualityChange={setExportQuality}
												exportFormat={exportFormat}
												onExportFormatChange={setExportFormat}
												gifFrameRate={gifFrameRate}
												onGifFrameRateChange={setGifFrameRate}
												gifLoop={gifLoop}
												onGifLoopChange={setGifLoop}
												gifSizePreset={gifSizePreset}
												onGifSizePresetChange={setGifSizePreset}
												gifOutputDimensions={calculateOutputDimensions(
													calculateEffectiveSourceDimensions(
														videoPlaybackRef.current?.video?.videoWidth ||
															DEFAULT_SOURCE_DIMENSIONS.width,
														videoPlaybackRef.current?.video?.videoHeight ||
															DEFAULT_SOURCE_DIMENSIONS.height,
														cropRegion,
													).width,
													calculateEffectiveSourceDimensions(
														videoPlaybackRef.current?.video?.videoWidth ||
															DEFAULT_SOURCE_DIMENSIONS.width,
														videoPlaybackRef.current?.video?.videoHeight ||
															DEFAULT_SOURCE_DIMENSIONS.height,
														cropRegion,
													).height,
													gifSizePreset,
													GIF_SIZE_PRESETS,
													aspectRatio === "native"
														? getNativeAspectRatioValue(
																videoPlaybackRef.current?.video?.videoWidth ||
																	DEFAULT_SOURCE_DIMENSIONS.width,
																videoPlaybackRef.current?.video?.videoHeight ||
																	DEFAULT_SOURCE_DIMENSIONS.height,
																cropRegion,
															)
														: getAspectRatioValue(aspectRatio),
												)}
												onExport={handleOpenExportDialog}
												onExportPanelOpen={() => {
													setSelectedZoomId(null);
													setSelectedTrimId(null);
													setSelectedSpeedId(null);
												}}
												selectedAnnotationId={selectedAnnotationId}
												annotationRegions={annotationOnlyRegions}
												onAnnotationContentChange={handleAnnotationContentChange}
												onAnnotationTypeChange={handleAnnotationTypeChange}
												onAnnotationStyleChange={handleAnnotationStyleChange}
												onAnnotationFigureDataChange={handleAnnotationFigureDataChange}
												onAnnotationDuplicate={handleAnnotationDuplicate}
												onAnnotationDelete={handleAnnotationDelete}
												selectedBlurId={selectedBlurId}
												blurRegions={blurRegions}
												onBlurDataChange={handleBlurDataPanelChange}
												onBlurDataCommit={commitState}
												onBlurDelete={handleAnnotationDelete}
												selectedSpeedId={selectedSpeedId}
												selectedSpeedValue={
													selectedSpeedId
														? (speedRegions.find((r) => r.id === selectedSpeedId)?.speed ?? null)
														: null
												}
												onSpeedChange={handleSpeedChange}
												onSpeedDelete={handleSpeedDelete}
												unsavedExport={unsavedExport}
												onSaveUnsavedExport={handleSaveUnsavedExport}
												onSaveDiagnostic={handleSaveDiagnostic}
												showCursor={showCursor}
												onShowCursorChange={setShowCursor}
												cursorSize={cursorSize}
												onCursorSizeChange={setCursorSize}
												cursorSmoothing={cursorSmoothing}
												onCursorSmoothingChange={setCursorSmoothing}
												cursorMotionBlur={cursorMotionBlur}
												onCursorMotionBlurChange={setCursorMotionBlur}
												cursorClickBounce={cursorClickBounce}
												onCursorClickBounceChange={setCursorClickBounce}
												cursorClipToBounds={cursorClipToBounds}
												onCursorClipToBoundsChange={setCursorClipToBounds}
												cursorTheme={cursorTheme}
												onCursorThemeChange={setCursorTheme}
												hasCursorData={
													cursorTelemetry.length > 0 ||
													hasNativeCursorRecordingData(cursorRecordingData)
												}
												showCursorSettings={showCursorSettings}
												videoLayers={videoLayers}
												onAddVideoLayer={handleAddVideoLayer}
												onUpdateVideoLayer={handleUpdateVideoLayer}
												onDeleteVideoLayer={handleDeleteVideoLayer}
												autoZoomEnabled={autoZoomEnabled}
												onToggleAutoZoom={handleToggleAutoZoom}
												onGenerateAIZooms={handleGenerateAIZooms}
												onClearAutoZooms={handleClearAutoZooms}
												autoZoomIntensity={autoZoomIntensity}
												onAutoZoomIntensityChange={setAutoZoomIntensity}
												autoZoomFraming={autoZoomFraming}
												onAutoZoomFramingChange={setAutoZoomFraming}
												autoFocusAll={autoFocusAll}
												onToggleAutoFocusAll={handleToggleAutoFocusAll}
												cursorTrackingMode={cursorTrackingMode}
												onCursorTrackingModeChange={setCursorTrackingMode}
												cursorSnapToClicks={cursorSnapToClicks}
												onCursorSnapToClicksChange={setCursorSnapToClicks}
											/>
										</div>
									</Panel>
									{/* Draggable Horizontal Splitter Handle */}
									<PanelResizeHandle className="editor-resize-handle-col group cursor-col-resize px-0.5 flex items-center justify-center">
										<div
											className="w-1 h-10 bg-white/20 rounded-full transition-all group-hover:h-14 group-hover:bg-white/40"
											style={{ backgroundColor: isLight ? "rgba(0,0,0,0.15)" : undefined }}
										/>
									</PanelResizeHandle>

									{/* Main Left/Center Column: Video Player / Monitor */}
									<Panel defaultSize={72} minSize={45} className="min-w-[360px]">
										<div className="editor-preview-zone min-w-0 h-full">
											<div
												id="tour-preview-deck"
												ref={playerContainerRef}
												className={
													isFullscreen
														? "fixed inset-0 z-[99999] w-full h-full flex flex-col items-center justify-center bg-[#09090b]"
														: `editor-preview-panel w-full h-full flex flex-col items-center justify-center overflow-hidden relative transition-colors ${
																isLight ? "bg-[#f4f4f5]" : "bg-[#08080a]"
															}`
												}
											>
												{/* Video preview */}
												<div className="studio-panel-heading">
													<span>Preview</span>
													<span>Canvas</span>
												</div>
												<div className="studio-preview-stage w-full min-h-0 flex justify-center items-center flex-auto p-4 md:p-6">
													<div
														className="relative flex justify-center items-center w-auto h-full max-w-full box-border rounded-2xl overflow-hidden shadow-2xl transition-all duration-300 ring-1 ring-white/10"
														style={{
															aspectRatio:
																aspectRatio === "native"
																	? getNativeAspectRatioValue(
																			videoPlaybackRef.current?.video?.videoWidth ||
																				DEFAULT_SOURCE_DIMENSIONS.width,
																			videoPlaybackRef.current?.video?.videoHeight ||
																				DEFAULT_SOURCE_DIMENSIONS.height,
																			cropRegion,
																		)
																	: getAspectRatioValue(aspectRatio),
														}}
													>
														<VideoPlayback
															key={`${videoPath || "no-video"}:${webcamVideoPath || "no-webcam"}`}
															aspectRatio={aspectRatio}
															ref={videoPlaybackRef}
															videoPath={videoPath || ""}
															webcamVideoPath={webcamVideoPath || undefined}
															videoLayers={videoLayers}
															webcamLayoutPreset={webcamLayoutPreset}
															webcamMaskShape={webcamMaskShape}
															webcamMirrored={webcamMirrored}
															webcamReactiveZoom={webcamReactiveZoom}
															webcamSizePreset={webcamSizePreset}
															webcamPosition={webcamPosition}
															onWebcamPositionChange={(pos) => updateState({ webcamPosition: pos })}
															onWebcamPositionDragEnd={commitState}
															onDurationChange={setDuration}
															onTimeUpdate={setCurrentTime}
															currentTime={currentTime}
															audioSettings={audioSettings}
															backgroundAudioUrl={backgroundAudioUrl}
															trackMuted={trackMuted}
															onPlayStateChange={setIsPlaying}
															onError={setError}
															wallpaper={wallpaper}
															zoomRegions={zoomRegions}
															selectedZoomId={selectedZoomId}
															onSelectZoom={handleSelectZoom}
															onZoomFocusChange={handleZoomFocusChange}
															onZoomFocusDragEnd={commitState}
															isPlaying={isPlaying}
															showShadow={shadowIntensity > 0}
															shadowIntensity={shadowIntensity}
															showBlur={showBlur}
															motionBlurAmount={motionBlurAmount}
															borderRadius={borderRadius}
															padding={padding}
															cropRegion={cropRegion}
															cursorRecordingData={cursorRecordingData}
															trimRegions={trimRegions}
															onTrimDelete={handleTrimDelete}
															onKeepBlankScreen={handleKeepBlankScreen}
															speedRegions={speedRegions}
															annotationRegions={annotationOnlyRegions}
															selectedAnnotationId={selectedAnnotationId}
															onSelectAnnotation={handleSelectAnnotation}
															onAnnotationPositionChange={handleAnnotationPositionChange}
															onAnnotationSizeChange={handleAnnotationSizeChange}
															blurRegions={blurRegions}
															selectedBlurId={selectedBlurId}
															onSelectBlur={handleSelectBlur}
															onBlurPositionChange={handleAnnotationPositionChange}
															onBlurSizeChange={handleAnnotationSizeChange}
															onBlurDataChange={handleBlurDataPreviewChange}
															onBlurDataCommit={commitState}
															cursorTelemetry={cursorTelemetry}
															cursorClickTimestamps={cursorClickTimestamps}
															showCursor={effectiveShowCursor}
															cursorSize={cursorSize}
															cursorSmoothing={cursorSmoothing}
															cursorMotionBlur={cursorMotionBlur}
															cursorClickBounce={cursorClickBounce}
															cursorClipToBounds={cursorClipToBounds}
															cursorTheme={cursorTheme}
															colorFilterPreset={colorFilterPreset}
															brightness={brightness}
															contrast={contrast}
															saturation={saturation}
															vignette={vignette}
															cursorSpotlight={cursorSpotlight}
															cursorSpotlightRadius={cursorSpotlightRadius}
															cursorTrackingMode={cursorTrackingMode}
															clickRipple={clickRipple}
															isPreviewingZoom={isPreviewingZoom}
														/>
													</div>
												</div>
												{/* Playback controls */}
												<div className="studio-preview-transport w-full flex justify-center items-center flex-shrink-0">
													<div className="w-full">
														<PlaybackControls
															isPlaying={isPlaying}
															currentTime={currentTime}
															duration={duration}
															isFullscreen={isFullscreen}
															onToggleFullscreen={toggleFullscreen}
															onTogglePlayPause={togglePlayPause}
															onSeek={handleSeek}
														/>
													</div>
												</div>
											</div>
										</div>
									</Panel>
								</PanelGroup>
							</Panel>

							<PanelResizeHandle className="editor-resize-handle group cursor-row-resize py-0.5 flex items-center justify-center">
								<div
									className="w-10 h-1 bg-white/20 rounded-full transition-all group-hover:w-16 group-hover:bg-white/40"
									style={{ backgroundColor: isLight ? "rgba(0,0,0,0.15)" : undefined }}
								/>
							</PanelResizeHandle>

							{/* Full-width timeline */}
							<Panel defaultSize={33} maxSize={54} minSize={24} className="min-h-[210px]">
								<div
									id="tour-timeline-deck"
									className="editor-timeline-panel h-full overflow-hidden flex flex-col"
								>
									<TimelineEditor
										videoDuration={duration}
										currentTime={currentTime}
										onSeek={handleSeek}
										zoomRegions={zoomRegions}
										onZoomAdded={handleZoomAdded}
										autoZoomEnabled={autoZoomEnabled}
										onToggleAutoZoom={handleToggleAutoZoom}
										onGenerateAIZooms={handleGenerateAIZooms}
										autoFocusAll={autoFocusAll}
										onToggleAutoFocusAll={handleToggleAutoFocusAll}
										onZoomSpanChange={handleZoomSpanChange}
										onZoomDelete={handleZoomDelete}
										selectedZoomId={selectedZoomId}
										onSelectZoom={handleSelectZoom}
										trimRegions={trimRegions}
										onTrimAdded={handleTrimAdded}
										onTrimSpanChange={handleTrimSpanChange}
										onTrimDelete={handleTrimDelete}
										onKeepBlankScreen={handleKeepBlankScreen}
										selectedTrimId={selectedTrimId}
										onSelectTrim={handleSelectTrim}
										speedRegions={speedRegions}
										onSpeedAdded={handleSpeedAdded}
										onSpeedSpanChange={handleSpeedSpanChange}
										onSpeedDelete={handleSpeedDelete}
										selectedSpeedId={selectedSpeedId}
										onSelectSpeed={handleSelectSpeed}
										annotationRegions={annotationOnlyRegions}
										onAnnotationAdded={handleAnnotationAdded}
										onAnnotationSpanChange={handleAnnotationSpanChange}
										onAnnotationDelete={handleAnnotationDelete}
										selectedAnnotationId={selectedAnnotationId}
										onSelectAnnotation={handleSelectAnnotation}
										blurRegions={blurRegions}
										onBlurAdded={handleBlurAdded}
										onBlurSpanChange={handleAnnotationSpanChange}
										onBlurDelete={handleAnnotationDelete}
										selectedBlurId={selectedBlurId}
										onSelectBlur={handleSelectBlur}
										aspectRatio={aspectRatio}
										onAspectRatioChange={(ar) =>
											pushState({
												aspectRatio: ar,
												webcamLayoutPreset:
													(isPortraitAspectRatio(ar) && webcamLayoutPreset === "dual-frame") ||
													(!isPortraitAspectRatio(ar) && webcamLayoutPreset === "vertical-stack")
														? "picture-in-picture"
														: webcamLayoutPreset,
											})
										}
										videoUrl={videoPath ?? undefined}
										showTrimWaveform={showTrimWaveform}
										captionsLabel={t("autoCaptions.button")}
										isGeneratingCaptions={isAutoCaptioning}
										onGenerateCaptions={() => {
											if (!videoPath) {
												toast.error(t("errors.noVideoLoaded"));
												return;
											}
											if (isAutoCaptioningRef.current) {
												toast.error(t("autoCaptions.busy"));
												return;
											}
											setShowAutoCaptionsDialog(true);
										}}
										videoLayers={videoLayers}
										onAddVideoLayer={handleAddVideoLayer}
										onUpdateVideoLayer={handleUpdateVideoLayer}
										selectedVideoLayerId={selectedVideoLayerId}
										onSelectVideoLayer={handleSelectVideoLayer}
										onSplitAtPlayhead={handleSplitAtPlayhead}
										onSplitAllAtPlayhead={handleSplitAllAtPlayhead}
										onUndo={undo}
										onRedo={redo}
										canUndo={canUndo}
										canRedo={canRedo}
										mainVideoSplitPoints={mainVideoSplitPoints}
										onUpdateMainVideoSplitPoints={handleUpdateMainVideoSplitPoints}
										mainAudioSplitPoints={mainAudioSplitPoints}
										onUpdateMainAudioSplitPoints={handleUpdateMainAudioSplitPoints}
										trackVisibility={trackVisibility}
										onToggleTrackVisibility={handleToggleTrackVisibility}
										trackLocked={trackLocked}
										onToggleTrackLock={handleToggleTrackLock}
										trackMuted={trackMuted}
										onToggleTrackMute={handleToggleTrackMute}
										selectedAudioId={selectedAudioId}
										onSelectAudio={handleSelectAudio}
										audioTrackName={audioTrackName}
										onDeleteAudio={handleDeleteAudio}
										onCropAndZoom={() => setShowCropModal(true)}
										onAdjustAudio={() => handleSelectAudio("main-audio-clip-1")}
										onSelectAudioPreset={handleSelectAudioPreset}
										clipColorMarks={clipColorMarks}
										onClipColorChange={handleClipColorChange}
										onSetClipSpeed={handleSetClipSpeed}
										onDeleteVideoLayer={handleDeleteVideoLayer}
									/>
								</div>
							</Panel>
						</PanelGroup>
					)}
				</div>
			)}

			<ExportDialog
				isOpen={showExportDialog}
				onClose={() => setShowExportDialog(false)}
				progress={exportProgress}
				isExporting={isExporting}
				error={exportError}
				onCancel={handleCancelExport}
				exportFormat={exportFormat}
				exportedFilePath={exportedFilePath || undefined}
				onShowInFolder={
					exportedFilePath ? () => void handleShowExportedFile(exportedFilePath) : undefined
				}
				accentColor={accentColor}
				themeMode={themeMode}
			/>

			<ProjectInSituTour
				isOpen={showFeatureTutorial}
				onClose={() => setShowFeatureTutorial(false)}
				projectStats={tutorialProjectStats}
				currentTime={currentTime}
				isPlaying={isPlaying}
				onTogglePlay={() => setIsPlaying((p) => !p)}
				onSplitAtPlayhead={handleSplitAtPlayhead}
				onOpenAudioInspector={() => handleSelectAudio("main-audio-clip-1")}
				onAddSampleTrim={() => {
					const curMs = Math.round((currentTime || 0) * 1000);
					handleTrimAdded({
						start: Math.max(0, curMs),
						end: Math.min(Math.round((duration || 10) * 1000), curMs + 2000),
						source: "manual",
					});
				}}
				onAddSampleZoom={() => {
					const curMs = Math.round((currentTime || 0) * 1000);
					handleZoomAdded({
						start: Math.max(0, curMs),
						end: Math.min(Math.round((duration || 10) * 1000), curMs + 2000),
					});
				}}
				onOpenExportDialog={handleOpenExportDialog}
				themeMode={themeMode}
				accentColor={accentColor}
			/>

			<UnsavedChangesDialog
				isOpen={showCloseConfirmDialog}
				accentColor={accentColor}
				themeMode={themeMode}
				onSaveAndClose={handleCloseConfirmSave}
				onDiscardAndClose={handleCloseConfirmDiscard}
				onCancel={handleCloseConfirmCancel}
			/>

			<UnsavedChangesDialog
				isOpen={confirmDialogVariant !== null}
				variant={confirmDialogVariant ?? "newProject"}
				accentColor={accentColor}
				themeMode={themeMode}
				onSaveAndClose={
					confirmDialogVariant === "loadProject"
						? handleLoadProjectConfirmSave
						: handleNewProjectConfirmSave
				}
				onDiscardAndClose={
					confirmDialogVariant === "loadProject"
						? handleLoadProjectConfirmDiscard
						: handleNewProjectConfirmDiscard
				}
				onCancel={() => setConfirmDialogVariant(null)}
			/>

			<StudioSettingsDialog
				isOpen={showSettingsDialog}
				onClose={() => setShowSettingsDialog(false)}
				themeMode={themeMode}
				onThemeModeChange={setThemeMode}
				accentColor={accentColor}
				onAccentColorChange={setAccentColor}
				userName={userName}
				onUserNameChange={setUserName}
			/>

			<AssetManagerDialog
				isOpen={showAssetManager}
				onClose={() => setShowAssetManager(false)}
				projectAssets={activeProjectAssets}
				onImportAsset={handleImportProjectAsset}
				onDeleteAsset={handleDeleteProjectAsset}
				currentVideoPath={videoSourcePath || videoPath}
				onSelectMainVideo={(asset: MediaAsset) => {
					setVideoSourcePath(asset.path || asset.url);
					setVideoPath(asset.url);
					setCurrentTime(0);
					if (asset.duration) setDuration(asset.duration);
					setShowAssetManager(false);
					toast.success(`Loaded "${asset.name}" as main video`);
				}}
				onAddVideoLayer={(asset: MediaAsset) => {
					handleAddVideoLayerWithAsset(asset);
					setShowAssetManager(false);
				}}
				onSelectAudioPreset={(preset) => {
					handleSelectAudioPreset(preset);
					setShowAssetManager(false);
				}}
				themeMode={themeMode}
				accentColor={accentColor}
			/>

			{showCropModal &&
				createPortal(
					<>
						<div
							className={cn(
								"fixed inset-0 backdrop-blur-sm z-[9998] animate-in fade-in duration-200",
								isLight ? "bg-black/45" : "bg-black/80",
							)}
							onClick={() => setShowCropModal(false)}
						/>
						<div
							role="dialog"
							aria-modal="true"
							aria-label="Crop & Reframe Video"
							className={cn(
								"fixed top-1/2 left-1/2 transform -translate-x-1/2 -translate-y-1/2 z-[9999] rounded-3xl shadow-2xl border p-6 md:p-8 w-[92vw] max-w-5xl max-h-[92vh] overflow-auto animate-in zoom-in-95 duration-200",
								isLight
									? "bg-white border-slate-200 text-slate-900"
									: "bg-[#0c0d12] border-white/10 text-white",
							)}
						>
							<div className="flex items-center justify-between mb-4">
								<div className="flex items-center gap-2.5">
									<div
										className="w-8 h-8 rounded-xl flex items-center justify-center border"
										style={{
											backgroundColor: `${activeAccent.hex}20`,
											borderColor: `${activeAccent.hex}50`,
										}}
									>
										<Crop className="w-4 h-4" style={{ color: activeAccent.hex }} />
									</div>
									<div>
										<h3
											className={cn(
												"text-base font-extrabold flex items-center gap-2",
												isLight ? "text-slate-900" : "text-white",
											)}
										>
											<span>Crop & Reframe Video</span>
											<span
												className="text-[10px] uppercase font-bold tracking-wider px-2 py-0.5 rounded-full"
												style={{ backgroundColor: activeAccent.hex, color: activeAccent.textHex }}
											>
												Studio Pro
											</span>
										</h3>
										<p
											className={cn("text-xs mt-0.5", isLight ? "text-slate-500" : "text-zinc-400")}
										>
											Drag the handles or rule-of-thirds grid to crop your clip.
										</p>
									</div>
								</div>
								<div className="flex items-center gap-2">
									{cropRegion && (
										<Button
											variant="ghost"
											size="sm"
											onClick={() => pushState({ cropRegion: undefined })}
											className={cn(
												"h-8 text-xs rounded-xl",
												isLight
													? "text-rose-600 hover:text-rose-700 hover:bg-rose-50"
													: "text-rose-400 hover:text-rose-300 hover:bg-rose-500/10",
											)}
										>
											Reset Crop
										</Button>
									)}
									<Button
										size="sm"
										onClick={() => setShowCropModal(false)}
										style={{ backgroundColor: activeAccent.hex, color: activeAccent.textHex }}
										className="h-8 px-4 text-xs font-black rounded-full cursor-pointer shadow-md"
									>
										Apply & Done
									</Button>
								</div>
							</div>

							<CropControl
								videoElement={videoPlaybackRef.current?.video || null}
								cropRegion={cropRegion}
								onCropChange={(r) => pushState({ cropRegion: r })}
								aspectRatio={aspectRatio}
							/>
						</div>
					</>,
					document.body,
				)}
		</div>
	);
}
