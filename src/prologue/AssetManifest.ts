// Reproduced by python scripts/audit-assets.py --export; curated PNGs only.
export interface PrologueAsset {
  key: string; path: string; kind: 'image' | 'spritesheet'; width: number; height: number;
  frameWidth?: number; frameHeight?: number; endFrame?: number;
  sourcePath: string; status: 'approved' | 'TEMP'; use: string;
}

export const PROLOGUE_ASSETS = [
  {
    "key": "p-hero",
    "path": "assets/prologue/characters/hero.png",
    "kind": "spritesheet",
    "width": 384,
    "height": 44,
    "sourcePath": "01_characters_animations/01_early_game_sketches/01_hero_atlas.png",
    "status": "approved",
    "use": "Young human protagonist; no powers or cursed armour",
    "frameWidth": 32,
    "frameHeight": 44,
    "endFrame": 11
  },
  {
    "key": "p-heir",
    "path": "assets/prologue/characters/heir.png",
    "kind": "spritesheet",
    "width": 384,
    "height": 44,
    "sourcePath": "01_characters_animations/01_early_game_sketches/02_heir_atlas.png",
    "status": "approved",
    "use": "Second heir; no keeper ring",
    "frameWidth": 32,
    "frameHeight": 44,
    "endFrame": 11
  },
  {
    "key": "p-recruit",
    "path": "assets/prologue/characters/recruit.png",
    "kind": "spritesheet",
    "width": 384,
    "height": 44,
    "sourcePath": "01_characters_animations/01_early_game_sketches/03_recruit_atlas.png",
    "status": "approved",
    "use": "Recruit / scribe / helper TEMP role assignment",
    "frameWidth": 32,
    "frameHeight": 44,
    "endFrame": 11
  },
  {
    "key": "p-knight",
    "path": "assets/prologue/characters/knight.png",
    "kind": "spritesheet",
    "width": 384,
    "height": 44,
    "sourcePath": "01_characters_animations/01_early_game_sketches/04_knight_atlas.png",
    "status": "approved",
    "use": "Mentor / father / armorer TEMP role assignment",
    "frameWidth": 32,
    "frameHeight": 44,
    "endFrame": 11
  },
  {
    "key": "p-bush",
    "path": "assets/prologue/props/bush.png",
    "kind": "image",
    "width": 57,
    "height": 37,
    "sourcePath": "02_world_environment/legacy_seal_environment/03_trade_road/green_shrub.png",
    "status": "approved",
    "use": "Roadside bushes"
  },
  {
    "key": "p-sign",
    "path": "assets/prologue/props/sign.png",
    "kind": "image",
    "width": 101,
    "height": 96,
    "sourcePath": "02_world_environment/legacy_seal_environment/03_trade_road/wood_signpost.png",
    "status": "approved",
    "use": "Road direction sign"
  },
  {
    "key": "p-rock",
    "path": "assets/prologue/props/rock.png",
    "kind": "image",
    "width": 67,
    "height": 44,
    "sourcePath": "02_world_environment/legacy_seal_environment/03_trade_road/rock_pair.png",
    "status": "approved",
    "use": "Roadside stones"
  },
  {
    "key": "p-tree",
    "path": "assets/prologue/props/tree.png",
    "kind": "image",
    "width": 51,
    "height": 83,
    "sourcePath": "02_world_environment/legacy_seal_environment/03_trade_road/pine_tree.png",
    "status": "approved",
    "use": "Roadside vegetation"
  },
  {
    "key": "p-bookshelf",
    "path": "assets/prologue/props/bookshelf.png",
    "kind": "image",
    "width": 62,
    "height": 144,
    "sourcePath": "02_world_environment/legacy_seal_environment/02_capital/bookshelf.png",
    "status": "approved",
    "use": "OPTIONAL_UNUSED: reviewed source retained; current planar renderer uses ART_PLACEHOLDER schematic to match collision footprint"
  },
  {
    "key": "p-crate",
    "path": "assets/prologue/props/crate.png",
    "kind": "image",
    "width": 57,
    "height": 52,
    "sourcePath": "02_world_environment/legacy_seal_environment/02_capital/wooden_crate.png",
    "status": "approved",
    "use": "Supplies / road evidence surroundings"
  },
  {
    "key": "p-cart",
    "path": "assets/prologue/props/cart.png",
    "kind": "image",
    "width": 110,
    "height": 105,
    "sourcePath": "02_world_environment/legacy_seal_environment/02_capital/merchant_cart.png",
    "status": "approved",
    "use": "Abandoned cart, mundane investigation"
  },
  {
    "key": "p-desk",
    "path": "assets/prologue/props/desk.png",
    "kind": "image",
    "width": 105,
    "height": 116,
    "sourcePath": "02_world_environment/legacy_seal_environment/02_capital/writing_desk.png",
    "status": "approved",
    "use": "OPTIONAL_UNUSED: reviewed source retained; current planar renderer uses ART_PLACEHOLDER schematic to match collision footprint"
  },
  {
    "key": "p-bench",
    "path": "assets/prologue/props/bench.png",
    "kind": "image",
    "width": 100,
    "height": 56,
    "sourcePath": "02_world_environment/legacy_seal_environment/02_capital/wood_counter.png",
    "status": "approved",
    "use": "OPTIONAL_UNUSED: reviewed source retained; current planar renderer uses ART_PLACEHOLDER schematic to match collision footprint"
  },
  {
    "key": "p-barrel",
    "path": "assets/prologue/props/barrel.png",
    "kind": "image",
    "width": 39,
    "height": 49,
    "sourcePath": "02_world_environment/legacy_seal_environment/02_capital/wooden_barrel.png",
    "status": "approved",
    "use": "Castle and road supplies"
  },
  {
    "key": "p-chest",
    "path": "assets/prologue/props/chest.png",
    "kind": "image",
    "width": 47,
    "height": 55,
    "sourcePath": "02_world_environment/legacy_seal_environment/02_capital/wood_chest.png",
    "status": "approved",
    "use": "Armory storage"
  },
  {
    "key": "p-anvil",
    "path": "assets/prologue/props/anvil.png",
    "kind": "image",
    "width": 78,
    "height": 55,
    "sourcePath": "02_world_environment/legacy_seal_environment/02_capital/anvil.png",
    "status": "approved",
    "use": "Armory anvil"
  },
  {
    "key": "p-campfire",
    "path": "assets/prologue/props/campfire.png",
    "kind": "image",
    "width": 60,
    "height": 60,
    "sourcePath": "02_world_environment/legacy_seal_environment/04_story_objects/campfire.png",
    "status": "approved",
    "use": "Mundane road camp; no ritual use"
  },
  {
    "key": "p-dummy",
    "path": "assets/prologue/props/dummy.png",
    "kind": "image",
    "width": 88,
    "height": 106,
    "sourcePath": "02_world_environment/legacy_seal_environment/01_castle/training_dummy.png",
    "status": "approved",
    "use": "Training courtyard"
  },
  {
    "key": "p-rack",
    "path": "assets/prologue/props/rack.png",
    "kind": "image",
    "width": 80,
    "height": 104,
    "sourcePath": "02_world_environment/legacy_seal_environment/01_castle/weapons_rack.png",
    "status": "approved",
    "use": "OPTIONAL_UNUSED: reviewed source retained; current planar renderer uses ART_PLACEHOLDER schematic to match collision footprint"
  },
  {
    "key": "p-torch",
    "path": "assets/prologue/props/torch.png",
    "kind": "image",
    "width": 53,
    "height": 80,
    "sourcePath": "02_world_environment/legacy_seal_environment/01_castle/wall_torch.png",
    "status": "approved",
    "use": "Castle lighting decoration"
  },
  {
    "key": "p-banner",
    "path": "assets/prologue/props/banner.png",
    "kind": "image",
    "width": 62,
    "height": 96,
    "sourcePath": "02_world_environment/legacy_seal_environment/01_castle/guard_banner_blue.png",
    "status": "approved",
    "use": "Neutral castle banner; heraldry TEMP"
  },
  {
    "key": "p-door",
    "path": "assets/prologue/props/door.png",
    "kind": "image",
    "width": 60,
    "height": 79,
    "sourcePath": "02_world_environment/legacy_seal_environment/01_castle/oak_door.png",
    "status": "approved",
    "use": "Doorway sprite"
  },
  {
    "key": "p-floor-stone",
    "path": "assets/prologue/terrain/floor-stone.png",
    "kind": "image",
    "width": 48,
    "height": 48,
    "sourcePath": "02_world_environment/legacy_seal_environment/05_terrain_tiles/castle_cobblestone_dark.png",
    "status": "approved",
    "use": "Courtyard paving"
  },
  {
    "key": "p-floor-grass",
    "path": "assets/prologue/terrain/floor-grass.png",
    "kind": "image",
    "width": 48,
    "height": 48,
    "sourcePath": "02_world_environment/legacy_seal_environment/05_terrain_tiles/forest_grass.png",
    "status": "approved",
    "use": "Road verges"
  },
  {
    "key": "p-floor-castle",
    "path": "assets/prologue/terrain/floor-castle.png",
    "kind": "image",
    "width": 48,
    "height": 48,
    "sourcePath": "02_world_environment/legacy_seal_environment/05_terrain_tiles/castle_flagstone.png",
    "status": "approved",
    "use": "Interior paving"
  },
  {
    "key": "p-floor-dirt",
    "path": "assets/prologue/terrain/floor-dirt.png",
    "kind": "image",
    "width": 48,
    "height": 48,
    "sourcePath": "02_world_environment/legacy_seal_environment/05_terrain_tiles/trade_road_dirt.png",
    "status": "approved",
    "use": "Trade road surface"
  },
  {
    "key": "p-floor-gravel",
    "path": "assets/prologue/terrain/floor-gravel.png",
    "kind": "image",
    "width": 48,
    "height": 48,
    "sourcePath": "02_world_environment/legacy_seal_environment/05_terrain_tiles/road_gravel.png",
    "status": "approved",
    "use": "Gravel/scuffed road"
  },
  {
    "key": "p-bandit",
    "path": "assets/prologue/characters/bandit-temp.png",
    "kind": "spritesheet",
    "width": 384,
    "height": 44,
    "frameWidth": 32,
    "frameHeight": 44,
    "endFrame": 11,
    "sourcePath": "01_characters_animations/01_early_game_sketches/03_recruit_atlas.png",
    "status": "TEMP",
    "use": "Human armed road opponent; derived recruit recolour, spear silhouette retained; not cultist"
  }
] as const satisfies readonly PrologueAsset[];

export type PrologueAssetKey = typeof PROLOGUE_ASSETS[number]['key'];

declare global {
  interface Window { __NP_EMBEDDED_ASSETS?: Readonly<Record<string, string>> }
}

/** Preserve Vite base paths, including deployments beneath /repository/. */
export function prologueAssetUrl(path: string): string {
  const relative = path.replace(/^\//, '');
  const embedded = typeof window === 'undefined' ? undefined : window.__NP_EMBEDDED_ASSETS?.[relative];
  if (embedded?.startsWith('data:image/png;base64,')) return embedded;
  return `${import.meta.env?.BASE_URL ?? '/'}${relative}`;
}

/** Small provided atlases: three frames per direction, feet anchor, integer scale 2. */
export const PROLOGUE_DIRECTIONS = { down: 0, up: 3, left: 6, right: 9 } as const;
