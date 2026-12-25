"use strict";

// Puts H.264 pictures from a VideoEncoder in an MP4 file (ISO 14496-12 and 14496-15): one video track with a fixed number
// of pictures a second, and the index in front, so a player can start and jump at once.
// chunks: [{ data, key }] in the order of the film, avcC: the decoderConfig.description the encoder gave.
function mp4File({ w, h, fps, avcC, chunks }) {
  const u8 = (...n) => Uint8Array.from(n), u16 = n => u8(n >> 8 & 255, n & 255), u32 = n => u8(n >>> 24, n >> 16 & 255, n >> 8 & 255, n & 255);
  const text = s => new TextEncoder().encode(s), zero = n => new Uint8Array(n);
  const box = (name, ...parts) => {
    const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 8));
    out.set(u32(out.length)); out.set(text(name), 4);
    let at = 8;
    for (const p of parts) { out.set(p, at); at += p.length; }
    return out;
  };
  const full = (name, flags, ...parts) => box(name, u32(flags), ...parts);
  const list = numbers => { const out = new Uint8Array(numbers.length * 4), view = new DataView(out.buffer); numbers.forEach((n, i) => view.setUint32(i * 4, n)); return out; };
  // time counts in 1/600 of a second
  const RATE = 600, step = RATE / fps, n = chunks.length, length = n * step;
  const matrix = list([0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000]), keys = chunks.flatMap((c, i) => c.key ? [i + 1] : []);
  const avc1 = box("avc1", zero(6), u16(1), zero(16), u16(w), u16(h), u32(0x480000), u32(0x480000), zero(4), u16(1), zero(32), u16(24), u16(0xffff),
    box("avcC", avcC), box("colr", text("nclx"), u16(1), u16(1), u16(1), u8(0)));
  const moov = offset => box("moov",
    full("mvhd", 0, zero(8), u32(RATE), u32(length), u32(0x10000), u16(0x100), zero(10), matrix, zero(24), u32(2)),
    box("trak",
      full("tkhd", 3, zero(8), u32(1), zero(4), u32(length), zero(16), matrix, u32(w << 16), u32(h << 16)),
      box("mdia",
        full("mdhd", 0, zero(8), u32(RATE), u32(length), u16(0x55c4), zero(2)),
        full("hdlr", 0, zero(4), text("vide"), zero(12), text("Video\0")),
        box("minf", full("vmhd", 1, zero(8)), box("dinf", full("dref", 0, u32(1), full("url ", 1))),
          box("stbl", full("stsd", 0, u32(1), avc1), full("stts", 0, list([1, n, step])), full("stss", 0, list([keys.length, ...keys])),
            full("stsc", 0, list([1, 1, n, 1])), full("stsz", 0, list([0, n, ...chunks.map(c => c.data.length)])), full("stco", 0, list([1, offset])))))));
  const ftyp = box("ftyp", text("isom"), u32(0x200), text("isomiso2avc1mp41")), size = chunks.reduce((sum, c) => sum + c.data.length, 0);
  const index = moov(ftyp.length + moov(0).length + 8);
  return new Blob([ftyp, index, u32(size + 8), text("mdat"), ...chunks.map(c => c.data)], { type: "video/mp4" });
}
