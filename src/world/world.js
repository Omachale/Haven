import { buildTerrain } from './terrain.js';

// Distant world: terrain, mountains, forests. Each later arc adds a builder here
// (suburbs, town centre, lake shore, near ring, life).
export async function buildWorld(progress){
  buildTerrain();
}
