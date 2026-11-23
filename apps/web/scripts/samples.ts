import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { zipSync, strToU8 } from "fflate";
import { sampleFiles } from "../lib/studio/samples.ts";
const target = path.resolve(process.argv[2] || "../../samples/file-workbench");
await mkdir(target, { recursive: true });
const files = sampleFiles();
for (const [name, content] of Object.entries(files))
  await writeFile(path.join(target, name), content);
await writeFile(
  path.join(target, "FCCS-Synthetic-Samples.zip"),
  zipSync(
    Object.fromEntries(
      Object.entries(files).map(([name, content]) => [name, strToU8(content)]),
    ),
  ),
);
console.log(
  "Wrote " +
    Object.keys(files).length +
    " synthetic fixtures and ZIP to " +
    target,
);
