// v0.20.0 3D 后处理：Three.js r160 官方 EffectComposer + UnrealBloomPass + OutputPass
let modsPromise = null;

function loadPostFx() {
  if (!modsPromise) {
    modsPromise = Promise.all([
      import('./vendor/three-addons/postprocessing/EffectComposer.js'),
      import('./vendor/three-addons/postprocessing/RenderPass.js'),
      import('./vendor/three-addons/postprocessing/UnrealBloomPass.js'),
      import('./vendor/three-addons/postprocessing/OutputPass.js'),
    ]).then(([composer, renderPass, bloom, outputPass]) => ({
      EffectComposer: composer.EffectComposer,
      RenderPass: renderPass.RenderPass,
      UnrealBloomPass: bloom.UnrealBloomPass,
      OutputPass: outputPass.OutputPass,
    }));
  }
  return modsPromise;
}

export function shouldUsePostFx() {
  try {
    const coarse = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
    if (coarse || window.innerWidth < 760) return false;
    return (navigator.hardwareConcurrency || 4) >= 4;
  } catch { return false; }
}

export async function attachBloom({ THREE, renderer, scene, camera, strength = 0.36, radius = 0.48, threshold = 0.58 }) {
  if (!THREE || !renderer || !scene || !camera || !shouldUsePostFx()) return null;
  let mods;
  try { mods = await loadPostFx(); } catch { return null; }
  try {
    const size = new THREE.Vector2();
    renderer.getSize(size);
    const width = Math.max(1, size.x), height = Math.max(1, size.y);
    const composer = new mods.EffectComposer(renderer);
    composer.setPixelRatio(renderer.getPixelRatio());
    composer.setSize(width, height);
    const renderPass = new mods.RenderPass(scene, camera);
    const bloomPass = new mods.UnrealBloomPass(new THREE.Vector2(width, height), strength, radius, threshold);
    const outputPass = new mods.OutputPass();
    composer.addPass(renderPass);
    composer.addPass(bloomPass);
    composer.addPass(outputPass);
    let disposed = false;
    return {
      ok: true,
      resize(w, h) {
        if (disposed) return;
        try {
          composer.setPixelRatio(renderer.getPixelRatio());
          composer.setSize(Math.max(1, w), Math.max(1, h));
        } catch { /* ignore */ }
      },
      render() {
        if (disposed) return;
        try { composer.render(); } catch { /* keep previous frame */ }
      },
      dispose() {
        if (disposed) return;
        disposed = true;
        try { bloomPass.dispose?.(); } catch { /* ignore */ }
        try { outputPass.dispose?.(); } catch { /* ignore */ }
        try { renderPass.dispose?.(); } catch { /* ignore */ }
        try { composer.dispose(); } catch { /* ignore */ }
      },
    };
  } catch { return null; }
}
