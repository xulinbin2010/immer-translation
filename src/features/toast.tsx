import React from 'react';
import { Eye } from 'lucide-react';

export const UndoToastApp: React.FC<{
  message: string | null;
  hasUndo: boolean;
  actionLabel?: string;
  onUndo: () => void;
  onClose: () => void;
}> = ({ message, hasUndo, actionLabel = '撤销', onUndo, onClose }) => {
  if (!message) return null;
  return (
    <div
      data-it-ui="1"
      className="fixed bottom-5 right-5 z-[2147483645] flex items-center gap-2.5 rounded-xl bg-slate-900/95 border border-slate-700/70 dark:bg-slate-800/95 dark:border-slate-600/70 px-3.5 py-2.5 text-xs text-white shadow-xl backdrop-blur"
    >
      <Eye className="h-3.5 w-3.5 text-blue-400" />
      <span>{message}</span>
      {hasUndo && (
        <button
          type="button"
          onClick={onUndo}
          className="rounded-md bg-blue-600 px-2 py-0.5 text-[11px] font-medium text-white hover:bg-blue-500"
        >
          {actionLabel}
        </button>
      )}
      <button
        type="button"
        onClick={onClose}
        className="text-slate-400 hover:text-white ml-1"
      >
        ×
      </button>
    </div>
  );
};
