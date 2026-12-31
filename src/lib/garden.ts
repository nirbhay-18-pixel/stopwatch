/* ---------------------------------------------------------------------------
   Living garden domain — species catalogue, growth stages and the single
   idempotent credit application path.

   Invariants:
   * One completed goal day = one growth credit. A day can never be applied
     twice (creditsApplied is monotonic; events are keyed by day).
   * Plant monthsGrown never decreases and never exceeds maturity.
   * A streak reset never removes a plant or a reward.
   * Growth is only applied when the goal engine reports `growthBlocked = false`.
   --------------------------------------------------------------------------- */

import { uid } from "./core";

export type PlantKind = "tree" | "flower" | "small";
export type PlantHabit =
  | "round"
  | "conical"
  | "columnar"
  | "palm"
  | "banana"
  | "weeping"
  | "umbrella"
  | "bamboo"
  | "fern"
  | "shrub"
  | "disc"
  | "rose"
  | "tulip"
  | "pom"
  | "spike"
  | "star"
  | "trumpet"
  | "lotus"
  | "bush"
  | "cactus"
  | "rosette"
  | "sword"
  | "crop"
  | "vine";

export interface SpeciesPalette {
  trunk: string;
  trunkDark: string;
  leaf: string;
  leafAlt: string;
  accent: string;
  fruit: string;
}

export interface Species {
  id: string;
  name: string;
  kind: PlantKind;
  habit: PlantHabit;
  /** Friendly group label shown in the picker, e.g. "Fruit tree", "Herb". */
  category: string;
  monthsToMature: number;
  unlockCredits: number;
  description: string;
  palette: SpeciesPalette;
  /** Relative visual height in world units. */
  maxHeight: number;
  spread: number;
  /** Scatters palette.accent blossoms over the foliage (flowering trees / bushes). */
  blooms?: boolean;
  /** Multi-stemmed palm that grows as a clump (areca). */
  clustered?: boolean;
}

export const SPECIES: Species[] = [
  /* ------------------------------- trees ---------------------------------- */
  {
    id: "mango",
    name: "Mango",
    kind: "tree",
    habit: "round",
    category: "Fruit tree",
    monthsToMature: 60,
    unlockCredits: 0,
    description: "A generous shade tree that rewards patient, steady study.",
    palette: { trunk: "#8a5a33", trunkDark: "#5e3a1f", leaf: "#2f7d4e", leafAlt: "#57ab6c", accent: "#f4c04e", fruit: "#f2b544" },
    maxHeight: 5.6,
    spread: 3.2,
  },
  {
    id: "guava",
    name: "Guava",
    kind: "tree",
    habit: "round",
    category: "Fruit tree",
    monthsToMature: 36,
    unlockCredits: 0,
    description: "Fast-growing and fragrant — a friendly first fruit tree.",
    palette: { trunk: "#8f6440", trunkDark: "#654225", leaf: "#3b8b55", leafAlt: "#6fc283", accent: "#d7e36b", fruit: "#cfe05f" },
    maxHeight: 4.2,
    spread: 2.5,
  },
  {
    id: "neem",
    name: "Neem",
    kind: "tree",
    habit: "round",
    category: "Shade tree",
    monthsToMature: 48,
    unlockCredits: 0,
    description: "Evergreen and resilient, with calm, layered foliage.",
    palette: { trunk: "#7c5a3c", trunkDark: "#543a24", leaf: "#2b6f4c", leafAlt: "#5aa874", accent: "#a9d68f", fruit: "#a9d68f" },
    maxHeight: 5,
    spread: 2.9,
  },
  {
    id: "lemon",
    name: "Lemon",
    kind: "tree",
    habit: "round",
    category: "Fruit tree",
    monthsToMature: 36,
    unlockCredits: 0,
    description: "Compact, sunny and productive all year round.",
    palette: { trunk: "#8b6741", trunkDark: "#5f4527", leaf: "#3f8f4f", leafAlt: "#7bc47a", accent: "#f2d34f", fruit: "#f3d84f" },
    maxHeight: 3.8,
    spread: 2.4,
  },
  {
    id: "orange",
    name: "Orange",
    kind: "tree",
    habit: "round",
    category: "Fruit tree",
    monthsToMature: 36,
    unlockCredits: 0,
    description: "Glossy leaves and bright fruit — a little burst of sunshine.",
    palette: { trunk: "#8a6440", trunkDark: "#5e4226", leaf: "#2f8050", leafAlt: "#61b173", accent: "#f8c25a", fruit: "#f39a2e" },
    maxHeight: 3.6,
    spread: 2.4,
  },
  {
    id: "apple",
    name: "Apple",
    kind: "tree",
    habit: "round",
    category: "Fruit tree",
    monthsToMature: 48,
    unlockCredits: 0,
    description: "Cool-weather orchard tree with bright autumn fruit.",
    palette: { trunk: "#875b3b", trunkDark: "#5b3a22", leaf: "#397f4e", leafAlt: "#6ab677", accent: "#e85a5a", fruit: "#d94a4a" },
    maxHeight: 4.6,
    spread: 2.8,
  },
  {
    id: "pomegranate",
    name: "Pomegranate",
    kind: "tree",
    habit: "round",
    category: "Fruit tree",
    monthsToMature: 36,
    unlockCredits: 0,
    blooms: true,
    description: "Ruby flowers in spring and jewel-like fruit in autumn.",
    palette: { trunk: "#7d5a3c", trunkDark: "#533a24", leaf: "#4a8f55", leafAlt: "#7ebf7c", accent: "#f06a52", fruit: "#c9343f" },
    maxHeight: 3.4,
    spread: 2.2,
  },
  {
    id: "chikoo",
    name: "Chikoo",
    kind: "tree",
    habit: "round",
    category: "Fruit tree",
    monthsToMature: 36,
    unlockCredits: 0,
    description: "A dense, wind-hardy tree with sweet brown sapota fruit.",
    palette: { trunk: "#7a5a3e", trunkDark: "#503a26", leaf: "#2f7a4c", leafAlt: "#57a56a", accent: "#c9a45a", fruit: "#8a5a3a" },
    maxHeight: 3.8,
    spread: 2.6,
  },
  {
    id: "peepal",
    name: "Peepal",
    kind: "tree",
    habit: "round",
    category: "Sacred tree",
    monthsToMature: 60,
    unlockCredits: 0,
    description: "Heart-shaped leaves that shimmer in the breeze.",
    palette: { trunk: "#9a7a5a", trunkDark: "#6a5038", leaf: "#2e7d4f", leafAlt: "#5fae76", accent: "#d9b08a", fruit: "#d9b08a" },
    maxHeight: 5.8,
    spread: 3.4,
  },
  {
    id: "banyan",
    name: "Banyan",
    kind: "tree",
    habit: "round",
    category: "Shade tree",
    monthsToMature: 72,
    unlockCredits: 0,
    description: "A long-horizon giant. Its aerial roots appear as you persist.",
    palette: { trunk: "#6f5138", trunkDark: "#4a3422", leaf: "#256b45", leafAlt: "#4c9866", accent: "#9fd0a9", fruit: "#9fd0a9" },
    maxHeight: 6.4,
    spread: 4.2,
  },
  {
    id: "oak",
    name: "Oak",
    kind: "tree",
    habit: "round",
    category: "Shade tree",
    monthsToMature: 84,
    unlockCredits: 0,
    description: "The long-game tree. Maturity is earned, not rushed.",
    palette: { trunk: "#7b5a3b", trunkDark: "#513a24", leaf: "#2f6f45", leafAlt: "#5f9c67", accent: "#b7c98a", fruit: "#b7c98a" },
    maxHeight: 6.2,
    spread: 3.8,
  },
  {
    id: "baobab",
    name: "Baobab",
    kind: "tree",
    habit: "round",
    category: "Ancient tree",
    monthsToMature: 84,
    unlockCredits: 0,
    description: "A bottle-shaped trunk stores water for the longest dry spells.",
    palette: { trunk: "#a9825c", trunkDark: "#755638", leaf: "#4f8a4c", leafAlt: "#84b56a", accent: "#e2c48a", fruit: "#e2c48a" },
    maxHeight: 5.2,
    spread: 4,
  },
  {
    id: "tamarind",
    name: "Tamarind",
    kind: "tree",
    habit: "round",
    category: "Shade tree",
    monthsToMature: 60,
    unlockCredits: 0,
    description: "Feathery foliage and tangy pods — slow, sturdy and dependable.",
    palette: { trunk: "#6f5338", trunkDark: "#493523", leaf: "#4f9a5c", leafAlt: "#89c782", accent: "#c9d68a", fruit: "#8a5a3a" },
    maxHeight: 5.2,
    spread: 3.6,
  },
  {
    id: "eucalyptus",
    name: "Eucalyptus",
    kind: "tree",
    habit: "round",
    category: "Timber tree",
    monthsToMature: 48,
    unlockCredits: 0,
    description: "Pale bark and blue-green leaves that smell of rain.",
    palette: { trunk: "#b9a68a", trunkDark: "#8a775d", leaf: "#5a9a8a", leafAlt: "#94ccb4", accent: "#d9e6d2", fruit: "#d9e6d2" },
    maxHeight: 6.2,
    spread: 2.6,
  },
  {
    id: "maple",
    name: "Maple",
    kind: "tree",
    habit: "round",
    category: "Ornamental tree",
    monthsToMature: 54,
    unlockCredits: 0,
    description: "A blaze of amber leaves when the season turns.",
    palette: { trunk: "#7a563a", trunkDark: "#503824", leaf: "#d9743a", leafAlt: "#f2b05a", accent: "#f8e0a8", fruit: "#f8e0a8" },
    maxHeight: 4.6,
    spread: 3,
  },
  {
    id: "jacaranda",
    name: "Jacaranda",
    kind: "tree",
    habit: "round",
    category: "Flowering tree",
    monthsToMature: 54,
    unlockCredits: 0,
    blooms: true,
    description: "A canopy of violet blossom that falls like soft rain.",
    palette: { trunk: "#876b52", trunkDark: "#5c4634", leaf: "#4a8f62", leafAlt: "#84c48d", accent: "#9678e8", fruit: "#7e5fd0" },
    maxHeight: 5,
    spread: 3.2,
  },
  {
    id: "gulmohar",
    name: "Gulmohar",
    kind: "tree",
    habit: "umbrella",
    category: "Flowering tree",
    monthsToMature: 48,
    unlockCredits: 0,
    blooms: true,
    description: "An umbrella of flame-orange flowers that crowns the garden.",
    palette: { trunk: "#7d6046", trunkDark: "#553d2c", leaf: "#3f8f58", leafAlt: "#77c184", accent: "#f2593a", fruit: "#d9472c" },
    maxHeight: 4.6,
    spread: 3.8,
  },
  {
    id: "cherry",
    name: "Cherry Blossom",
    kind: "tree",
    habit: "weeping",
    category: "Flowering tree",
    monthsToMature: 40,
    unlockCredits: 0,
    blooms: true,
    description: "Frothy pink cascades — a fleeting beauty made lasting.",
    palette: { trunk: "#6f5444", trunkDark: "#4a362b", leaf: "#7aa862", leafAlt: "#a7cd8a", accent: "#f7a9c4", fruit: "#f28fb0" },
    maxHeight: 4.2,
    spread: 3,
  },
  {
    id: "willow",
    name: "Weeping Willow",
    kind: "tree",
    habit: "weeping",
    category: "Shade tree",
    monthsToMature: 48,
    unlockCredits: 0,
    description: "Long, swaying curtains of soft green beside still water.",
    palette: { trunk: "#77624c", trunkDark: "#4f3f30", leaf: "#6ba55c", leafAlt: "#9bc97c", accent: "#c9dd8e", fruit: "#c9dd8e" },
    maxHeight: 4.8,
    spread: 3.2,
  },
  {
    id: "ashoka",
    name: "Ashoka",
    kind: "tree",
    habit: "columnar",
    category: "Ornamental tree",
    monthsToMature: 36,
    unlockCredits: 0,
    description: "Copper-red new leaves flush at the tip of a slender green spire.",
    palette: { trunk: "#6f5a42", trunkDark: "#4a3a2a", leaf: "#2f7a48", leafAlt: "#5cab6b", accent: "#e08a4a", fruit: "#e08a4a" },
    maxHeight: 4.8,
    spread: 1.6,
  },
  {
    id: "cypress",
    name: "Cypress",
    kind: "tree",
    habit: "columnar",
    category: "Conifer",
    monthsToMature: 44,
    unlockCredits: 0,
    description: "A tall dark exclamation mark, calm in every season.",
    palette: { trunk: "#5f4a36", trunkDark: "#3e3024", leaf: "#255a40", leafAlt: "#437d5a", accent: "#8fb497", fruit: "#8fb497" },
    maxHeight: 5.4,
    spread: 1.3,
  },
  {
    id: "pine",
    name: "Pine",
    kind: "tree",
    habit: "conical",
    category: "Conifer",
    monthsToMature: 60,
    unlockCredits: 0,
    description: "Spicy needles, layered boughs and slow, certain growth.",
    palette: { trunk: "#73553a", trunkDark: "#4c3725", leaf: "#2c6b4b", leafAlt: "#55966b", accent: "#b6d19a", fruit: "#8a5a33" },
    maxHeight: 5.6,
    spread: 2.2,
  },
  {
    id: "spruce",
    name: "Blue Spruce",
    kind: "tree",
    habit: "conical",
    category: "Conifer",
    monthsToMature: 72,
    unlockCredits: 0,
    description: "Frosty blue-green tiers that look dusted with winter light.",
    palette: { trunk: "#6c5744", trunkDark: "#483a2e", leaf: "#3f7a78", leafAlt: "#74aeb0", accent: "#cfe4ea", fruit: "#7d5a3f" },
    maxHeight: 5.2,
    spread: 2,
  },
  {
    id: "coconut",
    name: "Coconut Palm",
    kind: "tree",
    habit: "palm",
    category: "Palm",
    monthsToMature: 60,
    unlockCredits: 0,
    description: "A tall, swaying palm for a coastal corner of the garden.",
    palette: { trunk: "#9a7a52", trunkDark: "#6e5434", leaf: "#2e8a5a", leafAlt: "#5fbd80", accent: "#8b6b45", fruit: "#6d4c2e" },
    maxHeight: 6.8,
    spread: 2.2,
  },
  {
    id: "datepalm",
    name: "Date Palm",
    kind: "tree",
    habit: "palm",
    category: "Palm",
    monthsToMature: 54,
    unlockCredits: 0,
    description: "Stately fronds and hanging clusters of amber dates.",
    palette: { trunk: "#8f7350", trunkDark: "#634d34", leaf: "#3f8a58", leafAlt: "#77b878", accent: "#d9a04a", fruit: "#b56a2a" },
    maxHeight: 6,
    spread: 2.4,
  },
  {
    id: "areca",
    name: "Areca Palm",
    kind: "tree",
    habit: "palm",
    category: "Palm",
    monthsToMature: 36,
    unlockCredits: 0,
    clustered: true,
    description: "A graceful clump of feathery golden-green stems.",
    palette: { trunk: "#a9a05a", trunkDark: "#7a7440", leaf: "#3f9a62", leafAlt: "#7fcc86", accent: "#d9d68a", fruit: "#d9d68a" },
    maxHeight: 4.4,
    spread: 2.2,
  },
  {
    id: "banana",
    name: "Banana",
    kind: "tree",
    habit: "banana",
    category: "Fruit plant",
    monthsToMature: 18,
    unlockCredits: 0,
    description: "Enormous paddle leaves that shred gently in the wind.",
    palette: { trunk: "#8fa04e", trunkDark: "#64732f", leaf: "#3fa45a", leafAlt: "#7ccc77", accent: "#d9e07a", fruit: "#f2d24b" },
    maxHeight: 3.2,
    spread: 2.6,
  },
  {
    id: "papaya",
    name: "Papaya",
    kind: "tree",
    habit: "banana",
    category: "Fruit tree",
    monthsToMature: 24,
    unlockCredits: 0,
    description: "A slender trunk crowned with deeply lobed leaves and golden fruit.",
    palette: { trunk: "#9a8a62", trunkDark: "#6e6144", leaf: "#3f9c58", leafAlt: "#7cc77a", accent: "#f7f2d9", fruit: "#f0a23a" },
    maxHeight: 3.4,
    spread: 2.4,
  },

  /* ------------------------------- flowers -------------------------------- */
  {
    id: "sunflower",
    name: "Sunflower",
    kind: "flower",
    habit: "disc",
    category: "Flower",
    monthsToMature: 6,
    unlockCredits: 0,
    description: "Turns toward the light. A quick, cheerful first bloom.",
    palette: { trunk: "#5f8c3e", trunkDark: "#3f6128", leaf: "#4f9a4a", leafAlt: "#81c46b", accent: "#f4c542", fruit: "#5a3d22" },
    maxHeight: 2.3,
    spread: 1.2,
  },
  {
    id: "rose",
    name: "Rose",
    kind: "flower",
    habit: "rose",
    category: "Flower",
    monthsToMature: 12,
    unlockCredits: 0,
    description: "Layered petals that open slowly with consistent care.",
    palette: { trunk: "#4f7d45", trunkDark: "#375a2e", leaf: "#448a4f", leafAlt: "#78b873", accent: "#e05a72", fruit: "#c94560" },
    maxHeight: 1.5,
    spread: 1.1,
  },
  {
    id: "marigold",
    name: "Marigold",
    kind: "flower",
    habit: "pom",
    category: "Flower",
    monthsToMature: 4,
    unlockCredits: 0,
    description: "The quickest bloom in the garden — perfect for a fresh start.",
    palette: { trunk: "#5f8a3d", trunkDark: "#3f5f27", leaf: "#4f9a45", leafAlt: "#86c872", accent: "#f39a33", fruit: "#d97c1f" },
    maxHeight: 1,
    spread: 0.95,
  },
  {
    id: "daisy",
    name: "Daisy",
    kind: "flower",
    habit: "star",
    category: "Flower",
    monthsToMature: 4,
    unlockCredits: 0,
    description: "Simple white stars that open with the morning sun.",
    palette: { trunk: "#5a8a42", trunkDark: "#3d612c", leaf: "#559a50", leafAlt: "#8ac778", accent: "#fffaf0", fruit: "#f2c94c" },
    maxHeight: 0.85,
    spread: 0.9,
  },
  {
    id: "tulip",
    name: "Tulip",
    kind: "flower",
    habit: "tulip",
    category: "Flower",
    monthsToMature: 8,
    unlockCredits: 0,
    description: "A clean spring silhouette with a single bright cup.",
    palette: { trunk: "#5c8a45", trunkDark: "#3d5f2d", leaf: "#4d944f", leafAlt: "#86c474", accent: "#b06ad6", fruit: "#8e4bb5" },
    maxHeight: 1.25,
    spread: 0.95,
  },
  {
    id: "lavender",
    name: "Lavender",
    kind: "flower",
    habit: "spike",
    category: "Flower",
    monthsToMature: 6,
    unlockCredits: 0,
    description: "A soft, fragrant drift of purple for calm evenings.",
    palette: { trunk: "#6a8650", trunkDark: "#496236", leaf: "#6b9a63", leafAlt: "#a4c98f", accent: "#917bd9", fruit: "#7360c2" },
    maxHeight: 1.1,
    spread: 1,
  },
  {
    id: "periwinkle",
    name: "Periwinkle",
    kind: "flower",
    habit: "star",
    category: "Flower",
    monthsToMature: 4,
    unlockCredits: 0,
    description: "Tough little violet pinwheels that flower almost endlessly.",
    palette: { trunk: "#4f8547", trunkDark: "#365f31", leaf: "#4a8a55", leafAlt: "#83bd88", accent: "#8a78e0", fruit: "#f5e27a" },
    maxHeight: 0.75,
    spread: 0.95,
  },
  {
    id: "poppy",
    name: "Poppy",
    kind: "flower",
    habit: "star",
    category: "Flower",
    monthsToMature: 4,
    unlockCredits: 0,
    description: "Paper-thin scarlet petals around a dark velvet heart.",
    palette: { trunk: "#5a8a46", trunkDark: "#3d612e", leaf: "#5a9a52", leafAlt: "#91c47a", accent: "#ef5a3c", fruit: "#3a2a22" },
    maxHeight: 0.95,
    spread: 0.9,
  },
  {
    id: "chrysanthemum",
    name: "Chrysanthemum",
    kind: "flower",
    habit: "pom",
    category: "Flower",
    monthsToMature: 6,
    unlockCredits: 0,
    description: "A golden pom of many petals — the flower of autumn festivals.",
    palette: { trunk: "#4f8a44", trunkDark: "#35602c", leaf: "#4f8f4a", leafAlt: "#86bd76", accent: "#f2b23a", fruit: "#e08a2a" },
    maxHeight: 1.1,
    spread: 1,
  },
  {
    id: "bluebell",
    name: "Bluebell",
    kind: "flower",
    habit: "spike",
    category: "Flower",
    monthsToMature: 6,
    unlockCredits: 0,
    description: "A nodding row of violet bells for a woodland corner.",
    palette: { trunk: "#5a8f4a", trunkDark: "#3e6532", leaf: "#5a9552", leafAlt: "#8fc47e", accent: "#6f7fe0", fruit: "#8f9bf0" },
    maxHeight: 0.85,
    spread: 0.85,
  },
  {
    id: "hibiscus",
    name: "Hibiscus",
    kind: "flower",
    habit: "trumpet",
    category: "Flower",
    monthsToMature: 6,
    unlockCredits: 0,
    description: "A bold tropical trumpet with a long golden stamen.",
    palette: { trunk: "#5a7f42", trunkDark: "#3d5a2c", leaf: "#4a9a55", leafAlt: "#83c47d", accent: "#e8435c", fruit: "#f2c24a" },
    maxHeight: 1.7,
    spread: 1.2,
  },
  {
    id: "gladiolus",
    name: "Gladiolus",
    kind: "flower",
    habit: "spike",
    category: "Flower",
    monthsToMature: 8,
    unlockCredits: 0,
    description: "A tall sword of ruffled pink blooms, opening from the bottom up.",
    palette: { trunk: "#558446", trunkDark: "#3a5c31", leaf: "#4f8f4e", leafAlt: "#7ab36f", accent: "#e2639a", fruit: "#c9467f" },
    maxHeight: 1.6,
    spread: 0.85,
  },
  {
    id: "lotus",
    name: "Lotus",
    kind: "flower",
    habit: "lotus",
    category: "Aquatic flower",
    monthsToMature: 6,
    unlockCredits: 0,
    description: "Rises clean from still water — round pads and a luminous bloom.",
    palette: { trunk: "#5a8f5a", trunkDark: "#3d663d", leaf: "#4a9a5f", leafAlt: "#7fc97b", accent: "#f49ab8", fruit: "#f7d35c" },
    maxHeight: 0.95,
    spread: 1.5,
  },
  {
    id: "dahlia",
    name: "Dahlia",
    kind: "flower",
    habit: "pom",
    category: "Flower",
    monthsToMature: 8,
    unlockCredits: 0,
    description: "Pointed petals spiral outward in layer after layer.",
    palette: { trunk: "#4f8a44", trunkDark: "#35602c", leaf: "#4a8a4a", leafAlt: "#75b06d", accent: "#d9557a", fruit: "#b83a62" },
    maxHeight: 1.5,
    spread: 1.1,
  },
  {
    id: "jasmine",
    name: "Jasmine",
    kind: "flower",
    habit: "shrub",
    category: "Flower",
    monthsToMature: 8,
    unlockCredits: 0,
    blooms: true,
    description: "A bush of small cream stars with the sweetest evening scent.",
    palette: { trunk: "#5a7f4a", trunkDark: "#3c5a31", leaf: "#3f8750", leafAlt: "#74b678", accent: "#fff6e0", fruit: "#f2d27a" },
    maxHeight: 1.8,
    spread: 1.5,
  },
  {
    id: "bougainvillea",
    name: "Bougainvillea",
    kind: "flower",
    habit: "shrub",
    category: "Flower",
    monthsToMature: 10,
    unlockCredits: 0,
    blooms: true,
    description: "A joyful tumble of magenta paper-flowers over deep green leaves.",
    palette: { trunk: "#6a5a45", trunkDark: "#483c2e", leaf: "#3f8a4e", leafAlt: "#6fb46f", accent: "#d94aa0", fruit: "#ea78c4" },
    maxHeight: 2.2,
    spread: 1.9,
  },
  {
    id: "hydrangea",
    name: "Hydrangea",
    kind: "flower",
    habit: "shrub",
    category: "Flower",
    monthsToMature: 10,
    unlockCredits: 0,
    blooms: true,
    description: "Big mophead clusters that blush blue in a shady spot.",
    palette: { trunk: "#5f7f4f", trunkDark: "#405a36", leaf: "#4a8f5c", leafAlt: "#86c18b", accent: "#7f8be0", fruit: "#aab4f2" },
    maxHeight: 1.5,
    spread: 1.6,
  },
  {
    id: "orchid",
    name: "Orchid",
    kind: "flower",
    habit: "spike",
    category: "Flower",
    monthsToMature: 12,
    unlockCredits: 0,
    description: "Patient, architectural blooms that last for weeks.",
    palette: { trunk: "#55804f", trunkDark: "#3a5a36", leaf: "#4a7f4f", leafAlt: "#7ab07a", accent: "#c66ad6", fruit: "#f2d0f7" },
    maxHeight: 1.25,
    spread: 0.95,
  },

  /* ------------------------- small plants, herbs, crops ------------------- */
  {
    id: "shrub",
    name: "Garden Shrub",
    kind: "small",
    habit: "shrub",
    category: "Shrub",
    monthsToMature: 8,
    unlockCredits: 0,
    description: "A dependable evergreen that fills the garden with texture.",
    palette: { trunk: "#5f4a33", trunkDark: "#40301f", leaf: "#3f7a4b", leafAlt: "#6eaf70", accent: "#a8d39a", fruit: "#a8d39a" },
    maxHeight: 1.4,
    spread: 1.5,
  },
  {
    id: "decorative",
    name: "Wildflower Patch",
    kind: "small",
    habit: "shrub",
    category: "Wildflowers",
    monthsToMature: 4,
    unlockCredits: 0,
    blooms: true,
    description: "A tiny patch of colour that makes the whole garden feel alive.",
    palette: { trunk: "#5c7f40", trunkDark: "#3d5629", leaf: "#5b9a50", leafAlt: "#8fc47a", accent: "#f2b64a", fruit: "#e8d27a" },
    maxHeight: 0.75,
    spread: 1.2,
  },
  {
    id: "fern",
    name: "Fern",
    kind: "small",
    habit: "fern",
    category: "Foliage",
    monthsToMature: 6,
    unlockCredits: 0,
    description: "A low, feathery plant for the shaded edges of the path.",
    palette: { trunk: "#4d6b3d", trunkDark: "#354a29", leaf: "#4f8a4d", leafAlt: "#82b971", accent: "#a7d48f", fruit: "#a7d48f" },
    maxHeight: 1.1,
    spread: 1.4,
  },
  {
    id: "bamboo",
    name: "Bamboo",
    kind: "small",
    habit: "bamboo",
    category: "Grass",
    monthsToMature: 12,
    unlockCredits: 0,
    description: "Grows in quiet, disciplined increments — never all at once.",
    palette: { trunk: "#7a9a4a", trunkDark: "#566f31", leaf: "#5aa65a", leafAlt: "#8fcc7e", accent: "#b7dc9a", fruit: "#b7dc9a" },
    maxHeight: 3.4,
    spread: 1.3,
  },
  {
    id: "mint",
    name: "Mint",
    kind: "small",
    habit: "bush",
    category: "Herb",
    monthsToMature: 4,
    unlockCredits: 0,
    description: "Cool, bright leaves that spread eagerly and freshen the air.",
    palette: { trunk: "#4f8a52", trunkDark: "#36613b", leaf: "#4fa060", leafAlt: "#8ccf8c", accent: "#c4e6b4", fruit: "#c4e6b4" },
    maxHeight: 0.75,
    spread: 1.05,
  },
  {
    id: "basil",
    name: "Basil",
    kind: "small",
    habit: "bush",
    category: "Herb",
    monthsToMature: 6,
    unlockCredits: 0,
    description: "Fragrant Tulsi with soft green leaves and a calm, upright habit.",
    palette: { trunk: "#4f8a4b", trunkDark: "#365f33", leaf: "#3f8f4e", leafAlt: "#7cc47a", accent: "#d7e9a8", fruit: "#d7e9a8" },
    maxHeight: 0.95,
    spread: 0.95,
  },
  {
    id: "aloe",
    name: "Aloe Vera",
    kind: "small",
    habit: "rosette",
    category: "Succulent",
    monthsToMature: 10,
    unlockCredits: 0,
    description: "Thick, soothing leaves in a neat desert rosette.",
    palette: { trunk: "#5a9a70", trunkDark: "#3d6f50", leaf: "#5a9f74", leafAlt: "#92cba0", accent: "#f28a4a", fruit: "#f2c45a" },
    maxHeight: 1.05,
    spread: 1.15,
  },
  {
    id: "strawberry",
    name: "Strawberry",
    kind: "small",
    habit: "bush",
    category: "Fruit plant",
    monthsToMature: 6,
    unlockCredits: 0,
    description: "Low green mounds dotted with white flowers and sweet red fruit.",
    palette: { trunk: "#4f8a50", trunkDark: "#366139", leaf: "#4f9a55", leafAlt: "#88ca7e", accent: "#fffaf0", fruit: "#e83a4a" },
    maxHeight: 0.6,
    spread: 1.25,
  },
  {
    id: "tomato",
    name: "Tomato",
    kind: "small",
    habit: "bush",
    category: "Vegetable",
    monthsToMature: 8,
    unlockCredits: 0,
    description: "Bushy vines that reward daily care with ripe red fruit.",
    palette: { trunk: "#558a4c", trunkDark: "#3b6135", leaf: "#4f9450", leafAlt: "#85c476", accent: "#f5d95a", fruit: "#e2432f" },
    maxHeight: 1.3,
    spread: 1.1,
  },
  {
    id: "chilli",
    name: "Chilli",
    kind: "small",
    habit: "bush",
    category: "Vegetable",
    monthsToMature: 8,
    unlockCredits: 0,
    description: "Glossy leaves and small pointed fruit that hang like red ornaments.",
    palette: { trunk: "#55884a", trunkDark: "#3a5f33", leaf: "#4a8f4f", leafAlt: "#80bd7a", accent: "#fff4dc", fruit: "#d9302a" },
    maxHeight: 1.15,
    spread: 1.05,
  },
  {
    id: "wheat",
    name: "Wheat",
    kind: "small",
    habit: "crop",
    category: "Crop",
    monthsToMature: 6,
    unlockCredits: 0,
    description: "A golden stand of grain that bows its head at harvest.",
    palette: { trunk: "#8f9a4a", trunkDark: "#66702f", leaf: "#9aa84a", leafAlt: "#cfc06a", accent: "#e8c86a", fruit: "#d9a94a" },
    maxHeight: 1.45,
    spread: 1.35,
  },
  {
    id: "mustard",
    name: "Mustard",
    kind: "small",
    habit: "crop",
    category: "Crop",
    monthsToMature: 6,
    unlockCredits: 0,
    description: "A froth of yellow flowers above broad green leaves.",
    palette: { trunk: "#5a9a50", trunkDark: "#3d6f35", leaf: "#5a9a50", leafAlt: "#92c87a", accent: "#f5d43a", fruit: "#e2b23a" },
    maxHeight: 1.5,
    spread: 1.35,
  },
  {
    id: "rice",
    name: "Rice",
    kind: "small",
    habit: "crop",
    category: "Crop",
    monthsToMature: 8,
    unlockCredits: 0,
    description: "Slender green blades and drooping golden panicles.",
    palette: { trunk: "#6a9a55", trunkDark: "#486b39", leaf: "#6aa55a", leafAlt: "#a6cf89", accent: "#e8dc8a", fruit: "#d9b95a" },
    maxHeight: 1.2,
    spread: 1.35,
  },
  {
    id: "snake",
    name: "Snake Plant",
    kind: "small",
    habit: "sword",
    category: "Indoor plant",
    monthsToMature: 10,
    unlockCredits: 0,
    description: "Stiff upright swords edged in gold — nearly indestructible.",
    palette: { trunk: "#3f7f52", trunkDark: "#2b5a3a", leaf: "#3f7f52", leafAlt: "#63a06b", accent: "#d9d27a", fruit: "#d9d27a" },
    maxHeight: 1.2,
    spread: 0.75,
  },
  {
    id: "brinjal",
    name: "Brinjal",
    kind: "small",
    habit: "bush",
    category: "Vegetable",
    monthsToMature: 10,
    unlockCredits: 0,
    description: "Broad leaves and glossy purple aubergines hiding underneath.",
    palette: { trunk: "#558a4c", trunkDark: "#3b6135", leaf: "#4f8a50", leafAlt: "#7fb470", accent: "#b9a3e6", fruit: "#5b3a86" },
    maxHeight: 1.25,
    spread: 1.15,
  },
  {
    id: "cactus",
    name: "Cactus",
    kind: "small",
    habit: "cactus",
    category: "Succulent",
    monthsToMature: 12,
    unlockCredits: 0,
    description: "A ribbed desert sentinel with tiny spines and a crown of flowers.",
    palette: { trunk: "#4a8a5c", trunkDark: "#336347", leaf: "#4f9463", leafAlt: "#7fbd8b", accent: "#f06a8a", fruit: "#f5d45a" },
    maxHeight: 1.6,
    spread: 0.85,
  },
  {
    id: "corn",
    name: "Corn",
    kind: "small",
    habit: "crop",
    category: "Crop",
    monthsToMature: 10,
    unlockCredits: 0,
    description: "Tall stalks with arching leaves and golden cobs.",
    palette: { trunk: "#5a8f4c", trunkDark: "#3d6435", leaf: "#5a9a4f", leafAlt: "#92c87c", accent: "#e8d27a", fruit: "#f2c94c" },
    maxHeight: 2.4,
    spread: 1.35,
  },
  {
    id: "pumpkin",
    name: "Pumpkin",
    kind: "small",
    habit: "vine",
    category: "Vegetable",
    monthsToMature: 10,
    unlockCredits: 0,
    description: "A sprawling vine of round leaves and ribbed orange pumpkins.",
    palette: { trunk: "#5a8446", trunkDark: "#3d5e2f", leaf: "#4f8f47", leafAlt: "#86c172", accent: "#f5b93a", fruit: "#e88a2f" },
    maxHeight: 0.9,
    spread: 1.9,
  },
  {
    id: "grape",
    name: "Grape Vine",
    kind: "small",
    habit: "vine",
    category: "Fruit vine",
    monthsToMature: 24,
    unlockCredits: 0,
    description: "Climbs a wooden arbour and hangs bunches of purple fruit.",
    palette: { trunk: "#7a6246", trunkDark: "#523f2c", leaf: "#4f8f4f", leafAlt: "#84c176", accent: "#c9e0a0", fruit: "#6f4aa8" },
    maxHeight: 2.3,
    spread: 1.5,
  },
  {
    id: "moneyplant",
    name: "Money Plant",
    kind: "small",
    habit: "vine",
    category: "Vine",
    monthsToMature: 12,
    unlockCredits: 0,
    description: "Glossy heart-shaped leaves that climb anything they touch.",
    palette: { trunk: "#7a6a4e", trunkDark: "#524634", leaf: "#3f9652", leafAlt: "#86d180", accent: "#dce8a0", fruit: "#dce8a0" },
    maxHeight: 2,
    spread: 1.35,
  },
];

export const SPECIES_BY_ID = new Map(SPECIES.map((s) => [s.id, s]));

/* ------------------------------ species groups ----------------------------- */

export type SpeciesGroupId = "all" | "trees" | "palms" | "flowers" | "shrubs" | "greens" | "crops";

export const SPECIES_GROUPS: Array<{ id: SpeciesGroupId; label: string }> = [
  { id: "all", label: "All" },
  { id: "trees", label: "Trees" },
  { id: "palms", label: "Palms" },
  { id: "flowers", label: "Flowers" },
  { id: "shrubs", label: "Shrubs" },
  { id: "greens", label: "Greens & herbs" },
  { id: "crops", label: "Crops & vines" },
];

const CROP_CATEGORIES = new Set(["Crop", "Vegetable", "Fruit plant", "Fruit vine", "Vine"]);

/** Broad picker group for a species. Every species belongs to exactly one. */
export function speciesGroup(sp: Species): Exclude<SpeciesGroupId, "all"> {
  if (sp.habit === "palm") return "palms";
  if (sp.kind === "tree") return "trees";
  if (sp.kind === "flower") return "flowers";
  if (sp.habit === "shrub") return "shrubs";
  if (CROP_CATEGORIES.has(sp.category)) return "crops";
  return "greens";
}

export function speciesById(id: string): Species | undefined {
  return SPECIES_BY_ID.get(id);
}

export function getSpecies(id: string): Species | undefined {
  return SPECIES_BY_ID.get(id);
}

export type GrowthStageId = "seed" | "germination" | "seedling" | "young" | "developing" | "mature";

export interface GrowthStage {
  id: GrowthStageId;
  label: string;
  /** Fraction of the species' maturity timeline at which the stage starts. */
  fraction: number;
}

export const GROWTH_STAGES: GrowthStage[] = [
  { id: "seed", label: "Seed", fraction: 0 },
  { id: "germination", label: "Germination", fraction: 0.08 },
  { id: "seedling", label: "Seedling", fraction: 0.2 },
  { id: "young", label: "Young plant", fraction: 0.4 },
  { id: "developing", label: "Developing", fraction: 0.7 },
  { id: "mature", label: "Mature", fraction: 1 },
];

export interface StageInfo {
  index: number;
  stage: GrowthStage;
  ratio: number;
  /** 0..1 progress inside the current stage. */
  progress: number;
  monthsToNext: number;
}

export function stageFor(species: Species, monthsGrown: number): StageInfo {
  const total = Math.max(1, species.monthsToMature);
  const ratio = Math.min(1, Math.max(0, monthsGrown / total));
  let index = 0;
  for (let i = 0; i < GROWTH_STAGES.length; i++) {
    if (ratio + 1e-9 >= GROWTH_STAGES[i].fraction) index = i;
  }
  const current = GROWTH_STAGES[index];
  const next = GROWTH_STAGES[index + 1];
  const progress = next
    ? Math.min(1, Math.max(0, (ratio - current.fraction) / Math.max(1e-9, next.fraction - current.fraction)))
    : 1;
  const monthsToNext = next
    ? Math.max(0, Math.ceil(next.fraction * total) - monthsGrown)
    : 0;
  return { index, stage: current, ratio, progress, monthsToNext };
}

export interface Plant {
  id: string;
  speciesId: string;
  name: string;
  plantedAt: number;
  monthsGrown: number;
  /** World coordinates. x: east-west, z: north-south. */
  x: number;
  z: number;
  rotation: number;
  scale: number;
  /**
   * Commitment lock chosen at planting time. While this plant is immature,
   * goal settings (daily/weekly hours, active days, recovery rules) cannot be
   * changed. The lock releases automatically the moment the plant matures.
   */
  lockGoal: boolean;
}

export type TimeMode = "auto" | "sunrise" | "day" | "sunset" | "night";
export type GardenQuality = "auto" | "high" | "medium" | "low";

export interface GardenSettings {
  timeMode: TimeMode;
  quality: GardenQuality;
  expanded: boolean;
}

export interface GrowthEvent {
  id: string;
  dayKey: string;
  creditIndex: number;
  appliedAt: number;
  plants: number;
}

export interface GardenState {
  id: "garden";
  plants: Plant[];
  creditsApplied: number;
  unlocked: string[];
  settings: GardenSettings;
  growthEvents: GrowthEvent[];
  createdAt: number;
  updatedAt: number;
}

export const MAX_PLANTS = 80;
export const GARDEN_BASE_BOUND = 9;
export const GARDEN_EXPANDED_BOUND = 14;

export function defaultGarden(now = Date.now()): GardenState {
  return {
    id: "garden",
    plants: [],
    creditsApplied: 0,
    unlocked: SPECIES.filter((s) => s.unlockCredits === 0).map((s) => s.id),
    settings: { timeMode: "auto", quality: "auto", expanded: false },
    growthEvents: [],
    createdAt: now,
    updatedAt: now,
  };
}

export function gardenBound(garden: GardenState): number {
  return garden.settings.expanded ? GARDEN_EXPANDED_BOUND : GARDEN_BASE_BOUND;
}

export function clampPlantPosition(x: number, z: number, bound: number): { x: number; z: number } {
  const radius = bound - 1.2;
  const distance = Math.hypot(x, z);
  if (distance <= radius) return { x, z };
  const scale = radius / Math.max(1e-6, distance);
  return { x: x * scale, z: z * scale };
}

export function isSpeciesUnlocked(garden: GardenState, speciesId: string): boolean {
  const species = getSpecies(speciesId);
  if (!species) return false;
  return garden.unlocked.includes(speciesId) || garden.creditsApplied >= species.unlockCredits;
}

export function canPlant(garden: GardenState, speciesId: string): { ok: boolean; reason?: string } {
  const species = getSpecies(speciesId);
  if (!species) return { ok: false, reason: "Unknown species." };
  if (garden.plants.length >= MAX_PLANTS) {
    return { ok: false, reason: `The garden is full (${MAX_PLANTS} plants). Remove one to plant another.` };
  }
  if (!isSpeciesUnlocked(garden, speciesId)) {
    return {
      ok: false,
      reason: `${species.name} unlocks at ${species.unlockCredits} growth credits.`,
    };
  }
  return { ok: true };
}

export function plantSpecies(
  garden: GardenState,
  speciesId: string,
  x: number,
  z: number,
  now = Date.now(),
  lockGoal = false,
): { garden: GardenState; plant: Plant | null; reason?: string } {
  const check = canPlant(garden, speciesId);
  if (!check.ok) return { garden, plant: null, reason: check.reason };
  const species = getSpecies(speciesId)!;
  const bound = gardenBound(garden);
  const position = clampPlantPosition(x, z, bound);
  const sameSpecies = garden.plants.filter((p) => p.speciesId === speciesId).length + 1;
  const plant: Plant = {
    id: uid(),
    speciesId,
    name: `${species.name} ${sameSpecies}`,
    plantedAt: now,
    monthsGrown: 0,
    x: position.x,
    z: position.z,
    rotation: (Math.random() - 0.5) * 0.6,
    scale: 0.92 + Math.random() * 0.16,
    lockGoal,
  };
  return {
    garden: {
      ...garden,
      plants: [...garden.plants, plant],
      unlocked: garden.unlocked.includes(speciesId) ? garden.unlocked : [...garden.unlocked, speciesId],
      updatedAt: now,
    },
    plant,
  };
}

export function removePlant(garden: GardenState, plantId: string, now = Date.now()): GardenState {
  return {
    ...garden,
    plants: garden.plants.filter((p) => p.id !== plantId),
    updatedAt: now,
  };
}

export function movePlant(
  garden: GardenState,
  plantId: string,
  x: number,
  z: number,
  now = Date.now(),
): GardenState {
  const bound = gardenBound(garden);
  const position = clampPlantPosition(x, z, bound);
  return {
    ...garden,
    plants: garden.plants.map((p) => (p.id === plantId ? { ...p, x: position.x, z: position.z } : p)),
    updatedAt: now,
  };
}

export function updateGardenSettings(
  garden: GardenState,
  patch: Partial<GardenSettings>,
  now = Date.now(),
): GardenState {
  return {
    ...garden,
    settings: { ...garden.settings, ...patch },
    updatedAt: now,
  };
}

export interface ReconcileResult {
  garden: GardenState;
  applied: number;
  newEvents: GrowthEvent[];
  newlyUnlocked: Species[];
}

/**
 * Apply earned credits to every plant exactly once. Safe to call on every
 * render/boot: if nothing new was earned this is a no-op.
 */
export function reconcileGarden(
  garden: GardenState,
  earnedCredits: number,
  completeDayKeys: string[],
  now = Date.now(),
): ReconcileResult {
  const earned = Math.max(0, Math.floor(earnedCredits));
  const target = Math.max(garden.creditsApplied, earned);
  const delta = target - garden.creditsApplied;

  const newlyUnlocked = SPECIES.filter(
    (s) => s.unlockCredits > garden.creditsApplied && s.unlockCredits <= target,
  );
  const unlockedSet = new Set(garden.unlocked);
  for (const s of newlyUnlocked) unlockedSet.add(s.id);

  if (delta <= 0) {
    if (newlyUnlocked.length === 0) {
      return { garden, applied: 0, newEvents: [], newlyUnlocked: [] };
    }
    return {
      garden: {
        ...garden,
        unlocked: [...unlockedSet],
        updatedAt: now,
      },
      applied: 0,
      newEvents: [],
      newlyUnlocked,
    };
  }

  const plants = garden.plants.map((plant) => {
    const species = getSpecies(plant.speciesId);
    if (!species) return plant;
    return {
      ...plant,
      monthsGrown: Math.min(species.monthsToMature, plant.monthsGrown + delta),
    };
  });

  const existing = new Set(garden.growthEvents.map((e) => e.dayKey));
  const newEvents: GrowthEvent[] = [];
  for (let credit = garden.creditsApplied + 1; credit <= target; credit++) {
    const dayKey = completeDayKeys[credit - 1] ?? `credit-${credit}`;
    if (existing.has(dayKey)) continue;
    existing.add(dayKey);
    newEvents.push({
      id: `growth-${dayKey}`,
      dayKey,
      creditIndex: credit,
      appliedAt: now,
      plants: plants.length,
    });
  }

  return {
    garden: {
      ...garden,
      plants,
      creditsApplied: target,
      unlocked: [...unlockedSet],
      growthEvents: [...garden.growthEvents, ...newEvents].slice(-800),
      updatedAt: now,
    },
    applied: delta,
    newEvents,
    newlyUnlocked,
  };
}

/* ----------------------------- goal commitment ----------------------------- */

export interface GoalLockKeeper {
  plantId: string;
  name: string;
  species: Species;
  monthsGrown: number;
  monthsToMature: number;
  remainingMonths: number;
}

export interface GoalLockInfo {
  /** True while at least one lock-goal plant is still growing. */
  locked: boolean;
  /** Immature plants holding the goal settings locked, soonest maturity first. */
  keepers: GoalLockKeeper[];
}

/**
 * Single source of truth for the "hours are locked until the plant grows"
 * commitment. A plant holds the lock only while it is immature; the moment it
 * reaches its mature stage the lock releases and goal settings can change
 * again. Plants without `lockGoal` never hold a lock (older/legacy plants).
 */
export function goalLockInfo(garden: GardenState): GoalLockInfo {
  const keepers: GoalLockKeeper[] = [];
  for (const plant of garden.plants) {
    if (!plant.lockGoal) continue;
    const species = getSpecies(plant.speciesId);
    if (!species) continue;
    if (plant.monthsGrown >= species.monthsToMature) continue;
    keepers.push({
      plantId: plant.id,
      name: plant.name,
      species,
      monthsGrown: plant.monthsGrown,
      monthsToMature: species.monthsToMature,
      remainingMonths: Math.max(0, species.monthsToMature - plant.monthsGrown),
    });
  }
  keepers.sort((a, b) => a.remainingMonths - b.remainingMonths);
  return { locked: keepers.length > 0, keepers };
}

export interface GardenSummary {
  plants: number;
  mature: number;
  byKind: Record<PlantKind, number>;
  averageProgress: number;
  recentlyGrown: Plant[];
}

export function summarizeGarden(garden: GardenState, now = Date.now()): GardenSummary {
  const byKind: Record<PlantKind, number> = { tree: 0, flower: 0, small: 0 };
  let mature = 0;
  let progressSum = 0;
  for (const plant of garden.plants) {
    const species = getSpecies(plant.speciesId);
    if (!species) continue;
    byKind[species.kind] += 1;
    const info = stageFor(species, plant.monthsGrown);
    if (info.stage.id === "mature") mature += 1;
    progressSum += info.ratio;
  }
  const recentlyGrown = [...garden.plants]
    .filter((p) => now - p.plantedAt < 7 * 86_400_000)
    .sort((a, b) => b.plantedAt - a.plantedAt)
    .slice(0, 5);
  return {
    plants: garden.plants.length,
    mature,
    byKind,
    averageProgress: garden.plants.length > 0 ? progressSum / garden.plants.length : 0,
    recentlyGrown,
  };
}

export function virtualAge(months: number): string {
  if (months < 12) return `${months} virtual month${months === 1 ? "" : "s"}`;
  const years = Math.floor(months / 12);
  const rest = months % 12;
  return `${years} virtual year${years === 1 ? "" : "s"}${rest ? ` ${rest}m` : ""}`;
}

/* ------------------------------- import ---------------------------------- */

/** Merge two gardens without ever losing progress or unlocked species. */
export function mergeGarden(current: GardenState, incoming: GardenState, now = Date.now()): GardenState {
  const plantsById = new Map<string, Plant>();
  for (const p of current.plants) plantsById.set(p.id, p);
  for (const p of incoming.plants) {
    const existing = plantsById.get(p.id);
    if (!existing) {
      plantsById.set(p.id, p);
    } else {
      const species = getSpecies(existing.speciesId) ?? getSpecies(p.speciesId);
      const maxMonths = species?.monthsToMature ?? Math.max(existing.monthsGrown, p.monthsGrown);
      plantsById.set(p.id, {
        ...existing,
        monthsGrown: Math.min(maxMonths, Math.max(existing.monthsGrown, p.monthsGrown)),
        plantedAt: Math.min(existing.plantedAt, p.plantedAt),
        lockGoal: existing.lockGoal || p.lockGoal,
      });
    }
  }
  const eventsByKey = new Map<string, GrowthEvent>();
  for (const e of current.growthEvents) eventsByKey.set(e.dayKey, e);
  for (const e of incoming.growthEvents) if (!eventsByKey.has(e.dayKey)) eventsByKey.set(e.dayKey, e);
  const unlocked = [...new Set([...current.unlocked, ...incoming.unlocked])];
  return {
    ...current,
    plants: [...plantsById.values()].slice(0, MAX_PLANTS),
    creditsApplied: Math.max(current.creditsApplied, incoming.creditsApplied),
    unlocked,
    growthEvents: [...eventsByKey.values()].sort((a, b) => a.creditIndex - b.creditIndex).slice(-800),
    settings: current.updatedAt >= incoming.updatedAt ? current.settings : incoming.settings,
    updatedAt: now,
  };
}

export function sanitizeGarden(raw: unknown, now = Date.now()): GardenState {
  const base = defaultGarden(now);
  if (!raw || typeof raw !== "object") return base;
  const r = raw as Record<string, unknown>;
  const plantsRaw = Array.isArray(r.plants) ? r.plants : [];
  const plants: Plant[] = [];
  for (const p of plantsRaw) {
    if (!p || typeof p !== "object") continue;
    const o = p as Record<string, unknown>;
    const speciesId = String(o.speciesId ?? "");
    const species = getSpecies(speciesId);
    if (!species) continue;
    const months = Math.max(0, Math.min(species.monthsToMature, Number(o.monthsGrown) || 0));
    plants.push({
      id: typeof o.id === "string" && o.id ? o.id : uid(),
      speciesId,
      name: String(o.name ?? species.name),
      plantedAt: Number(o.plantedAt) || now,
      monthsGrown: months,
      x: Math.max(-20, Math.min(20, Number(o.x) || 0)),
      z: Math.max(-20, Math.min(20, Number(o.z) || 0)),
      rotation: Number(o.rotation) || 0,
      scale: Math.max(0.6, Math.min(1.6, Number(o.scale) || 1)),
      lockGoal: Boolean(o.lockGoal),
    });
  }
  const creditsApplied = Math.max(0, Math.floor(Number(r.creditsApplied) || 0));
  const unlocked = new Set<string>(base.unlocked);
  if (Array.isArray(r.unlocked)) {
    for (const id of r.unlocked) if (typeof id === "string" && getSpecies(id)) unlocked.add(id);
  }
  const settingsRaw = (r.settings ?? {}) as Record<string, unknown>;
  const timeMode: TimeMode =
    settingsRaw.timeMode === "sunrise" ||
    settingsRaw.timeMode === "day" ||
    settingsRaw.timeMode === "sunset" ||
    settingsRaw.timeMode === "night"
      ? settingsRaw.timeMode
      : "auto";
  const quality: GardenQuality =
    settingsRaw.quality === "high" || settingsRaw.quality === "medium" || settingsRaw.quality === "low"
      ? settingsRaw.quality
      : "auto";
  const eventsRaw = Array.isArray(r.growthEvents) ? r.growthEvents : [];
  const growthEvents: GrowthEvent[] = [];
  for (const e of eventsRaw) {
    if (!e || typeof e !== "object") continue;
    const o = e as Record<string, unknown>;
    const dayKey = String(o.dayKey ?? "");
    if (!dayKey) continue;
    growthEvents.push({
      id: String(o.id ?? `growth-${dayKey}`),
      dayKey,
      creditIndex: Math.max(1, Number(o.creditIndex) || 1),
      appliedAt: Number(o.appliedAt) || now,
      plants: Math.max(0, Number(o.plants) || 0),
    });
  }
  return {
    id: "garden",
    plants: plants.slice(0, MAX_PLANTS),
    creditsApplied,
    unlocked: [...unlocked],
    settings: {
      timeMode,
      quality,
      expanded: Boolean(settingsRaw.expanded),
    },
    growthEvents: growthEvents.slice(-800),
    createdAt: Number(r.createdAt) || now,
    updatedAt: now,
  };
}
