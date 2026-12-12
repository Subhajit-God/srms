/* Bengali text shaping for the PDF writer (no browser available in Apps Script).
 * A compact implementation of the OpenType "Indic" shaping model (as used for script bng2) over the font data in BengaliFont.gs:
 * syllable segmentation, base/reph detection, pre-base vowel signs, GSUB features in the standard order, GPOS dist/mark attachment.
 * Verified against Chromium/HarfBuzz output (tests/bengali_visual.py). Returns glyph ids and offsets, never characters. */

var BN_ = null;
function bnData_() {
  if (!BN_) {
    BN_ = JSON.parse(BN_DATA_JSON);
    BN_.markSets = (BN_.sets || []).map(function (a) { var m = {}; a.forEach(function (g) { m[g] = 1; }); return m; });
  }
  return BN_;
}
var BN_C = 1, BN_V = 2, BN_H = 3, BN_N = 4, BN_M = 5, BN_SM = 6, BN_ZWJ = 7, BN_ZWNJ = 8, BN_OTHER = 0;
// positions (HarfBuzz indic_position_t order)
var BN_POS = { START: 0, REPH: 1, PRE_M: 2, PRE_C: 3, BASE: 4, AFTER_MAIN: 5, ABOVE_C: 6, BEFORE_SUB: 7, BELOW_C: 8, AFTER_SUB: 9, BEFORE_POST: 10, POST_C: 11, AFTER_POST: 12, FINAL_C: 13, SMVD: 14, END: 15 };

/** True for characters this module shapes (Bengali block, joiners, danda). */
function bnIsBn_(cp) { return (cp >= 0x980 && cp <= 0x9FF) || cp === 0x200C || cp === 0x200D || cp === 0x964 || cp === 0x965; }
function bnCat_(cp) {
  if ((cp >= 0x995 && cp <= 0x9B9) || cp === 0x9CE || cp === 0x9DC || cp === 0x9DD || cp === 0x9DF || cp === 0x9F0 || cp === 0x9F1) return BN_C;
  if ((cp >= 0x985 && cp <= 0x994) || cp === 0x9E0 || cp === 0x9E1 || cp === 0x980) return BN_V;
  if (cp === 0x9CD) return BN_H;
  if (cp === 0x9BC) return BN_N;
  if ((cp >= 0x9BE && cp <= 0x9CC) || cp === 0x9D7 || cp === 0x9E2 || cp === 0x9E3) return BN_M;
  if (cp === 0x981 || cp === 0x982 || cp === 0x983) return BN_SM;
  if (cp === 0x200D) return BN_ZWJ;
  if (cp === 0x200C) return BN_ZWNJ;
  return BN_OTHER;
}
function bnMatraPos_(cp) {
  if (cp === 0x9BF || cp === 0x9C7 || cp === 0x9C8) return BN_POS.PRE_M;
  if (cp >= 0x9C1 && cp <= 0x9C4) return BN_POS.BELOW_C;
  if (cp === 0x9E2 || cp === 0x9E3) return BN_POS.BELOW_C;
  return BN_POS.AFTER_POST;
}
/** Canonical decompositions HarfBuzz applies for Bengali (split vowels, nukta consonants). */
function bnNormalize_(cps, cm) {
  var out = [];
  for (var i = 0; i < cps.length; i++) {
    var c = cps[i];
    if (c === 0x9CB) out.push(0x9C7, 0x9BE); else if (c === 0x9CC) out.push(0x9C7, 0x9D7);
    else if (c === 0x9DC) out.push(0x9A1, 0x9BC); else if (c === 0x9DD) out.push(0x9A2, 0x9BC);
    else if (c === 0x9BC && out.length && out[out.length - 1] === 0x9AF && cm[0x9DF]) out[out.length - 1] = 0x9DF;
    else out.push(c);
  }
  return out;
}

/* ---------- GSUB engine ---------- */
function bnSkip_(D, lk, g) {
  var f = lk.f; if (!f) return false;
  var cls = D.gdef[g] || 0;
  if ((f & 8) && cls === 3) return true;
  if ((f & 4) && cls === 2) return true;
  if ((f & 2) && cls === 1) return true;
  if ((f & 16) && cls === 3 && lk.mfs !== null && !D.markSets[lk.mfs][g]) return true;
  return false;
}
/** Next index >= i whose glyph is not skipped, or -1. */
function bnNext_(D, lk, gl, i) { while (i < gl.length && bnSkip_(D, lk, gl[i].g)) i++; return i < gl.length ? i : -1; }
function bnPrev_(D, lk, gl, i) { while (i >= 0 && bnSkip_(D, lk, gl[i].g)) i--; return i; }
function bnClone_(it, g) { var o = {}; for (var k in it) o[k] = it[k]; o.g = g; return o; }

/** Tries to apply lookup li at index i. Returns the number of glyphs now covering the match start..., or -1 when nothing applied. */
function bnLookupAt_(D, table, li, gl, i) {
  var lk = table.lookups[li], g = gl[i].g;
  for (var s = 0; s < lk.st.length; s++) {
    var st = lk.st[s];
    if (st.t === 1) { var r1 = st.m[g]; if (r1 !== undefined) { gl[i].g = r1; gl[i].sub = true; return { next: i + 1, delta: 0 }; } }
    else if (st.t === 2) {
      var r2 = st.m[g]; if (r2 !== undefined) { var reps = r2.map(function (x) { var c = bnClone_(gl[i], x); return c; }); Array.prototype.splice.apply(gl, [i, 1].concat(reps)); return { next: i + reps.length, delta: reps.length - 1 }; }
    }
    else if (st.t === 4) {
      var ligs = st.m[g]; if (!ligs) continue;
      for (var k = 0; k < ligs.length; k++) {
        var comps = ligs[k][0], idxs = [i], j = i, okm = true;
        for (var c = 0; c < comps.length; c++) { j = bnNext_(D, lk, gl, j + 1); if (j < 0 || gl[j].g !== comps[c]) { okm = false; break; } idxs.push(j); }
        if (!okm) continue;
        var first = gl[i], lig = bnClone_(first, ligs[k][1]); lig.sub = true; lig.cps = first.cps.slice();
        for (var q = 1; q < idxs.length; q++) { var part = gl[idxs[q]]; lig.cps = lig.cps.concat(part.cps); if (part.isBase) lig.isBase = true; }
        for (var d = idxs.length - 1; d >= 1; d--) gl.splice(idxs[d], 1);
        gl[i] = lig; return { next: i + 1, delta: -(idxs.length - 1) };
      }
    }
    else if (st.t === 6) {
      if (st.cov.indexOf(g) < 0) continue;
      var set = st.sets[st.in[g] || 0]; if (!set) continue;
      for (var r = 0; r < set.length; r++) {
        var rule = set[r], pos = [i], jj = i, ok2 = true;
        for (var a = 0; a < rule.in.length; a++) { jj = bnNext_(D, lk, gl, jj + 1); if (jj < 0 || (st.in[gl[jj].g] || 0) !== rule.in[a]) { ok2 = false; break; } pos.push(jj); }
        if (!ok2) continue;
        var bj = i;
        for (var b = 0; b < rule.bt.length; b++) { bj = bnPrev_(D, lk, gl, bj - 1); if (bj < 0 || (st.bt[gl[bj].g] || 0) !== rule.bt[b]) { ok2 = false; break; } }
        if (!ok2) continue;
        var lj = pos[pos.length - 1];
        for (var l = 0; l < rule.la.length; l++) { lj = bnNext_(D, lk, gl, lj + 1); if (lj < 0 || (st.la[gl[lj].g] || 0) !== rule.la[l]) { ok2 = false; break; } }
        if (!ok2) continue;
        var shift = 0, total = 0;
        rule.r.forEach(function (rec) {
          var at = pos[rec[0]]; if (at === undefined) return; at += shift;
          var res = bnLookupAt_(D, table, rec[1], gl, at); if (res) { shift += res.delta; total += res.delta; }
        });
        return { next: pos[pos.length - 1] + 1 + total, delta: total };
      }
    }
  }
  return null;
}
function bnRunLookup_(D, table, li, gl, filter) {
  var lk = table.lookups[li];
  for (var i = 0; i < gl.length;) {
    if (bnSkip_(D, lk, gl[i].g) || (filter && !filter(i, gl[i]))) { i++; continue; }
    var r = bnLookupAt_(D, table, li, gl, i);
    i = r ? Math.max(r.next, i + 1) : i + 1;
  }
}
function bnFeature_(D, tag, gl, filter) { var ls = (D.gsub.feats[tag] || []).slice().sort(function (a, b) { return a - b; }); ls.forEach(function (li) { bnRunLookup_(D, D.gsub, li, gl, filter); }); }
function bnWouldSub_(D, tag, seq) {
  var ls = D.gsub.feats[tag] || [];
  for (var k = 0; k < ls.length; k++) {
    var lk = D.gsub.lookups[ls[k]];
    for (var s = 0; s < lk.st.length; s++) {
      var st = lk.st[s];
      if (st.t === 4) { var ligs = st.m[seq[0]]; if (ligs) for (var q = 0; q < ligs.length; q++) { var c = ligs[q][0]; if (c.length === seq.length - 1 && c.every(function (x, n) { return x === seq[n + 1]; })) return true; } }
      else if (st.t === 1 && seq.length === 1 && st.m[seq[0]] !== undefined) return true;
    }
  }
  return false;
}

/* ---------- syllables ---------- */
function bnSyllables_(cps) {
  var out = [], i = 0, n = cps.length, cat = cps.map(bnCat_);
  while (i < n) {
    var c = cat[i];
    if (c !== BN_C && c !== BN_V) { out.push({ s: i, e: i + 1, kind: 'other' }); i++; continue; }
    var j = i;
    if (c === BN_V) { j = i + 1; if (cat[j] === BN_N) j++; }
    else {
      for (;;) {
        j++; if (cat[j] === BN_N) j++;
        if (cat[j] === BN_H) { j++; if (cat[j] === BN_ZWJ || cat[j] === BN_ZWNJ) j++; if (cat[j] === BN_C) continue; }
        break;
      }
    }
    while (j < n && cat[j] === BN_M) j++;
    while (j < n && (cat[j] === BN_SM || cat[j] === BN_N)) j++;
    out.push({ s: i, e: j, kind: c === BN_V ? 'vowel' : 'cons' });
    i = j;
  }
  return out;
}

function bnShapeSyllable_(D, cps, kind, wordStart) {
  var cm = D.cmap, items = cps.map(function (cp) { return { cps: [cp], g: cm[cp] || 0, cat: bnCat_(cp), pos: BN_POS.BASE, isBase: false, reph: false, sub: false }; });
  var n = items.length, hasReph = false, base = -1;
  if (kind === 'cons') {
    var H = cm[0x9CD];
    hasReph = n >= 3 && cps[0] === 0x9B0 && items[1].cat === BN_H && items[2].cat !== BN_ZWJ && items[2].cat !== BN_ZWNJ;
    var limit = hasReph ? 2 : 0, seenBelow = false;
    items.forEach(function (it) { if (it.cat === BN_C) { it.cpos = bnWouldSub_(D, 'blwf', [H, it.g]) ? BN_POS.BELOW_C : (bnWouldSub_(D, 'pstf', [H, it.g]) ? BN_POS.POST_C : BN_POS.BASE); } });
    var i = n;
    do {
      i--;
      if (items[i].cat === BN_C) {
        if (items[i].cpos !== BN_POS.BELOW_C && (items[i].cpos !== BN_POS.POST_C || seenBelow)) { base = i; break; }
        if (items[i].cpos === BN_POS.BELOW_C) seenBelow = true;
        base = i;
      } else if (i > 0 && items[i].cat === BN_ZWJ && items[i - 1].cat === BN_H) break;
    } while (i > limit);
    if (base < 0) base = Math.max(limit, 0);
    var last = BN_POS.START;
    for (var k = 0; k < n; k++) {
      var it = items[k], cp = cps[k];
      if (k < limit) { it.pos = BN_POS.REPH; last = BN_POS.REPH; it.reph = (k === 0); continue; }
      if (it.cat === BN_C) { it.pos = k < base ? BN_POS.PRE_C : (k === base ? BN_POS.BASE : it.cpos); last = it.pos; }
      else if (it.cat === BN_M) { it.pos = bnMatraPos_(cp); last = it.pos; }
      else if (it.cat === BN_SM) { it.pos = BN_POS.SMVD; last = it.pos; }
      else it.pos = last;                              // halant, nukta, joiners follow what precedes them
    }
    if (base >= 0) items[base].isBase = true;
  } else {
    var lp = BN_POS.BASE;
    items.forEach(function (it, k) { if (it.cat === BN_M) { it.pos = bnMatraPos_(cps[k]); lp = it.pos; } else if (it.cat === BN_SM) { it.pos = BN_POS.SMVD; lp = it.pos; } else it.pos = (k === 0 ? BN_POS.BASE : lp); });
    items[0].isBase = true;
  }
  // stable sort by position
  items = items.map(function (it, k) { it.k = k; return it; }).sort(function (a, b) { return a.pos - b.pos || a.k - b.k; });
  // basic features
  ['locl', 'nukt', 'akhn'].forEach(function (t) { bnFeature_(D, t, items); });
  if (hasReph) bnFeature_(D, 'rphf', items, function (i) { return i === 0; });
  bnFeature_(D, 'blwf', items);
  bnFeature_(D, 'half', items, function (i, it) { var b = -1; for (var q = 0; q < items.length; q++) if (items[q].isBase) { b = q; break; } return b < 0 || i < b; });
  bnFeature_(D, 'pstf', items);
  bnFeature_(D, 'cjct', items);
  // final reordering
  var s = 0, e = items.length, b2 = e, q;
  for (q = s; q < e; q++) if (items[q].pos >= BN_POS.BASE) { b2 = q; if (q > s && items[q].pos > BN_POS.BASE) b2--; break; }
  if (kind === 'cons') {
    var np = b2;
    while (np > s && items[np - 1].cat !== BN_M && items[np - 1].cat !== BN_H) np--;
    if (np > s && items[np - 1].cat === BN_H) {
      var moved = []; for (q = s; q < np; q++) if (items[q].pos === BN_POS.PRE_M && items[q].cat === BN_M) moved.push(items[q]);
      if (moved.length) { items = items.filter(function (x) { return moved.indexOf(x) < 0; }); var at = items.indexOf(items[np - 1 - 0]) ; at = np - moved.length; Array.prototype.splice.apply(items, [at, 0].concat(moved)); }
    }
    if (hasReph && items[0].reph && items[0].sub) {
      var rp = Math.min(b2, items.length - 1);
      while (rp + 1 < items.length && [BN_POS.POST_C, BN_POS.AFTER_POST, BN_POS.SMVD].indexOf(items[rp + 1].pos) < 0) rp++;
      var rephItem = items.shift(); items.splice(rp, 0, rephItem);
    }
  }
  if (wordStart) { var f0 = items[0]; bnFeature_(D, 'init', [f0]); }
  ['pres', 'abvs', 'blws', 'psts', 'haln'].forEach(function () {});
  var other = []; ['pres', 'abvs', 'blws', 'psts', 'haln'].forEach(function (t) { (D.gsub.feats[t] || []).forEach(function (x) { if (other.indexOf(x) < 0) other.push(x); }); });
  other.sort(function (a, b) { return a - b; }).forEach(function (li) { bnRunLookup_(D, D.gsub, li, items); });
  return items;
}

/** Shapes a string of Bengali characters. Returns [{g, adv, dx, dy, text}] with advances in font units (1000/em). */
function bnShape_(text) {
  var D = bnData_(), cps = [];
  for (var i = 0; i < text.length; i++) cps.push(text.charCodeAt(i));
  cps = bnNormalize_(cps, bnData_().cmap);
  var all = [], syl = bnSyllables_(cps);
  syl.forEach(function (sy) {
    var sub = cps.slice(sy.s, sy.e);
    if (sy.kind === 'other') { var cp = sub[0], g = D.cmap[cp] || 0; all.push({ g: g, cps: [cp], joiner: cp === 0x200C || cp === 0x200D }); return; }
    var prev = sy.s > 0 ? bnCat_(cps[sy.s - 1]) : 0, ws = !(prev === BN_C || prev === BN_V || prev === BN_M || prev === BN_SM || prev === BN_H);
    bnShapeSyllable_(D, sub, sy.kind, ws).forEach(function (it) { all.push(it); });
  });
  // glyph metrics
  var out = all.map(function (it) { var g = it.g; return { g: g, adv: it.joiner ? 0 : (D.adv[g] || 0), dx: 0, dy: 0, text: String.fromCharCode.apply(null, it.cps || []), mark: (D.gdef[g] || 0) === 3, joiner: !!it.joiner }; });
  bnPosition_(D, out);
  return out;
}
function bnPosition_(D, gl) {
  var gp = D.gpos, lookups = {}, order = [];
  ['dist', 'blwm', 'mark', 'mkmk', 'abvm', 'kern'].forEach(function (t) { (gp.feats[t] || []).forEach(function (li) { if (!lookups[li]) { lookups[li] = 1; order.push(li); } }); });
  order.sort(function (a, b) { return a - b; });
  var attach = new Array(gl.length);
  order.forEach(function (li) {
    var lk = gp.lookups[li];
    lk.st.forEach(function (st) {
      if (st.t === 2) {
        for (var i = 0; i + 1 < gl.length; i++) {
          if (st.cov.indexOf(gl[i].g) < 0) continue;
          var v = st.v[st.c1[gl[i].g] || 0]; if (!v) continue;
          var a = v[st.c2[gl[i + 1].g] || 0]; if (a) gl[i].adv += a;
        }
      } else if (st.t === 4 || st.t === 6) {
        for (var m = 0; m < gl.length; m++) {
          var mk = st.mark[gl[m].g]; if (!mk || attach[m] && st.t === 4) continue;
          var b = m - 1;
          if (st.t === 4) { while (b >= 0 && (D.gdef[gl[b].g] || 0) === 3) b--; } 
          if (b < 0) continue;
          var an = st.base[gl[b].g]; if (!an || !an[mk[0]]) continue;
          attach[m] = { b: b, x: an[mk[0]][0] - mk[1], y: an[mk[0]][1] - mk[2] };
        }
      }
    });
  });
  gl.forEach(function (x) { if (x.mark) x.adv = 0; });
  var pen = [], p = 0; gl.forEach(function (x, i) { pen[i] = p; p += x.adv; });
  for (var i = 0; i < gl.length; i++) if (attach[i]) {
    var a = attach[i], dxb = 0, dyb = 0, cur = a.b, guard = 0;
    var chainX = a.x, chainY = a.y;
    // follow chained attachments (mark on mark on base)
    var c = a.b; while (attach[c] && guard++ < 8) { chainX += attach[c].x; chainY += attach[c].y; c = attach[c].b; }
    gl[i].dx = chainX - (pen[i] - pen[c]); gl[i].dy = chainY;
  }
}
/** Width in font units of a shaped run. */
function bnRunWidth_(shaped) { var w = 0; shaped.forEach(function (x) { w += x.adv; }); return w; }
