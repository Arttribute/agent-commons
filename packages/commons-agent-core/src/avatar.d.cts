export declare const colors: Record<"Pink" | "Red" | "Orange" | "Yellow" | "Green" | "Blue" | "Violet" | "Ink" | "White", string>;
export declare const faceColors: Record<"White" | "Rose" | "Coral" | "Peach" | "Honey" | "Mint" | "Aqua" | "Sky" | "Iris", string>;
export declare const accents: string[];

interface SavedAgent {
  avatar?: string | null;
  createdAt?: string | Date | null;
  isSystemManaged?: boolean;
  isDefault?: boolean;
}

interface Face {
  preset: string;
  face: string;
  paper: string;
  accent: string;
  glasses: string;
  decoration: string;
  bolts: boolean;
  finish: string;
  tempo: string;
}

export declare function still(preset: string, face: string): string;
export declare function faceUrl(look: Face): string;
export declare function newAgentLook(agents?: readonly SavedAgent[]): {
  preset: "plain"; face: "sweet"; paper: string; accent: string; glasses: "none";
  decoration: "none"; bolts: false; finish: "clay"; tempo: "steady";
};
export declare function newAgentAvatar(agents?: readonly SavedAgent[], preset?: "plain" | "suit"): string;
export declare function suitAvatar(colors?: { paper?: string; accent?: string }): string;
export declare function isBusinessIcon(url: string | null | undefined): boolean;
