import { buildTerrain } from './terrain.js';
import { buildImpostors } from './impostors.js';
import { buildSuburbs, updateSuburbs } from './suburbs.js';
import { buildTown, updateTown } from './town.js';

// Distant world: terrain, mountains, forests and settlements. Each arc adds a
// builder here (town centre, lake shore, near ring, life) and, if it animates,
// an update call in updateWorld().
export async function buildWorld(progress){
  const t = buildTerrain();
  await progress('Planting the forests…', 0.82);
  buildImpostors(t.fineGrid);
  await progress('Building the suburbs…', 0.86);
  buildSuburbs();
  await progress('Ruining the town…', 0.88);
  buildTown();
}
export function updateWorld(t){
  updateSuburbs();
  updateTown(t);
}
