// Bundle the same CommonJS source used by the API into an offline worker.
// Only fixed source files are embedded. Scenario data is passed by postMessage.
const fs = require('node:fs');
const read = (f) => fs.readFileSync(f, 'utf8');
const wasm = fs.readFileSync(require.resolve('highs/runtime')).toString('base64');
let worker = read(require.resolve('highs')) + '\nconst exportsByName=Object.create(null);\n';
for (const id of ['input', 'recovery', 'solve', 'bound', 'audit', 'engine']) {
  worker +=
    'exportsByName["./' +
    id +
    '"]=((module,require)=>{\n' +
    read('lib/' + id + '.js') +
    '\nreturn module.exports;})({},key=>exportsByName[key]);\n';
}
worker +=
  'const bytes=Uint8Array.from(atob("' +
  wasm +
  '"),c=>c.charCodeAt(0));\n' +
  'const loaded=WebAssembly.compile(bytes).then(mod=>Module({instantiateWasm(imports,done){done(new WebAssembly.Instance(mod,imports),mod)}}));\n' +
  'self.onmessage=async({data:{raw:data,prefix}})=>{try{const input=exportsByName["./input"].normalize(data);if(data.caseId!=null||data.case_id!=null)input.caseId=data.caseId??data.case_id;self.postMessage({input,value:exportsByName["./engine"].run(data,await loaded,{prefix})})}catch(error){self.postMessage({error:error.message})}};';
const serialized = (o) => JSON.stringify(o).replaceAll('<', '\\u003c');
const fixtures = ['festival', 'workshop', 'sapphire', 'guest', 'flexible'].map((k) =>
  JSON.parse(read('examples/' + k + '.json'))
);
const html = read('public/index.html')
  .replace('/*STYLE*/', () => read('public/style.css'))
  .replace('/*WORKER*/', () => serialized(worker))
  .replace('/*SAMPLES*/', () => serialized(fixtures))
  .replace('/*UI*/', () => read('public/app.js'))
  .replace('<!--LICENSE-->', () => '<!--\n' + read('node_modules/highs/LICENSE') + '\n-->');
fs.mkdirSync('docs', { recursive: true });
fs.writeFileSync('docs/index.html', html);
fs.cpSync('examples', 'docs/examples', { recursive: true });
fs.writeFileSync('docs/.nojekyll', '');
console.log(
  'Built docs/index.html · ' +
    (Buffer.byteLength(html) / 1e6).toFixed(2) +
    ' MB, including WebAssembly.'
);
