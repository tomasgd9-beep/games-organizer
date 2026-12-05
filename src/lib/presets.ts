export interface Preset {
  id: string;
  label: string;
  emoji: string;
  format: "doubles" | "singles";
  courts: number;
  /** Show format / courts on setup. Badminton skips straight to "who's here". */
  askSetup: boolean;
  courtWord: string;
}

export const PRESETS: Preset[] = [
  { id: "badminton", label: "Badminton", emoji: "🏸", format: "doubles", courts: 1, askSetup: false, courtWord: "court" },
  { id: "tennis", label: "Tennis / padel", emoji: "🎾", format: "doubles", courts: 1, askSetup: true, courtWord: "court" },
  { id: "smash", label: "Smash Bros", emoji: "🎮", format: "doubles", courts: 1, askSetup: true, courtWord: "screen" },
  { id: "beerpong", label: "Beer pong", emoji: "🍺", format: "doubles", courts: 1, askSetup: true, courtWord: "table" },
  { id: "custom", label: "Something else", emoji: "✳️", format: "doubles", courts: 1, askSetup: true, courtWord: "court" },
];

export const presetById = (id: string) => PRESETS.find((p) => p.id === id) ?? PRESETS[PRESETS.length - 1];
