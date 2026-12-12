import type { AudioBufferLike } from './acousticAnalyzer';

/**
 * Deterministic 16-bit Linear PCM WAV Encoder
 *
 * Explicit Format Assumptions:
 * - Container: Standard 44-byte RIFF/WAVE header (no extra metadata chunks).
 * - Encoding: AudioFormat = 1 (uncompressed PCM), 16 bits per sample, little-endian.
 * - Channel layout: Interleaved frames across `buffer.numberOfChannels`.
 * - Sample scaling: Input float samples are clamped to [-1, 1] (non-finite -> 0)
 *   and mapped asymmetrically to Int16 [-32768, 32767] (`s < 0 ? s * 32768 : s * 32767`).
 */

const WAV_HEADER_BYTES = 44;
const BITS_PER_SAMPLE = 16;
const BYTES_PER_SAMPLE = BITS_PER_SAMPLE / 8;

function writeAscii(view: DataView, offset: number, text: string): void {
  for (let i = 0; i < text.length; i++) {
    view.setUint8(offset + i, text.charCodeAt(i));
  }
}

function floatToInt16(sample: number): number {
  const safe = Number.isFinite(sample) ? Math.min(1, Math.max(-1, sample)) : 0;
  const scaled = safe < 0 ? safe * 32768 : safe * 32767;
  return Math.min(32767, Math.max(-32768, Math.round(scaled)));
}

/**
 * Encodes an AudioBuffer-compatible buffer into a standard 44-byte RIFF/WAVE 16-bit PCM ArrayBuffer.
 */
export function encodeAudioBufferToWav(buffer: AudioBufferLike): ArrayBuffer {
  const numChannels = Math.max(1, Math.floor(buffer.numberOfChannels));
  const sampleRate = Math.max(1, Math.round(buffer.sampleRate));
  const frameCount = Math.max(0, Math.floor(buffer.length));
  const blockAlign = numChannels * BYTES_PER_SAMPLE;
  const byteRate = sampleRate * blockAlign;
  const dataByteLength = frameCount * blockAlign;

  const arrayBuffer = new ArrayBuffer(WAV_HEADER_BYTES + dataByteLength);
  const view = new DataView(arrayBuffer);

  // RIFF chunk descriptor
  writeAscii(view, 0, 'RIFF');
  view.setUint32(4, 36 + dataByteLength, true);
  writeAscii(view, 8, 'WAVE');

  // fmt sub-chunk (PCM = 16 bytes)
  writeAscii(view, 12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, BITS_PER_SAMPLE, true);

  // data sub-chunk
  writeAscii(view, 36, 'data');
  view.setUint32(40, dataByteLength, true);

  if (frameCount === 0) {
    return arrayBuffer;
  }

  const channels: Float32Array[] = [];
  for (let ch = 0; ch < numChannels; ch++) {
    channels.push(buffer.getChannelData(ch));
  }

  let offset = WAV_HEADER_BYTES;
  for (let i = 0; i < frameCount; i++) {
    for (let ch = 0; ch < numChannels; ch++) {
      view.setInt16(offset, floatToInt16(channels[ch][i] ?? 0), true);
      offset += BYTES_PER_SAMPLE;
    }
  }

  return arrayBuffer;
}

/**
 * Encodes an AudioBuffer-compatible buffer into an `audio/wav` Blob ready for download or playback.
 */
export function encodeAudioBufferToWavBlob(buffer: AudioBufferLike): Blob {
  return new Blob([encodeAudioBufferToWav(buffer)], { type: 'audio/wav' });
}
