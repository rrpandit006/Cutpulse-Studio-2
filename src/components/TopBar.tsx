import React from 'react';
import { Box, Film, Flame, Maximize2, Mic, Minimize2, Sparkles } from 'lucide-react';
import { WorkspaceView } from '../types/studio';
import { useFullscreenState } from '../utils/fullscreen';

interface TopBarProps {
  activeView: WorkspaceView;
  onSelectView: (view: WorkspaceView) => void;
  onOpenVoiceDirector: () => void;
  voiceActive: boolean;
}

const NAV_TABS: Array<{
  id: WorkspaceView;
  label: string;
  shortLabel: string;
  Icon: React.FC<{ className?: string }>;
}> = [
  { id: 'studio', label: 'Reel Generator', shortLabel: 'Studio', Icon: Sparkles },
  { id: 'stage-3d', label: '3D Stage', shortLabel: '3D Stage', Icon: Box },
  { id: 'asset-lab', label: 'Asset Lab', shortLabel: 'Asset Lab', Icon: Film },
  { id: 'trends', label: 'Trend Brief', shortLabel: 'Trends', Icon: Flame },
];

export const TopBar: React.FC<TopBarProps> = ({
  activeView,
  onSelectView,
  onOpenVoiceDirector,
  voiceActive,
}) => {
  const { isNativeFullscreen, toggleDocumentFullscreen } = useFullscreenState();

  return (
    <>
      <header className="sticky top-0 z-30 h-12 sm:h-14 px-3.5 sm:px-6 bg-[#0B0D11]/95 backdrop-blur-md border-b border-white/10 flex items-center justify-between gap-3 sm:gap-6 shrink-0">
        {/* Zone 1: Single-line Brand Wordmark */}
        <a
          href="#studio"
          onClick={(e) => {
            e.preventDefault();
            onSelectView('studio');
          }}
          className="font-display text-base sm:text-lg font-bold tracking-tight text-zinc-100 whitespace-nowrap shrink-0"
        >
          CutPulse
        </a>

        {/* Zone 2: Desktop 4 Concise Single-Line Workspace Links */}
        <nav className="hidden md:flex items-center gap-5 lg:gap-6 overflow-x-auto">
          {NAV_TABS.map((tab) => {
            const isActive = activeView === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => onSelectView(tab.id)}
                className={`relative py-1 touch-comfortable text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                  isActive ? 'text-white' : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {tab.label}
                {isActive && (
                  <span className="absolute left-0 right-0 -bottom-[11px] h-[2px] bg-amber-500" />
                )}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Full Screen Toggle + Primary Action CTA */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void toggleDocumentFullscreen()}
            title={isNativeFullscreen ? 'Exit Full Screen' : 'Enter Full Screen'}
            aria-label={isNativeFullscreen ? 'Exit Full Screen' : 'Enter Full Screen'}
            className="inline-flex items-center justify-center gap-1.5 px-2.5 sm:px-3 min-h-[40px] sm:min-h-0 sm:py-2 touch-comfortable rounded-lg bg-[#1B1F29] hover:bg-[#252B3B] border border-white/10 text-xs font-medium text-zinc-200 transition-colors whitespace-nowrap shrink-0"
          >
            {isNativeFullscreen ? (
              <Minimize2 className="w-3.5 h-3.5 text-amber-400" />
            ) : (
              <Maximize2 className="w-3.5 h-3.5 text-amber-400" />
            )}
            <span className="hidden sm:inline">
              {isNativeFullscreen ? 'Exit Full' : 'Full Screen'}
            </span>
          </button>

          <button
            type="button"
            onClick={onOpenVoiceDirector}
            className={`inline-flex items-center gap-2 px-3.5 sm:px-4 min-h-[40px] sm:min-h-0 sm:py-2 touch-comfortable rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
              voiceActive
                ? 'bg-rose-600 hover:bg-rose-500 text-white'
                : 'bg-amber-500 hover:bg-amber-400 text-zinc-950'
            }`}
          >
            <Mic className="w-3.5 h-3.5" />
            {voiceActive ? 'Voice Live' : 'Voice Director'}
          </button>
        </div>
      </header>

      {/* Mobile Fixed Bottom Navigation Bar (44px+ touch targets & safe-area inset) */}
      <nav
        aria-label="Mobile workspace navigation"
        className="md:hidden fixed bottom-0 inset-x-0 z-40 bg-[#0B0D11]/95 backdrop-blur-md border-t border-white/10 pb-safe"
      >
        <div className="grid grid-cols-4 h-14">
          {NAV_TABS.map(({ id, shortLabel, Icon }) => {
            const isActive = activeView === id;
            return (
              <button
                key={`mob-${id}`}
                type="button"
                onClick={() => onSelectView(id)}
                className={`flex flex-col items-center justify-center gap-1 min-h-[44px] transition-colors ${
                  isActive ? 'text-amber-400 font-semibold' : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <Icon className="w-5 h-5" />
                <span className="text-[11px] leading-none tracking-tight">{shortLabel}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </>
  );
};
