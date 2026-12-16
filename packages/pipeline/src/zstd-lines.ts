import { createReadStream } from "node:fs";
import * as zlib from "node:zlib";
import { Decompress } from "fzstd";

/**
 * Stream a .jsonl.zst file line by line without loading it into memory.
 * Uses Node's built-in zstd (22.15+/24) when present, else the pure-JS fzstd decoder.
 */
export async function* zstdLines(path: string): AsyncGenerator<string> {
  const decoder = new TextDecoder("utf-8");
  let buf = "";
  for await (const chunk of decompressed(path)) {
    buf += decoder.decode(chunk, { stream: true });
    let nl: number;
    while ((nl = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, nl);
      buf = buf.slice(nl + 1);
      if (line) yield line;
    }
  }
  buf += decoder.decode();
  if (buf.trim()) yield buf;
}

type ZlibWithZstd = typeof zlib & { createZstdDecompress?: () => NodeJS.ReadWriteStream };

async function* decompressed(path: string): AsyncGenerator<Uint8Array> {
  const z = zlib as ZlibWithZstd;
  if (typeof z.createZstdDecompress === "function") {
    yield* createReadStream(path).pipe(z.createZstdDecompress()) as AsyncIterable<Uint8Array>;
    return;
  }
  const out: Uint8Array[] = [];
  const dec = new Decompress((data) => out.push(data));
  for await (const chunk of createReadStream(path) as AsyncIterable<Buffer>) {
    dec.push(new Uint8Array(chunk.buffer, chunk.byteOffset, chunk.byteLength));
    while (out.length) yield out.shift()!;
  }
  dec.push(new Uint8Array(0), true);
  while (out.length) yield out.shift()!;
}
