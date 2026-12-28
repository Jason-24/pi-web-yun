// Run with node scripts/export-icons.mjs after editing the PI-YUN SVG.
import { readFile, writeFile } from "node:fs/promises";
import sharp from "sharp";

const root = new URL("../", import.meta.url);
const mark = sharp(await readFile(new URL("public/icons/yun-mark.svg", root)));

async function save(data, ...paths) {
  for (const path of paths) await writeFile(new URL(path, root), data);
}

function png(size, opaque = false) {
  const image = mark.clone().resize(size, size);
  // Apple applies its own corner mask to a square, opaque home-screen tile.
  if (opaque) image.flatten({ background: "#fcd52e" });
  return image.png({ compressionLevel: 9, palette: true, dither: 0 }).toBuffer();
}

async function ico(sizes) {
  // ICONDIR followed by one 16-byte directory entry per PNG frame.
  const header = Buffer.alloc(6 + 16 * sizes.length);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(sizes.length, 4);
  const frames = [];
  let offset = header.length;
  for (const size of sizes) {
    const frame = await mark.clone().resize(size, size).png({ compressionLevel: 9 }).toBuffer();
    const entry = 6 + 16 * frames.length;
    header[entry] = header[entry + 1] = size === 256 ? 0 : size;
    header.writeUInt16LE(1, entry + 4);
    header.writeUInt16LE(32, entry + 6);
    header.writeUInt32LE(frame.length, entry + 8);
    header.writeUInt32LE(offset, entry + 12);
    frames.push(frame);
    offset += frame.length;
  }
  return Buffer.concat([header, ...frames]);
}

await save(await png(192), "public/icons/yun-mark-192.png", "public/icons/icon-192.png");
await save(await png(512), "public/icons/yun-mark-512.png", "public/icons/icon-512.png",
  "site/icon.png", "packaging/android/app/src/main/res/drawable-nodpi/logo.png");
await save(await png(180, true), "public/icons/yun-mark-apple-touch.png", "public/icons/apple-touch-icon.png",
  "site/apple-touch-icon.png");
await save(await ico([16, 20, 24, 32, 40, 48, 64, 128, 256]), "app/favicon.ico", "packaging/windows/launcher/pi-yun.ico");
