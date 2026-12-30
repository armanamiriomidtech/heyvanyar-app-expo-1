import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import { z } from 'zod';

import { strings } from '@/constants/strings';

import { getMediaPreviewUri } from './mediaStorage';
import { adTagValues, getAdDetails, type AdDetails, type AdMedia } from './api';

const DRAFT_KEY = 'ad-creation-draft-v1';
const FEATURED_DRAFT_KEY = 'ad-creation-featured-draft-v1';
export type AdTag = (typeof adTagValues)[number];
const adTagSchema = z.enum(adTagValues);
const uploadStatusSchema = z.enum(['pending', 'uploading', 'uploaded', 'failed']);
const storedPhotoSchema = z
  .object({
    key: z.string().min(1),
    uri: z.string(),
    fileName: z.string().min(1),
    mimeType: z.string().min(1),
    status: uploadStatusSchema,
    id: z.number().int().positive().optional(),
    remote: z.boolean().optional(),
  })
  .strict();
const storedDraftMediaSchema = z
  .object({
    photos: z.array(z.unknown()).optional(),
    video: z.unknown().nullable().optional(),
  })
  .passthrough();
const storedVideoSchema = z
  .object({
    key: z.string().min(1),
    uri: z.string(),
    fileName: z.string().min(1),
    mimeType: z.string().min(1),
    status: uploadStatusSchema,
    storedName: z.string().min(1).optional(),
    remote: z.boolean().optional(),
  })
  .strict();
const storedCategorySchema = z
  .object({
    categoryId: z.number().int().positive(),
    title: z.string().min(1),
  })
  .strict();
const storedLocationSelectionSchema = z
  .object({
    key: z.string().min(1),
    title: z.string().min(1),
    whole: z.boolean(),
    pathIds: z.array(z.number().int().positive()),
    type: z.enum(['ostan', 'shahrestan', 'bakhsh', 'dehestan', 'shahr_roosta', 'iran']),
    locationId: z.number().int().positive().nullable(),
    latitude: z.number().min(-90).max(90).nullable().optional(),
    longitude: z.number().min(-180).max(180).nullable().optional(),
    selected: z.boolean(),
  })
  .strict();
const storedDetailsSchema = z
  .object({
    title: z.string(),
    price: z.string(),
    priceType: z.enum(['free', 'contract']).nullable().optional(),
    description: z.string(),
    locationId: z.number().int().positive().nullable().optional(),
    locationTitle: z.string().nullable().optional(),
    locationSelection: storedLocationSelectionSchema.nullable().optional(),
    locationResolved: z.boolean().optional(),
    latitude: z.number().min(-90).max(90).nullable().optional(),
    longitude: z.number().min(-180).max(180).nullable().optional(),
  })
  .strict();
const storedDraftSchema = z
  .object({
    photos: z.array(storedPhotoSchema).max(10),
    video: storedVideoSchema.nullable(),
    tags: z.array(adTagSchema).max(2).optional(),
    category: storedCategorySchema.nullable().optional(),
    details: storedDetailsSchema.optional(),
    activeChat: z.boolean().optional(),
    showMobile: z.boolean().optional(),
  })
  .strict();

export type UploadStatus = z.infer<typeof uploadStatusSchema>;
type StoredPhoto = z.infer<typeof storedPhotoSchema>;
type StoredVideo = z.infer<typeof storedVideoSchema>;
export type DraftCategory = z.infer<typeof storedCategorySchema>;
export type DraftDetails = z.infer<typeof storedDetailsSchema>;
export interface DraftAdOptions {
  activeChat: boolean;
  showMobile: boolean;
}

export interface DraftPhoto extends StoredPhoto {
  previewUri: string;
}

export interface DraftVideo extends StoredVideo {
  previewUri: string;
}

export type DraftMediaReference = Pick<StoredPhoto, 'key' | 'uri' | 'remote'>;

type DraftStatus = 'idle' | 'loading' | 'ready' | 'error';

interface AdDraftState {
  status: DraftStatus;
  editShortLink: string | null;
  photos: DraftPhoto[];
  video: DraftVideo | null;
  isFeatured: boolean;
  tags: AdTag[];
  category: DraftCategory | null;
  details: DraftDetails;
  activeChat: boolean;
  showMobile: boolean;
  hasCreationDraft: () => Promise<boolean>;
  discardCreationDrafts: () => Promise<DraftMediaReference[]>;
  hydrate: (shortLink?: string, signal?: AbortSignal, isFeatured?: boolean) => Promise<void>;
  addPhoto: (photo: DraftPhoto) => Promise<void>;
  updatePhoto: (key: string, changes: Partial<StoredPhoto>) => Promise<void>;
  setPrimaryPhoto: (key: string) => Promise<void>;
  removePhoto: (key: string) => Promise<DraftPhoto | null>;
  setVideo: (video: DraftVideo | null) => Promise<void>;
  setTags: (tags: AdTag[]) => Promise<void>;
  setCategory: (category: DraftCategory | null) => Promise<void>;
  setDetails: (changes: Partial<DraftDetails>) => Promise<void>;
  setAdOptions: (changes: Partial<DraftAdOptions>) => Promise<void>;
  clearDraft: () => Promise<{ photos: DraftPhoto[]; video: DraftVideo | null }>;
}

let writeQueue: Promise<void> = Promise.resolve();
let hydrateRequestId = 0;

function persistDraft(
  key: string,
  photos: DraftPhoto[],
  video: DraftVideo | null,
  tags: AdTag[],
  category: DraftCategory | null,
  details: DraftDetails,
  activeChat: boolean,
  showMobile: boolean,
): Promise<void> {
  const storedVideo = video
    ? (({ previewUri: _previewUri, ...stored }) => stored)(video)
    : null;
  const value = JSON.stringify({
    photos: photos.map(({ previewUri: _previewUri, ...photo }) => photo),
    video: storedVideo,
    tags,
    category,
    details,
    activeChat,
    showMobile,
  });
  const nextWrite = writeQueue.then(() => AsyncStorage.setItem(key, value));
  writeQueue = nextWrite.catch(() => undefined);
  return nextWrite;
}

function persistCreationDraft(
  state: Pick<
    AdDraftState,
    | 'editShortLink'
    | 'photos'
    | 'video'
    | 'isFeatured'
    | 'tags'
    | 'category'
    | 'details'
    | 'activeChat'
    | 'showMobile'
  >,
): Promise<void> {
  if (state.editShortLink !== null) return Promise.resolve();
  return persistDraft(
    state.isFeatured ? FEATURED_DRAFT_KEY : DRAFT_KEY,
    state.photos,
    state.video,
    state.tags,
    state.category,
    state.details,
    state.activeChat,
    state.showMobile,
  );
}

function recoverInterruptedUpload<T extends { status: UploadStatus }>(media: T): T {
  return media.status === 'uploading' ? { ...media, status: 'failed' } : media;
}

function isVideoFile(file: AdMedia): boolean {
  return /\.(mp4|mov|m4v|webm)(?:[?#]|$)/i.test(file.storedName ?? file.url ?? '');
}

function mediaFileName(file: AdMedia): string {
  return file.storedName ?? `ad-media-${file.id}`;
}

function mediaMimeType(file: AdMedia): string {
  const extension = file.storedName?.split('.').pop()?.toLowerCase();
  if (extension === 'mp4' || extension === 'mov' || extension === 'm4v' || extension === 'webm') {
    return `video/${extension}`;
  }
  return 'image/jpeg';
}

function mapAdLocation(ad: AdDetails) {
  const location = ad.location;
  return {
    locationId: location?.id ?? ad.locationId ?? null,
    locationTitle: location?.title ?? null,
    latitude: ad.latitude ?? null,
    longitude: ad.longitude ?? null,
    locationSelection: location
      ? {
          key: `location:${location.id}`,
          title: location.title,
          whole: false,
          pathIds: [location.id],
          type: location.type,
          locationId: location.id,
          latitude: location.latitude ?? null,
          longitude: location.longitude ?? null,
          selected: true,
        }
      : null,
    locationResolved: true,
  };
}

function mapEditMedia(ad: AdDetails) {
  const images = new Map<number, AdMedia>();
  const imageFiles = [
    ...(ad.mainImage ? [ad.mainImage] : []),
    ...(ad.files ?? []),
  ];
  for (const file of imageFiles) {
    if (isVideoFile(file)) continue;
    const previous = images.get(file.id);
    images.set(file.id, {
      ...previous,
      ...file,
      storedName: file.storedName ?? previous?.storedName,
      url: file.url ?? previous?.url,
    });
  }

  const photos: DraftPhoto[] = [...images.values()].map((file) => ({
    key: `remote-${file.id}`,
    uri: file.url ?? '',
    previewUri: file.url ?? '',
    fileName: mediaFileName(file),
    mimeType: mediaMimeType(file),
    status: 'uploaded',
    id: file.id,
    remote: true,
  }));
  const videoFile =
    ad.video ?? (ad.files ?? []).find((file) => isVideoFile(file));
  const video: DraftVideo | null = videoFile
    ? {
        key: `remote-${videoFile.id}`,
        uri: videoFile.url ?? '',
        previewUri: videoFile.url ?? '',
        fileName: mediaFileName(videoFile),
        mimeType: mediaMimeType(videoFile),
        status: 'uploaded',
        storedName: videoFile.storedName,
        remote: true,
      }
    : null;
  const tags: AdTag[] = (ad.tags ?? []).filter((tag) => tag !== 'HAS_VIDEO');
  if (video) tags.push('HAS_VIDEO');

  return {
    photos,
    video,
    isFeatured:
      ad.status === 'paid' ||
      ad.isPaid === true ||
      tags.length > 0 ||
      video !== null ||
      photos.length > 5,
    tags,
    category: ad.category
      ? { categoryId: ad.category.id, title: ad.category.title }
      : null,
    details: {
      title: ad.title,
      price: String(Number(ad.price)),
      priceType: ad.priceType || null,
      description: ad.description,
      ...mapAdLocation(ad),
    },
    activeChat: ad.activeChat ?? true,
    showMobile: ad.showMobile ?? true,
  };
}

async function getEditAdDetails(
  shortLink: string,
  signal?: AbortSignal,
): Promise<AdDetails> {
  const controller = new AbortController();
  const abortRequest = () => controller.abort();
  if (signal?.aborted) controller.abort();
  else signal?.addEventListener('abort', abortRequest, { once: true });
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    const request = getAdDetails(shortLink, true, controller.signal);
    const timeoutRequest = new Promise<AdDetails>((_, reject) => {
      timeout = setTimeout(() => {
        controller.abort();
        reject(new Error(strings.tabs.draftRestoreTimeout));
      }, 20_000);
    });
    return await Promise.race([request, timeoutRequest]);
  } finally {
    if (timeout) clearTimeout(timeout);
    signal?.removeEventListener('abort', abortRequest);
  }
}

export const useAdDraftStore = create<AdDraftState>((set, get) => ({
  status: 'idle',
  editShortLink: null,
  photos: [],
  video: null,
  isFeatured: false,
  tags: [],
  category: null,
  details: {
    title: '',
    price: '',
    priceType: null,
    description: '',
    locationId: null,
    locationTitle: null,
    locationSelection: null,
    latitude: null,
    longitude: null,
  },
  activeChat: true,
  showMobile: true,
  hasCreationDraft: async () => {
    await writeQueue;
    const storedDrafts = await AsyncStorage.multiGet([DRAFT_KEY, FEATURED_DRAFT_KEY]);
    return storedDrafts.some(([, value]) => value !== null);
  },
  discardCreationDrafts: async () => {
    await writeQueue;
    const storedDrafts = await AsyncStorage.multiGet([DRAFT_KEY, FEATURED_DRAFT_KEY]);
    const mediaByKey = new Map<string, DraftMediaReference>();

    for (const [, value] of storedDrafts) {
      if (value === null) continue;
      let rawDraft: unknown;
      try {
        rawDraft = JSON.parse(value);
      } catch {
        continue;
      }
      const parsedDraft = storedDraftMediaSchema.safeParse(rawDraft);
      if (!parsedDraft.success) continue;

      const photos = (parsedDraft.data.photos ?? []).flatMap((photo) => {
        const parsedPhoto = storedPhotoSchema.safeParse(photo);
        return parsedPhoto.success ? [parsedPhoto.data] : [];
      });
      const parsedVideo = storedVideoSchema.safeParse(parsedDraft.data.video);
      for (const media of [
        ...photos,
        ...(parsedVideo.success && parsedVideo.data ? [parsedVideo.data] : []),
      ]) {
        mediaByKey.set(media.key, media);
      }
    }

    await AsyncStorage.multiRemove([DRAFT_KEY, FEATURED_DRAFT_KEY]);
    const currentMedia = await get().clearDraft();
    for (const media of [...currentMedia.photos, ...(currentMedia.video ? [currentMedia.video] : [])]) {
      mediaByKey.set(media.key, media);
    }
    return [...mediaByKey.values()];
  },
  hydrate: async (shortLink, signal, isFeatured = false) => {
    const requestId = ++hydrateRequestId;
    const isCurrentRequest = () => requestId === hydrateRequestId && !signal?.aborted;
    set({ status: 'loading' });
    try {
      if (shortLink) {
        const ad = await getEditAdDetails(shortLink, signal);
        if (!isCurrentRequest()) return;
        const editState = mapEditMedia(ad);
        set({ ...editState, editShortLink: shortLink, status: 'ready' });
        return;
      }

      const draftKey = isFeatured ? FEATURED_DRAFT_KEY : DRAFT_KEY;
      const value = await AsyncStorage.getItem(draftKey);
      if (!isCurrentRequest()) return;
      if (value === null) {
        set({
          editShortLink: null,
          photos: [],
          video: null,
          isFeatured,
          tags: [],
          category: null,
          details: {
            title: '',
            price: '',
            priceType: null,
            description: '',
            locationId: null,
            locationTitle: null,
            locationSelection: null,
            latitude: null,
            longitude: null,
          },
          activeChat: true,
          showMobile: true,
          status: 'ready',
        });
        return;
      }

      let rawDraft: unknown;
      try {
        rawDraft = JSON.parse(value);
      } catch {
        throw new Error(strings.tabs.draftRestoreError);
      }
      const parsed = storedDraftSchema.safeParse(rawDraft);
      if (!parsed.success) throw new Error(strings.tabs.draftRestoreError);

      const photos = await Promise.all(
        parsed.data.photos.map(async (storedPhoto) => ({
          ...recoverInterruptedUpload(storedPhoto),
          previewUri: storedPhoto.remote
            ? storedPhoto.uri
            : await getMediaPreviewUri(storedPhoto.key, storedPhoto.uri),
        })),
      );
      const video = parsed.data.video
        ? {
            ...recoverInterruptedUpload(parsed.data.video),
            previewUri: parsed.data.video.remote
              ? parsed.data.video.uri
              : await getMediaPreviewUri(parsed.data.video.key, parsed.data.video.uri),
          }
        : null;
      if (!isCurrentRequest()) return;
      const category = parsed.data.category ?? null;
      const tags: AdTag[] = (parsed.data.tags ?? []).filter((tag) => tag !== 'HAS_VIDEO');
      if (video) tags.push('HAS_VIDEO');
      const details = {
        title: parsed.data.details?.title ?? '',
        price: parsed.data.details?.price ?? '',
        priceType: parsed.data.details?.priceType ?? null,
        description: parsed.data.details?.description ?? '',
        locationId: parsed.data.details?.locationId ?? null,
        locationTitle: parsed.data.details?.locationTitle ?? null,
        locationSelection: parsed.data.details?.locationSelection ?? null,
        locationResolved: parsed.data.details?.locationResolved ?? false,
        latitude: parsed.data.details?.latitude ?? null,
        longitude: parsed.data.details?.longitude ?? null,
      };
      const activeChat = parsed.data.activeChat ?? true;
      const showMobile = parsed.data.showMobile ?? true;
      set({
        photos,
        video,
        isFeatured,
        tags,
        category,
        details,
        activeChat,
        showMobile,
        editShortLink: null,
        status: 'ready',
      });
      if (
        photos.some((photo, index) => photo.status !== parsed.data.photos[index]?.status) ||
        video?.status !== parsed.data.video?.status ||
        parsed.data.tags === undefined ||
        parsed.data.activeChat === undefined ||
        parsed.data.showMobile === undefined ||
        parsed.data.details?.locationId === undefined ||
        parsed.data.details?.priceType === undefined ||
        parsed.data.details?.locationTitle === undefined ||
        parsed.data.details?.locationSelection === undefined ||
        parsed.data.details?.locationResolved === undefined ||
        parsed.data.details?.latitude === undefined ||
        parsed.data.details?.longitude === undefined
      ) {
        await persistDraft(
          draftKey,
          photos,
          video,
          tags,
          category,
          details,
          activeChat,
          showMobile,
        );
      }
    } catch (error) {
      if (requestId !== hydrateRequestId) return;
      if (signal?.aborted) {
        set({ status: 'idle' });
        return;
      }
      set({ status: 'error' });
      throw error;
    }
  },
  addPhoto: async (photo) => {
    const { photos, isFeatured } = get();
    if (photos.length >= (isFeatured ? 10 : 5)) {
      throw new Error(strings.tabs.photoLimitFor(isFeatured ? 10 : 5));
    }
    const nextPhotos = [...photos, photo];
    set({ photos: nextPhotos });
    await persistCreationDraft(get());
  },
  updatePhoto: async (key, changes) => {
    const { photos } = get();
    if (!photos.some((photo) => photo.key === key)) return;
    const nextPhotos = photos.map((photo) => (photo.key === key ? { ...photo, ...changes } : photo));
    set({ photos: nextPhotos });
    await persistCreationDraft(get());
  },
  setPrimaryPhoto: async (key) => {
    const { photos } = get();
    const selected = photos.find((photo) => photo.key === key);
    if (!selected) return;
    const nextPhotos = [selected, ...photos.filter((photo) => photo.key !== key)];
    set({ photos: nextPhotos });
    await persistCreationDraft(get());
  },
  removePhoto: async (key) => {
    const { photos } = get();
    const removed = photos.find((photo) => photo.key === key) ?? null;
    if (!removed) return null;
    const nextPhotos = photos.filter((photo) => photo.key !== key);
    set({ photos: nextPhotos });
    await persistCreationDraft(get());
    return removed;
  },
  setVideo: async (video) => {
    const current = get();
    if (video && !current.isFeatured) {
      throw new Error(strings.tabs.featuredAdVideoOnly);
    }
    if (video && current.tags.filter((tag) => tag !== 'HAS_VIDEO').length >= 2) {
      throw new Error(strings.tabs.featuredTagLimit);
    }
    const tags = video
      ? [...current.tags.filter((tag) => tag !== 'HAS_VIDEO'), 'HAS_VIDEO' as const]
      : current.tags.filter((tag) => tag !== 'HAS_VIDEO');
    set({ video, tags });
    await persistCreationDraft(get());
  },
  setTags: async (tags) => {
    const current = get();
    const uniqueTags = [...new Set(tags)];
    const syncedTags = current.video
      ? [...uniqueTags.filter((tag) => tag !== 'HAS_VIDEO'), 'HAS_VIDEO' as const]
      : uniqueTags.filter((tag) => tag !== 'HAS_VIDEO');
    if (syncedTags.length > 2) throw new Error(strings.tabs.featuredTagLimit);
    set({ tags: syncedTags });
    await persistCreationDraft(get());
  },
  setCategory: async (category) => {
    set({ category });
    await persistCreationDraft(get());
  },
  setDetails: async (changes) => {
    const { details } = get();
    const nextDetails = { ...details, ...changes };
    set({ details: nextDetails });
    await persistCreationDraft(get());
  },
  setAdOptions: async (changes) => {
    const { activeChat, showMobile } = get();
    const nextActiveChat = changes.activeChat ?? activeChat;
    const nextShowMobile = changes.showMobile ?? showMobile;
    set({ activeChat: nextActiveChat, showMobile: nextShowMobile });
    await persistCreationDraft(get());
  },
  clearDraft: async () => {
    await writeQueue;
    const { editShortLink, photos, video, isFeatured } = get();
    if (editShortLink === null) {
      await AsyncStorage.removeItem(isFeatured ? FEATURED_DRAFT_KEY : DRAFT_KEY);
    }
    set({
      editShortLink: null,
      photos: [],
      video: null,
      isFeatured: false,
      tags: [],
      category: null,
      details: {
        title: '',
        price: '',
        priceType: null,
        description: '',
        locationId: null,
        locationTitle: null,
        locationSelection: null,
        latitude: null,
        longitude: null,
      },
      activeChat: true,
      showMobile: true,
      status: 'ready',
    });
    return { photos, video };
  },
}));
