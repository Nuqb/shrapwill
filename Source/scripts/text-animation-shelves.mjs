import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

// These downloads have only Trending, Test or a direction in their local
// category records. File them by the behavior in their sample when Trending is hidden.
const assignments = {
  'Fade&Blur': [
    '27_27_text_out_Curtain_Close',
    '27_text_in_Pixel_Unveil_1',
    '27_text_in_RichTick',
    '27_text_in_Wipe_Down_1',
    '27_text_in_Wipe_In_01',
    '27_text_in_Wipe_In_Cyan',
    '27_text_in_Wipe_In_Green',
    '27_text_in_Wipe_In_Red',
    '27_text_out_Letter_Echo_1',
    '27_text_out_Pixelate',
    '27_text_in_Neon_Drift_01',
    '27_text_in_Light_Up_1',
  ],
  Zoom: [
    '27_text_in_Twrl',
    '27_text_in_Jump_from_Below',
    '27_text_in_Lower-left_Rotation_Appears',
    '27_text_in_Roll_clockwise',
    '27_text_in_Rotate_Upwards',
    '27_text_in_Up_Dir_Insert',
  ],
  Typing: [
    '27_text_in_Aqua_Glow',
    '27_text_in_Electric_Pop',
    '27_text_in_Lime_Bloom',
    '27_text_in_Peach_Glow',
    '27_text_in_Tropical_Glow',
    '27_text_in_Violet_Lime',
    '27_text_in_Citrus_Pop',
    '27_text_in_Neon_Flame',
    '27_text_in_New_Year_Typewriter_Text',
    '27_text_in_Slot_Shuffle_1',
    '27_text_out_Highlight_FUKE',
  ],
  'Motion & Path': ['27_text_in_Queue_Text'],
  'Particle Light': [
    '27_text_in_Electric_Burst',
    '27_text_in_Electric_Slash',
    '27_text_in_Neon_Lights_Flickering',
    '27_text_in_Particle_Release',
    '27_text_in_Star_Flash',
    '27_text_in_Starlight_Shatter',
    '27_text_in_Starry_Burst',
    '27_text_in_Water_Splash',
    '27_text_in_Wind_Sweep',
    '27_text_out_Neon_Spin_01',
    '27_text_out_Neon_Spin_Blue',
    '27_text_out_Neon_Spin_Green',
    '27_text_out_Neon_Spin_Red',
  ],
  Motion: [
    '27_text_loop_Eye_Follow_1',
    '27_text_loop_Floating_01',
    '27_text_loop_Orbit_II_1',
    '27_text_loop_Palpitation_01',
    '27_text_loop_Sway_1',
    '27_text_loop_Vortex_Text',
  ],
  VFX: [
    '27_text_loop_Chalk_Outline_Text',
    '27_text_loop_Glow_Shutoff_Text',
    '27_text_loop_Techno_01',
  ],
  Slide: ['27_text_out_Random_Bounce_Text', '27_text_out_Wave_1'],
};
export const uncategorizedShelf = new Map(
  Object.entries(assignments).flatMap(([shelf, folders]) =>
    folders.map((folder) => [folder, shelf]),
  ),
);

export function textAnimationShelves(downloads) {
  const database = path.resolve(downloads, '../../resInfo.db');
  if (!fs.existsSync(database)) return new Map();
  const db = new DatabaseSync(database, { readOnly: true });
  const ranks = new Map();
  try {
    const pages = db
      .prepare(
        "select pageInfo_key, pageInfo_json from resourcePageInfos where pageInfo_key like 'en_Cache_Id_%text_animationV15_%'",
      )
      .all();
    for (const page of pages) {
      const match = page.pageInfo_key.match(/Cache_Id_(\d+)_.+_PageIndex_(\d+)/);
      if (!match) continue;
      const { pagination, list } = JSON.parse(page.pageInfo_json);
      for (const [index, preset] of (list ?? []).entries()) {
        const row = ranks.get(preset.id) ?? {};
        row[match[1]] = (Number(match[2]) - 1) * pagination.per_page + index;
        ranks.set(preset.id, row);
      }
    }
    return ranks;
  } finally {
    db.close();
  }
}
