import { Check, ChevronDown, ChevronRight, FileText, Search, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';

export interface ArchiveHistoryItem {
  id: string;
  keyword: string;
  timestamp: string;
  result: string;
}

export interface ArchiveComparisonPayload {
  fileName: string;
  exportedAt?: string;
  activeTab?: string;
  archiveOutput?: string;
  items: ArchiveHistoryItem[];
}

export type DiffStatus = 'NEW' | 'CONFLICT' | 'SAME';
export type ConflictStrategy = 'KEEP_BOTH' | 'OVERWRITE';
type FilterTab = 'NEW' | 'CONFLICT' | 'SAME' | 'ALL';

export interface ComparisonRow {
  rowKey: string;
  incoming: ArchiveHistoryItem;
  status: DiffStatus;
  matchedItem?: ArchiveHistoryItem;
  matchedBy?: 'id' | 'exact' | 'keyword';
}

interface ArchiveComparisonModalProps {
  isOpen: boolean;
  payload: ArchiveComparisonPayload | null;
  currentHistory: ArchiveHistoryItem[];
  currentOutput: string;
  language: 'JP' | 'EN';
  onClose: () => void;
  onConfirmImport: (params: {
    selectedRows: ComparisonRow[];
    conflictStrategy: ConflictStrategy;
    restoreOutput: boolean;
  }) => void;
}

export function ArchiveComparisonModal({
  isOpen,
  payload,
  currentHistory,
  currentOutput,
  language,
  onClose,
  onConfirmImport,
}: ArchiveComparisonModalProps) {
  const isEn = language === 'EN';

  const rows = useMemo<ComparisonRow[]>(() => {
    if (!payload) return [];
    return payload.items.map((raw, idx) => {
      const incoming: ArchiveHistoryItem = {
        id: String(raw.id || `archive_${idx}_${Date.now()}`),
        keyword: String(raw.keyword || ''),
        timestamp: String(raw.timestamp || ''),
        result: String(raw.result || ''),
      };
      const rowKey = `${idx}__${incoming.id}`;
      const normKeyword = incoming.keyword.trim();
      const normResult = incoming.result.trim();

      let matchedItem: ArchiveHistoryItem | undefined;
      let matchedBy: 'id' | 'exact' | 'keyword' | undefined;

      if (raw.id) {
        const byId = currentHistory.find((h) => h.id === incoming.id);
        if (byId) {
          matchedItem = byId;
          matchedBy = 'id';
        }
      }

      if (!matchedItem) {
        const byExact = currentHistory.find(
          (h) => h.keyword.trim() === normKeyword && h.result.trim() === normResult
        );
        if (byExact) {
          matchedItem = byExact;
          matchedBy = 'exact';
        }
      }

      if (!matchedItem && normKeyword) {
        const byKeyword = currentHistory.find((h) => h.keyword.trim() === normKeyword);
        if (byKeyword) {
          matchedItem = byKeyword;
          matchedBy = 'keyword';
        }
      }

      let status: DiffStatus = 'NEW';
      if (matchedItem) {
        const sameKeyword = matchedItem.keyword.trim() === normKeyword;
        const sameResult = matchedItem.result.trim() === normResult;
        status = sameKeyword && sameResult ? 'SAME' : 'CONFLICT';
      }

      return { rowKey, incoming, status, matchedItem, matchedBy };
    });
  }, [payload, currentHistory]);

  const counts = useMemo(() => {
    let newCount = 0;
    let conflictCount = 0;
    let sameCount = 0;
    for (const r of rows) {
      if (r.status === 'NEW') newCount++;
      else if (r.status === 'CONFLICT') conflictCount++;
      else sameCount++;
    }
    return {
      total: rows.length,
      newCount,
      conflictCount,
      sameCount,
    };
  }, [rows]);

  const [activeTab, setActiveTab] = useState<FilterTab>('NEW');
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(new Set());
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedKeys, setExpandedKeys] = useState<Set<string>>(new Set());
  const [conflictStrategy, setConflictStrategy] = useState<ConflictStrategy>('KEEP_BOTH');
  const [restoreOutput, setRestoreOutput] = useState(false);

  // Initialize tab & selection whenever a new archive payload opens
  useEffect(() => {
    if (!isOpen || !payload) return;
    const defaultSelected = new Set<string>();
    for (const r of rows) {
      if (r.status === 'NEW' || r.status === 'CONFLICT') {
        defaultSelected.add(r.rowKey);
      }
    }
    setSelectedKeys(defaultSelected);
    setSearchQuery('');
    setExpandedKeys(new Set());
    setConflictStrategy('KEEP_BOTH');
    setRestoreOutput(Boolean(payload.archiveOutput && !currentOutput.trim()));

    if (counts.newCount > 0) {
      setActiveTab('NEW');
    } else if (counts.conflictCount > 0) {
      setActiveTab('CONFLICT');
    } else {
      setActiveTab('ALL');
    }
  }, [isOpen, payload]); // eslint-disable-line react-hooks/exhaustive-deps

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return rows.filter((r) => {
      if (activeTab !== 'ALL' && r.status !== activeTab) return false;
      if (!q) return true;
      return (
        r.incoming.keyword.toLowerCase().includes(q) ||
        r.incoming.result.toLowerCase().includes(q) ||
        r.incoming.timestamp.toLowerCase().includes(q)
      );
    });
  }, [rows, activeTab, searchQuery]);

  if (!isOpen || !payload) return null;

  const toggleRow = (rowKey: string) => {
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(rowKey)) next.delete(rowKey);
      else next.add(rowKey);
      return next;
    });
  };

  const toggleExpand = (rowKey: string) => {
    setExpandedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(rowKey)) next.delete(rowKey);
      else next.add(rowKey);
      return next;
    });
  };

  const selectDiffAll = () => {
    const next = new Set<string>();
    for (const r of rows) {
      if (r.status === 'NEW' || r.status === 'CONFLICT') {
        next.add(r.rowKey);
      }
    }
    setSelectedKeys(next);
  };

  const selectVisible = () => {
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      for (const r of filteredRows) {
        next.add(r.rowKey);
      }
      return next;
    });
  };

  const selectOnlyNew = () => {
    const next = new Set<string>();
    for (const r of rows) {
      if (r.status === 'NEW') next.add(r.rowKey);
    }
    setSelectedKeys(next);
  };

  const selectOnlyConflict = () => {
    const next = new Set<string>();
    for (const r of rows) {
      if (r.status === 'CONFLICT') next.add(r.rowKey);
    }
    setSelectedKeys(next);
  };

  const clearSelection = () => {
    setSelectedKeys(new Set());
  };

  const selectedRows = rows.filter((r) => selectedKeys.has(r.rowKey));
  const selectedCount = selectedRows.length;
  const hasOutputOption = Boolean(payload.archiveOutput && payload.archiveOutput.trim());
  const canImport = selectedCount > 0 || (hasOutputOption && restoreOutput);

  const handleConfirm = () => {
    if (!canImport) return;
    onConfirmImport({
      selectedRows,
      conflictStrategy,
      restoreOutput: hasOutputOption && restoreOutput,
    });
  };

  const getStatusLabel = (status: DiffStatus) => {
    if (status === 'NEW') return isEn ? 'NEW' : '新規';
    if (status === 'CONFLICT') return isEn ? 'MODIFIED' : '変更・競合';
    return isEn ? 'SAME' : '同一';
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-[1px] flex items-center justify-center p-3 sm:p-6 normal-case tracking-normal"
      onClick={onClose}
    >
      <div
        className="w-full max-w-5xl max-h-[88vh] flex flex-col border border-[var(--border-color-highlight)] bg-[var(--bg-color-card)] text-[var(--text-color-base)] shadow-2xl rounded-sm overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* HEADER */}
        <div className="px-4 py-3 border-b border-[var(--border-color)] bg-[var(--bg-color-panel)] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="px-2 py-0.5 text-[10px] font-mono font-bold border border-[var(--border-color-highlight)] bg-[var(--bg-color-base)] text-[var(--text-color-highlight)] rounded-sm tracking-wider uppercase shrink-0">
              IMPORT COMPARISON
            </span>
            <h2 className="text-xs sm:text-sm font-bold text-[var(--text-color-highlight)] truncate">
              {isEn ? 'Archive History Comparison Import' : 'アーカイブ履歴 比較インポート'}
            </h2>
            <span className="hidden md:inline-flex items-center gap-1 text-[10px] font-mono text-[var(--text-color-dim)] truncate border-l border-[var(--border-color)] pl-2.5">
              <FileText size={11} className="shrink-0" />
              <span className="truncate max-w-[220px]">{payload.fileName}</span>
            </span>
          </div>
          <button
            onClick={onClose}
            className="p-1 text-[var(--text-color-dim)] hover:text-[var(--text-color-highlight)] hover:bg-[var(--bg-color-card)] border border-transparent hover:border-[var(--border-color)] rounded-sm transition-colors cursor-pointer shrink-0"
            title={isEn ? 'Close' : '閉じる'}
          >
            <X size={16} />
          </button>
        </div>

        {/* SUMMARY BAR */}
        <div className="px-4 py-2.5 border-b border-[var(--border-color)] bg-[var(--bg-color-card)] flex flex-wrap items-center justify-between gap-2 text-[11px] shrink-0">
          <div className="flex flex-wrap items-center gap-3 font-mono">
            <span className="text-[var(--text-color-base)] font-bold">
              {isEn ? 'Target' : '取り込み対象'}: <span className="text-[var(--text-color-highlight)]">{counts.total}</span>
            </span>
            <span className="text-[var(--border-color-highlight)]">|</span>
            <span className="text-emerald-500 font-bold">
              + {isEn ? 'New' : '新規'}: {counts.newCount}
            </span>
            <span className="text-amber-500 font-bold">
              ! {isEn ? 'Modified' : '変更・競合'}: {counts.conflictCount}
            </span>
            <span className="text-[var(--text-color-dim)] font-bold">
              = {isEn ? 'Same' : '同一'}: {counts.sameCount}
            </span>
          </div>
          <div className="flex items-center gap-1.5 font-mono text-[11px] border border-[var(--border-color)] bg-[var(--bg-color-base)] px-2.5 py-1 rounded-sm">
            <span className="text-[var(--text-color-dim)]">{isEn ? 'Selected' : '選択中'}:</span>
            <span className="font-bold text-[var(--text-color-highlight)]">{selectedCount}</span>
            <span className="text-[var(--text-color-dim)]">/ {counts.total}</span>
          </div>
        </div>

        {/* FILTER TABS & ACTION TOOLBAR */}
        <div className="px-4 py-2.5 border-b border-[var(--border-color)] bg-[var(--bg-color-panel)] flex flex-col gap-2.5 shrink-0">
          <div className="flex flex-wrap items-center justify-between gap-2">
            {/* Tabs */}
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'NEW', label: isEn ? `New (${counts.newCount})` : `新規 (${counts.newCount})` },
                  { id: 'CONFLICT', label: isEn ? `Modified (${counts.conflictCount})` : `変更・競合 (${counts.conflictCount})` },
                  { id: 'SAME', label: isEn ? `Same (${counts.sameCount})` : `同一 (${counts.sameCount})` },
                  { id: 'ALL', label: isEn ? `All (${counts.total})` : `すべて (${counts.total})` },
                ] as { id: FilterTab; label: string }[]
              ).map((t) => (
                <button
                  key={t.id}
                  onClick={() => setActiveTab(t.id)}
                  className={`px-3 py-1 text-[11px] font-bold border rounded-sm transition-colors cursor-pointer ${
                    activeTab === t.id
                      ? 'bg-[var(--active-btn-bg,var(--border-color))] border-[var(--border-color-highlight)] text-[var(--active-text-color,var(--text-color-highlight))] shadow-sm'
                      : 'bg-[var(--bg-color-card)] border-[var(--border-color)] text-[var(--text-color-dim)] hover:text-[var(--text-color-highlight)] hover:border-[var(--border-color-highlight)]'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            {/* Conflict resolution toggle */}
            {counts.conflictCount > 0 && (
              <div className="flex items-center gap-1.5 text-[10px]">
                <span className="text-[var(--text-color-dim)] font-bold">
                  {isEn ? 'On conflict:' : '競合時:'}
                </span>
                <button
                  onClick={() => setConflictStrategy('KEEP_BOTH')}
                  className={`px-2 py-1 border rounded-sm font-bold transition-colors cursor-pointer ${
                    conflictStrategy === 'KEEP_BOTH'
                      ? 'bg-[var(--active-btn-subtle-bg,var(--active-btn-bg))] border-[var(--border-color-highlight)] text-[var(--active-text-color,var(--text-color-highlight))]'
                      : 'bg-[var(--bg-color-card)] border-[var(--border-color)] text-[var(--text-color-dim)] hover:text-[var(--text-color-highlight)]'
                  }`}
                >
                  {isEn ? 'Keep Both' : '別履歴として追加'}
                </button>
                <button
                  onClick={() => setConflictStrategy('OVERWRITE')}
                  className={`px-2 py-1 border rounded-sm font-bold transition-colors cursor-pointer ${
                    conflictStrategy === 'OVERWRITE'
                      ? 'bg-[var(--active-btn-subtle-bg,var(--active-btn-bg))] border-[var(--border-color-highlight)] text-[var(--active-text-color,var(--text-color-highlight))]'
                      : 'bg-[var(--bg-color-card)] border-[var(--border-color)] text-[var(--text-color-dim)] hover:text-[var(--text-color-highlight)]'
                  }`}
                >
                  {isEn ? 'Overwrite Local' : '現在の履歴を上書き'}
                </button>
              </div>
            )}
          </div>

          {/* Selection Actions + Search */}
          <div className="flex flex-wrap items-center justify-end gap-1.5">
            <button
              onClick={selectDiffAll}
              className="px-2.5 py-1 text-[10px] font-bold border border-[var(--border-color-highlight)] bg-[var(--active-btn-bg,var(--border-color))] text-[var(--active-text-color,var(--text-color-highlight))] rounded-sm hover:brightness-110 transition-all cursor-pointer"
            >
              {isEn ? 'Select Diff (New+Mod)' : '差分全選択 (新規+変更)'}
            </button>
            <button
              onClick={selectVisible}
              className="px-2.5 py-1 text-[10px] font-bold border border-[var(--border-color)] bg-[var(--bg-color-card)] text-[var(--text-color-base)] hover:border-[var(--border-color-highlight)] hover:text-[var(--text-color-highlight)] rounded-sm transition-colors cursor-pointer"
            >
              {isEn ? 'Select Visible' : '表示中を選択'}
            </button>
            <button
              onClick={selectOnlyNew}
              className="px-2.5 py-1 text-[10px] font-bold border border-emerald-700/60 bg-[var(--bg-color-card)] text-emerald-500 hover:bg-emerald-500/10 rounded-sm transition-colors cursor-pointer"
            >
              {isEn ? 'New Only' : '新規のみ'}
            </button>
            <button
              onClick={selectOnlyConflict}
              className="px-2.5 py-1 text-[10px] font-bold border border-amber-700/60 bg-[var(--bg-color-card)] text-amber-500 hover:bg-amber-500/10 rounded-sm transition-colors cursor-pointer"
            >
              {isEn ? 'Modified Only' : '変更のみ'}
            </button>
            <button
              onClick={clearSelection}
              className="px-2.5 py-1 text-[10px] font-bold border border-[var(--border-color)] bg-[var(--bg-color-card)] text-[var(--text-color-dim)] hover:text-[var(--text-color-highlight)] hover:border-[var(--border-color-highlight)] rounded-sm transition-colors cursor-pointer"
            >
              {isEn ? 'Clear' : '全解除'}
            </button>
            <div className="flex items-center gap-1.5 bg-[var(--bg-color-base)] border border-[var(--border-color)] focus-within:border-[var(--border-color-highlight)] rounded-sm px-2 py-1 min-w-[180px] flex-1 sm:flex-initial">
              <Search size={12} className="text-[var(--text-color-dim)] shrink-0" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={isEn ? 'Search items...' : '項目を検索...'}
                className="bg-transparent outline-none w-full text-[11px] text-[var(--text-color-highlight)] placeholder:text-[var(--text-color-dim)]"
              />
            </div>
          </div>
        </div>

        {/* ITEM LIST */}
        <div className="flex-1 overflow-y-auto p-3 sm:p-4 bg-[var(--bg-color-base)] min-h-[240px]">
          {filteredRows.length === 0 ? (
            <div className="h-full min-h-[200px] flex items-center justify-center text-[var(--text-color-dim)] text-xs font-bold">
              {isEn ? 'No matching items' : '該当する項目がありません'}
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              {filteredRows.map((row) => {
                const isSelected = selectedKeys.has(row.rowKey);
                const isExpanded = expandedKeys.has(row.rowKey);
                const previewSnippet = row.incoming.result.replace(/\s+/g, ' ').trim().slice(0, 140);

                return (
                  <div
                    key={row.rowKey}
                    className={`border rounded-sm transition-colors ${
                      isSelected
                        ? 'border-[var(--border-color-highlight)] bg-[var(--bg-color-card)]'
                        : 'border-[var(--border-color)] bg-[var(--bg-color-panel)] opacity-85 hover:opacity-100'
                    }`}
                  >
                    <div className="p-2.5 sm:p-3 flex items-start gap-2.5">
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={() => toggleRow(row.rowKey)}
                        className="mt-1 w-3.5 h-3.5 accent-[var(--accent-color)] cursor-pointer shrink-0"
                      />

                      <div
                        className="flex-1 min-w-0 cursor-pointer"
                        onClick={() => toggleRow(row.rowKey)}
                      >
                        <div className="flex flex-wrap items-center gap-2 mb-1">
                          <span
                            className={`px-1.5 py-0.5 text-[9px] font-mono font-bold border rounded-sm shrink-0 ${
                              row.status === 'NEW'
                                ? 'border-emerald-600/60 text-emerald-500 bg-emerald-500/10'
                                : row.status === 'CONFLICT'
                                ? 'border-amber-600/60 text-amber-500 bg-amber-500/10'
                                : 'border-[var(--border-color)] text-[var(--text-color-dim)] bg-[var(--bg-color-base)]'
                            }`}
                          >
                            {getStatusLabel(row.status)}
                          </span>

                          <span className="font-bold text-xs text-[var(--text-color-highlight)] truncate">
                            {row.incoming.keyword || (isEn ? '(Untitled)' : '(無題)')}
                          </span>

                          <span className="text-[10px] font-mono text-[var(--text-color-dim)] shrink-0">
                            {row.incoming.timestamp || '-'}
                          </span>

                          <span className="text-[10px] font-mono text-[var(--text-color-dim)] shrink-0">
                            ({row.incoming.result.length.toLocaleString()} {isEn ? 'chars' : '文字'})
                          </span>

                          {row.status === 'CONFLICT' && row.matchedBy && (
                            <span className="text-[9px] font-mono text-amber-500/90 border border-amber-700/40 px-1.5 py-0.5 rounded-sm">
                              {row.matchedBy === 'id'
                                ? isEn
                                  ? 'Same ID / Content Differs'
                                  : 'ID一致・内容差異'
                                : isEn
                                ? 'Same Keyword / Content Differs'
                                : 'キーワード一致・内容差異'}
                            </span>
                          )}
                        </div>

                        <div className="text-[11px] text-[var(--text-color-dim)] truncate font-mono">
                          {previewSnippet || (isEn ? '(Empty result)' : '(本文なし)')}
                        </div>
                      </div>

                      <button
                        onClick={() => toggleExpand(row.rowKey)}
                        className="px-2 py-1 text-[10px] font-bold border border-[var(--border-color)] bg-[var(--bg-color-base)] text-[var(--text-color-base)] hover:border-[var(--border-color-highlight)] hover:text-[var(--text-color-highlight)] rounded-sm flex items-center gap-1 shrink-0 cursor-pointer"
                      >
                        {isExpanded ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                        <span>
                          {row.status === 'CONFLICT'
                            ? isEn
                              ? 'Compare'
                              : '比較'
                            : isEn
                            ? 'Preview'
                            : '内容'}
                        </span>
                      </button>
                    </div>

                    {isExpanded && (
                      <div className="px-3 pb-3 pt-2 border-t border-[var(--border-color)] bg-[var(--bg-color-base)]">
                        {row.status === 'CONFLICT' && row.matchedItem ? (
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                            <div className="border border-[var(--border-color)] bg-[var(--bg-color-panel)] rounded-sm p-2">
                              <div className="flex items-center justify-between text-[10px] font-mono font-bold text-amber-500 mb-1.5 pb-1 border-b border-[var(--border-color)]">
                                <span>{isEn ? 'ARCHIVE (INCOMING)' : 'アーカイブ側 (取り込み対象)'}</span>
                                <span>
                                  {row.incoming.timestamp} / {row.incoming.result.length.toLocaleString()}c
                                </span>
                              </div>
                              <pre className="text-[11px] text-[var(--text-color-base)] whitespace-pre-wrap break-words max-h-48 overflow-y-auto font-mono leading-relaxed">
                                {row.incoming.result}
                              </pre>
                            </div>
                            <div className="border border-[var(--border-color)] bg-[var(--bg-color-panel)] rounded-sm p-2">
                              <div className="flex items-center justify-between text-[10px] font-mono font-bold text-[var(--text-color-highlight)] mb-1.5 pb-1 border-b border-[var(--border-color)]">
                                <span>{isEn ? 'CURRENT (LOCAL)' : '現在の履歴 (ここにあるデータ)'}</span>
                                <span>
                                  {row.matchedItem.timestamp} / {row.matchedItem.result.length.toLocaleString()}c
                                </span>
                              </div>
                              <pre className="text-[11px] text-[var(--text-color-base)] whitespace-pre-wrap break-words max-h-48 overflow-y-auto font-mono leading-relaxed">
                                {row.matchedItem.result}
                              </pre>
                            </div>
                          </div>
                        ) : (
                          <div className="border border-[var(--border-color)] bg-[var(--bg-color-panel)] rounded-sm p-2">
                            <div className="text-[10px] font-mono font-bold text-[var(--text-color-dim)] mb-1 pb-1 border-b border-[var(--border-color)]">
                              {isEn ? 'CONTENT PREVIEW' : 'アーカイブ内容プレビュー'}
                            </div>
                            <pre className="text-[11px] text-[var(--text-color-base)] whitespace-pre-wrap break-words max-h-48 overflow-y-auto font-mono leading-relaxed">
                              {row.incoming.result}
                            </pre>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* FOOTER */}
        <div className="px-4 py-3 border-t border-[var(--border-color)] bg-[var(--bg-color-panel)] flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex flex-wrap items-center gap-4 text-xs">
            <span className="font-mono text-[var(--text-color-base)]">
              {isEn ? 'To import:' : '取り込み予定:'}{' '}
              <strong className="text-[var(--text-color-highlight)]">{selectedCount}</strong>{' '}
              {isEn ? 'items' : '件'}
            </span>
            {hasOutputOption && (
              <label className="flex items-center gap-1.5 text-[11px] text-[var(--text-color-dim)] hover:text-[var(--text-color-highlight)] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={restoreOutput}
                  onChange={(e) => setRestoreOutput(e.target.checked)}
                  className="w-3.5 h-3.5 accent-[var(--accent-color)] cursor-pointer"
                />
                <span>
                  {isEn ? 'Also load archive main output' : 'アーカイブ保存時の本文も表示欄に読み込む'}
                </span>
              </label>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={onClose}
              className="px-4 py-1.5 text-xs font-bold border border-[var(--border-color)] bg-[var(--bg-color-card)] text-[var(--text-color-base)] hover:border-[var(--border-color-highlight)] hover:text-[var(--text-color-highlight)] rounded-sm transition-colors cursor-pointer"
            >
              {isEn ? 'Cancel' : 'キャンセル'}
            </button>
            <button
              onClick={handleConfirm}
              disabled={!canImport}
              className="px-4 py-1.5 text-xs font-bold border border-[var(--border-color-highlight)] bg-[var(--active-btn-bg,var(--border-color))] text-[var(--active-text-color,var(--text-color-highlight))] hover:brightness-110 disabled:opacity-40 disabled:cursor-not-allowed rounded-sm transition-all flex items-center gap-1.5 cursor-pointer shadow-sm"
            >
              <Check size={13} />
              <span>
                {isEn
                  ? `Import Selected (${selectedCount})`
                  : `選択した ${selectedCount} 件をインポート`}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
