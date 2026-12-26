import { useEffect, useState, type ChangeEvent } from "react";
import { Btn, Field, Segmented } from "../../components/ui";
import { Modal } from "./EntModal";
import { useEntertainment } from "../EntertainmentContext";
import type { EntertainmentItem, EntertainmentKind, WatchStatus } from "../types";

export function ItemFormModal({
  open,
  onClose,
  initialKind = "movie",
  editing,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  initialKind?: EntertainmentKind;
  editing?: EntertainmentItem | null;
  onSaved?: (item: EntertainmentItem) => void;
}) {
  const { categories, addItem, updateItem, pushToast } = useEntertainment();

  const [kind, setKind] = useState<EntertainmentKind>(initialKind);
  const [title, setTitle] = useState("");
  const [categoryId, setCategoryId] = useState(initialKind === "movie" ? "movies" : "web_series");
  const [posterUrl, setPosterUrl] = useState("");
  const [releaseYear, setReleaseYear] = useState("");
  const [genre, setGenre] = useState("");
  const [rating, setRating] = useState("");
  const [description, setDescription] = useState("");
  const [notes, setNotes] = useState("");
  const [status, setStatus] = useState<WatchStatus>("planned");
  const [runtimeMinutes, setRuntimeMinutes] = useState("");
  const [plannedSeasons, setPlannedSeasons] = useState("1");
  const [plannedEpisodesPerSeason, setPlannedEpisodesPerSeason] = useState("8");
  const [defaultEpDuration, setDefaultEpDuration] = useState("45");
  const [autoCreateSeasons, setAutoCreateSeasons] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (editing) {
      setKind(editing.kind);
      setTitle(editing.title);
      setCategoryId(editing.categoryId);
      setPosterUrl(editing.posterUrl);
      setReleaseYear(editing.releaseYear ? String(editing.releaseYear) : "");
      setGenre(editing.genre);
      setRating(editing.rating !== undefined ? String(editing.rating) : "");
      setDescription(editing.description);
      setNotes(editing.notes);
      setStatus(editing.status);
      setRuntimeMinutes(editing.runtimeMinutes ? String(editing.runtimeMinutes) : "");
      setPlannedSeasons(editing.plannedSeasons ? String(editing.plannedSeasons) : "1");
      setPlannedEpisodesPerSeason(
        editing.plannedEpisodesPerSeason ? String(editing.plannedEpisodesPerSeason) : "8",
      );
      setAutoCreateSeasons(false);
    } else {
      setKind(initialKind);
      setTitle("");
      setCategoryId(initialKind === "movie" ? "movies" : "web_series");
      setPosterUrl("");
      setReleaseYear("");
      setGenre("");
      setRating("");
      setDescription("");
      setNotes("");
      setStatus("planned");
      setRuntimeMinutes("");
      setPlannedSeasons("1");
      setPlannedEpisodesPerSeason("8");
      setDefaultEpDuration("45");
      setAutoCreateSeasons(true);
    }
  }, [open, editing, initialKind]);

  const handleFilePoster = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 260_000) {
      pushToast("warn", "Please pick an image smaller than 250 KB (or paste an image URL).");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") setPosterUrl(reader.result);
    };
    reader.readAsDataURL(file);
  };

  const handleSubmit = async () => {
    const cleanTitle = title.trim();
    if (!cleanTitle) {
      pushToast("warn", "Enter a title first");
      return;
    }
    setSaving(true);
    try {
      const yearNum = releaseYear ? Math.floor(Number(releaseYear)) : undefined;
      const ratingNum =
        rating !== "" && Number.isFinite(Number(rating))
          ? Math.max(0, Math.min(10, Number(rating)))
          : undefined;
      const runtimeNum = runtimeMinutes ? Math.max(1, Math.floor(Number(runtimeMinutes))) : undefined;
      const seasonsNum = plannedSeasons ? Math.max(1, Math.floor(Number(plannedSeasons))) : undefined;
      const epsNum = plannedEpisodesPerSeason ? Math.max(0, Math.floor(Number(plannedEpisodesPerSeason))) : undefined;
      const epDurNum = defaultEpDuration ? Math.max(1, Math.floor(Number(defaultEpDuration))) : undefined;

      if (editing) {
        await updateItem(editing.id, {
          kind,
          title: cleanTitle,
          categoryId,
          posterUrl: posterUrl.trim(),
          releaseYear: yearNum && yearNum > 1800 ? yearNum : undefined,
          genre: genre.trim(),
          rating: ratingNum,
          description: description.trim(),
          notes: notes.trim(),
          status,
          runtimeMinutes: kind === "movie" ? runtimeNum : undefined,
          plannedSeasons: kind === "series" ? seasonsNum : undefined,
          plannedEpisodesPerSeason: kind === "series" ? epsNum : undefined,
          plannedTotalEpisodes:
            kind === "series" && seasonsNum && epsNum ? seasonsNum * epsNum : editing.plannedTotalEpisodes,
        });
        pushToast("success", `Updated "${cleanTitle}"`);
        onClose();
      } else {
        const created = await addItem({
          kind,
          title: cleanTitle,
          categoryId,
          posterUrl: posterUrl.trim(),
          releaseYear: yearNum && yearNum > 1800 ? yearNum : undefined,
          genre: genre.trim(),
          rating: ratingNum,
          description: description.trim(),
          notes: notes.trim(),
          status,
          runtimeMinutes: kind === "movie" ? runtimeNum : undefined,
          plannedSeasons: kind === "series" ? seasonsNum : undefined,
          plannedEpisodesPerSeason: kind === "series" ? epsNum : undefined,
          defaultEpisodeDuration: kind === "series" ? epDurNum : undefined,
          autoCreateSeasons: kind === "series" ? autoCreateSeasons : false,
        });
        onSaved?.(created);
        onClose();
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={editing ? `Edit ${editing.kind === "movie" ? "Movie" : "Series"}` : kind === "movie" ? "Add Movie" : "Add Series"}
      wide
      footer={
        <>
          <Btn variant="ghost" onClick={onClose}>
            Cancel
          </Btn>
          <Btn variant="primary" onClick={handleSubmit} disabled={saving || !title.trim()}>
            {saving ? "Saving…" : editing ? "Save Changes" : kind === "movie" ? "Add Movie" : "Add Series"}
          </Btn>
        </>
      }
    >
      <div className="space-y-4">
        {!editing && (
          <Segmented<EntertainmentKind>
            ariaLabel="Type"
            value={kind}
            onChange={(v) => {
              setKind(v);
              setCategoryId(v === "movie" ? "movies" : "web_series");
            }}
            options={[
              { value: "movie", label: "Movie", icon: "film" },
              { value: "series", label: "Series / Show", icon: "tv" },
            ]}
          />
        )}

        <Field label={kind === "movie" ? "Movie title *" : "Series name *"} htmlFor="ent-title">
          <input
            id="ent-title"
            className="input"
            autoFocus
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={kind === "movie" ? "e.g. Interstellar" : "e.g. Breaking Bad"}
          />
        </Field>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <Field label="Category" htmlFor="ent-cat">
            <select
              id="ent-cat"
              className="input"
              value={categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
            >
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
          </Field>

          <Field label="Status" htmlFor="ent-status">
            <select
              id="ent-status"
              className="input"
              value={status}
              onChange={(e) => setStatus(e.target.value as WatchStatus)}
            >
              <option value="planned">Planned</option>
              <option value="watching">Watching</option>
              <option value="paused">Paused</option>
              <option value="completed">Completed</option>
            </select>
          </Field>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3.5">
          <Field label="Release year" htmlFor="ent-year">
            <input
              id="ent-year"
              type="number"
              className="input font-mono"
              value={releaseYear}
              onChange={(e) => setReleaseYear(e.target.value)}
              placeholder="2024"
              min={1888}
              max={2100}
            />
          </Field>

          <Field label="Rating (0–10)" htmlFor="ent-rating">
            <input
              id="ent-rating"
              type="number"
              step="0.5"
              min={0}
              max={10}
              className="input font-mono"
              value={rating}
              onChange={(e) => setRating(e.target.value)}
              placeholder="8.5"
            />
          </Field>

          {kind === "movie" && (
            <Field label="Runtime (min)" htmlFor="ent-runtime">
              <input
                id="ent-runtime"
                type="number"
                min={1}
                className="input font-mono"
                value={runtimeMinutes}
                onChange={(e) => setRuntimeMinutes(e.target.value)}
                placeholder="169"
              />
            </Field>
          )}
        </div>

        <Field label="Genre" htmlFor="ent-genre">
          <input
            id="ent-genre"
            className="input"
            value={genre}
            onChange={(e) => setGenre(e.target.value)}
            placeholder="e.g. Sci-Fi, Drama, Thriller"
          />
        </Field>

        {kind === "series" && (
          <div className="rounded-xl border border-line bg-raise/40 p-3.5 space-y-3">
            <p className="tick-label">Seasons & Episodes Structure</p>
            <div className="grid grid-cols-3 gap-3">
              <Field label="Seasons" htmlFor="ent-seasons">
                <input
                  id="ent-seasons"
                  type="number"
                  min={1}
                  max={30}
                  className="input font-mono"
                  value={plannedSeasons}
                  onChange={(e) => setPlannedSeasons(e.target.value)}
                />
              </Field>
              <Field label="Eps / Season" htmlFor="ent-eps">
                <input
                  id="ent-eps"
                  type="number"
                  min={0}
                  max={100}
                  className="input font-mono"
                  value={plannedEpisodesPerSeason}
                  onChange={(e) => setPlannedEpisodesPerSeason(e.target.value)}
                />
              </Field>
              {!editing && (
                <Field label="Ep Min" htmlFor="ent-ep-dur">
                  <input
                    id="ent-ep-dur"
                    type="number"
                    min={1}
                    max={300}
                    className="input font-mono"
                    value={defaultEpDuration}
                    onChange={(e) => setDefaultEpDuration(e.target.value)}
                  />
                </Field>
              )}
            </div>
            {!editing && (
              <label className="flex items-center gap-2 text-[13px] text-mut cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={autoCreateSeasons}
                  onChange={(e) => setAutoCreateSeasons(e.target.checked)}
                  className="accent-[rgb(var(--pine))] h-4 w-4"
                />
                Automatically generate season & episode entries (
                {Math.max(1, Number(plannedSeasons) || 0) * Math.max(0, Number(plannedEpisodesPerSeason) || 0)} total
                episodes)
              </label>
            )}
          </div>
        )}

        <Field label="Poster / Cover image URL (optional)" htmlFor="ent-poster" hint="Or upload a small local image (< 250 KB) below.">
          <div className="flex gap-2">
            <input
              id="ent-poster"
              className="input flex-1"
              value={posterUrl}
              onChange={(e) => setPosterUrl(e.target.value)}
              placeholder="https://..."
            />
            <label className="btn-outline h-11 px-3 text-[13px] cursor-pointer shrink-0">
              Upload
              <input type="file" accept="image/*" className="sr-only" onChange={handleFilePoster} />
            </label>
          </div>
        </Field>

        <Field label="Description (optional)" htmlFor="ent-desc">
          <textarea
            id="ent-desc"
            rows={2}
            className="input h-auto py-2.5 resize-y"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Brief synopsis or what it's about…"
          />
        </Field>

        <Field label="Personal notes (optional)" htmlFor="ent-notes">
          <textarea
            id="ent-notes"
            rows={2}
            className="input h-auto py-2.5 resize-y"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Favorite scenes, recommendations, where you paused…"
          />
        </Field>
      </div>
    </Modal>
  );
}
