'use client';

import { useCallback, useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import {
  FileAudio,
  Film,
  SlidersHorizontal,
  Sparkles,
  UploadCloud,
} from 'lucide-react';
import { SAMPLE_PRESETS, type SamplePreset } from '@/data/samplePresets';
import type { ProfileThresholds } from '@/types/kietra';

export interface InputProfilePanelProps {
  thresholds: ProfileThresholds;
  onThresholdsChange: (next: ProfileThresholds) => void;
  onFileSelect: (file: File) => void;
  onSampleSelect: (preset: SamplePreset) => void;
  activeSampleId?: string | null;
  selectedFileName?: string | null;
  isAnalyzing?: boolean;
  analysisProgressPct?: number;
}

const ACCEPTED_MEDIA_TYPES = 'audio/*,video/*,.mp4,.webm,.mp3,.wav';
const SUPPORTED_EXTENSIONS = ['.mp4', '.webm', '.mp3', '.wav', '.m4a', '.ogg'];

function isSupportedMediaFile(file: File): boolean {
  if (file.type.startsWith('audio/') || file.type.startsWith('video/')) {
    return true;
  }
  const lower = file.name.toLowerCase();
  return SUPPORTED_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

function formatDuration(sec: number): string {
  return `${sec.toFixed(1)}s`;
}

export function InputProfilePanel({
  thresholds,
  onThresholdsChange,
  onFileSelect,
  onSampleSelect,
  activeSampleId,
  selectedFileName,
  isAnalyzing = false,
  analysisProgressPct,
}: InputProfilePanelProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);

  const handleCandidateFile = useCallback(
    (file: File | undefined) => {
      if (!file) return;
      if (!isSupportedMediaFile(file)) {
        setFileError('Unsupported format. Choose MP4, WEBM, MP3, or WAV.');
        return;
      }
      setFileError(null);
      onFileSelect(file);
    },
    [onFileSelect]
  );

  const handleInputChange = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      handleCandidateFile(event.target.files?.[0]);
      event.target.value = '';
    },
    [handleCandidateFile]
  );

  const handleDragOver = useCallback((event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    setIsDragging(true);
  }, []);

  const handleDragLeave = useCallback((event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    setIsDragging(false);
  }, []);

  const handleDrop = useCallback(
    (event: DragEvent<HTMLDivElement>) => {
      event.preventDefault();
      event.stopPropagation();
      setIsDragging(false);
      handleCandidateFile(event.dataTransfer.files?.[0]);
    },
    [handleCandidateFile]
  );

  const updateThreshold = useCallback(
    <K extends keyof Omit<ProfileThresholds, 'presetName'>>(
      key: K,
      value: ProfileThresholds[K]
    ) => {
      onThresholdsChange({
        ...thresholds,
        presetName: 'custom',
        [key]: value,
      });
    },
    [onThresholdsChange, thresholds]
  );

  return (
    <section
      aria-label="Media input and sensory profile thresholds"
      className="kietra-panel p-4 flex flex-col gap-4"
    >
      <div className="flex items-center justify-between border-b border-[var(--border-crisp)] pb-3">
        <div className="flex items-center gap-2">
          <FileAudio
            className="h-4 w-4 text-[var(--text-secondary)]"
            aria-hidden="true"
          />
          <h2 className="text-sm font-bold text-[var(--text-primary)]">
            Input &amp; Profile
          </h2>
        </div>
        <span className="font-telemetry rounded bg-[var(--bg-subtle)] px-2 py-0.5 text-[11px] text-[var(--text-muted)]">
          Client DSP
        </span>
      </div>

      {/* Media Dropzone */}
      <div>
        <input
          ref={fileInputRef}
          type="file"
          accept={ACCEPTED_MEDIA_TYPES}
          onChange={handleInputChange}
          className="sr-only"
          aria-label="Upload audio or video file"
        />
        <div
          role="button"
          tabIndex={0}
          onClick={() => fileInputRef.current?.click()}
          onKeyDown={(event) => {
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault();
              fileInputRef.current?.click();
            }
          }}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
          aria-label="Drop or browse MP4, WEBM, MP3, or WAV media file"
          className={`rounded-lg border border-dashed p-4 text-center transition-colors duration-150 ease-out cursor-pointer ${
            isDragging
              ? 'border-[var(--signal-calm)] bg-[var(--signal-calm-soft)]'
              : 'border-[var(--border-strong)] bg-[var(--bg-subtle)]/50 hover:bg-[var(--bg-subtle)]'
          }`}
        >
          <UploadCloud
            className="mx-auto h-5 w-5 text-[var(--signal-calm)]"
            aria-hidden="true"
          />
          <p className="mt-2 text-xs font-bold text-[var(--text-primary)]">
            Drop media or click to browse
          </p>
          <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">
            MP4, WEBM, MP3, WAV (processed locally)
          </p>
          {selectedFileName && (
            <p className="mt-2 truncate rounded bg-[var(--bg-surface)] px-2 py-1 text-[11px] font-medium text-[var(--signal-calm)] border border-[var(--border-crisp)]">
              Loaded: {selectedFileName}
            </p>
          )}
        </div>

        {fileError && (
          <p
            role="alert"
            className="mt-2 rounded-md border border-[var(--signal-trigger)] bg-[var(--signal-trigger-soft)] px-2.5 py-1.5 text-[11px] text-[var(--signal-trigger)]"
          >
            {fileError}
          </p>
        )}

        {isAnalyzing && (
          <div className="mt-2 rounded-md border border-[var(--border-crisp)] bg-[var(--bg-canvas)] px-2.5 py-1.5 flex items-center justify-between text-[11px] text-[var(--text-secondary)]">
            <span>Analyzing deterministic DSP...</span>
            {analysisProgressPct !== undefined && (
              <span className="font-telemetry text-[var(--signal-calm)]">
                {Math.round(analysisProgressPct)}%
              </span>
            )}
          </div>
        )}
      </div>

      {/* 3 One-Click Sample Presets */}
      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-bold text-[var(--text-secondary)] flex items-center gap-1.5">
            <Sparkles
              className="h-3.5 w-3.5 text-[var(--signal-calm)]"
              aria-hidden="true"
            />
            <span>1-Click Sample Media</span>
          </h3>
          <span className="font-telemetry text-[11px] text-[var(--text-muted)]">
            3 presets
          </span>
        </div>

        <div className="flex flex-col gap-1.5">
          {SAMPLE_PRESETS.map((preset) => {
            const isSelected = activeSampleId === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                disabled={isAnalyzing}
                onClick={() => {
                  setFileError(null);
                  onSampleSelect(preset);
                }}
                aria-pressed={isSelected}
                className={`w-full rounded-lg border p-2.5 text-left transition-colors duration-150 ease-out cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed ${
                  isSelected
                    ? 'border-[var(--signal-calm)] bg-[var(--signal-calm-soft)]'
                    : 'border-[var(--border-crisp)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-subtle)]/70'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-[var(--text-primary)] flex items-center gap-1.5">
                    {preset.category === 'tutorial' ? (
                      <Film
                        className="h-3.5 w-3.5 text-[var(--signal-calm)] shrink-0"
                        aria-hidden="true"
                      />
                    ) : (
                      <FileAudio
                        className="h-3.5 w-3.5 text-[var(--signal-calm)] shrink-0"
                        aria-hidden="true"
                      />
                    )}
                    <span>{preset.title}</span>
                  </span>
                  <span className="font-telemetry shrink-0 rounded bg-[var(--bg-surface)] px-1.5 py-0.5 text-[11px] text-[var(--text-muted)] border border-[var(--border-crisp)]">
                    {formatDuration(preset.durationSec)}
                  </span>
                </div>
                <p className="mt-1 text-[11px] leading-snug text-[var(--text-muted)]">
                  {preset.subtitle}
                </p>
              </button>
            );
          })}
        </div>
      </div>

      {/* DSP Threshold Sliders */}
      <div className="flex flex-col gap-3 border-t border-[var(--border-crisp)] pt-3">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-bold text-[var(--text-secondary)] flex items-center gap-1.5">
            <SlidersHorizontal
              className="h-3.5 w-3.5 text-[var(--text-secondary)]"
              aria-hidden="true"
            />
            <span>DSP Thresholds</span>
          </h3>
          <span className="font-telemetry rounded bg-[var(--bg-subtle)] px-1.5 py-0.5 text-[10px] uppercase tracking-wide text-[var(--text-muted)]">
            {thresholds.presetName.replace('_', ' ')}
          </span>
        </div>

        <div className="flex flex-col gap-2.5 text-xs">
          <ThresholdSlider
            id="slider-spike-delta"
            label="Spike Delta Limit"
            min={4}
            max={24}
            step={1}
            value={thresholds.maxSpikeDeltaDb}
            formattedValue={`+${thresholds.maxSpikeDeltaDb} dB`}
            onChange={(val) => updateThreshold('maxSpikeDeltaDb', val)}
          />

          <ThresholdSlider
            id="slider-harsh-cut"
            label="2.5-5.5 kHz Cut"
            min={-15}
            max={0}
            step={1}
            value={thresholds.harshFreqCutDb}
            formattedValue={`${thresholds.harshFreqCutDb} dB`}
            onChange={(val) => updateThreshold('harshFreqCutDb', val)}
          />

          <ThresholdSlider
            id="slider-limiter-ceiling"
            label="Limiter Ceiling"
            min={-12}
            max={0}
            step={0.5}
            value={thresholds.limiterCeilingDb}
            formattedValue={`${thresholds.limiterCeilingDb} dBFS`}
            onChange={(val) => updateThreshold('limiterCeilingDb', val)}
          />

          <ThresholdSlider
            id="slider-max-cuts"
            label="Max Scene Cuts / 10s"
            min={2}
            max={12}
            step={1}
            value={thresholds.maxCutsPer10Sec}
            formattedValue={`${thresholds.maxCutsPer10Sec}`}
            onChange={(val) => updateThreshold('maxCutsPer10Sec', val)}
          />

          <ThresholdSlider
            id="slider-visual-contrast"
            label="Visual Contrast Dampener"
            min={60}
            max={100}
            step={5}
            value={thresholds.dimVisualContrastPct}
            formattedValue={`${thresholds.dimVisualContrastPct}%`}
            onChange={(val) => updateThreshold('dimVisualContrastPct', val)}
          />
        </div>
      </div>
    </section>
  );
}

interface ThresholdSliderProps {
  id: string;
  label: string;
  min: number;
  max: number;
  step: number;
  value: number;
  formattedValue: string;
  onChange: (value: number) => void;
}

function ThresholdSlider({
  id,
  label,
  min,
  max,
  step,
  value,
  formattedValue,
  onChange,
}: ThresholdSliderProps) {
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center justify-between gap-2">
        <label htmlFor={id} className="text-[11px] text-[var(--text-secondary)]">
          {label}
        </label>
        <span className="font-telemetry text-[11px] font-medium text-[var(--text-primary)]">
          {formattedValue}
        </span>
      </div>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
        className="w-full accent-[var(--signal-calm)] cursor-pointer"
      />
    </div>
  );
}
