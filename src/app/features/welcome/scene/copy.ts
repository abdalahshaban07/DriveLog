/** A label and its amount, already written in the user's language. */
export type Line = readonly [label: string, amount: string];

/** Everything the scene writes on its own surfaces. */
export type SceneCopy = {
  readonly rtl: boolean;
  /** CSS font list for the canvases. */
  readonly font: string;
  readonly receipt: {
    readonly title: string;
    readonly lines: readonly Line[];
    readonly total: Line;
    readonly perKm: Line;
  };
  /** The pump counts up to this fill. */
  readonly pump: {
    readonly liters: number;
    readonly price: number;
    readonly labels: readonly [cost: string, liters: string];
    readonly number: (value: number, digits: number) => string;
  };
  /** Parts that show how much of their life is left, 0 to 1. */
  readonly parts: readonly { readonly name: string; readonly left: number }[];
  readonly papers: readonly {
    readonly name: string;
    readonly note: string;
    readonly left: number;
  }[];
  /** Picture of the app for the phone in the last scene. */
  readonly shot: string;
};
