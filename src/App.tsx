import { useEffect, useMemo, useRef, useState } from "react";
import type { HiddenGem, PressResult, PreviewResponse, ShelfItem, SongInput, Tone } from "../shared/press";
import {
  codeToTone,
  displayNickname,
  encodeInvite,
  hasInviteSnapshot,
  inviteFromPress,
  snapshotAccent,
  songsFromInvite,
  type SplitInviteV1,
  type SplitResult,
} from "../shared/split";
import { fetchPreview, pressSplit, pressVinyl } from "./api";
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
import {
  albumTitle,
  genreTags,
  personaTitle,
  relationTitle,
  reviewText,
  splitAlbumTitle,
  splitGenreTags,
  splitHook,
  splitReviewText,
} from "./display";
import { copy, fillCopy, type Lang } from "./i18n";
import {
  clearHash,
  copyText,
  inviteUrl,
  parseInviteRoute,
  setHash,
  shareOrCopy,
  splitResultHash,
  subscribeHash,
  type InviteRoute,
} from "./invite";
import { formatClock, stopPlayback, usePlayer } from "./player";
import { downloadPoster, renderPoster, renderSplitPoster, shareOnX, shareSplitOnX } from "./poster";
import { PRESETS } from "./presets";
import { addToShelf, loadShelf, removeFromShelf, shelfKind } from "./storage";

const EMPTY_SONGS: SongInput[] = [
  { title: "", artist: "" },
  { title: "", artist: "" },
  { title: "", artist: "" },
];

function songsReady(songs: SongInput[]): boolean {
  return songs.every((song) => song.title.trim() && song.artist.trim());
}

function trimmedSongs(songs: SongInput[]): SongInput[] {
  return songs.map((song) => ({ title: song.title.trim(), artist: song.artist.trim() }));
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

function MiniRecord({
  accent,
  pressingNo,
  split,
}: {
  accent: string;
  pressingNo: string;
  split?: boolean;
}) {
  return (
    <div className="mini-record" aria-hidden="true">
      <div className={`mini-vinyl${split ? " is-split" : ""}`} style={{ ["--accent" as string]: accent }}>
        <i />
      </div>
      <div className="mini-sleeve">
        <span>{split ? "A×B" : "B"}</span>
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

function useInviteRoute(): InviteRoute {
  const [route, setRoute] = useState<InviteRoute>(() =>
    typeof window === "undefined" ? { kind: "home" } : parseInviteRoute(),
  );

  useEffect(() => {
    const sync = () => setRoute(parseInviteRoute());
    sync();
    return subscribeHash(sync);
  }, []);

  return route;
}

export default function App() {
  const [lang, setLang] = useState<Lang>("en");
  const t = copy[lang];
  const route = useInviteRoute();
  const [songs, setSongs] = useState<SongInput[]>(EMPTY_SONGS);
  const [songsB, setSongsB] = useState<SongInput[]>(EMPTY_SONGS);
  const [tone, setTone] = useState<Tone>("poetic");
  const [presetId, setPresetId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [pressStep, setPressStep] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [result, setResult] = useState<PressResult | null>(null);
  const [splitResult, setSplitResult] = useState<SplitResult | null>(null);
  const [shelf, setShelf] = useState<ShelfItem[]>(() => loadShelf());
  const [exporting, setExporting] = useState(false);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteName, setInviteName] = useState("");
  const [sideBName, setSideBName] = useState("");
  const [copied, setCopied] = useState(false);
  const [inviteSleeve, setInviteSleeve] = useState<PressResult | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const splitMemory = useRef(new Map<string, SplitResult>());
  const player = usePlayer();
  const sound = useSoundPrefs();
  const inviteMode = route.kind === "invite";
  const splitMode = route.kind === "split";
  const activeGems = splitResult?.shared_gems ?? result?.hidden_gems ?? null;
  const previews = useGemPreviews(activeGems, lang);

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
    if (!result && !splitResult && !inviteMode) return;
    const compact = window.matchMedia("(max-width: 1023px)").matches;
    if (!compact) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    panelRef.current?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
  }, [result, splitResult, inviteMode]);

  useEffect(() => {
    stopPlayback();
    if ((result || splitResult) && isAudioUnlocked() && getSoundPrefs().enabled) {
      playNeedleDrop();
    }
  }, [result, splitResult]);

  useEffect(() => {
    if (route.kind !== "invalid") return;
    setNotice(t.inviteUnreadable);
    setResult(null);
    setSplitResult(null);
    clearHash("replace");
  }, [route.kind, t.inviteUnreadable]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), 4200);
    return () => window.clearTimeout(timer);
  }, [notice]);

  useEffect(() => {
    if (route.kind !== "invite") {
      setInviteSleeve(null);
      return;
    }
    setSongs(songsFromInvite(route.inviteA));
    setSongsB(EMPTY_SONGS);
    setSideBName("");
    setPresetId(null);
    setTone(codeToTone(route.inviteA.o));
    setResult(null);
    setSplitResult(null);
    setError(null);
    setInviteOpen(false);

    if (hasInviteSnapshot(route.inviteA)) {
      setInviteSleeve({
        persona_title: route.inviteA.e || "Side A",
        persona_title_zh: route.inviteA.z || route.inviteA.e || "A 面",
        album_title: route.inviteA.l || "Side A",
        album_title_zh: route.inviteA.m || route.inviteA.l || "A 面",
        pressing_no: route.inviteA.c || "----",
        genre_tags: ["late-night", "invite", "side-a"],
        accent_color: snapshotAccent(route.inviteA),
        review_en: "",
        review_zh: "",
        hidden_gems: [],
      });
      return;
    }

    let cancelled = false;
    setInviteSleeve(null);
    void pressVinyl({
      songs: songsFromInvite(route.inviteA),
      tone: codeToTone(route.inviteA.o),
    })
      .then((pressed) => {
        if (!cancelled) setInviteSleeve(pressed);
      })
      .catch(() => {
        if (!cancelled) setInviteSleeve(null);
      });
    return () => {
      cancelled = true;
    };
  }, [route]);

  useEffect(() => {
    if (route.kind !== "split") return;
    const key = `${route.payloadA}|${route.payloadB}|${route.inviteB.o || route.inviteA.o}`;
    const cached = splitMemory.current.get(key);
    setSongs(songsFromInvite(route.inviteA));
    setSongsB(songsFromInvite(route.inviteB));
    setTone(codeToTone(route.inviteB.o || route.inviteA.o));
    setResult(null);
    setError(null);
    setInviteOpen(false);

    if (cached) {
      setSplitResult(cached);
      return;
    }

    let cancelled = false;
    setBusy(true);
    setSplitResult(null);
    void pressSplit({
      a: {
        name: route.inviteA.n,
        songs: songsFromInvite(route.inviteA),
      },
      b: {
        name: route.inviteB.n,
        songs: songsFromInvite(route.inviteB),
      },
      tone: codeToTone(route.inviteB.o || route.inviteA.o),
    })
      .then((pressed) => {
        if (cancelled) return;
        splitMemory.current.set(key, pressed);
        setSplitResult(pressed);
        const item: ShelfItem = {
          id: crypto.randomUUID(),
          pressedAt: new Date().toISOString(),
          tone: codeToTone(route.inviteB.o || route.inviteA.o),
          kind: "split",
          songs: songsFromInvite(route.inviteA),
          songsB: songsFromInvite(route.inviteB),
          nameA: route.inviteA.n,
          nameB: route.inviteB.n,
          partnerName: route.inviteB.n || route.inviteA.n,
          compatibility: pressed.compatibility_score,
          result: {
            persona_title: pressed.relation_title,
            persona_title_zh: pressed.relation_title_zh,
            album_title: pressed.album_title,
            album_title_zh: pressed.album_title_zh,
            pressing_no: pressed.pressing_no,
            genre_tags: pressed.genre_tags,
            genre_tags_zh: pressed.genre_tags_zh,
            accent_color: pressed.accent_color,
            review_en: pressed.review_en,
            review_zh: pressed.review_zh,
            hidden_gems: pressed.shared_gems,
          },
          splitResult: pressed,
          payloadA: route.payloadA,
          payloadB: route.payloadB,
        };
        setShelf(addToShelf(item));
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : t.errorGeneric);
      })
      .finally(() => {
        if (!cancelled) setBusy(false);
      });

    return () => {
      cancelled = true;
    };
  }, [route, t.errorGeneric]);

  const accent =
    splitResult?.accent_color ??
    inviteSleeve?.accent_color ??
    result?.accent_color ??
    (route.kind === "invite" ? snapshotAccent(route.inviteA) : "#C86D2D");
  const accentA =
    route.kind === "invite" || route.kind === "split" ? snapshotAccent(route.inviteA, accent) : accent;
  const persona = result ? personaTitle(result, lang) : inviteSleeve ? personaTitle(inviteSleeve, lang) : "SIDE B";
  const album = result ? albumTitle(result, lang) : inviteSleeve ? albumTitle(inviteSleeve, lang) : "";
  const review = result ? reviewText(result, lang) : "";
  const nameA =
    route.kind === "invite" || route.kind === "split"
      ? displayNickname(route.inviteA.n, lang, "a")
      : displayNickname(inviteName, lang, "a");
  const nameB =
    route.kind === "split" ? displayNickname(route.inviteB.n, lang, "b") : displayNickname(sideBName, lang, "b");

  const stageClass = useMemo(() => {
    const playing = player.playing ? " is-playing" : "";
    if (busy) return `stage is-pressing${playing}`;
    if (result || splitResult || splitMode) return `stage is-pressed${playing}`;
    if (inviteMode) return `stage is-invite${playing}`;
    return `stage${playing}`;
  }, [busy, result, splitResult, splitMode, inviteMode, player.playing]);

  function updateSong(index: number, field: keyof SongInput, value: string) {
    setPresetId(null);
    setSongs((current) => current.map((song, i) => (i === index ? { ...song, [field]: value } : song)));
  }

  function updateSongB(index: number, field: keyof SongInput, value: string) {
    setPresetId(null);
    setSongsB((current) => current.map((song, i) => (i === index ? { ...song, [field]: value } : song)));
  }

  function applyPreset(id: string, target: "a" | "b" = "a") {
    const preset = PRESETS.find((item) => item.id === id);
    if (!preset) return;
    setPresetId(id);
    const next = preset.songs.map((song) => ({ ...song }));
    if (target === "b") setSongsB(next);
    else setSongs(next);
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
        songs: trimmedSongs(songs),
        tone,
      });
      setResult(pressed);
      const item: ShelfItem = {
        id: crypto.randomUUID(),
        pressedAt: new Date().toISOString(),
        tone,
        kind: "solo",
        songs: trimmedSongs(songs),
        result: pressed,
      };
      setShelf(addToShelf(item));
    } catch (err) {
      setError(err instanceof Error ? err.message : t.errorGeneric);
    } finally {
      setBusy(false);
    }
  }

  async function onPressSplit() {
    if (route.kind !== "invite") return;
    unlockAudio();
    stopPlayback();
    if (sound.enabled) playNeedleDrop();
    if (!songsReady(songsB)) {
      setError("needSongs");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const inviteB = inviteFromPress({
        songs: trimmedSongs(songsB),
        tone,
        nickname: sideBName,
      });
      const payloadB = encodeInvite(inviteB);
      const pressed = await pressSplit({
        a: { name: route.inviteA.n, songs: songsFromInvite(route.inviteA) },
        b: { name: inviteB.n, songs: songsFromInvite(inviteB) },
        tone,
      });
      const key = `${route.payloadA}|${payloadB}|${inviteB.o}`;
      splitMemory.current.set(key, pressed);
      setSplitResult(pressed);
      setHash(splitResultHash(route.payloadA, payloadB));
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

  async function onDownloadSplit() {
    if (!splitResult || route.kind !== "split") return;
    setExporting(true);
    try {
      const blob = await renderSplitPoster({
        result: splitResult,
        songsA: songsFromInvite(route.inviteA),
        songsB: songsFromInvite(route.inviteB),
        nameA,
        nameB,
        accentA,
        lang,
      });
      downloadPoster(blob, splitResult.pressing_no);
    } catch (err) {
      setError(err instanceof Error ? err.message : t.errorGeneric);
    } finally {
      setExporting(false);
    }
  }

  function currentInvite(): SplitInviteV1 | null {
    if (!result) return null;
    return inviteFromPress({
      songs: trimmedSongs(songs),
      tone,
      nickname: inviteName,
      snapshot: {
        persona_title: result.persona_title,
        persona_title_zh: result.persona_title_zh,
        album_title: result.album_title,
        album_title_zh: result.album_title_zh,
        pressing_no: result.pressing_no,
        accent_color: result.accent_color,
      },
    });
  }

  async function onCopyInvite() {
    const invite = currentInvite();
    if (!invite) return;
    const ok = await copyText(inviteUrl(invite));
    setCopied(ok);
    if (ok) window.setTimeout(() => setCopied(false), 1800);
  }

  async function onShareInvite() {
    const invite = currentInvite();
    if (!invite) return;
    const url = inviteUrl(invite);
    const outcome = await shareOrCopy({
      url,
      title: t.inviteTitle,
      text: t.inviteSomeone,
    });
    if (outcome === "copied") {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    }
  }

  function resetHome() {
    stopPlayback();
    setResult(null);
    setSplitResult(null);
    setError(null);
    setInviteOpen(false);
    setSongs(EMPTY_SONGS);
    setSongsB(EMPTY_SONGS);
    setPresetId(null);
    clearHash("push");
  }

  function revisit(item: ShelfItem) {
    stopPlayback();
    setError(null);
    setInviteOpen(false);
    if (shelfKind(item) === "split" && item.payloadA && item.payloadB) {
      setHash(splitResultHash(item.payloadA, item.payloadB));
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }
    clearHash("replace");
    setSplitResult(null);
    setSongs(item.songs);
    setTone(item.tone);
    setResult(item.result);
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

  const sleevePressed = Boolean(result || splitResult || inviteMode || splitMode);
  const obiLabel = splitMode ? "A × B" : inviteMode ? t.sideA : "SIDE B";
  const obiNo = splitResult
    ? `#${splitResult.pressing_no}`
    : result
      ? `#${result.pressing_no}`
      : inviteSleeve?.pressing_no && inviteSleeve.pressing_no !== "----"
        ? `#${inviteSleeve.pressing_no}`
        : inviteMode
          ? t.sideBAwaiting
          : splitMode
            ? t.splitKicker
            : "READY";

  return (
    <>
      <div className="grain" aria-hidden="true" />
      {notice ? (
        <div className="toast" role="status">
          {notice}
        </div>
      ) : null}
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

        {inviteMode ? (
          <p className="invite-banner" role="status">
            {fillCopy(t.inviteBanner, { name: nameA })}
          </p>
        ) : null}

        <section className="hero">
          <div className={stageClass}>
            <div className="sleeve-wrap">
              <div className="vinyl" aria-hidden="true">
                <div className="vinyl-spin">
                  <div
                    className={`vinyl-label${splitResult || splitMode ? " is-split" : ""}${inviteMode ? " is-waiting" : ""}`}
                    style={{
                      ["--accent" as string]: accent,
                      ["--accent-a" as string]: accentA,
                      ["--accent-b" as string]: splitResult?.accent_color ?? accent,
                    }}
                  />
                  {splitResult ? <div className="vinyl-score">{splitResult.compatibility_score}%</div> : null}
                  <div className="vinyl-hole" />
                </div>
              </div>
              {inviteMode ? <div className="vinyl-blank" aria-hidden="true" /> : null}
              <div className={`tonearm${player.playing ? " is-playing" : ""}`} aria-hidden="true">
                <span className="tonearm-pivot" />
                <span className="tonearm-arm" />
                <span className="tonearm-head" />
              </div>
              <div className={`sleeve${sleevePressed ? " is-pressed" : ""}`}>
                <div className="sleeve-grain" />
                <div className="sleeve-obi" aria-hidden="true">
                  <span className="obi-jp">{t.nightSign}</span>
                  <span className="obi-en">{obiLabel}</span>
                  <span className="obi-no">{obiNo}</span>
                </div>
                <div
                  className="sleeve-accent"
                  style={{ background: `linear-gradient(90deg, rgba(200,109,45,0.08), ${accent})` }}
                />
                <div className="sleeve-copy">
                  {splitResult ? (
                    <>
                      <em>{relationTitle(splitResult, lang)}</em>
                      <strong>{splitAlbumTitle(splitResult, lang)}</strong>
                      <span>
                        {t.pressingNo} #{splitResult.pressing_no}
                      </span>
                    </>
                  ) : splitMode ? (
                    <>
                      <em>{t.splitKicker}</em>
                      <strong>SIDE A × SIDE B</strong>
                      <span>{busy ? t.pressSteps[pressStep] : t.errorGeneric}</span>
                    </>
                  ) : inviteMode ? (
                    <>
                      <em>{inviteSleeve ? personaTitle(inviteSleeve, lang) : t.sideA}</em>
                      <strong>{inviteSleeve ? albumTitle(inviteSleeve, lang) : t.waitingSleeve}</strong>
                      <span>{t.sideBAwaiting}</span>
                    </>
                  ) : result ? (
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
            {splitMode ? (
              splitResult && route.kind === "split" ? (
                <SplitResultPanel
                  lang={lang}
                  labels={t}
                  result={splitResult}
                  songsA={songsFromInvite(route.inviteA)}
                  songsB={songsFromInvite(route.inviteB)}
                  nameA={nameA}
                  nameB={nameB}
                  error={localizeError(error, lang)}
                  exporting={exporting}
                  previews={previews}
                  player={player}
                  onDownload={onDownloadSplit}
                  onShare={() => shareSplitOnX(splitResult, lang, window.location.href)}
                  onOwnSideA={resetHome}
                />
              ) : (
                <>
                  <p className="kicker">{t.splitKicker}</p>
                  <h2>{busy ? t.pressSteps[pressStep] : t.errorGeneric}</h2>
                  {error ? (
                    <p className="error" role="alert">
                      {localizeError(error, lang)}
                    </p>
                  ) : null}
                </>
              )
            ) : inviteMode && route.kind === "invite" ? (
              <>
                <p className="kicker">{t.sideB}</p>
                <h2>{t.yourSideB}</h2>
                <p className="lede">{t.theirSongs}</p>
                <ol className="invite-tracklist">
                  {songsFromInvite(route.inviteA).map((song) => (
                    <li key={`${song.title}-${song.artist}`}>
                      {song.title} — {song.artist}
                    </li>
                  ))}
                </ol>
                <label className="nick-field">
                  <span>{t.bNicknameLabel}</span>
                  <input
                    value={sideBName}
                    maxLength={16}
                    placeholder={t.nicknamePlaceholder}
                    onChange={(event) => setSideBName(event.target.value)}
                    autoComplete="off"
                  />
                </label>
                <SongForm songs={songsB} labels={t} onChange={updateSongB} />
                <p className="kicker presets-kicker">{t.presetsLabel}</p>
                <div className="preset-row">
                  {PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      className={`chip${presetId === preset.id ? " active" : ""}`}
                      onClick={() => applyPreset(preset.id, "b")}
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
                <button className="primary press-btn" type="button" onClick={onPressSplit} disabled={busy}>
                  {busy ? t.pressSteps[pressStep] : t.pressSplit}
                </button>
              </>
            ) : !result ? (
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
                onInvite={() => setInviteOpen(true)}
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
              {shelf.map((item) => {
                const split = shelfKind(item) === "split";
                const splitMeta = item.splitResult;
                return (
                  <article className="shelf-card" key={item.id}>
                    <MiniRecord
                      accent={splitMeta?.accent_color ?? item.result.accent_color}
                      pressingNo={splitMeta?.pressing_no ?? item.result.pressing_no}
                      split={split}
                    />
                    <div>
                      <h3>
                        {split && splitMeta
                          ? relationTitle(splitMeta, lang)
                          : personaTitle(item.result, lang)}
                      </h3>
                      <p>
                        {split && splitMeta
                          ? `${splitAlbumTitle(splitMeta, lang)} · ${fillCopy(t.splitShelfMeta, {
                              score: splitMeta.compatibility_score,
                              name: displayNickname(item.partnerName || item.nameB, lang, "b"),
                            })}`
                          : `${albumTitle(item.result, lang)} · #${item.result.pressing_no}`}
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
                );
              })}
            </div>
          )}
        </section>

        <p className="footer-note">{t.shopHours}</p>
      </div>

      {inviteOpen && result ? (
        <div className="modal-backdrop" role="presentation" onClick={() => setInviteOpen(false)}>
          <div
            className="invite-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="invite-title"
            onClick={(event) => event.stopPropagation()}
          >
            <p className="kicker">{t.splitKicker}</p>
            <h2 id="invite-title">{t.inviteTitle}</h2>
            <p className="lede">{t.inviteBody}</p>
            <label className="nick-field">
              <span>{t.nicknameLabel}</span>
              <input
                value={inviteName}
                maxLength={16}
                placeholder={t.nicknamePlaceholder}
                onChange={(event) => setInviteName(event.target.value)}
                autoComplete="off"
              />
            </label>
            <p className="privacy-note">{t.invitePrivacy}</p>
            <div className="action-row">
              <button className="primary" type="button" onClick={() => void onCopyInvite()}>
                {copied ? t.copied : t.copyLink}
              </button>
              <button className="share" type="button" onClick={() => void onShareInvite()}>
                {t.nativeShare}
              </button>
              <button className="ghost" type="button" onClick={() => setInviteOpen(false)}>
                {t.close}
              </button>
            </div>
          </div>
        </div>
      ) : null}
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

function GemList({
  gems,
  lang,
  labels,
  previews,
  player,
}: {
  gems: HiddenGem[];
  lang: Lang;
  labels: (typeof copy)[Lang];
  previews: Record<string, PreviewResponse | "loading">;
  player: ReturnType<typeof usePlayer>;
}) {
  const anyPreview = gems.some((gem) => {
    const preview = previews[gemTrackId(gem)];
    return preview && preview !== "loading" && preview.found;
  });

  return (
    <>
      <div className="gems">
        {gems.map((gem) => {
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
    </>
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
  onInvite,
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
  onInvite: () => void;
  onAgain: () => void;
}) {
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
      <button className="primary press-btn invite-cta" type="button" onClick={onInvite}>
        {labels.inviteSomeone}
      </button>
      <p className="kicker section-gap">{labels.review}</p>
      <p className="review">{review}</p>
      <p className="kicker section-gap">{labels.inputSongs}</p>
      <p className="review">{songs.map((song) => `${song.title} — ${song.artist}`).join("  ·  ")}</p>
      <p className="kicker section-gap">{labels.gems}</p>
      <p className="lede">{labels.gemsHint}</p>
      <GemList gems={result.hidden_gems} lang={lang} labels={labels} previews={previews} player={player} />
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

function SplitResultPanel({
  lang,
  labels,
  result,
  songsA,
  songsB,
  nameA,
  nameB,
  error,
  exporting,
  previews,
  player,
  onDownload,
  onShare,
  onOwnSideA,
}: {
  lang: Lang;
  labels: (typeof copy)[Lang];
  result: SplitResult;
  songsA: SongInput[];
  songsB: SongInput[];
  nameA: string;
  nameB: string;
  error: string | null;
  exporting: boolean;
  previews: Record<string, PreviewResponse | "loading">;
  player: ReturnType<typeof usePlayer>;
  onDownload: () => void;
  onShare: () => void;
  onOwnSideA: () => void;
}) {
  return (
    <>
      <p className="kicker">{labels.splitKicker}</p>
      <p className="compat-hero">
        {result.compatibility_score}
        <span>%</span>
      </p>
      <p className="compat-label">{labels.compatibility}</p>
      <h2>{relationTitle(result, lang)}</h2>
      <p className="lede">
        {splitAlbumTitle(result, lang)} · {labels.pressingNo} #{result.pressing_no}
      </p>
      <blockquote className="pull-quote">“{splitHook(result, lang)}”</blockquote>
      <div className="meta-row">
        {splitGenreTags(result, lang).map((tag) => (
          <span className="tag" key={tag}>
            {tag}
          </span>
        ))}
      </div>
      <div className="split-tracks">
        <section>
          <p className="kicker">
            {labels.sideA} · {nameA}
          </p>
          <ol>
            {songsA.map((song) => (
              <li key={`a-${song.title}-${song.artist}`}>
                {song.title} — {song.artist}
              </li>
            ))}
          </ol>
        </section>
        <section>
          <p className="kicker">
            {labels.sideB} · {nameB}
          </p>
          <ol>
            {songsB.map((song) => (
              <li key={`b-${song.title}-${song.artist}`}>
                {song.title} — {song.artist}
              </li>
            ))}
          </ol>
        </section>
      </div>
      <p className="kicker section-gap">{labels.jointReview}</p>
      <p className="review">{splitReviewText(result, lang)}</p>
      <p className="kicker section-gap">{labels.sharedGems}</p>
      <p className="lede">{labels.sharedGemsHint}</p>
      <GemList gems={result.shared_gems} lang={lang} labels={labels} previews={previews} player={player} />
      {error ? (
        <p className="error" role="alert">
          {error}
        </p>
      ) : null}
      <div className="action-row result-actions">
        <button className="download" type="button" onClick={onDownload} disabled={exporting}>
          {labels.downloadSplit}
        </button>
        <button className="share" type="button" onClick={onShare}>
          {labels.share}
        </button>
        <button className="ghost" type="button" onClick={onOwnSideA}>
          {labels.pressOwnSideA}
        </button>
      </div>
    </>
  );
}
