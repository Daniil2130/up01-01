// Pure-JS QR Code generator (Byte mode, ECC L, versions 1..25)
const QRGen = (function () {
  const EXP = new Uint8Array(256), LOG = new Uint8Array(256);
  let x = 1;
  for (let i = 0; i < 255; i++) {
    EXP[i] = x; LOG[x] = i;
    x <<= 1; if (x & 256) x ^= 0x11d;
  }
  function gfMul(a, b) { return (!a || !b) ? 0 : EXP[(LOG[a] + LOG[b]) % 255]; }
  function rsPoly(deg) {
    let p = [1];
    for (let i = 0; i < deg; i++) {
      const q = new Array(p.length + 1).fill(0);
      for (let j = 0; j < p.length; j++) {
        q[j] ^= p[j];
        q[j + 1] ^= gfMul(p[j], EXP[i]);
      }
      p = q;
    }
    return p;
  }
  function rsEcc(data, ecLen) {
    const gen = rsPoly(ecLen);
    const rem = new Array(ecLen).fill(0);
    for (let i = 0; i < data.length; i++) {
      const f = data[i] ^ rem[0];
      rem.shift(); rem.push(0);
      for (let j = 0; j < ecLen; j++) rem[j] ^= gfMul(gen[j], f);
    }
    return rem;
  }
  // ECC Level L: [totalCodewords, ecCodewords, blocks] for versions 1..25
  const SPEC = [
    null,
    [26,7,1],[44,10,1],[70,15,1],[100,20,1],[134,26,1],
    [172,18,2],[196,22,2],[242,22,2],[292,26,2],[346,30,2],
    [404,28,4],[466,30,4],[532,33,4],[581,36,4],[655,36,6],
    [733,40,6],[815,42,6],[901,45,7],[991,48,8],[1085,51,8],
    [1156,54,9],[1258,57,9],[1364,60,10],[1474,63,12]
  ];
  const ALIGN = [
    null,[],[6,18],[6,22],[6,26],[6,30],[6,34],[6,22,38],[6,24,42],[6,26,46],[6,28,50],
    [6,30,54],[6,32,58],[6,34,62],[6,26,46,66],[6,26,48,70],[6,26,50,74],[6,30,54,78],
    [6,30,56,82],[6,30,58,86],[6,34,62,90],[6,28,50,72,94],[6,26,50,74,98],[6,30,54,78,102],
    [6,28,54,80,106],[6,32,58,84,110]
  ];
  const FMT_L0 = [
    0x77c4,0x72f3,0x7daa,0x789d,0x662f,0x6318,0x6c41,0x6976,
    0x5412,0x5125,0x5e7c,0x5b4b,0x45f9,0x40ce,0x4f97,0x4aa0,
    0x355f,0x3068,0x3f31,0x3a06,0x24b4,0x2183,0x2eda,0x2bed,
    0x1689,0x13be,0x1ce7,0x19d0,0x0762,0x0255,0x0d0c,0x083b
  ];

  function encode(text) {
    const bytes = new TextEncoder().encode(text);
    let ver = 0;
    for (let v = 1; v <= 25; v++) {
      const [tot, ec] = SPEC[v];
      const hdr = v >= 10 ? 3 : 2;
      if (bytes.length <= tot - ec - hdr) { ver = v; break; }
    }
    if (!ver) return null;
    const [tot, ec, blocks] = SPEC[ver];
    const dataCap = tot - ec;
    const bits = [];
    const pushBits = (val, len) => { for (let i = len - 1; i >= 0; i--) bits.push((val >> i) & 1); };
    pushBits(4, 4);
    pushBits(bytes.length, ver >= 10 ? 16 : 8);
    for (const b of bytes) pushBits(b, 8);
    const maxBits = dataCap * 8;
    for (let i = 0; i < 4 && bits.length < maxBits; i++) bits.push(0);
    while (bits.length % 8 !== 0) bits.push(0);
    const cw = [];
    for (let i = 0; i < bits.length; i += 8) {
      let v = 0; for (let j = 0; j < 8; j++) v = (v << 1) | bits[i + j];
      cw.push(v);
    }
    const pads = [0xec, 0x11]; let pi = 0;
    while (cw.length < dataCap) { cw.push(pads[pi % 2]); pi++; }

    const bLen = Math.floor(dataCap / blocks);
    const longB = dataCap % blocks;
    const dBlocks = [], eBlocks = [];
    let off = 0;
    for (let b = 0; b < blocks; b++) {
      const len = bLen + (b >= blocks - longB ? 1 : 0);
      const slice = cw.slice(off, off + len);
      off += len;
      dBlocks.push(slice);
      eBlocks.push(rsEcc(slice, Math.floor(ec / blocks)));
    }
    const finalCw = [];
    const maxD = Math.max(...dBlocks.map(x => x.length));
    for (let i = 0; i < maxD; i++) for (const db of dBlocks) if (i < db.length) finalCw.push(db[i]);
    const maxE = Math.max(...eBlocks.map(x => x.length));
    for (let i = 0; i < maxE; i++) for (const eb of eBlocks) if (i < eb.length) finalCw.push(eb[i]);

    const size = ver * 4 + 17;
    const mat = Array.from({ length: size }, () => new Int8Array(size));
    const fixed = Array.from({ length: size }, () => new Uint8Array(size));
    const setF = (r, c, v) => { if (r >= 0 && r < size && c >= 0 && c < size) { mat[r][c] = v ? 1 : 0; fixed[r][c] = 1; } };
    const finder = (r0, c0) => {
      for (let r = -1; r <= 7; r++) for (let c = -1; c <= 7; c++) {
        const rr = r0 + r, cc = c0 + c;
        if (rr < 0 || rr >= size || cc < 0 || cc >= size) continue;
        const on = (r >= 0 && r <= 6 && (c === 0 || c === 6)) || (c >= 0 && c <= 6 && (r === 0 || r === 6)) || (r >= 2 && r <= 4 && c >= 2 && c <= 4);
        setF(rr, cc, on ? 1 : 0);
      }
    };
    finder(0, 0); finder(0, size - 7); finder(size - 7, 0);
    for (let i = 8; i < size - 8; i++) { setF(6, i, i % 2 === 0); setF(i, 6, i % 2 === 0); }
    setF(size - 8, 8, 1);

    const coords = ALIGN[ver] || [];
    for (const r of coords) for (const c of coords) {
      if (fixed[r][c]) continue;
      for (let dr = -2; dr <= 2; dr++) for (let dc = -2; dc <= 2; dc++) {
        setF(r + dr, c + dc, Math.max(Math.abs(dr), Math.abs(dc)) !== 1);
      }
    }

    const stream = [];
    for (const cwByte of finalCw) for (let i = 7; i >= 0; i--) stream.push((cwByte >> i) & 1);
    let idx = 0, dir = -1;
    for (let col = size - 1; col > 0; col -= 2) {
      if (col === 6) col = 5;
      for (let i = 0; i < size; i++) {
        const r = dir === -1 ? size - 1 - i : i;
        for (let dc = 0; dc < 2; dc++) {
          const c = col - dc;
          if (!fixed[r][c]) {
            const bit = stream[idx++] || 0;
            const mask = ((r + c) % 2 === 0) ? 1 : 0;
            mat[r][c] = bit ^ mask;
          }
        }
      }
      dir = -dir;
    }

    const fmt = FMT_L0[0];
    const fmtBits = [];
    for (let i = 14; i >= 0; i--) fmtBits.push((fmt >> i) & 1);
    const p1 = [[8,0],[8,1],[8,2],[8,3],[8,4],[8,5],[8,7],[8,8],[7,8],[5,8],[4,8],[3,8],[2,8],[1,8],[0,8]];
    for (let i = 0; i < 15; i++) { const [r,c] = p1[i]; mat[r][c] = fmtBits[i]; }
    for (let i = 0; i < 7; i++) mat[size - 1 - i][8] = fmtBits[i];
    for (let i = 0; i < 8; i++) mat[8][size - 8 + i] = fmtBits[7 + i];
    return { ver, size, mat };
  }

  function toSvg(text, px) {
    const res = encode(text);
    if (!res) return null;
    const { size, mat } = res;
    const q = 4, total = size + q * 2;
    let rects = '';
    for (let r = 0; r < size; r++) for (let c = 0; c < size; c++) {
      if (mat[r][c]) rects += '<rect x="' + (c + q) + '" y="' + (r + q) + '" width="1" height="1" fill="#111827"/>';
    }
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + total + ' ' + total + '" width="' + px + '" height="' + px + '" shape-rendering="crispEdges"><rect width="' + total + '" height="' + total + '" fill="#fff"/>' + rects + '</svg>';
  }
  return { encode, toSvg };
})();

