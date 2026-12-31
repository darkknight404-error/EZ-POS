import React, { useEffect, useState } from 'react';

interface AppSplashProps {
  /** Minimum display duration before starting fade-out (ms) */
  durationMs?: number;
}

export const AppSplash: React.FC<AppSplashProps> = ({ durationMs = 1350 }) => {
  const [phase, setPhase] = useState<'visible' | 'leaving' | 'done'>('visible');

  useEffect(() => {
    const leaveTimer = window.setTimeout(() => {
      setPhase('leaving');
    }, durationMs);
    const doneTimer = window.setTimeout(() => {
      setPhase('done');
    }, durationMs + 420);

    return () => {
      window.clearTimeout(leaveTimer);
      window.clearTimeout(doneTimer);
    };
  }, [durationMs]);

  if (phase === 'done') return null;

  return (
    <div
      aria-hidden="true"
      className={`fixed inset-0 z-[9999] flex flex-col items-center justify-center bg-gradient-to-br from-[#2563eb] via-[#1d5bd6] to-[#0f3a9e] text-white select-none transition-all duration-400 ease-out ${
        phase === 'leaving' ? 'opacity-0 scale-[1.03] pointer-events-none' : 'opacity-100 scale-100'
      }`}
    >
      {/* Subtle radial glow */}
      <div className="absolute inset-0 pointer-events-none bg-[radial-gradient(circle_at_50%_42%,rgba(255,255,255,0.18),transparent_52%)]" />

      <div className="relative flex flex-col items-center">
        {/* Logo mark + centered expanding halo ring */}
        <div className="relative w-24 h-24 sm:w-28 sm:h-28">
          <span className="ez-splash-ring absolute inset-0 rounded-[26px] border-2 border-white/40 pointer-events-none" />
          <div className="ez-splash-logo relative w-full h-full rounded-[26px] shadow-[0_20px_50px_rgba(10,30,85,0.42)] ring-1 ring-white/25 overflow-hidden bg-white">
            <img
              src="/icon.svg"
              alt="EZ POS"
              className="w-full h-full object-cover"
            />
          </div>
        </div>

        {/* Brand Title */}
        <div className="ez-splash-text mt-5 text-center">
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-[0.14em] text-white drop-shadow-sm">
            EZ POS
          </h1>
          <div className="mt-3 mx-auto w-28 h-1 rounded-full bg-white/25 overflow-hidden">
            <div className="ez-splash-bar h-full w-full rounded-full bg-white origin-left" />
          </div>
        </div>
      </div>
    </div>
  );
};
