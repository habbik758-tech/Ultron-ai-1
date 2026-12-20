import { Check, ShieldAlert, X } from 'lucide-react';
import type { PendingAction } from '../types';

interface ActionApprovalCardProps {
  action: PendingAction;
  onApprove: (action: PendingAction) => void;
  onReject: (actionId: string) => void;
}

export function ActionApprovalCard({ action, onApprove, onReject }: ActionApprovalCardProps) {
  const status = action.status ?? 'pending';

  return (
    <div className="rounded-2xl border border-white/12 bg-[#16161E] p-4">
      <div className="flex items-start gap-3">
        <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-rose-500/12 text-rose-400">
          <ShieldAlert className="h-4 w-4" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-xs font-medium text-rose-300">Approval required</p>
          <p className="mt-0.5 text-sm font-semibold text-zinc-100">{action.title}</p>
          <p className="mt-1 text-sm text-zinc-400 break-words">{action.summary}</p>

          {status === 'pending' ? (
            <div className="mt-3 flex items-center gap-2">
              <button
                type="button"
                onClick={() => onApprove(action)}
                className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-rose-600 px-4 text-sm font-medium text-white hover:bg-rose-500 transition-colors cursor-pointer whitespace-nowrap"
              >
                <Check className="h-4 w-4" />
                <span>Approve</span>
              </button>
              <button
                type="button"
                onClick={() => onReject(action.id)}
                className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-white/12 bg-white/[0.04] px-4 text-sm font-medium text-zinc-300 hover:bg-white/[0.08] transition-colors cursor-pointer whitespace-nowrap"
              >
                <X className="h-4 w-4" />
                <span>Reject</span>
              </button>
            </div>
          ) : (
            <p
              className={`mt-2.5 text-xs font-medium ${
                status === 'approved' ? 'text-emerald-400' : 'text-zinc-500'
              }`}
            >
              {status === 'approved' ? 'Approved and applied' : 'Rejected'}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
