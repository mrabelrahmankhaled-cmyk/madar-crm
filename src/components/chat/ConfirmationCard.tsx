import React from 'react';
import { AlertTriangle, Check, X, Loader2 } from 'lucide-react';

interface ConfirmationCardProps {
  message: string;
  onConfirm: () => void;
  onCancel: () => void;
  isLoading: boolean;
}

export function ConfirmationCard({ message, onConfirm, onCancel, isLoading }: ConfirmationCardProps) {
  return (
    <div className="mt-3 overflow-hidden rounded-xl border border-amber-500/20 bg-surface shadow-md">
      <div className="flex items-center gap-3 bg-amber-500/10 p-3 text-amber-700">
        <AlertTriangle size={18} className="shrink-0" />
        <p className="text-sm font-semibold leading-relaxed">
          {message}
        </p>
      </div>
      <div className="flex items-center justify-end gap-2 p-3">
        <button
          onClick={onCancel}
          disabled={isLoading}
          className="flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium text-zinc-700 transition-colors hover:bg-zinc-50 hover:text-ink disabled:opacity-50"
        >
          <X size={14} />
          إلغاء
        </button>
        <button
          onClick={onConfirm}
          disabled={isLoading}
          className="flex items-center gap-1.5 rounded-lg bg-amber-500 px-4 py-1.5 text-xs font-bold text-white transition-colors hover:bg-amber-400 disabled:opacity-50"
        >
          {isLoading ? (
            <Loader2 size={14} className="animate-spin" />
          ) : (
            <Check size={14} />
          )}
          تأكيد التنفيذ
        </button>
      </div>
    </div>
  );
}
