import {createHash} from "node:crypto";
import {readFile} from "node:fs/promises";

export async function courtSourceDigest() {
  const files=["court-animation.mjs","court-motion-geometry.mjs","court-patrol-motion.mjs",
    "court-timeline.mjs","court-work-dance.mjs","court-troupe.mjs","court-duty-motion.mjs","court-zones.mjs","court-sprite-measurements.json","public/assets/court-hall-hd.calibration.json","package-lock.json"];
  const hash=createHash("sha256");
  for(const file of files) hash.update(file).update(await readFile(new URL(file,import.meta.url)));
  return hash.digest("hex");
}
