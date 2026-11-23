import { closeStore, migrate } from "../lib/studio/store.ts";
try {
  await migrate();
  console.log("FCCS file workspace tables are ready.");
} finally {
  await closeStore();
}
