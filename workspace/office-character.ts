// Combination order is fixed for v1 so a saved appearance always resolves to the same art.
export const CHARACTER_ART_PATH = "/office-art/generated/v1/";
export const FIRST_GENERATED_LOOK = 1000;

export const HAIRSTYLES = ["crop", "side-part", "waves", "curls", "bob", "long", "bun", "braids"] as const;
export const OUTFITS = ["blazer", "hoodie", "cardigan", "shirt", "dress", "work-jacket", "vest", "sweater"] as const;
// The three colors in each palette are shadow, base and highlight.
export const SKIN_TONES = [
  ["#bd745b", "#f3bc9f", "#ffdbc1"],
  ["#ad694b", "#e5a77e", "#fac89f"],
  ["#92543d", "#c58456", "#e6aa76"],
  ["#784537", "#a4684f", "#c68866"],
  ["#60392f", "#874f3c", "#aa6a4e"],
  ["#4b2926", "#663c34", "#8e5844"],
] as const;
export const HAIR_COLORS = [
  ["#19181d", "#302b31", "#493f48"],
  ["#30211e", "#56372a", "#875a40"],
  ["#4b281e", "#80452c", "#b16c40"],
  ["#5c432d", "#987345", "#cfab66"],
  ["#45434a", "#77737f", "#b4afbe"],
  ["#272136", "#4d395e", "#795783"],
] as const;
export const CLOTHING_COLORS = [
  ["#293756", "#46618e", "#748fbd"], ["#542c40", "#924464", "#c7718e"],
  ["#27463d", "#467b68", "#77aa8d"], ["#62472e", "#a57845", "#d6aa6e"],
  ["#675a65", "#a18b9b", "#cebac9"], ["#31515b", "#538895", "#80b7bc"],
  ["#513535", "#96564a", "#c88570"], ["#666354", "#a49b77", "#d2c598"],
] as const;
export const ACCESSORIES = ["plain", "glasses", "earrings"] as const;

const OPTIONS = [HAIRSTYLES, OUTFITS, SKIN_TONES, HAIR_COLORS, CLOTHING_COLORS, ACCESSORIES] as const;
export const GENERATED_LOOK_COUNT = OPTIONS.reduce((count, entries) => count * entries.length, 1);

export function isGeneratedLook(look: unknown): look is number {
  return typeof look === "number" && Number.isInteger(look)
    && look >= FIRST_GENERATED_LOOK && look < FIRST_GENERATED_LOOK + GENERATED_LOOK_COUNT;
}

export function randomAgentLook(excluding: Iterable<number> = []): number {
  const used = [...new Set(Array.from(excluding).filter(isGeneratedLook))].sort((a, b) => a - b);
  const available = GENERATED_LOOK_COUNT - used.length;
  let choice = FIRST_GENERATED_LOOK + Math.floor(Math.random() * (available || GENERATED_LOOK_COUNT));
  if (!available) return choice;
  for (const occupied of used) {
    if (occupied > choice) break;
    choice++;
  }
  return choice;
}

export function characterTraits(look: number) {
  let value = look - FIRST_GENERATED_LOOK;
  function next<T>(options: readonly T[]): T {
    const entry = options[value % options.length];
    value = Math.floor(value / options.length);
    return entry;
  }
  return {
    hair: next(HAIRSTYLES), outfit: next(OUTFITS), skin: next(SKIN_TONES),
    hairColor: next(HAIR_COLORS), clothes: next(CLOTHING_COLORS), accessory: next(ACCESSORIES),
  };
}
