import { buildTerrain } from './terrain.js';
import { buildImpostors } from './impostors.js';

// Distant world: terrain, mountains, forests. Each later arc adds a builder here
// (suburbs, town centre, lake shore, near ring, life).
export async function buildWorld(progress){
  const t = buildTerrain();
  await progress('Planting the forests…', 0.83);
  buildImpostors(t.fineGrid);
}
