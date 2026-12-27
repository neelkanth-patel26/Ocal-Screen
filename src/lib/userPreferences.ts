import {
	DEFAULT_EDITOR_LAYOUT_SETTINGS,
	DEFAULT_EXPORT_SETTINGS,
} from "@/components/video-editor/editorDefaults";
import type { ExportFormat, ExportQuality } from "@/lib/exporter";
import type { AspectRatio } from "@/utils/aspectRatioUtils";

const PREFS_KEY = "openscreen_user_preferences";

const VALID_ASPECT_RATIOS: readonly string[] = [
	"16:9",
	"9:16",
	"1:1",
	"4:3",
	"4:5",
	"16:10",
	"10:16",
	"native",
];

export type AccentColor =
	| "lime"
	| "cyan"
	| "yellow"
	| "orange"
	| "red"
	| "rose"
	| "pink"
	| "purple"
	| "indigo"
	| "blue"
	| "teal"
	| "green";

export const ACCENT_COLOR_MAP: Record<
	AccentColor,
	{ label: string; hex: string; textHex: string }
> = {
	lime: { label: "Neon Lime", hex: "#e8ff47", textHex: "#000000" },
	cyan: { label: "Electric Cyan", hex: "#00f0ff", textHex: "#000000" },
	yellow: { label: "Cyber Yellow", hex: "#ffd000", textHex: "#000000" },
	orange: { label: "Sunset Orange", hex: "#ff6b00", textHex: "#ffffff" },
	red: { label: "Vibrant Crimson", hex: "#ef4444", textHex: "#ffffff" },
	rose: { label: "Neon Rose", hex: "#f43f5e", textHex: "#ffffff" },
	pink: { label: "Hot Pink", hex: "#ff2a85", textHex: "#ffffff" },
	purple: { label: "Royal Purple", hex: "#a855f7", textHex: "#ffffff" },
	indigo: { label: "Deep Indigo", hex: "#6366f1", textHex: "#ffffff" },
	blue: { label: "Sky Blue", hex: "#0ea5e9", textHex: "#ffffff" },
	teal: { label: "Mint Teal", hex: "#14b8a6", textHex: "#000000" },
	green: { label: "Emerald Green", hex: "#22c55e", textHex: "#102515" },
};

export interface UserPreferences {
	/** Default padding % */
	padding: number;
	/** Default aspect ratio */
	aspectRatio: AspectRatio;
	/** Default export quality */
	exportQuality: ExportQuality;
	/** Default export format */
	exportFormat: ExportFormat;
	/** Folder used for the most recent successful export, if any */
	exportFolder: string | null;
	/** Folder of the most recently opened project, if any */
	projectFolder: string | null;
	/** Recording HUD control layout */
	trayLayout: "horizontal" | "vertical";
	/** UI Theme (dark or light) */
	theme: "dark" | "light";
	/** UI Accent Color */
	accentColor: AccentColor;
	/** Display User Name */
	userName: string;
	/** The last version of the interactive feature tutorial seen by the user */
	lastSeenTutorialVersion: string | null;
}

export const DEFAULT_PREFS: UserPreferences = {
	padding: DEFAULT_EDITOR_LAYOUT_SETTINGS.padding,
	aspectRatio: DEFAULT_EDITOR_LAYOUT_SETTINGS.aspectRatio,
	exportQuality: DEFAULT_EXPORT_SETTINGS.quality,
	exportFormat: DEFAULT_EXPORT_SETTINGS.format,
	exportFolder: null,
	projectFolder: null,
	trayLayout: "horizontal",
	theme: "dark",
	accentColor: "green",
	userName: "Ocal User",
	lastSeenTutorialVersion: null,
};

/** Parses stored preferences without throwing on malformed JSON. */
function safeJsonParse(text: string | null): Record<string, unknown> | null {
	if (!text) return null;
	try {
		return JSON.parse(text);
	} catch {
		return null;
	}
}

/** Load preferences from localStorage, falling back to defaults for missing or invalid fields. */
export function loadUserPreferences(): UserPreferences {
	let raw: Record<string, unknown> | null = null;
	try {
		raw = safeJsonParse(localStorage.getItem(PREFS_KEY));
	} catch {
		return { ...DEFAULT_PREFS };
	}
	if (!raw || typeof raw !== "object") return { ...DEFAULT_PREFS };

	return {
		padding:
			typeof raw.padding === "number" &&
			Number.isFinite(raw.padding) &&
			raw.padding >= 0 &&
			raw.padding <= 100
				? raw.padding
				: DEFAULT_PREFS.padding,
		aspectRatio:
			typeof raw.aspectRatio === "string" && VALID_ASPECT_RATIOS.includes(raw.aspectRatio)
				? (raw.aspectRatio as AspectRatio)
				: DEFAULT_PREFS.aspectRatio,
		exportQuality:
			raw.exportQuality === "medium" ||
			raw.exportQuality === "good" ||
			raw.exportQuality === "source"
				? (raw.exportQuality as ExportQuality)
				: DEFAULT_PREFS.exportQuality,
		exportFormat:
			raw.exportFormat === "gif" || raw.exportFormat === "mp4"
				? (raw.exportFormat as ExportFormat)
				: DEFAULT_PREFS.exportFormat,
		exportFolder:
			typeof raw.exportFolder === "string" && raw.exportFolder.length > 0
				? raw.exportFolder
				: DEFAULT_PREFS.exportFolder,
		projectFolder:
			typeof raw.projectFolder === "string" && raw.projectFolder.length > 0
				? raw.projectFolder
				: DEFAULT_PREFS.projectFolder,
		trayLayout:
			raw.trayLayout === "horizontal" || raw.trayLayout === "vertical"
				? raw.trayLayout
				: DEFAULT_PREFS.trayLayout,
		theme: raw.theme === "light" || raw.theme === "dark" ? raw.theme : DEFAULT_PREFS.theme,
		accentColor:
			typeof raw.accentColor === "string" && raw.accentColor in ACCENT_COLOR_MAP
				? (raw.accentColor as AccentColor)
				: DEFAULT_PREFS.accentColor,
		userName:
			typeof raw.userName === "string" && raw.userName.trim().length > 0
				? raw.userName.trim()
				: DEFAULT_PREFS.userName,
		lastSeenTutorialVersion:
			typeof raw.lastSeenTutorialVersion === "string" &&
			raw.lastSeenTutorialVersion.trim().length > 0
				? raw.lastSeenTutorialVersion.trim()
				: DEFAULT_PREFS.lastSeenTutorialVersion,
	};
}

/** Check if the user has completed or dismissed the feature tutorial for a given version */
export function hasSeenTutorialVersion(version: string = "3.2.0"): boolean {
	return loadUserPreferences().lastSeenTutorialVersion === version;
}

/** Mark the feature tutorial as seen for a given version */
export function markTutorialVersionSeen(version: string = "3.2.0"): void {
	saveUserPreferences({ lastSeenTutorialVersion: version });
}

/** Reset the feature tutorial seen status (for testing or re-triggering) */
export function resetTutorialVersionSeen(): void {
	saveUserPreferences({ lastSeenTutorialVersion: null });
}

/**
 * Parent directory of a saved file path. Handles both POSIX and Windows
 * separators since the path comes from the OS save dialog. Root dirs keep their
 * trailing separator so the result stays a valid directory ("/video.mp4" -> "/",
 * "C:\\video.mp4" -> "C:\\"). Returns null if no separator is found.
 */
export function parentDirectoryOf(filePath: string): string | null {
	const lastSep = Math.max(filePath.lastIndexOf("/"), filePath.lastIndexOf("\\"));
	if (lastSep < 0) return null;

	// POSIX root, e.g. "/video.mp4" -> "/"
	if (lastSep === 0) return filePath[0];

	// Windows drive root, e.g. "C:\\video.mp4" -> "C:\\"
	if (lastSep === 2 && /^[A-Za-z]:[/\\]/.test(filePath)) {
		return filePath.slice(0, lastSep + 1);
	}

	return filePath.slice(0, lastSep);
}

/** Remembered export folder as `string | undefined`, for IPC handlers that treat absence as "use the default". */
export function getExportFolder(): string | undefined {
	return loadUserPreferences().exportFolder ?? undefined;
}

/** Remembered open-project folder as `string | undefined`, for IPC handlers that treat absence as "use the default". */
export function getProjectFolder(): string | undefined {
	return loadUserPreferences().projectFolder ?? undefined;
}

/** Persist preferences to localStorage; only the provided fields are updated. */
export function saveUserPreferences(partial: Partial<UserPreferences>): void {
	const current = loadUserPreferences();
	const merged = { ...current, ...partial };
	try {
		localStorage.setItem(PREFS_KEY, JSON.stringify(merged));
	} catch {
		// localStorage may be unavailable (e.g. private browsing, quota exceeded)
	}
}
