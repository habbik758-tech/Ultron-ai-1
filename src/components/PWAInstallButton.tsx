import { useState } from 'react';
import { Download, Share, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  compact?: boolean;
}

export function PWAInstallButton({ compact = false }: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  const handleClick = async () => {
    if (isInstallable) {
      await install();
    } else {
      setShowGuide(true);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        aria-label="Install OpenUltron app"
        className={
          compact
            ? 'inline-flex items-center justify-center min-h-[44px] px-3 rounded-lg border border-white/12 bg-white/[0.04] hover:bg-white/[0.08] text-xs font-medium text-zinc-100 whitespace-nowrap shrink-0 transition-colors cursor-pointer gap-1.5'
            : 'inline-flex items-center justify-center min-h-[44px] px-4 rounded-xl text-sm font-medium text-white whitespace-nowrap shrink-0 transition-opacity hover:opacity-90 cursor-pointer gap-2 w-full sm:w-auto'
        }
        style={compact ? undefined : { backgroundColor: 'var(--acc, #ff2a1f)' }}
      >
        <Download className="w-4 h-4 shrink-0" />
        <span>{compact ? 'Install' : 'Install on phone'}</span>
      </button>

      {showGuide && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="install-guide-title"
        >
          <div className="w-full max-w-md rounded-3xl border border-white/12 bg-[#14141B] p-6 text-zinc-100 shadow-2xl">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h3 id="install-guide-title" className="text-lg font-display font-semibold text-white">
                  Install OpenUltron
                </h3>
                <p className="mt-1 text-sm text-zinc-400">
                  Run it full-screen from your home screen like a native mobile app.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                aria-label="Close install instructions"
                className="min-w-[44px] min-h-[44px] -mt-2 -mr-2 flex items-center justify-center rounded-xl text-zinc-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {isIOS ? (
              <ol className="mt-5 space-y-3 text-sm text-zinc-300 leading-relaxed">
                <li className="flex gap-3">
                  <span className="font-mono shrink-0" style={{ color: 'var(--acc, #ff2a1f)' }}>01</span>
                  <span>
                    Tap the <Share className="inline w-4 h-4 mx-0.5 text-zinc-100" /> Share button in Safari.
                  </span>
                </li>
                <li className="flex gap-3">
                  <span className="font-mono shrink-0" style={{ color: 'var(--acc, #ff2a1f)' }}>02</span>
                  <span>Scroll down and select Add to Home Screen.</span>
                </li>
                <li className="flex gap-3">
                  <span className="font-mono shrink-0" style={{ color: 'var(--acc, #ff2a1f)' }}>03</span>
                  <span>Tap Add to launch OpenUltron in standalone mode.</span>
                </li>
              </ol>
            ) : (
              <ol className="mt-5 space-y-3 text-sm text-zinc-300 leading-relaxed">
                <li className="flex gap-3">
                  <span className="font-mono shrink-0" style={{ color: 'var(--acc, #ff2a1f)' }}>01</span>
                  <span>Open your browser menu (three dots in Chrome or Edge).</span>
                </li>
                <li className="flex gap-3">
                  <span className="font-mono shrink-0" style={{ color: 'var(--acc, #ff2a1f)' }}>02</span>
                  <span>Tap Install app or Add to Home screen.</span>
                </li>
                <li className="flex gap-3">
                  <span className="font-mono shrink-0" style={{ color: 'var(--acc, #ff2a1f)' }}>03</span>
                  <span>Confirm to pin OpenUltron directly to your phone.</span>
                </li>
              </ol>
            )}

            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="mt-6 w-full min-h-[44px] rounded-xl bg-white/10 hover:bg-white/15 text-sm font-medium text-white transition-colors cursor-pointer"
            >
              Got it
            </button>
          </div>
        </div>
      )}
    </>
  );
}
