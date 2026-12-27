import {
	Check,
	ChevronDown,
	Clapperboard,
	Columns3,
	Languages,
	Mic,
	MicOff,
	Minus,
	Monitor,
	Moon,
	MousePointer,
	Rows3,
	Sun,
	Video,
	VideoOff,
	Volume2,
	VolumeX,
	X,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { BsPauseCircle, BsPlayCircle, BsRecordCircle } from "react-icons/bs";
import { FaRegStopCircle } from "react-icons/fa";
import { FaFolderOpen } from "react-icons/fa6";
import {
	MdCancel,
	MdMic,
	MdMicOff,
	MdMonitor,
	MdMouse,
	MdRestartAlt,
	MdVideocam,
	MdVideocamOff,
	MdVideoFile,
	MdVolumeOff,
	MdVolumeUp,
} from "react-icons/md";
import { RxDragHandleDots2 } from "react-icons/rx";
import { useI18n, useScopedT } from "@/contexts/I18nContext";
import { getAvailableLocales, getLocaleName } from "@/i18n/loader";
import {
	ACCENT_COLOR_MAP,
	type AccentColor,
	loadUserPreferences,
	saveUserPreferences,
} from "@/lib/userPreferences";
import { cn } from "@/lib/utils";
import { nativeBridgeClient } from "@/native";
import { useAudioLevelMeter } from "../../hooks/useAudioLevelMeter";
import { useCameraDevices } from "../../hooks/useCameraDevices";
import { useMicrophoneDevices } from "../../hooks/useMicrophoneDevices";
import { useScreenRecorder } from "../../hooks/useScreenRecorder";
import { requestCameraAccess } from "../../lib/requestCameraAccess";
import { formatTimePadded } from "../../utils/timeUtils";
import { AudioLevelMeter } from "../ui/audio-level-meter";
import { Button } from "../ui/button";
import { Tooltip } from "../ui/tooltip";
import styles from "./LaunchWindow.module.css";
import { openSourceSelectorWithPermissionRetry } from "./openSourceSelectorFlow";
import { WebcamPreviewBubble } from "./WebcamPreviewBubble";

// Vertical tray gap (px): bar's `bottom-5` (20px) plus an 8px gap.
const HUD_DEVICE_POPUP_GAP = 28;
// Horizontal layout: mirrors the `bottom-[68px]` class on the popup element.
const HUD_DEVICE_POPUP_HORIZONTAL_BOTTOM = 68;

const ICON_CONFIG = {
	drag: { icon: RxDragHandleDots2, size: 16 },
	monitor: { icon: MdMonitor, size: 16 },
	volumeOn: { icon: MdVolumeUp, size: 16 },
	volumeOff: { icon: MdVolumeOff, size: 16 },
	micOn: { icon: MdMic, size: 16 },
	micOff: { icon: MdMicOff, size: 16 },
	webcamOn: { icon: MdVideocam, size: 16 },
	webcamOff: { icon: MdVideocamOff, size: 16 },
	cursor: { icon: MdMouse, size: 16 },
	pause: { icon: BsPauseCircle, size: 16 },
	resume: { icon: BsPlayCircle, size: 16 },
	stop: { icon: FaRegStopCircle, size: 15 },
	restart: { icon: MdRestartAlt, size: 16 },
	cancel: { icon: MdCancel, size: 16 },
	record: { icon: BsRecordCircle, size: 16 },
	videoFile: { icon: MdVideoFile, size: 16 },
	folder: { icon: FaFolderOpen, size: 16 },
} as const;

type IconName = keyof typeof ICON_CONFIG;

/** Renders the configured icon for a HUD control. */
function getIcon(name: IconName, className?: string) {
	const { icon: Icon, size } = ICON_CONFIG[name];
	return <Icon size={size} className={className} />;
}

const hudAuxIconBtnClasses =
	"flex h-7 w-7 items-center justify-center rounded-md transition-all duration-150 active:opacity-80 disabled:opacity-30 disabled:cursor-not-allowed";

/** Launches the floating recording HUD and its recorder controls. */
export function LaunchWindow() {
	const t = useScopedT("launch");
	const availableLocales = getAvailableLocales();
	const {
		locale,
		setLocale,
		systemLocaleSuggestion,
		acceptSystemLocaleSuggestion,
		dismissSystemLocaleSuggestion,
		resolveSystemLocaleSuggestion,
	} = useI18n();
	const suggestedLanguageName = systemLocaleSuggestion ? getLocaleName(systemLocaleSuggestion) : "";
	const activeLanguageLabel = getLocaleName(locale).split(/\s+/)[0] || locale.toUpperCase();

	const {
		recording,
		paused,
		elapsedSeconds,
		toggleRecording,
		togglePaused,
		canPauseRecording,
		restartRecording,
		cancelRecording,
		microphoneEnabled,
		setMicrophoneEnabled,
		microphoneDeviceId,
		setMicrophoneDeviceId,
		setMicrophoneDeviceName,
		systemAudioEnabled,
		setSystemAudioEnabled,
		webcamEnabled,
		setWebcamEnabled,
		webcamStream,
		webcamDeviceId,
		setWebcamDeviceId,
		setWebcamDeviceName,
		cursorCaptureMode,
		setCursorCaptureMode,
	} = useScreenRecorder();

	const [isMicHovered, setIsMicHovered] = useState(false);
	const [isMicFocused, setIsMicFocused] = useState(false);
	const micLeaveTimeoutRef = useRef<NodeJS.Timeout | null>(null);
	const micExpanded = isMicHovered || isMicFocused;

	const [isWebcamHovered, setIsWebcamHovered] = useState(false);
	const [isWebcamFocused, setIsWebcamFocused] = useState(false);
	const webcamLeaveTimeoutRef = useRef<NodeJS.Timeout | null>(null);
	const webcamExpanded = isWebcamHovered || isWebcamFocused;

	const handleMicEnter = useCallback(() => {
		if (micLeaveTimeoutRef.current) {
			clearTimeout(micLeaveTimeoutRef.current);
			micLeaveTimeoutRef.current = null;
		}
		setIsMicHovered(true);
	}, []);

	const handleMicLeave = useCallback(() => {
		if (micLeaveTimeoutRef.current) {
			clearTimeout(micLeaveTimeoutRef.current);
		}
		micLeaveTimeoutRef.current = setTimeout(() => {
			setIsMicHovered(false);
			micLeaveTimeoutRef.current = null;
		}, 600);
	}, []);

	const handleWebcamEnter = useCallback(() => {
		if (webcamLeaveTimeoutRef.current) {
			clearTimeout(webcamLeaveTimeoutRef.current);
			webcamLeaveTimeoutRef.current = null;
		}
		setIsWebcamHovered(true);
	}, []);

	const handleWebcamLeave = useCallback(() => {
		if (webcamLeaveTimeoutRef.current) {
			clearTimeout(webcamLeaveTimeoutRef.current);
		}
		webcamLeaveTimeoutRef.current = setTimeout(() => {
			setIsWebcamHovered(false);
			webcamLeaveTimeoutRef.current = null;
		}, 600);
	}, []);

	useEffect(() => {
		return () => {
			if (micLeaveTimeoutRef.current) clearTimeout(micLeaveTimeoutRef.current);
			if (webcamLeaveTimeoutRef.current) clearTimeout(webcamLeaveTimeoutRef.current);
		};
	}, []);

	const showMicControls = microphoneEnabled && !recording && micExpanded;
	const showWebcamControls = webcamEnabled && !recording && webcamExpanded;
	const [isLanguageMenuOpen, setIsLanguageMenuOpen] = useState(false);
	const [trayLayout, setTrayLayout] = useState<"horizontal" | "vertical">(
		() => loadUserPreferences().trayLayout,
	);
	const [themeMode, setThemeMode] = useState<"dark" | "light">(
		() => loadUserPreferences().theme || "dark",
	);
	const [accentColor, setAccentColor] = useState<AccentColor>(
		() => loadUserPreferences().accentColor || "lime",
	);
	const isLight = themeMode === "light";
	const activeAccent = ACCENT_COLOR_MAP[accentColor] || ACCENT_COLOR_MAP.lime;

	useEffect(() => {
		document.documentElement.dataset.theme = themeMode;
	}, [themeMode]);

	const toggleTheme = () => {
		const nextTheme = themeMode === "dark" ? "light" : "dark";
		setThemeMode(nextTheme);
		saveUserPreferences({ theme: nextTheme });
	};

	useEffect(() => {
		const syncPrefs = () => {
			const prefs = loadUserPreferences();
			setTrayLayout(prefs.trayLayout);
			setThemeMode(prefs.theme || "dark");
			setAccentColor(prefs.accentColor || "lime");
		};
		window.addEventListener("storage", syncPrefs);
		const timer = setInterval(syncPrefs, 400);
		return () => {
			window.removeEventListener("storage", syncPrefs);
			clearInterval(timer);
		};
	}, []);

	useEffect(() => {
		if (themeMode === "dark") {
			document.documentElement.classList.add("dark");
		} else {
			document.documentElement.classList.remove("dark");
		}
	}, [themeMode]);

	const iconBtnClasses = isLight
		? "flex h-8 w-8 items-center justify-center rounded-md transition-all duration-150 cursor-pointer text-zinc-600 hover:text-zinc-950 hover:bg-zinc-200 active:opacity-80"
		: "flex h-8 w-8 items-center justify-center rounded-md transition-all duration-150 cursor-pointer text-zinc-400 hover:text-white hover:bg-[#202433] active:opacity-80";

	const [supportsCursorModeToggle, setSupportsCursorModeToggle] = useState(false);
	const languageTriggerRef = useRef<HTMLButtonElement | null>(null);
	const languageMenuPanelRef = useRef<HTMLDivElement | null>(null);
	const hudBarRef = useRef<HTMLDivElement | null>(null);
	const deviceSelectorRef = useRef<HTMLDivElement | null>(null);
	const webcamBubbleRef = useRef<HTMLDivElement | null>(null);
	// Measured bar height, anchors the popups above the tall vertical tray so they don't overlap it.
	const [hudBarHeight, setHudBarHeight] = useState(0);
	const [languageMenuStyle, setLanguageMenuStyle] = useState<{
		right: number;
		top?: number;
		bottom?: number;
		maxHeight: number;
	}>({
		right: 12,
		bottom: 64,
		maxHeight: 240,
	});

	const {
		devices: micDevices,
		selectedDeviceId: selectedMicId,
		setSelectedDeviceId: setSelectedMicId,
	} = useMicrophoneDevices(microphoneEnabled);
	const {
		devices: cameraDevices,
		selectedDeviceId: selectedCameraId,
		setSelectedDeviceId: setSelectedCameraId,
		isLoading: isCameraDevicesLoading,
		error: cameraDevicesError,
	} = useCameraDevices(webcamEnabled);

	const selectedMicLabel =
		micDevices.find((d) => d.deviceId === (microphoneDeviceId || selectedMicId))?.label ||
		t("audio.defaultMicrophone");
	const selectedCameraDevice = cameraDevices.find(
		(d) => d.deviceId === (webcamDeviceId || selectedCameraId),
	);
	const selectedCameraLabel = isCameraDevicesLoading
		? t("webcam.searching")
		: cameraDevicesError
			? t("webcam.unavailable")
			: cameraDevices.length === 0
				? t("webcam.noneFound")
				: selectedCameraDevice?.label || t("webcam.defaultCamera");

	const { level } = useAudioLevelMeter({
		enabled: showMicControls,
		deviceId: microphoneDeviceId,
	});

	useEffect(() => {
		if (selectedMicId && selectedMicId !== "default") {
			setMicrophoneDeviceId(selectedMicId);
			setMicrophoneDeviceName(micDevices.find((d) => d.deviceId === selectedMicId)?.label);
		}
	}, [selectedMicId, micDevices, setMicrophoneDeviceId, setMicrophoneDeviceName]);

	useEffect(() => {
		if (selectedCameraId) {
			setWebcamDeviceId(selectedCameraId);
			setWebcamDeviceName(cameraDevices.find((d) => d.deviceId === selectedCameraId)?.label);
		}
	}, [selectedCameraId, cameraDevices, setWebcamDeviceId, setWebcamDeviceName]);

	useEffect(() => {
		let cancelled = false;
		nativeBridgeClient.system
			.getPlatform()
			.then((platform) => {
				if (!cancelled) {
					setSupportsCursorModeToggle(platform === "win32" || platform === "darwin");
				}
			})
			.catch(() => {
				if (!cancelled) {
					setSupportsCursorModeToggle(false);
				}
			});

		return () => {
			cancelled = true;
		};
	}, []);

	useEffect(() => {
		if (!import.meta.env.DEV) {
			return;
		}

		void requestCameraAccess().catch((error) => {
			console.warn("Failed to trigger camera access request during development:", error);
		});
	}, []);

	useEffect(() => {
		if (!isLanguageMenuOpen) return;

		const handlePointerDown = (event: PointerEvent) => {
			const target = event.target as Node;
			const clickedTrigger = languageTriggerRef.current?.contains(target);
			const clickedMenu = languageMenuPanelRef.current?.contains(target);
			if (!clickedTrigger && !clickedMenu) {
				setIsLanguageMenuOpen(false);
			}
		};

		const handleEscape = (event: KeyboardEvent) => {
			if (event.key === "Escape") {
				setIsLanguageMenuOpen(false);
			}
		};

		window.addEventListener("pointerdown", handlePointerDown);
		window.addEventListener("keydown", handleEscape);

		return () => {
			window.removeEventListener("pointerdown", handlePointerDown);
			window.removeEventListener("keydown", handleEscape);
		};
	}, [isLanguageMenuOpen]);

	useEffect(() => {
		if (!isLanguageMenuOpen || !languageTriggerRef.current) return;

		const updatePosition = () => {
			if (!languageTriggerRef.current) return;
			const rect = languageTriggerRef.current.getBoundingClientRect();
			const gap = 8;
			const viewportPadding = 12;

			const spaceAbove = rect.top - gap - viewportPadding;
			const spaceBelow = window.innerHeight - rect.bottom - gap - viewportPadding;

			// Prefer placing above if there is enough space (>= 140px) or spaceAbove >= spaceBelow
			const placeAbove = spaceAbove >= 140 || spaceAbove >= spaceBelow;
			const maxHeight = Math.min(260, Math.max(100, placeAbove ? spaceAbove : spaceBelow));
			const right = Math.max(viewportPadding, window.innerWidth - rect.right);

			if (placeAbove) {
				const bottom = Math.max(viewportPadding, window.innerHeight - rect.top + gap);
				setLanguageMenuStyle({
					right,
					bottom,
					top: undefined,
					maxHeight,
				});
			} else {
				const top = Math.max(viewportPadding, rect.bottom + gap);
				setLanguageMenuStyle({
					right,
					top,
					bottom: undefined,
					maxHeight,
				});
			}
		};

		updatePosition();
		window.addEventListener("resize", updatePosition);
		window.addEventListener("scroll", updatePosition, true);

		return () => {
			window.removeEventListener("resize", updatePosition);
			window.removeEventListener("scroll", updatePosition, true);
		};
	}, [isLanguageMenuOpen]);

	useEffect(() => {
		if (!isLanguageMenuOpen || !languageMenuPanelRef.current) return;
		const id = requestAnimationFrame(() => {
			if (languageMenuPanelRef.current) {
				languageMenuPanelRef.current.scrollTop = 0;
			}
		});
		return () => cancelAnimationFrame(id);
	}, [isLanguageMenuOpen]);

	// Resize the overlay window to fit content, else the taller vertical tray gets clipped
	// and scrolls. Measure from the window's bottom-centre (the anchor the main process
	// preserves) so fixed bottom/centre offsets keep this stable and it doesn't oscillate.
	const lastHudSizeRef = useRef({ width: 0, height: 0 });
	const measureHudSize = useCallback(() => {
		const barEl = hudBarRef.current;
		if (!barEl || !window.electronAPI?.setHudOverlaySize) return;

		// Breathing room so the drop shadow isn't clipped.
		const SIDE_MARGIN = 24;
		const TOP_MARGIN = 24;
		const MIN_WIDTH = 220;

		const viewportHeight = window.innerHeight;
		const centerX = window.innerWidth / 2;

		let topFromBottom = viewportHeight - barEl.getBoundingClientRect().bottom + barEl.scrollHeight;
		let halfWidth = barEl.scrollWidth / 2;

		if (deviceSelectorRef.current) {
			const rect = deviceSelectorRef.current.getBoundingClientRect();
			if (rect.width !== 0 || rect.height !== 0) {
				const popupBottomOffset =
					trayLayout === "vertical"
						? barEl.scrollHeight + HUD_DEVICE_POPUP_GAP
						: HUD_DEVICE_POPUP_HORIZONTAL_BOTTOM;
				topFromBottom = Math.max(topFromBottom, popupBottomOffset + rect.height);
				halfWidth = Math.max(halfWidth, rect.width / 2);
			}
		}

		if (webcamBubbleRef.current) {
			const rect = webcamBubbleRef.current.getBoundingClientRect();
			if (rect.width !== 0 || rect.height !== 0) {
				const popupBottomOffset =
					trayLayout === "vertical"
						? barEl.scrollHeight + HUD_DEVICE_POPUP_GAP
						: HUD_DEVICE_POPUP_HORIZONTAL_BOTTOM;
				topFromBottom = Math.max(topFromBottom, popupBottomOffset + rect.height + 12);
				halfWidth = Math.max(halfWidth, rect.width / 2);
			}
		}

		if (languageMenuPanelRef.current) {
			const rect = languageMenuPanelRef.current.getBoundingClientRect();
			halfWidth = Math.max(halfWidth, centerX - rect.left, rect.right - centerX);
			const menuHeight = rect.height || 220;
			const barBottomOffset = viewportHeight - barEl.getBoundingClientRect().bottom;
			topFromBottom = Math.max(
				topFromBottom,
				barBottomOffset + barEl.scrollHeight + menuHeight + 20,
			);
		}

		setHudBarHeight((prev) => {
			const next = Math.round(barEl.scrollHeight);
			return Math.abs(prev - next) > 1 ? next : prev;
		});

		const width = Math.max(MIN_WIDTH, Math.ceil(halfWidth * 2) + SIDE_MARGIN);
		const height = Math.ceil(topFromBottom) + TOP_MARGIN;
		if (width === lastHudSizeRef.current.width && height === lastHudSizeRef.current.height) {
			return;
		}
		lastHudSizeRef.current = { width, height };
		window.electronAPI.setHudOverlaySize(width, height);
	}, [trayLayout]);

	const hudResizeObserverRef = useRef<ResizeObserver | null>(null);
	useEffect(() => {
		const observer = new ResizeObserver(() => measureHudSize());
		hudResizeObserverRef.current = observer;
		if (hudBarRef.current) observer.observe(hudBarRef.current);
		if (deviceSelectorRef.current) observer.observe(deviceSelectorRef.current);
		if (webcamBubbleRef.current) observer.observe(webcamBubbleRef.current);
		measureHudSize();
		return () => {
			observer.disconnect();
			hudResizeObserverRef.current = null;
		};
	}, [measureHudSize]);

	const observeHudElement = useCallback(
		<T extends HTMLElement>(el: T | null, ref: React.MutableRefObject<T | null>) => {
			const observer = hudResizeObserverRef.current;
			if (ref.current && observer) observer.unobserve(ref.current);
			ref.current = el;
			if (el && observer) observer.observe(el);
			measureHudSize();
		},
		[measureHudSize],
	);
	const setHudBarEl = useCallback(
		(el: HTMLDivElement | null) => observeHudElement(el, hudBarRef),
		[observeHudElement],
	);
	const setDeviceSelectorEl = useCallback(
		(el: HTMLDivElement | null) => observeHudElement(el, deviceSelectorRef),
		[observeHudElement],
	);
	const setWebcamBubbleEl = useCallback(
		(el: HTMLDivElement | null) => observeHudElement(el, webcamBubbleRef),
		[observeHudElement],
	);
	const setLanguageMenuPanelEl = useCallback(
		(el: HTMLDivElement | null) => observeHudElement(el, languageMenuPanelRef),
		[observeHudElement],
	);

	const hudMouseEventsEnabledRef = useRef<boolean | undefined>(undefined);
	const setHudMouseEventsEnabled = useCallback((enabled: boolean) => {
		if (hudMouseEventsEnabledRef.current === enabled) {
			return;
		}
		hudMouseEventsEnabledRef.current = enabled;
		window.electronAPI?.setHudOverlayIgnoreMouseEvents?.(!enabled);
	}, []);

	const isLanguageMenuOpenRef = useRef(isLanguageMenuOpen);
	isLanguageMenuOpenRef.current = isLanguageMenuOpen;

	useEffect(() => {
		setHudMouseEventsEnabled(false);

		const handleGlobalMouseMove = (event: MouseEvent) => {
			const target = event.target as HTMLElement | null;
			const isDraggingAny = isDraggingHudRef.current || isDraggingBubbleRef.current;
			const isInteractive =
				isLanguageMenuOpenRef.current ||
				isDraggingAny ||
				Boolean(target?.closest("[data-hud-interactive='true']"));
			setHudMouseEventsEnabled(isInteractive);
		};

		const handleGlobalMouseLeave = (event: MouseEvent) => {
			if (!event.relatedTarget) {
				const isDraggingAny = isDraggingHudRef.current || isDraggingBubbleRef.current;
				if (!isLanguageMenuOpenRef.current && !isDraggingAny) {
					setHudMouseEventsEnabled(false);
				}
			}
		};

		const handleBlur = () => {
			const isDraggingAny = isDraggingHudRef.current || isDraggingBubbleRef.current;
			if (!isLanguageMenuOpenRef.current && !isDraggingAny) {
				setHudMouseEventsEnabled(false);
			}
		};

		window.addEventListener("mousemove", handleGlobalMouseMove, { passive: true });
		document.addEventListener("mouseleave", handleGlobalMouseLeave);
		window.addEventListener("blur", handleBlur);

		return () => {
			window.removeEventListener("mousemove", handleGlobalMouseMove);
			document.removeEventListener("mouseleave", handleGlobalMouseLeave);
			window.removeEventListener("blur", handleBlur);
			window.electronAPI?.setHudOverlayIgnoreMouseEvents?.(false);
		};
	}, [setHudMouseEventsEnabled]);

	useEffect(() => {
		setHudMouseEventsEnabled(isLanguageMenuOpen);
	}, [isLanguageMenuOpen, setHudMouseEventsEnabled]);

	const [selectedSource, setSelectedSource] = useState("Screen");
	const [hasSelectedSource, setHasSelectedSource] = useState(true);
	const [, setRecordPointerDownCount] = useState(0);

	useEffect(() => {
		const checkSelectedSource = async () => {
			if (window.electronAPI) {
				const source = await window.electronAPI.getSelectedSource();
				if (source) {
					setSelectedSource(source.name);
					setHasSelectedSource(true);
				} else {
					setSelectedSource("Screen");
					setHasSelectedSource(true);
				}
			}
		};

		checkSelectedSource();

		const interval = setInterval(checkSelectedSource, 500);
		return () => clearInterval(interval);
	}, []);

	const openSourceSelector = async () => {
		if (window.electronAPI) {
			await openSourceSelectorWithPermissionRetry({
				openSourceSelector: () => window.electronAPI.openSourceSelector(),
				requestScreenAccess: () => window.electronAPI.requestScreenAccess(),
			});
		}
	};

	const sendHudOverlayHide = () => {
		if (window.electronAPI && window.electronAPI.hudOverlayHide) {
			window.electronAPI.hudOverlayHide();
		}
	};
	const sendHudOverlayClose = () => {
		if (window.electronAPI && window.electronAPI.hudOverlayClose) {
			window.electronAPI.hudOverlayClose();
		}
	};
	/** Switches the HUD between horizontal and vertical tray layouts. */
	const toggleTrayLayout = () => {
		const nextLayout = trayLayout === "horizontal" ? "vertical" : "horizontal";
		setTrayLayout(nextLayout);
		saveUserPreferences({ trayLayout: nextLayout });
	};

	const toggleMicrophone = () => {
		if (!recording) {
			setMicrophoneEnabled(!microphoneEnabled);
		}
	};
	const HUD_OFFSET_STORAGE_KEY = "ocal_hud_drag_offset";
	const [hudOffset, setHudOffset] = useState<{ x: number; y: number }>(() => {
		try {
			const saved = localStorage.getItem("ocal_hud_drag_offset");
			if (saved) {
				const parsed = JSON.parse(saved);
				if (typeof parsed.x === "number" && typeof parsed.y === "number") {
					return parsed;
				}
			}
		} catch {
			// Fallback
		}
		return { x: 0, y: 0 };
	});
	const hudOffsetRef = useRef(hudOffset);
	hudOffsetRef.current = hudOffset;

	const isDraggingHudRef = useRef(false);
	const isDraggingBubbleRef = useRef(false);
	const dragStartPointerRef = useRef<{
		startX: number;
		startY: number;
		initX: number;
		initY: number;
	} | null>(null);

	const handleHudDragPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
		event.preventDefault();
		event.stopPropagation();
		setHudMouseEventsEnabled(true);
		isDraggingHudRef.current = true;
		dragStartPointerRef.current = {
			startX: event.clientX,
			startY: event.clientY,
			initX: hudOffsetRef.current.x,
			initY: hudOffsetRef.current.y,
		};
		event.currentTarget.setPointerCapture(event.pointerId);
	};

	const handleHudDragPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
		if (!isDraggingHudRef.current || !dragStartPointerRef.current) return;
		const dx = event.clientX - dragStartPointerRef.current.startX;
		const dy = event.clientY - dragStartPointerRef.current.startY;

		const nextX = dragStartPointerRef.current.initX + dx;
		const nextY = dragStartPointerRef.current.initY + dy;

		const barEl = hudBarRef.current;
		let clampedX = nextX;
		let clampedY = nextY;

		if (barEl) {
			const halfWidth = barEl.offsetWidth / 2;
			const barHeight = barEl.offsetHeight;
			const vw = window.innerWidth || 1920;
			const vh = window.innerHeight || 1080;

			const minX = -(vw / 2 - halfWidth - 10);
			const maxX = vw / 2 - halfWidth - 10;
			clampedX = Math.min(maxX, Math.max(minX, nextX));

			const minY = -(vh - 20 - barHeight - 10);
			const maxY = 10;
			clampedY = Math.min(maxY, Math.max(minY, nextY));
		}

		hudOffsetRef.current = { x: clampedX, y: clampedY };
		setHudOffset({ x: clampedX, y: clampedY });
	};

	const handleHudDragPointerEnd = (event: React.PointerEvent<HTMLDivElement>) => {
		if (!isDraggingHudRef.current) return;
		isDraggingHudRef.current = false;
		dragStartPointerRef.current = null;
		if (event.currentTarget.hasPointerCapture(event.pointerId)) {
			event.currentTarget.releasePointerCapture(event.pointerId);
		}
		try {
			localStorage.setItem(HUD_OFFSET_STORAGE_KEY, JSON.stringify(hudOffsetRef.current));
		} catch {
			// ignore storage error
		}
	};

	return (
		<div
			className={`h-full w-full min-w-0 max-w-full overflow-x-hidden overflow-y-hidden bg-transparent ${styles.electronNoDrag}`}
			style={{ WebkitAppRegion: "no-drag" } as React.CSSProperties}
			onPointerMove={(event) => {
				const target = event.target as HTMLElement | null;
				const isDraggingAny = isDraggingHudRef.current || isDraggingBubbleRef.current;
				const shouldCapture =
					isLanguageMenuOpen ||
					isDraggingAny ||
					Boolean(target?.closest("[data-hud-interactive='true']"));
				setHudMouseEventsEnabled(shouldCapture);
			}}
			onPointerLeave={() => {
				const isDraggingAny = isDraggingHudRef.current || isDraggingBubbleRef.current;
				if (!isLanguageMenuOpen && !isDraggingAny) {
					setHudMouseEventsEnabled(false);
				}
			}}
		>
			<WebcamPreviewBubble
				ref={setWebcamBubbleEl}
				stream={webcamStream}
				enabled={webcamEnabled}
				isLight={isLight}
				onDraggingChange={(isDragging) => {
					isDraggingBubbleRef.current = isDragging;
					if (isDragging) {
						setHudMouseEventsEnabled(true);
					}
				}}
				onClose={() => setWebcamEnabled(false)}
			/>

			{systemLocaleSuggestion && (
				<div
					data-hud-interactive="true"
					className={`fixed top-8 left-1/2 z-30 w-[calc(100vw-1rem)] max-w-[520px] -translate-x-1/2 rounded-2xl border border-white/15 bg-[var(--win-surface)] p-4 shadow-2xl backdrop-blur-2xl text-white animate-in fade-in-0 zoom-in-95 duration-200 ${styles.electronNoDrag}`}
				>
					<div className="text-[13px] font-semibold text-white">
						{t("systemLanguagePrompt.title")}
					</div>
					<div className="mt-1 text-[11px] leading-relaxed text-zinc-300">
						{t("systemLanguagePrompt.description", {
							language: suggestedLanguageName,
						})}
					</div>
					<div className="mt-3 flex items-center justify-end gap-2">
						<Button
							type="button"
							variant="ghost"
							size="sm"
							onClick={dismissSystemLocaleSuggestion}
							className="h-7 text-xs text-zinc-300 hover:bg-white/10 hover:text-white"
						>
							{t("systemLanguagePrompt.keepDefault")}
						</Button>
						<Button
							type="button"
							size="sm"
							onClick={acceptSystemLocaleSuggestion}
							className="h-7 text-xs bg-white text-[#10121b] font-medium hover:bg-white/90"
						>
							{t("systemLanguagePrompt.switch", {
								language: suggestedLanguageName,
							})}
						</Button>
					</div>
				</div>
			)}

			{/* Device selectors popup */}
			{(showMicControls || showWebcamControls) && (
				<div
					ref={setDeviceSelectorEl}
					data-hud-interactive="true"
					className={`fixed left-1/2 flex items-center gap-2 animate-mic-panel-in ${trayLayout === "vertical" ? "" : "bottom-[68px]"} ${styles.electronNoDrag}`}
					style={{
						transform: `translate(calc(-50% + ${hudOffset.x}px), ${hudOffset.y}px)`,
						...(trayLayout === "vertical"
							? { bottom: hudBarHeight + HUD_DEVICE_POPUP_GAP }
							: undefined),
					}}
				>
					{/* Mic selector */}
					{showMicControls && (
						<div
							className={`flex h-9 items-center gap-2 overflow-hidden rounded-full border ${
								isLight
									? "border-zinc-200/80 bg-white/95 text-zinc-900 backdrop-blur-xl"
									: "border-white/12 bg-[var(--win-surface)] text-white backdrop-blur-2xl"
							} px-3 py-1.5 transition-all duration-300 ${!micExpanded ? "opacity-75 grayscale-[0.3]" : "opacity-100"}`}
							onMouseEnter={handleMicEnter}
							onMouseLeave={handleMicLeave}
							onFocus={() => {
								if (micLeaveTimeoutRef.current) clearTimeout(micLeaveTimeoutRef.current);
								setIsMicFocused(true);
							}}
							onBlur={() => {
								setIsMicFocused(false);
								handleMicLeave();
							}}
							style={{
								width: micExpanded ? "240px" : "140px",
								transition: "width 300ms cubic-bezier(0.4, 0, 0.2, 1)",
							}}
						>
							<div className="relative flex-1 min-w-0">
								{!micExpanded && (
									<div
										className={`text-[10px] font-semibold truncate ${isLight ? "text-zinc-700" : "text-zinc-300"}`}
									>
										{selectedMicLabel}
									</div>
								)}
								<select
									value={microphoneDeviceId || selectedMicId}
									onFocus={() => {
										if (micLeaveTimeoutRef.current) clearTimeout(micLeaveTimeoutRef.current);
										setIsMicFocused(true);
									}}
									onBlur={() => {
										setIsMicFocused(false);
										handleMicLeave();
									}}
									onChange={(e) => {
										const selectedDevice = micDevices.find((d) => d.deviceId === e.target.value);
										setSelectedMicId(e.target.value);
										setMicrophoneDeviceId(e.target.value);
										setMicrophoneDeviceName(selectedDevice?.label);
									}}
									className={`w-full appearance-none text-[11px] rounded-lg pl-2 pr-6 py-1 border outline-none transition-colors cursor-pointer ${
										isLight
											? "bg-zinc-100 text-zinc-900 border-zinc-200 hover:bg-zinc-200"
											: "bg-white/5 text-white border-white/10 hover:bg-white/10"
									} ${!micExpanded ? "sr-only" : ""}`}
								>
									{micDevices.map((device) => (
										<option
											key={device.deviceId}
											value={device.deviceId}
											className={isLight ? "bg-white text-zinc-900" : "bg-[#181920] text-white"}
										>
											{device.label}
										</option>
									))}
								</select>
								{micExpanded && (
									<ChevronDown
										size={12}
										className={`absolute right-1.5 top-1/2 -translate-y-1/2 pointer-events-none ${isLight ? "text-zinc-500" : "text-zinc-400"}`}
									/>
								)}
							</div>
							<AudioLevelMeter
								level={level}
								className={`${micExpanded ? "w-16" : "w-8"} h-2 transition-all duration-300`}
							/>
						</div>
					)}

					{/* Webcam selector */}
					{showWebcamControls && (
						<div
							className={`flex h-9 items-center gap-2 overflow-hidden rounded-full border ${
								isLight
									? "border-zinc-200/80 bg-white/95 text-zinc-900 backdrop-blur-xl"
									: "border-white/12 bg-[var(--win-surface)] text-white backdrop-blur-2xl"
							} px-3 py-1.5 transition-all duration-300 ${!webcamExpanded ? "opacity-75 grayscale-[0.3]" : "opacity-100"}`}
							onMouseEnter={handleWebcamEnter}
							onMouseLeave={handleWebcamLeave}
							onFocus={() => {
								if (webcamLeaveTimeoutRef.current) clearTimeout(webcamLeaveTimeoutRef.current);
								setIsWebcamFocused(true);
							}}
							onBlur={() => {
								setIsWebcamFocused(false);
								handleWebcamLeave();
							}}
							style={{
								width: webcamExpanded ? "240px" : "140px",
								transition: "width 300ms cubic-bezier(0.4, 0, 0.2, 1)",
							}}
						>
							<div className="relative flex-1 min-w-0">
								{!webcamExpanded && (
									<div
										className={`text-[10px] font-semibold truncate ${isLight ? "text-zinc-700" : "text-zinc-300"}`}
									>
										{selectedCameraLabel}
									</div>
								)}
								{webcamExpanded &&
									(isCameraDevicesLoading ? (
										<span
											className={`text-[10px] italic ${isLight ? "text-zinc-500" : "text-zinc-400"}`}
										>
											{t("webcam.searching")}
										</span>
									) : cameraDevicesError ? (
										<span
											className={`text-[10px] italic ${isLight ? "text-zinc-500" : "text-zinc-400"}`}
										>
											{t("webcam.unavailable")}
										</span>
									) : cameraDevices.length === 0 ? (
										<span
											className={`text-[10px] italic ${isLight ? "text-zinc-500" : "text-zinc-400"}`}
										>
											{t("webcam.noneFound")}
										</span>
									) : (
										<>
											<select
												value={webcamDeviceId || selectedCameraId}
												onFocus={() => {
													if (webcamLeaveTimeoutRef.current)
														clearTimeout(webcamLeaveTimeoutRef.current);
													setIsWebcamFocused(true);
												}}
												onBlur={() => {
													setIsWebcamFocused(false);
													handleWebcamLeave();
												}}
												onChange={(e) => {
													const device = cameraDevices.find(
														(item) => item.deviceId === e.target.value,
													);
													setSelectedCameraId(e.target.value);
													setWebcamDeviceId(e.target.value);
													setWebcamDeviceName(device?.label);
												}}
												className={`w-full appearance-none text-[11px] rounded-lg pl-2 pr-6 py-1 border outline-none transition-colors cursor-pointer ${
													isLight
														? "bg-zinc-100 text-zinc-900 border-zinc-200 hover:bg-zinc-200"
														: "bg-white/5 text-white border-white/10 hover:bg-white/10"
												}`}
											>
												{cameraDevices.map((device) => (
													<option
														key={device.deviceId}
														value={device.deviceId}
														className={
															isLight ? "bg-white text-zinc-900" : "bg-[#181920] text-white"
														}
													>
														{device.label}
													</option>
												))}
											</select>
											<ChevronDown
												size={12}
												className={`absolute right-1.5 top-1/2 -translate-y-1/2 pointer-events-none ${isLight ? "text-zinc-500" : "text-zinc-400"}`}
											/>
										</>
									))}
							</div>
						</div>
					)}
				</div>
			)}

			{/* Floating HUD Bar */}
			<div
				ref={setHudBarEl}
				data-hud-interactive="true"
				data-tray-layout={trayLayout}
				className={`fixed bottom-5 left-1/2 flex transition-colors duration-150 select-none ${styles.noScrollbar} ${
					isLight ? styles.hudBarLight : styles.hudBarDark
				} ${
					trayLayout === "vertical"
						? "max-h-[calc(100vh-2.5rem)] flex-col items-center gap-2 overflow-y-auto px-2 py-3 w-[54px]"
						: "items-center gap-2 px-2 py-2"
				}`}
				style={{
					transform: `translate(calc(-50% + ${hudOffset.x}px), ${hudOffset.y}px)`,
				}}
				onPointerEnter={() => setHudMouseEventsEnabled(true)}
				onPointerDown={() => setHudMouseEventsEnabled(true)}
				onMouseEnter={() => setHudMouseEventsEnabled(true)}
				onMouseLeave={() => {
					if (!isLanguageMenuOpen && !isDraggingHudRef.current) {
						setHudMouseEventsEnabled(false);
					}
				}}
			>
				{/* Brand Logo */}
				{trayLayout === "vertical" ? (
					<div className="flex flex-col items-center pt-1 pb-0.5 shrink-0">
						<span
							className={`text-[11px] font-bold tracking-tight leading-none ${isLight ? "text-zinc-950" : "text-white"}`}
						>
							ocal
						</span>
					</div>
				) : (
					<div className="flex items-center pl-2 pr-1 shrink-0">
						<span
							className={cn(
								"text-[13px] font-extrabold tracking-tight whitespace-nowrap select-none",
								isLight ? "text-zinc-950" : "text-white",
							)}
						>
							Ocal Screen
						</span>
					</div>
				)}

				{/* Drag Handle */}
				<div
					className={`flex items-center justify-center cursor-grab active:cursor-grabbing ${styles.dragGrip} ${styles.electronNoDrag} ${
						trayLayout === "vertical"
							? "w-full h-3 my-0.5"
							: "h-7.5 px-1 rounded-md hover:bg-white/5"
					}`}
					onPointerDown={handleHudDragPointerDown}
					onPointerMove={handleHudDragPointerMove}
					onPointerUp={handleHudDragPointerEnd}
					onPointerCancel={handleHudDragPointerEnd}
					title={t("tooltips.dragHUD") || "Drag toolbar"}
				>
					<RxDragHandleDots2
						size={trayLayout === "vertical" ? 14 : 15}
						className={isLight ? "text-zinc-400" : "text-zinc-500"}
					/>
				</div>

				{/* Source Selector Pill */}
				<button
					data-testid="launch-source-selector-button"
					className={cn(
						"flex items-center gap-2 rounded-md transition-all duration-150 active:opacity-80 cursor-pointer border shadow-2xs",
						isLight ? styles.sourcePillLight : styles.sourcePillDark,
						trayLayout === "vertical" ? "w-8 h-8 justify-center p-0" : "h-8 px-3",
						styles.electronNoDrag,
						recording ? "opacity-50 cursor-not-allowed" : "",
					)}
					onClick={openSourceSelector}
					disabled={recording}
					title={selectedSource}
					aria-label={selectedSource}
				>
					<Monitor size={15} className={isLight ? "text-zinc-700" : "text-zinc-300"} />
					<span
						className={cn(
							"truncate text-[11.5px] font-semibold tracking-tight",
							trayLayout === "vertical" ? "sr-only" : "max-w-[85px]",
							isLight ? "text-zinc-800" : "text-zinc-200",
						)}
					>
						{selectedSource}
					</span>
					{trayLayout !== "vertical" && (
						<ChevronDown size={11} className={isLight ? "text-zinc-400" : "text-zinc-500"} />
					)}
				</button>

				{/* Divider */}
				<div
					className={cn(
						trayLayout === "vertical" ? "w-6 h-px my-0.5" : "h-4 w-px mx-0.5",
						isLight ? styles.dividerLight : styles.dividerDark,
						"shrink-0",
					)}
				/>

				{/* Studio Media Hub (Audio, Mic, Webcam, Cursor) */}
				<div
					className={cn(
						"flex items-center rounded-md border shadow-2xs p-1",
						isLight ? styles.mediaCapsuleLight : styles.mediaCapsuleDark,
						trayLayout === "vertical" ? "flex-col gap-1.5 p-1.5" : "gap-1",
						styles.electronNoDrag,
					)}
				>
					<Tooltip
						content={
							systemAudioEnabled ? t("audio.disableSystemAudio") : t("audio.enableSystemAudio")
						}
					>
						<button
							data-testid="launch-system-audio-button"
							className={cn(
								"relative flex h-8 w-8 items-center justify-center rounded-md transition-all duration-150 cursor-pointer active:opacity-80",
								systemAudioEnabled
									? isLight
										? "bg-white text-zinc-950 shadow-xs font-semibold"
										: "bg-[#282d3e] text-white shadow-xs"
									: isLight
										? "text-zinc-500 hover:text-zinc-950 hover:bg-zinc-200"
										: "text-zinc-400 hover:text-white hover:bg-[#202433]",
							)}
							onClick={() => !recording && setSystemAudioEnabled(!systemAudioEnabled)}
							disabled={recording}
							aria-label={
								systemAudioEnabled ? t("audio.disableSystemAudio") : t("audio.enableSystemAudio")
							}
						>
							{systemAudioEnabled ? <Volume2 size={18} /> : <VolumeX size={18} />}
							{systemAudioEnabled && (
								<span
									className="absolute top-1 right-1 w-2 h-2 rounded-full shadow-xs"
									style={{ backgroundColor: activeAccent.hex }}
								/>
							)}
						</button>
					</Tooltip>

					<Tooltip
						content={microphoneEnabled ? t("audio.disableMicrophone") : t("audio.enableMicrophone")}
					>
						<button
							data-testid="launch-microphone-button"
							className={cn(
								"relative flex h-8 w-8 items-center justify-center rounded-md transition-all duration-150 cursor-pointer active:opacity-80",
								microphoneEnabled
									? isLight
										? "bg-white text-zinc-950 shadow-xs font-semibold"
										: "bg-[#282d3e] text-white shadow-xs"
									: isLight
										? "text-zinc-500 hover:text-zinc-950 hover:bg-zinc-200"
										: "text-zinc-400 hover:text-white hover:bg-[#202433]",
							)}
							onMouseEnter={handleMicEnter}
							onMouseLeave={handleMicLeave}
							onClick={toggleMicrophone}
							disabled={recording}
							aria-label={
								microphoneEnabled ? t("audio.disableMicrophone") : t("audio.enableMicrophone")
							}
							onPointerDown={() => {
								setRecordPointerDownCount((count) => count + 1);
							}}
						>
							{microphoneEnabled ? <Mic size={18} /> : <MicOff size={18} />}
							{microphoneEnabled && (
								<span
									className="absolute top-1 right-1 w-2 h-2 rounded-full shadow-xs"
									style={{ backgroundColor: activeAccent.hex }}
								/>
							)}
						</button>
					</Tooltip>

					<Tooltip content={webcamEnabled ? t("webcam.disableWebcam") : t("webcam.enableWebcam")}>
						<button
							data-testid="launch-webcam-button"
							className={cn(
								"relative flex h-8 w-8 items-center justify-center rounded-md transition-all duration-150 cursor-pointer active:opacity-80",
								webcamEnabled
									? isLight
										? "bg-white text-zinc-950 shadow-xs font-semibold"
										: "bg-[#282d3e] text-white shadow-xs"
									: isLight
										? "text-zinc-500 hover:text-zinc-950 hover:bg-zinc-200"
										: "text-zinc-400 hover:text-white hover:bg-[#202433]",
							)}
							onMouseEnter={handleWebcamEnter}
							onMouseLeave={handleWebcamLeave}
							onClick={async () => {
								await setWebcamEnabled(!webcamEnabled);
							}}
							disabled={recording}
							aria-label={webcamEnabled ? t("webcam.disableWebcam") : t("webcam.enableWebcam")}
						>
							{webcamEnabled ? <Video size={18} /> : <VideoOff size={18} />}
							{webcamEnabled && (
								<span
									className="absolute top-1 right-1 w-2 h-2 rounded-full shadow-xs"
									style={{ backgroundColor: activeAccent.hex }}
								/>
							)}
						</button>
					</Tooltip>

					{supportsCursorModeToggle && (
						<Tooltip
							content={
								cursorCaptureMode === "editable-overlay"
									? t("cursor.useSystemCursor")
									: t("cursor.useEditableCursor")
							}
						>
							<button
								data-testid="launch-cursor-mode-button"
								className={cn(
									"relative flex h-8 w-8 items-center justify-center rounded-md transition-all duration-150 cursor-pointer active:opacity-80",
									cursorCaptureMode === "editable-overlay"
										? isLight
											? "bg-white text-zinc-950 shadow-xs font-semibold"
											: "bg-[#282d3e] text-white shadow-xs"
										: isLight
											? "text-zinc-500 hover:text-zinc-950 hover:bg-zinc-200"
											: "text-zinc-400 hover:text-white hover:bg-[#202433]",
								)}
								onClick={() =>
									!recording &&
									setCursorCaptureMode(
										cursorCaptureMode === "editable-overlay" ? "system" : "editable-overlay",
									)
								}
								disabled={recording}
								aria-label={
									cursorCaptureMode === "editable-overlay"
										? t("cursor.useSystemCursor")
										: t("cursor.useEditableCursor")
								}
							>
								<MousePointer size={18} />
								{cursorCaptureMode === "editable-overlay" && (
									<span
										className="absolute top-1 right-1 w-2 h-2 rounded-full shadow-xs"
										style={{ backgroundColor: activeAccent.hex }}
									/>
								)}
							</button>
						</Tooltip>
					)}
				</div>

				{/* Divider */}
				<div
					className={cn(
						trayLayout === "vertical" ? "w-6 h-px my-0.5" : "h-4 w-px mx-0.5",
						isLight ? styles.dividerLight : styles.dividerDark,
						"shrink-0",
					)}
				/>

				{/* Hero Record Button & Recording Controls */}
				<div className={cn("flex items-center gap-1.5", styles.electronNoDrag)}>
					<button
						data-testid="launch-record-button"
						data-paused={paused}
						className={cn(
							"flex items-center justify-center rounded-md transition-all duration-200 active:opacity-80 cursor-pointer select-none",
							trayLayout === "vertical" ? "w-8 h-8 p-0" : "h-8 px-3.5",
							styles.electronNoDrag,
							recording
								? paused
									? isLight
										? "bg-amber-500 hover:bg-amber-600 text-white border border-amber-600 shadow-[0_2px_12px_rgba(245,158,11,0.35)]"
										: "bg-amber-500/20 text-amber-300 border border-amber-500/40 shadow-[0_0_12px_rgba(245,158,11,0.25)]"
									: isLight
										? "bg-red-600 hover:bg-red-700 text-white border border-red-700 shadow-[0_2px_12px_rgba(220,38,38,0.4)]"
										: "bg-red-500/25 text-red-100 border border-red-500/60 shadow-[0_0_16px_rgba(239,68,68,0.3)] " +
											styles.recGlowActive
								: hasSelectedSource
									? isLight
										? "bg-red-600 hover:bg-red-700 text-white shadow-[0_2px_10px_rgba(220,38,38,0.35)] hover:shadow-[0_4px_14px_rgba(220,38,38,0.45)] border border-red-700/40"
										: "bg-red-500/20 hover:bg-red-500/30 text-white border border-red-500/40 hover:border-red-500/60 shadow-[0_0_16px_rgba(239,68,68,0.25)] hover:shadow-[0_0_22px_rgba(239,68,68,0.4)]"
									: isLight
										? "bg-zinc-100 hover:bg-zinc-200 text-zinc-900 border border-zinc-300 shadow-2xs"
										: "bg-white/10 hover:bg-white/15 text-zinc-100 border border-white/15",
						)}
						onClick={toggleRecording}
						disabled={!hasSelectedSource && !recording}
						style={{ flex: "0 0 auto" }}
					>
						<div
							className={cn(
								"flex items-center justify-center",
								recording && trayLayout !== "vertical" ? "gap-2" : "",
							)}
						>
							{recording ? (
								getIcon(
									"stop",
									paused
										? isLight
											? "text-white"
											: "text-amber-300"
										: isLight
											? "text-white"
											: "text-red-300",
								)
							) : (
								<div className="flex items-center gap-1.5">
									<div
										className={cn(
											"w-2.5 h-2.5 rounded-full transition-all",
											hasSelectedSource
												? isLight
													? "bg-white"
													: "bg-white"
												: isLight
													? "bg-zinc-500"
													: "bg-zinc-400",
										)}
									/>
									{trayLayout !== "vertical" && (
										<span
											className={cn(
												"text-xs font-semibold",
												hasSelectedSource
													? "text-white"
													: isLight
														? "text-zinc-800"
														: "text-zinc-200",
											)}
										>
											Record
										</span>
									)}
								</div>
							)}
							{recording && trayLayout !== "vertical" && (
								<span className="inline-flex items-center min-w-[38px] pl-0.5">
									<span
										className={cn(
											"text-xs font-mono font-bold tracking-tight tabular-nums",
											isLight ? "text-white" : "text-red-200",
										)}
									>
										{formatTimePadded(elapsedSeconds)}
									</span>
								</span>
							)}
						</div>
					</button>

					{/* Active Recording Secondary Controls */}
					{recording && (
						<div
							className={cn(
								"flex items-center gap-1",
								trayLayout === "vertical" ? "flex-col" : "",
								styles.electronNoDrag,
							)}
						>
							{canPauseRecording && (
								<Tooltip
									content={paused ? t("tooltips.resumeRecording") : t("tooltips.pauseRecording")}
								>
									<button
										className={cn(
											hudAuxIconBtnClasses,
											isLight
												? "text-zinc-600 hover:text-zinc-950 hover:bg-zinc-200"
												: "text-white/60 hover:text-white hover:bg-white/10",
										)}
										onClick={togglePaused}
									>
										{getIcon(
											paused ? "resume" : "pause",
											paused ? "text-amber-500" : isLight ? "text-zinc-700" : "text-white/80",
										)}
									</button>
								</Tooltip>
							)}
							<Tooltip content={t("tooltips.restartRecording")}>
								<button
									className={cn(
										hudAuxIconBtnClasses,
										isLight
											? "text-zinc-600 hover:text-zinc-950 hover:bg-zinc-200"
											: "text-white/60 hover:text-white hover:bg-white/10",
									)}
									onClick={restartRecording}
								>
									{getIcon("restart", isLight ? "text-zinc-700" : "text-white/80")}
								</button>
							</Tooltip>
							<Tooltip content={t("tooltips.cancelRecording")}>
								<button
									className={cn(
										hudAuxIconBtnClasses,
										isLight
											? "text-zinc-600 hover:text-zinc-950 hover:bg-zinc-200"
											: "text-white/60 hover:text-white hover:bg-white/10",
									)}
									onClick={cancelRecording}
								>
									{getIcon("cancel", isLight ? "text-zinc-700" : "text-white/80")}
								</button>
							</Tooltip>
						</div>
					)}
				</div>

				{/* Divider */}
				<div
					className={cn(
						trayLayout === "vertical" ? "w-6 h-px my-0.5" : "h-4 w-px mx-0.5",
						isLight ? styles.dividerLight : styles.dividerDark,
						"shrink-0",
					)}
				/>

				{/* Studio, Layout & Theme Tools Dock (Red Box 2) */}
				<div
					className={cn(
						"flex items-center rounded-md border shadow-2xs p-1",
						isLight ? styles.mediaCapsuleLight : styles.mediaCapsuleDark,
						trayLayout === "vertical" ? "flex-col gap-1.5 p-1.5" : "gap-1",
						styles.electronNoDrag,
					)}
				>
					{!recording && (
						<Tooltip content={t("tooltips.openStudio") || "Open Studio Pro"}>
							<button
								data-testid="launch-open-studio-button"
								className={cn(iconBtnClasses, styles.electronNoDrag, "relative group")}
								onClick={() => window.electronAPI.switchToEditor()}
							>
								<Clapperboard size={18} className="transition-transform group-hover:scale-110" />
								<span
									className="absolute top-1 right-1 w-2 h-2 rounded-full shadow-xs"
									style={{ backgroundColor: activeAccent.hex }}
								/>
							</button>
						</Tooltip>
					)}

					<Tooltip
						content={
							trayLayout === "horizontal"
								? t("tooltips.useVerticalTray")
								: t("tooltips.useHorizontalTray")
						}
					>
						<button
							data-testid="launch-tray-layout-button"
							type="button"
							aria-label={
								trayLayout === "horizontal"
									? t("tooltips.useVerticalTray")
									: t("tooltips.useHorizontalTray")
							}
							aria-pressed={trayLayout === "vertical"}
							className={cn(iconBtnClasses, styles.electronNoDrag)}
							onClick={toggleTrayLayout}
						>
							{trayLayout === "horizontal" ? <Columns3 size={18} /> : <Rows3 size={18} />}
						</button>
					</Tooltip>

					<Tooltip content={isLight ? "Switch to Dark Mode" : "Switch to Light Mode"}>
						<button
							type="button"
							aria-label="Toggle theme"
							className={cn(iconBtnClasses, styles.electronNoDrag)}
							onClick={toggleTheme}
						>
							{isLight ? <Moon size={18} /> : <Sun size={18} />}
						</button>
					</Tooltip>
				</div>

				{/* Language & Window Controls Dock */}
				<div
					className={cn(
						"flex items-center gap-1",
						trayLayout === "vertical" ? "flex-col" : "",
						styles.electronNoDrag,
					)}
				>
					{/* Language Selector */}
					<div className={cn(styles.languageMenuContainer, styles.electronNoDrag)}>
						<button
							ref={languageTriggerRef}
							type="button"
							aria-label={t("language")}
							aria-expanded={isLanguageMenuOpen}
							aria-haspopup="menu"
							onClick={() => setIsLanguageMenuOpen((open) => !open)}
							title={activeLanguageLabel}
							className={cn(
								"flex h-8 items-center rounded-md border transition-all duration-150 active:opacity-80 cursor-pointer shadow-2xs",
								isLight ? styles.languagePillLight : styles.languagePillDark,
								trayLayout === "vertical" ? "w-8 justify-center px-0" : "gap-1.5 px-3",
								styles.electronNoDrag,
							)}
						>
							<Languages size={14} className={isLight ? "text-zinc-600" : "text-zinc-400"} />
							<span
								className={cn(
									"truncate text-[11px] font-semibold",
									trayLayout === "vertical" ? "sr-only" : "max-w-[55px]",
								)}
							>
								{activeLanguageLabel}
							</span>
						</button>
					</div>

					{isLanguageMenuOpen
						? createPortal(
								<div
									ref={setLanguageMenuPanelEl}
									data-hud-interactive="true"
									role="menu"
									className={`${isLight ? styles.languageMenuPanelLight : styles.languageMenuPanel} ${styles.languageMenuScroll} ${styles.electronNoDrag}`}
									style={
										{
											WebkitAppRegion: "no-drag",
											pointerEvents: "auto",
											right: `${languageMenuStyle.right}px`,
											top:
												languageMenuStyle.top !== undefined ? `${languageMenuStyle.top}px` : "auto",
											bottom:
												languageMenuStyle.bottom !== undefined
													? `${languageMenuStyle.bottom}px`
													: "auto",
											maxHeight: `${languageMenuStyle.maxHeight}px`,
										} as React.CSSProperties
									}
									onPointerDown={(event) => event.stopPropagation()}
									onPointerEnter={() => setHudMouseEventsEnabled(true)}
									onPointerMove={() => setHudMouseEventsEnabled(true)}
									onWheel={(event) => {
										setHudMouseEventsEnabled(true);
										event.stopPropagation();
									}}
								>
									{availableLocales.map((loc) => (
										<button
											key={loc}
											type="button"
											role="menuitemradio"
											aria-checked={loc === locale}
											onClick={() => {
												setLocale(loc);
												resolveSystemLocaleSuggestion();
												setIsLanguageMenuOpen(false);
											}}
											className={`${isLight ? styles.languageMenuItemLight : styles.languageMenuItem} ${loc === locale ? (isLight ? styles.languageMenuItemActiveLight : styles.languageMenuItemActive) : ""}`}
										>
											<span className="truncate">{getLocaleName(loc)}</span>
											{loc === locale ? (
												<Check
													size={12}
													className={isLight ? "text-black font-bold" : "text-[#e8ff47]"}
												/>
											) : null}
										</button>
									))}
								</div>,
								document.body,
							)
						: null}

					{/* Window controls (Minimize / Close) */}
					<div
						className={cn(
							"flex items-center gap-0.5 pl-0.5",
							trayLayout === "vertical" ? "flex-col" : "",
						)}
					>
						<button
							className={cn(
								"flex h-8 w-8 items-center justify-center cursor-pointer",
								isLight ? styles.windowControlBtnLight : styles.windowControlBtnDark,
							)}
							title={t("tooltips.hideHUD")}
							onClick={sendHudOverlayHide}
						>
							<Minus size={15} />
						</button>
						<button
							className={cn(
								"flex h-8 w-8 items-center justify-center cursor-pointer",
								isLight
									? cn(styles.windowControlBtnLight, styles.windowControlCloseLight)
									: cn(styles.windowControlBtnDark, styles.windowControlCloseDark),
							)}
							title={t("tooltips.closeApp")}
							onClick={sendHudOverlayClose}
						>
							<X size={15} />
						</button>
					</div>
				</div>
			</div>
		</div>
	);
}
