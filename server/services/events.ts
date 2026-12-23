import type { SyncEventDto } from '../../shared/types.js';

export type SyncListener = (event: SyncEventDto) => void;

export class EventBus {
  private listeners = new Set<SyncListener>();

  subscribe(listener: SyncListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  emit(event: SyncEventDto): void {
    for (const listener of this.listeners) {
      try {
        listener(event);
      } catch {
        // ignore listener errors
      }
    }
  }

  get listenerCount(): number {
    return this.listeners.size;
  }
}
