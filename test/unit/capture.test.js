'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('module');

function loadCaptureWithMock(sourcesRef) {
  const capturePath = require.resolve('../../src/main/capture');
  delete require.cache[capturePath];
  const originalLoad = Module._load;
  Module._load = function mockLoad(request, parent, isMain) {
    if (request === 'electron') {
      return {
        desktopCapturer: {
          getSources: async () => sourcesRef.current,
        },
      };
    }
    return originalLoad.call(this, request, parent, isMain);
  };
  try {
    return require(capturePath);
  } finally {
    Module._load = originalLoad;
  }
}

test('serializeSourcesForUi maps screen vs window sources safely', () => {
  const sourcesRef = { current: [] };
  const { serializeSourcesForUi } = loadCaptureWithMock(sourcesRef);
  const res = serializeSourcesForUi([
    { id: 'screen:0:0', name: '', thumbnail: { toDataURL: () => 'data:image/png;base64,a' } },
    { id: 'window:42:0', name: 'Terminal', thumbnail: null },
  ]);
  assert.deepEqual(res, [
    { id: 'screen:0:0', name: 'Display', kind: 'screen', thumbnailDataUrl: 'data:image/png;base64,a' },
    { id: 'window:42:0', name: 'Terminal', kind: 'window', thumbnailDataUrl: '' },
  ]);
});

test('installDisplayMediaHandler blocks untrusted origins and handles cancel/select', async () => {
  const screenSource = { id: 'screen:0:0', name: 'Entire Screen', thumbnail: null };
  const sourcesRef = { current: [screenSource] };
  const { installDisplayMediaHandler } = loadCaptureWithMock(sourcesRef);

  let handler = null;
  let promptResult = { allowed: false };
  let promptCalls = 0;

  installDisplayMediaHandler(
    {
      setDisplayMediaRequestHandler(fn) {
        handler = fn;
      },
    },
    {
      displayCaptureDialog: {
        prompt: async () => {
          promptCalls += 1;
          return promptResult;
        },
      },
      contentView: null,
    },
  );

  const invoke = (req) => new Promise((resolve) => handler(req, resolve));

  assert.equal(await invoke({ frame: { url: 'https://evil.example/' } }), null);
  assert.equal(promptCalls, 0);

  promptResult = { allowed: false };
  assert.equal(await invoke({ frame: { url: 'https://gemini.google.com/app' } }), null);
  assert.equal(promptCalls, 1);

  promptResult = { allowed: true, sourceId: 'screen:0:0' };
  const chosen = await invoke({ frame: { url: 'https://gemini.google.com/app' } });
  assert.deepEqual(chosen, { video: screenSource });

  const topFrame = { id: 'top-frame' };
  promptResult = { allowed: true };
  const fallback = await invoke({
    frame: { url: 'https://gemini.google.com/app', top: topFrame },
  });
  assert.deepEqual(fallback, { video: topFrame });
});
