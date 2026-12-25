import { buildTerrain } from './terrain.js';
import { buildImpostors } from './impostors.js';
import { buildSuburbs, updateSuburbs } from './suburbs.js';
import { buildTown, updateTown } from './town.js';
import { planLake, buildLake, updateLake } from './lake.js';
import { weather } from '../weather.js';
import { planNearRing, buildNearRing } from './nearring.js';
import { buildCreatures, updateCreatures } from './creatures.js';
import { buildFires, updateFires } from './fires.js';
import { planFields, buildFields, updateFields } from './fields.js';
import { planSouth, buildSouth } from './south.js';
import { planFlanks, buildFlanks, updateFlanks } from './flanks.js';
import { planRural, buildRural } from './rural.js';
import { buildApartmentSpots } from './apartments.js';
import { farScene } from '../atmosphere.js';

// Distant world: terrain, mountains, forests and settlements. Each arc adds a
// builder here (town centre, lake shore, near ring, life) and, if it animates,
// an update call in updateWorld().
export async function buildWorld(progress){
  const t = buildTerrain();
  await progress('Planting the forests…', 0.82);
  buildImpostors(t.fineGrid);
  planLake();
  planNearRing();
  planFields();
  planSouth();
  planFlanks();
  planRural();
  await progress('Building the suburbs…', 0.86);
  buildSuburbs();
  buildLake();
  buildNearRing();
  buildFields();
  await progress('Ruining the town…', 0.88);
  buildTown();
  buildSouth();
  buildFlanks();
  buildRural();
  buildApartmentSpots();   // candidate outlines - remove once a spot is chosen
  buildFires();
  buildCreatures();
}
export function updateWorld(t){
  updateSuburbs();
  updateTown(t);
  updateLake(t, weather.amt);
  updateFires(t, farScene.fog && farScene.fog.color);
  updateCreatures(t);
  updateFields(t);
  updateFlanks(t);
}
