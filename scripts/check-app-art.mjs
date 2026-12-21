#!/usr/bin/env node
import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const ART = join(ROOT, "app-v2/public/art");

const assets = [
  ["empty-discover.png", 768, 512, "app-v2/src/screens/Discover.tsx"],
  ["empty-pipeline.png", 768, 512, "app-v2/src/screens/Pipeline.tsx"],
  ["empty-stories.png", 768, 512, "app-v2/src/screens/StoryMemory.tsx"],
  ["empty-interview.png", 768, 512, "app-v2/src/screens/MockSetup.tsx"],
  ["empty-research.png", 768, 512, "app-v2/src/screens/OpportunityRoom.tsx"],
  ["empty-steps.png", 768, 512, "app-v2/src/screens/OpportunityRoom.tsx"],
  ["empty-debrief.png", 768, 512, "app-v2/src/screens/OpportunityRoom.tsx"],
  ["v2-offer-celebration.png", 768, 512, "app-v2/src/components/StageMenuControl.tsx"],
  ["v2-second-device-guide.png", 768, 512, "app-v2/src/screens/LiveSetup.tsx"],
  ["art-greenroom-door.png", 410, 600, "app-v2/src/components/shell/AiPanel.tsx"],
];

const failures = [];
for (const [name, expectedWidth, expectedHeight, source] of assets) {
  const file = join(ART, name);
  if (!existsSync(file)) {
    failures.push(`${name}: file is missing`);
    continue;
  }
  const png = readFileSync(file);
  const isPng = png.length > 24 && png.readUInt32BE(0) === 0x89504e47;
  if (!isPng) {
    failures.push(`${name}: expected a PNG source asset`);
    continue;
  }
  const width = png.readUInt32BE(16);
  const height = png.readUInt32BE(20);
  if (width !== expectedWidth || height !== expectedHeight) {
    failures.push(`${name}: expected ${expectedWidth}×${expectedHeight}, received ${width}×${height}`);
  }
  if (!png.includes(Buffer.from("impeccable:prompt", "latin1"))) {
    failures.push(`${name}: generation prompt metadata is missing`);
  }
  if (statSync(file).size > 650_000) {
    failures.push(`${name}: source exceeds the 650 KB App delivery budget`);
  }

  const deliveryName = name.replace(/\.png$/, ".webp");
  const deliveryFile = join(ART, deliveryName);
  if (!existsSync(deliveryFile)) {
    failures.push(`${deliveryName}: WebP delivery asset is missing`);
    continue;
  }
  const webp = readFileSync(deliveryFile);
  const isWebp = webp.length > 16 && webp.toString("ascii", 0, 4) === "RIFF" && webp.toString("ascii", 8, 12) === "WEBP";
  if (!isWebp) {
    failures.push(`${deliveryName}: expected a WebP delivery asset`);
  }
  if (statSync(deliveryFile).size >= statSync(file).size) {
    failures.push(`${deliveryName}: delivery asset must be smaller than its PNG fallback`);
  }
  if (statSync(deliveryFile).size > 100_000) {
    failures.push(`${deliveryName}: delivery asset exceeds the 100 KB App delivery budget`);
  }

  const sourceText = readFileSync(join(ROOT, source), "utf8");
  if (!sourceText.includes(`/art/${name}`)) {
    failures.push(`${name}: expected a PNG fallback reference in ${source}`);
  }
  if (!sourceText.includes(`/art/${deliveryName}`)) {
    failures.push(`${deliveryName}: expected an active WebP reference in ${source}`);
  }
}

const home = readFileSync(join(ROOT, "app-v2/src/screens/CommandHome.tsx"), "utf8");
if (!home.includes('/art/art-greenroom-door.png') || !home.includes('/art/art-greenroom-door.webp')) {
  failures.push("art-greenroom-door: mobile assistant home WebP/fallback references are missing");
}

const webpImage = readFileSync(join(ROOT, "app-v2/src/components/WebpImage.tsx"), "utf8");
if (!webpImage.includes('<source srcSet={webp} type="image/webp" />') || !webpImage.includes('<img {...image} src={fallback} />')) {
  failures.push("WebpImage: expected WebP source plus original-image fallback");
}

for (const retired of ["empty-studio.png", "v2-empty-pipeline.png", "v2-empty-stories.png", "v2-empty-interview-dark.png"]) {
  if (existsSync(join(ART, retired))) failures.push(`${retired}: retired duplicate must not return`);
}

if (failures.length) {
  console.error(`App illustration check failed (${failures.length}):`);
  failures.forEach((failure) => console.error(`  - ${failure}`));
  process.exit(1);
}

console.log(`App illustration check passed: ${assets.length} active assets have compact WebP delivery, original fallbacks, and traceable sources.`);
