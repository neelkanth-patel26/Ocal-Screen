import {
	Button as FluentButton,
	FluentProvider,
	webDarkTheme,
	webLightTheme,
} from "@fluentui/react-components";
import {
	AlertCircle,
	ArrowRight,
	ChevronLeft,
	Film,
	FolderOpen,
	Home,
	Sparkles,
	Upload,
	Video,
	X,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useScopedT } from "@/contexts/I18nContext";
import { CHANGELOG_DATA } from "@/data/changelog";
import {
	ACCENT_COLOR_MAP,
	type AccentColor,
	getProjectFolder,
	parentDirectoryOf,
	saveUserPreferences,
} from "@/lib/userPreferences";
import { cn } from "@/lib/utils";
import { nativeBridgeClient } from "@/native";
import { WhatsNewSection } from "./WhatsNewSection";

interface EditorEmptyStateProps {
	onVideoImported: (videoPath: string) => void;
	/** Called with the loaded project data; handles both button click and drag-drop */
	onProjectOpened: (project: unknown, path: string | null) => void;
	onStartRecording?: () => void;
	themeMode?: "dark" | "light";
	accentColor?: AccentColor;
	userName?: string;
}

type DropError = "unsupported-format" | "load-failed" | null;

export function EditorEmptyState({
	onVideoImported,
	onProjectOpened,
	onStartRecording,
	themeMode = "dark",
	accentColor = "lime",
	userName = "Ocal User",
}: EditorEmptyStateProps) {
	const te = useScopedT("editor");
	const tc = useScopedT("common");
	const [isDraggingOver, setIsDraggingOver] = useState(false);
	const [dropError, setDropError] = useState<DropError>(null);
	const isLight = themeMode === "light";
	const activeAccent = ACCENT_COLOR_MAP[accentColor] || ACCENT_COLOR_MAP.lime;
	const lastDropErrorRef = useRef<Exclude<DropError, null>>("unsupported-format");
	if (dropError !== null) {
		lastDropErrorRef.current = dropError;
	}

	const [whatsNewOpen, setWhatsNewOpen] = useState(false);

	const handleImportVideo = useCallback(async () => {
		const result = await window.electronAPI.openVideoFilePicker();
		if (result.canceled || !result.success || !result.path) return;

		const setResult = await nativeBridgeClient.project.setCurrentVideoPath(result.path);
		if (!setResult.success) return;

		onVideoImported(result.path);
	}, [onVideoImported]);

	const handleLoadProject = useCallback(async () => {
		const result = await nativeBridgeClient.project.loadProjectFile(getProjectFolder());
		if (result.canceled || !result.success || !result.project) return;
		if (result.path) {
			const folder = parentDirectoryOf(result.path);
			if (folder) {
				saveUserPreferences({ projectFolder: folder });
			}
		}
		onProjectOpened(result.project, result.path ?? null);
	}, [onProjectOpened]);

	// Global shortcut for opening files (Ctrl+O / Cmd+O)
	useEffect(() => {
		const handleKeyDown = (e: KeyboardEvent) => {
			if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "o") {
				e.preventDefault();
				handleImportVideo();
			}
		};
		window.addEventListener("keydown", handleKeyDown);
		return () => window.removeEventListener("keydown", handleKeyDown);
	}, [handleImportVideo]);

	const handleDragOver = useCallback((e: React.DragEvent) => {
		e.preventDefault();
		if (e.dataTransfer.items.length > 0) {
			setIsDraggingOver(true);
		}
	}, []);

	const handleDragLeave = useCallback((e: React.DragEvent) => {
		if (!e.currentTarget.contains(e.relatedTarget as Node)) {
			setIsDraggingOver(false);
		}
	}, []);

	const handleDrop = useCallback(
		async (e: React.DragEvent) => {
			e.preventDefault();
			setIsDraggingOver(false);

			const files = Array.from(e.dataTransfer.files);
			if (files.length === 0) return;

			// Handle video file drop directly
			const videoFile = files.find((f) => {
				const lower = f.name.toLowerCase();
				return (
					lower.endsWith(".mp4") ||
					lower.endsWith(".mov") ||
					lower.endsWith(".webm") ||
					lower.endsWith(".mkv") ||
					lower.endsWith(".avi") ||
					lower.endsWith(".m4v") ||
					lower.endsWith(".wmv")
				);
			});

			if (videoFile) {
				let filePath: string;
				try {
					filePath = window.electronAPI.getPathForFile(videoFile);
				} catch {
					setDropError("load-failed");
					return;
				}
				if (filePath) {
					const setResult = await nativeBridgeClient.project.setCurrentVideoPath(filePath);
					if (setResult.success) {
						onVideoImported(filePath);
						return;
					}
				}
			}

			const projectFile = files.find((f) => {
				const lower = f.name.toLowerCase();
				return lower.endsWith(".ocalscreen") || lower.endsWith(".openscreen");
			});
			if (!projectFile) {
				setDropError("unsupported-format");
				return;
			}

			let filePath: string;
			try {
				filePath = window.electronAPI.getPathForFile(projectFile);
			} catch {
				setDropError("load-failed");
				return;
			}
			if (!filePath) {
				setDropError("load-failed");
				return;
			}

			let result: Awaited<ReturnType<typeof window.electronAPI.loadProjectFileFromPath>>;
			try {
				result = await window.electronAPI.loadProjectFileFromPath(filePath);
			} catch {
				setDropError("load-failed");
				return;
			}
			if (!result.success || !result.project) {
				setDropError("load-failed");
				return;
			}

			onProjectOpened(result.project, result.path ?? null);
		},
		[onProjectOpened, onVideoImported],
	);

	return (
		<div
			className={cn(
				"win-home-root relative flex-1 w-full h-full overflow-hidden select-none",
				isLight ? "bg-[#edf0f2] text-zinc-900" : "bg-[#0b0c10] text-zinc-100",
			)}
			onDragOver={handleDragOver}
			onDragLeave={handleDragLeave}
			onDrop={handleDrop}
		>
			{/* Fullscreen Drop Overlay */}
			{isDraggingOver && (
				<div
					className={cn(
						"pointer-events-none fixed inset-3 z-50 flex flex-col items-center justify-center rounded-3xl border-2 border-dashed backdrop-blur-xl transition-all duration-200 animate-in fade-in-0",
						isLight ? "bg-white/95" : "bg-[#090a0f]/95",
					)}
					style={{ borderColor: activeAccent.hex }}
				>
					<div
						className="w-16 h-16 rounded-2xl flex items-center justify-center mb-3 shadow-2xl animate-bounce"
						style={{ backgroundColor: activeAccent.hex, color: activeAccent.textHex }}
					>
						<Upload className="h-8 w-8" />
					</div>
					<p className="text-xl font-black tracking-tight mb-1" style={{ color: activeAccent.hex }}>
						Release to Open Video or Project
					</p>
					<p className={cn("text-xs font-medium", isLight ? "text-zinc-600" : "text-zinc-400")}>
						Supports MP4, MOV, WebM, MKV, AVI, and .ocalscreen project files
					</p>
				</div>
			)}

			{/* Drop error dialog */}
			<Dialog open={dropError !== null} onOpenChange={(open) => !open && setDropError(null)}>
				<DialogContent
					className={cn(
						"rounded-3xl max-w-sm p-6 gap-0",
						isLight
							? "bg-white border-zinc-200 text-zinc-900"
							: "bg-[#0e0f14] border-white/10 text-zinc-100",
					)}
				>
					<DialogHeader className="mb-4">
						<div className="flex items-center gap-3">
							<div
								className={cn(
									"flex h-10 w-10 items-center justify-center rounded-2xl border",
									isLight ? "bg-zinc-100 border-zinc-200" : "bg-white/5 border-white/10",
								)}
								style={{ color: activeAccent.hex }}
							>
								<Film className="h-5 w-5" />
							</div>
							<DialogTitle
								className={cn(
									"text-base font-bold leading-tight",
									isLight ? "text-zinc-900" : "text-white",
								)}
							>
								{lastDropErrorRef.current === "unsupported-format"
									? te("emptyState.dropErrors.unsupportedFormatTitle")
									: te("emptyState.dropErrors.couldNotOpenTitle")}
							</DialogTitle>
						</div>
					</DialogHeader>

					<div className="flex flex-col items-center gap-3 mb-6 text-center">
						<div
							className={cn(
								"flex items-center justify-center w-10 h-10 rounded-full border",
								isLight ? "bg-zinc-100 border-zinc-200" : "bg-white/5 border-white/10",
							)}
						>
							<AlertCircle className="w-5 h-5 text-zinc-400 flex-shrink-0" />
						</div>
						<p className="text-xs text-zinc-400 leading-relaxed">
							{lastDropErrorRef.current === "unsupported-format"
								? te("emptyState.dropErrors.unsupportedFormatMessage")
								: te("emptyState.dropErrors.couldNotOpenMessage")}
						</p>
					</div>

					<button
						type="button"
						onClick={() => setDropError(null)}
						className={cn(
							"flex items-center justify-center gap-2 w-full px-4 py-2.5 rounded-full border font-bold text-xs transition-colors outline-none cursor-pointer",
							isLight
								? "bg-zinc-100 hover:bg-zinc-200 border-zinc-200 text-zinc-900"
								: "bg-white/5 hover:bg-white/10 border-white/10 text-white",
						)}
					>
						<X className="w-4 h-4" />
						{tc("actions.close")}
					</button>
				</DialogContent>
			</Dialog>

			<FluentProvider theme={isLight ? webLightTheme : webDarkTheme} className="win-home">
				<nav className="win-navigation" aria-label="Start navigation">
					<div className="win-nav-heading">Workspace</div>
					<FluentButton
						appearance="subtle"
						icon={<Home size={18} />}
						className="win-nav-selected"
						aria-current="page"
						onClick={() => setWhatsNewOpen(false)}
					>
						Home
					</FluentButton>
					{onStartRecording && (
						<FluentButton appearance="subtle" icon={<Video size={18} />} onClick={onStartRecording}>
							New recording
						</FluentButton>
					)}
					<FluentButton
						appearance="subtle"
						icon={<FolderOpen size={18} />}
						onClick={handleLoadProject}
					>
						{te("emptyState.loadProjectButton")}
					</FluentButton>
					<FluentButton appearance="subtle" icon={<Upload size={18} />} onClick={handleImportVideo}>
						Import video
					</FluentButton>
					<div className="win-nav-bottom">
						<FluentButton
							appearance="subtle"
							icon={<Sparkles size={18} />}
							onClick={() => setWhatsNewOpen(true)}
						>
							What's new
						</FluentButton>
						<span>Ocal Screen · {CHANGELOG_DATA[0].version}</span>
					</div>
				</nav>
				<main className="win-home-content">
					<header className="win-home-heading">
						<h1>Home</h1>
						<p>Welcome back{userName ? `, ${userName}` : ""}. Ready when you are.</p>
					</header>
					<section className="win-start-panel" aria-labelledby="start-title">
						<div className="win-app-icon">
							<Video size={32} strokeWidth={1.5} />
						</div>
						<div>
							<h2 id="start-title">Create something worth sharing</h2>
							<p>Record your screen or open a video to start editing.</p>
						</div>
						{onStartRecording && (
							<FluentButton
								appearance="primary"
								size="large"
								icon={<Video size={18} />}
								onClick={onStartRecording}
							>
								New recording
							</FluentButton>
						)}
					</section>
					<h2 className="win-section-heading">Get started</h2>
					<div className="win-action-list">
						<button type="button" className="win-action-row" onClick={handleImportVideo}>
							<span className="win-action-icon">
								<Film size={24} strokeWidth={1.5} />
							</span>
							<span>
								<strong>Open a video</strong>
								<small>Import a recording to trim, style, and export</small>
							</span>
							<kbd>Ctrl + O</kbd>
							<ArrowRight size={16} />
						</button>
						<button type="button" className="win-action-row" onClick={handleLoadProject}>
							<span className="win-action-icon">
								<FolderOpen size={24} strokeWidth={1.5} />
							</span>
							<span>
								<strong>Open a project</strong>
								<small>Continue editing an .ocalscreen or .openscreen project</small>
							</span>
							<ArrowRight size={16} />
						</button>
					</div>
					<div className="win-drop-area">
						<Upload size={22} strokeWidth={1.5} />
						<span>Drop a video or project anywhere in this window</span>
						<small>MP4, MOV, WebM, MKV, AVI, M4V, WMV</small>
					</div>
					<footer className="win-home-footer">
						<span>
							<span className="win-status-dot" /> Ready to create
						</span>
						<span>Files stay on your device</span>
					</footer>
				</main>
			</FluentProvider>

			{/* Slide-In "What's New" Panel — Right Side, No Overlay */}
			<div
				hidden={!whatsNewOpen}
				style={{ display: whatsNewOpen ? undefined : "none" }}
				className={cn(
					"absolute top-0 right-0 bottom-0 z-30 flex flex-col transition-transform duration-300 ease-out",
					"w-[380px] max-w-[90vw]",
					isLight
						? "bg-white border-l border-zinc-200 shadow-[-8px_0_30px_rgba(0,0,0,0.06)]"
						: "bg-[#0e1017] border-l border-white/[0.08] shadow-[-8px_0_30px_rgba(0,0,0,0.5)]",
					whatsNewOpen ? "translate-x-0" : "translate-x-full",
				)}
			>
				{/* Panel Header */}
				<div
					className={cn(
						"flex items-center justify-between px-5 py-3.5 border-b shrink-0",
						isLight ? "border-zinc-200" : "border-white/[0.06]",
					)}
				>
					<div className="flex items-center gap-2.5">
						<div
							className="w-7 h-7 rounded-xl flex items-center justify-center"
							style={{ backgroundColor: `${activeAccent.hex}18` }}
						>
							<Sparkles className="w-3.5 h-3.5 text-amber-400" />
						</div>
						<div>
							<h2
								className={cn(
									"text-sm font-bold tracking-tight leading-tight",
									isLight ? "text-zinc-900" : "text-white",
								)}
							>
								What's New
							</h2>
							<span
								className={cn(
									"text-[10px] font-medium",
									isLight ? "text-zinc-500" : "text-zinc-400",
								)}
							>
								Ocal Screen v{CHANGELOG_DATA[0].version}
							</span>
						</div>
					</div>
					<button
						type="button"
						onClick={() => setWhatsNewOpen(false)}
						className={cn(
							"flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-xs font-semibold transition-all cursor-pointer active:scale-95",
							isLight
								? "bg-zinc-100 hover:bg-zinc-200 border-zinc-200 text-zinc-600 hover:text-zinc-900"
								: "bg-white/[0.05] hover:bg-white/[0.1] border-white/[0.08] text-zinc-400 hover:text-white",
						)}
					>
						<ChevronLeft className="w-3.5 h-3.5" />
						<span>Close</span>
					</button>
				</div>

				{/* Scrollable Content */}
				<div className="flex-1 overflow-y-auto custom-scrollbar py-3">
					<WhatsNewSection
						isLight={isLight}
						accentHex={activeAccent.hex}
						initialVersion={CHANGELOG_DATA[0].version}
					/>
				</div>
			</div>
		</div>
	);
}
