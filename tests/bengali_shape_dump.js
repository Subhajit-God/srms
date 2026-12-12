// prints the shaped glyph runs (ids, advances, offsets) for the strings given as JSON on argv[2]
const fs = require('fs'), vm = require('vm'), path = require('path');
const ctx = vm.createContext({ console });
['BengaliFont.gs', 'BengaliShaper.gs'].forEach(f => vm.runInContext(fs.readFileSync(path.join(__dirname, '../backend', f), 'utf8'), ctx, { filename: f }));
const strs = JSON.parse(process.argv[2]);
console.log(JSON.stringify(strs.map(s => JSON.parse(JSON.stringify(vm.runInContext('bnShape_(' + JSON.stringify(s) + ')', ctx))))));
