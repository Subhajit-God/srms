#!/usr/bin/env python3
"""Builds backend/BengaliFont.gs from FreeSerif (GPLv3 + font exception: embedding in documents is allowed).
Subsets the font to the Bengali block, extracts the OpenType layout data (GSUB/GPOS/GDEF) the in-script shaper needs,
and writes the glyph outlines as an embeddable TrueType font. Run: python3 tools/build_bengali.py"""
import json, base64, sys, io
from fontTools import subset
from fontTools.ttLib import TTFont

SRC = '/usr/share/fonts/truetype/freefont/FreeSerif.ttf'
OUT_GS = sys.argv[1] if len(sys.argv) > 1 else __file__.rsplit('/tools/', 1)[0] + '/backend/BengaliFont.gs'
KEEP_PATH = '/tmp/bn_A.ttf'

o = subset.Options(); o.layout_features = ['*']; o.layout_scripts = ['bng2', 'DFLT']; o.hinting = False; o.notdef_outline = True
o.glyph_names = False; o.name_IDs = []; o.drop_tables += ['DSIG', 'FFTM', 'kern']
f = TTFont(SRC)
s = subset.Subsetter(o)
s.populate(unicodes=list(range(0x980, 0xA00)) + [0x200C, 0x200D, 0x25CC, 0x20, 0x964, 0x965]); s.subset(f)
f.save(KEEP_PATH)
f = TTFont(KEEP_PATH)
go = f.getGlyphOrder(); gid = {n: i for i, n in enumerate(go)}
G = lambda n: gid[n]

def cov(c): return [G(n) for n in c.glyphs]
def classdef(cd): return {G(n): c for n, c in cd.classDefs.items()} if cd else {}

def gsub_sub(l, st):
    t = l.LookupType
    if t == 7: t = st.ExtensionLookupType; st = st.ExtSubTable
    if t == 1:
        return {'t': 1, 'm': {G(a): G(b) for a, b in st.mapping.items()}}
    if t == 2:
        return {'t': 2, 'm': {G(a): [G(x) for x in b] for a, b in st.mapping.items()}}
    if t == 3:
        return {'t': 1, 'm': {G(a): G(b[0]) for a, b in st.alternates.items()}}
    if t == 4:
        return {'t': 4, 'm': {G(a): [[[G(c) for c in lg.Component], G(lg.LigGlyph)] for lg in ligs] for a, ligs in st.ligatures.items()}}
    if t == 6:
        assert st.Format == 2, 'only chain-context format 2 is supported'
        sets = {}
        for ci, cs in enumerate(st.ChainSubClassSet):
            if cs is None: continue
            sets[ci] = [{'bt': list(r.Backtrack), 'in': list(r.Input), 'la': list(r.LookAhead), 'r': [[x.SequenceIndex, x.LookupListIndex] for x in r.SubstLookupRecord]} for r in cs.ChainSubClassRule]
        return {'t': 6, 'cov': cov(st.Coverage), 'bt': classdef(st.BacktrackClassDef), 'in': classdef(st.InputClassDef), 'la': classdef(st.LookAheadClassDef), 'sets': sets}
    raise SystemExit('unsupported GSUB lookup type %d' % t)

g = f['GSUB'].table
gsub_lookups = []
for l in g.LookupList.Lookup:
    mfs = l.MarkFilteringSet if l.LookupFlag & 16 else None
    gsub_lookups.append({'f': l.LookupFlag, 'mfs': mfs, 'st': [gsub_sub(l, st) for st in l.SubTable]})

def feats(table, script='bng2'):
    sr = [x for x in table.ScriptList.ScriptRecord if x.ScriptTag == script][0]
    out = {}
    for i in sr.Script.DefaultLangSys.FeatureIndex:
        fr = table.FeatureList.FeatureRecord[i]
        out.setdefault(fr.FeatureTag, [])
        for k in fr.Feature.LookupListIndex:
            if k not in out[fr.FeatureTag]: out[fr.FeatureTag].append(k)
    return out
gsub_feats = feats(g)

def anchor(a): return [a.XCoordinate, a.YCoordinate] if a else None
def gpos_sub(l, st):
    t = l.LookupType
    if t == 9: t = st.ExtensionLookupType; st = st.ExtSubTable
    if t == 2:
        assert st.Format == 2 and st.ValueFormat2 == 0 and st.ValueFormat1 == 4
        return {'t': 2, 'cov': cov(st.Coverage), 'c1': classdef(st.ClassDef1), 'c2': classdef(st.ClassDef2),
                'v': [[(getattr(r.Value1, 'XAdvance', 0) or 0) for r in c1.Class2Record] for c1 in st.Class1Record]}
    if t == 4:
        marks = {}
        for n, rec in zip(st.MarkCoverage.glyphs, st.MarkArray.MarkRecord): marks[G(n)] = [rec.Class] + anchor(rec.MarkAnchor)
        base = {G(n): [anchor(a) for a in br.BaseAnchor] for n, br in zip(st.BaseCoverage.glyphs, st.BaseArray.BaseRecord)}
        return {'t': 4, 'mark': marks, 'base': base}
    if t == 6:
        marks = {}
        for n, rec in zip(st.Mark1Coverage.glyphs, st.Mark1Array.MarkRecord): marks[G(n)] = [rec.Class] + anchor(rec.MarkAnchor)
        base = {G(n): [anchor(a) for a in br.Mark2Anchor] for n, br in zip(st.Mark2Coverage.glyphs, st.Mark2Array.Mark2Record)}
        return {'t': 6, 'mark': marks, 'base': base}
    raise SystemExit('unsupported GPOS lookup type %d' % t)
p = f['GPOS'].table
gpos_lookups = [{'f': l.LookupFlag, 'mfs': l.MarkFilteringSet if l.LookupFlag & 16 else None, 'st': [gpos_sub(l, st) for st in l.SubTable]} for l in p.LookupList.Lookup]
gpos_feats = feats(p)

gd = f['GDEF'].table
sets = [cov(c) for c in gd.MarkGlyphSetsDef.Coverage] if getattr(gd, 'MarkGlyphSetsDef', None) else []
cmap = {str(cp): G(n) for cp, n in f.getBestCmap().items()}
hm = f['hmtx']
adv = [hm[n][0] for n in go]
data = {'upm': f['head'].unitsPerEm, 'cmap': cmap, 'adv': adv, 'gdef': {str(k): v for k, v in classdef(gd.GlyphClassDef).items()}, 'sets': sets,
        'gsub': {'lookups': gsub_lookups, 'feats': gsub_feats}, 'gpos': {'lookups': gpos_lookups, 'feats': gpos_feats},
        'asc': f['hhea'].ascent, 'desc': f['hhea'].descent, 'bbox': [f['head'].xMin, f['head'].yMin, f['head'].xMax, f['head'].yMax]}
# embeddable font: outlines only, same glyph ids
for t in ['GSUB', 'GPOS', 'GDEF', 'BASE', 'MATH', 'cmap', 'name', 'post', 'gasp', 'OS/2']:
    if t in f: del f[t]
buf = io.BytesIO(); f.save(buf); font = buf.getvalue()

def chunks(s, n=4000): return ' +\n  '.join("'" + s[i:i + n] + "'" for i in range(0, len(s), n))
dj = json.dumps(data, separators=(',', ':'))
with open(OUT_GS, 'w') as o:
    o.write('/* GENERATED by tools/build_bengali.py - do not edit. FreeSerif subset (Bengali), GPLv3 with the GNU font exception (embedding in documents is permitted). */\n')
    o.write('var BN_FONT_B64 = ' + chunks(base64.b64encode(font).decode()) + ';\n')
    o.write('var BN_DATA_JSON = ' + chunks(dj) + ';\n')
print('font bytes', len(font), 'data json bytes', len(dj), 'glyphs', len(go))
