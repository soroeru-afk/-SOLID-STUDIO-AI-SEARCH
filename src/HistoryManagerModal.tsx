import {
  ArrowDown,
  ArrowUp,
  Check,
  ChevronsDown,
  ChevronsUp,
  ExternalLink,
  GripVertical,
  Search,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type { ArchiveHistoryItem } from './ArchiveComparisonModal';

export type HistoryMoveDirection = 'TOP' | 'UP' | 'DOWN' | 'BOTTOM';

interface HistoryManagerModalProps {
  isOpen: boolean;
  history: ArchiveHistoryItem[];
  language: 'JP' | 'EN';
  onClose: () => void;
  onUpdateHistory: (next: ArchiveHistoryItem[]) => void;
  onMoveSelected: (selectedIds: Set<string>, direction: HistoryMoveDirection) => void;
  onDeleteSelected: (selectedIds: Set<string>) => void;
  onLoadToBuffer: (item: ArchiveHistoryItem) => void;
}

export function HistoryManagerModal({
  isOpen,
  history,
  language,
  onClose,
  onUpdateHistory,
  onMoveSelected,
  onDeleteSelected,
  onLoadToBuffer,
}: HistoryManagerModalProps) {
  const isEn = language === 'EN';

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [lastClickedId, setLastClickedId] = useState<string | null>(null);
  const [focusedId, setFocusedId] = useState<string | null>(null);

  // Edit state for focused item
  const [editKeyword, setEditKeyword] = useState('');
  const [editTimestamp, setEditTimestamp] = useState('');
  const [editResult, setEditResult] = useState('');
  const [saveNotice, setSaveNotice] = useState(false);

  // Undo snapshot for batch/single deletion inside manager
  const [undoSnapshot, setUndoSnapshot] = useState<ArchiveHistoryItem[] | null>(null);

  // Drag reorder state inside manager list (active when not filtered)
  const [dragReadyId, setDragReadyId] = useState<string | null>(null);
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<{ id: string; pos: 'before' | 'after' } | null>(null);

  const filteredHistory = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return history;
    return history.filter(
      (item) =>
        item.keyword.toLowerCase().includes(q) ||
        item.result.toLowerCase().includes(q) ||
        item.timestamp.toLowerCase().includes(q)
    );
  }, [history, searchQuery]);

  // Reset state when modal opens
  useEffect(() => {
    if (!isOpen) return;
    setSearchQuery('');
    setSelectedIds(new Set());
    setLastClickedId(null);
    setUndoSnapshot(null);
    setSaveNotice(false);
    setFocusedId(history[0]?.id ?? null);
  }, [isOpen]); // eslint-disable-line react-hooks/exhaustive-deps

  // Keep focusedId valid if items are deleted
  useEffect(() => {
    if (!isOpen) return;
    if (focusedId && history.some((h) => h.id === focusedId)) return;
    setFocusedId(history[0]?.id ?? null);
  }, [isOpen, history, focusedId]);

  const focusedItem = useMemo(
    () => history.find((h) => h.id === focusedId) || null,
    [history, focusedId]
  );

  // Sync editor inputs when focusedItem changes
  useEffect(() => {
    if (!focusedItem) {
      setEditKeyword('');
      setEditTimestamp('');
      setEditResult('');
      return;
    }
    setEditKeyword(focusedItem.keyword);
    setEditTimestamp(focusedItem.timestamp);
    setEditResult(focusedItem.result);
    setSaveNotice(false);
  }, [focusedItem]);

  useEffect(() => {
    if (!dragReadyId || draggedId) return;
    const clear = () => setDragReadyId(null);
    window.addEventListener('pointerup', clear);
    window.addEventListener('mouseup', clear);
    return () => {
      window.removeEventListener('pointerup', clear);
      window.removeEventListener('mouseup', clear);
    };
  }, [dragReadyId, draggedId]);

  if (!isOpen) return null;

  const isFiltered = searchQuery.trim().length > 0;
  const selectedCount = Array.from(selectedIds).filter((id) => history.some((h) => h.id === id)).length;
  const hasUnsavedEdit =
    focusedItem !== null &&
    (editKeyword !== focusedItem.keyword ||
      editTimestamp !== focusedItem.timestamp ||
      editResult !== focusedItem.result);

  const toggleSelect = (id: string, shiftKey = false) => {
    if (shiftKey && lastClickedId) {
      const startIdx = filteredHistory.findIndex((h) => h.id === lastClickedId);
      const endIdx = filteredHistory.findIndex((h) => h.id === id);
      if (startIdx !== -1 && endIdx !== -1) {
        const [from, to] = startIdx < endIdx ? [startIdx, endIdx] : [endIdx, startIdx];
        setSelectedIds((prev) => {
          const next = new Set(prev);
          for (let i = from; i <= to; i++) {
            next.add(filteredHistory[i].id);
          }
          return next;
        });
        setLastClickedId(id);
        return;
      }
    }

    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
    setLastClickedId(id);
  };

  const selectAllVisible = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      for (const item of filteredHistory) next.add(item.id);
      return next;
    });
  };

  const clearSelection = () => {
    setSelectedIds(new Set());
    setLastClickedId(null);
  };

  const handleBatchDelete = () => {
    if (selectedCount === 0) return;
    setUndoSnapshot(history);
    onDeleteSelected(selectedIds);
    setSelectedIds(new Set());
  };

  const handleSingleDelete = (id: string) => {
    setUndoSnapshot(history);
    const single = new Set([id]);
    onDeleteSelected(single);
    setSelectedIds((prev) => {
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
  };

  const handleUndoDelete = () => {
    if (!undoSnapshot) return;
    onUpdateHistory(undoSnapshot);
    setUndoSnapshot(null);
  };

  const handleSaveFocusedEdit = () => {
    if (!focusedItem) return;
    const next = history.map((item) =>
      item.id === focusedItem.id
        ? {
            ...item,
            keyword: editKeyword.trim() || item.keyword,
            timestamp: editTimestamp.trim() || item.timestamp,
            result: editResult,
          }
        : item
    );
    onUpdateHistory(next);
    setSaveNotice(true);
    setTimeout(() => setSaveNotice(false), 1800);
  };

  const handleDropItem = (sourceId: string, targetId: string, pos: 'before' | 'after') => {
    if (sourceId === targetId) return;
    const sourceItem = history.find((h) => h.id === sourceId);
    if (!sourceItem) return;
    const withoutSource = history.filter((h) => h.id !== sourceId);
    const targetIdx = withoutSource.findIndex((h) => h.id === targetId);
    if (targetIdx === -1) return;
    const insertIdx = pos === 'before' ? targetIdx : targetIdx + 1;
    withoutSource.splice(insertIdx, 0, sourceItem);
    onUpdateHistory(withoutSource);
    setDraggedId(null);
    setDragReadyId(null);
    setDropTarget(null);
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-[1px] flex items-center justify-center p-3 sm:p-6 normal-case tracking-normal"
      onClick={onClose}
    >
      <div
        className="w-full max-w-6xl h-[88vh] flex flex-col border border-[var(--border-color-highlight)] bg-[var(--bg-color-card)] text-[var(--text-color-base)] shadow-2xl rounded-sm overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* HEADER */}
        <div className="px-4 py-3 border-b border-[var(--border-color)] bg-[var(--bg-color-panel)] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="px-2 py-0.5 text-[10px] font-mono font-bold border border-[var(--border-color-highlight)] bg-[var(--bg-color-base)] text-[var(--text-color-highlight)] rounded-sm tracking-wider uppercase shrink-0">
              HISTORY MANAGER
            </span>
            <h2 className="text-xs sm:text-sm font-bold text-[var(--text-color-highlight)] truncate">
              {isEn ? 'History Management & Editor' : '履歴管理・編集コンソール'}
            </h2>
            <span className="text-[11px] font-mono text-[var(--text-color-dim)] border-l border-[var(--border-color)] pl-2.5 shrink-0">
              {isEn ? `Total: ${history.length}` : `全 ${history.length} 件`}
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

        {/* TOOLBAR */}
        <div className="px-4 py-2.5 border-b border-[var(--border-color)] bg-[var(--bg-color-panel)] flex flex-wrap items-center justify-between gap-2 shrink-0">
          {/* Left: Search + Selection helpers */}
          <div className="flex flex-wrap items-center gap-1.5">
            <div className="flex items-center gap-1.5 bg-[var(--bg-color-base)] border border-[var(--border-color)] focus-within:border-[var(--border-color-highlight)] rounded-sm px-2.5 py-1 min-w-[200px]">
              <Search size={12} className="text-[var(--text-color-dim)] shrink-0" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={isEn ? 'Search keyword or content...' : 'タイトル・本文を検索...'}
                className="bg-transparent outline-none w-full text-[11px] text-[var(--text-color-highlight)] placeholder:text-[var(--text-color-dim)]"
              />
              {searchQuery && (
                <button
                  onClick={() => setSearchQuery('')}
                  className="text-[var(--text-color-dim)] hover:text-[var(--text-color-highlight)] cursor-pointer"
                >
                  <X size={11} />
                </button>
              )}
            </div>

            <button
              onClick={selectAllVisible}
              disabled={filteredHistory.length === 0}
              className="px-2.5 py-1 text-[10px] font-bold border border-[var(--border-color)] bg-[var(--bg-color-card)] text-[var(--text-color-base)] hover:border-[var(--border-color-highlight)] hover:text-[var(--text-color-highlight)] disabled:opacity-40 rounded-sm transition-colors cursor-pointer"
            >
              {isEn ? 'Select Visible' : '表示中を全選択'}
            </button>
            <button
              onClick={clearSelection}
              disabled={selectedCount === 0}
              className="px-2.5 py-1 text-[10px] font-bold border border-[var(--border-color)] bg-[var(--bg-color-card)] text-[var(--text-color-dim)] hover:border-[var(--border-color-highlight)] hover:text-[var(--text-color-highlight)] disabled:opacity-40 rounded-sm transition-colors cursor-pointer"
            >
              {isEn ? 'Clear' : '選択解除'}
            </button>
            <span className="text-[11px] font-mono text-[var(--text-color-dim)] px-1.5">
              {isEn ? 'Selected:' : '選択中:'}{' '}
              <strong className="text-[var(--text-color-highlight)]">{selectedCount}</strong>
            </span>
          </div>

          {/* Right: Batch Move + Delete */}
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              onClick={() => onMoveSelected(selectedIds, 'TOP')}
              disabled={selectedCount === 0}
              title={isEn ? 'Move selected to top' : '選択項目を一番上へ移動'}
              className="px-2 py-1 text-[10px] font-bold border border-[var(--border-color)] bg-[var(--bg-color-card)] text-[var(--text-color-base)] hover:border-[var(--border-color-highlight)] hover:text-[var(--text-color-highlight)] disabled:opacity-35 rounded-sm flex items-center gap-1 cursor-pointer"
            >
              <ChevronsUp size={12} />
              <span>{isEn ? 'Top' : '一番上'}</span>
            </button>
            <button
              onClick={() => onMoveSelected(selectedIds, 'UP')}
              disabled={selectedCount === 0}
              title={isEn ? 'Move selected up' : '選択項目を1つ上へ移動'}
              className="px-2 py-1 text-[10px] font-bold border border-[var(--border-color)] bg-[var(--bg-color-card)] text-[var(--text-color-base)] hover:border-[var(--border-color-highlight)] hover:text-[var(--text-color-highlight)] disabled:opacity-35 rounded-sm flex items-center gap-1 cursor-pointer"
            >
              <ArrowUp size={12} />
              <span>{isEn ? 'Up' : '上へ'}</span>
            </button>
            <button
              onClick={() => onMoveSelected(selectedIds, 'DOWN')}
              disabled={selectedCount === 0}
              title={isEn ? 'Move selected down' : '選択項目を1つ下へ移動'}
              className="px-2 py-1 text-[10px] font-bold border border-[var(--border-color)] bg-[var(--bg-color-card)] text-[var(--text-color-base)] hover:border-[var(--border-color-highlight)] hover:text-[var(--text-color-highlight)] disabled:opacity-35 rounded-sm flex items-center gap-1 cursor-pointer"
            >
              <ArrowDown size={12} />
              <span>{isEn ? 'Down' : '下へ'}</span>
            </button>
            <button
              onClick={() => onMoveSelected(selectedIds, 'BOTTOM')}
              disabled={selectedCount === 0}
              title={isEn ? 'Move selected to bottom' : '選択項目を一番下へ移動'}
              className="px-2 py-1 text-[10px] font-bold border border-[var(--border-color)] bg-[var(--bg-color-card)] text-[var(--text-color-base)] hover:border-[var(--border-color-highlight)] hover:text-[var(--text-color-highlight)] disabled:opacity-35 rounded-sm flex items-center gap-1 cursor-pointer"
            >
              <ChevronsDown size={12} />
              <span>{isEn ? 'Bottom' : '一番下'}</span>
            </button>

            <div className="w-px h-4 bg-[var(--border-color)] mx-0.5" />

            <button
              onClick={handleBatchDelete}
              disabled={selectedCount === 0}
              className="px-2.5 py-1 text-[10px] font-bold border border-red-700/60 bg-[var(--bg-color-card)] text-red-400 hover:bg-red-500/15 disabled:opacity-35 rounded-sm flex items-center gap-1 cursor-pointer"
            >
              <Trash2 size={12} />
              <span>{isEn ? `Delete (${selectedCount})` : `選択削除 (${selectedCount})`}</span>
            </button>
          </div>
        </div>

        {/* BODY: 2-PANE SPLIT (LIST + EDITOR) */}
        <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 bg-[var(--bg-color-base)]">
          {/* LEFT PANE: HISTORY LIST */}
          <div className="lg:col-span-6 border-b lg:border-b-0 lg:border-r border-[var(--border-color)] flex flex-col min-h-0">
            <div className="px-3 py-1.5 border-b border-[var(--border-color)] bg-[var(--bg-color-panel)] text-[10px] font-mono text-[var(--text-color-dim)] flex items-center justify-between shrink-0">
              <span>
                {isEn
                  ? 'Shift+Click for range select · Drag grip to reorder'
                  : 'Shift+クリックで範囲選択 · グリップで並べ替え'}
              </span>
              {isFiltered && (
                <span>
                  {filteredHistory.length} / {history.length}
                </span>
              )}
            </div>
            <div className="flex-1 min-h-0 overflow-y-auto p-2.5 flex flex-col gap-1.5">
              {filteredHistory.length === 0 ? (
                <div className="h-full min-h-[180px] flex items-center justify-center text-xs text-[var(--text-color-dim)] font-bold">
                  {isEn ? 'No matching history items' : '該当する履歴がありません'}
                </div>
              ) : (
                filteredHistory.map((item, idx) => {
                  const isChecked = selectedIds.has(item.id);
                  const isFocused = focusedId === item.id;
                  const isDragging = draggedId === item.id;
                  const showBefore = dropTarget?.id === item.id && dropTarget.pos === 'before';
                  const showAfter = dropTarget?.id === item.id && dropTarget.pos === 'after';

                  return (
                    <div
                      key={item.id}
                      draggable={!isFiltered && dragReadyId === item.id}
                      onDragStart={(e) => {
                        if (isFiltered || dragReadyId !== item.id) {
                          e.preventDefault();
                          return;
                        }
                        e.dataTransfer.effectAllowed = 'move';
                        e.dataTransfer.setData('text/plain', item.id);
                        setDraggedId(item.id);
                      }}
                      onDragOver={(e) => {
                        if (isFiltered || !draggedId || draggedId === item.id) return;
                        e.preventDefault();
                        const rect = e.currentTarget.getBoundingClientRect();
                        const pos: 'before' | 'after' = e.clientY < rect.top + rect.height / 2 ? 'before' : 'after';
                        setDropTarget({ id: item.id, pos });
                      }}
                      onDrop={(e) => {
                        if (isFiltered || !draggedId) return;
                        e.preventDefault();
                        const rect = e.currentTarget.getBoundingClientRect();
                        const pos: 'before' | 'after' = e.clientY < rect.top + rect.height / 2 ? 'before' : 'after';
                        handleDropItem(draggedId, item.id, pos);
                      }}
                      onDragEnd={() => {
                        setDraggedId(null);
                        setDragReadyId(null);
                        setDropTarget(null);
                      }}
                      onClick={() => setFocusedId(item.id)}
                      className={`relative border rounded-sm p-2 flex items-center gap-2 transition-colors cursor-pointer group ${
                        isFocused
                          ? 'border-[var(--border-color-highlight)] bg-[var(--bg-color-card)] shadow-sm'
                          : isChecked
                          ? 'border-[var(--border-color-highlight)]/70 bg-[var(--bg-color-panel)]'
                          : 'border-[var(--border-color)] bg-[var(--bg-color-panel)]/70 hover:bg-[var(--bg-color-card)]'
                      } ${isDragging ? 'opacity-40 border-dashed' : ''}`}
                    >
                      {showBefore && (
                        <div className="absolute -top-[4px] left-0 right-0 h-[2px] bg-[var(--accent-color)] pointer-events-none z-20" />
                      )}
                      {showAfter && (
                        <div className="absolute -bottom-[4px] left-0 right-0 h-[2px] bg-[var(--accent-color)] pointer-events-none z-20" />
                      )}

                      {!isFiltered && (
                        <span
                          onMouseDown={(e) => {
                            e.stopPropagation();
                            setDragReadyId(item.id);
                          }}
                          onPointerDown={(e) => {
                            e.stopPropagation();
                            setDragReadyId(item.id);
                          }}
                          onClick={(e) => e.stopPropagation()}
                          title={isEn ? 'Drag to reorder' : 'ドラッグして順序変更'}
                          className="text-[var(--text-color-dim)] hover:text-[var(--text-color-highlight)] cursor-grab active:cursor-grabbing shrink-0"
                        >
                          <GripVertical size={13} />
                        </span>
                      )}

                      <input
                        type="checkbox"
                        checked={isChecked}
                        onChange={() => {}}
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleSelect(item.id, e.shiftKey);
                        }}
                        className="w-3.5 h-3.5 accent-[var(--accent-color)] cursor-pointer shrink-0"
                      />

                      <span className="text-[10px] font-mono text-[var(--text-color-dim)] w-6 text-right shrink-0">
                        {idx + 1}.
                      </span>

                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-[10px] font-mono text-[var(--accent-color)] shrink-0">
                            {item.timestamp}
                          </span>
                          <span className="text-xs font-bold text-[var(--text-color-highlight)] truncate">
                            {item.keyword || (isEn ? '(Untitled)' : '(無題)')}
                          </span>
                        </div>
                        <div className="text-[10px] font-mono text-[var(--text-color-dim)] truncate mt-0.5">
                          {item.result.replace(/\s+/g, ' ').trim().slice(0, 90)}
                        </div>
                      </div>

                      <div className="flex items-center gap-1 opacity-70 group-hover:opacity-100 shrink-0">
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            onLoadToBuffer(item);
                            onClose();
                          }}
                          title={isEn ? 'Open in main view' : 'メイン画面に読み込む'}
                          className="p-1 text-[var(--text-color-dim)] hover:text-[var(--text-color-highlight)] border border-transparent hover:border-[var(--border-color)] rounded-sm cursor-pointer"
                        >
                          <ExternalLink size={12} />
                        </button>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            handleSingleDelete(item.id);
                          }}
                          title={isEn ? 'Delete' : '削除'}
                          className="p-1 text-[var(--text-color-dim)] hover:text-red-400 border border-transparent hover:border-red-700/50 rounded-sm cursor-pointer"
                        >
                          <X size={12} />
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* RIGHT PANE: PREVIEW & EDIT */}
          <div className="lg:col-span-6 flex flex-col min-h-0 bg-[var(--bg-color-card)] p-3 sm:p-4">
            {!focusedItem ? (
              <div className="flex-1 flex items-center justify-center text-xs text-[var(--text-color-dim)]">
                {isEn ? 'Select a history item to inspect or edit' : '左のリストから履歴を選択すると内容の確認・編集ができます'}
              </div>
            ) : (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2 mb-3 pb-2 border-b border-[var(--border-color)] shrink-0">
                  <div className="text-[11px] font-bold text-[var(--text-color-dim)]">
                    {isEn ? 'ITEM EDITOR' : '選択項目の編集・プレビュー'}
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => {
                        onLoadToBuffer(focusedItem);
                        onClose();
                      }}
                      className="px-2.5 py-1 text-[10px] font-bold border border-[var(--border-color)] bg-[var(--bg-color-base)] text-[var(--text-color-base)] hover:border-[var(--border-color-highlight)] hover:text-[var(--text-color-highlight)] rounded-sm flex items-center gap-1 cursor-pointer"
                    >
                      <ExternalLink size={11} />
                      <span>{isEn ? 'Open in Main View' : '検索画面へ読み込む'}</span>
                    </button>
                    <button
                      onClick={handleSaveFocusedEdit}
                      disabled={!hasUnsavedEdit && !saveNotice}
                      className="px-3 py-1 text-[10px] font-bold border border-[var(--border-color-highlight)] bg-[var(--active-btn-bg,var(--border-color))] text-[var(--active-text-color,var(--text-color-highlight))] hover:brightness-110 disabled:opacity-40 rounded-sm flex items-center gap-1 cursor-pointer"
                    >
                      <Check size={11} />
                      <span>
                        {saveNotice
                          ? isEn
                            ? 'SAVED!'
                            : '保存しました'
                          : isEn
                          ? 'Save Changes'
                          : '変更を保存'}
                      </span>
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 mb-2.5 shrink-0">
                  <div className="sm:col-span-2">
                    <label className="block text-[10px] font-bold text-[var(--text-color-dim)] mb-1">
                      {isEn ? 'KEYWORD / TITLE' : 'タイトル / 検索キーワード'}
                    </label>
                    <input
                      type="text"
                      value={editKeyword}
                      onChange={(e) => setEditKeyword(e.target.value)}
                      className="w-full bg-[var(--bg-color-base)] border border-[var(--border-color)] focus:border-[var(--border-color-highlight)] rounded-sm px-2.5 py-1.5 text-xs font-bold text-[var(--text-color-highlight)] outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-[var(--text-color-dim)] mb-1">
                      {isEn ? 'TIMESTAMP' : 'タイムスタンプ'}
                    </label>
                    <input
                      type="text"
                      value={editTimestamp}
                      onChange={(e) => setEditTimestamp(e.target.value)}
                      className="w-full bg-[var(--bg-color-base)] border border-[var(--border-color)] focus:border-[var(--border-color-highlight)] rounded-sm px-2.5 py-1.5 text-xs font-mono text-[var(--text-color-base)] outline-none"
                    />
                  </div>
                </div>

                <div className="flex-1 min-h-0 flex flex-col">
                  <div className="flex items-center justify-between text-[10px] font-bold text-[var(--text-color-dim)] mb-1 shrink-0">
                    <span>{isEn ? 'CONTENT' : '本文内容'}</span>
                    <span className="font-mono">
                      {editResult.length.toLocaleString()} {isEn ? 'chars' : '文字'}
                    </span>
                  </div>
                  <textarea
                    value={editResult}
                    onChange={(e) => setEditResult(e.target.value)}
                    className="flex-1 min-h-0 w-full bg-[var(--bg-color-base)] border border-[var(--border-color)] focus:border-[var(--border-color-highlight)] rounded-sm p-3 text-xs font-mono text-[var(--text-color-highlight)] outline-none resize-none leading-relaxed"
                  />
                </div>
              </>
            )}
          </div>
        </div>

        {/* FOOTER */}
        <div className="px-4 py-2.5 border-t border-[var(--border-color)] bg-[var(--bg-color-panel)] flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-3 text-xs">
            {undoSnapshot && (
              <button
                onClick={handleUndoDelete}
                className="px-2.5 py-1 text-[11px] font-bold border border-[var(--border-color-highlight)] bg-[var(--bg-color-card)] text-[var(--text-color-highlight)] hover:bg-[var(--border-color)] rounded-sm flex items-center gap-1.5 cursor-pointer"
              >
                <Undo2 size={12} />
                <span>{isEn ? 'Undo Last Delete' : '直前の削除を元に戻す'}</span>
              </button>
            )}
            {hasUnsavedEdit && (
              <span className="text-[11px] text-amber-400 font-bold">
                {isEn ? 'Unsaved changes in editor' : '※編集中の内容が未保存です'}
              </span>
            )}
          </div>

          <button
            onClick={onClose}
            className="px-4 py-1.5 text-xs font-bold border border-[var(--border-color)] bg-[var(--bg-color-card)] text-[var(--text-color-base)] hover:border-[var(--border-color-highlight)] hover:text-[var(--text-color-highlight)] rounded-sm transition-colors cursor-pointer"
          >
            {isEn ? 'Close' : '閉じる'}
          </button>
        </div>
      </div>
    </div>
  );
}
