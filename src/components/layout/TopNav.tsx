'use client';

import { useCallback, useSyncExternalStore } from 'react';
import {
  BarChart3,
  Layers,
  Moon,
  ShieldCheck,
  SlidersHorizontal,
  Sun,
} from 'lucide-react';
import type { ProfileThresholds } from '@/types/kietra';

export type WorkspaceTab = 'workspace' | 'benchmark' | 'architecture';

export interface TopNavProps {
  activeTab: WorkspaceTab;
  onTabChange: (tab: WorkspaceTab) => void;
  profileName: ProfileThresholds['presetName'];
  onProfileChange: (preset: ProfileThresholds['presetName']) => void;
  limiterCeilingDb?: number;
}

const TAB_ITEMS: Array<{
  id: WorkspaceTab;
  label: string;
  Icon: typeof SlidersHorizontal;
}> = [
  { id: 'workspace', label: 'Audit Workspace', Icon: SlidersHorizontal },
  { id: 'benchmark', label: 'Benchmark (6 Media)', Icon: BarChart3 },
  { id: 'architecture', label: 'Architecture', Icon: Layers },
];

const PROFILE_OPTIONS: Array<{
  value: ProfileThresholds['presetName'];
  label: string;
}> = [
  { value: 'autism_spd', label: 'Autism / SPD' },
  { value: 'hyperacusis', label: 'Hyperacusis' },
  { value: 'adhd_focus', label: 'ADHD Focus' },
  { value: 'custom', label: 'Custom' },
];

function subscribeDarkMode(onStoreChange: () => void): () => void {
  if (typeof document === 'undefined') return () => {};
  const observer = new MutationObserver(() => onStoreChange());
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['class'],
  });
  return () => observer.disconnect();
}

function getDarkModeSnapshot(): boolean {
  if (typeof document === 'undefined') return false;
  return document.documentElement.classList.contains('dark');
}

function getDarkModeServerSnapshot(): boolean {
  return false;
}

export function TopNav({
  activeTab,
  onTabChange,
  profileName,
  onProfileChange,
  limiterCeilingDb,
}: TopNavProps) {
  const isDark = useSyncExternalStore(
    subscribeDarkMode,
    getDarkModeSnapshot,
    getDarkModeServerSnapshot
  );

  const toggleDarkMode = useCallback(() => {
    if (typeof document === 'undefined') return;
    document.documentElement.classList.toggle('dark');
  }, []);

  return (
    <header className="min-h-[52px] shrink-0 border-b border-[var(--border-crisp)] bg-[var(--bg-surface)] px-4 py-1.5 flex flex-wrap items-center justify-between gap-3">
      <div className="flex items-center gap-2.5">
        {/* Master artwork: brand/logo/kietra-symbol-color.svg */}
        <svg
          viewBox="0 0 256 256"
          aria-hidden="true"
          className="h-6 w-6 shrink-0 text-[var(--text-primary)]"
        >
          <g transform="translate(-8 0)">
            <circle cx="128" cy="128" r="80" fill="none" stroke="currentColor" strokeWidth="14" />
            <path
              d="M62 128L76 128L96.78 92L116.07 164L130.54 110L148.54 128L240 128"
              fill="none"
              stroke="currentColor"
              strokeWidth="12"
              strokeLinecap="round"
              strokeLinejoin="miter"
              strokeMiterlimit="8"
            />
          </g>
        </svg>
        <span className="font-bold tracking-tight text-[15px] text-[var(--text-primary)]">
          Kietra
        </span>
        <span className="hidden md:inline-flex items-center rounded-md border border-[var(--border-crisp)] bg-[var(--bg-subtle)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-secondary)]">
          Sensory-Safe DSP
        </span>
      </div>

      <nav
        role="tablist"
        aria-label="Workspace sections"
        className="flex items-center gap-1 overflow-x-auto"
      >
        {TAB_ITEMS.map(({ id, label, Icon }) => {
          const isActive = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => onTabChange(id)}
              className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-3 py-1.5 text-xs transition-colors duration-150 ease-out cursor-pointer ${
                isActive
                  ? 'border border-[var(--border-crisp)] bg-[var(--bg-subtle)] font-bold text-[var(--text-primary)]'
                  : 'border border-transparent text-[var(--text-muted)] hover:bg-[var(--bg-subtle)]/60 hover:text-[var(--text-primary)]'
              }`}
            >
              <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{label}</span>
            </button>
          );
        })}
      </nav>

      <div className="flex items-center gap-2">
        <div className="flex items-center gap-1.5 rounded-md border border-[var(--border-crisp)] bg-[var(--bg-canvas)] px-2 py-1">
          <ShieldCheck
            className="h-3.5 w-3.5 text-[var(--signal-calm)] shrink-0"
            aria-hidden="true"
          />
          <label htmlFor="kietra-profile-select" className="sr-only">
            Sensory profile
          </label>
          <select
            id="kietra-profile-select"
            aria-label="Sensory profile"
            value={profileName}
            onChange={(event) =>
              onProfileChange(
                event.target.value as ProfileThresholds['presetName']
              )
            }
            className="bg-transparent text-xs font-medium text-[var(--text-primary)] focus:outline-none cursor-pointer"
          >
            {PROFILE_OPTIONS.map((option) => (
              <option
                key={option.value}
                value={option.value}
                className="bg-[var(--bg-surface)] text-[var(--text-primary)]"
              >
                {option.label}
              </option>
            ))}
          </select>
          {limiterCeilingDb !== undefined && (
            <span className="font-telemetry hidden sm:inline-block rounded bg-[var(--bg-subtle)] px-1.5 py-0.5 text-[11px] text-[var(--text-muted)]">
              {limiterCeilingDb} dBFS
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={toggleDarkMode}
          aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
          aria-pressed={isDark}
          title={isDark ? 'Switch to warm paper light mode' : 'Switch to matte charcoal dark mode'}
          className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-[var(--border-crisp)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] transition-colors duration-150 ease-out cursor-pointer"
        >
          {isDark ? (
            <Sun className="h-3.5 w-3.5" aria-hidden="true" />
          ) : (
            <Moon className="h-3.5 w-3.5" aria-hidden="true" />
          )}
        </button>

        <a
          href="https://github.com/tacybanana/Kietra"
          target="_blank"
          rel="noopener noreferrer"
          aria-label="Kietra repository on GitHub"
          title="GitHub Repository"
          className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[var(--border-crisp)] bg-[var(--bg-canvas)] px-2.5 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] transition-colors duration-150 ease-out"
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            className="h-3.5 w-3.5 fill-current shrink-0"
          >
            <path d="M12 0.297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385 0.6 0.113 0.82-0.258 0.82-0.577 0-0.285-0.01-1.04-0.015-2.04-3.338 0.724-4.042-1.61-4.042-1.61-0.546-1.385-1.335-1.755-1.335-1.755-1.087-0.744 0.084-0.729 0.084-0.729 1.205 0.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495 0.998 0.108-0.776 0.417-1.305 0.76-1.605-2.665-0.3-5.466-1.332-5.466-5.93 0-1.31 0.465-2.38 1.235-3.22-0.135-0.303-0.54-1.523 0.105-3.176 0 0 1.005-0.322 3.3 1.23 0.96-0.267 1.98-0.399 3-0.405 1.02 0.006 2.04 0.138 3 0.405 2.28-1.552 3.285-1.23 3.285-1.23 0.645 1.653 0.24 2.873 0.12 3.176 0.765 0.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92 0.42 0.36 0.81 1.096 0.81 2.22 0 1.606-0.015 2.896-0.015 3.286 0 0.315 0.21 0.69 0.825 0.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12" />
          </svg>
          <span className="hidden sm:inline">GitHub</span>
        </a>
      </div>
    </header>
  );
}
