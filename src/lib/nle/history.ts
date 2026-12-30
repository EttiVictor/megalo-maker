import type { AspectRatio, EditDecisionList } from '@/types/studio';
import { toggleWordCutInEdl } from './edl';

export interface EdlCommand {
  label: string;
  apply(prev: EditDecisionList): EditDecisionList;
}

export function createToggleWordCommand(wordId: string): EdlCommand {
  return {
    label: `Toggle word ${wordId}`,
    apply: (prev) => toggleWordCutInEdl(prev, wordId),
  };
}

export function createApplyLookCommand(lookId: string): EdlCommand {
  return {
    label: `Apply look ${lookId}`,
    apply: (prev) => ({ ...prev, lookId }),
  };
}

export function createSetAspectRatioCommand(aspectRatio: AspectRatio): EdlCommand {
  return {
    label: `Set aspect ratio ${aspectRatio}`,
    apply: (prev) => ({ ...prev, aspectRatio }),
  };
}

export function createCommandHistory(initialState: EditDecisionList) {
  let present = initialState;
  const past: EditDecisionList[] = [];
  const future: EditDecisionList[] = [];

  return {
    getState(): EditDecisionList {
      return present;
    },

    canUndo(): boolean {
      return past.length > 0;
    },

    canRedo(): boolean {
      return future.length > 0;
    },

    execute(command: EdlCommand): EditDecisionList {
      past.push(present);
      present = command.apply(present);
      future.length = 0;
      return present;
    },

    undo(): EditDecisionList {
      const previous = past.pop();
      if (!previous) {
        return present;
      }
      future.push(present);
      present = previous;
      return present;
    },

    redo(): EditDecisionList {
      const next = future.pop();
      if (!next) {
        return present;
      }
      past.push(present);
      present = next;
      return present;
    },
  };
}
