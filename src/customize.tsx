import { useRef, useState } from "react";
import { MAX_COVER_PROMPT, MAX_TITLE_PROMPT, type TitleSuggestion } from "../shared/customize";
import { SLEEVE_ACCENT_COLORS, type AccentColor, type SongInput } from "../shared/press";
import { customizeTitles, generateCover } from "./api";
import { processCoverDataUrl, processCoverFile, type ProcessedCover } from "./cover";
import type { Copy, Lang } from "./i18n";

export interface SleeveDraft {
  albumTitle: string;
  albumTitleZh: string;
  personaTitle: string;
  personaTitleZh: string;
  accent: AccentColor;
}

export function CustomizeSleeve({
  lang,
  labels,
  kind,
  songs,
  genreTags,
  draft,
  coverImage,
  onDraft,
  onCover,
  onReset,
}: {
  lang: Lang;
  labels: Copy;
  kind: "solo" | "split";
  songs: SongInput[];
  genreTags: string[];
  draft: SleeveDraft;
  coverImage: string | null;
  onDraft: (next: SleeveDraft) => void;
  onCover: (cover: ProcessedCover | null) => void;
  onReset: () => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [titlePrompt, setTitlePrompt] = useState("");
  const [coverPrompt, setCoverPrompt] = useState("");
  const [suggestions, setSuggestions] = useState<TitleSuggestion[]>([]);
  const [busyTitles, setBusyTitles] = useState(false);
  const [busyCover, setBusyCover] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const personaLabelEn = kind === "split" ? labels.relationTitleEn : labels.personaTitleEn;
  const personaLabelZh = kind === "split" ? labels.relationTitleZh : labels.personaTitleZh;

  function localize(message: string): string {
    if (message.includes("OPENAI_API_KEY") || message.includes("pressing plant is offline")) return labels.missingKey;
    if (message.includes("Too many title sketches")) return labels.titleRateLimited;
    if (message.includes("Too many sleeve prints")) return labels.coverRateLimited;
    return message === "Press failed" ? labels.errorGeneric : message;
  }

  async function onPickFile(file: File | undefined) {
    if (!file) return;
    setError(null);
    try {
      onCover(await processCoverFile(file));
    } catch (err) {
      setError(err instanceof Error ? localize(err.message) : labels.errorGeneric);
    }
  }

  async function onAskTitles() {
    setBusyTitles(true);
    setError(null);
    try {
      const result = await customizeTitles({
        songs,
        persona: (lang === "zh" ? draft.personaTitleZh : draft.personaTitle).trim() || draft.personaTitle || "Side B",
        currentTitle: (lang === "zh" ? draft.albumTitleZh : draft.albumTitle).trim() || draft.albumTitle || "Side B",
        prompt: titlePrompt.trim() || undefined,
        lang,
      });
      setSuggestions(result.titles);
    } catch (err) {
      setError(err instanceof Error ? localize(err.message) : labels.errorGeneric);
    } finally {
      setBusyTitles(false);
    }
  }

  async function onAskCover() {
    setBusyCover(true);
    setError(null);
    try {
      const result = await generateCover({
        albumTitle: (lang === "zh" ? draft.albumTitleZh : draft.albumTitle).trim() || draft.albumTitle || "Side B",
        persona: (lang === "zh" ? draft.personaTitleZh : draft.personaTitle).trim() || draft.personaTitle || "Side B",
        genreTags: genreTags.length > 0 ? genreTags.slice(0, 3) : ["late-night"],
        accentColor: draft.accent,
        prompt: coverPrompt.trim() || undefined,
      });
      onCover(await processCoverDataUrl(result.imageDataUrl));
    } catch (err) {
      setError(err instanceof Error ? localize(err.message) : labels.errorGeneric);
    } finally {
      setBusyCover(false);
    }
  }

  return (
    <div className="customize-block">
      <button
        className="ghost customize-toggle"
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
      >
        {labels.customizeSleeve}
      </button>
      {open ? (
        <div className="customize-drawer">
          <p className="kicker">{labels.customizeTitle}</p>
          <p className="lede">{labels.customizeBody}</p>
          <div className="customize-fields">
            <label>
              <span>{labels.albumTitleEn}</span>
              <input
                value={draft.albumTitle}
                maxLength={64}
                onChange={(event) => onDraft({ ...draft, albumTitle: event.target.value })}
              />
            </label>
            <label>
              <span>{labels.albumTitleZh}</span>
              <input
                value={draft.albumTitleZh}
                maxLength={32}
                onChange={(event) => onDraft({ ...draft, albumTitleZh: event.target.value })}
              />
            </label>
            <label>
              <span>{personaLabelEn}</span>
              <input
                value={draft.personaTitle}
                maxLength={48}
                onChange={(event) => onDraft({ ...draft, personaTitle: event.target.value })}
              />
            </label>
            <label>
              <span>{personaLabelZh}</span>
              <input
                value={draft.personaTitleZh}
                maxLength={24}
                onChange={(event) => onDraft({ ...draft, personaTitleZh: event.target.value })}
              />
            </label>
          </div>
          <p className="kicker">{labels.accentLabel}</p>
          <div className="swatch-row">
            {SLEEVE_ACCENT_COLORS.map((color) => (
              <button
                key={color}
                type="button"
                className={`swatch${draft.accent === color ? " active" : ""}`}
                style={{ background: color }}
                aria-label={color}
                aria-pressed={draft.accent === color}
                onClick={() => onDraft({ ...draft, accent: color })}
              />
            ))}
          </div>
          <p className="kicker">{labels.uploadCover}</p>
          <p className="privacy-note">{labels.coverLocalHint}</p>
          <div className="action-row">
            <button className="ghost" type="button" onClick={() => fileRef.current?.click()}>
              {labels.uploadCover}
            </button>
            {coverImage ? (
              <button className="ghost" type="button" onClick={() => onCover(null)}>
                {labels.removeCover}
              </button>
            ) : null}
            <button className="ghost" type="button" onClick={onReset}>
              {labels.resetOriginal}
            </button>
          </div>
          <input
            ref={fileRef}
            className="sr-only"
            type="file"
            accept="image/*"
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              void onPickFile(file);
            }}
          />
          <p className="kicker section-gap">{labels.aiTitles}</p>
          <input
            className="customize-prompt"
            value={titlePrompt}
            maxLength={MAX_TITLE_PROMPT}
            placeholder={labels.aiTitlePrompt}
            onChange={(event) => setTitlePrompt(event.target.value)}
          />
          <button className="ghost" type="button" onClick={() => void onAskTitles()} disabled={busyTitles}>
            {busyTitles ? labels.titleWorking : labels.aiTitles}
          </button>
          {suggestions.length > 0 ? (
            <div className="preset-row">
              {suggestions.map((title) => (
                <button
                  key={`${title.en}-${title.zh}`}
                  type="button"
                  className="chip"
                  onClick={() =>
                    onDraft({
                      ...draft,
                      albumTitle: title.en,
                      albumTitleZh: title.zh,
                    })
                  }
                >
                  {lang === "zh" ? title.zh : title.en}
                </button>
              ))}
            </div>
          ) : null}
          <p className="kicker section-gap">{labels.aiCover}</p>
          <input
            className="customize-prompt"
            value={coverPrompt}
            maxLength={MAX_COVER_PROMPT}
            placeholder={labels.aiCoverPrompt}
            onChange={(event) => setCoverPrompt(event.target.value)}
          />
          <button className="primary" type="button" onClick={() => void onAskCover()} disabled={busyCover}>
            {busyCover ? labels.coverWorking : labels.aiCover}
          </button>
          {error ? (
            <p className="error" role="alert">
              {error}
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
