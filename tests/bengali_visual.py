#!/usr/bin/env python3
"""Compares the in-script Bengali shaper with Chromium (HarfBuzz) using the same font: renders both at 120px and measures ink overlap."""
import json, subprocess, sys, os, io, html
from fontTools.ttLib import TTFont
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from playwright.sync_api import sync_playwright
from PIL import Image
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
FONT = '/tmp/bn_A.ttf'
import base64
FONT_URL = 'data:font/ttf;base64,' + base64.b64encode(open(FONT, 'rb').read()).decode()
CORPUS = ['বাংলা', 'বিদ্যালয়', 'ছাত্র', 'পরীক্ষা', 'ফলাফল', 'কর্ম', 'ধর্ম', 'সূর্য', 'ক্ষমা', 'জ্ঞান', 'শ্রী', 'প্রশ্ন', 'স্কুল', 'ভাষা', 'বিজ্ঞান', 'গণিত', 'ইংরেজি', 'ইতিহাস', 'ভূগোল', 'সংস্কৃত', 'শারীরিক', 'কর্মশিক্ষা', 'রবীন্দ্রনাথ', 'সুভাষ', 'অনিন্দিতা', 'দেবনাথ', 'মণ্ডল', 'বন্দ্যোপাধ্যায়', 'চক্রবর্তী', 'ঘোষ', 'সেন', 'দাস', 'পাল', 'রায়', 'কৌশিক', 'শুভঙ্কর', 'সৌম্য', 'ঋতুপর্ণা', 'আঁকা', 'দুঃখ', 'ড়', 'ঢ়', 'য়', 'রাহুল', 'প্রিয়াঙ্কা', 'সুস্মিতা', 'তৃষা', 'উজ্জ্বল', 'অর্ণব', 'বিশ্বাস', 'মুখার্জি', 'ব্যানার্জি', 'গাঙ্গুলী', 'কুণ্ডু', 'ভট্টাচার্য', 'সরকার', 'নন্দী', 'পাত্র', 'আহমেদ', 'খাতুন', 'বেগম', 'ক্র', 'ত্র', 'দ্র', 'স্ত্র', 'ন্ত', 'ক্ক', 'ব্দ', 'ল্ল', 'ম্ম', 'ষ্ঠ', 'ঙ্ক', 'ঞ্চ', 'ন্দ', 'ম্প', 'শ্চ', 'ৎ', 'তৎ', 'ক্ষ্ম', 'র্ক', 'র্যা', 'কর্ম্ম']
def shaped(strs):
    out = subprocess.check_output(['node', os.path.join(HERE, 'bengali_shape_dump.js'), json.dumps(strs)])
    return json.loads(out)
f = TTFont(FONT); gs = f.getGlyphSet(); go = f.getGlyphOrder(); upm = f['head'].unitsPerEm
BASEPX = {}
def BASE(px):
    return BASEPX[px]
def BASE_old(px):
    asc, desc = f['hhea'].ascent, -f['hhea'].descent
    return (2 * px - (asc + desc) * px / upm) / 2 + asc * px / upm
def svg_for(run, px):
    sc = px / upm; x = 0; d = []
    for g in run:
        pen = SVGPathPen(gs); tp = TransformPen(pen, (sc, 0, 0, -sc, (x + g['dx']) * sc, BASE(px) - g['dy'] * sc))
        gs[go[g['g']]].draw(tp); d.append(pen.getCommands()); x += g['adv']
    w = x * sc + px
    return '<svg xmlns="http://www.w3.org/2000/svg" width="%d" height="%d"><rect width="100%%" height="100%%" fill="white"/><path d="%s" fill="black"/></svg>' % (w, px * 2, ' '.join(d))
def main():
    px = 120; runs = shaped(CORPUS); bad = []; scores = []
    with sync_playwright() as p:
        b = p.chromium.launch(); pg = b.new_page(viewport={'width': 1400, 'height': 400})
        for s, run in zip(CORPUS, runs):
            pg.set_content('<style>@font-face{font-family:T;src:url(%s)}body{margin:0;background:#fff}div{font:%dpx T;position:absolute;left:0;top:0;line-height:%dpx;white-space:nowrap;font-kerning:normal}</style><div lang="bn">%s</div>' % (FONT_URL, px, px * 2, html.escape(s)))
            pg.evaluate('document.fonts.load("120px T", "\u0995")'); pg.wait_for_timeout(80)
            if px not in BASEPX:
                BASEPX[px] = pg.evaluate('(()=>{const d=document.querySelector("div");const e=document.createElement("span");e.style.cssText="display:inline-block;width:1px;height:0";d.appendChild(e);return e.getBoundingClientRect().top})()')
            a = Image.open(io.BytesIO(pg.screenshot(clip={'x': 0, 'y': 0, 'width': 1400, 'height': px * 2}))).convert('L')
            pg.set_content('<style>body{margin:0}svg{display:block}</style>' + svg_for(run, px)); bimg = Image.open(io.BytesIO(pg.screenshot(clip={'x': 0, 'y': 0, 'width': 1400, 'height': px * 2}))).convert('L')
            A = np.array(a) < 128; B = np.array(bimg) < 128
            # align on ink bounding boxes' left edge and baseline-free: compare after aligning top-left of ink
            ca = cb = None; pa, pb, h, w = A, B, A.shape[0], A.shape[1]
            iou = (pa & pb).sum() / max(1, (pa | pb).sum()); scores.append(iou)
            if iou < 0.9: bad.append((s, round(float(iou), 3)))
            if iou < 0.9 and '--save' in sys.argv:
                Image.fromarray((~np.hstack([pa, np.zeros((h, 10), bool), pb]) * 255).astype('uint8')).save('/tmp/bn_diff_%d.png' % len(bad))
        b.close()
    print('%d words, mean overlap %.3f, below 0.90: %s' % (len(CORPUS), sum(scores) / len(scores), bad))
    sys.exit(1 if bad else 0)
main()
