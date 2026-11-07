import type Phaser from 'phaser';
import { PROLOGUE_ASSETS, prologueAssetUrl } from './AssetManifest';

/** Called from Scene.preload, or by loadPrologueAssets below. No raw catalogue import. */
export function queuePrologueAssets(scene: Phaser.Scene): number {
  let queued = 0;
  for (const asset of PROLOGUE_ASSETS) {
    if (scene.textures.exists(asset.key)) continue;
    const url = prologueAssetUrl(asset.path);
    if (asset.kind === 'spritesheet') {
      scene.load.spritesheet(asset.key, url, {
        frameWidth: asset.frameWidth, frameHeight: asset.frameHeight, endFrame: asset.endFrame,
      });
    } else scene.load.image(asset.key, url);
    queued++;
  }
  return queued;
}

/** Async entry for a running scene. Errors are explicit, and listeners have scene lifetime. */
export function loadPrologueAssets(scene: Phaser.Scene): Promise<void> {
  if (PROLOGUE_ASSETS.every(asset => scene.textures.exists(asset.key))) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const keys = new Set<string>(PROLOGUE_ASSETS.map(asset => asset.key));
    let finished = false;
    const cleanup = (): void => {
      scene.load.off('complete', complete);
      scene.load.off('loaderror', failed);
      scene.events.off('shutdown', shutdown);
    };
    const stop = (error?: Error): void => {
      if (finished) return;
      finished = true;
      cleanup();
      if (error) reject(error); else resolve();
    };
    const complete = (): void => {
      const missing = PROLOGUE_ASSETS.filter(asset => !scene.textures.exists(asset.key));
      stop(missing.length ? new Error(`Не загружены ресурсы: ${missing.map(asset => asset.key).join(', ')}`) : undefined);
    };
    const failed = (file: { key: string }): void => {
      if (keys.has(file.key)) stop(new Error(`Ошибка загрузки графики: ${file.key}`));
    };
    const shutdown = (): void => stop(new Error('Сцена закрыта во время загрузки графики'));
    scene.load.once('complete', complete);
    scene.load.on('loaderror', failed);
    scene.events.once('shutdown', shutdown);
    queuePrologueAssets(scene);
    if (!scene.load.isLoading()) scene.load.start();
  });
}
