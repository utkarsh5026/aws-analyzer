/**
 * The MD5 of some bytes, as hex: what S3 gives as a small file's ETag, so the page can tell a file that's there
 * already from another of the same name (browsers' own crypto has no MD5). It guards nothing: S3 checks the upload.
 */

const BLOCK = 64;
const LENGTH_BYTES = 8;
const WORDS = 16;
const START = [0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476];
const SHIFTS = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21];
const SINES = Array.from({ length: BLOCK }, (_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 2 ** 32) | 0);

function padded(bytes: Uint8Array): DataView {
  const length = Math.ceil((bytes.length + 1 + LENGTH_BYTES) / BLOCK) * BLOCK;
  const all = new Uint8Array(length);
  all.set(bytes);
  all[bytes.length] = 0x80;
  const view = new DataView(all.buffer);
  view.setUint32(length - 8, (bytes.length * 8) >>> 0, true);
  view.setUint32(length - 4, Math.floor(bytes.length / 2 ** 29), true);
  return view;
}

/** Each round's mix of three words, and which word of the block it takes at step i. */
const ROUNDS: { mix: (b: number, c: number, d: number) => number; word: (i: number) => number }[] = [
  { mix: (b, c, d) => (b & c) | (~b & d), word: (i) => i },
  { mix: (b, c, d) => (d & b) | (~d & c), word: (i) => (5 * i + 1) % WORDS },
  { mix: (b, c, d) => b ^ c ^ d, word: (i) => (3 * i + 5) % WORDS },
  { mix: (b, c, d) => c ^ (b | ~d), word: (i) => (7 * i) % WORDS },
];

function hexOf(words: number[]): string {
  const view = new DataView(new ArrayBuffer(words.length * 4));
  words.forEach((word, i) => {
    view.setInt32(i * 4, word, true);
  });
  return Array.from(new Uint8Array(view.buffer), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function md5(bytes: Uint8Array): string {
  const view = padded(bytes);
  let [a0 = 0, b0 = 0, c0 = 0, d0 = 0] = START;
  for (let at = 0; at < view.byteLength; at += BLOCK) {
    let [a, b, c, d] = [a0, b0, c0, d0];
    for (let i = 0; i < BLOCK; i += 1) {
      const quarter = i >> 4;
      const round = ROUNDS[quarter];
      if (!round) break;
      const mixed = (a + round.mix(b, c, d) + (SINES[i] ?? 0) + view.getInt32(at + round.word(i) * 4, true)) | 0;
      const shift = SHIFTS[quarter * 4 + (i % 4)] ?? 0;
      a = d;
      d = c;
      c = b;
      b = (b + ((mixed << shift) | (mixed >>> (32 - shift)))) | 0;
    }
    a0 = (a0 + a) | 0;
    b0 = (b0 + b) | 0;
    c0 = (c0 + c) | 0;
    d0 = (d0 + d) | 0;
  }
  return hexOf([a0, b0, c0, d0]);
}
