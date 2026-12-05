/** Every change to a session is one of these. */
export type Command =
  | { type: "addPlayer"; name: string }
  | { type: "removePlayer"; playerId: string }
  | { type: "pausePlayer"; playerId: string; value: boolean }
  | { type: "setPair"; a: string; b: string }
  | { type: "clearPair"; playerId: string }
  | { type: "setSkip"; playerId: string; value: boolean }
  | { type: "setPlayNext"; playerId: string; value: boolean }
  | { type: "reroll" }
  | { type: "setNext"; team1: string[]; team2: string[] }
  | { type: "clearNext" }
  | { type: "startGame"; team1: string[]; team2: string[] }
  | { type: "finishGame"; gameId: string; score1?: number | null; score2?: number | null; draw?: boolean }
  | { type: "editGame"; gameId: string; score1?: number | null; score2?: number | null; draw?: boolean }
  | { type: "voidGame"; gameId: string }
  | { type: "updateSession"; name?: string; courts?: number; format?: "doubles" | "singles"; scoring?: { win: number; draw: number; loss: number }; gameLimit?: { type: "perPlayer" | "total"; n: number } | null };
