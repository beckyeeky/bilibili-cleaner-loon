// Minimal wire-preserving protobuf & gRPC framing helpers.
const MAX = 4 * 1024 * 1024;

function utf8Encode(str) {
  if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(str);
  return Uint8Array.from(unescape(encodeURIComponent(str)), c => c.charCodeAt(0));
}

function utf8Decode(buf) {
  if (typeof TextDecoder !== 'undefined') return new TextDecoder().decode(buf);
  let s = '';
  for (let i = 0; i < buf.length; i += 4096) {
    s += String.fromCharCode.apply(null, buf.subarray(i, i + 4096));
  }
  return decodeURIComponent(escape(s));
}

function bytes(x) {
  if (x instanceof Uint8Array) return x;
  if (x instanceof ArrayBuffer) return new Uint8Array(x);
  throw Error('binary required');
}

function join(parts) {
  let size = 0;
  for (const p of parts) size += p.length;
  if (size > MAX) throw Error('oversize');
  const out = new Uint8Array(size);
  let i = 0;
  for (const p of parts) {
    out.set(p, i);
    i += p.length;
  }
  return out;
}

function vi(n) {
  n = BigInt(n);
  if (n < 0n || n > 0xffffffffffffffffn) throw Error('integer');
  const a = [];
  do {
    a.push(Number(n & 127n) | (n > 127n ? 128 : 0));
    n >>= 7n;
  } while (n);
  return Uint8Array.from(a);
}

function readvi(b, state) {
  let n = 0n;
  for (let i = 0; i < 10; i++) {
    if (state.p >= b.length) throw Error('EOF');
    const v = b[state.p++];
    if (i === 9 && v > 1) throw Error('varint');
    n |= BigInt(v & 127) << BigInt(7 * i);
    if (!(v & 128)) return n;
  }
  throw Error('varint');
}

function fields(input) {
  const b = bytes(input);
  if (b.length > MAX) throw Error('oversize');
  const st = { p: 0 };
  const out = [];
  while (st.p < b.length) {
    const start = st.p;
    const t = readvi(b, st);
    const no = Number(t >> 3n);
    const w = Number(t & 7n);
    let v;
    if (!no || no > 536870911 || out.length >= 40000) throw Error('tag');
    if (w === 0) {
      v = readvi(b, st);
    } else if (w === 2) {
      const n = Number(readvi(b, st));
      if (!Number.isSafeInteger(n) || n > b.length - st.p) throw Error('length');
      v = b.slice(st.p, st.p + n);
      st.p += n;
    } else if (w === 1 || w === 5) {
      st.p += w === 1 ? 8 : 4;
      if (st.p > b.length) throw Error('EOF');
    } else {
      throw Error('unsupported wire');
    }
    out.push({ no, w, v, raw: b.slice(start, st.p) });
  }
  return out;
}

function f(no, value) {
  if (typeof value === 'bigint' || typeof value === 'number') {
    return join([vi(no * 8), vi(value)]);
  }
  const b = typeof value === 'string' ? utf8Encode(value) : bytes(value);
  return join([vi(no * 8 + 2), vi(b.length), b]);
}

function one(fs, no, w) {
  const a = fs.filter(x => x.no === no && x.w === w);
  if (a.length !== 1) throw Error('missing/duplicate field');
  return a[0].v;
}

function last(fs, no, w) {
  for (let i = fs.length - 1; i >= 0; i--) {
    const r = fs[i];
    if (r.no === no && r.w === w) return r.v;
  }
  return undefined;
}

function frame(b) {
  return join([
    Uint8Array.of(
      0,
      (b.length >>> 24) & 255,
      (b.length >>> 16) & 255,
      (b.length >>> 8) & 255,
      b.length & 255
    ),
    b,
  ]);
}

function frames(input, encoding, ungzip) {
  const b = bytes(input);
  let p = 0;
  let total = 0;
  const out = [];
  if (b.length > MAX) throw Error('oversize');
  while (p < b.length) {
    if (b.length - p < 5) throw Error('grpc header');
    const flag = b[p];
    const n = b[p + 1] * 16777216 + b[p + 2] * 65536 + b[p + 3] * 256 + b[p + 4];
    p += 5;
    if (n > b.length - p || flag > 1) throw Error('grpc frame');
    let payload = b.slice(p, p + n);
    p += n;
    // Always trust the 5-byte gRPC frame compression flag over the HTTP header.
    if (flag === 1) {
      if (encoding !== 'gzip' || typeof ungzip !== 'function') throw Error('compression');
      payload = bytes(ungzip(payload));
    }
    total += payload.length;
    if (total > MAX) throw Error('inflated size');
    out.push(payload);
    if (out.length > 64) throw Error('frame count');
  }
  if (!out.length) throw Error('empty grpc');
  return out;
}

function header(h, k) {
  if (!h || typeof h !== 'object') return '';
  for (const n of Object.keys(h)) {
    if (n.toLowerCase() === k) return String(h[n]).trim().toLowerCase();
  }
  return '';
}

function grpcStatusOK(h) {
  if (!h || typeof h !== 'object') return true;
  return Object.keys(h).every(k => k.toLowerCase() !== 'grpc-status' || String(h[k]) === '0');
}

function cleanHeaders(h) {
  const drop = new Set([
    'content-length',
    'content-encoding',
    'grpc-encoding',
    'transfer-encoding',
    'connection',
    'keep-alive',
    'proxy-connection',
    'upgrade',
  ]);
  for (const k of Object.keys(h || {})) {
    if (k.toLowerCase() === 'connection') {
      for (const name of String(h[k]).split(',')) {
        drop.add(name.trim().toLowerCase());
      }
    }
  }
  const o = {};
  for (const k of Object.keys(h || {})) {
    if (!drop.has(k.toLowerCase())) o[k] = h[k];
  }
  o['grpc-encoding'] = 'identity';
  return o;
}

function bv(aid) {
  let n = ((1n << 51n) | BigInt(aid)) ^ 23442827791579n;
  const table = 'FcwAPNKTMug3GV5Lj7EJnHpWsx4tb8haYeviqBz6rkCy12mUSDQX9RdoZf';
  const a = Array.from('BV1000000000');
  for (let i = 11; n > 0n; i--) {
    if (i < 3) throw Error('aid');
    a[i] = table[Number(n % 58n)];
    n /= 58n;
  }
  [a[3], a[9]] = [a[9], a[3]];
  [a[4], a[7]] = [a[7], a[4]];
  return a.join('');
}
