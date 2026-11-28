import React from "react";

interface WaveformProps {
  peaks: number[];
  /** How many bars to draw; peaks are averaged down (or the last ones shown, when live). */
  bars?: number;
  /** 0..1 of the way through playback; bars before it are highlighted. */
  progress?: number;
  live?: boolean;
  height?: number;
  className?: string;
}

const Waveform: React.FC<WaveformProps> = ({ peaks, bars = 48, progress = -1, live = false, height = 40, className }) => {
  let shown: number[];
  if (live) {
    // Scrolls: the newest samples on the right.
    shown = peaks.slice(-bars);
    shown = [...Array(Math.max(0, bars - shown.length)).fill(0), ...shown];
  } else {
    const per = Math.max(1, peaks.length / bars);
    shown = Array.from({ length: Math.min(bars, Math.max(1, peaks.length)) }, (_, i) => {
      const slice = peaks.slice(Math.floor(i * per), Math.floor((i + 1) * per));
      return slice.length ? Math.max(...slice) : 0;
    });
  }

  return (
    <div className={`flex items-center gap-[2px] ${className ?? ""}`} style={{ height }}>
      {shown.map((peak, i) => (
        <span
          key={i}
          className={`flex-1 rounded-full transition-[height,background-color] duration-150 ${
            progress >= 0 && i / shown.length <= progress ? "bg-good" : live ? "bg-over" : "bg-ink/70"
          }`}
          style={{ height: `${Math.max(8, peak * 100)}%`, minWidth: 2 }}
        />
      ))}
    </div>
  );
};

export default Waveform;
