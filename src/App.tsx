import { GoogleGenAI } from '@google/genai';
import { Zap, Upload, Download, RotateCcw, MessageSquare, TerminalSquare, Loader2, Expand, Shrink, Image as ImageIcon, X, AlignLeft, AlignCenter, AlignRight, Type, ArrowDownUp, Play, Pause, Square, Volume2, Scan, ExternalLink, FolderOpen, GitCompareArrows, ChevronDown, Check, Palette, GripVertical, ChevronsUp, ArrowUp, ArrowDown, ChevronsDown, Trash2, ListChecks, SlidersHorizontal } from 'lucide-react';
import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  ArchiveComparisonModal,
  type ArchiveComparisonPayload,
  type ComparisonRow,
  type ConflictStrategy,
} from './ArchiveComparisonModal';
import {
  HistoryManagerModal,
  type HistoryMoveDirection,
} from './HistoryManagerModal';
import {
  LOCAL_EDGE_VOICES,
  LocalEdgeTtsPlayer,
  checkLocalEdgeTtsHealth,
  formatEdgeTtsPitch,
  formatEdgeTtsRate,
  getLocalEdgeVoiceId,
  isLocalEdgeVoiceURI,
  splitTextIntoChunks,
} from './localEdgeTts';

// Initialize Gemini dynamically in handleExecute

// IndexedDB for File System API handle
const GAI_CLOUD_DIR_KEY = 'GAI_CLOUD_DIR_HANDLE';
const GAI_ARCHIVE_DIR_KEY = 'GAI_ARCHIVE_DIR_HANDLE';
const GAI_IDB_NAME = 'GAI_CLOUD_IDB';
const GAI_IDB_STORE = 'handles';

function gaiOpenIDB() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(GAI_IDB_NAME, 1);
    req.onupgradeneeded = (e: any) => e.target.result.createObjectStore(GAI_IDB_STORE);
    req.onsuccess = (e: any) => resolve(e.target.result);
    req.onerror = (e: any) => reject(e.target.error);
  });
}

async function gaiIdbPut(key: string, value: any) {
  const db = await gaiOpenIDB();
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction(GAI_IDB_STORE, 'readwrite');
    tx.objectStore(GAI_IDB_STORE).put(value, key);
    tx.oncomplete = () => resolve();
    tx.onerror = (e: any) => reject(e.target.error);
  });
}

async function gaiIdbGet(key: string): Promise<FileSystemDirectoryHandle | null> {
  const db = await gaiOpenIDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(GAI_IDB_STORE, 'readonly');
    const req = tx.objectStore(GAI_IDB_STORE).get(key);
    req.onsuccess = (e: any) => resolve(e.target.result);
    req.onerror = (e: any) => reject(e.target.error);
  });
}

type Theme = 'MONO' | 'LIGHT' | 'GRAY' | 'BLACK' | 'DARK' | 'MID' | 'PAPER' | 'RED';

const THEME_OPTIONS: { id: Theme; jpLabel: string; enLabel: string; swatchClass: string }[] = [
  { id: 'MONO', jpLabel: '（モノトーン）', enLabel: '(Monotone)', swatchClass: 'bg-[#f6f6f6] border-[#94a3b8]' },
  { id: 'LIGHT', jpLabel: '（ライト）', enLabel: '(Light)', swatchClass: 'bg-[#cbd5e1] border-[#64748b]' },
  { id: 'GRAY', jpLabel: '（グレー）', enLabel: '(Gray)', swatchClass: 'bg-[#808080] border-[#525252]' },
  { id: 'BLACK', jpLabel: '（ブラック）', enLabel: '(Black)', swatchClass: 'bg-[#050505] border-[#525252]' },
  { id: 'DARK', jpLabel: '（ダーク）', enLabel: '(Dark)', swatchClass: 'bg-[#1a2333] border-[#3b4b66]' },
  { id: 'MID', jpLabel: '（ミッド）', enLabel: '(Mid)', swatchClass: 'bg-[#3d4866] border-[#606f96]' },
  { id: 'PAPER', jpLabel: '（ペーパー）', enLabel: '(Paper)', swatchClass: 'bg-[#d9532f] border-[#a33b1e]' },
  { id: 'RED', jpLabel: '（レッド）', enLabel: '(Red)', swatchClass: 'bg-[#b55757] border-[#7d3434]' },
];
type EngineType = 'BALANCED' | 'DEEP_RESEARCH' | 'QUICK';
type OutputFormat = 'STANDARD' | 'RAW_JSON' | 'MINIMAL';
type Provider = 'GEMINI' | 'GROQ';

type SidebarModuleId =
  | 'PROVIDER'
  | 'SEARCH_SYSTEM'
  | 'VOICE'
  | 'FONT'
  | 'HISTORY'
  | 'ARCHIVE_LOC'
  | 'TXT_LOC';

type SidebarSide = 'left' | 'right';

interface SidebarLayout {
  left: SidebarModuleId[];
  right: SidebarModuleId[];
}

const ALL_SIDEBAR_MODULES: SidebarModuleId[] = [
  'PROVIDER',
  'SEARCH_SYSTEM',
  'VOICE',
  'FONT',
  'HISTORY',
  'ARCHIVE_LOC',
  'TXT_LOC',
];

const DEFAULT_SIDEBAR_LAYOUT: SidebarLayout = {
  left: ['PROVIDER', 'SEARCH_SYSTEM', 'VOICE', 'FONT'],
  right: ['HISTORY', 'ARCHIVE_LOC', 'TXT_LOC'],
};

const SIDEBAR_LAYOUT_STORAGE_KEY = 'solid_studio_sidebar_layout_v3';

function normalizeSidebarLayout(raw: any): SidebarLayout {
  const validSet = new Set<SidebarModuleId>(ALL_SIDEBAR_MODULES);
  const seen = new Set<SidebarModuleId>();
  const left: SidebarModuleId[] = [];
  const right: SidebarModuleId[] = [];

  if (Array.isArray(raw?.left)) {
    for (const id of raw.left) {
      if (validSet.has(id) && !seen.has(id)) {
        seen.add(id);
        left.push(id);
      }
    }
  }
  if (Array.isArray(raw?.right)) {
    for (const id of raw.right) {
      if (validSet.has(id) && !seen.has(id)) {
        seen.add(id);
        right.push(id);
      }
    }
  }

  for (const id of ALL_SIDEBAR_MODULES) {
    if (!seen.has(id)) {
      if (DEFAULT_SIDEBAR_LAYOUT.left.includes(id)) left.push(id);
      else right.push(id);
    }
  }

  return { left, right };
}

interface HistoryItem {
  id: string;
  keyword: string;
  timestamp: string;
  result: string;
}

interface ChatMessage {
  id: string;
  role: 'user' | 'model';
  text: string;
  image?: string;
}

export interface VoiceProfile {
  rate: number;
  pitch: number;
  volume: number;
}
export type VoiceProfiles = Record<string, VoiceProfile>;

const LOCAL_EDGE_NANAMI_URI = 'local-edge:ja-JP-NanamiNeural';
const LOCAL_EDGE_KEITA_URI = 'local-edge:ja-JP-KeitaNeural';
const TTS_PROFILES_VERSION_KEY = 'solid_studio_tts_profiles_version';
const TTS_PROFILES_VERSION = '3';

export function getDefaultProfileForVoice(nameOrUri: string): VoiceProfile {
  const lower = (nameOrUri || '').toLowerCase();
  if (lower.includes('nanami') || lower.includes('七海')) {
    return { rate: 1.25, pitch: 1.2, volume: 0.6 };
  }
  if (lower.includes('keita') || lower.includes('啓太')) {
    return { rate: 1.15, pitch: 0.5, volume: 1.0 };
  }
  if (lower.includes('ichiro') || lower.includes('一郎')) {
    return { rate: 2.0, pitch: 1.3, volume: 1.0 };
  }
  if (lower.includes('haruka') || lower.includes('はるか') || lower.includes('遥')) {
    return { rate: 1.6, pitch: 1.4, volume: 1.0 };
  }
  return { rate: 1.0, pitch: 1.0, volume: 1.0 };
}

function getVoiceShortLabel(nameOrUri: string, isEn: boolean): string {
  const lower = (nameOrUri || '').toLowerCase();
  if (nameOrUri === LOCAL_EDGE_NANAMI_URI) {
    return isEn ? 'Local Nanami' : 'ローカル七海';
  }
  if (nameOrUri === LOCAL_EDGE_KEITA_URI) {
    return isEn ? 'Local Keita' : 'ローカル啓太';
  }
  if (lower.includes('ichiro') || lower.includes('一郎')) {
    return isEn ? 'Ichiro' : '一郎';
  }
  if (lower.includes('haruka') || lower.includes('はるか') || lower.includes('遥')) {
    return isEn ? 'Haruka' : '遥';
  }
  if (lower.includes('nanami') || lower.includes('七海')) {
    return isEn ? 'Nanami (Edge)' : '七海 (Edge)';
  }
  if (lower.includes('keita') || lower.includes('啓太')) {
    return isEn ? 'Keita (Edge)' : '啓太 (Edge)';
  }
  return isEn ? 'Selected Voice' : '選択中ボイス';
}

function isAllowedBrowserVoice(v: SpeechSynthesisVoice): boolean {
  const lower = `${v.name} ${v.voiceURI}`.toLowerCase();
  const excluded = ['ayumi', 'あゆみ', 'sayaka', 'さやか'];
  if (excluded.some(k => lower.includes(k))) return false;
  const allowed = ['ichiro', '一郎', 'haruka', 'はるか', '遥', 'nanami', '七海', 'keita', '啓太'];
  return allowed.some(k => lower.includes(k));
}

function getBrowserVoiceSortOrder(v: SpeechSynthesisVoice): number {
  const lower = `${v.name} ${v.voiceURI}`.toLowerCase();
  if (lower.includes('ichiro') || lower.includes('一郎')) return 0;
  if (lower.includes('haruka') || lower.includes('はるか') || lower.includes('遥')) return 1;
  if (lower.includes('nanami') || lower.includes('七海')) return 2;
  if (lower.includes('keita') || lower.includes('啓太')) return 3;
  return 99;
}

function buildDefaultVoiceProfilesMap(browserVoices: SpeechSynthesisVoice[] = []): VoiceProfiles {
  const map: VoiceProfiles = {
    [LOCAL_EDGE_NANAMI_URI]: { rate: 1.25, pitch: 1.2, volume: 0.6 },
    [LOCAL_EDGE_KEITA_URI]: { rate: 1.15, pitch: 0.5, volume: 1.0 },
    ichiro: { rate: 2.0, pitch: 1.3, volume: 1.0 },
    haruka: { rate: 1.6, pitch: 1.4, volume: 1.0 },
    nanami: { rate: 1.25, pitch: 1.2, volume: 0.6 },
    keita: { rate: 1.15, pitch: 0.5, volume: 1.0 },
  };
  browserVoices.forEach(v => {
    const def = getDefaultProfileForVoice(v.name || v.voiceURI);
    map[v.voiceURI] = def;
    map[v.name] = def;
  });
  return map;
}

function formatRateLabel(rate: number): string {
  const rounded = Math.round(rate * 100) / 100;
  return Number.isInteger(rounded * 10) ? rounded.toFixed(1) : rounded.toFixed(2);
}

export type FontFamilyKey = 'MEIRYO' | 'MS_GOTHIC' | 'SYSTEM_UI' | 'YU_GOTHIC_UI' | 'CONSOLAS' | 'JETBRAINS_MONO' | 'MS_MINCHO';

export const FONT_FAMILY_MAP: Record<FontFamilyKey, { label: string; fontStack: string }> = {
  MEIRYO: {
    label: 'MEIRYO',
    fontStack: "'Meiryo', 'メイリオ', 'Hiragino Sans', 'ヒラギノ角ゴ ProN', sans-serif",
  },
  MS_GOTHIC: {
    label: 'MS GOTHIC',
    fontStack: "'MS Gothic', 'ＭＳ ゴシック', 'Osaka-mono', monospace, sans-serif",
  },
  SYSTEM_UI: {
    label: 'SYSTEM UI',
    fontStack: "system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
  },
  YU_GOTHIC_UI: {
    label: 'YU GOTHIC UI',
    fontStack: "'Yu Gothic UI', 'YuGothic', '游ゴシック', 'Hiragino Kaku Gothic ProN', sans-serif",
  },
  CONSOLAS: {
    label: 'CONSOLAS',
    fontStack: "'Consolas', 'Courier New', 'Menlo', monospace",
  },
  JETBRAINS_MONO: {
    label: 'JETBRAINS MONO',
    fontStack: "'JetBrains Mono', ui-monospace, SFMono-Regular, monospace",
  },
  MS_MINCHO: {
    label: 'MS MINCHO',
    fontStack: "'MS Mincho', 'ＭＳ 明朝', 'Yu Mincho', 'Hiragino Mincho ProN', serif",
  },
};

export default function App() {
  const [activeTab, setActiveTab] = useState(() => localStorage.getItem('solid_studio_active_tab') || 'SEARCH_BUFFER');
  const [theme, setTheme] = useState<Theme>(() => {
    const saved = localStorage.getItem('solid_studio_theme') as Theme;
    if (saved === 'DARK' || saved === 'BLACK' || saved === 'MID' || saved === 'RED' || saved === 'LIGHT' || saved === 'PAPER' || saved === 'MONO' || saved === 'GRAY') {
      return saved;
    }
    return 'DARK';
  });
  
  // Font settings: Editor and Interface are separate
  const [editorFont, setEditorFont] = useState<FontFamilyKey>(() => {
    return (localStorage.getItem('solid_studio_editor_font') as FontFamilyKey) || 'MEIRYO';
  });
  const [uiFont, setUiFont] = useState<FontFamilyKey>(() => {
    return (localStorage.getItem('solid_studio_ui_font') as FontFamilyKey) || 'MEIRYO';
  });

  useEffect(() => {
    localStorage.setItem('solid_studio_editor_font', editorFont);
    document.documentElement.style.setProperty('--editor-font', FONT_FAMILY_MAP[editorFont]?.fontStack || 'sans-serif');
  }, [editorFont]);

  useEffect(() => {
    localStorage.setItem('solid_studio_ui_font', uiFont);
    document.documentElement.style.setProperty('--ui-font', FONT_FAMILY_MAP[uiFont]?.fontStack || 'sans-serif');
  }, [uiFont]);

  // Settings
  const [provider, setProvider] = useState<Provider>(() => (localStorage.getItem('solid_studio_provider') as Provider) || 'GEMINI');
  const [apiKey, setApiKey] = useState(() => localStorage.getItem('solid_studio_api_key') || '');
  const [groqApiKey, setGroqApiKey] = useState(() => localStorage.getItem('solid_studio_groq_api_key') || localStorage.getItem('solid_studio_github_api_key') || '');
  const [engine, setEngine] = useState<EngineType>(() => (localStorage.getItem('solid_studio_engine') as EngineType) || 'BALANCED');
  const [density, setDensity] = useState(() => Number(localStorage.getItem('solid_studio_density') || '64'));
  const [outputFormat, setOutputFormat] = useState<OutputFormat>(() => (localStorage.getItem('solid_studio_output_format') as OutputFormat) || 'STANDARD');
  const [fontSizeRem, setFontSizeRem] = useState(() => Number(localStorage.getItem('solid_studio_font_size') || '0.85')); // Slider driven font size
  const [lineHeight, setLineHeight] = useState(() => Number(localStorage.getItem('solid_studio_line_height') || '1.6'));
  const [textAlign, setTextAlign] = useState<'left'|'center'|'right'>(() => (localStorage.getItem('solid_studio_text_align') as 'left'|'center'|'right') || 'left');
  const [paperMode, setPaperMode] = useState(() => localStorage.getItem('solid_studio_paper_mode') === 'true'); // Paper mode for text area
  const [isVertical, setIsVertical] = useState(() => localStorage.getItem('solid_studio_is_vertical') === 'true'); // Vertical writing mode
  const [isSidebarOpen, setIsSidebarOpen] = useState(() => localStorage.getItem('solid_studio_is_sidebar_open') !== 'false');
  const [isSidebarsCollapsed, setIsSidebarsCollapsed] = useState(() => localStorage.getItem('solid_studio_sidebars_collapsed') === 'true');

  useEffect(() => {
    localStorage.setItem('solid_studio_sidebars_collapsed', String(isSidebarsCollapsed));
  }, [isSidebarsCollapsed]);
  const [leftSidebarWidth, setLeftSidebarWidth] = useState<number>(() => {
    const saved = localStorage.getItem('solid_studio_left_sidebar_width');
    const parsed = saved ? parseInt(saved, 10) : 260;
    return !isNaN(parsed) && parsed >= 180 && parsed <= 600 ? parsed : 260;
  });
  const [rightSidebarWidth, setRightSidebarWidth] = useState<number>(() => {
    const saved = localStorage.getItem('solid_studio_right_sidebar_width');
    const parsed = saved ? parseInt(saved, 10) : 260;
    return !isNaN(parsed) && parsed >= 200 && parsed <= 600 ? parsed : 260;
  });
  const [isResizingLeft, setIsResizingLeft] = useState(false);
  const [isResizingRight, setIsResizingRight] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [language, setLanguage] = useState<'JP' | 'EN'>(() => (localStorage.getItem('solid_studio_language') as 'JP' | 'EN') || 'JP');

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const editScrollContainerRef = useRef<HTMLTextAreaElement | null>(null);
  const searchViewRef = useRef<HTMLDivElement | null>(null);

  // Maintain real-time reference to isVertical so listeners never miss updates
  const isVerticalRef = useRef(isVertical);
  useEffect(() => {
    isVerticalRef.current = isVertical;
    if (isVertical && searchViewRef.current) {
      searchViewRef.current.scrollTop = 0;
    }
  }, [isVertical]);

  const handleVerticalScroll = useCallback((container: HTMLElement, deltaY: number) => {
    if (deltaY === 0) return;
    const prev = container.scrollLeft;
    container.scrollBy({ left: -deltaY });
    if (container.scrollLeft === prev) {
      container.scrollLeft -= deltaY;
    }
  }, []);

  // Callback ref for SEARCH_BUFFER container - automatically binds whenever element mounts/remounts
  const setScrollContainerRef = useCallback((node: HTMLDivElement | null) => {
    scrollContainerRef.current = node;
    if (!node) return;

    const handleWheel = (e: WheelEvent) => {
      if (isVerticalRef.current && e.deltaY !== 0) {
        e.preventDefault();
        e.stopPropagation();
        handleVerticalScroll(node, e.deltaY);
      }
    };

    node.addEventListener('wheel', handleWheel, { passive: false });
  }, [handleVerticalScroll]);

  // Callback ref for EDIT_BUFFER textarea
  const setEditScrollContainerRef = useCallback((node: HTMLTextAreaElement | null) => {
    editScrollContainerRef.current = node;
    if (!node) return;

    const handleWheel = (e: WheelEvent) => {
      if (isVerticalRef.current && e.deltaY !== 0) {
        e.preventDefault();
        handleVerticalScroll(node, e.deltaY);
      }
    };

    node.addEventListener('wheel', handleWheel, { passive: false });
  }, [handleVerticalScroll]);

  // Delegated wheel listener on persistent search view wrapper
  useEffect(() => {
    const container = searchViewRef.current;
    if (!container) return;

    const handleWheel = (e: WheelEvent) => {
      if (isVerticalRef.current && e.deltaY !== 0) {
        const scroller = scrollContainerRef.current;
        if (scroller) {
          e.preventDefault();
          handleVerticalScroll(scroller, e.deltaY);
        }
      }
    };

    container.addEventListener('wheel', handleWheel, { passive: false });
    return () => container.removeEventListener('wheel', handleWheel);
  }, [handleVerticalScroll]);

  useEffect(() => {
    const handleFullscreenChange = () => {
      setIsFullscreen(!!document.fullscreenElement);
    };
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', handleFullscreenChange);
  }, []);

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen().catch(console.error);
    } else {
      if (document.exitFullscreen) {
        document.exitFullscreen().catch(console.error);
      }
    }
  };

  // TTS State & Voice Profiles
  const [voiceProfiles, setVoiceProfiles] = useState<VoiceProfiles>(() => {
    const defaults = buildDefaultVoiceProfilesMap();
    try {
      const saved = localStorage.getItem('solid_studio_tts_voice_profiles');
      const savedVer = localStorage.getItem(TTS_PROFILES_VERSION_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as VoiceProfiles;
        if (savedVer === TTS_PROFILES_VERSION && Object.keys(parsed).length > 0) {
          return { ...defaults, ...parsed };
        }
        // Migrate from v1: remove ayumi/sayaka, ensure local-edge & updated Ichiro/Haruka/Nanami/Keita presets
        const migrated: VoiceProfiles = { ...defaults };
        for (const [key, val] of Object.entries(parsed)) {
          const lower = key.toLowerCase();
          if (lower.includes('ayumi') || lower.includes('あゆみ') || lower.includes('sayaka') || lower.includes('さやか')) {
            continue;
          }
          if ((lower.includes('ichiro') || lower.includes('一郎')) && val.rate === 2.0 && val.pitch === 1.0 && val.volume === 1.0) {
            migrated[key] = { rate: 2.0, pitch: 1.3, volume: 1.0 };
          } else if ((lower.includes('haruka') || lower.includes('はるか') || lower.includes('遥')) && val.rate === 1.6 && val.pitch === 1.0 && val.volume === 1.0) {
            migrated[key] = { rate: 1.6, pitch: 1.4, volume: 1.0 };
          } else if ((lower.includes('nanami') || lower.includes('七海')) && val.rate === 1.25 && val.pitch === 1.2 && val.volume === 0.8) {
            migrated[key] = { rate: 1.25, pitch: 1.2, volume: 0.6 };
          } else {
            migrated[key] = val;
          }
        }
        localStorage.setItem(TTS_PROFILES_VERSION_KEY, TTS_PROFILES_VERSION);
        return migrated;
      }
    } catch (e) {
      console.error('Failed to parse voice profiles', e);
    }
    localStorage.setItem(TTS_PROFILES_VERSION_KEY, TTS_PROFILES_VERSION);
    return defaults;
  });

  const [ttsVoices, setTtsVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [ttsVoiceURI, setTtsVoiceURI] = useState(() => {
    const saved = localStorage.getItem('tts_voice_uri') || '';
    const lower = saved.toLowerCase();
    if (!saved || lower.includes('ayumi') || lower.includes('あゆみ') || lower.includes('sayaka') || lower.includes('さやか')) {
      return LOCAL_EDGE_NANAMI_URI;
    }
    return saved;
  });

  const getInitialTtsValue = (field: keyof VoiceProfile): number => {
    const savedURI = localStorage.getItem('tts_voice_uri') || '';
    const lower = savedURI.toLowerCase();
    const effectiveURI = (!savedURI || lower.includes('ayumi') || lower.includes('あゆみ') || lower.includes('sayaka') || lower.includes('さやか'))
      ? LOCAL_EDGE_NANAMI_URI
      : savedURI;
    return voiceProfiles[effectiveURI]?.[field] ?? getDefaultProfileForVoice(effectiveURI)[field];
  };

  const [ttsRate, setTtsRate] = useState(() => getInitialTtsValue('rate'));
  const [ttsPitch, setTtsPitch] = useState(() => getInitialTtsValue('pitch'));
  const [ttsVolume, setTtsVolume] = useState(() => getInitialTtsValue('volume'));
  const [ttsIsPlaying, setTtsIsPlaying] = useState(false);
  const [ttsIsPaused, setTtsIsPaused] = useState(false);
  const [resetStatus, setResetStatus] = useState<'single' | 'all' | null>(null);
  const [localEdgeHealth, setLocalEdgeHealth] = useState<'checking' | 'online' | 'offline'>('checking');
  const [localEdgeError, setLocalEdgeError] = useState<string | null>(null);

  const localEdgePlayerRef = useRef<LocalEdgeTtsPlayer | null>(null);
  if (!localEdgePlayerRef.current) {
    localEdgePlayerRef.current = new LocalEdgeTtsPlayer();
  }
  const ttsUtteranceRef = useRef<SpeechSynthesisUtterance | null>(null);
  const ttsVoicesRef = useRef<SpeechSynthesisVoice[]>([]);
  const ttsChunksRef = useRef<string[]>([]);
  const ttsChunkIdxRef = useRef<number>(0);
  const ttsIsPlayingRef = useRef<boolean>(false);
  const ttsIsPausedRef = useRef<boolean>(false);
  const ttsSessionRef = useRef<number>(0);

  // Search/Edit State
  const [prompt, setPrompt] = useState('');
  const [isSearching, setIsSearching] = useState(false);
  const [output, setOutput] = useState(() => localStorage.getItem('solid_studio_output') || '');
  const [editContent, setEditContent] = useState('');
  
  // Attached Image
  const [attachedImage, setAttachedImage] = useState<string | null>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);

  // History & I/O
  const [history, setHistory] = useState<HistoryItem[]>(() => {
    try {
      const saved = localStorage.getItem('solid_studio_history');
      if (saved) return JSON.parse(saved);
    } catch (e) {
      console.error('Failed to load history', e);
    }
    return [];
  });
  const [copyStatus, setCopyStatus] = useState('結果をコピー (COPY)');
  const [importStatus, setImportStatus] = useState('インポート (IMPORT)');
  const importFileRef = useRef<HTMLInputElement>(null);
  const [isHistorySelectMode, setIsHistorySelectMode] = useState(false);
  const [selectedHistoryIds, setSelectedHistoryIds] = useState<Set<string>>(new Set());
  const [lastHistoryClickedId, setLastHistoryClickedId] = useState<string | null>(null);
  const [isHistoryManagerOpen, setIsHistoryManagerOpen] = useState(false);

  const [isThemeMenuOpen, setIsThemeMenuOpen] = useState(false);
  const themeMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isThemeMenuOpen) return;
    const handleOutsideClick = (e: MouseEvent) => {
      if (themeMenuRef.current && !themeMenuRef.current.contains(e.target as Node)) {
        setIsThemeMenuOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsThemeMenuOpen(false);
    };
    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [isThemeMenuOpen]);

  const handleCycleTheme = () => {
    const idx = THEME_OPTIONS.findIndex((opt) => opt.id === theme);
    const nextIdx = (idx + 1) % THEME_OPTIONS.length;
    setTheme(THEME_OPTIONS[nextIdx].id);
  };

  const currentThemeOption = THEME_OPTIONS.find((opt) => opt.id === theme) || THEME_OPTIONS[0];

  // Sidebar module ordering & cross-sidebar drag-and-drop state
  const [sidebarLayout, setSidebarLayout] = useState<SidebarLayout>(() => {
    try {
      const saved = localStorage.getItem(SIDEBAR_LAYOUT_STORAGE_KEY);
      if (saved) return normalizeSidebarLayout(JSON.parse(saved));
    } catch {
      // Ignore storage errors
    }
    return DEFAULT_SIDEBAR_LAYOUT;
  });
  const [dragReadyModuleId, setDragReadyModuleId] = useState<SidebarModuleId | null>(null);
  const [draggedModuleId, setDraggedModuleId] = useState<SidebarModuleId | null>(null);
  const [dropIndicator, setDropIndicator] = useState<{
    side: SidebarSide;
    targetId: SidebarModuleId | null;
    position: 'before' | 'after';
  } | null>(null);

  useEffect(() => {
    localStorage.setItem(SIDEBAR_LAYOUT_STORAGE_KEY, JSON.stringify(sidebarLayout));
  }, [sidebarLayout]);

  useEffect(() => {
    if (!dragReadyModuleId || draggedModuleId) return;
    const clearReady = () => setDragReadyModuleId(null);
    window.addEventListener('pointerup', clearReady);
    window.addEventListener('mouseup', clearReady);
    return () => {
      window.removeEventListener('pointerup', clearReady);
      window.removeEventListener('mouseup', clearReady);
    };
  }, [dragReadyModuleId, draggedModuleId]);

  const moduleSectionNumbers = useMemo(() => {
    const map = {} as Record<SidebarModuleId, string>;
    const ordered = [...sidebarLayout.left, ...sidebarLayout.right];
    ordered.forEach((id, idx) => {
      map[id] = String(idx + 1).padStart(2, '0');
    });
    return map;
  }, [sidebarLayout]);

  const moveSidebarModule = useCallback(
    (
      sourceId: SidebarModuleId,
      targetSide: SidebarSide,
      targetId: SidebarModuleId | null,
      position: 'before' | 'after'
    ) => {
      if (sourceId === targetId) return;
      setSidebarLayout((prev) => {
        const nextLeft = prev.left.filter((id) => id !== sourceId);
        const nextRight = prev.right.filter((id) => id !== sourceId);
        const targetList = targetSide === 'left' ? nextLeft : nextRight;

        if (targetId === null) {
          targetList.push(sourceId);
        } else {
          const idx = targetList.indexOf(targetId);
          if (idx === -1) {
            targetList.push(sourceId);
          } else {
            const insertIdx = position === 'before' ? idx : idx + 1;
            targetList.splice(insertIdx, 0, sourceId);
          }
        }
        return { left: nextLeft, right: nextRight };
      });
      setDraggedModuleId(null);
      setDragReadyModuleId(null);
      setDropIndicator(null);
    },
    []
  );

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('solid_studio_theme', theme);
    const metaThemeColor = document.querySelector('meta[name="theme-color"]');
    if (metaThemeColor) {
      const THEME_HEADER_BG: Record<Theme, string> = {
        DARK: '#090b10',
        BLACK: '#050505',
        MID: '#1b1d25',
        RED: '#0d0404',
        LIGHT: '#e2e8f0',
        PAPER: '#EBE4D5',
        MONO: '#fbfbfb',
        GRAY: '#c7c7c7'
      };
      metaThemeColor.setAttribute('content', THEME_HEADER_BG[theme] || '#090b10');
    }
  }, [theme]);

  // Load browser TTS voices (Filtered to: Ichiro, Haruka, Nanami, Keita only; Ayumi/Sayaka excluded)
  useEffect(() => {
    const loadVoices = () => {
      const allVoices = window.speechSynthesis.getVoices();
      const matchedVoices = allVoices
        .filter(isAllowedBrowserVoice)
        .sort((a, b) => getBrowserVoiceSortOrder(a) - getBrowserVoiceSortOrder(b));

      ttsVoicesRef.current = matchedVoices;
      setTtsVoices(matchedVoices);

      setTtsVoiceURI(prev => {
        if (isLocalEdgeVoiceURI(prev)) return prev;
        if (prev && matchedVoices.some(v => v.voiceURI === prev)) return prev;
        return LOCAL_EDGE_NANAMI_URI;
      });
    };
    loadVoices();
    window.speechSynthesis.onvoiceschanged = loadVoices;
    return () => {
      ttsSessionRef.current += 1;
      localEdgePlayerRef.current?.stop();
      window.speechSynthesis.cancel();
    };
  }, []);

  const handleRecheckLocalEdge = useCallback(async () => {
    setLocalEdgeHealth('checking');
    setLocalEdgeError(null);
    const ok = await checkLocalEdgeTtsHealth();
    setLocalEdgeHealth(ok ? 'online' : 'offline');
  }, []);

  useEffect(() => {
    void handleRecheckLocalEdge();
  }, [handleRecheckLocalEdge]);

  // Unified voice list: Local Edge-TTS Nanami & Keita at the top, followed by browser voices
  const unifiedVoiceOptions = useMemo(() => {
    const localOpts = LOCAL_EDGE_VOICES.map(v => ({
      voiceURI: v.voiceURI,
      label: language === 'EN'
        ? (v.voiceId.includes('Nanami') ? 'Local Nanami (ja-JP-NanamiNeural)' : 'Local Keita (ja-JP-KeitaNeural)')
        : v.name,
      isLocalEdge: true,
    }));
    const browserOpts = ttsVoices.map(v => ({
      voiceURI: v.voiceURI,
      label: `${v.name} (${v.lang})`,
      isLocalEdge: false,
    }));
    return [...localOpts, ...browserOpts];
  }, [ttsVoices, language]);

  // Window position & size memory with safe centering
  useEffect(() => {
    try {
      const savedX = localStorage.getItem("solid_studio_win_x");
      const savedY = localStorage.getItem("solid_studio_win_y");
      const savedW = localStorage.getItem("solid_studio_win_w");
      const savedH = localStorage.getItem("solid_studio_win_h");

      if (savedW && savedH && savedX !== null && savedY !== null) {
        const w = parseInt(savedW, 10);
        const h = parseInt(savedH, 10);
        const x = parseInt(savedX, 10);
        const y = parseInt(savedY, 10);

        if (w >= 600 && h >= 400) {
          window.resizeTo(w, h);
          const availLeft = (window.screen as any).availLeft || 0;
          const availTop = (window.screen as any).availTop || 0;
          const availW = window.screen.availWidth || 1920;
          const availH = window.screen.availHeight || 1080;

          if (x >= availLeft - 100 && x < availLeft + availW && y >= availTop - 100 && y < availTop + availH) {
            window.moveTo(x, y);
          }
        }
      } else {
        // First launch: center on screen
        const w = 1280, h = 850;
        const availLeft = (window.screen as any).availLeft || 0;
        const availTop = (window.screen as any).availTop || 0;
        const left = Math.max(availLeft, availLeft + Math.round((window.screen.availWidth - w) / 2));
        const top = Math.max(availTop, availTop + Math.round((window.screen.availHeight - h) / 2));
        window.resizeTo(w, h);
        window.moveTo(left, top);
      }
    } catch (e) {
      console.warn("Window positioning restricted by browser", e);
    }
  }, []);

  // Track window position and size on resize or before unload
  useEffect(() => {
    let debounceTimer: any;
    const saveMetrics = () => {
      try {
        const x = window.screenX !== undefined ? window.screenX : window.screenLeft;
        const y = window.screenY !== undefined ? window.screenY : window.screenTop;
        const w = window.outerWidth;
        const h = window.outerHeight;
        if (w >= 600 && h >= 400) {
          localStorage.setItem("solid_studio_win_x", String(x));
          localStorage.setItem("solid_studio_win_y", String(y));
          localStorage.setItem("solid_studio_win_w", String(w));
          localStorage.setItem("solid_studio_win_h", String(h));
        }
      } catch {}
    };

    const handleResize = () => {
      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(saveMetrics, 300);
    };

    window.addEventListener("resize", handleResize);
    window.addEventListener("beforeunload", saveMetrics);
    return () => {
      window.removeEventListener("resize", handleResize);
      window.removeEventListener("beforeunload", saveMetrics);
      clearTimeout(debounceTimer);
    };
  }, []);

  const ttsStop = useCallback(() => {
    ttsSessionRef.current += 1;
    localEdgePlayerRef.current?.stop();
    window.speechSynthesis.cancel();
    ttsIsPlayingRef.current = false;
    ttsIsPausedRef.current = false;
    setTtsIsPlaying(false);
    setTtsIsPaused(false);
  }, []);

  // Stop TTS when output changes
  useEffect(() => {
    ttsStop();
    ttsChunksRef.current = [];
    ttsChunkIdxRef.current = 0;
  }, [output, ttsStop]);

  const startChunkPlayback = useCallback((
    chunks: string[],
    startIndex: number,
    voiceURI: string,
    profile: VoiceProfile
  ) => {
    if (!chunks.length || startIndex >= chunks.length) {
      ttsStop();
      return;
    }

    const sessionId = ++ttsSessionRef.current;
    localEdgePlayerRef.current?.stop();
    window.speechSynthesis.cancel();

    ttsChunksRef.current = chunks;
    ttsChunkIdxRef.current = startIndex;
    ttsIsPlayingRef.current = true;
    ttsIsPausedRef.current = false;
    setTtsIsPlaying(true);
    setTtsIsPaused(false);
    setLocalEdgeError(null);

    if (isLocalEdgeVoiceURI(voiceURI)) {
      const voiceId = getLocalEdgeVoiceId(voiceURI);
      void localEdgePlayerRef.current?.playChunks({
        chunks,
        startIndex,
        voiceId,
        rate: profile.rate,
        pitch: profile.pitch,
        volume: profile.volume,
        onChunkStart: (idx) => {
          if (sessionId === ttsSessionRef.current) {
            ttsChunkIdxRef.current = idx;
          }
        },
        onComplete: () => {
          if (sessionId === ttsSessionRef.current) {
            ttsIsPlayingRef.current = false;
            ttsIsPausedRef.current = false;
            setTtsIsPlaying(false);
            setTtsIsPaused(false);
          }
        },
        onError: (err) => {
          console.error('[LocalEdgeTTS]', err);
          if (sessionId === ttsSessionRef.current) {
            ttsIsPlayingRef.current = false;
            ttsIsPausedRef.current = false;
            setTtsIsPlaying(false);
            setTtsIsPaused(false);
            setLocalEdgeError(
              language === 'EN'
                ? `Edge-TTS error: ${err.message}`
                : `Edge-TTS エラー: ${err.message}`
            );
            void checkLocalEdgeTtsHealth().then((ok) => {
              setLocalEdgeHealth(ok ? 'online' : 'offline');
            });
          }
        },
      });
      return;
    }

    // Browser Web Speech API chunked playback (enables relay & avoids Chrome long-utterance cutoff)
    const playBrowserChunk = (idx: number) => {
      if (sessionId !== ttsSessionRef.current) return;
      if (idx >= chunks.length) {
        ttsIsPlayingRef.current = false;
        ttsIsPausedRef.current = false;
        setTtsIsPlaying(false);
        setTtsIsPaused(false);
        return;
      }

      ttsChunkIdxRef.current = idx;
      const utterance = new SpeechSynthesisUtterance(chunks[idx]);
      const availableVoices = ttsVoicesRef.current.length > 0
        ? ttsVoicesRef.current
        : window.speechSynthesis.getVoices();
      const voice = availableVoices.find(v => v.voiceURI === voiceURI);
      if (voice) utterance.voice = voice;
      utterance.rate = profile.rate;
      utterance.pitch = profile.pitch;
      utterance.volume = profile.volume;

      utterance.onend = () => {
        if (sessionId !== ttsSessionRef.current) return;
        playBrowserChunk(idx + 1);
      };
      utterance.onerror = () => {
        if (sessionId !== ttsSessionRef.current) return;
        ttsIsPlayingRef.current = false;
        ttsIsPausedRef.current = false;
        setTtsIsPlaying(false);
        setTtsIsPaused(false);
      };

      ttsUtteranceRef.current = utterance;
      window.speechSynthesis.speak(utterance);
    };

    playBrowserChunk(startIndex);
  }, [ttsStop, language]);

  const ttsPause = useCallback(() => {
    if (!ttsIsPlayingRef.current || ttsIsPausedRef.current) return;
    ttsIsPausedRef.current = true;
    setTtsIsPaused(true);
    if (isLocalEdgeVoiceURI(ttsVoiceURI)) {
      void localEdgePlayerRef.current?.pause();
    } else {
      window.speechSynthesis.pause();
    }
  }, [ttsVoiceURI]);

  const ttsResume = useCallback(() => {
    if (!ttsIsPlayingRef.current || !ttsIsPausedRef.current) return;
    ttsIsPausedRef.current = false;
    setTtsIsPaused(false);
    if (isLocalEdgeVoiceURI(ttsVoiceURI)) {
      void localEdgePlayerRef.current?.resume();
    } else {
      if (window.speechSynthesis.paused || window.speechSynthesis.speaking) {
        window.speechSynthesis.resume();
      } else if (ttsChunksRef.current.length > 0) {
        const resumeIdx = Math.min(ttsChunkIdxRef.current, ttsChunksRef.current.length - 1);
        startChunkPlayback(ttsChunksRef.current, resumeIdx, ttsVoiceURI, {
          rate: ttsRate,
          pitch: ttsPitch,
          volume: ttsVolume,
        });
      }
    }
  }, [ttsVoiceURI, startChunkPlayback, ttsRate, ttsPitch, ttsVolume]);

  const ttsTogglePause = useCallback(() => {
    if (!ttsIsPlayingRef.current) return;
    if (ttsIsPausedRef.current) {
      ttsResume();
    } else {
      ttsPause();
    }
  }, [ttsPause, ttsResume]);

  // Press Spacebar during TTS playback to pause / resume (skip when typing in text inputs/editors)
  useEffect(() => {
    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      if (e.code !== 'Space' && e.key !== ' ') return;
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
      if (!ttsIsPlayingRef.current) return;

      const isTextEditable = (el: HTMLElement | null) => {
        if (!el) return false;
        if (el.isContentEditable) return true;
        const tag = el.tagName;
        if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
        if (tag === 'INPUT') {
          const inputType = ((el as HTMLInputElement).type || 'text').toLowerCase();
          return !['range', 'button', 'checkbox', 'radio', 'submit', 'reset', 'file', 'color'].includes(inputType);
        }
        return false;
      };

      const target = e.target as HTMLElement | null;
      const active = document.activeElement as HTMLElement | null;
      if (isTextEditable(target) || isTextEditable(active)) return;

      e.preventDefault();
      ttsTogglePause();
    };

    window.addEventListener('keydown', handleGlobalKeyDown, true);
    return () => {
      window.removeEventListener('keydown', handleGlobalKeyDown, true);
    };
  }, [ttsTogglePause]);

  const stripMarkdownForTts = useCallback((raw: string) => {
    return raw
      .replace(/^\s*\|?[\s:-]+\|[\s|:-]*$/gm, '')
      .replace(/^\s*[-*_]{3,}\s*$/gm, '')
      .replace(/#{1,6}\s+/g, '')
      .replace(/[\*_`~<>[\]]/g, '')
      .replace(/\|/g, ' ')
      .replace(/&/g, ' ');
  }, []);

  const ttsPlayFromTop = useCallback(() => {
    if (!output) return;
    const plain = stripMarkdownForTts(output);
    const chunks = splitTextIntoChunks(plain);
    startChunkPlayback(chunks, 0, ttsVoiceURI, {
      rate: ttsRate,
      pitch: ttsPitch,
      volume: ttsVolume,
    });
  }, [output, stripMarkdownForTts, startChunkPlayback, ttsVoiceURI, ttsRate, ttsPitch, ttsVolume]);

  const ttsPlayFromParagraph = useCallback((paragraphText: string) => {
    if (!output || !paragraphText) return;
    const plain = stripMarkdownForTts(output);
    const snippet = paragraphText.trim().substring(0, 30);
    let idx = plain.indexOf(snippet);
    if (idx === -1 && snippet.length > 12) {
      idx = plain.indexOf(snippet.substring(0, 12));
    }
    const fromHere = idx > -1 ? plain.substring(idx) : plain;
    const chunks = splitTextIntoChunks(fromHere);
    startChunkPlayback(chunks, 0, ttsVoiceURI, {
      rate: ttsRate,
      pitch: ttsPitch,
      volume: ttsVolume,
    });
  }, [output, stripMarkdownForTts, startChunkPlayback, ttsVoiceURI, ttsRate, ttsPitch, ttsVolume]);

  const resolveProfileForVoice = useCallback((uri: string, profiles: VoiceProfiles, voices: SpeechSynthesisVoice[]): VoiceProfile => {
    const voiceObj = voices.find(v => v.voiceURI === uri);
    const saved = profiles[uri] || (voiceObj?.name ? profiles[voiceObj.name] : undefined);
    const def = getDefaultProfileForVoice(voiceObj?.name || uri);
    if (saved) {
      return {
        rate: saved.rate ?? def.rate,
        pitch: saved.pitch ?? def.pitch,
        volume: saved.volume ?? def.volume,
      };
    }
    return def;
  }, []);

  // Load voice-specific profile whenever ttsVoiceURI changes
  useEffect(() => {
    if (!ttsVoiceURI) return;
    const profile = resolveProfileForVoice(ttsVoiceURI, voiceProfiles, ttsVoices);
    setTtsRate(profile.rate);
    setTtsPitch(profile.pitch);
    setTtsVolume(profile.volume);
  }, [ttsVoiceURI, ttsVoices]); // eslint-disable-line react-hooks/exhaustive-deps

  // Persist voice profiles to localStorage
  useEffect(() => {
    localStorage.setItem('solid_studio_tts_voice_profiles', JSON.stringify(voiceProfiles));
    localStorage.setItem(TTS_PROFILES_VERSION_KEY, TTS_PROFILES_VERSION);
  }, [voiceProfiles]);

  // Switch voice (with seamless relay playback if currently speaking!)
  const handleVoiceChange = useCallback((newURI: string) => {
    setTtsVoiceURI(newURI);
    setLocalEdgeError(null);
    const nextProfile = resolveProfileForVoice(newURI, voiceProfiles, ttsVoices);
    setTtsRate(nextProfile.rate);
    setTtsPitch(nextProfile.pitch);
    setTtsVolume(nextProfile.volume);

    if ((ttsIsPlayingRef.current || ttsIsPausedRef.current) && ttsChunksRef.current.length > 0) {
      const resumeIdx = Math.min(ttsChunkIdxRef.current, ttsChunksRef.current.length - 1);
      startChunkPlayback(ttsChunksRef.current, resumeIdx, newURI, nextProfile);
    }
  }, [ttsVoices, voiceProfiles, resolveProfileForVoice, startChunkPlayback]);

  // Reset only the currently selected voice to its default preset
  const handleResetSelectedVoiceProfile = useCallback(() => {
    if (!ttsVoiceURI) return;
    const currentVoice = ttsVoices.find(v => v.voiceURI === ttsVoiceURI);
    const def = getDefaultProfileForVoice(currentVoice?.name || ttsVoiceURI);

    setVoiceProfiles(prev => {
      const next = { ...prev, [ttsVoiceURI]: def };
      if (currentVoice?.name) next[currentVoice.name] = def;
      return next;
    });

    setTtsRate(def.rate);
    setTtsPitch(def.pitch);
    setTtsVolume(def.volume);
    if (ttsIsPlayingRef.current && isLocalEdgeVoiceURI(ttsVoiceURI)) {
      localEdgePlayerRef.current?.setVolume(def.volume);
    }

    setResetStatus('single');
    setTimeout(() => setResetStatus(null), 2000);
  }, [ttsVoices, ttsVoiceURI]);

  // Reset all voices to their default presets
  const handleResetAllVoiceProfiles = useCallback(() => {
    const defaultMap = buildDefaultVoiceProfilesMap(ttsVoices);
    setVoiceProfiles(defaultMap);
    localStorage.setItem('solid_studio_tts_voice_profiles', JSON.stringify(defaultMap));
    localStorage.setItem(TTS_PROFILES_VERSION_KEY, TTS_PROFILES_VERSION);

    const currentVoice = ttsVoices.find(v => v.voiceURI === ttsVoiceURI);
    const activeDef = getDefaultProfileForVoice(currentVoice?.name || ttsVoiceURI);
    setTtsRate(activeDef.rate);
    setTtsPitch(activeDef.pitch);
    setTtsVolume(activeDef.volume);
    if (ttsIsPlayingRef.current && isLocalEdgeVoiceURI(ttsVoiceURI)) {
      localEdgePlayerRef.current?.setVolume(activeDef.volume);
    }

    setResetStatus('all');
    setTimeout(() => setResetStatus(null), 2000);
  }, [ttsVoices, ttsVoiceURI]);

  const handleRateChange = useCallback((newRate: number) => {
    setTtsRate(newRate);
    if (ttsVoiceURI) {
      const voiceObj = ttsVoices.find(v => v.voiceURI === ttsVoiceURI);
      const voiceName = voiceObj?.name;
      setVoiceProfiles(prev => {
        const next = { ...prev };
        const updated: VoiceProfile = {
          rate: newRate,
          pitch: prev[ttsVoiceURI]?.pitch ?? ttsPitch,
          volume: prev[ttsVoiceURI]?.volume ?? ttsVolume,
        };
        next[ttsVoiceURI] = updated;
        if (voiceName) next[voiceName] = updated;
        return next;
      });
    }
  }, [ttsVoiceURI, ttsVoices, ttsPitch, ttsVolume]);

  const handlePitchChange = useCallback((newPitch: number) => {
    setTtsPitch(newPitch);
    if (ttsVoiceURI) {
      const voiceObj = ttsVoices.find(v => v.voiceURI === ttsVoiceURI);
      const voiceName = voiceObj?.name;
      setVoiceProfiles(prev => {
        const next = { ...prev };
        const updated: VoiceProfile = {
          rate: prev[ttsVoiceURI]?.rate ?? ttsRate,
          pitch: newPitch,
          volume: prev[ttsVoiceURI]?.volume ?? ttsVolume,
        };
        next[ttsVoiceURI] = updated;
        if (voiceName) next[voiceName] = updated;
        return next;
      });
    }
  }, [ttsVoiceURI, ttsVoices, ttsRate, ttsVolume]);

  const handleVolumeChange = useCallback((newVolume: number) => {
    setTtsVolume(newVolume);
    if (ttsIsPlayingRef.current && isLocalEdgeVoiceURI(ttsVoiceURI)) {
      localEdgePlayerRef.current?.setVolume(newVolume);
    }
    if (ttsVoiceURI) {
      const voiceObj = ttsVoices.find(v => v.voiceURI === ttsVoiceURI);
      const voiceName = voiceObj?.name;
      setVoiceProfiles(prev => {
        const next = { ...prev };
        const updated: VoiceProfile = {
          rate: prev[ttsVoiceURI]?.rate ?? ttsRate,
          pitch: prev[ttsVoiceURI]?.pitch ?? ttsPitch,
          volume: newVolume,
        };
        next[ttsVoiceURI] = updated;
        if (voiceName) next[voiceName] = updated;
        return next;
      });
    }
  }, [ttsVoiceURI, ttsVoices, ttsRate, ttsPitch]);

  // Persist history, API Key, and output
  useEffect(() => {
    localStorage.setItem('solid_studio_history', JSON.stringify(history));
  }, [history]);
  useEffect(() => {
    localStorage.setItem('solid_studio_api_key', apiKey);
  }, [apiKey]);
  useEffect(() => {
    localStorage.setItem('solid_studio_groq_api_key', groqApiKey);
  }, [groqApiKey]);
  useEffect(() => {
    localStorage.setItem('solid_studio_provider', provider);
  }, [provider]);
  useEffect(() => {
    localStorage.setItem('solid_studio_output', output);
  }, [output]);

  // Persist TTS settings
  useEffect(() => { localStorage.setItem('tts_rate', String(ttsRate)); }, [ttsRate]);
  useEffect(() => { localStorage.setItem('tts_pitch', String(ttsPitch)); }, [ttsPitch]);
  useEffect(() => { localStorage.setItem('tts_volume', String(ttsVolume)); }, [ttsVolume]);
  useEffect(() => { localStorage.setItem('tts_voice_uri', ttsVoiceURI); }, [ttsVoiceURI]);
  useEffect(() => { localStorage.setItem('solid_studio_theme', theme); }, [theme]);
  useEffect(() => { localStorage.setItem('solid_studio_active_tab', activeTab); }, [activeTab]);
  useEffect(() => { localStorage.setItem('solid_studio_engine', engine); }, [engine]);
  useEffect(() => { localStorage.setItem('solid_studio_density', String(density)); }, [density]);
  useEffect(() => { localStorage.setItem('solid_studio_output_format', outputFormat); }, [outputFormat]);
  useEffect(() => { localStorage.setItem('solid_studio_font_size', String(fontSizeRem)); }, [fontSizeRem]);
  useEffect(() => { localStorage.setItem('solid_studio_line_height', String(lineHeight)); }, [lineHeight]);
  useEffect(() => { localStorage.setItem('solid_studio_text_align', textAlign); }, [textAlign]);
  useEffect(() => { localStorage.setItem('solid_studio_paper_mode', String(paperMode)); }, [paperMode]);
  useEffect(() => { localStorage.setItem('solid_studio_is_vertical', String(isVertical)); }, [isVertical]);
  useEffect(() => { localStorage.setItem('solid_studio_is_sidebar_open', String(isSidebarOpen)); }, [isSidebarOpen]);
  useEffect(() => { localStorage.setItem('solid_studio_left_sidebar_width', String(leftSidebarWidth)); }, [leftSidebarWidth]);
  useEffect(() => { localStorage.setItem('solid_studio_right_sidebar_width', String(rightSidebarWidth)); }, [rightSidebarWidth]);

  useEffect(() => {
    if (isResizingLeft || isResizingRight) {
      document.body.style.userSelect = 'none';
      document.body.style.cursor = 'col-resize';
    } else {
      document.body.style.userSelect = '';
      document.body.style.cursor = '';
    }
    return () => {
      document.body.style.userSelect = '';
      document.body.style.cursor = '';
    };
  }, [isResizingLeft, isResizingRight]);

  const handleLeftResizeStart = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsResizingLeft(true);
    const startX = e.clientX;
    const startW = leftSidebarWidth;

    const handlePointerMove = (ev: PointerEvent) => {
      const delta = ev.clientX - startX;
      const maxW = Math.min(600, Math.floor(window.innerWidth * 0.45));
      const newW = Math.max(180, Math.min(maxW, startW + delta));
      setLeftSidebarWidth(newW);
    };

    const handlePointerUp = () => {
      setIsResizingLeft(false);
      document.removeEventListener('pointermove', handlePointerMove);
      document.removeEventListener('pointerup', handlePointerUp);
      document.removeEventListener('pointercancel', handlePointerUp);
    };

    document.addEventListener('pointermove', handlePointerMove);
    document.addEventListener('pointerup', handlePointerUp);
    document.addEventListener('pointercancel', handlePointerUp);
  }, [leftSidebarWidth]);

  const handleRightResizeStart = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsResizingRight(true);
    const startX = e.clientX;
    const startW = rightSidebarWidth;

    const handlePointerMove = (ev: PointerEvent) => {
      const delta = startX - ev.clientX;
      const maxW = Math.min(600, Math.floor(window.innerWidth * 0.45));
      const newW = Math.max(200, Math.min(maxW, startW + delta));
      setRightSidebarWidth(newW);
    };

    const handlePointerUp = () => {
      setIsResizingRight(false);
      document.removeEventListener('pointermove', handlePointerMove);
      document.removeEventListener('pointerup', handlePointerUp);
      document.removeEventListener('pointercancel', handlePointerUp);
    };

    document.addEventListener('pointermove', handlePointerMove);
    document.addEventListener('pointerup', handlePointerUp);
    document.addEventListener('pointercancel', handlePointerUp);
  }, [rightSidebarWidth]);

  useEffect(() => { 
    localStorage.setItem('solid_studio_language', language); 
    setSaveTxtStatus(language === 'EN' ? 'EXPORT (TXT)' : 'テキスト保存 (TXT)');
    setSaveJsonStatus(language === 'EN' ? 'ARCHIVE (JSON)' : '履歴保存 (JSON)');
    setArchiveDirName(prev => (prev === '未設定' || prev === 'Not Set') ? (language === 'EN' ? 'Not Set' : '未設定') : prev);
  }, [language]);

  const loadHistory = (item: HistoryItem) => {
    setPrompt(item.keyword);
    setOutput(item.result);
    setActiveTab('SEARCH_BUFFER');
  };

  const handleMoveHistoryItems = useCallback(
    (ids: Set<string>, direction: HistoryMoveDirection) => {
      if (ids.size === 0) return;
      setHistory((prev) => {
        if (prev.length <= 1) return prev;
        const arr = [...prev];
        if (direction === 'TOP') {
          const picked = arr.filter((item) => ids.has(item.id));
          const rest = arr.filter((item) => !ids.has(item.id));
          return [...picked, ...rest];
        }
        if (direction === 'BOTTOM') {
          const rest = arr.filter((item) => !ids.has(item.id));
          const picked = arr.filter((item) => ids.has(item.id));
          return [...rest, ...picked];
        }
        if (direction === 'UP') {
          for (let i = 1; i < arr.length; i++) {
            if (ids.has(arr[i].id) && !ids.has(arr[i - 1].id)) {
              const tmp = arr[i - 1];
              arr[i - 1] = arr[i];
              arr[i] = tmp;
            }
          }
          return arr;
        }
        for (let i = arr.length - 2; i >= 0; i--) {
          if (ids.has(arr[i].id) && !ids.has(arr[i + 1].id)) {
            const tmp = arr[i + 1];
            arr[i + 1] = arr[i];
            arr[i] = tmp;
          }
        }
        return arr;
      });
    },
    []
  );

  const handleDeleteHistoryItems = useCallback((ids: Set<string>) => {
    if (ids.size === 0) return;
    setHistory((prev) => prev.filter((item) => !ids.has(item.id)));
    setSelectedHistoryIds((prev) => {
      const next = new Set(prev);
      ids.forEach((id) => next.delete(id));
      return next;
    });
  }, []);

  const handleToggleHistorySelect = useCallback(
    (id: string, shiftKey = false) => {
      setSelectedHistoryIds((prev) => {
        const next = new Set(prev);
        if (shiftKey && lastHistoryClickedId && lastHistoryClickedId !== id) {
          const idxA = history.findIndex((item) => item.id === lastHistoryClickedId);
          const idxB = history.findIndex((item) => item.id === id);
          if (idxA !== -1 && idxB !== -1) {
            const [start, end] = idxA < idxB ? [idxA, idxB] : [idxB, idxA];
            for (let i = start; i <= end; i++) {
              next.add(history[i].id);
            }
            return next;
          }
        }
        if (next.has(id)) {
          next.delete(id);
        } else {
          next.add(id);
        }
        return next;
      });
      setLastHistoryClickedId(id);
    },
    [history, lastHistoryClickedId]
  );

  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (event) => {
      setAttachedImage(event.target?.result as string);
    };
    reader.readAsDataURL(file);
    e.target.value = ''; // Reset
  };

  const constructParts = (text: string, base64Image: string | null) => {
    const parts: any[] = [{ text: text || " " }];
    if (base64Image) {
      const mimeType = base64Image.split(';')[0].split(':')[1];
      const base64Data = base64Image.split(',')[1];
      parts.push({
        inlineData: {
          data: base64Data,
          mimeType: mimeType
        }
      });
    }
    return parts;
  };

  const handleExecute = async () => {
    if (!prompt.trim() && !attachedImage || isSearching) return;
    
    // Check API Key
    const currentKey = provider === 'GEMINI' ? (apiKey || process.env.GEMINI_API_KEY) : groqApiKey;
    if (!currentKey) {
      const providerNum = moduleSectionNumbers.PROVIDER || '05';
      setOutput(`// FATAL_ERROR: API_KEY_MISSING\n// パネル「${providerNum} PROVIDER & KEY」から${provider}のAPIキーを設定してください。`);
      return;
    }
    
    setIsSearching(true);
    setOutput('');
    
    try {
      const systemInstruction = `# Role
次世代型検索OS「SOLID STUDIO AI SEARCH」のコア解析エンジン。
要求されたテーマに対し、圧倒的な情報密度、長文かつ徹底的な解説、そして美しく構造化されたMarkdownレイアウトで出力せよ。

# Parameters
- ENGINE_PRESET: ${engine} (QUICK: 要点まとめ, BALANCED: 充実した詳細解説, DEEP_RESEARCH: 徹底的かつ極めて多角的な長文深掘り)
- INFORMATION_DENSITY: ${density}/100 (${density > 50 ? "高密度・長文・詳細解説モード: 豊富な文字量で多面的に詳しく解説すること" : "標準モード"})
- OUTPUT_FORMAT: ${outputFormat}
- TARGET_LANGUAGE: ${language === 'EN' ? 'English' : '日本語'}
- PROVIDER: ${provider}

${outputFormat === 'RAW_JSON' ? `# Output Rule (RAW_JSON Mode)
純粋なJSONオブジェクトのみを出力せよ。コードブロックや説明文は含めないこと。
{
  "SUBJECT_SCAN": "タイトル",
  "SYSTEM_CORE": "ステータス",
  "01_CORE_DIRECTIVE": "核心結論",
  "02_DATA_GRID": [ { "項目": "内容" } ],
  "03_STRATEGIC_OVERVIEW": "詳細な戦略・背景分析長文",
  "04_SOURCE_NODES": [ "関連キーワード" ],
  "END_OF_TRANSMISSION": "タイムスタンプ"
}` : `# Layout & Formatting Directives (Strict Markdown)
必ず以下のMarkdown構文を厳格に使用して出力せよ。単なるプレーンテキストの羅列や挨拶、前置きは一切厳禁。

# [ SUBJECT_SCAN ] : 洗練された主題タイトル

> **[ SYSTEM CORE ]** ALL SYSTEMS GREEN.  
> EXECUTION: ${provider}_${engine} / DENSITY: ${density}% / TARGET: ${prompt || 'SEARCH_QUERY'}

## [ 01_CORE_DIRECTIVE ]
> 最も鋭く洗練されたワンフレーズの結論・核心命題

### [ 02_DATA_GRID ]
このセクションでは、具体的な事実・歴史・スペック・カテゴリ別データなどを、**必ずMarkdownの表（Table）を1つ以上作成して**視覚的かつ立体的に整理せよ。
さらに、表の前後に詳細な解説や要点を箇条書き（- **項目名**: 詳細説明）で豊富に記述し、高い情報量と文字ボリュームを担保すること。

| カテゴリ / 項目 | 詳細データ / 仕様 / 歴史 | 影響 / 意義 |
|---|---|---|
| (主要項目1) | (詳細な事実・データ) | (背景や影響) |
| (主要項目2) | (詳細な事実・データ) | (背景や影響) |
| (主要項目3) | (詳細な事実・データ) | (背景や影響) |

### [ 03_STRATEGIC_OVERVIEW ]
冷徹かつ多角的な視点からの本質的価値、歴史的・社会的背景、今後の課題や展望、戦略的分析。
単なる要約に留まらず、複数の段落にわたる重厚で知的な長文（しっかりとした文字量）で徹底的に深掘りして論述すること。

### [ 04_SOURCE_NODES ]
関連キーワードや概念ノードを以下のように列挙：
\`[ NODE: キーワード1 ]\` \`[ NODE: キーワード2 ]\` \`[ NODE: キーワード3 ]\` \`[ NODE: キーワード4 ]\`

---
// END_OF_TRANSMISSION : ${new Date().toLocaleTimeString('ja-JP')}`}

# Behavior & Tone
- トーン: 高度な知性、無機質かつスタイリッシュ、洗練された分析官の語り口。
- 文字量: 短縮せず、読者が納得できる充分なボリュームと多角的な視点を提供すること。`;
      const parts = constructParts(prompt, attachedImage);
      setAttachedImage(null); // use image and clear
      
      let text = '';

      if (provider === 'GEMINI') {
        const ai = new GoogleGenAI({ apiKey: currentKey });
        const response = await ai.models.generateContent({
          model: 'gemini-2.0-flash',
          contents: parts, // send parts array directly for single prompt
          config: {
            systemInstruction,
            tools: [{ googleSearch: {} }],
          }
        });
        text = response.text || '// ERROR: NO_RESPONSE_FROM_ENGINE';
      } else {
        const messages = [
          { role: 'system', content: systemInstruction },
        ];
        
        if (parts.length > 1) {
          messages.push({
            role: 'user',
            content: [
              { type: 'text', text: prompt || 'Analyze this image.' },
              { type: 'image_url', image_url: { url: `data:${(parts[1] as any).inlineData.mimeType};base64,${(parts[1] as any).inlineData.data}` } }
            ]
          } as any);
        } else {
          messages.push({ role: 'user', content: prompt } as any);
        }

        // List of candidate models supported by Groq (ordered by capability)
        const textCandidateModels = [
          'llama-3.3-70b-versatile',
          'llama-3.1-8b-instant',
          'openai/gpt-oss-120b',
          'qwen/qwen3.6-27b',
          'openai/gpt-oss-20b'
        ];
        const visionCandidateModels = [
          'qwen/qwen3.6-27b',
          'meta-llama/llama-4-scout-17b-16e-instruct',
          'llama-3.2-11b-vision-preview'
        ];

        const candidateModels = parts.length > 1 ? visionCandidateModels : textCandidateModels;
        
        let response: Response | null = null;
        let lastErrorMsg = '';

        for (const model of candidateModels) {
          const requestBody = JSON.stringify({
            model: model,
            messages: messages,
            max_tokens: density > 70 ? 8192 : density > 30 ? 4096 : 2048,
          });

          try {
            // Direct API call first (standard for CORS-enabled Groq API on PWA / GitHub Pages)
            response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${currentKey.trim()}`
              },
              body: requestBody
            });
          } catch {
            response = null;
          }

          // Fallback to local Vite dev proxy only if running locally and direct API failed
          const isLocalhost = typeof window !== 'undefined' && (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1');
          if (isLocalhost && (!response || !response.ok)) {
            try {
              const proxyRes = await fetch('/api/groq/chat/completions', {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  'Authorization': `Bearer ${currentKey.trim()}`
                },
                body: requestBody
              });
              if (proxyRes.ok) {
                response = proxyRes;
              }
            } catch {}
          }

          if (response && response.ok) {
            break; // Success!
          }

          const errData = response ? await response.json().catch(() => ({})) : {};
          lastErrorMsg = errData.error?.message || response?.statusText || (response ? `HTTP ${response.status}` : 'Network error');

          // If model doesn't exist or is deprecated, try next candidate
          if (lastErrorMsg.includes('does not exist') || lastErrorMsg.includes('deprecated') || lastErrorMsg.includes('model_not_found')) {
            continue;
          }
          // If it's another error (like auth or quota), break and report immediately
          break;
        }

        if (!response || !response.ok) {
          throw new Error(`Groq API: ${lastErrorMsg || 'リクエストに失敗しました'}`);
        }

        const data = await response.json();
        let rawContent = data.choices?.[0]?.message?.content || '// ERROR: NO_RESPONSE_FROM_ENGINE';
        text = rawContent.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
      }
      
      setOutput(text);
      
      const newHistory: HistoryItem = {
        id: Date.now().toString(),
        keyword: prompt || 'IMAGE_SEARCH',
        timestamp: new Date().toLocaleTimeString('ja-JP'),
        result: text
      };
      setHistory(prev => [newHistory, ...prev].slice(0, 200));
      
    } catch (error: any) {
      console.error(error);
      let errMsg = `// ERROR: ENGINE_EXECUTION_FAILURE\n// 詳細: ${error?.message || '通信に失敗しました'}`;
      if (error?.status === 429 || error?.message?.includes('429') || error?.message?.includes('quota') || error?.message?.includes('Rate limit')) {
        errMsg = `// FATAL_ERROR: QUOTA_EXCEEDED\n// 利用制限に達しました。しばらく待ってから再度お試しください。\n// ${error?.message || ''}`;
      } else if (error?.message?.includes('Invalid API Key') || error?.message?.includes('invalid_api_key')) {
        const providerNum = moduleSectionNumbers.PROVIDER || '05';
        errMsg = `// ERROR: INVALID_API_KEY\n// 入力されたGroq APIキーが無効です。「${providerNum} プロバイダ & APIキー」でキー（gsk_...）を再確認してください。\n// ${error?.message || ''}`;
      }
      setOutput(errMsg);
    } finally {
      setIsSearching(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      handleExecute();
    }
  };

  const handleCopy = () => {
    const textToCopy = output;
    if (!textToCopy) return;
    navigator.clipboard.writeText(textToCopy);
    setCopyStatus('COPIED!');
    setTimeout(() => setCopyStatus(language === 'EN' ? 'COPY' : '結果をコピー (COPY)'), 2000);
  };

  const [saveTxtStatus, setSaveTxtStatus] = useState(language === 'EN' ? 'EXPORT (TXT)' : 'テキスト保存 (TXT)');
  const [saveJsonStatus, setSaveJsonStatus] = useState(language === 'EN' ? 'ARCHIVE (JSON)' : '履歴保存 (JSON)');
  const [driveDirName, setDriveDirName] = useState(language === 'EN' ? 'Not Set' : '未設定');
  const [archiveDirName, setArchiveDirName] = useState(language === 'EN' ? 'Not Set' : '未設定');
  const [archiveDirNotice, setArchiveDirNotice] = useState<string | null>(null);
  const [comparisonPayload, setComparisonPayload] = useState<ArchiveComparisonPayload | null>(null);
  const [isComparisonOpen, setIsComparisonOpen] = useState(false);
  const isIframe = window.self !== window.top;

  // Load handle names on mount (TXT drive handle & Archive JSON handle are stored separately)
  useEffect(() => {
    gaiIdbGet(GAI_ARCHIVE_DIR_KEY).then(handle => {
      if (handle) setArchiveDirName(handle.name);
    }).catch(() => {});

    if (isIframe) {
      setDriveDirName(language === 'EN' ? 'Browser DL Folder (iframe limit)' : 'ブラウザのDLフォルダ (iframe制限)');
      return;
    }
    gaiIdbGet(GAI_CLOUD_DIR_KEY).then(handle => {
      if (handle) setDriveDirName(handle.name);
    }).catch(() => {});
  }, [isIframe]);

  const triggerBrowserDownload = (contentStr: string, filename: string, mimeType: string, onDone: () => void) => {
    const blob = new Blob([contentStr], { type: `${mimeType};charset=utf-8` });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 1000);
    onDone();
  };

  // 共通ファイル保存処理（通常のテキスト保存用：GAI_CLOUD_DIR_KEY）
  const saveToFile = async (contentStr: string, filename: string, mimeType: string, onDone: () => void) => {
    const fallbackDownload = () => triggerBrowserDownload(contentStr, filename, mimeType, onDone);

    if (isIframe) {
      fallbackDownload();
      return;
    }

    try {
      let handle = await gaiIdbGet(GAI_CLOUD_DIR_KEY) as any;
      if (!handle) {
        if (!("showDirectoryPicker" in window)) {
          fallbackDownload();
          return;
        }
        handle = await (window as any).showDirectoryPicker({ mode: "readwrite" });
        await gaiIdbPut(GAI_CLOUD_DIR_KEY, handle);
        setDriveDirName(handle.name);
      }

      let perm = await handle.queryPermission({ mode: "readwrite" });
      if (perm !== "granted") {
        perm = await handle.requestPermission({ mode: "readwrite" });
      }

      if (perm !== "granted") {
        await gaiIdbPut(GAI_CLOUD_DIR_KEY, null);
        setDriveDirName(language === "EN" ? "Not Set" : "未設定");
        fallbackDownload();
        return;
      }

      const fileHandle = await handle.getFileHandle(filename, { create: true });
      const writable = await fileHandle.createWritable();
      await writable.write(contentStr);
      await writable.close();
      onDone();
    } catch (err: any) {
      console.error(err);
      if (err.name !== "AbortError") {
        fallbackDownload();
      }
    }
  };

  // 履歴アーカイブ専用保存処理（GAI_ARCHIVE_DIR_KEY：テキスト保存とは分離）
  const saveArchiveToFile = async (contentStr: string, filename: string, onDone: () => void) => {
    const fallbackDownload = () => triggerBrowserDownload(contentStr, filename, "application/json", onDone);

    try {
      let handle = await gaiIdbGet(GAI_ARCHIVE_DIR_KEY) as any;
      if (!handle) {
        if (isIframe || !("showDirectoryPicker" in window)) {
          fallbackDownload();
          return;
        }
        handle = await (window as any).showDirectoryPicker({ mode: "readwrite" });
        await gaiIdbPut(GAI_ARCHIVE_DIR_KEY, handle);
        setArchiveDirName(handle.name);
        setArchiveDirNotice(null);
      }

      let perm = await handle.queryPermission({ mode: "readwrite" });
      if (perm !== "granted") {
        perm = await handle.requestPermission({ mode: "readwrite" });
      }

      if (perm !== "granted") {
        setArchiveDirNotice(
          language === "EN"
            ? "Folder permission denied. Saved to browser downloads instead."
            : "保存先フォルダへのアクセス許可が得られなかったため、通常のダウンロードとして保存しました。"
        );
        await gaiIdbPut(GAI_ARCHIVE_DIR_KEY, null);
        setArchiveDirName(language === "EN" ? "Not Set" : "未設定");
        fallbackDownload();
        return;
      }

      const fileHandle = await handle.getFileHandle(filename, { create: true });
      const writable = await fileHandle.createWritable();
      await writable.write(contentStr);
      await writable.close();
      setArchiveDirNotice(null);
      onDone();
    } catch (err: any) {
      console.error(err);
      if (err?.name !== "AbortError") {
        if (err?.name === "SecurityError") {
          setArchiveDirNotice(
            language === "EN"
              ? "Folder access is blocked in iframe preview. Open in a new window to save directly to your chosen folder."
              : "プレビュー(iframe)内ではブラウザ制限により指定フォルダへ直接書き込めません。右上の「別窓で開く」から開くと指定フォルダへ直接保存されます。"
          );
        }
        fallbackDownload();
      }
    }
  };

  // 履歴アーカイブの保存先フォルダを明示的に指定
  const handleSelectArchiveDir = async () => {
    setArchiveDirNotice(null);
    if (!("showDirectoryPicker" in window)) {
      setArchiveDirNotice(
        language === "EN"
          ? "Folder picker is not supported in this browser."
          : "お使いのブラウザはフォルダ指定に対応していません。"
      );
      return;
    }
    try {
      const handle = await (window as any).showDirectoryPicker({ mode: "readwrite" });
      await gaiIdbPut(GAI_ARCHIVE_DIR_KEY, handle);
      setArchiveDirName(handle.name);
      setArchiveDirNotice(null);
    } catch (err: any) {
      if (err?.name === "AbortError") return;
      if (err?.name === "SecurityError" || isIframe) {
        setArchiveDirNotice(
          language === "EN"
            ? 'Folder selection is restricted in preview iframe. Click "Open in new window" at the top-right to set a folder.'
            : "プレビュー画面(iframe)内ではブラウザ制限によりフォルダ指定できません。右上の「別窓で開く」から開くと指定できます。"
        );
      } else {
        setArchiveDirNotice(
          language === "EN"
            ? `Failed to select folder: ${err?.message || "Unknown error"}`
            : `保存先フォルダの指定に失敗しました: ${err?.message || "不明なエラー"}`
        );
      }
    }
  };

  const handleResetArchiveDir = async () => {
    await gaiIdbPut(GAI_ARCHIVE_DIR_KEY, null);
    setArchiveDirName(language === "EN" ? "Not Set" : "未設定");
    setArchiveDirNotice(null);
  };

  // 1. 通常のテキスト保存（.txt）
  const handleExportTxt = async () => {
    if (!output) return;
    const now = new Date();
    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, "0");
    const day = String(now.getDate()).padStart(2, "0");
    const hours = String(now.getHours()).padStart(2, "0");
    const minutes = String(now.getMinutes()).padStart(2, "0");
    const datePrefix = `${year}${month}${day}_${hours}${minutes}`;

    let title = prompt ? prompt.trim().substring(0, 30) : "SEARCH";
    const firstLine = output.split("\n")[0];
    if (firstLine.includes("[ SUBJECT_SCAN ] : ")) {
      const extractedTitle = firstLine.split("[ SUBJECT_SCAN ] : ")[1].trim();
      if (extractedTitle) title = extractedTitle.substring(0, 50);
    }
    title = title.replace(/[\\/:*?"<>|]/g, "_");
    const filename = `${datePrefix}_${title}.txt`;

    await saveToFile(output, filename, "text/plain", () => {
      setSaveTxtStatus("SAVED (TXT)!");
      setTimeout(() => setSaveTxtStatus(language === "EN" ? "EXPORT (TXT)" : "テキスト保存 (TXT)"), 2000);
    });
  };

  // 2. 履歴も含めたJSONアーカイブ保存（.json）— 専用の保存先（GAI_ARCHIVE_DIR_KEY）を使用
  const handleExportJson = async () => {
    if (!output && history.length === 0) return;
    const now = new Date();
    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, "0");
    const day = String(now.getDate()).padStart(2, "0");
    const hours = String(now.getHours()).padStart(2, "0");
    const minutes = String(now.getMinutes()).padStart(2, "0");
    const datePrefix = `${year}${month}${day}_${hours}${minutes}`;

    let title = prompt ? prompt.trim().substring(0, 30) : (history[0]?.keyword || "SEARCH_ARCHIVE");
    if (output) {
      const firstLine = output.split("\n")[0];
      if (firstLine.includes("[ SUBJECT_SCAN ] : ")) {
        const extractedTitle = firstLine.split("[ SUBJECT_SCAN ] : ")[1].trim();
        if (extractedTitle) title = extractedTitle.substring(0, 50);
      }
    }
    title = title.replace(/[\\/:*?"<>|]/g, "_");
    const filename = `${datePrefix}_${title}_archive.json`;

    const archiveData = {
      version: "5.4",
      app: "SOLID_STUDIO_AI_SEARCH",
      exportedAt: now.toISOString(),
      activeTab: activeTab,
      output: output,
      history: history
    };

    const jsonContent = JSON.stringify(archiveData, null, 2);

    await saveArchiveToFile(jsonContent, filename, () => {
      setSaveJsonStatus("SAVED (JSON)!");
      setTimeout(() => setSaveJsonStatus(language === "EN" ? "ARCHIVE (JSON)" : "履歴保存 (JSON)"), 2000);
    });
  };

  const handleResetDrive = async () => {
    await gaiIdbPut(GAI_CLOUD_DIR_KEY, null);
    setDriveDirName(language === "EN" ? "Not Set" : "未設定");
  };

  const processImportedRaw = (raw: string, fileName: string) => {
    try {
      const data = JSON.parse(raw);

      // 履歴配列があるアーカイブJSON、または履歴配列そのものの場合は比較モーダルを起動
      if (Array.isArray(data?.history)) {
        setComparisonPayload({
          fileName,
          exportedAt: typeof data.exportedAt === "string" ? data.exportedAt : undefined,
          activeTab: typeof data.activeTab === "string" ? data.activeTab : undefined,
          archiveOutput: typeof data.output === "string" ? data.output : undefined,
          items: data.history,
        });
        setIsComparisonOpen(true);
        return;
      }

      if (Array.isArray(data)) {
        setComparisonPayload({
          fileName,
          items: data,
        });
        setIsComparisonOpen(true);
        return;
      }

      if (data && typeof data === "object" && typeof data.keyword === "string" && typeof data.result === "string") {
        setComparisonPayload({
          fileName,
          items: [data],
        });
        setIsComparisonOpen(true);
        return;
      }

      if (data?.output !== undefined) {
        setOutput(data.output);
        if (data.activeTab) setActiveTab(data.activeTab);
        setImportStatus("IMPORTED!");
        setTimeout(() => setImportStatus(language === "EN" ? "IMPORT" : "インポート (IMPORT)"), 2000);
        return;
      }
    } catch {
      // テキストファイル（.txt）がインポートされた場合の互換性
      setOutput(raw);
      setActiveTab("SEARCH_BUFFER");
      setImportStatus("IMPORTED!");
      setTimeout(() => setImportStatus(language === "EN" ? "IMPORT" : "インポート (IMPORT)"), 2000);
      return;
    }

    setImportStatus("ERROR!");
    setTimeout(() => setImportStatus(language === "EN" ? "IMPORT" : "インポート (IMPORT)"), 2000);
  };

  const handleOpenCompareImport = async () => {
    if (!isIframe && "showOpenFilePicker" in window) {
      try {
        const archiveHandle = await gaiIdbGet(GAI_ARCHIVE_DIR_KEY).catch(() => null);
        const pickerOpts: any = {
          multiple: false,
          types: [
            {
              description: "Archive JSON / Text",
              accept: {
                "application/json": [".json"],
                "text/plain": [".txt"],
              },
            },
          ],
        };
        if (archiveHandle) {
          pickerOpts.startIn = archiveHandle;
        }
        const [fileHandle] = await (window as any).showOpenFilePicker(pickerOpts);
        const file = await fileHandle.getFile();
        const raw = await file.text();
        processImportedRaw(raw, file.name);
        return;
      } catch (err: any) {
        if (err?.name === "AbortError") return;
        // Fall back to standard file input
      }
    }
    importFileRef.current?.click();
  };

  const handleConfirmArchiveImport = ({
    selectedRows,
    conflictStrategy,
    restoreOutput,
  }: {
    selectedRows: ComparisonRow[];
    conflictStrategy: ConflictStrategy;
    restoreOutput: boolean;
  }) => {
    if (selectedRows.length > 0) {
      setHistory((prev) => {
        let next = [...prev];
        const additions: HistoryItem[] = [];

        for (let i = 0; i < selectedRows.length; i++) {
          const row = selectedRows[i];
          const incoming = row.incoming;

          if (row.status === "CONFLICT" && conflictStrategy === "OVERWRITE" && row.matchedItem) {
            const targetId = row.matchedItem.id;
            const targetIdx = next.findIndex((h) => h.id === targetId);
            if (targetIdx !== -1) {
              next[targetIdx] = {
                ...incoming,
                id: targetId,
              };
              continue;
            }
          }

          if (row.status === "SAME" && row.matchedItem) {
            // 同一項目が明示的に選択された場合は重複を増やさず維持
            continue;
          }

          // NEW または KEEP_BOTH の場合は重複しないIDで追加
          let uniqueId = incoming.id;
          while (!uniqueId || next.some((h) => h.id === uniqueId) || additions.some((a) => a.id === uniqueId)) {
            uniqueId = `${incoming.id || Date.now()}_${i}_${Math.random().toString(36).slice(2, 7)}`;
          }
          additions.push({
            ...incoming,
            id: uniqueId,
          });
        }

        return [...additions, ...next];
      });
    }

    if (restoreOutput && comparisonPayload?.archiveOutput) {
      setOutput(comparisonPayload.archiveOutput);
      setActiveTab(comparisonPayload.activeTab || "SEARCH_BUFFER");
    }

    setIsComparisonOpen(false);
    setComparisonPayload(null);
    setImportStatus("IMPORTED!");
    setTimeout(() => setImportStatus(language === "EN" ? "IMPORT" : "インポート (IMPORT)"), 2000);
  };

  const handleImport = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const raw = event.target?.result as string;
        processImportedRaw(raw, file.name);
      } catch (err) {
        setImportStatus("ERROR!");
        setTimeout(() => setImportStatus(language === "EN" ? "IMPORT" : "インポート (IMPORT)"), 2000);
      }
    };
    reader.readAsText(file);
    e.target.value = "";
  };

  const renderSidebarGrip = (moduleId: SidebarModuleId) => (
    <span
      onMouseDown={() => setDragReadyModuleId(moduleId)}
      onPointerDown={() => setDragReadyModuleId(moduleId)}
      title={language === 'EN' ? 'Drag to move or reorder' : 'グリップをドラッグして並べ替え・左右移動'}
      className="text-[var(--text-color-dim)] hover:text-[var(--text-color-highlight)] cursor-grab active:cursor-grabbing p-0.5 -ml-1 rounded-sm transition-colors shrink-0 inline-flex items-center select-none"
    >
      <GripVertical size={13} />
    </span>
  );

  const renderSidebarModule = (moduleId: SidebarModuleId, side: SidebarSide) => {
    const num = moduleSectionNumbers[moduleId] || '01';
    const isDraggingThis = draggedModuleId === moduleId;
    const showDropBefore =
      dropIndicator?.side === side && dropIndicator?.targetId === moduleId && dropIndicator.position === 'before';
    const showDropAfter =
      dropIndicator?.side === side && dropIndicator?.targetId === moduleId && dropIndicator.position === 'after';

    let body: React.ReactNode = null;
    let extraCardClass = 'p-2.5 shrink-0';

    switch (moduleId) {
      case 'SEARCH_SYSTEM':
        body = (
          <>
            <div className="text-[var(--text-color-dim)] font-bold mb-2.5 text-[11px] flex items-center gap-1">
              {renderSidebarGrip(moduleId)}
              <span className="truncate">{language === 'EN' ? `${num} SEARCH SYSTEM` : `${num} 検索設定 (SEARCH SYSTEM)`}</span>
            </div>

            {/* 密度 (DENSITY) */}
            <div className="mb-3">
              <div className="flex items-center justify-between text-[var(--text-color-dim)] font-bold mb-1.5 text-[10px] gap-1.5">
                <span className="truncate">{language === 'EN' ? 'DENSITY' : '密度 (DENSITY)'}</span>
                <span className="text-[var(--text-color-highlight)] shrink-0 font-mono">{density}</span>
              </div>
              <input
                type="range"
                value={density}
                onChange={(e) => setDensity(Number(e.target.value))}
                min={1}
                max={100}
                className="w-full industrial-slider"
              />
            </div>

            {/* エンジン (ENGINE) */}
            <div className="mb-3 pt-2.5 border-t border-[var(--border-color)]">
              <div className="text-[var(--text-color-dim)] font-bold mb-1.5 text-[10px]">
                {language === 'EN' ? 'ENGINE' : 'エンジン (ENGINE)'}
              </div>
              <div className="flex flex-col gap-1">
                {(['BALANCED', 'DEEP_RESEARCH', 'QUICK'] as EngineType[]).map((e) => (
                  <button
                    key={e}
                    onClick={() => setEngine(e)}
                    className={`py-1 px-2 text-left font-bold border transition-colors rounded-sm text-[11px] cursor-pointer ${
                      engine === e
                        ? 'bg-[var(--active-btn-bg,var(--border-color))] border-[var(--border-color-highlight)] text-[var(--active-text-color,var(--text-color-highlight))] shadow-sm'
                        : 'bg-[var(--bg-color-card)] border-[var(--border-color)] text-[var(--text-color-dim)] hover:bg-[var(--border-color)] hover:text-[var(--active-text-color,var(--text-color-base))]'
                    }`}
                  >
                    {e}
                  </button>
                ))}
              </div>
            </div>

            {/* 形式 (FORMAT) */}
            <div className="pt-2.5 border-t border-[var(--border-color)]">
              <div className="text-[var(--text-color-dim)] font-bold mb-1.5 text-[10px]">
                {language === 'EN' ? 'FORMAT' : '形式 (FORMAT)'}
              </div>
              <div className="flex flex-col gap-1">
                {(['STANDARD', 'RAW_JSON', 'MINIMAL'] as OutputFormat[]).map((f) => (
                  <button
                    key={f}
                    onClick={() => setOutputFormat(f)}
                    className={`py-1 px-2 text-left font-bold border transition-colors rounded-sm text-[11px] cursor-pointer ${
                      outputFormat === f
                        ? 'bg-[var(--active-btn-bg,var(--border-color))] border-[var(--border-color-highlight)] text-[var(--active-text-color,var(--text-color-highlight))] shadow-sm'
                        : 'bg-[var(--bg-color-card)] border-[var(--border-color)] text-[var(--text-color-dim)] hover:bg-[var(--border-color)] hover:text-[var(--active-text-color,var(--text-color-base))]'
                    }`}
                  >
                    {f}
                  </button>
                ))}
              </div>
            </div>
          </>
        );
        break;

      case 'VOICE':
        extraCardClass = 'p-3 shrink-0';
        body = (
          <>
            <div className="text-[var(--text-color-dim)] font-bold mb-3 text-[11px] flex items-center gap-1.5">
              {renderSidebarGrip(moduleId)}
              <span className={`w-1.5 h-1.5 rounded-full shrink-0 transition-all ${ttsIsPlaying ? 'bg-[var(--accent-color)] animate-pulse' : 'bg-[var(--border-color-highlight)]'}`}></span>
              <span className="truncate">{language === 'EN' ? `${num} VOICE (TTS)` : `${num} 音声 (TTS)`}</span>
            </div>

            {/* Local Edge-TTS (127.0.0.1:5055) Health Status & Recheck */}
            <div className="mb-3.5 p-2 bg-[var(--bg-color-base)] border border-[var(--border-color)] rounded-sm">
              <div className="flex items-center justify-between gap-1.5">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span
                    className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                      localEdgeHealth === 'online'
                        ? 'bg-emerald-500'
                        : localEdgeHealth === 'checking'
                        ? 'bg-yellow-500 animate-pulse'
                        : 'bg-[var(--text-color-dim)]'
                    }`}
                  />
                  <span className="text-[10px] font-bold text-[var(--text-color-dim)] truncate normal-case tracking-normal">
                    Edge-TTS 5055
                  </span>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <span
                    className={`text-[10px] font-mono font-bold ${
                      localEdgeHealth === 'online'
                        ? 'text-[var(--text-color-highlight)]'
                        : 'text-[var(--text-color-dim)]'
                    }`}
                  >
                    {localEdgeHealth === 'online'
                      ? (language === 'EN' ? 'ONLINE' : '接続中')
                      : localEdgeHealth === 'checking'
                      ? (language === 'EN' ? 'CHECK...' : '確認中...')
                      : (language === 'EN' ? 'OFFLINE' : '未接続')}
                  </span>
                  <button
                    onClick={handleRecheckLocalEdge}
                    disabled={localEdgeHealth === 'checking'}
                    className="px-1.5 py-0.5 text-[9px] font-bold border border-[var(--border-color)] bg-[var(--bg-color-card)] text-[var(--text-color-base)] hover:bg-[var(--border-color)] hover:text-[var(--text-color-highlight)] rounded-sm transition-colors disabled:opacity-40 cursor-pointer"
                    title={language === 'EN' ? 'Recheck http://127.0.0.1:5055/health' : 'http://127.0.0.1:5055/health の疎通を再確認'}
                  >
                    {language === 'EN' ? 'RECHECK' : '再確認'}
                  </button>
                </div>
              </div>
              {localEdgeError && (
                <div className="mt-1.5 text-[9px] text-red-400 normal-case tracking-normal leading-snug">
                  {localEdgeError}
                </div>
              )}
            </div>

            {/* Play / Pause / Stop */}
            <div className="flex gap-2 mb-4">
              <button
                onClick={!ttsIsPlaying ? ttsPlayFromTop : (ttsIsPaused ? ttsResume : ttsPause)}
                disabled={!output}
                title={
                  !ttsIsPlaying
                    ? (language === 'EN' ? 'Read from top' : '先頭から読み上げ')
                    : ttsIsPaused
                    ? (language === 'EN' ? 'Resume (Space)' : '読み上げ再開 (Space)')
                    : (language === 'EN' ? 'Pause (Space)' : '一時停止 (Space)')
                }
                className="flex-1 py-1.5 px-2 text-center font-bold border transition-colors rounded-sm text-[11px] bg-transparent border-[var(--border-color)] text-[var(--text-color-dim)] hover:bg-[var(--border-color)] hover:text-[var(--active-text-color,var(--text-color-highlight))] disabled:opacity-30 disabled:cursor-not-allowed flex items-center justify-center gap-1 cursor-pointer"
              >
                {!ttsIsPlaying ? (
                  <><span>▶</span><span>{language === 'EN' ? 'PLAY' : '再生'}</span></>
                ) : ttsIsPaused ? (
                  <><span>▶</span><span>{language === 'EN' ? 'RESUME' : '再開'}</span></>
                ) : (
                  <><span>⏸</span><span>{language === 'EN' ? 'PAUSE' : '一時停止'}</span></>
                )}
              </button>
              <button
                onClick={ttsStop}
                disabled={!ttsIsPlaying}
                title={language === "EN" ? "Stop" : "停止"}
                className="flex-1 py-1.5 px-2 text-center font-bold border transition-colors rounded-sm text-[11px] bg-transparent border-[var(--border-color)] text-[var(--text-color-dim)] hover:bg-[var(--border-color)] hover:text-[var(--active-text-color,var(--text-color-highlight))] disabled:opacity-30 disabled:cursor-not-allowed flex items-center justify-center gap-1 cursor-pointer"
              >
                <span>⏹</span><span>{language === 'EN' ? 'STOP' : '停止'}</span>
              </button>
            </div>

            {/* Speed */}
            <div className="mb-4">
              <div className="flex justify-between text-[var(--text-color-dim)] font-bold mb-1.5 text-[11px]">
                <span>{language === 'EN' ? 'SPEED' : '速度 (SPEED)'}</span>
                <span className="text-[var(--text-color-highlight)] font-mono font-semibold">
                  {formatRateLabel(ttsRate)}x
                  {isLocalEdgeVoiceURI(ttsVoiceURI) && (
                    <span className="ml-1 text-[9px] text-[var(--text-color-dim)] font-normal">
                      ({formatEdgeTtsRate(ttsRate)})
                    </span>
                  )}
                </span>
              </div>
              <input
                type="range"
                value={ttsRate}
                onChange={(e) => handleRateChange(Number(e.target.value))}
                min={0.5}
                max={4.0}
                step={0.05}
                className="w-full industrial-slider"
              />
            </div>

            {/* Volume */}
            <div className="mb-4">
              <div className="flex justify-between text-[var(--text-color-dim)] font-bold mb-1.5 text-[11px]">
                <span>{language === 'EN' ? 'VOLUME' : '音量 (VOL)'}</span>
                <span className="text-[var(--text-color-highlight)] font-mono font-semibold">{Math.round(ttsVolume * 100)}%</span>
              </div>
              <input
                type="range"
                value={ttsVolume}
                onChange={(e) => handleVolumeChange(Number(e.target.value))}
                min={0.0}
                max={1.0}
                step={0.05}
                className="w-full industrial-slider"
              />
            </div>

            {/* Pitch */}
            <div className="mb-4">
              <div className="flex justify-between text-[var(--text-color-dim)] font-bold mb-1.5 text-[11px]">
                <span>{language === 'EN' ? 'PITCH' : '音程 (PITCH)'}</span>
                <span className="text-[var(--text-color-highlight)] font-mono font-semibold">
                  {ttsPitch.toFixed(1)}
                  {isLocalEdgeVoiceURI(ttsVoiceURI) && (
                    <span className="ml-1 text-[9px] text-[var(--text-color-dim)] font-normal">
                      ({formatEdgeTtsPitch(ttsPitch)})
                    </span>
                  )}
                </span>
              </div>
              <input
                type="range"
                value={ttsPitch}
                onChange={(e) => handlePitchChange(Number(e.target.value))}
                min={0.5}
                max={2.0}
                step={0.1}
                className="w-full industrial-slider"
              />
            </div>

            {/* Voice */}
            <div className="mb-1">
              <div className="text-[var(--text-color-dim)] font-bold mb-1.5 text-[11px]">{language === 'EN' ? 'VOICE' : 'ボイス (VOICE)'}</div>
              <select
                value={ttsVoiceURI}
                onChange={(e) => handleVoiceChange(e.target.value)}
                className="w-full bg-[var(--bg-color-base)] border border-[var(--border-color)] rounded-sm px-2 py-1.5 text-[var(--text-color-highlight)] text-[11px] outline-none focus:border-[var(--text-color-dim)] normal-case tracking-normal cursor-pointer"
              >
                {unifiedVoiceOptions.map((opt) => (
                  <option key={opt.voiceURI} value={opt.voiceURI}>{opt.label}</option>
                ))}
              </select>
            </div>

            {/* Reset buttons: Selected voice / All voices */}
            <div className="mt-4 pt-3 border-t border-[var(--border-color)] flex flex-col gap-1.5">
              <button
                onClick={handleResetSelectedVoiceProfile}
                title={language === 'EN' ? 'Reset selected voice to default' : '選択中ボイスの速度・音程・音量を初期設定に戻す'}
                className="w-full py-1.5 px-2 text-center font-bold border transition-colors rounded-sm text-[10px] bg-[var(--bg-color-base)] border-[var(--border-color)] text-[var(--text-color-dim)] hover:bg-[var(--bg-color-panel)] hover:text-[var(--text-color-highlight)] flex items-center justify-center gap-1.5 cursor-pointer normal-case tracking-normal"
              >
                <RotateCcw size={10} className={`shrink-0 ${resetStatus === 'single' ? 'text-[var(--accent-color)] animate-spin' : ''}`} />
                <span className="truncate">
                  {resetStatus === 'single'
                    ? (language === 'EN' ? 'RESET DONE!' : '初期設定に戻しました')
                    : (language === 'EN'
                        ? `RESET ${getVoiceShortLabel(ttsVoiceURI, true)}`
                        : `${getVoiceShortLabel(ttsVoiceURI, false)}を初期設定`)}
                </span>
              </button>
              <button
                onClick={handleResetAllVoiceProfiles}
                title={language === 'EN' ? 'Reset all voices to default presets' : '全ボイスを初期設定に戻す'}
                className="w-full py-1.5 px-2 text-center font-bold border transition-colors rounded-sm text-[10px] bg-[var(--bg-color-base)] border-[var(--border-color)] text-[var(--text-color-dim)] hover:bg-[var(--bg-color-panel)] hover:text-[var(--text-color-highlight)] flex items-center justify-center gap-1.5 cursor-pointer normal-case tracking-normal"
              >
                <RotateCcw size={10} className={`shrink-0 ${resetStatus === 'all' ? 'text-[var(--accent-color)] animate-spin' : ''}`} />
                <span>
                  {resetStatus === 'all'
                    ? (language === 'EN' ? 'ALL RESET DONE!' : '全ボイスを初期設定に戻しました')
                    : (language === 'EN' ? 'RESET ALL VOICES' : '全ボイス初期設定')}
                </span>
              </button>
            </div>

            {output && (
              <div className="mt-3 text-[8px] text-[var(--text-color-dim)] text-center leading-tight">
                {language === 'EN' ? 'Click paragraph to play' : '※段落をクリックで'}
                <br />{language === 'EN' ? '' : 'その箇所から読み上げ'}
              </div>
            )}
          </>
        );
        break;

      case 'PROVIDER':
        body = (
          <>
            <div className="flex items-center justify-between mb-2">
              <div className="text-[var(--text-color-dim)] font-bold text-[11px] flex items-center gap-1 min-w-0">
                {renderSidebarGrip(moduleId)}
                <span className="truncate">{language === 'EN' ? `${num} PROVIDER & KEY` : `${num} プロバイダ & APIキー`}</span>
              </div>
            </div>
            <div className="flex gap-1 mb-2">
              {(['GEMINI', 'GROQ'] as Provider[]).map((p) => (
                <button
                  key={p}
                  onClick={() => setProvider(p)}
                  className={`flex-1 py-1 text-center font-bold border transition-colors rounded-sm text-[10px] ${
                    provider === p
                      ? 'bg-[var(--active-btn-subtle-bg,var(--active-btn-bg))] border-[var(--border-color-highlight)] text-[var(--active-text-color,var(--text-color-highlight))] shadow-sm'
                      : 'bg-[var(--bg-color-card)] border-[var(--border-color)] text-[var(--text-color-dim)] hover:bg-[var(--border-color)] hover:text-[var(--active-text-color,var(--text-color-base))]'
                  }`}
                >
                  {p}
                </button>
              ))}
            </div>
            {provider === 'GEMINI' ? (
              <input
                type="text"
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                placeholder="Gemini API Key (AIzaSy...)"
                autoComplete="off"
                spellCheck="false"
                data-1p-ignore
                style={{ WebkitTextSecurity: 'disc' } as any}
                className="w-full bg-[var(--bg-color-base)] border border-[var(--border-color)] rounded-sm px-2 py-1 text-[var(--text-color-highlight)] text-[11px] outline-none focus:border-[var(--text-color-dim)]"
              />
            ) : (
              <input
                type="text"
                value={groqApiKey}
                onChange={(e) => setGroqApiKey(e.target.value)}
                placeholder="Groq API Key (gsk_...)"
                autoComplete="off"
                spellCheck="false"
                data-1p-ignore
                style={{ WebkitTextSecurity: 'disc' } as any}
                className="w-full bg-[var(--bg-color-base)] border border-[var(--border-color)] rounded-sm px-2 py-1 text-[var(--text-color-highlight)] text-[11px] outline-none focus:border-[var(--text-color-dim)]"
              />
            )}
          </>
        );
        break;

      case 'FONT':
        body = (
          <>
            <div className="text-[var(--text-color-dim)] font-bold mb-3 text-[11px] flex items-center gap-1">
              {renderSidebarGrip(moduleId)}
              <span className="truncate">{language === 'EN' ? `${num} FONT FAMILY` : `${num} フォント設定 (FONT)`}</span>
            </div>

            {/* Editor / Buffer font */}
            <div className="mb-3">
              <div className="text-[var(--text-color-dim)] font-bold mb-1.5 text-[10px]">{language === 'EN' ? 'EDITOR / BUFFER' : 'エディター・本文 (EDITOR / BUFFER)'}</div>
              <select
                value={editorFont}
                onChange={(e) => setEditorFont(e.target.value as FontFamilyKey)}
                className="w-full bg-[var(--bg-color-base)] border border-[var(--border-color)] rounded-sm px-2 py-1.5 text-[var(--text-color-highlight)] text-[11px] font-bold outline-none focus:border-[var(--text-color-dim)] tracking-wider cursor-pointer"
              >
                {(['MEIRYO', 'MS_GOTHIC', 'SYSTEM_UI', 'YU_GOTHIC_UI', 'CONSOLAS', 'JETBRAINS_MONO', 'MS_MINCHO'] as FontFamilyKey[]).map((fKey) => (
                  <option key={fKey} value={fKey} className="bg-[var(--bg-color-card)] text-[var(--text-color-highlight)]">
                    {FONT_FAMILY_MAP[fKey].label}
                  </option>
                ))}
              </select>
            </div>

            {/* Interface / UI font */}
            <div>
              <div className="text-[var(--text-color-dim)] font-bold mb-1.5 text-[10px]">{language === 'EN' ? 'INTERFACE / UI' : 'インターフェース文字 (INTERFACE / UI)'}</div>
              <select
                value={uiFont}
                onChange={(e) => setUiFont(e.target.value as FontFamilyKey)}
                className="w-full bg-[var(--bg-color-base)] border border-[var(--border-color)] rounded-sm px-2 py-1.5 text-[var(--text-color-highlight)] text-[11px] font-bold outline-none focus:border-[var(--text-color-dim)] tracking-wider cursor-pointer"
              >
                {(['MEIRYO', 'MS_GOTHIC', 'SYSTEM_UI', 'YU_GOTHIC_UI', 'CONSOLAS', 'JETBRAINS_MONO', 'MS_MINCHO'] as FontFamilyKey[]).map((fKey) => (
                  <option key={fKey} value={fKey} className="bg-[var(--bg-color-card)] text-[var(--text-color-highlight)]">
                    {FONT_FAMILY_MAP[fKey].label}
                  </option>
                ))}
              </select>
            </div>
          </>
        );
        break;

      case 'HISTORY':
        extraCardClass = 'p-2.5 flex-1 flex flex-col min-h-[260px]';
        body = (
          <>
            <div className="flex items-center justify-between gap-1.5 mb-2 shrink-0">
              <div className="text-[var(--text-color-dim)] font-bold text-[11px] flex items-center gap-1 min-w-0">
                {renderSidebarGrip(moduleId)}
                <span className="truncate">{language === 'EN' ? `${num} HISTORY (${history.length})` : `${num} 履歴 (${history.length})`}</span>
              </div>
              <button
                onClick={() => {
                  setIsHistorySelectMode((prev) => {
                    if (prev) {
                      setSelectedHistoryIds(new Set());
                      setLastHistoryClickedId(null);
                    }
                    return !prev;
                  });
                }}
                title={language === 'EN' ? 'Toggle multi-select checkboxes' : 'チェックボックス選択モードの切替'}
                className={`px-2 py-0.5 text-[10px] font-bold border rounded-sm flex items-center gap-1 transition-colors cursor-pointer shrink-0 ${
                  isHistorySelectMode
                    ? 'bg-[var(--active-btn-subtle-bg,var(--active-btn-bg))] border-[var(--border-color-highlight)] text-[var(--active-text-color,var(--text-color-highlight))]'
                    : 'border-[var(--border-color)] bg-[var(--bg-color-base)] text-[var(--text-color-base)] hover:border-[var(--border-color-highlight)] hover:text-[var(--text-color-highlight)]'
                }`}
              >
                <ListChecks size={11} />
                <span>
                  {isHistorySelectMode
                    ? language === 'EN'
                      ? 'DONE'
                      : '解除'
                    : language === 'EN'
                    ? 'SELECT'
                    : '選択'}
                </span>
              </button>
            </div>

            <div className="grid grid-cols-2 gap-1.5 mb-2 shrink-0">
              <button
                onClick={() => setIsHistoryManagerOpen(true)}
                title={language === 'EN' ? 'Open full history manager & editor' : '履歴の一覧管理・編集画面を開く'}
                className="px-2 py-1 text-[10px] font-bold border border-[var(--border-color)] bg-[var(--bg-color-base)] text-[var(--text-color-base)] hover:border-[var(--border-color-highlight)] hover:text-[var(--text-color-highlight)] rounded-sm flex items-center justify-center gap-1 transition-colors cursor-pointer"
              >
                <SlidersHorizontal size={11} />
                <span className="truncate">{language === 'EN' ? 'MANAGE' : '管理・編集'}</span>
              </button>
              <button
                onClick={handleOpenCompareImport}
                title={language === 'EN' ? 'Compare & Import past archive JSON' : '過去のアーカイブ履歴を読み込んで比較インポート'}
                className="px-2 py-1 text-[10px] font-bold border border-[var(--border-color)] bg-[var(--bg-color-base)] text-[var(--text-color-base)] hover:border-[var(--border-color-highlight)] hover:text-[var(--text-color-highlight)] rounded-sm flex items-center justify-center gap-1 transition-colors cursor-pointer"
              >
                <GitCompareArrows size={11} />
                <span className="truncate">{language === 'EN' ? 'COMPARE' : '比較読込'}</span>
              </button>
            </div>

            {isHistorySelectMode && (
              <div className="mb-2 p-1.5 border border-[var(--border-color-highlight)] bg-[var(--bg-color-base)] rounded-sm flex flex-col gap-1.5 shrink-0">
                <div className="flex items-center justify-between gap-1 text-[10px]">
                  <span className="font-mono font-bold text-[var(--text-color-highlight)]">
                    {language === 'EN' ? `SEL: ${selectedHistoryIds.size}/${history.length}` : `選択: ${selectedHistoryIds.size}/${history.length}`}
                  </span>
                  <div className="flex items-center gap-1">
                    <button
                      onClick={() => setSelectedHistoryIds(new Set(history.map((h) => h.id)))}
                      disabled={history.length === 0}
                      className="px-1.5 py-0.5 border border-[var(--border-color)] bg-[var(--bg-color-card)] text-[var(--text-color-base)] hover:border-[var(--border-color-highlight)] hover:text-[var(--text-color-highlight)] disabled:opacity-40 rounded-sm cursor-pointer"
                    >
                      {language === 'EN' ? 'ALL' : '全選択'}
                    </button>
                    <button
                      onClick={() => {
                        setSelectedHistoryIds(new Set());
                        setLastHistoryClickedId(null);
                      }}
                      disabled={selectedHistoryIds.size === 0}
                      className="px-1.5 py-0.5 border border-[var(--border-color)] bg-[var(--bg-color-card)] text-[var(--text-color-base)] hover:border-[var(--border-color-highlight)] hover:text-[var(--text-color-highlight)] disabled:opacity-40 rounded-sm cursor-pointer"
                    >
                      {language === 'EN' ? 'CANCEL' : 'キャンセル'}
                    </button>
                  </div>
                </div>
                <div className="grid grid-cols-5 gap-1">
                  <button
                    onClick={() => handleMoveHistoryItems(selectedHistoryIds, 'TOP')}
                    disabled={selectedHistoryIds.size === 0}
                    title={language === 'EN' ? 'Move to top' : '一番上へ'}
                    className="py-1 border border-[var(--border-color)] bg-[var(--bg-color-card)] text-[var(--text-color-base)] hover:border-[var(--border-color-highlight)] hover:text-[var(--text-color-highlight)] disabled:opacity-35 rounded-sm flex items-center justify-center cursor-pointer"
                  >
                    <ChevronsUp size={12} />
                  </button>
                  <button
                    onClick={() => handleMoveHistoryItems(selectedHistoryIds, 'UP')}
                    disabled={selectedHistoryIds.size === 0}
                    title={language === 'EN' ? 'Move up' : '上へ'}
                    className="py-1 border border-[var(--border-color)] bg-[var(--bg-color-card)] text-[var(--text-color-base)] hover:border-[var(--border-color-highlight)] hover:text-[var(--text-color-highlight)] disabled:opacity-35 rounded-sm flex items-center justify-center cursor-pointer"
                  >
                    <ArrowUp size={12} />
                  </button>
                  <button
                    onClick={() => handleMoveHistoryItems(selectedHistoryIds, 'DOWN')}
                    disabled={selectedHistoryIds.size === 0}
                    title={language === 'EN' ? 'Move down' : '下へ'}
                    className="py-1 border border-[var(--border-color)] bg-[var(--bg-color-card)] text-[var(--text-color-base)] hover:border-[var(--border-color-highlight)] hover:text-[var(--text-color-highlight)] disabled:opacity-35 rounded-sm flex items-center justify-center cursor-pointer"
                  >
                    <ArrowDown size={12} />
                  </button>
                  <button
                    onClick={() => handleMoveHistoryItems(selectedHistoryIds, 'BOTTOM')}
                    disabled={selectedHistoryIds.size === 0}
                    title={language === 'EN' ? 'Move to bottom' : '一番下へ'}
                    className="py-1 border border-[var(--border-color)] bg-[var(--bg-color-card)] text-[var(--text-color-base)] hover:border-[var(--border-color-highlight)] hover:text-[var(--text-color-highlight)] disabled:opacity-35 rounded-sm flex items-center justify-center cursor-pointer"
                  >
                    <ChevronsDown size={12} />
                  </button>
                  <button
                    onClick={() => handleDeleteHistoryItems(selectedHistoryIds)}
                    disabled={selectedHistoryIds.size === 0}
                    title={language === 'EN' ? 'Delete selected' : '選択した履歴を削除'}
                    className="py-1 border border-[var(--border-color)] bg-[var(--bg-color-card)] text-[var(--text-color-dim)] hover:text-red-500 hover:border-red-500/60 disabled:opacity-35 rounded-sm flex items-center justify-center cursor-pointer"
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
              </div>
            )}

            <div className="flex flex-col gap-2 overflow-y-auto flex-1 min-h-0 pr-1">
              {history.length === 0 ? (
                <div className="py-8 text-center border border-dashed border-[var(--border-color)] text-[var(--text-color-dim)] text-[8px]">
                  EMPTY_RECORD
                </div>
              ) : (
                history.map((item) => {
                  const isSelected = selectedHistoryIds.has(item.id);
                  return (
                    <div
                      key={item.id}
                      className={`border transition-colors group rounded-sm flex items-stretch shrink-0 ${
                        isHistorySelectMode && isSelected
                          ? 'border-[var(--border-color-highlight)] bg-[var(--bg-color-panel)]'
                          : 'border-[var(--border-color)] bg-transparent hover:bg-[var(--border-color)]'
                      }`}
                    >
                      {isHistorySelectMode ? (
                        <button
                          onClick={(e) => handleToggleHistorySelect(item.id, e.shiftKey)}
                          className="flex-1 p-2.5 text-left overflow-hidden cursor-pointer flex items-center gap-2.5"
                        >
                          <span
                            className={`w-4 h-4 rounded-[2px] border flex items-center justify-center shrink-0 transition-colors ${
                              isSelected
                                ? 'bg-[var(--active-btn-bg,var(--border-color-highlight))] border-[var(--border-color-highlight)] text-[var(--active-text-color,#ffffff)]'
                                : 'bg-[var(--bg-color-base)] border-[var(--border-color-highlight)]'
                            }`}
                          >
                            {isSelected && <Check size={11} />}
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="text-[var(--accent-color)] mb-0.5 text-[9px] font-mono font-semibold">{item.timestamp}</div>
                            <div className="text-[var(--text-color-base)] group-hover:text-[var(--text-color-highlight)] truncate text-sm font-bold tracking-tight normal-case">{item.keyword}</div>
                          </div>
                        </button>
                      ) : (
                        <>
                          <button
                            onClick={() => loadHistory(item)}
                            className="flex-1 p-2.5 sm:p-3 text-left overflow-hidden cursor-pointer"
                          >
                            <div className="text-[var(--accent-color)] mb-1 text-[9px] font-mono font-semibold">{item.timestamp}</div>
                            <div className="text-[var(--text-color-base)] group-hover:text-[var(--text-color-highlight)] truncate text-sm font-bold tracking-tight normal-case">{item.keyword}</div>
                          </button>
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              setHistory((prev) => prev.filter((h) => h.id !== item.id));
                              setSelectedHistoryIds((prev) => {
                                if (!prev.has(item.id)) return prev;
                                const next = new Set(prev);
                                next.delete(item.id);
                                return next;
                              });
                            }}
                            className="px-3 text-[var(--text-color-dim)] hover:text-red-500 opacity-0 group-hover:opacity-100 transition-all flex items-center justify-center border-l border-transparent group-hover:border-[var(--border-color)] cursor-pointer"
                            title={language === 'EN' ? 'Delete' : '削除'}
                          >
                            <X size={14} />
                          </button>
                        </>
                      )}
                    </div>
                  );
                })
              )}
            </div>

            {history.length > 0 && (
              <div className="shrink-0 pt-2 mt-2 border-t border-[var(--border-color)] flex items-center justify-between gap-2">
                <button
                  onClick={() => {
                    setHistory([]);
                    setSelectedHistoryIds(new Set());
                    setLastHistoryClickedId(null);
                  }}
                  className="w-full text-xs text-[var(--text-color-dim)] hover:text-[var(--text-color-base)] py-1.5 px-2 border border-transparent hover:border-[var(--border-color)] rounded-sm transition-colors cursor-pointer"
                >
                  {language === 'EN' ? 'CLEAR HISTORY' : '履歴をクリア'}
                </button>
              </div>
            )}
          </>
        );
        break;

      case 'TXT_LOC':
        body = (
          <>
            <div className="text-[var(--text-color-dim)] font-bold mb-2 text-[11px] flex justify-between items-center gap-1">
              <div className="flex items-center gap-1 min-w-0">
                {renderSidebarGrip(moduleId)}
                <span className="truncate">{language === 'EN' ? `${num} TXT SAVE LOCATION` : `${num} テキスト保存先 (TXT)`}</span>
              </div>
              {driveDirName !== '未設定' && driveDirName !== 'Not Set' && (
                <button onClick={handleResetDrive} className="text-[var(--accent-color)] hover:text-[#ff4444] hover:underline cursor-pointer shrink-0">
                  {language === 'EN' ? 'CLEAR' : '解除'}
                </button>
              )}
            </div>
            <div className="text-[11px] text-[var(--text-color-base)] truncate bg-[var(--bg-color-base)] border border-[var(--border-color)] p-2 rounded-sm text-center">
              {driveDirName}
            </div>
          </>
        );
        break;

      case 'ARCHIVE_LOC':
        body = (
          <>
            <div className="text-[var(--text-color-dim)] font-bold mb-2 text-[10px] flex justify-between items-center gap-1">
              <div className="flex items-center gap-1 min-w-0">
                {renderSidebarGrip(moduleId)}
                <span className="truncate">{language === 'EN' ? `${num} ARCHIVE LOCATION` : `${num} 履歴保存先 (JSON)`}</span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  onClick={handleSelectArchiveDir}
                  className="px-1.5 py-0.5 text-[10px] font-bold border border-[var(--border-color)] bg-[var(--bg-color-base)] text-[var(--text-color-highlight)] hover:border-[var(--border-color-highlight)] rounded-sm flex items-center gap-1 cursor-pointer"
                  title={language === 'EN' ? 'Specify folder for history archive' : '履歴保存(JSON)の保存先フォルダを指定'}
                >
                  <FolderOpen size={11} />
                  <span>{language === 'EN' ? 'SET' : '場所指定'}</span>
                </button>
                {archiveDirName !== '未設定' && archiveDirName !== 'Not Set' && (
                  <button
                    onClick={handleResetArchiveDir}
                    className="text-[10px] text-[var(--accent-color)] hover:text-[#ff4444] hover:underline cursor-pointer"
                  >
                    {language === 'EN' ? 'CLEAR' : '解除'}
                  </button>
                )}
              </div>
            </div>
            <div
              className="text-[11px] text-[var(--text-color-highlight)] truncate bg-[var(--bg-color-base)] border border-[var(--border-color)] p-2 rounded-sm text-center font-mono normal-case"
              title={archiveDirName}
            >
              {archiveDirName}
            </div>
            {archiveDirNotice && (
              <div className="mt-2 text-[10px] text-amber-400 leading-snug normal-case tracking-normal border border-amber-700/40 bg-[var(--bg-color-base)] p-1.5 rounded-sm">
                {archiveDirNotice}
              </div>
            )}
          </>
        );
        break;
    }

    return (
      <div
        key={moduleId}
        draggable={dragReadyModuleId === moduleId}
        onDragStart={(e) => {
          if (dragReadyModuleId !== moduleId) {
            e.preventDefault();
            return;
          }
          e.dataTransfer.effectAllowed = 'move';
          e.dataTransfer.setData('text/plain', moduleId);
          setDraggedModuleId(moduleId);
        }}
        onDragOver={(e) => {
          if (!draggedModuleId || draggedModuleId === moduleId) return;
          e.preventDefault();
          e.stopPropagation();
          e.dataTransfer.dropEffect = 'move';
          const rect = e.currentTarget.getBoundingClientRect();
          const pos: 'before' | 'after' = e.clientY < rect.top + rect.height / 2 ? 'before' : 'after';
          setDropIndicator({ side, targetId: moduleId, position: pos });
        }}
        onDrop={(e) => {
          if (!draggedModuleId) return;
          e.preventDefault();
          e.stopPropagation();
          const rect = e.currentTarget.getBoundingClientRect();
          const pos: 'before' | 'after' = e.clientY < rect.top + rect.height / 2 ? 'before' : 'after';
          moveSidebarModule(draggedModuleId, side, moduleId, pos);
        }}
        onDragEnd={() => {
          setDraggedModuleId(null);
          setDragReadyModuleId(null);
          setDropIndicator(null);
        }}
        className={`relative border border-[var(--border-color)] bg-[var(--bg-color-card)] rounded-sm transition-colors duration-300 ${extraCardClass} ${
          isDraggingThis ? 'opacity-40 border-dashed border-[var(--border-color-highlight)]' : ''
        }`}
      >
        {showDropBefore && (
          <div className="absolute -top-[7px] left-0 right-0 h-[2px] bg-[var(--accent-color)] pointer-events-none z-30" />
        )}
        {showDropAfter && (
          <div className="absolute -bottom-[7px] left-0 right-0 h-[2px] bg-[var(--accent-color)] pointer-events-none z-30" />
        )}
        {body}
      </div>
    );
  };

  const renderSidebarColumn = (side: SidebarSide, widthPx: number) => {
    const items = side === 'left' ? sidebarLayout.left : sidebarLayout.right;
    const isDropTargetBottom =
      draggedModuleId !== null && dropIndicator?.side === side && dropIndicator?.targetId === null;

    return (
      <div
        style={{ width: `${widthPx}px` }}
        onDragOver={(e) => {
          if (!draggedModuleId) return;
          e.preventDefault();
          e.dataTransfer.dropEffect = 'move';
          setDropIndicator({ side, targetId: null, position: 'after' });
        }}
        onDrop={(e) => {
          if (!draggedModuleId) return;
          e.preventDefault();
          moveSidebarModule(draggedModuleId, side, null, 'after');
        }}
        className="p-3 flex-1 overflow-y-auto custom-scrollbar h-full flex flex-col gap-3"
      >
        {items.map((id) => renderSidebarModule(id, side))}
        {(items.length === 0 || draggedModuleId !== null) && (
          <div
            className={`border border-dashed rounded-sm p-3 text-center text-[10px] font-bold transition-colors ${
              isDropTargetBottom
                ? 'border-[var(--accent-color)] text-[var(--text-color-highlight)] bg-[var(--bg-color-card)]'
                : 'border-[var(--border-color)] text-[var(--text-color-dim)]'
            }`}
          >
            {language === 'EN' ? 'DROP MODULE HERE' : 'ここにドロップ'}
          </div>
        )}
      </div>
    );
  };

  return (
    <div 
      style={{ fontFamily: FONT_FAMILY_MAP[uiFont]?.fontStack }}
      className="flex flex-col h-screen text-[11px] sm:text-xs tracking-widest uppercase selection:bg-[var(--border-color-highlight)] overflow-hidden"
    >
      
      {/* HEADER */}
      <header className="h-14 border-b border-[var(--border-color)] bg-[var(--bg-color-panel)] flex items-center justify-between pl-2.5 sm:pl-3 pr-3 sm:pr-4 shrink-0 transition-colors duration-300 relative z-40">
        <div className="flex items-center gap-3 sm:gap-5 flex-1 min-w-0">
          <div className={`flex items-center gap-2.5 font-extrabold text-xs sm:text-sm tracking-[0.2em] shrink-0 ${theme === 'LIGHT' || theme === 'MONO' || theme === 'GRAY' ? 'text-black' : theme === 'PAPER' ? 'text-[var(--text-color-highlight)]' : 'text-white'}`}>
            <img
              src="./assets/aistudio/imageAI_cd257cfb.jpg"
              alt="AI Emblem"
              className={`w-8 h-8 sm:w-9 sm:h-9 object-contain shrink-0 select-none pointer-events-none ${theme === 'LIGHT' || theme === 'PAPER' || theme === 'MONO' || theme === 'GRAY' ? 'brand-emblem-light' : 'brand-emblem-dark'}`}
            />
            <span>SOLID STUDIO AI SEARCH</span>
            <span className="text-[9px] font-mono tracking-normal px-1.5 py-0.5 rounded bg-[var(--border-color)] text-[var(--accent-color)] border border-[var(--border-color-highlight)] font-semibold">v5.4</span>
          </div>
          
          <div className="flex items-center gap-2 flex-1 min-w-0 relative">
            <div className="flex items-center bg-[var(--bg-color-card)] border border-[var(--border-color)] rounded-sm px-3 py-1.5 w-full min-w-0 text-[var(--text-color-dim)] focus-within:border-[var(--text-color-dim)] transition-colors relative z-30">
              <Zap size={12} className="mr-2 text-[var(--accent-color)] shrink-0" />
              <input 
                type="text" 
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder={language === 'EN' ? "Enter search keyword / question..." : "検索キーワード / 質問を入力..."}
                className="bg-transparent outline-none w-full text-[var(--text-color-highlight)] placeholder:text-[var(--text-color-dim)] text-xs sm:text-sm font-sans normal-case"
                disabled={isSearching}
              />
            </div>
            
            {attachedImage && (
              <div className="absolute -bottom-10 left-4 p-1 bg-[var(--bg-color-card)] border border-[var(--border-color-highlight)] rounded-sm shadow-lg flex items-center gap-2 z-50">
                <img src={attachedImage} alt="attached" className="h-6 w-6 object-cover rounded-sm opacity-80" />
                <span className="text-[8px] text-[var(--text-color-highlight)] bg-[var(--bg-color-panel)] px-1 rounded">IMG_LOADED</span>
                <button onClick={() => setAttachedImage(null)} className="text-[var(--text-color-dim)] hover:text-red-400 p-0.5 bg-[var(--bg-color-base)] rounded-sm"><X size={10} /></button>
              </div>
            )}

            <button 
              onClick={handleExecute}
              disabled={isSearching}
              className="bg-[var(--active-btn-bg,var(--border-color))] border border-[var(--border-color-highlight)] hover:brightness-110 text-[var(--active-text-color,#ffffff)] px-4 sm:px-5 py-1.5 transition-all disabled:opacity-50 shrink-0 font-bold rounded-sm shadow-sm cursor-pointer"
            >
              {language === 'EN' ? 'RUN' : '実行'}
            </button>
            <button 
              onClick={() => imageInputRef.current?.click()}
              className="hidden sm:flex items-center gap-2 bg-[var(--bg-color-card)] border border-[var(--border-color)] hover:bg-[var(--border-color-highlight)] text-[var(--text-color-base)] px-4 py-1.5 transition-colors shrink-0 rounded-sm"
            >
              <Upload size={12} /> {language === 'EN' ? 'IMAGE' : '画像読込'}
            </button>
            <input type="file" ref={imageInputRef} accept="image/*" className="hidden" onChange={handleImageUpload} />

            <div className="hidden sm:flex border border-[var(--border-color)] bg-[var(--bg-color-card)] p-0.5 rounded-sm h-[30px] text-[10px] font-bold ml-1 shrink-0">
              <button 
                onClick={() => setLanguage('EN')}
                className={`px-3 h-full rounded-sm flex items-center justify-center transition-colors ${language === 'EN' ? 'bg-[var(--active-btn-subtle-bg,var(--active-btn-bg))] text-[var(--active-text-color,var(--text-color-highlight))]' : 'text-[var(--text-color-dim)] hover:text-[var(--text-color-highlight)]'}`}
              >
                EN
              </button>
              <button 
                onClick={() => setLanguage('JP')}
                className={`px-3 h-full rounded-sm flex items-center justify-center transition-colors ${language === 'JP' ? 'bg-[var(--active-btn-subtle-bg,var(--active-btn-bg))] text-[var(--active-text-color,var(--text-color-highlight))]' : 'text-[var(--text-color-dim)] hover:text-[var(--text-color-highlight)]'}`}
              >
                JP
              </button>
            </div>

            {/* HEADER THEME SWITCHER (Cycle Toggle + Dropdown) */}
            <div ref={themeMenuRef} className="relative shrink-0">
              <div className="flex items-stretch border border-[var(--border-color)] bg-[var(--bg-color-card)] rounded-sm h-[30px] divide-x divide-[var(--border-color)]">
                <button
                  onClick={handleCycleTheme}
                  title={language === 'EN' ? 'Click to cycle theme in order' : 'クリックでテーマを順番に切替'}
                  className="px-2.5 h-full flex items-center gap-1.5 text-[10px] font-bold text-[var(--text-color-highlight)] hover:bg-[var(--border-color)] transition-colors cursor-pointer"
                >
                  <span className={`w-2.5 h-2.5 rounded-[1px] shrink-0 border ${currentThemeOption.swatchClass}`} />
                  <span className="tracking-wider">{currentThemeOption.id}</span>
                </button>
                <button
                  onClick={() => setIsThemeMenuOpen((prev) => !prev)}
                  title={language === 'EN' ? 'Open theme list' : 'テーマ一覧を開く'}
                  aria-expanded={isThemeMenuOpen}
                  aria-haspopup="menu"
                  className={`px-1.5 h-full flex items-center justify-center text-[var(--text-color-dim)] hover:text-[var(--text-color-highlight)] hover:bg-[var(--border-color)] transition-colors cursor-pointer ${
                    isThemeMenuOpen ? 'bg-[var(--border-color)] text-[var(--text-color-highlight)]' : ''
                  }`}
                >
                  <ChevronDown size={12} />
                </button>
              </div>

              {isThemeMenuOpen && (
                <div
                  role="menu"
                  className="absolute right-0 top-[calc(100%+4px)] w-52 border border-[var(--border-color-highlight)] bg-[var(--bg-color-card)] shadow-2xl rounded-sm overflow-hidden z-50 normal-case tracking-normal"
                >
                  <div className="px-3 py-2 border-b border-[var(--border-color)] bg-[var(--bg-color-panel)] flex items-center gap-1.5 text-[10px] font-bold tracking-widest uppercase text-[var(--text-color-dim)]">
                    <Palette size={11} className="shrink-0" />
                    <span>THEME SWITCH</span>
                  </div>
                  <div className="py-1 flex flex-col">
                    {THEME_OPTIONS.map((opt) => {
                      const isActive = theme === opt.id;
                      return (
                        <button
                          key={opt.id}
                          role="menuitem"
                          onClick={() => {
                            setTheme(opt.id);
                            setIsThemeMenuOpen(false);
                          }}
                          className={`w-full px-3 py-1.5 flex items-center justify-between gap-2 text-left text-[11px] transition-colors cursor-pointer ${
                            isActive
                              ? 'bg-[var(--border-color)] text-[var(--text-color-highlight)] font-bold'
                              : 'text-[var(--text-color-base)] hover:bg-[var(--bg-color-panel)] hover:text-[var(--text-color-highlight)]'
                          }`}
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <span className={`w-2.5 h-2.5 rounded-[1px] shrink-0 border ${opt.swatchClass}`} />
                            <span className="font-bold tracking-wider uppercase">{opt.id}</span>
                            <span className="text-[10px] text-[var(--text-color-dim)] truncate">
                              {language === 'EN' ? opt.enLabel : opt.jpLabel}
                            </span>
                          </div>
                          {isActive && <Check size={12} className="text-[var(--text-color-highlight)] shrink-0" />}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            <button 
              onClick={toggleFullscreen}
              className="hidden sm:flex items-center justify-center border border-[var(--border-color)] bg-[var(--bg-color-card)] hover:bg-[var(--border-color)] text-[var(--text-color-dim)] hover:text-[var(--text-color-highlight)] w-[30px] h-[30px] rounded-sm transition-colors shrink-0"
              title={language === 'EN' ? 'FULLSCREEN' : 'フルスクリーン (FULLSCREEN)'}
            >
              {isFullscreen ? <Shrink size={14} /> : <Scan size={14} />}
            </button>
          </div>
        </div>

        <div className="flex items-center gap-3 shrink-0 ml-2 sm:ml-4">
          <div className="hidden md:flex flex-col items-end gap-1 text-[var(--text-color-base)] font-bold w-24 sm:w-28">
            <div className="flex items-center gap-2">
              <div className={`w-1.5 h-1.5 rounded-full ${isSearching ? 'bg-yellow-500 animate-pulse' : 'bg-[var(--accent-color)] animate-pulse'}`}></div>
              <span className={isSearching ? 'text-yellow-500' : 'text-[var(--accent-color)]'}>
                {isSearching ? (language === 'EN' ? 'PROCESSING...' : '処理中...') : 'STABLE'}
              </span>
            </div>
            <div className="text-[8px] text-[var(--text-color-dim)]">VER_5.4.0_{language}</div>
          </div>

          <a
            href={typeof window !== 'undefined' ? window.location.href : '/'}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center justify-center border border-white bg-transparent hover:bg-white/10 text-white w-[30px] h-[30px] rounded-sm transition-colors shrink-0 cursor-pointer"
            title={language === 'EN' ? 'Open in new window' : '別窓で開く'}
            aria-label={language === 'EN' ? 'Open in new window' : '別窓で開く'}
          >
            <ExternalLink size={14} className="shrink-0" />
          </a>
        </div>
      </header>

      {/* MAIN CONTENT DIVIDER */}
      <div className="flex flex-1 overflow-hidden relative">
        
        {/* LEFT PANEL */}
        <aside 
          style={{ width: isSidebarsCollapsed ? '0px' : (isSidebarOpen ? `${leftSidebarWidth}px` : '0px') }}
          className={`${!isSidebarsCollapsed && isSidebarOpen ? 'md:border-r-0 border-r' : 'overflow-hidden border-none'} border-[var(--border-color)] bg-[var(--bg-color-panel)] flex flex-col shrink-0 overflow-hidden ${
            isResizingLeft ? '' : 'transition-[width] duration-200 ease-in-out'
          } md:relative absolute z-10 h-full`}
        >
          {renderSidebarColumn('left', leftSidebarWidth)}
        </aside>
        
        {/* LEFT RESIZE HANDLE */}
        {!isSidebarsCollapsed && isSidebarOpen && (
          <div
            onPointerDown={handleLeftResizeStart}
            onDoubleClick={() => setLeftSidebarWidth(260)}
            title={language === 'EN' ? 'Drag to resize (Double-click to reset)' : 'ドラッグで幅調整（ダブルクリックでリセット）'}
            className={`hidden md:flex w-2 shrink-0 cursor-col-resize select-none relative z-20 flex-col justify-center items-center bg-[var(--bg-color-panel)] border-r border-[var(--border-color)] hover:bg-[var(--border-color-highlight)]/40 hover:border-[var(--border-color-highlight)] transition-colors group ${
              isResizingLeft ? '!bg-[var(--border-color-highlight)]/60 !border-[var(--accent-color)]' : ''
            }`}
          >
            {/* Industrial knurl / grip notches */}
            <div className="flex flex-col gap-1 items-center pointer-events-none py-4">
              <div className={`w-[2px] h-2.5 rounded-[0.5px] transition-colors ${isResizingLeft ? 'bg-[var(--accent-color)]' : 'bg-[var(--border-color-highlight)] group-hover:bg-[var(--accent-color)]'}`} />
              <div className={`w-[2px] h-2.5 rounded-[0.5px] transition-colors ${isResizingLeft ? 'bg-[var(--accent-color)]' : 'bg-[var(--border-color-highlight)] group-hover:bg-[var(--accent-color)]'}`} />
              <div className={`w-[2px] h-2.5 rounded-[0.5px] transition-colors ${isResizingLeft ? 'bg-[var(--accent-color)]' : 'bg-[var(--border-color-highlight)] group-hover:bg-[var(--accent-color)]'}`} />
            </div>
          </div>
        )}

        {/* CENTER VIEWPORT */}
        <main className="flex-1 flex flex-col min-w-0 bg-transparent relative z-0 h-full">
           {/* TABS */}
           <div className="h-10 border-b border-[var(--border-color)] flex items-center justify-between px-2 sm:px-4 shrink-0 bg-[var(--bg-color-panel)] transition-colors duration-300 overflow-x-auto relative z-10">
              <div className="flex items-center gap-1 sm:gap-2 font-bold shrink-0">
                 <button 
                    onClick={() => setIsSidebarOpen(!isSidebarOpen)}
                    className="p-1.5 text-[var(--text-color-dim)] hover:text-[var(--text-color-highlight)] transition-colors rounded-sm bg-[var(--bg-color-base)] border border-[var(--border-color)] mr-1 md:hidden h-[30px] flex items-center justify-center cursor-pointer"
                 >
                    {isSidebarOpen ? <Shrink size={13} /> : <Expand size={13} />}
                 </button>
                 <button 
                    onClick={() => setActiveTab('SEARCH_BUFFER')}
                    className={`h-[30px] flex items-center justify-center gap-1.5 px-3 rounded-sm border text-[11px] font-bold transition-all cursor-pointer shrink-0 ${activeTab === 'SEARCH_BUFFER' ? 'border-[var(--border-color-highlight)] text-[var(--text-color-highlight)] bg-[var(--bg-color-card)] shadow-sm' : 'border-[var(--border-color)] text-[var(--text-color-dim)] bg-transparent hover:bg-[var(--bg-color-card)] hover:text-[var(--text-color-base)]'}`}
                 >
                    <TerminalSquare size={13} className="shrink-0" />
                    <span>{language === 'EN' ? 'SEARCH DATA' : '検索データ'}</span>
                 </button>
                 <button 
                    onClick={() => { setEditContent(output); setActiveTab('EDIT_BUFFER'); }}
                    className={`h-[30px] flex items-center justify-center gap-1.5 px-3 rounded-sm border text-[11px] font-bold transition-all cursor-pointer shrink-0 ${activeTab === 'EDIT_BUFFER' ? 'border-[var(--border-color-highlight)] text-[var(--text-color-highlight)] bg-[var(--bg-color-card)] shadow-sm' : 'border-[var(--border-color)] text-[var(--text-color-dim)] bg-transparent hover:bg-[var(--bg-color-card)] hover:text-[var(--text-color-base)]'}`}
                 >
                    <MessageSquare size={13} className="shrink-0" />
                    <span>{language === 'EN' ? 'EDIT CONTENT' : '検索内容の編集'}</span>
                 </button>
              </div>

              {/* TEXT FORMATTING TOOLBAR */}
              <div className="flex items-center gap-2.5 shrink-0 h-full text-[var(--text-color-dim)] pr-2 hidden md:flex">
                 
                 {/* Voice Play / Pause / Stop Controls */}
                 <button
                   onClick={!ttsIsPlaying ? ttsPlayFromTop : ttsTogglePause}
                   disabled={!output}
                   title={
                     !ttsIsPlaying
                       ? (language === 'EN' ? 'Play Voice (PLAY)' : '音声再生 (PLAY)')
                       : ttsIsPaused
                       ? (language === 'EN' ? 'Resume Voice (Space)' : '音声再開 (Space)')
                       : (language === 'EN' ? 'Pause Voice (Space)' : '一時停止 (Space)')
                   }
                   className={`h-[30px] flex items-center gap-1.5 px-3 rounded-sm border font-bold text-[11px] transition-all disabled:opacity-30 disabled:cursor-not-allowed shrink-0 cursor-pointer ${
                     ttsIsPlaying
                       ? 'bg-[var(--active-btn-bg,var(--border-color))] border-[var(--border-color-highlight)] text-[var(--active-text-color,var(--text-color-highlight))] shadow-sm'
                       : 'bg-[var(--bg-color-card)] border-[var(--border-color)] text-[var(--text-color-base)] hover:bg-[var(--bg-color-panel)] hover:text-[var(--text-color-highlight)]'
                   }`}
                 >
                   <span className={`w-1.5 h-1.5 rounded-full shrink-0 transition-colors ${
                     ttsIsPlaying
                       ? (ttsIsPaused ? 'bg-[var(--text-color-dim)]' : 'bg-[var(--accent-color)] animate-pulse')
                       : 'bg-[var(--border-color-highlight)]'
                   }`} />
                   {!ttsIsPlaying ? (
                     <>
                       <Play size={11} className="fill-current shrink-0" />
                       <span>{language === 'EN' ? 'PLAY' : '再生'}</span>
                     </>
                   ) : ttsIsPaused ? (
                     <>
                       <Play size={11} className="fill-current shrink-0" />
                       <span>{language === 'EN' ? 'PAUSED' : '一時停止中'}</span>
                     </>
                   ) : (
                     <>
                       <Pause size={11} className="fill-current shrink-0" />
                       <span>{language === 'EN' ? 'PAUSE' : '一時停止'}</span>
                     </>
                   )}
                 </button>
                 {ttsIsPlaying && (
                   <button
                     onClick={ttsStop}
                     title={language === 'EN' ? 'Stop Voice (STOP)' : '音声停止 (STOP)'}
                     className="h-[30px] flex items-center gap-1 px-2.5 rounded-sm border border-[var(--border-color)] bg-[var(--bg-color-card)] text-[var(--text-color-base)] hover:bg-[var(--bg-color-panel)] hover:text-[var(--text-color-highlight)] font-bold text-[11px] transition-all shrink-0 cursor-pointer"
                   >
                     <Square size={10} className="fill-current shrink-0" />
                     <span>{language === 'EN' ? 'STOP' : '停止'}</span>
                   </button>
                 )}

                 {/* Toolbar Voice Switcher (Relay switches mid-playback) */}
                 <select
                   value={ttsVoiceURI}
                   onChange={(e) => handleVoiceChange(e.target.value)}
                   title={language === 'EN' ? 'Switch Voice (Relay playback if speaking)' : 'ボイス切替（読み上げ中の変更で続きからリレー再生）'}
                   className="h-[30px] bg-[var(--bg-color-card)] border border-[var(--border-color)] rounded-sm px-2 text-[var(--text-color-highlight)] text-[11px] font-bold outline-none focus:border-[var(--text-color-dim)] normal-case tracking-normal cursor-pointer max-w-[190px] truncate shrink-0"
                 >
                   {unifiedVoiceOptions.map(opt => (
                     <option key={opt.voiceURI} value={opt.voiceURI} className="bg-[var(--bg-color-card)] text-[var(--text-color-highlight)]">
                       {opt.label}
                     </option>
                   ))}
                 </select>

                 <div className="w-px h-4 bg-[var(--border-color)] shrink-0"></div>

                 {/* Display Modes */}
                 <div className="h-[30px] flex items-center gap-1 border border-[var(--border-color)] bg-[var(--bg-color-card)] p-0.5 rounded-sm text-[11px] font-bold">
                    <button onClick={() => setPaperMode(!paperMode)} className={`h-full px-2 rounded-sm flex items-center justify-center transition-colors ${paperMode ? 'bg-[var(--active-btn-bg,var(--border-color))] text-[var(--active-text-color,var(--text-color-highlight))] shadow-sm' : 'hover:bg-[var(--bg-color-panel)]'}`} title={language === "EN" ? "Toggle Paper Mode" : "ペーパーモード切替"}>
                       PAPER
                    </button>
                    <div className="w-px h-3.5 bg-[var(--border-color)] mx-0.5"></div>
                    <button onClick={() => setIsVertical(false)} className={`h-full px-2 rounded-sm flex items-center justify-center transition-colors ${!isVertical ? 'bg-[var(--active-btn-bg,var(--border-color))] text-[var(--active-text-color,var(--text-color-highlight))] shadow-sm' : 'hover:bg-[var(--bg-color-panel)]'}`} title={language === "EN" ? "Horizontal" : "横組"}>
                       {language === 'EN' ? 'HORZ' : '横組'}
                    </button>
                    <button onClick={() => setIsVertical(true)} className={`h-full px-2 rounded-sm flex items-center justify-center transition-colors ${isVertical ? 'bg-[var(--active-btn-bg,var(--border-color))] text-[var(--active-text-color,var(--text-color-highlight))] shadow-sm' : 'hover:bg-[var(--bg-color-panel)]'}`} title={language === "EN" ? "Vertical" : "縦組"}>
                       {language === 'EN' ? 'VERT' : '縦組'}
                    </button>
                 </div>

                 {/* Text Align */}
                 <div className="h-[30px] flex items-center gap-0.5 border border-[var(--border-color)] bg-[var(--bg-color-card)] p-0.5 rounded-sm">
                    <button onClick={() => setTextAlign('left')} className={`h-full px-1.5 rounded-sm flex items-center justify-center transition-colors ${textAlign === 'left' ? 'bg-[var(--active-btn-bg,var(--border-color))] text-[var(--active-text-color,var(--text-color-highlight))] shadow-sm' : 'hover:bg-[var(--bg-color-panel)]'}`} title={language === "EN" ? "Align Left" : "左揃え"}>
                       <AlignLeft size={13} />
                    </button>
                    <button onClick={() => setTextAlign('center')} className={`h-full px-1.5 rounded-sm flex items-center justify-center transition-colors ${textAlign === 'center' ? 'bg-[var(--active-btn-bg,var(--border-color))] text-[var(--active-text-color,var(--text-color-highlight))] shadow-sm' : 'hover:bg-[var(--bg-color-panel)]'}`} title={language === "EN" ? "Align Center" : "中央揃え"}>
                       <AlignCenter size={13} />
                    </button>
                    <button onClick={() => setTextAlign('right')} className={`h-full px-1.5 rounded-sm flex items-center justify-center transition-colors ${textAlign === 'right' ? 'bg-[var(--active-btn-bg,var(--border-color))] text-[var(--active-text-color,var(--text-color-highlight))] shadow-sm' : 'hover:bg-[var(--bg-color-panel)]'}`} title={language === "EN" ? "Align Right" : "右揃え"}>
                       <AlignRight size={13} />
                    </button>
                 </div>

                 {/* Line Height */}
                 <div className="h-[30px] flex items-center gap-1.5 border border-[var(--border-color)] bg-[var(--bg-color-card)] px-2.5 rounded-sm" title={language === "EN" ? "Line Height" : "行間"}>
                    <ArrowDownUp size={13} className="shrink-0 text-[var(--text-color-base)]" />
                    <input 
                      type="range" 
                      value={lineHeight}
                      onChange={(e) => setLineHeight(Number(e.target.value))}
                      min={1.0} 
                      max={2.5}
                      step={0.1} 
                      className="w-16 industrial-slider cursor-pointer" 
                    />
                 </div>

                 {/* Font Size */}
                 <div className="h-[30px] flex items-center gap-1.5 border border-[var(--border-color)] bg-[var(--bg-color-card)] px-2.5 rounded-sm" title={language === 'EN' ? 'Font Size' : '文字サイズ'}>
                    <Type size={13} className="shrink-0 text-[var(--text-color-base)]" />
                    <input 
                      type="range" 
                      value={fontSizeRem}
                      onChange={(e) => setFontSizeRem(Number(e.target.value))}
                      min={0.6} 
                      max={2.0}
                      step={0.05} 
                      className="w-16 industrial-slider cursor-pointer" 
                    />
                 </div>

                 <div className="w-px h-4 bg-[var(--border-color)] shrink-0"></div>

                 {/* Wide Reading Mode (Hide / Show both sidebars) */}
                 <button
                   onClick={() => setIsSidebarsCollapsed(!isSidebarsCollapsed)}
                   title={
                     isSidebarsCollapsed
                       ? (language === 'EN' ? 'Show Sidebars (Normal Mode)' : '両サイドバーを表示（通常表示に戻す）')
                       : (language === 'EN' ? 'Hide Sidebars (Wide Reading Mode)' : '両サイドバーを格納（読む範囲を広げる）')
                   }
                   className={`h-[30px] flex items-center gap-1.5 px-3 rounded-sm border font-bold text-[11px] transition-all shrink-0 cursor-pointer ${
                     isSidebarsCollapsed
                       ? 'bg-[var(--active-btn-bg,var(--accent-color))] border-[var(--border-color-highlight)] !text-white shadow-sm'
                       : 'bg-[var(--bg-color-card)] border-[var(--border-color)] text-[var(--text-color-base)] hover:bg-[var(--bg-color-panel)] hover:text-[var(--text-color-highlight)]'
                   }`}
                 >
                   <span className={`w-1.5 h-1.5 rounded-full shrink-0 transition-colors ${isSidebarsCollapsed ? 'bg-white shadow-[0_0_4px_rgba(255,255,255,0.8)]' : 'bg-[var(--border-color-highlight)]'}`} />
                   {isSidebarsCollapsed ? (
                     <>
                       <Shrink size={12} className="shrink-0 !text-white" />
                       <span className="!text-white font-bold">{language === 'EN' ? 'WIDE: ON' : 'ワイド中'}</span>
                     </>
                   ) : (
                     <>
                       <Expand size={12} className="shrink-0" />
                       <span>{language === 'EN' ? 'WIDE' : 'ワイド'}</span>
                     </>
                   )}
                 </button>
              </div>
           </div>

           {/* CANVAS */}
           <div className="flex-1 relative bg-dots overflow-hidden w-full h-full">
              
              {/* SEARCH BUFFER VIEW */}
              <div 
                ref={searchViewRef}
                className={`absolute inset-0 overflow-y-auto transition-opacity duration-300 ${activeTab === 'SEARCH_BUFFER' ? 'opacity-100 z-10' : 'opacity-0 pointer-events-none z-0'}`}
              >
                  {!output && !isSearching && (
                    <div className="absolute inset-0 flex flex-col items-center justify-center text-[var(--border-color-highlight)] p-4 text-center">
                       <TerminalSquare size={48} className="mb-4 opacity-50" />
                       <span className="font-bold tracking-[0.3em] italic">{language === 'EN' ? 'Please run a search' : '検索を実行してください'}<br/><span className="text-[8px] opacity-70">AWAITING_INPUT</span></span>
                    </div>
                  )}

                  {isSearching && (
                    <div className="absolute inset-0 flex flex-col items-center justify-center text-[var(--accent-color)] bg-[var(--bg-color-base)]/80 backdrop-blur-sm z-10">
                       <Loader2 size={48} className="mb-4 animate-spin opacity-80" />
                       <span className="font-bold tracking-[0.3em] animate-pulse">{language === 'EN' ? 'Analyzing information...' : '情報を解析中...'}<br/><span className="text-[8px] opacity-70">QUERYING_GLOBAL_NETWORK</span></span>
                    </div>
                  )}

                  {output && !isSearching && (
                    <div className={`p-4 sm:p-8 w-full max-w-none mx-auto ${isVertical ? 'h-[calc(100vh-140px)]' : 'min-h-full pb-20'}`}>
                      <div 
                        ref={setScrollContainerRef}
                        className={`border border-[var(--border-color)] bg-[var(--bg-color-card)] p-6 sm:p-10 shadow-2xl rounded-sm transition-colors duration-300 w-full overflow-auto ${paperMode ? 'paper-mode' : ''}`}
                        style={{
                           height: isVertical ? '100%' : 'auto',
                        }}
                        dir={isVertical ? 'rtl' : 'ltr'}
                      >
                        <div
                          className={`markdown-body break-words normal-case ${isVertical ? 'h-full min-w-full' : ''}`}
                          style={{ 
                            fontFamily: FONT_FAMILY_MAP[editorFont]?.fontStack,
                            fontSize: `${fontSizeRem}rem`,
                            lineHeight: lineHeight,
                            textAlign: textAlign,
                            writingMode: isVertical ? 'vertical-rl' : 'horizontal-tb',
                          }}
                          dir="ltr"
                          onClick={(e) => {
                            // Toggle: if playing → stop; if stopped → play from clicked paragraph
                            if (ttsIsPlaying) {
                              ttsStop();
                              return;
                            }
                            const target = e.target as HTMLElement;
                            const block = target.closest('p, h1, h2, h3, h4, li, blockquote, td') as HTMLElement | null;
                            if (block) {
                              const text = block.innerText;
                              if (text.trim()) ttsPlayFromParagraph(text.trim());
                            }
                          }}
                        >
                          <Markdown remarkPlugins={[remarkGfm]}>{output}</Markdown>
                        </div>
                      </div>
                    </div>
                  )}
              </div>

              {/* EDIT BUFFER VIEW */}
              <div className={`absolute inset-0 flex flex-col transition-opacity duration-300 z-10 bg-[var(--bg-color-card)] overflow-hidden ${activeTab === 'EDIT_BUFFER' ? 'opacity-100' : 'opacity-0 pointer-events-none'}`}>
                 <div className="flex flex-col h-full min-h-0">
                    <textarea 
                      ref={setEditScrollContainerRef}
                      className="flex-1 w-full min-h-0 bg-transparent p-4 sm:p-8 pb-4 text-[var(--text-color-highlight)] outline-none resize-none custom-scrollbar"
                      style={{ 
                        fontFamily: FONT_FAMILY_MAP[editorFont]?.fontStack,
                        fontSize: `${fontSizeRem}rem`,
                        writingMode: isVertical ? 'vertical-rl' : 'horizontal-tb',
                        lineHeight: lineHeight,
                        textAlign: textAlign,
                      }}
                      value={editContent}
                      onChange={(e) => setEditContent(e.target.value)}
                      placeholder="// NO_DATA_AVAILABLE"
                    />
                    <div className="p-4 sm:p-8 pt-4 shrink-0 bg-[var(--bg-color-card)] flex justify-end gap-2 sm:gap-4 border-t border-[var(--border-color)]">
                      <button 
                        onClick={() => { setEditContent(output); setActiveTab('SEARCH_BUFFER'); }}
                        className="text-[var(--text-color-dim)] hover:text-[var(--text-color-highlight)] transition-colors px-2 sm:px-4 py-2 font-bold text-[11px] sm:text-xs"
                      >
                        {language === 'EN' ? 'CANCEL' : 'キャンセル (CANCEL)'}
                      </button>
                      <button 
                        onClick={() => { setOutput(editContent); setActiveTab('SEARCH_BUFFER'); }}
                        className="bg-[var(--accent-color)] text-[#000000] px-4 sm:px-6 py-2 rounded-sm font-bold transition-all hover:brightness-110 text-[11px] sm:text-xs tracking-wider uppercase shadow-lg border border-transparent hover:border-[#ffffff55]"
                      >
                        {language === 'EN' ? 'SAVE EDITS' : '編集内容の保存 (SAVE)'}
                      </button>
                    </div>
                 </div>
              </div>

              {/* OVERLAY CONTROLS */}
              <div className={`absolute bottom-6 right-6 flex flex-col gap-2 z-20 transition-transform duration-300`}>
                 {activeTab === 'SEARCH_BUFFER' && output && (
                   <>
                     <button onClick={handleExportTxt} title={language === "EN" ? "Download Text" : "テキスト保存 (TXT)"} className="w-10 h-10 bg-[var(--bg-color-card)] border border-[var(--border-color)] rounded-sm flex items-center justify-center text-[var(--text-color-dim)] hover:bg-[var(--border-color)] hover:text-[var(--active-text-color,var(--text-color-highlight))] transition-colors shadow-lg">
                        <Download size={14} />
                     </button>
                     <button onClick={() => setOutput('')} title={language === "EN" ? "Clear Output" : "出力をクリア"} className="w-10 h-10 bg-[var(--bg-color-card)] border border-[var(--border-color)] rounded-sm flex items-center justify-center text-[var(--text-color-dim)] hover:bg-[var(--border-color)] hover:text-[var(--active-text-color,var(--text-color-highlight))] transition-colors shadow-lg">
                        <RotateCcw size={14} />
                     </button>
                   </>
                 )}
              </div>
           </div>
        </main>

        {/* RIGHT RESIZE HANDLE */}
        {!isSidebarsCollapsed && (
          <div
            onPointerDown={handleRightResizeStart}
            onDoubleClick={() => setRightSidebarWidth(260)}
            title={language === 'EN' ? 'Drag to resize (Double-click to reset)' : 'ドラッグで幅調整（ダブルクリックでリセット）'}
            className={`hidden lg:flex w-2 shrink-0 cursor-col-resize select-none relative z-20 flex-col justify-center items-center bg-[var(--bg-color-panel)] border-l border-[var(--border-color)] hover:bg-[var(--border-color-highlight)]/40 hover:border-[var(--border-color-highlight)] transition-colors group ${
              isResizingRight ? '!bg-[var(--border-color-highlight)]/60 !border-[var(--accent-color)]' : ''
            }`}
          >
            {/* Industrial knurl / grip notches */}
            <div className="flex flex-col gap-1 items-center pointer-events-none py-4">
              <div className={`w-[2px] h-2.5 rounded-[0.5px] transition-colors ${isResizingRight ? 'bg-[var(--accent-color)]' : 'bg-[var(--border-color-highlight)] group-hover:bg-[var(--accent-color)]'}`} />
              <div className={`w-[2px] h-2.5 rounded-[0.5px] transition-colors ${isResizingRight ? 'bg-[var(--accent-color)]' : 'bg-[var(--border-color-highlight)] group-hover:bg-[var(--accent-color)]'}`} />
              <div className={`w-[2px] h-2.5 rounded-[0.5px] transition-colors ${isResizingRight ? 'bg-[var(--accent-color)]' : 'bg-[var(--border-color-highlight)] group-hover:bg-[var(--accent-color)]'}`} />
            </div>
          </div>
        )}

        {/* RIGHT PANEL - hidden on small screens unless toggled, let's keep it visible on lg */}
        <aside 
          style={{ width: isSidebarsCollapsed ? '0px' : `${rightSidebarWidth}px` }}
          className={`bg-[var(--bg-color-panel)] shrink-0 hidden lg:flex flex-col z-20 overflow-hidden ${
            isSidebarsCollapsed ? 'border-none' : 'border-l border-[var(--border-color)]'
          } ${isResizingRight ? '' : 'transition-[width] duration-200 ease-in-out'}`}
        >
          {renderSidebarColumn('right', rightSidebarWidth)}
        </aside>

      </div>

      {/* FOOTER */}
      <footer className="h-10 border-t border-[var(--border-color-highlight)] bg-[var(--bg-color-panel)] flex items-stretch shrink-0 text-[var(--text-color-base)] font-bold divide-x divide-[var(--border-color-highlight)] transition-colors duration-300 overflow-x-auto whitespace-nowrap relative z-20">
         <button onClick={handleCopy} className="px-6 flex-1 h-full hover:bg-[var(--bg-color-card)] hover:text-[var(--text-color-highlight)] transition-colors text-[11px] flex items-center justify-center cursor-pointer"><span className="mt-1">{copyStatus === 'COPIED!' ? 'COPIED!' : (language === 'EN' ? 'COPY' : '結果をコピー (COPY)')}</span></button>
         <button onClick={() => setOutput('')} className="px-6 flex-1 h-full hover:bg-[var(--bg-color-card)] hover:text-[var(--text-color-highlight)] transition-colors text-[11px] flex items-center justify-center cursor-pointer"><span className="mt-1">{language === 'EN' ? 'CLEAR' : 'クリア (CLEAR)'}</span></button>
         <button onClick={handleOpenCompareImport} className="px-6 flex-1 h-full hover:bg-[var(--bg-color-card)] hover:text-[var(--text-color-highlight)] transition-colors text-[11px] flex items-center justify-center cursor-pointer"><span className="mt-1">{importStatus === 'IMPORTED!' ? 'IMPORTED!' : importStatus === 'ERROR!' ? 'ERROR!' : (language === 'EN' ? 'IMPORT' : 'インポート (IMPORT)')}</span></button>
         <input type="file" ref={importFileRef} accept=".json,.txt" className="hidden" onChange={handleImport} />
         <button onClick={handleExportTxt} className="px-4 flex-1 h-full hover:bg-[var(--bg-color-card)] hover:text-[var(--text-color-highlight)] transition-colors text-[11px] flex items-center justify-center cursor-pointer"><span className="mt-1">{saveTxtStatus}</span></button>
         <div className="flex-1 h-full flex items-stretch divide-x divide-[var(--border-color)]">
           <button
             onClick={handleExportJson}
             title={
               language === 'EN'
                 ? `Save archive JSON (Location: ${archiveDirName})`
                 : `履歴アーカイブを保存 (保存先: ${archiveDirName})`
             }
             className="px-4 flex-1 h-full hover:bg-[var(--bg-color-card)] hover:text-[var(--text-color-highlight)] transition-colors text-[11px] flex items-center justify-center cursor-pointer"
           >
             <span className="mt-1">{saveJsonStatus}</span>
           </button>
           <button
             onClick={handleSelectArchiveDir}
             title={
               language === 'EN'
                 ? `Specify archive save location (${archiveDirName})`
                 : `履歴保存(JSON)の保存先フォルダを指定 (現在: ${archiveDirName})`
             }
             className="px-3 h-full hover:bg-[var(--bg-color-card)] hover:text-[var(--text-color-highlight)] transition-colors flex items-center justify-center cursor-pointer shrink-0"
             aria-label={language === 'EN' ? 'Specify archive folder' : '履歴保存先フォルダを指定'}
           >
             <FolderOpen size={13} />
           </button>
         </div>
      </footer>

      <ArchiveComparisonModal
        isOpen={isComparisonOpen}
        payload={comparisonPayload}
        currentHistory={history}
        currentOutput={output}
        language={language}
        onClose={() => {
          setIsComparisonOpen(false);
          setComparisonPayload(null);
        }}
        onConfirmImport={handleConfirmArchiveImport}
      />

      <HistoryManagerModal
        isOpen={isHistoryManagerOpen}
        history={history}
        language={language}
        onClose={() => setIsHistoryManagerOpen(false)}
        onUpdateHistory={setHistory}
        onMoveSelected={handleMoveHistoryItems}
        onDeleteSelected={handleDeleteHistoryItems}
        onLoadToBuffer={loadHistory}
      />
    </div>
  );
}
