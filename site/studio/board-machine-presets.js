import { openMachineFiles } from "./machine-files.js";
import { starterMachines, validateMachine } from "./machine-runner.js";

export async function chooseBoardRecipes() {
  const machines = new Map(starterMachines.map((recipe) => [recipe.id, recipe]));
  let database;
  try {
    database = await openMachineFiles();
    for (const recipe of await database.recipes()) {
      if (!recipe?.id) continue;
      try {
        validateMachine(recipe);
        machines.set(recipe.id, recipe);
      } catch {
        // Other saved machines remain usable if an older recipe references a retired brick.
      }
    }
  } catch {
    // The starter machines also work when browser storage is unavailable.
  } finally {
    database?.close();
  }
  return structuredClone([...machines.values()]);
}
