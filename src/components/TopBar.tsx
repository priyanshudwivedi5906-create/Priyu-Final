import type { AppView, CoreRuntimeState } from "../types/priyu";

interface TopBarProps {
  activeView: AppView;
  onNavigate: (view: AppView) => void;
  coreState: CoreRuntimeState;
  isLiveConnected: boolean;
  onPrimaryAction: () => void;
  isHolographic?: boolean;
}

const NAV_ITEMS: Array<{ id: AppView; label: string }> = [
  { id: "home", label: "Portrait" },
  { id: "voices", label: "Voices" },
  { id: "search", label: "Search" },
  { id: "studio", label: "Studio" },
  { id: "settings", label: "Settings" },
];

export function TopBar({
  activeView,
  onNavigate,
  coreState,
  isLiveConnected,
  onPrimaryAction,
  isHolographic = false,
}: TopBarProps) {
  const isActiveAudio =
    coreState === "speaking" ||
    coreState === "singing" ||
    coreState === "listening" ||
    isLiveConnected;

  return (
    <header className="relative z-30 flex h-14 shrink-0 items-center justify-between gap-6 border-b border-[var(--priyu-border)] bg-[var(--priyu-surface)]/95 px-4 sm:px-6">
      <button
        type="button"
        onClick={() => onNavigate("home")}
        className="font-display text-2xl font-semibold tracking-[0.18em] text-[var(--priyu-text)] whitespace-nowrap shrink-0 cursor-pointer transition-opacity hover:opacity-85"
      >
        PRIYU
      </button>

      <nav aria-label="Main navigation" className="flex items-center gap-4 sm:gap-7 overflow-x-auto">
        {NAV_ITEMS.map((item) => {
          const active = activeView === item.id;
          const label = item.id === "home" && isHolographic ? "Core" : item.label;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onNavigate(item.id)}
              aria-current={active ? "page" : undefined}
              className={`relative py-1.5 text-sm font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                active
                  ? "text-[var(--priyu-accent)]"
                  : "text-[var(--priyu-text-muted)] hover:text-[var(--priyu-text)]"
              }`}
            >
              {label}
              {active && (
                <span
                  aria-hidden="true"
                  className="absolute right-0 bottom-0 left-0 h-[1.5px] bg-[var(--priyu-accent)]"
                />
              )}
            </button>
          );
        })}
      </nav>

      <button
        type="button"
        onClick={onPrimaryAction}
        className={`rounded-md px-4 py-1.5 text-xs font-semibold tracking-wider uppercase whitespace-nowrap shrink-0 cursor-pointer transition-opacity hover:opacity-90 ${
          isActiveAudio
            ? "bg-[#8c286e] text-[#f3e9d9]"
            : "bg-[var(--priyu-accent)] text-[#111c18] dark:text-[#111c18]"
        }`}
      >
        {isActiveAudio ? "Stop" : "Talk"}
      </button>
    </header>
  );
}
