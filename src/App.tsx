import { useEffect, useMemo, useRef, useState } from "react";
import type { HiddenGem, PressResult, PreviewResponse, ShelfItem, SongInput, Tone } from "../shared/press";
import { fetchPreview, pressVinyl } from "./api";
import {
  getSoundPrefs,
  isAudioUnlocked,
  playNeedleDrop,
  setCrackleEnabled,
  setSoundEnabled,
  subscribeSoundPrefs,
  unlockAudio,
  type SoundPrefs,
} from "./audio";
import { albumTitle, genreTags, personaTitle, reviewText } from "./display";
import { copy, type Lang } from "./i18n";
import { formatClock, stopPlayback, usePlayer } from "./player";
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

function gemTrackId(gem: HiddenGem): string {
  return `${gem.title}::${gem.artist}`;
}

function MiniRecord({ accent, pressingNo }: { accent: string; pressingNo: string }) {
  return (
    <div className="mini-record" aria-hidden="true">
      <div className="mini-vinyl" style={{ ["--accent" as string]: accent }}>
        <i />
      </div>
      <div className="mini-sleeve">
        <span>B</span>
        <em>#{pressingNo}</em>
        <b style={{ background: accent }} />
      </div>
    </div>
  );
}

function useSoundPrefs(): SoundPrefs {
  const [prefs, setPrefs] = useState<SoundPrefs>(() => getSoundPrefs());
  useEffect(() => subscribeSoundPrefs(setPrefs), []);
  return prefs;
}

function useGemPreviews(gems: HiddenGem[] | null, lang: Lang): Record<string, PreviewResponse | "loading"> {
  const [previews, setPreviews] = useState<Record<string, PreviewResponse | "loading">>({});

  useEffect(() => {
    if (!gems || gems.length === 0) {
      setPreviews({});
      return;
    }

    let cancelled = false;
    const loading: Record<string, "loading"> = {};
    for (const gem of gems) loading[gemTrackId(gem)] = "loading";
    setPreviews(loading);

    void (async () => {
      for (const gem of gems) {
        const id = gemTrackId(gem);
        const result = await fetchPreview(gem.title, gem.artist, lang);
        if (cancelled) return;
        setPreviews((current) => ({ ...current, [id]: result }));
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [gems, lang]);

  return previews;
}

export default function App() {
  const [lang, setLang] = useState<Lang>("en");
  const t = copy[lang];
  const [songs, setSongs] = useState<SongInput[]>(EMPTY_SONGS);
  const [tone, setTone] = useState<Tone>("poetic");
  const [presetId, setPresetId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [pressStep, setPressStep] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<PressResult | null>(null);
  const [shelf, setShelf] = useState<ShelfItem[]>(() => loadShelf());
  const [exporting, setExporting] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);
  const player = usePlayer();
  const sound = useSoundPrefs();
  const previews = useGemPreviews(result?.hidden_gems ?? null, lang);

  useEffect(() => {
    document.documentElement.lang = lang === "zh" ? "zh-CN" : "en";
    document.title =
      lang === "zh" ? "SideB — 你歌单里藏起来的那一面" : "SideB — The hidden side of your playlist";
  }, [lang]);

  useEffect(() => {
    if (!busy) {
      setPressStep(0);
      return;
    }
    const timer = window.setInterval(() => {
      setPressStep((step) => (step + 1) % t.pressSteps.length);
    }, 1800);
    return () => window.clearInterval(timer);
  }, [busy, t.pressSteps.length]);

  useEffect(() => {
    if (!result) return;
    const compact = window.matchMedia("(max-width: 1023px)").matches;
    if (!compact) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    panelRef.current?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
  }, [result]);

  useEffect(() => {
    stopPlayback();
    if (result && isAudioUnlocked() && getSoundPrefs().enabled) {
      playNeedleDrop();
    }
  }, [result]);

  const accent = result?.accent_color ?? "#C86D2D";
  const persona = result ? personaTitle(result, lang) : "SIDE B";
  const album = result ? albumTitle(result, lang) : "";
  const review = result ? reviewText(result, lang) : "";

  const stageClass = useMemo(() => {
    const playing = player.playing ? " is-playing" : "";
    if (busy) return `stage is-pressing${playing}`;
    if (result) return `stage is-pressed${playing}`;
    return `stage${playing}`;
  }, [busy, result, player.playing]);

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
    unlockAudio();
    stopPlayback();
    if (sound.enabled) playNeedleDrop();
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
    stopPlayback();
    setSongs(item.songs);
    setTone(item.tone);
    setResult(item.result);
    setError(null);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function toggleSound() {
    unlockAudio();
    setSoundEnabled(!sound.enabled);
  }

  function toggleCrackle() {
    unlockAudio();
    setCrackleEnabled(!sound.crackle);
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
          <div className="topbar-controls">
            <button
              className={`sound-toggle${sound.enabled ? " is-on" : ""}`}
              type="button"
              aria-pressed={sound.enabled}
              aria-label={sound.enabled ? t.soundOff : t.soundOn}
              onClick={toggleSound}
            >
              {t.sound}
            </button>
            <button
              className="lang-toggle"
              type="button"
              onClick={() => setLang((current) => (current === "en" ? "zh" : "en"))}
            >
              {t.language}
            </button>
          </div>
        </header>

        <section className="hero">
          <div className={stageClass}>
            <div className="sleeve-wrap">
              <div className="vinyl" aria-hidden="true">
                <div className="vinyl-spin">
                  <div className="vinyl-label" style={{ ["--accent" as string]: accent }} />
                  <div className="vinyl-hole" />
                </div>
              </div>
              <div className={`tonearm${player.playing ? " is-playing" : ""}`} aria-hidden="true">
                <span className="tonearm-pivot" />
                <span className="tonearm-arm" />
                <span className="tonearm-head" />
              </div>
              <div className={`sleeve${result ? " is-pressed" : ""}`}>
                <div className="sleeve-grain" />
                <div className="sleeve-obi" aria-hidden="true">
                  <span className="obi-jp">{t.nightSign}</span>
                  <span className="obi-en">SIDE B</span>
                  <span className="obi-no">{result ? `#${result.pressing_no}` : "READY"}</span>
                </div>
                <div
                  className="sleeve-accent"
                  style={{ background: `linear-gradient(90deg, rgba(200,109,45,0.08), ${accent})` }}
                />
                <div className="sleeve-copy">
                  {result ? (
                    <>
                      <em>{persona}</em>
                      <strong>{album}</strong>
                      <span>
                        {t.pressingNo} #{result.pressing_no}
                      </span>
                    </>
                  ) : (
                    <>
                      <strong>SIDE B</strong>
                      <span>{t.readyToPress}</span>
                    </>
                  )}
                  <div className="sleeve-rule" />
                </div>
              </div>
            </div>
            <div className="deck-controls">
              <button
                className={`crackle-toggle${sound.crackle ? " is-on" : ""}`}
                type="button"
                aria-pressed={sound.crackle}
                aria-label={sound.crackle ? t.crackleOff : t.crackleOn}
                onClick={toggleCrackle}
              >
                {t.crackle}
              </button>
            </div>
            {busy ? (
              <p className="press-status" aria-live="polite">
                {t.pressSteps[pressStep]}
              </p>
            ) : null}
          </div>

          <div className="panel" ref={panelRef}>
            {!result ? (
              <>
                <p className="kicker">{t.heroKicker}</p>
                <h2>{t.heroTitle}</h2>
                <p className="lede">{t.heroBody}</p>
                <SongForm songs={songs} labels={t} onChange={updateSong} />
                <p className="kicker presets-kicker">{t.presetsLabel}</p>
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
                  {busy ? t.pressSteps[pressStep] : t.press}
                </button>
              </>
            ) : (
              <ResultPanel
                lang={lang}
                labels={t}
                result={result}
                songs={songs}
                persona={persona}
                album={album}
                review={review}
                error={localizeError(error, lang)}
                exporting={exporting}
                previews={previews}
                player={player}
                onDownload={onDownload}
                onShare={() => shareOnX(result, lang)}
                onAgain={() => {
                  stopPlayback();
                  setResult(null);
                  setError(null);
                }}
              />
            )}
          </div>
        </section>

        <section className="shelf">
          <p className="kicker">{t.shelfTitle}</p>
          {shelf.length === 0 ? (
            <p className="lede">{t.shelfEmpty}</p>
          ) : (
            <div className="shelf-grid">
              {shelf.map((item) => (
                <article className="shelf-card" key={item.id}>
                  <MiniRecord accent={item.result.accent_color} pressingNo={item.result.pressing_no} />
                  <div>
                    <h3>{personaTitle(item.result, lang)}</h3>
                    <p>
                      {albumTitle(item.result, lang)} · #{item.result.pressing_no}
                    </p>
                  </div>
                  <div className="shelf-actions">
                    <button className="ghost" type="button" onClick={() => revisit(item)}>
                      {t.shelfOpen}
                    </button>
                    <button
                      className="ghost"
                      type="button"
                      onClick={() => {
                        stopPlayback();
                        setShelf(removeFromShelf(item.id));
                      }}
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
  album,
  review,
  error,
  exporting,
  previews,
  player,
  onDownload,
  onShare,
  onAgain,
}: {
  lang: Lang;
  labels: (typeof copy)[Lang];
  result: PressResult;
  songs: SongInput[];
  persona: string;
  album: string;
  review: string;
  error: string | null;
  exporting: boolean;
  previews: Record<string, PreviewResponse | "loading">;
  player: ReturnType<typeof usePlayer>;
  onDownload: () => void;
  onShare: () => void;
  onAgain: () => void;
}) {
  const anyPreview = result.hidden_gems.some((gem) => {
    const preview = previews[gemTrackId(gem)];
    return preview && preview !== "loading" && preview.found;
  });

  return (
    <>
      <p className="kicker">{labels.resultKicker}</p>
      <h2>{persona}</h2>
      <p className="lede">
        {labels.album}: {album} · {labels.pressingNo} #{result.pressing_no}
      </p>
      <div className="meta-row">
        {genreTags(result, lang).map((tag) => (
          <span className="tag" key={tag}>
            {tag}
          </span>
        ))}
      </div>
      <p className="kicker">{labels.review}</p>
      <p className="review">{review}</p>
      <p className="kicker section-gap">{labels.inputSongs}</p>
      <p className="review">{songs.map((song) => `${song.title} — ${song.artist}`).join("  ·  ")}</p>
      <p className="kicker section-gap">{labels.gems}</p>
      <p className="lede">{labels.gemsHint}</p>
      <div className="gems">
        {result.hidden_gems.map((gem) => {
          const id = gemTrackId(gem);
          const preview = previews[id];
          const hit = preview && preview !== "loading" && preview.found ? preview : null;
          const active = player.trackId === id;
          const playing = active && player.playing;
          const progress = active && player.duration > 0 ? Math.min(100, (player.currentTime / player.duration) * 100) : 0;

          return (
            <article className={`gem${active ? " is-active" : ""}`} key={id}>
              <div className="gem-head">
                {hit ? (
                  <button
                    className={`gem-play${playing ? " is-playing" : ""}`}
                    type="button"
                    aria-label={playing ? `${labels.pause} ${gem.title}` : `${labels.play} ${gem.title}`}
                    onClick={() => {
                      unlockAudio();
                      player.toggle({
                        id,
                        title: gem.title,
                        artist: gem.artist,
                        previewUrl: hit.previewUrl,
                        artworkUrl: hit.artworkUrl,
                        trackViewUrl: hit.trackViewUrl,
                      });
                    }}
                  >
                    <span aria-hidden="true">{playing ? "❚❚" : "▶"}</span>
                  </button>
                ) : preview === "loading" ? (
                  <span className="gem-play is-loading" aria-label={labels.previewLoading} />
                ) : null}
                <div className="gem-copy">
                  <h3>{gem.title}</h3>
                  <p>
                    {gem.artist} — {lang === "zh" ? gem.why_zh : gem.why_en}
                  </p>
                </div>
              </div>
              {active ? (
                <div className="gem-progress" aria-hidden="true">
                  <div className="gem-progress-track">
                    <i style={{ width: `${progress}%` }} />
                  </div>
                  <span>
                    {formatClock(player.currentTime)} / {formatClock(player.duration || 30)}
                  </span>
                </div>
              ) : null}
              <div className="gem-actions">
                {hit ? (
                  <button
                    className={`gem-preview-btn${playing ? " is-playing" : ""}`}
                    type="button"
                    onClick={() => {
                      unlockAudio();
                      player.toggle({
                        id,
                        title: gem.title,
                        artist: gem.artist,
                        previewUrl: hit.previewUrl,
                        artworkUrl: hit.artworkUrl,
                        trackViewUrl: hit.trackViewUrl,
                      });
                    }}
                  >
                    {playing ? labels.pause : labels.play}
                  </button>
                ) : preview === "loading" ? (
                  <span className="gem-preview-btn is-loading">{labels.previewLoading}</span>
                ) : null}
                <a href={gem.spotify_url} target="_blank" rel="noreferrer">
                  {labels.spotify}
                </a>
                <a href={gem.youtube_url} target="_blank" rel="noreferrer">
                  {labels.youtube}
                </a>
                {hit?.trackViewUrl ? (
                  <a href={hit.trackViewUrl} target="_blank" rel="noreferrer">
                    {labels.appleMusic}
                  </a>
                ) : null}
              </div>
            </article>
          );
        })}
      </div>
      {anyPreview ? <p className="preview-credit">{labels.previewCredit}</p> : null}
      {error ? (
        <p className="error" role="alert">
          {error}
        </p>
      ) : null}
      <div className="action-row result-actions">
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
