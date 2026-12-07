const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const ts = require('typescript');

// Adapted from the private application's offline test loader.
// Transpile actual source modules; no application, provider call or database is started.
function load(relative) {
  const filename = path.resolve(relative);
  const code = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    fileName: filename,
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const instance = new Module(filename, module);
  instance.filename = filename;
  instance.paths = Module._nodeModulePaths(path.dirname(filename));
  const localRequire = Module.createRequire(filename);
  instance.require = name => {
    if (name.startsWith('.') && fs.existsSync(path.resolve(path.dirname(filename), name + '.ts'))) {
      return load(path.resolve(path.dirname(filename), name + '.ts'));
    }
    return localRequire(name);
  };
  instance._compile(code, filename);
  return instance.exports;
}
module.exports = { load };
