/**
 * Session-scoped entity handles (`e<N>`), minted by the body — never the game's own entity ids
 * (`ids.ts`). One registry per connection; a reconnect starts a fresh one, since the server's
 * entity ids are fresh too.
 */

import type { EntityHandle } from "../adapter/ids.js";

export class EntityHandles {
  private readonly byGameId = new Map<number, EntityHandle>();
  private readonly byHandle = new Map<EntityHandle, number>();
  private next = 1;

  /** Stable for the life of the session: the same game entity always gets the same handle. */
  handleFor(gameEntityId: number): EntityHandle {
    const existing = this.byGameId.get(gameEntityId);
    if (existing) return existing;
    const handle: EntityHandle = `e${this.next++}`;
    this.byGameId.set(gameEntityId, handle);
    this.byHandle.set(handle, gameEntityId);
    return handle;
  }

  gameIdFor(handle: EntityHandle): number | undefined {
    return this.byHandle.get(handle);
  }
}
