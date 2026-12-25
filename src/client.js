// Strict official iOS/iPadOS Bilibili client isolation.
// Third-party clients (PiliNara, PiliPlus, PiliPala, BiliDroid, Flutter/Dart)
// and unknown/pseudo user agents are always passed through untouched.
const SIGNED_CHRONOS_MIN_UNIVERSAL = 91700000;
const THIRD_PARTY_UA_RE = /bilidroid|android_hd|android|pilinara|piliplus|pilipala|dart\/|flutter/i;
const OFFICIAL_UA_RE = /(?:^|[\s;(])(bili-universal|bili-hd2|bili-hd|bili-inter|bilibili|bili)\/(\d+)(?=$|[\s;()])/i;

function parseClient(headers) {
  const ua = header(headers, 'user-agent');
  if (!ua || THIRD_PARTY_UA_RE.test(ua)) {
    return { official: false, variant: 'unknown', version: 0, isIpad: false, signedChronos: false, autoSkip: false };
  }
  const m = OFFICIAL_UA_RE.exec(ua);
  if (!m) {
    return { official: false, variant: 'unknown', version: 0, isIpad: false, signedChronos: false, autoSkip: false };
  }
  const token = m[1].toLowerCase();
  const version = Number(m[2]);
  if (!Number.isSafeInteger(version) || version <= 0) {
    return { official: false, variant: 'unknown', version: 0, isIpad: false, signedChronos: false, autoSkip: false };
  }
  let variant = 'universal';
  if (token === 'bili-hd' || token === 'bili-hd2') variant = 'hd';
  else if (token === 'bili-inter') variant = 'inter';
  const isIpad = variant === 'hd' || /ipad/i.test(ua);
  const signedChronos = variant === 'universal' && version >= SIGNED_CHRONOS_MIN_UNIVERSAL;
  return { official: true, variant, version, isIpad, signedChronos, autoSkip: !signedChronos };
}
