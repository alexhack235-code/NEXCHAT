use std::fs::File;
use std::io::Read;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};

const K256: [u32; 64] = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
];

static NONCE_COUNTER: AtomicU64 = AtomicU64::new(1);

pub fn sha256_bytes(input: &[u8]) -> [u8; 32] {
    let mut state: [u32; 8] = [
        0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
        0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
    ];
    let bit_len = (input.len() as u64) * 8;
    let mut padded = Vec::with_capacity(input.len() + 72);
    padded.extend_from_slice(input);
    padded.push(0x80);
    while (padded.len() % 64) != 56 {
        padded.push(0);
    }
    padded.extend_from_slice(&bit_len.to_be_bytes());

    for chunk in padded.chunks_exact(64) {
        let mut w = [0u32; 64];
        for i in 0..16 {
            w[i] = u32::from_be_bytes([chunk[i * 4], chunk[i * 4 + 1], chunk[i * 4 + 2], chunk[i * 4 + 3]]);
        }
        for i in 16..64 {
            let s0 = w[i - 15].rotate_right(7) ^ w[i - 15].rotate_right(18) ^ (w[i - 15] >> 3);
            let s1 = w[i - 2].rotate_right(17) ^ w[i - 2].rotate_right(19) ^ (w[i - 2] >> 10);
            w[i] = w[i - 16].wrapping_add(s0).wrapping_add(w[i - 7]).wrapping_add(s1);
        }
        let [mut a, mut b, mut c, mut d, mut e, mut f, mut g, mut h] = state;
        for i in 0..64 {
            let s1 = e.rotate_right(6) ^ e.rotate_right(11) ^ e.rotate_right(25);
            let ch = (e & f) ^ ((!e) & g);
            let temp1 = h.wrapping_add(s1).wrapping_add(ch).wrapping_add(K256[i]).wrapping_add(w[i]);
            let s0 = a.rotate_right(2) ^ a.rotate_right(13) ^ a.rotate_right(22);
            let maj = (a & b) ^ (a & c) ^ (b & c);
            let temp2 = s0.wrapping_add(maj);
            h = g;
            g = f;
            f = e;
            e = d.wrapping_add(temp1);
            d = c;
            c = b;
            b = a;
            a = temp1.wrapping_add(temp2);
        }
        state[0] = state[0].wrapping_add(a);
        state[1] = state[1].wrapping_add(b);
        state[2] = state[2].wrapping_add(c);
        state[3] = state[3].wrapping_add(d);
        state[4] = state[4].wrapping_add(e);
        state[5] = state[5].wrapping_add(f);
        state[6] = state[6].wrapping_add(g);
        state[7] = state[7].wrapping_add(h);
    }

    let mut out = [0u8; 32];
    for i in 0..8 {
        out[i * 4..i * 4 + 4].copy_from_slice(&state[i].to_be_bytes());
    }
    out
}

#[inline(always)]
fn quarter_round(s: &mut [u32; 16], a: usize, b: usize, c: usize, d: usize) {
    s[a] = s[a].wrapping_add(s[b]); s[d] ^= s[a]; s[d] = s[d].rotate_left(16);
    s[c] = s[c].wrapping_add(s[d]); s[b] ^= s[c]; s[b] = s[b].rotate_left(12);
    s[a] = s[a].wrapping_add(s[b]); s[d] ^= s[a]; s[d] = s[d].rotate_left(8);
    s[c] = s[c].wrapping_add(s[d]); s[b] ^= s[c]; s[b] = s[b].rotate_left(7);
}

fn chacha20_block(key: &[u8; 32], counter: u32, nonce: &[u8; 12]) -> [u8; 64] {
    let mut state = [0u32; 16];
    state[0] = 0x61707865;
    state[1] = 0x3320646e;
    state[2] = 0x79622d32;
    state[3] = 0x6b206574;
    for i in 0..8 {
        state[4 + i] = u32::from_le_bytes([key[i * 4], key[i * 4 + 1], key[i * 4 + 2], key[i * 4 + 3]]);
    }
    state[12] = counter;
    for i in 0..3 {
        state[13 + i] = u32::from_le_bytes([nonce[i * 4], nonce[i * 4 + 1], nonce[i * 4 + 2], nonce[i * 4 + 3]]);
    }
    let mut working = state;
    for _ in 0..10 {
        quarter_round(&mut working, 0, 4, 8, 12);
        quarter_round(&mut working, 1, 5, 9, 13);
        quarter_round(&mut working, 2, 6, 10, 14);
        quarter_round(&mut working, 3, 7, 11, 15);
        quarter_round(&mut working, 0, 5, 10, 15);
        quarter_round(&mut working, 1, 6, 11, 12);
        quarter_round(&mut working, 2, 7, 8, 13);
        quarter_round(&mut working, 3, 4, 9, 14);
    }
    let mut out = [0u8; 64];
    for i in 0..16 {
        let word = working[i].wrapping_add(state[i]);
        out[i * 4..i * 4 + 4].copy_from_slice(&word.to_le_bytes());
    }
    out
}

fn chacha20_xor(key: &[u8; 32], counter0: u32, nonce: &[u8; 12], data: &[u8]) -> Vec<u8> {
    let mut out = vec![0u8; data.len()];
    let mut ctr = counter0;
    for (idx, chunk) in data.chunks(64).enumerate() {
        let ks = chacha20_block(key, ctr, nonce);
        let base = idx * 64;
        for j in 0..chunk.len() {
            out[base + j] = chunk[j] ^ ks[j];
        }
        ctr = ctr.wrapping_add(1);
    }
    out
}

fn poly1305_mac(otk: &[u8; 32], msg: &[u8]) -> [u8; 16] {
    let mut r_bytes = [0u8; 16];
    r_bytes.copy_from_slice(&otk[0..16]);
    r_bytes[3] &= 15; r_bytes[7] &= 15; r_bytes[11] &= 15; r_bytes[15] &= 15;
    r_bytes[4] &= 252; r_bytes[8] &= 252; r_bytes[12] &= 252;

    let r0 = u32::from_le_bytes([r_bytes[0], r_bytes[1], r_bytes[2], r_bytes[3]]) & 0x3ffffff;
    let r1 = (u32::from_le_bytes([r_bytes[3], r_bytes[4], r_bytes[5], r_bytes[6]]) >> 2) & 0x3ffff03;
    let r2 = (u32::from_le_bytes([r_bytes[6], r_bytes[7], r_bytes[8], r_bytes[9]]) >> 4) & 0x3ffc0ff;
    let r3 = (u32::from_le_bytes([r_bytes[9], r_bytes[10], r_bytes[11], r_bytes[12]]) >> 6) & 0x3f03fff;
    let r4 = (u32::from_le_bytes([r_bytes[12], r_bytes[13], r_bytes[14], r_bytes[15]]) >> 8) & 0x00fffff;

    let s1 = r1 * 5;
    let s2 = r2 * 5;
    let s3 = r3 * 5;
    let s4 = r4 * 5;

    let mut h0: u32 = 0;
    let mut h1: u32 = 0;
    let mut h2: u32 = 0;
    let mut h3: u32 = 0;
    let mut h4: u32 = 0;

    for chunk in msg.chunks(16) {
        let mut blk = [0u8; 17];
        blk[..chunk.len()].copy_from_slice(chunk);
        blk[chunk.len()] = 1;

        let hibit: u32 = if chunk.len() == 16 { 1 << 24 } else { 0 };
        h0 = h0.wrapping_add(u32::from_le_bytes([blk[0], blk[1], blk[2], blk[3]]) & 0x3ffffff);
        h1 = h1.wrapping_add((u32::from_le_bytes([blk[3], blk[4], blk[5], blk[6]]) >> 2) & 0x3ffffff);
        h2 = h2.wrapping_add((u32::from_le_bytes([blk[6], blk[7], blk[8], blk[9]]) >> 4) & 0x3ffffff);
        h3 = h3.wrapping_add((u32::from_le_bytes([blk[9], blk[10], blk[11], blk[12]]) >> 6) & 0x3ffffff);
        h4 = h4.wrapping_add((u32::from_le_bytes([blk[12], blk[13], blk[14], blk[15]]) >> 8) | hibit);

        let d0 = (h0 as u64) * (r0 as u64) + (h1 as u64) * (s4 as u64) + (h2 as u64) * (s3 as u64) + (h3 as u64) * (s2 as u64) + (h4 as u64) * (s1 as u64);
        let mut d1 = (h0 as u64) * (r1 as u64) + (h1 as u64) * (r0 as u64) + (h2 as u64) * (s4 as u64) + (h3 as u64) * (s3 as u64) + (h4 as u64) * (s2 as u64);
        let mut d2 = (h0 as u64) * (r2 as u64) + (h1 as u64) * (r1 as u64) + (h2 as u64) * (r0 as u64) + (h3 as u64) * (s4 as u64) + (h4 as u64) * (s3 as u64);
        let mut d3 = (h0 as u64) * (r3 as u64) + (h1 as u64) * (r2 as u64) + (h2 as u64) * (r1 as u64) + (h3 as u64) * (r0 as u64) + (h4 as u64) * (s4 as u64);
        let mut d4 = (h0 as u64) * (r4 as u64) + (h1 as u64) * (r3 as u64) + (h2 as u64) * (r2 as u64) + (h3 as u64) * (r1 as u64) + (h4 as u64) * (r0 as u64);

        let mut c: u32 = (d0 >> 26) as u32;
        h0 = (d0 as u32) & 0x3ffffff;
        d1 += c as u64; c = (d1 >> 26) as u32; h1 = (d1 as u32) & 0x3ffffff;
        d2 += c as u64; c = (d2 >> 26) as u32; h2 = (d2 as u32) & 0x3ffffff;
        d3 += c as u64; c = (d3 >> 26) as u32; h3 = (d3 as u32) & 0x3ffffff;
        d4 += c as u64; c = (d4 >> 26) as u32; h4 = (d4 as u32) & 0x3ffffff;
        h0 = h0.wrapping_add(c * 5);
        c = h0 >> 26;
        h0 &= 0x3ffffff;
        h1 = h1.wrapping_add(c);
    }

    let mut c = h1 >> 26; h1 &= 0x3ffffff;
    h2 = h2.wrapping_add(c); c = h2 >> 26; h2 &= 0x3ffffff;
    h3 = h3.wrapping_add(c); c = h3 >> 26; h3 &= 0x3ffffff;
    h4 = h4.wrapping_add(c); c = h4 >> 26; h4 &= 0x3ffffff;
    h0 = h0.wrapping_add(c * 5); c = h0 >> 26; h0 &= 0x3ffffff;
    h1 = h1.wrapping_add(c);

    let mut g0 = h0.wrapping_add(5); c = g0 >> 26; g0 &= 0x3ffffff;
    let mut g1 = h1.wrapping_add(c); c = g1 >> 26; g1 &= 0x3ffffff;
    let mut g2 = h2.wrapping_add(c); c = g2 >> 26; g2 &= 0x3ffffff;
    let mut g3 = h3.wrapping_add(c); c = g3 >> 26; g3 &= 0x3ffffff;
    let mut g4 = h4.wrapping_add(c).wrapping_sub(1 << 26);

    let mask = (g4 >> 31).wrapping_sub(1);
    g0 &= mask; g1 &= mask; g2 &= mask; g3 &= mask; g4 &= mask;
    let nmask = !mask;
    h0 = (h0 & nmask) | g0;
    h1 = (h1 & nmask) | g1;
    h2 = (h2 & nmask) | g2;
    h3 = (h3 & nmask) | g3;
    h4 = (h4 & nmask) | g4;

    let f0 = ((h0 | (h1 << 26)) as u64) + (u32::from_le_bytes([otk[16], otk[17], otk[18], otk[19]]) as u64);
    let mut f1 = (((h1 >> 6) | (h2 << 20)) as u64) + (u32::from_le_bytes([otk[20], otk[21], otk[22], otk[23]]) as u64);
    let mut f2 = (((h2 >> 12) | (h3 << 14)) as u64) + (u32::from_le_bytes([otk[24], otk[25], otk[26], otk[27]]) as u64);
    let mut f3 = (((h3 >> 18) | (h4 << 8)) as u64) + (u32::from_le_bytes([otk[28], otk[29], otk[30], otk[31]]) as u64);

    f1 += f0 >> 32;
    f2 += f1 >> 32;
    f3 += f2 >> 32;

    let mut tag = [0u8; 16];
    tag[0..4].copy_from_slice(&(f0 as u32).to_le_bytes());
    tag[4..8].copy_from_slice(&(f1 as u32).to_le_bytes());
    tag[8..12].copy_from_slice(&(f2 as u32).to_le_bytes());
    tag[12..16].copy_from_slice(&(f3 as u32).to_le_bytes());
    tag
}

fn poly1305_aead_tag(otk: &[u8; 32], aad: &[u8], ct: &[u8]) -> [u8; 16] {
    let mut mac_data = Vec::with_capacity(aad.len() + ct.len() + 48);
    mac_data.extend_from_slice(aad);
    let aad_pad = (16 - (aad.len() % 16)) % 16;
    mac_data.resize(mac_data.len() + aad_pad, 0);
    mac_data.extend_from_slice(ct);
    let ct_pad = (16 - (ct.len() % 16)) % 16;
    mac_data.resize(mac_data.len() + ct_pad, 0);
    mac_data.extend_from_slice(&(aad.len() as u64).to_le_bytes());
    mac_data.extend_from_slice(&(ct.len() as u64).to_le_bytes());
    poly1305_mac(otk, &mac_data)
}

pub fn aead_seal(key: &[u8; 32], nonce: &[u8; 12], aad: &[u8], pt: &[u8]) -> Vec<u8> {
    let poly_blk = chacha20_block(key, 0, nonce);
    let mut otk = [0u8; 32];
    otk.copy_from_slice(&poly_blk[0..32]);
    let ct = chacha20_xor(key, 1, nonce, pt);
    let tag = poly1305_aead_tag(&otk, aad, &ct);
    let mut packet = Vec::with_capacity(12 + ct.len() + 16);
    packet.extend_from_slice(nonce);
    packet.extend_from_slice(&ct);
    packet.extend_from_slice(&tag);
    packet
}

pub fn aead_open(key: &[u8; 32], aad: &[u8], packet: &[u8]) -> Option<Vec<u8>> {
    if packet.len() < 28 {
        return None;
    }
    let mut nonce = [0u8; 12];
    nonce.copy_from_slice(&packet[0..12]);
    let ct = &packet[12..packet.len() - 16];
    let tag = &packet[packet.len() - 16..];

    let poly_blk = chacha20_block(key, 0, &nonce);
    let mut otk = [0u8; 32];
    otk.copy_from_slice(&poly_blk[0..32]);
    let expected = poly1305_aead_tag(&otk, aad, ct);

    let mut diff: u8 = 0;
    for i in 0..16 {
        diff |= tag[i] ^ expected[i];
    }
    if diff != 0 {
        return None;
    }
    Some(chacha20_xor(key, 1, &nonce, ct))
}

#[cfg(windows)]
fn win_bcrypt_fill(out: &mut [u8]) -> bool {
    use std::os::raw::{c_char, c_int, c_ulong, c_void};
    const BCRYPT_USE_SYSTEM_PREFERRED_RNG: c_ulong = 0x0000_0002;
    type FnGenRandom = unsafe extern "system" fn(*mut c_void, *mut u8, c_ulong, c_ulong) -> i32;
    extern "system" {
        fn LoadLibraryA(lp_lib_file_name: *const c_char) -> *mut c_void;
        fn GetProcAddress(h_module: *mut c_void, lp_proc_name: *const c_char) -> *mut c_void;
        fn FreeLibrary(h_lib_module: *mut c_void) -> c_int;
    }
    unsafe {
        let h = LoadLibraryA(b"bcrypt.dll\0".as_ptr() as *const c_char);
        if h.is_null() {
            return false;
        }
        let proc = GetProcAddress(h, b"BCryptGenRandom\0".as_ptr() as *const c_char);
        let ok = if !proc.is_null() {
            let gen_fn: FnGenRandom = std::mem::transmute(proc);
            gen_fn(std::ptr::null_mut(), out.as_mut_ptr(), out.len() as c_ulong, BCRYPT_USE_SYSTEM_PREFERRED_RNG) == 0
        } else {
            false
        };
        FreeLibrary(h);
        ok
    }
}

pub fn random_bytes_fill(out: &mut [u8]) {
    #[cfg(windows)]
    if win_bcrypt_fill(out) {
        return;
    }
    if let Ok(mut f) = File::open("/dev/urandom") {
        if f.read_exact(out).is_ok() {
            return;
        }
    }
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let seq = NONCE_COUNTER.fetch_add(1, Ordering::Relaxed);
    let stack_addr = out.as_ptr() as usize as u64;
    let mut seed = Vec::with_capacity(32);
    seed.extend_from_slice(&nanos.to_le_bytes());
    seed.extend_from_slice(&seq.to_le_bytes());
    seed.extend_from_slice(&stack_addr.to_le_bytes());
    let mut offset = 0usize;
    while offset < out.len() {
        let hash = sha256_bytes(&seed);
        let take = (out.len() - offset).min(32);
        out[offset..offset + take].copy_from_slice(&hash[..take]);
        offset += take;
        seed.extend_from_slice(&offset.to_le_bytes());
    }
}

pub fn random_bytes_32() -> [u8; 32] {
    let mut buf = [0u8; 32];
    random_bytes_fill(&mut buf);
    buf
}

pub fn random_nonce_12() -> [u8; 12] {
    let mut nonce = [0u8; 12];
    random_bytes_fill(&mut nonce);
    nonce
}

pub fn hex_encode(bytes: &[u8]) -> String {
    const HEX: &[u8; 16] = b"0123456789abcdef";
    let mut s = String::with_capacity(bytes.len() * 2);
    for &b in bytes {
        s.push(HEX[(b >> 4) as usize] as char);
        s.push(HEX[(b & 0x0f) as usize] as char);
    }
    s
}

pub fn hex_decode(hex: &str) -> Option<Vec<u8>> {
    let bytes = hex.trim().as_bytes();
    if bytes.len() % 2 != 0 {
        return None;
    }
    let val = |c: u8| -> Option<u8> {
        match c {
            b'0'..=b'9' => Some(c - b'0'),
            b'a'..=b'f' => Some(c - b'a' + 10),
            b'A'..=b'F' => Some(c - b'A' + 10),
            _ => None,
        }
    };
    let mut out = Vec::with_capacity(bytes.len() / 2);
    for pair in bytes.chunks_exact(2) {
        let hi = val(pair[0])?;
        let lo = val(pair[1])?;
        out.push((hi << 4) | lo);
    }
    Some(out)
}

pub fn normalize_key_32(key_hex: &str) -> [u8; 32] {
    if let Some(raw) = hex_decode(key_hex) {
        if raw.len() == 32 {
            let mut k = [0u8; 32];
            k.copy_from_slice(&raw);
            return k;
        }
        return sha256_bytes(&raw);
    }
    sha256_bytes(key_hex.as_bytes())
}

pub fn seal_hex(plaintext: &str, key_hex: &str, aad: &str) -> String {
    let key = normalize_key_32(key_hex);
    let nonce = random_nonce_12();
    let packet = aead_seal(&key, &nonce, aad.as_bytes(), plaintext.as_bytes());
    hex_encode(&packet)
}

pub fn open_hex(packet_hex: &str, key_hex: &str, aad: &str) -> Result<String, &'static str> {
    let pkt = hex_decode(packet_hex).ok_or("ERR:INVALID_HEX")?;
    let key = normalize_key_32(key_hex);
    let pt = aead_open(&key, aad.as_bytes(), &pkt).ok_or("ERR:AUTH_TAG_FAILED")?;
    Ok(String::from_utf8_lossy(&pt).into_owned())
}
