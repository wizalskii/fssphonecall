import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

test('panel receives the companion module output and clears a stale call', async () => {
  const file = process.argv[2];
  assert.ok(file, 'Pass the path to vfss-cockpit.wasm');
  let listener, expire, wasm, receive;
  const nodes = { strong: {}, p: {} };
  vm.runInNewContext(fs.readFileSync(new URL('./PackageSources/UI/ingamePanels/VFSS/panel.js', import.meta.url),'utf8'), {
    document: { querySelector: selector => nodes[selector] },
    RegisterCommBusListener: () => ({ on(name, callback) {
      assert.equal(name, 'VFSS_PANEL_V1');
      listener = callback;
    }}),
    setTimeout(fn, delay) { assert.equal(delay, 3500); expire = fn; },
    clearTimeout() {},
  });
  const { instance } = await WebAssembly.instantiate(fs.readFileSync(file), { env: {
    fsCommBusRegister(_, id) { receive = wasm.__indirect_function_table.get(id); return 1; },
    fsCommBusUnregisterAll() { return 1; },
    fsCommBusCall(_, ptr, len) {
      listener(Buffer.from(wasm.memory.buffer, ptr, len).toString());
      return 1;
    },
  } });
  wasm = instance.exports;
  wasm.module_init();
  const ptr = wasm.malloc(3);
  Buffer.from(wasm.memory.buffer,ptr,3).write('811');
  receive(ptr,3,0);
  assert.equal(nodes.strong.textContent, 'Connected');
  assert.equal(nodes.p.textContent, 'Muted · On hold');
  listener('8001');
  assert.equal(nodes.p.textContent, 'Muted · On hold');
  expire();
  assert.equal(nodes.strong.textContent, 'Offline');
  wasm.free(ptr);
  wasm.module_deinit();
});
