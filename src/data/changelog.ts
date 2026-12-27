export interface ChangelogItem {
	type: "feature" | "fix" | "improvement" | "ui" | "perf";
	title: string;
	description: string;
}

export interface ChangelogCategory {
	name: string;
	icon: "sparkles" | "bug" | "palette" | "zap";
	badgeColor: "emerald" | "rose" | "sky" | "amber";
	items: ChangelogItem[];
}

export interface VersionRelease {
	version: string;
	date: string;
	isCurrent?: boolean;
	title: string;
	tagline: string;
	categories: ChangelogCategory[];
}

export const CHANGELOG_DATA: VersionRelease[] = [
	{
		version: "3.3.2",
		date: "December 2026",
		isCurrent: true,
		title: "v3.3.2 — Refined Inspector, Timeline & Studio UI",
		tagline:
			"Polished browser-style studio layout, dedicated inspector and timeline stylesheets, and updated All Rights Reserved licensing.",
		categories: [
			{
				name: "UI Polish & Visual Fixes",
				icon: "palette",
				badgeColor: "sky",
				items: [
					{
						type: "ui",
						title: "Dedicated Inspector & Timeline Styles",
						description:
							"Refined inspector panels, media/music/text tabs, and timeline tracks with cleaner spacing, contrast, and responsive layout polish.",
					},
					{
						type: "ui",
						title: "Updated End User License & Catalog",
						description:
							"Updated installer EULA and repository documentation to the All Rights Reserved proprietary source-available license.",
					},
				],
			},
			{
				name: "Bug Fixes & Stability",
				icon: "bug",
				badgeColor: "rose",
				items: [
					{
						type: "fix",
						title: "Editor Shell & Panel Alignment",
						description:
							"Improved visual consistency across light and dark studio modes in the editor workspace, timeline rows, and settings panels.",
					},
				],
			},
		],
	},
	{
		version: "3.3.1",
		date: "December 2026",
		isCurrent: false,
		title: "v3.3.1 — Theme-Adaptive Crop Studio & Clean Toast UI",
		tagline:
			"Fixes light-mode contrast and stacking-context overlap in the Crop Video dialog, plus cleaner, compact project save/load toast notifications.",
		categories: [
			{
				name: "UI Polish & Visual Fixes",
				icon: "palette",
				badgeColor: "sky",
				items: [
					{
						type: "ui",
						title: "Theme-Adaptive Crop Video Popup",
						description:
							"Updated both Crop Video dialogs to follow light and dark theme preferences with crisp input, label, ratio selector, and backdrop contrast.",
					},
					{
						type: "ui",
						title: "Compact Project Save & Load Toasts",
						description:
							"Project save and load notifications now display the clean project filename instead of wrapping long directory paths, with tighter padding and typography.",
					},
				],
			},
			{
				name: "Bug Fixes & Stability",
				icon: "bug",
				badgeColor: "rose",
				items: [
					{
						type: "fix",
						title: "Crop Modal Portal & Playhead Layering",
						description:
							"Portaled the Crop Video dialog to document.body at z-[9999] so the timeline playhead and inspector container no longer bleed over or clip the modal.",
					},
					{
						type: "fix",
						title: "Crop Canvas Animation Cleanup",
						description:
							"Properly cancels the CropControl requestAnimationFrame loop on unmount and isolates SVG mask IDs per instance.",
					},
				],
			},
		],
	},
	{
		version: "3.3.0",
		date: "November 2026",
		isCurrent: false,
		title: "v3.3.0 — Advanced Font Studio, WYSIWYG Typography & Centered Titles",
		tagline:
			"Import custom font files (.ttf, .otf, .woff, .woff2), 1-click curated Google Fonts library, 100% WYSIWYG synchronized title styling, and mathematical center-anchored video annotations.",
		categories: [
			{
				name: "New Features & Typography Studio",
				icon: "sparkles",
				badgeColor: "emerald",
				items: [
					{
						type: "feature",
						title: "Font Studio & Local Font File Importer",
						description:
							"Drag and drop or browse any local font file (.ttf, .otf, .woff, .woff2) directly into Ocal Screen. Features real-time dynamic @font-face registration, persistent custom font storage, and instant visual specimen previews.",
					},
					{
						type: "feature",
						title: "1-Click Curated Google Fonts Library",
						description:
							"Built-in catalog of 20+ creator-favorite Google Fonts categorized by sans, serif, display, monospace, and handwriting styles with instant 1-click activation.",
					},
					{
						type: "feature",
						title: "Custom Google Font URL & Name Installer",
						description:
							"Install any font from Google Fonts by family name or stylesheet URL with automatic font-face loading and typography specimen validation.",
					},
					{
						type: "feature",
						title: "Redesigned Typography Combobox & Category Filter",
						description:
							"Upgraded font selectors with search query filtering, typography family badges, and instant 'Install / Import Fonts' quick access.",
					},
				],
			},
			{
				name: "Title & Annotation Improvements",
				icon: "zap",
				badgeColor: "sky",
				items: [
					{
						type: "improvement",
						title: "100% WYSIWYG Preset Synchronization",
						description:
							"Guaranteed visual parity between gallery preview thumbnails and video canvas annotations. Preset fonts, capsule border radii (9999px pills), padding, text shadows, and backdrops now render identically across editor and export.",
					},
					{
						type: "improvement",
						title: "Dynamic Live Preview Text Bar",
						description:
							"Interactive preview input bar in Titles & Text Styles allows typing once to see all 12 preset styles preview the exact custom text with live formatting before inserting.",
					},
					{
						type: "improvement",
						title: "Mathematical Center-Anchored Placement",
						description:
							"All newly inserted title presets, subtitles, and badges are automatically centered precisely on the video canvas (X: 35%, Y: 40% for 30x20 boxes) with centered flex alignment.",
					},
				],
			},
			{
				name: "Bug Fixes & Stability",
				icon: "bug",
				badgeColor: "rose",
				items: [
					{
						type: "fix",
						title: "Preset Text Insertion Name Collision",
						description:
							"Resolved bug where clicking 'Insert' on title presets inserted the card's administrative name (e.g., 'Social Handle Badge') instead of the rendered styled text (@sampletitle • follow).",
					},
					{
						type: "fix",
						title: "Canvas & Exporter Badge Border Radii",
						description:
							"Fixed issue where capsule pills and badges defaulted to sharp 4px corners in playback and video export; now fully honors rounded-full and custom radii.",
					},
				],
			},
			{
				name: "UI Polish & Theme Enhancements",
				icon: "palette",
				badgeColor: "amber",
				items: [
					{
						type: "ui",
						title: "Theme-Adaptive Style Cards",
						description:
							"Eliminated pitch-black thumbnail boxes in light mode in favor of clean slate surfaces and high-contrast, beautiful typography cards.",
					},
				],
			},
		],
	},
	{
		version: "3.2.0",
		date: "October 2026",
		isCurrent: false,
		title: "v3.2.0 — Complete Video Editor Rework & Recorder Overhaul",
		tagline:
			"Full multi-layer composition support, magnetic non-destructive trimming engine, synthesized audio soundtrack studio, and robust stability fixes across the screen recorder.",
		categories: [
			{
				name: "New Features & Editor Rework",
				icon: "sparkles",
				badgeColor: "emerald",
				items: [
					{
						type: "feature",
						title: "Multiple Video & Media Layer Support (PiP & Overlays)",
						description:
							"Full multi-layer compositing engine: stack secondary video tracks, picture-in-picture (PiP) webcam overlays, stickers, and graphic assets with independent volume, mask shapes, transform bounds, and layer stacking order.",
					},
					{
						type: "feature",
						title: "Complete Video Editor Architecture Rework",
						description:
							"Re-architected timeline tracks for professional non-linear editing. Dedicated video, audio, title, and effect lanes with independent clip management, drag-and-drop ordering, and isolated track inspector controls.",
					},
					{
						type: "feature",
						title: "Precision Trimming & Ripple Edit Engine",
						description:
							"Enhanced frame-accurate trimming engine with magnetic gap-closing, intelligent space snapping, non-destructive clip boundary adjustments, and split-at-playhead without unintended clip shifting.",
					},
					{
						type: "feature",
						title: "Real Synthesized Music & Live Audio Engine",
						description:
							"Web Audio procedural music presets and sound effects generator integrated directly into timeline playback with live volume gain, dynamic peak normalization, and smooth audio fade in/out.",
					},
				],
			},
			{
				name: "Recorder App Bug Fixes & Stability",
				icon: "bug",
				badgeColor: "rose",
				items: [
					{
						type: "fix",
						title: "Screen Recorder Floating HUD Stability",
						description:
							"Fixed process disconnection and ghost HUD instances during rapid start/stop cycles; solidified IPC communication between the main process and floating controls bar.",
					},
					{
						type: "fix",
						title: "Source Switching & Display Capture Recovery",
						description:
							"Resolved crash when hot-plugging secondary monitors or switching active window sources during recording preparation.",
					},
					{
						type: "fix",
						title: "Real Recording Dates & Human-Readable Media Names",
						description:
							"Eliminated raw internal epoch timestamp filenames (recording-178...webm) across the media bin and asset manager in favor of formatted dates, times, and clean clip badges.",
					},
					{
						type: "fix",
						title: "Timeline Clip Collisions & Gap Dropping",
						description:
							"Fixed issue where moving a clip into empty spaces between clips inadvertently re-sliced or overlapped adjacent video tracks.",
					},
				],
			},
			{
				name: "UI Polish & Aesthetics",
				icon: "palette",
				badgeColor: "sky",
				items: [
					{
						type: "ui",
						title: "Filmora-Style Media Library & Soundtrack Auditioning",
						description:
							"Integrated audio audition preview buttons directly in the media bin, allowing real-time listening before adding tracks to the timeline.",
					},
					{
						type: "ui",
						title: "Multi-Track Timeline Waveforms & Headers",
						description:
							"Visual track headers with quick-mute, solo, layer reordering, and real-time waveform visualization across all audio layers.",
					},
					{
						type: "ui",
						title: "Studio Workspace Pro Radii & Contrast",
						description:
							"Polished dock panels with unified 16px radius, active accent glow indicators, and high-contrast dark/light mode readability.",
					},
				],
			},
			{
				name: "Performance & Engine",
				icon: "zap",
				badgeColor: "amber",
				items: [
					{
						type: "perf",
						title: "GPU Hardware-Accelerated Multi-Layer Compositing",
						description:
							"Pixi.js WebGL/WebGPU pipeline rendering simultaneous multi-layer video sprites, dynamic webcam masks, and cursor motion blur at buttery 60 FPS.",
					},
					{
						type: "perf",
						title: "Zero-Latency Timeline Playhead Seeking",
						description:
							"Optimized synchronized playback across video, webcam, supplemental audio, and background music tracks with zero desync.",
					},
				],
			},
		],
	},
	{
		version: "3.0.00",
		date: "September 2026",
		title: "v3.0.00 Stable — Studio Feature Catalog",
		tagline:
			"Re-engineered installer, Portrait Pro workspace, Export Studio Hub, unified theme engine, and hardware-accelerated recording.",
		categories: [
			{
				name: "New Features",
				icon: "sparkles",
				badgeColor: "emerald",
				items: [
					{
						type: "feature",
						title: "Solid Color Floating Recorder HUD",
						description:
							"Tactile squircle bar with 100% solid opaque dark and light themes, Lucide stroke iconography, and instant source selection.",
					},
					{
						type: "feature",
						title: "Dynamic Theme Accent Engine",
						description:
							"All sliders, toggles, badges, tabs, and active borders synchronize dynamically with your selected studio accent color.",
					},
				],
			},
			{
				name: "Bug Fixes & Stability",
				icon: "bug",
				badgeColor: "rose",
				items: [
					{
						type: "fix",
						title: "Auto-Zoom Engine Stability",
						description:
							"Resolved race condition in zoom state calculation and improved typing and click cluster dwell detection.",
					},
					{
						type: "fix",
						title: "Timeline & Progress Bar Scrubbing Lag",
						description:
							"Eliminated 150ms CSS animation delay on progress fill and thumb, achieving instantaneous coordinate seeking at 60 FPS.",
					},
					{
						type: "fix",
						title: "HUD Control Targets Enlarged",
						description:
							"Expanded Media Hub and Tools capsules with comfortable 32x32px buttons and 18px stroke icons.",
					},
				],
			},
			{
				name: "UI & Aesthetics Polish",
				icon: "palette",
				badgeColor: "sky",
				items: [
					{
						type: "ui",
						title: "16px Pro Studio Radius",
						description:
							"Replaced oversized bubble radii with a refined 16px studio dock grid across the inspector, timeline, and preview deck.",
					},
					{
						type: "ui",
						title: "Dynamic Icon-Pill Tab Rail",
						description:
							"Eliminated text truncation in the inspector tab bar; active tab smoothly expands with icon and label while inactive tabs collapse into icons.",
					},
					{
						type: "ui",
						title: "Gradient Background Removal",
						description:
							"Removed distracting ambient gradient fills and specular sheens in favor of sleek, clean solid obsidian tones.",
					},
				],
			},
			{
				name: "Performance & Engine",
				icon: "zap",
				badgeColor: "amber",
				items: [
					{
						type: "perf",
						title: "Hardware-Accelerated Recording & Cursor Telemetry",
						description:
							"Windows Graphics Capture (WGC) helper for smooth, low-latency screen capture. Native Windows Cursor Engine with zero-delay capture, high-accuracy position tracking, and click bounce dampening.",
					},
					{
						type: "perf",
						title: "100% Private & On-Device",
						description:
							"Zero cloud dependencies for video rendering and Whisper voiceover captioning. No telemetric tracking — your creative content stays on your machine.",
					},
				],
			},
		],
	},
	{
		version: "2.9.00",
		date: "September 2026",
		title: "Studio Rework & Solid Color Floating HUD",
		tagline: "Complete UI redesign, solid color floating HUD, and comprehensive bug fixes.",
		categories: [
			{
				name: "New Features",
				icon: "sparkles",
				badgeColor: "emerald",
				items: [
					{
						type: "feature",
						title: "Solid Color Floating Recorder HUD",
						description:
							"Tactile squircle bar with 100% solid opaque dark and light themes, Lucide stroke iconography, and instant source selection.",
					},
					{
						type: "feature",
						title: "Dynamic Theme Accent Engine",
						description:
							"All sliders, toggles, badges, tabs, and active borders synchronize dynamically with your selected studio accent color.",
					},
				],
			},
			{
				name: "Bug Fixes & Stability",
				icon: "bug",
				badgeColor: "rose",
				items: [
					{
						type: "fix",
						title: "Auto-Zoom Engine Stability",
						description:
							"Resolved race condition in zoom state calculation and improved typing and click cluster dwell detection.",
					},
					{
						type: "fix",
						title: "Timeline & Progress Bar Scrubbing Lag",
						description:
							"Eliminated 150ms CSS animation delay on progress fill and thumb, achieving instantaneous coordinate seeking at 60 FPS.",
					},
					{
						type: "fix",
						title: "HUD Control Targets Enlarged",
						description:
							"Expanded Media Hub and Tools capsules with comfortable 32×32px buttons and 18px stroke icons.",
					},
				],
			},
			{
				name: "UI & Aesthetics Polish",
				icon: "palette",
				badgeColor: "sky",
				items: [
					{
						type: "ui",
						title: "16px Pro Studio Radius",
						description:
							"Replaced oversized bubble radii with a refined 16px studio dock grid across the inspector, timeline, and preview deck.",
					},
					{
						type: "ui",
						title: "Dynamic Icon-Pill Tab Rail",
						description:
							"Eliminated text truncation in the inspector tab bar; active tab smoothly expands with icon and label while inactive tabs collapse into icons.",
					},
					{
						type: "ui",
						title: "Gradient Background Removal",
						description:
							"Removed distracting ambient gradient fills and specular sheens in favor of sleek, clean solid obsidian tones.",
					},
				],
			},
		],
	},
	{
		version: "2.0.2",
		date: "August 2026",
		title: "Portrait Pro & Export Hub Introduction",
		tagline: "First introduction of Portrait Pro 9:16 layout and multi-format GIF/MP4 export.",
		categories: [
			{
				name: "New Features",
				icon: "sparkles",
				badgeColor: "emerald",
				items: [
					{
						type: "feature",
						title: "Portrait Workspace Mode",
						description: "Specialized vertical view optimized for mobile social formats.",
					},
					{
						type: "feature",
						title: "Export Studio Modal",
						description: "Custom framerate and resolution settings for MP4 and GIF output.",
					},
				],
			},
			{
				name: "Bug Fixes",
				icon: "bug",
				badgeColor: "rose",
				items: [
					{
						type: "fix",
						title: "Aspect Ratio Presets",
						description:
							"Fixed scaling glitches when switching between 16:9, 9:16, 1:1, and 4:3 video canvases.",
					},
				],
			},
		],
	},
	{
		version: "1.1.0",
		date: "July 2026",
		title: "Asset Engine & System Upgrades",
		tagline: "High-resolution multi-format icons, automated build scripts, and bug fixes.",
		categories: [
			{
				name: "Improvements",
				icon: "zap",
				badgeColor: "amber",
				items: [
					{
						type: "improvement",
						title: "High-Resolution Icon Packaging",
						description:
							"Added multi-size ICO and PNG assets for Windows taskbar and installer stamping.",
					},
					{
						type: "improvement",
						title: "Automated Build Pipeline",
						description: "Streamlined PowerShell build and release script suite.",
					},
				],
			},
		],
	},
];
