const fs=require('node:fs'),path=require('node:path');
const base=__dirname;
fs.mkdirSync(path.join(base,'assets'),{recursive:true});
function stage(from,to=path.basename(from)){
  fs.copyFileSync(path.join(base,'node_modules',from),path.join(base,'assets',to));
}
for(const suffix of ['','.LICENSE.txt'])stage('tesseract.js/dist/worker.min.js'+suffix);
for(const lang of ['eng','chi_sim'])stage('@tesseract.js-data/'+lang+'/4.0.0_best_int/'+lang+'.traineddata.gz');
for(const mode of ['','-simd','-relaxedsimd'])stage('tesseract.js-core/tesseract-core'+mode+'-lstm.wasm.js');
stage('tesseract.js/LICENSE.md','LICENSE-tesseract-js.txt');
stage('tesseract.js-core/LICENSE','LICENSE-tesseract-core.txt');

// The 4.0.0_best_int chi_sim header includes eight settings for a legacy
// recognition engine that is absent in the LSTM-only core. Mark these text
// lines as comments in place, preserving every model byte and all offsets.
const z=require('node:zlib');
const target=path.join(base,'assets','chi_sim.traineddata.gz');
const payload=z.gunzipSync(fs.readFileSync(target));
const sections=Array.from({length:payload.readInt32LE(0)},(_,i)=>Number(payload.readBigInt64LE(4+i*8))).filter(n=>n>0);
if(sections[0]!==196||sections[1]!==2162)throw Error('Unexpected chi_sim version');
const header=payload.subarray(sections[0],sections[1]).toString('latin1');
const obsolete=/^(?:language_model_ngram_on|segsearch_max_char_wh_ratio|language_model_ngram_space_delimited_language|language_model_use_sigmoidal_certainty|language_model_ngram_nonmatch_score|classify_integer_matcher_multiplier|assume_fixed_pitch_char_segment|allow_blob_division)\s/gm;
const entries=Array.from(header.matchAll(obsolete));
if(entries.length!==8)throw Error('Check chi_sim configuration');
for (const entry of entries)payload[sections[0]+entry.index]=35;
fs.writeFileSync(target,z.gzipSync(payload,{level:9}));
