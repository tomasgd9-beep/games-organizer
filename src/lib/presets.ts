export interface Preset {
  id: string;
  label: string;
  emoji: string;
  format: "doubles" | "singles";
  courts: number;
  /** Show format / courts on setup. Badminton skips straight to "who's here". */
  askSetup: boolean;
  courtWord: string;
  scoring: { win: number; draw: number; loss: number };
}

export const PRESETS: Preset[] = [
  { id: "badminton", label: "Badminton", emoji: "🏸", format: "doubles", courts: 1, askSetup: false, courtWord: "court", scoring: { win: 1, draw: 1, loss: 0 } },
  { id: "tennis", label: "Tennis / padel", emoji: "🎾", format: "doubles", courts: 1, askSetup: true, courtWord: "court", scoring: { win: 3, draw: 1, loss: 0 } },
  { id: "smash", label: "Smash Bros", emoji: "🎮", format: "doubles", courts: 1, askSetup: true, courtWord: "screen", scoring: { win: 3, draw: 1, loss: 0 } },
  { id: "beerpong", label: "Beer pong", emoji: "🍺", format: "doubles", courts: 1, askSetup: true, courtWord: "table", scoring: { win: 3, draw: 1, loss: 0 } },
  { id: "custom", label: "Something else", emoji: "✳️", format: "doubles", courts: 1, askSetup: true, courtWord: "court", scoring: { win: 3, draw: 1, loss: 0 } },
];

export const presetById = (id: string) => PRESETS.find((p) => p.id === id) ?? PRESETS[PRESETS.length - 1];
