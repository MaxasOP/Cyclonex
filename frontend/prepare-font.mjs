import { gunzipSync } from "node:zlib";
import { mkdirSync, writeFileSync } from "node:fs";

// Keep the licensed webfont out of the public source repository.
const encoded = process.env.CYCLONEX_ID_GROTESK_GZIP;
if (encoded) {
  const font = gunzipSync(Buffer.from(encoded, "base64"));
  if (font.readUInt32BE(0) !== 0x00010000) throw new Error("Expected a TrueType font");
  const directory = new URL("./public/fonts/", import.meta.url);
  mkdirSync(directory, { recursive: true });
  writeFileSync(new URL("IDGrotesk-Regular.ttf", directory), font);
}
