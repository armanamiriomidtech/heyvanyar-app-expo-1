import { create } from 'zustand';

import type { StoredMedia } from '@/features/ads/mediaStorage';
import type { ChatMessage } from '@/features/chat/types';

export interface ChatMediaUpload {
  media: StoredMedia;
  type: 'image' | 'video';
  format: string;
  hasBeenEdited?: boolean;
  status: 'preview' | 'uploading' | 'failed';
  error?: string;
  replyingTo: ChatMessage | null;
}

interface ChatMediaUploadState {
  uploads: Record<string, ChatMediaUpload>;
  setUpload: (conversationKey: string, upload: ChatMediaUpload) => void;
  updateUpload: (conversationKey: string, changes: Partial<ChatMediaUpload>) => void;
  removeUpload: (conversationKey: string) => void;
}

const activeControllers = new Map<string, AbortController>();

export const useChatMediaUploadStore = create<ChatMediaUploadState>((set) => ({
  uploads: {},
  setUpload: (conversationKey, upload) =>
    set((state) => ({
      uploads: { ...state.uploads, [conversationKey]: upload },
    })),
  updateUpload: (conversationKey, changes) =>
    set((state) => {
      const upload = state.uploads[conversationKey];
      return upload
        ? { uploads: { ...state.uploads, [conversationKey]: { ...upload, ...changes } } }
        : state;
    }),
  removeUpload: (conversationKey) =>
    set((state) => {
      if (!state.uploads[conversationKey]) return state;
      const uploads = { ...state.uploads };
      delete uploads[conversationKey];
      return { uploads };
    }),
}));

export function registerChatMediaController(
  conversationKey: string,
  controller: AbortController,
): void {
  activeControllers.set(conversationKey, controller);
}

export function clearChatMediaController(
  conversationKey: string,
  controller: AbortController,
): void {
  if (activeControllers.get(conversationKey) === controller) {
    activeControllers.delete(conversationKey);
  }
}

export function abortChatMediaController(conversationKey: string): boolean {
  const controller = activeControllers.get(conversationKey);
  if (!controller) return false;
  activeControllers.delete(conversationKey);
  controller.abort();
  return true;
}
