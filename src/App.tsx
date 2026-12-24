import { useEffect, useMemo, useRef, useState } from "react";
import type {
  AccentColor,
  HiddenGem,
  PressResult,
  PreviewResponse,
  ShelfItem,
  SleeveOriginal,
  SongInput,
  Tone,
} from "../shared/press";
import { isSleeveAccent } from "../shared/press";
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
import { CustomizeSleeve, type SleeveDraft } from "./customize";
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
import { addToShelf, loadShelf, removeFromShelf, shelfKind, updateShelfItem } from "./storage";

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
  if (error.includes("Too many title sketches")) return t.titleRateLimited;
  if (error.includes("Too many sleeve prints")) return t.coverRateLimited;
  return error === "Press failed" ? t.errorGeneric : error;
}

function gemTrackId(gem: HiddenGem): string {
  return `${gem.title}::${gem.artist}`;
}

function MiniRecord({
  accent,
  pressingNo,
  split,
  coverImage,
}: {
  accent: string;
  pressingNo: string;
  split?: boolean;
  coverImage?: string;
}) {
  return (
    <div className="mini-record" aria-hidden="true">
      <div className={`mini-vinyl${split ? " is-split" : ""}`} style={{ ["--accent" as string]: accent }}>
        <i />
      </div>
      <div className={`mini-sleeve${coverImage ? " has-cover" : ""}`}>
        {coverImage ? <img src={coverImage} alt="" /> : null}
        <span>{split ? "A×B" : "B"}</span>
        <em>#{pressingNo}</em>
        <b style={{ background: accent }} />
      </div>
    </div>
  );
}

function asAccent(value: string, fallback: AccentColor = "#C86D2D"): AccentColor {
  return isSleeveAccent(value) ? value : fallback;
}

function soloOriginal(result: PressResult): SleeveOriginal {
  return {
    album_title: result.album_title,
    album_title_zh: result.album_title_zh,
    persona_title: result.persona_title,
    persona_title_zh: result.persona_title_zh,
    accent_color: result.accent_color,
  };
}

function splitOriginal(result: SplitResult): SleeveOriginal {
  return {
    album_title: result.album_title,
    album_title_zh: result.album_title_zh,
    persona_title: result.relation_title,
    persona_title_zh: result.relation_title_zh,
    accent_color: result.accent_color,
    relation_title: result.relation_title,
    relation_title_zh: result.relation_title_zh,
  };
}

function songsAsPreviewTracks(songs: SongInput[]): HiddenGem[] {
  return songs.map((song) => ({
    title: song.title,
    artist: song.artist,
    why_en: "",
    why_zh: "",
    spotify_url: `https://open.spotify.com/search/${encodeURIComponent(`${song.title} ${song.artist}`)}`,
    youtube_url: `https://www.youtube.com/results?search_query=${encodeURIComponent(`${song.title} ${song.artist}`)}`,
  }));
}

function trackNumber(index: number): string {
  return String(index).padStart(2, "0");
}

function useSoundPrefs(): SoundPrefs {
  const [prefs, setPrefs] = useState<SoundPrefs>(() => getSoundPrefs());
  useEffect(() => subscribeSoundPrefs(setPrefs), []);
  return prefs;
}

function useGemPreviews(gems: HiddenGem[] | null, lang: Lang): Record<string, PreviewResponse | "loading"> {
  const [previews, setPreviews] = useState<Record<string, PreviewResponse | "loading">>({});
  const previewKey = gems?.map((gem) => gemTrackId(gem)).join("|") ?? "";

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
  }, [previewKey, lang]);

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
  const [coverImage, setCoverImage] = useState<string | null>(null);
  const [originalSleeve, setOriginalSleeve] = useState<SleeveOriginal | null>(null);
  const [activeShelfId, setActiveShelfId] = useState<string | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const splitMemory = useRef(new Map<string, SplitResult>());
  const player = usePlayer();
  const sound = useSoundPrefs();
  const inviteMode = route.kind === "invite";
  const splitMode = route.kind === "split";
  const previewTracks = useMemo(() => {
    if (splitResult) {
      return [...songsAsPreviewTracks(songs), ...songsAsPreviewTracks(songsB), ...splitResult.shared_gems];
    }
    if (result) {
      return [...songsAsPreviewTracks(songs), ...result.hidden_gems];
    }
    return null;
  }, [result, splitResult, songs, songsB]);
  const previews = useGemPreviews(previewTracks, lang);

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
    setCoverImage(null);
    setOriginalSleeve(null);
    setActiveShelfId(null);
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
    setCoverImage(null);
    setOriginalSleeve(null);
    setActiveShelfId(null);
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

    const saved = loadShelf().find(
      (entry) =>
        entry.kind === "split" && entry.payloadA === route.payloadA && entry.payloadB === route.payloadB,
    );

    if (cached) {
      setSplitResult(saved?.splitResult ?? cached);
      setActiveShelfId(saved?.id ?? null);
      setOriginalSleeve(saved?.originalSleeve ?? splitOriginal(saved?.splitResult ?? cached));
      setCoverImage(saved?.coverImage ?? null);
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
        const nextShelf = addToShelf({
          ...item,
          originalSleeve: splitOriginal(pressed),
        });
        setShelf(nextShelf);
        const saved = nextShelf[0];
        setActiveShelfId(saved?.id ?? null);
        setOriginalSleeve(saved?.originalSleeve ?? splitOriginal(pressed));
        if (saved?.splitResult) setSplitResult(saved.splitResult);
        if (saved?.coverImage) {
          setCoverImage(saved.coverImage);
        } else {
          setCoverImage(null);
        }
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
      const original = soloOriginal(pressed);
      setOriginalSleeve(original);
      setCoverImage(null);
      const item: ShelfItem = {
        id: crypto.randomUUID(),
        pressedAt: new Date().toISOString(),
        tone,
        kind: "solo",
        songs: trimmedSongs(songs),
        result: pressed,
        originalSleeve: original,
      };
      const nextShelf = addToShelf(item);
      setShelf(nextShelf);
      setActiveShelfId(nextShelf[0]?.id ?? item.id);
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
      const blob = await renderPoster({ result, songs, lang, coverImage });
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
        coverImage,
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
    setCoverImage(null);
    setOriginalSleeve(null);
    setActiveShelfId(null);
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
    setOriginalSleeve(item.originalSleeve ?? soloOriginal(item.result));
    setCoverImage(item.coverImage ?? null);
    setActiveShelfId(item.id);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function persistSleeve(next: {
    result?: PressResult;
    splitResult?: SplitResult;
    cover?: string | null;
  }) {
    if (!activeShelfId) return;
    const patch: Partial<ShelfItem> = {};
    if (next.result) patch.result = next.result;
    if (next.splitResult) {
      patch.splitResult = next.splitResult;
      patch.result = {
        persona_title: next.splitResult.relation_title,
        persona_title_zh: next.splitResult.relation_title_zh,
        album_title: next.splitResult.album_title,
        album_title_zh: next.splitResult.album_title_zh,
        pressing_no: next.splitResult.pressing_no,
        genre_tags: next.splitResult.genre_tags,
        genre_tags_zh: next.splitResult.genre_tags_zh,
        accent_color: next.splitResult.accent_color,
        review_en: next.splitResult.review_en,
        review_zh: next.splitResult.review_zh,
        hidden_gems: next.splitResult.shared_gems,
      };
    }
    if (next.cover !== undefined) patch.coverImage = next.cover ?? undefined;
    setShelf(updateShelfItem(activeShelfId, patch));
  }

  function applySoloDraft(draft: SleeveDraft) {
    if (!result) return;
    const next: PressResult = {
      ...result,
      album_title: draft.albumTitle,
      album_title_zh: draft.albumTitleZh,
      persona_title: draft.personaTitle,
      persona_title_zh: draft.personaTitleZh,
      accent_color: asAccent(draft.accent, result.accent_color),
    };
    setResult(next);
    persistSleeve({ result: next });
  }

  function applySplitDraft(draft: SleeveDraft) {
    if (!splitResult) return;
    const next: SplitResult = {
      ...splitResult,
      album_title: draft.albumTitle,
      album_title_zh: draft.albumTitleZh,
      relation_title: draft.personaTitle,
      relation_title_zh: draft.personaTitleZh,
      accent_color: asAccent(draft.accent, splitResult.accent_color),
    };
    setSplitResult(next);
    persistSleeve({ splitResult: next });
  }

  function applyCover(cover: { displayUrl: string; thumbUrl: string } | null) {
    setCoverImage(cover?.displayUrl ?? null);
    persistSleeve({ cover: cover?.thumbUrl ?? null });
  }

  function resetSoloSleeve() {
    if (!result || !originalSleeve) return;
    const next: PressResult = {
      ...result,
      album_title: originalSleeve.album_title,
      album_title_zh: originalSleeve.album_title_zh,
      persona_title: originalSleeve.persona_title,
      persona_title_zh: originalSleeve.persona_title_zh,
      accent_color: originalSleeve.accent_color,
    };
    setResult(next);
    setCoverImage(null);
    persistSleeve({ result: next, cover: null });
  }

  function resetSplitSleeve() {
    if (!splitResult || !originalSleeve) return;
    const next: SplitResult = {
      ...splitResult,
      album_title: originalSleeve.album_title,
      album_title_zh: originalSleeve.album_title_zh || originalSleeve.album_title,
      relation_title: originalSleeve.relation_title || originalSleeve.persona_title,
      relation_title_zh: originalSleeve.relation_title_zh || originalSleeve.persona_title_zh,
      accent_color: originalSleeve.accent_color,
    };
    setSplitResult(next);
    setCoverImage(null);
    persistSleeve({ splitResult: next, cover: null });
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
              <div className={`sleeve${sleevePressed ? " is-pressed" : ""}${coverImage ? " has-cover" : ""}`}>
                {coverImage ? <img className="sleeve-cover" src={coverImage} alt="" /> : null}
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
                  coverImage={coverImage}
                  onDraft={applySplitDraft}
                  onCover={applyCover}
                  onReset={resetSplitSleeve}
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
                coverImage={coverImage}
                onDraft={applySoloDraft}
                onCover={applyCover}
                onReset={resetSoloSleeve}
                onDownload={onDownload}
                onShare={() => shareOnX(result, lang)}
                onInvite={() => setInviteOpen(true)}
                onAgain={() => {
                  stopPlayback();
                  setResult(null);
                  setCoverImage(null);
                  setOriginalSleeve(null);
                  setActiveShelfId(null);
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
                      coverImage={item.coverImage}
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
  startIndex = 1,
  showWhy = true,
}: {
  gems: HiddenGem[];
  lang: Lang;
  labels: (typeof copy)[Lang];
  previews: Record<string, PreviewResponse | "loading">;
  player: ReturnType<typeof usePlayer>;
  startIndex?: number;
  showWhy?: boolean;
}) {
  const anyPreview = gems.some((gem) => {
    const preview = previews[gemTrackId(gem)];
    return preview && preview !== "loading" && preview.found;
  });

  return (
    <>
      <div className="gems">
        {gems.map((gem, index) => {
          const id = gemTrackId(gem);
          const preview = previews[id];
          const hit = preview && preview !== "loading" && preview.found ? preview : null;
          const active = player.trackId === id;
          const playing = active && player.playing;
          const progress = active && player.duration > 0 ? Math.min(100, (player.currentTime / player.duration) * 100) : 0;
          const why = lang === "zh" ? gem.why_zh : gem.why_en;

          return (
            <article className={`gem${active ? " is-active" : ""}`} key={id}>
              <div className="gem-head">
                <span className="gem-index">{trackNumber(startIndex + index)}</span>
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
                  <p>{showWhy && why ? `${gem.artist} — ${why}` : gem.artist}</p>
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
  coverImage,
  onDraft,
  onCover,
  onReset,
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
  coverImage: string | null;
  onDraft: (draft: SleeveDraft) => void;
  onCover: (cover: { displayUrl: string; thumbUrl: string } | null) => void;
  onReset: () => void;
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
      <CustomizeSleeve
        lang={lang}
        labels={labels}
        kind="solo"
        songs={songs}
        genreTags={genreTags(result, lang)}
        draft={{
          albumTitle: result.album_title,
          albumTitleZh: result.album_title_zh || result.album_title,
          personaTitle: result.persona_title,
          personaTitleZh: result.persona_title_zh,
          accent: result.accent_color,
        }}
        coverImage={coverImage}
        onDraft={onDraft}
        onCover={onCover}
        onReset={onReset}
      />
      <button className="primary press-btn invite-cta" type="button" onClick={onInvite}>
        {labels.inviteSomeone}
      </button>
      <p className="kicker section-gap">{labels.review}</p>
      <p className="review">{review}</p>
      <section className="side-block side-a">
        <p className="kicker">{labels.sideAYourTracks}</p>
        <GemList
          gems={songsAsPreviewTracks(songs)}
          lang={lang}
          labels={labels}
          previews={previews}
          player={player}
          startIndex={1}
          showWhy={false}
        />
      </section>
      <section className="side-block side-b">
        <p className="kicker">{labels.sideBClerkPicks}</p>
        <p className="lede">{labels.sideBClerkHint}</p>
        <GemList
          gems={result.hidden_gems}
          lang={lang}
          labels={labels}
          previews={previews}
          player={player}
          startIndex={4}
        />
      </section>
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
  coverImage,
  onDraft,
  onCover,
  onReset,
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
  coverImage: string | null;
  onDraft: (draft: SleeveDraft) => void;
  onCover: (cover: { displayUrl: string; thumbUrl: string } | null) => void;
  onReset: () => void;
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
      <CustomizeSleeve
        lang={lang}
        labels={labels}
        kind="split"
        songs={songsA}
        genreTags={splitGenreTags(result, lang)}
        draft={{
          albumTitle: result.album_title,
          albumTitleZh: result.album_title_zh || result.album_title,
          personaTitle: result.relation_title,
          personaTitleZh: result.relation_title_zh,
          accent: result.accent_color,
        }}
        coverImage={coverImage}
        onDraft={onDraft}
        onCover={onCover}
        onReset={onReset}
      />
      <div className="split-tracks">
        <section className="side-block side-a">
          <p className="kicker">
            {labels.splitSideATracks} · {nameA}
          </p>
          <GemList
            gems={songsAsPreviewTracks(songsA)}
            lang={lang}
            labels={labels}
            previews={previews}
            player={player}
            startIndex={1}
            showWhy={false}
          />
        </section>
        <section className="side-block side-b">
          <p className="kicker">
            {labels.splitSideBTracks} · {nameB}
          </p>
          <GemList
            gems={songsAsPreviewTracks(songsB)}
            lang={lang}
            labels={labels}
            previews={previews}
            player={player}
            startIndex={4}
            showWhy={false}
          />
        </section>
      </div>
      <p className="kicker section-gap">{labels.jointReview}</p>
      <p className="review">{splitReviewText(result, lang)}</p>
      <section className="side-block hidden-track">
        <p className="kicker">{labels.sharedHiddenBsides}</p>
        <p className="lede">{labels.sharedHiddenHint}</p>
        <GemList
          gems={result.shared_gems}
          lang={lang}
          labels={labels}
          previews={previews}
          player={player}
          startIndex={7}
        />
      </section>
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
