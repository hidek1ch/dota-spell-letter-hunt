import { STORY_MAPS } from './maps';
import { SaveManager } from './SaveManager';
import type { PrologueState, StoryLocationId } from './state';

export const saves = new SaveManager();
export const run: { state: PrologueState | null } = { state: null };

/** Scene changes carry a named, validated spawn and stay locked throughout both fades. */
export class StoryTransitions {
  private next: { scene: StoryLocationId; spawn: string } | null = null;
  busy = false;
  request(scene: StoryLocationId, spawn: string): boolean {
    if (this.busy || !STORY_MAPS[scene]?.spawns[spawn]) return false;
    this.next = { scene, spawn }; this.busy = true; return true;
  }
  consume(): { scene: StoryLocationId; spawn: string } | null {
    const value = this.next; this.next = null; return value;
  }
  complete(): void { this.busy = false; this.next = null; }
}
export const storyTransitions = new StoryTransitions();
