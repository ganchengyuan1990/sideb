import type { SongInput } from "../shared/press";

export interface Preset {
  id: string;
  name_en: string;
  name_zh: string;
  songs: [SongInput, SongInput, SongInput];
}

export const PRESETS: Preset[] = [
  {
    id: "tokyo-midnight",
    name_en: "Tokyo Midnight",
    name_zh: "东京午夜",
    songs: [
      { title: "Midnight Pretenders", artist: "Tomoko Aran" },
      { title: "Sparkle", artist: "Tatsuro Yamashita" },
      { title: "Plastic Love", artist: "Mariya Takeuchi" },
    ],
  },
  {
    id: "indie-sad-boy",
    name_en: "Indie Sad Boy",
    name_zh: "独立伤感男孩",
    songs: [
      { title: "Skinny Love", artist: "Bon Iver" },
      { title: "Space Song", artist: "Beach House" },
      { title: "Motion Sickness", artist: "Phoebe Bridgers" },
    ],
  },
  {
    id: "90s-groove",
    name_en: "90s Groove",
    name_zh: "九十年代律动",
    songs: [
      { title: "Virtual Insanity", artist: "Jamiroquai" },
      { title: "Kiss of Life", artist: "Sade" },
      { title: "The Look of Love", artist: "Isaac Hayes" },
    ],
  },
];
