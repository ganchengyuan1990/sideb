import { useEffect, useMemo, useState } from "react";
import type { PressResult, ShelfItem, SongInput, Tone } from "../shared/press";
import { pressVinyl } from "./api";
import { copy, type Lang } from "./i18n";
import { downloadPoster, renderPoster, shareOnX } from "./poster";
import { PRESETS } from "./presets";
import { addToShelf, loadShelf, removeFromShelf } from "./storage";

const EMPTY_SONGS: SongInput[] = [
  { title: "", artist: "" },
  { title: "", artist: "" },
  { title: "", artist: "" },
];

function songsReady(songs: SongInput[]): boolean {
  return songs.every((song) => song.title.trim() && song.artist.trim());
}

function localizeError(error: string | null, lang: Lang): string | null {
  if (!error) return null;
  const t = copy[lang];
  if (error === "needSongs") return t.needSongs;
  if (error.includes("OPENAI_API_KEY") || error.includes("pressing plant is offline")) return t.missingKey;
  if (error.includes("Too many pressings")) return t.rateLimited;
  return error === "Press failed" ? t.errorGeneric : error;
}

export default function App() {
  const [lang, setLang] = useState<Lang>("en");
  const t = copy[lang];
  const [songs, setSongs] = useState<SongInput[]>(EMPTY_SONGS);
  const [tone, setTone] = useState<Tone>("poetic");
  const [presetId, setPresetId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<PressResult | null>(null);
  const [shelf, setShelf] = useState<ShelfItem[]>(() => loadShelf());
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    document.documentElement.lang = lang === "zh" ? "zh-CN" : "en";
    document.title =
      lang === "zh" ? "SideB — 你歌单里藏起来的那一面" : "SideB — The hidden side of your playlist";
  }, [lang]);

  const accent = result?.accent_color ?? "#C86D2D";
  const persona = result ? (lang === "zh" ? result.persona_title_zh : result.persona_title) : "SIDE B";
  const review = result ? (lang === "zh" ? result.review_zh : result.review_en) : "";

  const stageClass = useMemo(() => {
    if (busy) return "stage is-pressing";
    if (result) return "stage is-pressed";
    return "stage";
  }, [busy, result]);

  function updateSong(index: number, field: keyof SongInput, value: string) {
    setPresetId(null);
    setSongs((current) => current.map((song, i) => (i === index ? { ...song, [field]: value } : song)));
  }

  function applyPreset(id: string) {
    const preset = PRESETS.find((item) => item.id === id);
    if (!preset) return;
    setPresetId(id);
    setSongs(preset.songs.map((song) => ({ ...song })));
    setError(null);
  }

  async function onPress() {
    if (!songsReady(songs)) {
      setError("needSongs");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const pressed = await pressVinyl({
        songs: songs.map((song) => ({ title: song.title.trim(), artist: song.artist.trim() })),
        tone,
      });
      setResult(pressed);
      const item: ShelfItem = {
        id: crypto.randomUUID(),
        pressedAt: new Date().toISOString(),
        tone,
        songs: songs.map((song) => ({ title: song.title.trim(), artist: song.artist.trim() })),
        result: pressed,
      };
      setShelf(addToShelf(item));
    } catch (err) {
      setError(err instanceof Error ? err.message : t.errorGeneric);
    } finally {
      setBusy(false);
    }
  }

  async function onDownload() {
    if (!result) return;
    setExporting(true);
    try {
      const blob = await renderPoster({ result, songs, lang });
      downloadPoster(blob, result.pressing_no);
    } catch (err) {
      setError(err instanceof Error ? err.message : t.errorGeneric);
    } finally {
      setExporting(false);
    }
  }

  function revisit(item: ShelfItem) {
    setSongs(item.songs);
    setTone(item.tone);
    setResult(item.result);
    setError(null);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  return (
    <>
      <div className="grain" aria-hidden="true" />
      <div className="shell">
        <header className="topbar">
          <div className="brand-lockup">
            <div className="night-sign">{t.nightSign}</div>
            <div>
              <h1>{t.brand}</h1>
              <p>{t.tagline}</p>
              <span className="kissa">{t.kissa}</span>
            </div>
          </div>
          <button
            className="lang-toggle"
            type="button"
            onClick={() => setLang((current) => (current === "en" ? "zh" : "en"))}
          >
            {t.language}
          </button>
        </header>

        <section className="hero">
          <div className={stageClass}>
            <div className="sleeve-wrap">
              <div className="vinyl" aria-hidden="true">
                <div className="vinyl-spin">
                  <div className="vinyl-hole" />
                </div>
              </div>
              <div className="sleeve">
                <div className="sleeve-orange" style={{ background: `linear-gradient(90deg, rgba(200,109,45,0.12), ${accent})` }} />
                <div className="sleeve-copy">
                  <strong>SIDE B</strong>
                  <span>
                    {t.pressingNo} #{result?.pressing_no ?? "0001"}
                  </span>
                  <div className="sleeve-rule" />
                </div>
              </div>
            </div>
          </div>

          <div className="panel">
            {!result ? (
              <>
                <p className="kicker">{t.heroKicker}</p>
                <h2>{t.heroTitle}</h2>
                <p className="lede">{t.heroBody}</p>
                <SongForm
                  songs={songs}
                  labels={t}
                  onChange={updateSong}
                />
                <p className="kicker" style={{ marginTop: 18 }}>
                  {t.presetsLabel}
                </p>
                <div className="preset-row">
                  {PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      className={`chip${presetId === preset.id ? " active" : ""}`}
                      onClick={() => applyPreset(preset.id)}
                    >
                      {lang === "zh" ? preset.name_zh : preset.name_en}
                    </button>
                  ))}
                </div>
                <div className="tone-block">
                  <p className="kicker">{t.toneLabel}</p>
                  <div className="tone-row">
                    <button
                      type="button"
                      className={`tone${tone === "roast" ? " active" : ""}`}
                      onClick={() => setTone("roast")}
                    >
                      {t.roast}
                      <small>{t.roastHint}</small>
                    </button>
                    <button
                      type="button"
                      className={`tone${tone === "poetic" ? " active" : ""}`}
                      onClick={() => setTone("poetic")}
                    >
                      {t.poetic}
                      <small>{t.poeticHint}</small>
                    </button>
                  </div>
                </div>
                {error ? (
                  <p className="error" role="alert">
                    {localizeError(error, lang)}
                  </p>
                ) : null}
                <button className="primary press-btn" type="button" onClick={onPress} disabled={busy}>
                  {busy ? t.pressing : t.press}
                </button>
              </>
            ) : (
              <ResultPanel
                lang={lang}
                labels={t}
                result={result}
                songs={songs}
                persona={persona}
                review={review}
                error={localizeError(error, lang)}
                exporting={exporting}
                onDownload={onDownload}
                onShare={() => shareOnX(result)}
                onAgain={() => {
                  setResult(null);
                  setError(null);
                }}
              />
            )}
          </div>
        </section>

        {result ? (
          <section className="result">
            <div className="persona-card">
              <div className="persona-head">
                <span className="house-icon" />
                {persona.toUpperCase()}
              </div>
              <div className="wave" aria-hidden="true">
                <span />
                <span />
                <span />
              </div>
            </div>
          </section>
        ) : null}

        <section className="shelf">
          <p className="kicker">{t.shelfTitle}</p>
          {shelf.length === 0 ? (
            <p className="lede">{t.shelfEmpty}</p>
          ) : (
            <div className="shelf-grid">
              {shelf.map((item) => (
                <article className="shelf-card" key={item.id}>
                  <div className="mini-sleeve">
                    B
                    <i style={{ background: item.result.accent_color }} />
                  </div>
                  <div>
                    <h3>{lang === "zh" ? item.result.persona_title_zh : item.result.persona_title}</h3>
                    <p>
                      {item.result.album_title} · #{item.result.pressing_no}
                    </p>
                  </div>
                  <div className="shelf-actions">
                    <button className="ghost" type="button" onClick={() => revisit(item)}>
                      {t.shelfOpen}
                    </button>
                    <button
                      className="ghost"
                      type="button"
                      onClick={() => setShelf(removeFromShelf(item.id))}
                    >
                      {t.shelfRemove}
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>

        <p className="footer-note">{t.shopHours}</p>
      </div>
    </>
  );
}

function SongForm({
  songs,
  labels,
  onChange,
}: {
  songs: SongInput[];
  labels: (typeof copy)[Lang];
  onChange: (index: number, field: keyof SongInput, value: string) => void;
}) {
  return (
    <div>
      <p className="kicker">{labels.songsLabel}</p>
      <div className="song-grid">
        {songs.map((song, index) => (
          <div className="song-row" key={index}>
            <span className="song-index">0{index + 1}</span>
            <div className="song-fields">
              <input
                value={song.title}
                placeholder={labels.titlePlaceholder}
                onChange={(event) => onChange(index, "title", event.target.value)}
                autoComplete="off"
              />
              <input
                value={song.artist}
                placeholder={labels.artistPlaceholder}
                onChange={(event) => onChange(index, "artist", event.target.value)}
                autoComplete="off"
              />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function ResultPanel({
  lang,
  labels,
  result,
  songs,
  persona,
  review,
  error,
  exporting,
  onDownload,
  onShare,
  onAgain,
}: {
  lang: Lang;
  labels: (typeof copy)[Lang];
  result: PressResult;
  songs: SongInput[];
  persona: string;
  review: string;
  error: string | null;
  exporting: boolean;
  onDownload: () => void;
  onShare: () => void;
  onAgain: () => void;
}) {
  return (
    <>
      <p className="kicker">{labels.resultKicker}</p>
      <h2>{persona}</h2>
      <p className="lede">
        {labels.album}: {result.album_title} · {labels.pressingNo} #{result.pressing_no}
      </p>
      <div className="meta-row">
        {result.genre_tags.map((tag) => (
          <span className="tag" key={tag}>
            {tag}
          </span>
        ))}
      </div>
      <p className="kicker">{labels.review}</p>
      <p className="review">{review}</p>
      <p className="kicker" style={{ marginTop: 18 }}>
        {labels.inputSongs}
      </p>
      <p className="review">
        {songs.map((song) => `${song.title} — ${song.artist}`).join("  ·  ")}
      </p>
      <p className="kicker" style={{ marginTop: 18 }}>
        {labels.gems}
      </p>
      <p className="lede">{labels.gemsHint}</p>
      <div className="gems">
        {result.hidden_gems.map((gem) => (
          <article className="gem" key={`${gem.title}-${gem.artist}`}>
            <h3>{gem.title}</h3>
            <p>
              {gem.artist} — {lang === "zh" ? gem.why_zh : gem.why_en}
            </p>
            <div className="gem-actions">
              <a href={gem.spotify_url} target="_blank" rel="noreferrer">
                {labels.spotify}
              </a>
              <a href={gem.youtube_url} target="_blank" rel="noreferrer">
                {labels.youtube}
              </a>
            </div>
          </article>
        ))}
      </div>
      {error ? (
        <p className="error" role="alert">
          {error}
        </p>
      ) : null}
      <div className="action-row" style={{ marginTop: 18 }}>
        <button className="download" type="button" onClick={onDownload} disabled={exporting}>
          {labels.download}
        </button>
        <button className="share" type="button" onClick={onShare}>
          {labels.share}
        </button>
        <button className="ghost" type="button" onClick={onAgain}>
          {labels.pressAgain}
        </button>
      </div>
    </>
  );
}
