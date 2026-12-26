import { useState } from "react";
import type { EpisodeStatus, WatchStatus } from "../types";

const STATUS_META: Record<WatchStatus, { label: string; cls: string }> = {
  planned: { label: "Planned", cls: "bg-raise text-mut border-line" },
  watching: { label: "Watching", cls: "bg-pine/12 text-pine border-pine/35" },
  paused: { label: "Paused", cls: "bg-study/12 text-study border-study/35" },
  completed: { label: "Completed", cls: "bg-other/12 text-other border-other/35" },
};

const EP_STATUS_META: Record<EpisodeStatus, { label: string; cls: string }> = {
  not_started: { label: "Not Started", cls: "bg-raise text-mut border-line" },
  watching: { label: "Watching", cls: "bg-pine/12 text-pine border-pine/35" },
  completed: { label: "Completed", cls: "bg-other/12 text-other border-other/35" },
};

export function WatchStatusBadge({ status }: { status: WatchStatus }) {
  const m = STATUS_META[status];
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-bold tracking-wide ${m.cls}`}>
      {status === "watching" && <span className="h-1.5 w-1.5 rounded-full bg-pine pulse-dot" />}
      {m.label}
    </span>
  );
}

export function EpisodeStatusBadge({ status }: { status: EpisodeStatus }) {
  const m = EP_STATUS_META[status];
  return (
    <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10.5px] font-bold ${m.cls}`}>
      {status === "watching" && <span className="h-1.5 w-1.5 rounded-full bg-pine pulse-dot" />}
      {m.label}
    </span>
  );
}

export function RatingBadge({ rating }: { rating?: number }) {
  if (rating === undefined || rating === null) return null;
  return (
    <span className="inline-flex items-center gap-1 rounded-md bg-study/12 text-study px-1.5 py-0.5 text-[11px] font-mono font-bold tabular">
      ★ {rating.toFixed(1)}
    </span>
  );
}

const GRADIENTS = [
  "from-pine/80 via-pinedeep/90 to-screen",
  "from-other/80 via-pine/75 to-screen",
  "from-study/80 via-pine/60 to-screen",
  "from-screen via-pine/70 to-other/75",
];

function hashIndex(text: string): number {
  let h = 0;
  for (let i = 0; i < text.length; i++) h = (h * 31 + text.charCodeAt(i)) >>> 0;
  return h % GRADIENTS.length;
}

export function PosterArt({
  title,
  posterUrl,
  kind,
  className = "w-16 h-24 rounded-lg",
}: {
  title: string;
  posterUrl?: string;
  kind?: "movie" | "series";
  className?: string;
}) {
  const [failed, setFailed] = useState(false);
  const showImg = Boolean(posterUrl) && !failed;

  if (showImg) {
    return (
      <img
        src={posterUrl}
        alt={title}
        onError={() => setFailed(true)}
        className={`${className} object-cover border border-line bg-raise shrink-0`}
        loading="lazy"
      />
    );
  }

  const grad = GRADIENTS[hashIndex(title)];
  const initials = title
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("");

  return (
    <div
      className={`${className} bg-gradient-to-br ${grad} border border-line/60 text-lcd flex flex-col items-center justify-center p-2 text-center select-none shrink-0`}
      aria-hidden="true"
    >
      <span className="font-display font-extrabold text-[17px] leading-none tracking-tight opacity-95">
        {initials || "ET"}
      </span>
      {kind && (
        <span className="mt-1 text-[8.5px] font-bold uppercase tracking-[0.18em] opacity-70">
          {kind}
        </span>
      )}
    </div>
  );
}
