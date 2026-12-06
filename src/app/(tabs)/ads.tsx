import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Image,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import * as ImagePicker from 'expo-image-picker';
import { SymbolView } from 'expo-symbols';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AppText as Text } from '@/components/app-text';
import { formatNumber, strings } from '@/constants/strings';
import { Colors, FontFamilies, Spacing } from '@/constants/theme';
import { useAdDraftStore, type DraftPhoto, type DraftVideo } from '@/features/ads/draftStore';
import { AdVideoPreview } from '@/features/ads/AdVideoPreview';
import {
  createMediaKey,
  deleteStoredMedia,
  savePickedMedia,
} from '@/features/ads/mediaStorage';
import { uploadAdImage, uploadAdVideo } from '@/features/ads/uploadApi';
import { CategoryPickerModal } from '@/features/ads/CategoryPickerModal';
import type { Category } from '@/features/ads/categoryApi';
import { getAuthErrorMessage } from '@/features/auth/api';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useAuthStore } from '@/store/authStore';

export default function AdsScreen({ forceFeatured = false }: { forceFeatured?: boolean }) {
  const { shortLink: rawShortLink } = useLocalSearchParams<{
    shortLink?: string | string[];
  }>();
  const shortLink = Array.isArray(rawShortLink) ? rawShortLink[0] : rawShortLink;
  const requestedFeatured = !shortLink && forceFeatured;
  const authStatus = useAuthStore((state) => state.status);
  const draftStatus = useAdDraftStore((state) => state.status);
  const photos = useAdDraftStore((state) => state.photos);
  const video = useAdDraftStore((state) => state.video);
  const isFeatured = useAdDraftStore((state) => state.isFeatured);
  const category = useAdDraftStore((state) => state.category);
  const details = useAdDraftStore((state) => state.details);
  const hydrate = useAdDraftStore((state) => state.hydrate);
  const addPhoto = useAdDraftStore((state) => state.addPhoto);
  const updatePhoto = useAdDraftStore((state) => state.updatePhoto);
  const setPrimaryPhoto = useAdDraftStore((state) => state.setPrimaryPhoto);
  const removePhotoFromDraft = useAdDraftStore((state) => state.removePhoto);
  const setVideo = useAdDraftStore((state) => state.setVideo);
  const clearDraft = useAdDraftStore((state) => state.clearDraft);
  const setCategory = useAdDraftStore((state) => state.setCategory);
  const setDetails = useAdDraftStore((state) => state.setDetails);
  const [errorMessage, setErrorMessage] = useState('');
  const [isPicking, setIsPicking] = useState(false);
  const [selectedPhoto, setSelectedPhoto] = useState<DraftPhoto | null>(null);
  const [selectedPhotoWasEdited, setSelectedPhotoWasEdited] = useState(false);
  const [isSendingSelectedPhoto, setIsSendingSelectedPhoto] = useState(false);
  const [photoPreviewError, setPhotoPreviewError] = useState('');
  const [selectedVideo, setSelectedVideo] = useState<DraftVideo | null>(null);
  const [isSendingSelectedVideo, setIsSendingSelectedVideo] = useState(false);
  const [videoPreviewError, setVideoPreviewError] = useState('');
  const [isCategoryPickerVisible, setIsCategoryPickerVisible] = useState(false);
  const [didAttemptContinue, setDidAttemptContinue] = useState(false);
  const uploadControllers = useRef(new Map<string, AbortController>());
  const pickerLock = useRef(false);
  const photoUploadLock = useRef(false);
  const scheme = useColorScheme();
  const colors = Colors[scheme === 'dark' ? 'dark' : 'light'];

  useEffect(() => {
    if (authStatus === 'unauthenticated') {
      router.replace({ pathname: '/(auth)/login', params: { returnTo: 'ads' } });
    }
  }, [authStatus]);

  useFocusEffect(
    useCallback(() => {
      if (authStatus !== 'authenticated') return;

      let isFocused = true;
      let controller: AbortController | null = null;
      const checkHydration = () => {
        const draft = useAdDraftStore.getState();
        const needsHydration =
          draft.status === 'idle' ||
          (draft.status === 'ready' &&
            (shortLink
              ? draft.editShortLink !== shortLink
              : draft.editShortLink !== null || draft.isFeatured !== requestedFeatured));
        if (!needsHydration || controller) return;

        const requestController = new AbortController();
        controller = requestController;
        void hydrate(shortLink, requestController.signal, requestedFeatured)
          .catch((error: unknown) => {
            if (isFocused && !requestController.signal.aborted) {
              setErrorMessage(getAuthErrorMessage(error, strings.tabs.draftRestoreError));
            }
          })
          .finally(() => {
            if (controller === requestController) controller = null;
            checkHydration();
          });
      };
      const unsubscribe = useAdDraftStore.subscribe(checkHydration);
      checkHydration();
      return () => {
        isFocused = false;
        unsubscribe();
        controller?.abort();
      };
    }, [authStatus, hydrate, requestedFeatured, shortLink]),
  );

  const setUploadError = useCallback((error: unknown) => {
    setErrorMessage(getAuthErrorMessage(error, strings.tabs.mediaUploadFailed));
  }, []);

  const startPhotoUpload = useCallback(
    async (photo: DraftPhoto) => {
      if (
        uploadControllers.current.has(photo.key) ||
        !useAdDraftStore.getState().photos.some((item) => item.key === photo.key)
      ) {
        return false;
      }
      const controller = new AbortController();
      uploadControllers.current.set(photo.key, controller);
      try {
        let result: { id: number };
        try {
          result = await uploadAdImage(
            photo.key,
            photo.uri,
            photo.fileName,
            controller.signal,
          );
        } catch (error) {
          if (controller.signal.aborted) return false;
          try {
            await updatePhoto(photo.key, { status: 'failed' });
          } catch (storageError) {
            setUploadError(storageError);
          }
          setUploadError(error);
          return false;
        }
        if (controller.signal.aborted) return false;
        try {
          await updatePhoto(photo.key, { id: result.id, status: 'uploaded' });
        } catch (error) {
          setUploadError(error);
          return false;
        }
        return true;
      } finally {
        if (uploadControllers.current.get(photo.key) === controller) {
          uploadControllers.current.delete(photo.key);
        }
      }
    },
    [setUploadError, updatePhoto],
  );

  const startVideoUpload = useCallback(
    async (draftVideo: DraftVideo) => {
      if (
        uploadControllers.current.has(draftVideo.key) ||
        useAdDraftStore.getState().video?.key !== draftVideo.key
      ) {
        return false;
      }
      const controller = new AbortController();
      uploadControllers.current.set(draftVideo.key, controller);
      try {
        let result: { storedName: string };
        try {
          result = await uploadAdVideo(
            draftVideo.key,
            draftVideo.uri,
            draftVideo.fileName,
            controller.signal,
          );
        } catch (error) {
          if (controller.signal.aborted) return false;
          const currentVideo = useAdDraftStore.getState().video;
          if (currentVideo?.key === draftVideo.key) {
            try {
              await setVideo({ ...draftVideo, status: 'failed' });
            } catch (storageError) {
              setUploadError(storageError);
            }
          }
          setUploadError(error);
          return false;
        }
        if (controller.signal.aborted) return false;
        const currentVideo = useAdDraftStore.getState().video;
        if (currentVideo?.key === draftVideo.key) {
          try {
            await setVideo({
              ...draftVideo,
              storedName: result.storedName,
              status: 'uploaded',
            });
          } catch (error) {
            setUploadError(error);
            return false;
          }
          return true;
        }
        return false;
      } finally {
        if (uploadControllers.current.get(draftVideo.key) === controller) {
          uploadControllers.current.delete(draftVideo.key);
        }
      }
    },
    [setUploadError, setVideo],
  );

  const requestMediaPermission = async (): Promise<boolean> => {
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (permission.granted) return true;
    setErrorMessage(strings.tabs.mediaPermissionDenied);
    return false;
  };

  const continueToDetails = () => {
    setDidAttemptContinue(true);
    if (!category || !isDescriptionValid || hasPendingUpload || isPicking) return;
    router.push(
      shortLink
        ? { pathname: '/ad-stage-two', params: { shortLink, featured: isFeatured ? 'true' : 'false' } }
        : {
            pathname: '/ad-stage-two',
            params: { shortLink: '', featured: isFeatured ? 'true' : 'false' },
          },
    );
  };

  const handleAddPhoto = async (replaceSelectedPhoto = false) => {
    if (pickerLock.current) return;
    if (replaceSelectedPhoto && !selectedPhoto) return;
    const photoLimit = useAdDraftStore.getState().isFeatured ? 10 : 5;
    if (useAdDraftStore.getState().photos.length >= photoLimit) {
      setErrorMessage(strings.tabs.photoLimitFor(photoLimit));
      return;
    }

    const previousPhoto = replaceSelectedPhoto ? selectedPhoto : null;
    pickerLock.current = true;
    setIsPicking(true);
    setErrorMessage('');
    try {
      if (!(await requestMediaPermission())) return;
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: false,
        quality: 1,
      });
      if (result.canceled) return;

      const asset = result.assets[0];
      if (!asset) throw new Error(strings.auth.invalidResponse);
      const stored = await savePickedMedia(asset, createMediaKey());
      setPhotoPreviewError('');
      setSelectedPhoto({ ...stored, status: 'pending' });
      setSelectedPhotoWasEdited(false);
      if (
        previousPhoto &&
        !useAdDraftStore.getState().photos.some((photo) => photo.key === previousPhoto.key)
      ) {
        await deleteStoredMedia(previousPhoto.key, previousPhoto.uri);
      }
    } catch (error) {
      setUploadError(error);
    } finally {
      pickerLock.current = false;
      setIsPicking(false);
    }
  };

  const handleEditSelectedPhoto = async () => {
    if (!selectedPhoto || pickerLock.current || Platform.OS === 'web') return;
    pickerLock.current = true;
    setIsPicking(true);
    setPhotoPreviewError('');
    try {
      const { default: ExpoImageCropTool } = await import('@bsky.app/expo-image-crop-tool');
      const result = await ExpoImageCropTool.openCropperAsync({
        imageUri: selectedPhoto.uri,
        format: 'jpeg',
        compressImageQuality: 0.9,
        cancelButtonText: strings.tabs.cropCancel,
        doneButtonText: strings.tabs.cropDone,
      });
      const editedPhoto = await savePickedMedia(
        {
          uri: result.path,
          width: result.width,
          height: result.height,
          fileName: `${selectedPhoto.key}.jpg`,
          mimeType: result.mimeType,
        },
        createMediaKey(),
      );
      const previousPhoto = selectedPhoto;
      setSelectedPhoto({ ...editedPhoto, status: 'pending' });
      setSelectedPhotoWasEdited(true);
      if (!useAdDraftStore.getState().photos.some((photo) => photo.key === previousPhoto.key)) {
        await deleteStoredMedia(previousPhoto.key, previousPhoto.uri);
      }
    } catch (error) {
      if (!(error instanceof Error && error.message === 'Crop cancelled')) {
        setPhotoPreviewError(getAuthErrorMessage(error, strings.tabs.mediaUploadFailed));
      }
    } finally {
      pickerLock.current = false;
      setIsPicking(false);
    }
  };

  const handleClosePhotoPreview = async () => {
    if (!selectedPhoto || isSendingSelectedPhoto || isPicking) return;
    const photo = selectedPhoto;
    setSelectedPhoto(null);
    setSelectedPhotoWasEdited(false);
    setPhotoPreviewError('');
    if (!useAdDraftStore.getState().photos.some((item) => item.key === photo.key)) {
      try {
        await deleteStoredMedia(photo.key, photo.uri);
      } catch (error) {
        setUploadError(error);
      }
    }
  };

  const handleSendSelectedPhoto = async () => {
    if (!selectedPhoto || isSendingSelectedPhoto || isPicking) return;
    setIsSendingSelectedPhoto(true);
    setPhotoPreviewError('');
    const photoToUpload = selectedPhoto;
    try {
      const existingPhoto = useAdDraftStore
        .getState()
        .photos.find((photo) => photo.key === photoToUpload.key);
      if (existingPhoto) {
        await updatePhoto(photoToUpload.key, { status: 'uploading' });
      } else {
        await addPhoto({ ...photoToUpload, status: 'uploading' });
      }
      setSelectedPhoto(null);
      setSelectedPhotoWasEdited(false);
      void startPhotoUpload({
        ...photoToUpload,
        status: 'uploading',
      }).catch(setUploadError);
    } catch (error) {
      setPhotoPreviewError(getAuthErrorMessage(error, strings.tabs.mediaUploadFailed));
    } finally {
      setIsSendingSelectedPhoto(false);
    }
  };

  const handleChooseVideo = async () => {
    if (pickerLock.current) return;
    pickerLock.current = true;
    setIsPicking(true);
    setErrorMessage('');
    try {
      if (!(await requestMediaPermission())) return;
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['videos'],
        allowsEditing: false,
      });
      if (result.canceled) return;

      const asset = result.assets[0];
      if (!asset) throw new Error(strings.auth.invalidResponse);
      const stored = await savePickedMedia(asset, createMediaKey());
      setVideoPreviewError('');
      setSelectedVideo({ ...stored, status: 'pending' });
    } catch (error) {
      setUploadError(error);
    } finally {
      pickerLock.current = false;
      setIsPicking(false);
    }
  };

  const handleCloseVideoPreview = async () => {
    if (!selectedVideo || isSendingSelectedVideo || isPicking) return;
    const pendingVideo = selectedVideo;
    setSelectedVideo(null);
    setVideoPreviewError('');
    if (useAdDraftStore.getState().video?.key !== pendingVideo.key) {
      try {
        await deleteStoredMedia(pendingVideo.key, pendingVideo.uri);
      } catch (error) {
        setUploadError(error);
      }
    }
  };

  const handleSendSelectedVideo = async () => {
    if (!selectedVideo || isSendingSelectedVideo || isPicking) return;
    setIsSendingSelectedVideo(true);
    setVideoPreviewError('');
    const videoToUpload = selectedVideo;
    const previousVideo = useAdDraftStore.getState().video;
    try {
      if (previousVideo?.key !== videoToUpload.key) {
        if (previousVideo) uploadControllers.current.get(previousVideo.key)?.abort();
      }
      await setVideo({ ...videoToUpload, status: 'uploading' });
      setSelectedVideo(null);
      setVideoPreviewError('');
      void startVideoUpload({
        ...videoToUpload,
        status: 'uploading',
      })
        .then(async (didUpload) => {
          if (
            didUpload &&
            previousVideo &&
            !previousVideo.remote &&
            previousVideo.key !== videoToUpload.key
          ) {
            await deleteStoredMedia(previousVideo.key, previousVideo.uri).catch(setUploadError);
          }
        })
        .catch(setUploadError);
    } catch (error) {
      setVideoPreviewError(getAuthErrorMessage(error, strings.tabs.mediaUploadFailed));
    } finally {
      setIsSendingSelectedVideo(false);
    }
  };

  const handleRemovePhoto = async (photo: DraftPhoto) => {
    uploadControllers.current.get(photo.key)?.abort();
    setErrorMessage('');
    try {
      const removed = await removePhotoFromDraft(photo.key);
      if (removed && !removed.remote) await deleteStoredMedia(removed.key, removed.uri);
    } catch (error) {
      setUploadError(error);
    }
  };

  const handleRemoveVideo = async () => {
    if (!video) return;
    uploadControllers.current.get(video.key)?.abort();
    setErrorMessage('');
    try {
      await setVideo(null);
      if (!video.remote) await deleteStoredMedia(video.key, video.uri);
    } catch (error) {
      setUploadError(error);
    }
  };

  const handleCancel = async () => {
    uploadControllers.current.forEach((controller) => controller.abort());
    uploadControllers.current.clear();
    setErrorMessage('');
    if (selectedPhoto && !isSendingSelectedPhoto) {
      await handleClosePhotoPreview();
    }
    if (selectedVideo && !isSendingSelectedVideo) {
      await handleCloseVideoPreview();
    }
    try {
      const draft = await clearDraft();
      const cleanupResults = await Promise.allSettled([
        ...draft.photos
          .filter((photo) => !photo.remote)
          .map((photo) => deleteStoredMedia(photo.key, photo.uri)),
        ...(draft.video && !draft.video.remote
          ? [deleteStoredMedia(draft.video.key, draft.video.uri)]
          : []),
      ]);
      if (cleanupResults.some((result) => result.status === 'rejected')) {
        Alert.alert(strings.tabs.mediaCleanupError);
      }
      router.replace(
        shortLink
          ? { pathname: '/my-ads/[shortLink]', params: { shortLink } }
          : '/(tabs)',
      );
    } catch (error) {
      setUploadError(error);
    }
  };

  const handleRetryPhoto = (photo: DraftPhoto) => {
    setErrorMessage('');
    void updatePhoto(photo.key, { status: 'uploading' })
      .then(() => startPhotoUpload({ ...photo, status: 'uploading' }))
      .catch(setUploadError);
  };

  const handleUploadPendingPhotos = () => {
    if (photoUploadLock.current || isPicking) return;
    const pendingPhotos = useAdDraftStore
      .getState()
      .photos.filter((photo) => photo.status === 'pending');
    if (!pendingPhotos.length) return;

    photoUploadLock.current = true;
    setErrorMessage('');
    void Promise.all(
      pendingPhotos.map(async (photo) => {
        try {
          await updatePhoto(photo.key, { status: 'uploading' });
          void startPhotoUpload({ ...photo, status: 'uploading' });
        } catch (error) {
          try {
            await updatePhoto(photo.key, { status: 'pending' });
          } catch (storageError) {
            setUploadError(storageError);
          }
          setUploadError(error);
        }
      }),
    ).finally(() => {
      photoUploadLock.current = false;
    });
  };

  const handleRetryVideo = () => {
    if (!video) return;
    setErrorMessage('');
    const retryVideo: DraftVideo = { ...video, status: 'uploading' };
    void setVideo(retryVideo)
      .then(() => startVideoUpload(retryVideo))
      .catch(setUploadError);
  };

  const handleSelectCategory = (selectedCategory: Category) => {
    setErrorMessage('');
    void setCategory({
      categoryId: selectedCategory.id,
      title: selectedCategory.title,
    }).catch(
      (error: unknown) =>
        setErrorMessage(getAuthErrorMessage(error, strings.tabs.categorySaveError)),
    );
  };

  const hasPendingUpload =
    photos.some((photo) => photo.status === 'pending' || photo.status === 'uploading') ||
    video?.status === 'uploading';
  const isUploadingPhotos = photos.some((photo) => photo.status === 'uploading');
  const pendingPhotos = photos.filter((photo) => photo.status === 'pending');
  const descriptionLength = details.description.trim().length;
  const isDescriptionValid = descriptionLength >= 10 && descriptionLength <= 1000;

  const updateDescription = (description: string) => {
    setErrorMessage('');
    void setDetails({ description }).catch((error: unknown) =>
      setErrorMessage(getAuthErrorMessage(error, strings.tabs.adDetailsSaveError)),
    );
  };

  if (authStatus !== 'authenticated') return null;

  if (draftStatus === 'idle' || draftStatus === 'loading') {
    return (
      <SafeAreaView style={[styles.centered, { backgroundColor: colors.background }]}>
        <ActivityIndicator color={colors.textSecondary} />
        <Text style={{ color: colors.textSecondary }}>{strings.tabs.loadingDraft}</Text>
      </SafeAreaView>
    );
  }

  if (draftStatus === 'error') {
    return (
      <SafeAreaView style={[styles.centered, { backgroundColor: colors.background }]}>
        <Text style={[styles.error, { color: colors.error }]}>{errorMessage}</Text>
        <Pressable
          accessibilityRole="button"
          onPress={() => {
            setErrorMessage('');
            void hydrate(shortLink, undefined, requestedFeatured).catch((error: unknown) =>
              setErrorMessage(getAuthErrorMessage(error, strings.tabs.draftRestoreError)),
            );
          }}
          style={[styles.smallButton, { backgroundColor: colors.primary }]}>
          <Text style={{ color: colors.onPrimary }}>{strings.common.retry}</Text>
        </Pressable>
        <Pressable accessibilityRole="button" onPress={() => void handleCancel()}>
          <Text style={{ color: colors.textSecondary }}>{strings.tabs.cancelAd}</Text>
        </Pressable>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={styles.keyboardAvoidingView}>
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
        style={styles.scrollView}>
        <View style={styles.titleRow}>
          <Text style={[styles.title, { color: colors.text }]}>
            {shortLink
              ? strings.tabs.editAdDetailsTitle
              : isFeatured
                ? strings.tabs.featuredCreateAdTitle
                : strings.tabs.createAdTitle}
          </Text>
          <Pressable
            accessibilityRole="button"
            onPress={() => void handleCancel()}
            style={({ pressed }) => [
              styles.headerCancelButton,
              { borderColor: colors.backgroundSelected },
              pressed ? styles.pressed : null,
            ]}>
            <Text style={[styles.headerCancelText, { color: colors.text }]}>
              {shortLink ? strings.tabs.editAdCancel : strings.tabs.cancelAdCreation}
            </Text>
          </Pressable>
        </View>


        <View style={styles.section}>
          <Text style={[styles.sectionTitle, styles.categoryTitle, { color: colors.text }]}>
            {strings.tabs.selectCategory}
          </Text>
          <Pressable
            accessibilityLabel={category?.title ?? strings.tabs.selectCategory}
            accessibilityRole="button"
            onPress={() => setIsCategoryPickerVisible(true)}
            style={[
              styles.categoryInput,
              { backgroundColor: colors.backgroundElement, borderColor: colors.backgroundSelected },
            ]}>
            <Text
              style={[
                styles.categoryInputText,
                { color: category ? colors.text : colors.textSecondary },
              ]}>
              {category?.title ?? strings.tabs.selectCategory}
            </Text>
            <SymbolView
              name={{ ios: 'chevron.down', android: 'arrow_drop_down', web: 'arrow_drop_down' }}
              size={20}
              tintColor={colors.textSecondary}
            />
          </Pressable>
          {didAttemptContinue && !category ? (
            <Text style={[styles.fieldError, { color: colors.error }]}>
              {strings.tabs.categoryRequired}
            </Text>
          ) : null}
        </View>
        <Text style={[styles.helper, { color: colors.textSecondary }]}>
          {strings.tabs.adMediaOptional(isFeatured)}
        </Text>

        <View style={styles.section}>
          <View style={[styles.sectionHeader, styles.photoSectionHeader]}>
            <Text style={[styles.sectionTitle, { color: colors.text }]}>
              {strings.tabs.photosTitle}
            </Text>
            <Text style={[styles.counter, { color: colors.textSecondary }]}>
              {formatNumber(photos.length)}/{formatNumber(isFeatured ? 10 : 5)}
            </Text>
          </View>
          <Text style={[styles.helper, { color: colors.textSecondary }]}>
            {strings.tabs.photosDescription(isFeatured ? 10 : 5)}
          </Text>

          <View style={styles.photoList}>
            {photos.map((photo, index) => (
              <View key={photo.key} style={styles.photoItem}>
                <Pressable
                  accessibilityLabel={
                    index === 0 ? strings.tabs.mainPhoto : strings.tabs.selectMainPhoto
                  }
                  accessibilityRole="button"
                  onPress={() => {
                    void setPrimaryPhoto(photo.key).catch(setUploadError);
                  }}
                  style={[
                    styles.photoButton,
                    index === 0 ? { borderColor: colors.primary, borderWidth: 2 } : null,
                  ]}>
                  <Image
                    source={{ uri: photo.previewUri }}
                    style={[
                      styles.thumbnail,
                      { opacity: photo.status === 'uploaded' ? 1 : 0.45 },
                    ]}
                  />
                  {photo.status !== 'uploaded' ? (
                    <View style={styles.uploadOverlay}>
                      {photo.status === 'uploading' ? (
                        <ActivityIndicator size="small" color={colors.onPrimary} />
                      ) : photo.status === 'pending' ? (
                        <SymbolView
                          name={{ ios: 'arrow.up.circle', android: 'upload', web: 'upload' }}
                          size={20}
                          tintColor={colors.onPrimary}
                        />
                      ) : (
                        <Text style={[styles.failedMark, { color: colors.onPrimary }]}>!</Text>
                      )}
                    </View>
                  ) : null}
                </Pressable>
                <Pressable
                  accessibilityLabel={strings.tabs.removeMedia}
                  accessibilityRole="button"
                  hitSlop={6}
                  onPress={() => void handleRemovePhoto(photo)}
                  style={[styles.removeButton, { backgroundColor: colors.surfaceMuted }]}>
                  <SymbolView
                    name={{ ios: 'xmark', android: 'close', web: 'close' }}
                    size={14}
                    tintColor={colors.error}
                  />
                </Pressable>
                {index === 0 ? (
                  <Text numberOfLines={1} style={[styles.primaryLabel, { color: colors.text }]}>
                    {strings.tabs.mainPhoto}
                  </Text>
                ) : null}
                {photo.status === 'pending' ? (
                  <Text style={[styles.retryLabel, { color: colors.textSecondary }]}>
                    {strings.tabs.photoAwaitingUpload}
                  </Text>
                ) : photo.status === 'failed' ? (
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => handleRetryPhoto(photo)}>
                    <Text style={[styles.retryLabel, { color: colors.textSecondary }]}>
                      {strings.tabs.retryUpload}
                    </Text>
                  </Pressable>
                ) : null}
              </View>
            ))}

            {photos.length < (isFeatured ? 10 : 5) ? (
              <Pressable
                accessibilityLabel={strings.tabs.addPhoto}
                accessibilityRole="button"
                disabled={isPicking}
                onPress={() => void handleAddPhoto()}
                style={[
                  styles.mediaPickerButton,
                  { borderColor: colors.textSecondary },
                  isPicking ? styles.disabled : null,
                ]}>
                {isPicking ? (
                  <ActivityIndicator size="small" color={colors.textSecondary} />
                ) : (
                  <SymbolView
                    name={{ ios: 'photo', android: 'image', web: 'image' }}
                    size={28}
                    tintColor={colors.textSecondary}
                  />
                )}
              </Pressable>
            ) : null}
          </View>
          {pendingPhotos.length ? (
            <Text style={[styles.helper, { color: colors.textSecondary }]}>
              {strings.tabs.photosPendingUpload}
            </Text>
          ) : null}
        </View>

        {isFeatured ? <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: colors.text }]}>
            {strings.tabs.videoTitle}
          </Text>
          {!video ? (
            <Text style={[styles.helper, { color: colors.textSecondary }]}>
              {strings.tabs.noVideoSelected}
            </Text>
          ) : null}
          <View style={styles.videoPickerRow}>
            <Pressable
              accessibilityLabel={video ? strings.tabs.replaceVideo : strings.tabs.chooseVideo}
              accessibilityRole="button"
              disabled={isPicking}
              onPress={() => void handleChooseVideo()}
              style={[
                styles.mediaPickerButton,
                { borderColor: colors.textSecondary },
                isPicking ? styles.disabled : null,
              ]}>
              {isPicking ? (
                <ActivityIndicator size="small" color={colors.textSecondary} />
              ) : (
                <SymbolView
                  name={{ ios: 'video', android: 'videocam', web: 'videocam' }}
                  size={28}
                  tintColor={colors.textSecondary}
                />
              )}
            </Pressable>
          </View>
          {video ? (
            <>
              <AdVideoPreview uri={video.previewUri} />
              <View style={[styles.videoCard, { backgroundColor: colors.backgroundElement }]}>
                <View style={styles.videoInfo}>
                  <Text numberOfLines={1} style={[styles.videoName, { color: colors.text }]}>
                    {video.fileName}
                  </Text>
                  {video.status === 'uploading' ? (
                    <View style={styles.uploadingRow}>
                      <ActivityIndicator size="small" color={colors.textSecondary} />
                      <Text style={[styles.videoStatus, { color: colors.textSecondary }]}>
                        {strings.tabs.uploadingMedia}
                      </Text>
                    </View>
                  ) : video.status === 'failed' ? (
                    <Pressable accessibilityRole="button" onPress={handleRetryVideo}>
                      <Text style={[styles.retryLabel, { color: colors.textSecondary }]}>
                        {strings.tabs.retryUpload}
                      </Text>
                    </Pressable>
                  ) : null}
                </View>
                <Pressable
                  accessibilityLabel={strings.tabs.removeMedia}
                  accessibilityRole="button"
                  hitSlop={8}
                  onPress={() => void handleRemoveVideo()}>
                  <Text style={[styles.removeVideoText, { color: colors.textSecondary }]}>×</Text>
                </Pressable>
              </View>
            </>
          ) : null}
        </View> : null}
        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: colors.text }]}>
            {strings.tabs.adDescriptionLabel}
          </Text>
          <TextInput
            accessibilityLabel={strings.tabs.adDescriptionLabel}
            autoCapitalize="sentences"
            maxLength={1000}
            multiline
            onChangeText={updateDescription}
            placeholder={strings.tabs.adDescriptionPlaceholder}
            placeholderTextColor={colors.textSecondary}
            style={[
              styles.descriptionInput,
              { backgroundColor: colors.backgroundElement, color: colors.text },
            ]}
            textAlign="right"
            textAlignVertical="top"
            value={details.description}
          />
          <Text
            style={[
              styles.helper,
              {
                color:
                  didAttemptContinue && !isDescriptionValid
                    ? colors.error
                    : colors.textSecondary,
              },
            ]}>
            {strings.tabs.adDescriptionLengthHint}
          </Text>
        </View>
      </ScrollView>

      <Modal
        animationType="fade"
        onRequestClose={() =>
          selectedPhoto
            ? void handleClosePhotoPreview()
            : void handleCloseVideoPreview()
        }
        statusBarTranslucent
        visible={selectedPhoto !== null || selectedVideo !== null}>
        <SafeAreaView style={[styles.photoPreviewModal, { backgroundColor: colors.background }]}>
          <View style={styles.photoPreviewHeader}>
            <Text style={[styles.photoPreviewTitle, { color: colors.text }]}>
              {selectedVideo ? strings.tabs.videoPreviewTitle : strings.tabs.photoPreviewTitle}
            </Text>
            <Pressable
              accessibilityLabel={
                selectedVideo ? strings.tabs.closeVideoPreview : strings.tabs.closePhotoPreview
              }
              accessibilityRole="button"
              disabled={isSendingSelectedPhoto || isSendingSelectedVideo || isPicking}
              hitSlop={10}
              onPress={() =>
                selectedPhoto
                  ? void handleClosePhotoPreview()
                  : void handleCloseVideoPreview()
              }
              style={styles.photoPreviewClose}>
              <SymbolView
                name={{ ios: 'xmark', android: 'close', web: 'close' }}
                size={22}
                tintColor={colors.text}
              />
            </Pressable>
          </View>
          {selectedPhoto ? (
            <Image
              resizeMode="contain"
              source={{ uri: selectedPhoto.previewUri }}
              style={styles.photoPreviewImage}
            />
          ) : selectedVideo ? (
            <View style={styles.videoPreviewFrame}>
              <AdVideoPreview height={300} uri={selectedVideo.previewUri} />
            </View>
          ) : null}
          {photoPreviewError || videoPreviewError ? (
            <Text
              accessibilityRole="alert"
              style={[styles.photoPreviewError, { color: colors.error }]}>
              {photoPreviewError || videoPreviewError}
            </Text>
          ) : null}
          <View style={styles.photoPreviewActions}>
            {selectedPhoto && Platform.OS !== 'web' ? (
              <Pressable
                accessibilityRole="button"
                disabled={isPicking || isSendingSelectedPhoto || isSendingSelectedVideo}
                onPress={() =>
                  selectedPhotoWasEdited
                    ? void handleAddPhoto(true)
                    : void handleEditSelectedPhoto()
                }
                style={({ pressed }) => [
                  styles.photoPreviewButton,
                  { backgroundColor: colors.backgroundElement },
                  isPicking || isSendingSelectedPhoto || isSendingSelectedVideo
                    ? styles.disabled
                    : null,
                  pressed ? styles.pressed : null,
                ]}>
                {isPicking ? <ActivityIndicator size="small" color={colors.text} /> : null}
                <Text style={[styles.photoPreviewButtonText, { color: colors.text }]}>
                  {selectedPhotoWasEdited ? strings.tabs.reselectPhoto : strings.tabs.editPhoto}
                </Text>
              </Pressable>
            ) : null}
            <Pressable
              accessibilityRole="button"
              disabled={isSendingSelectedPhoto || isSendingSelectedVideo || isPicking}
              onPress={() =>
                selectedPhoto
                  ? void handleSendSelectedPhoto()
                  : void handleSendSelectedVideo()
              }
              style={({ pressed }) => [
                styles.photoPreviewButton,
                { backgroundColor: colors.primary },
                isSendingSelectedPhoto || isSendingSelectedVideo || isPicking
                  ? styles.disabled
                  : null,
                pressed ? styles.pressed : null,
              ]}>
              {isSendingSelectedPhoto || isSendingSelectedVideo ? (
                <ActivityIndicator size="small" color={colors.onPrimary} />
              ) : null}
              <Text style={[styles.photoPreviewButtonText, { color: colors.onPrimary }]}>
                {selectedPhoto ? strings.tabs.sendPhoto : strings.tabs.sendVideo}
              </Text>
            </Pressable>
          </View>
        </SafeAreaView>
      </Modal>

      {errorMessage ? (
        <Text accessibilityRole="alert" style={[styles.error, { color: colors.error }]}>
          {errorMessage}
        </Text>
      ) : null}

      {pendingPhotos.length || isUploadingPhotos ? (
        <View style={[styles.photoUploadFooter, { backgroundColor: colors.background }]}>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ disabled: isPicking || isUploadingPhotos }}
            disabled={isPicking || isUploadingPhotos}
            onPress={handleUploadPendingPhotos}
            style={[
              styles.photoUploadButton,
              { backgroundColor: colors.primary },
              isPicking || isUploadingPhotos ? styles.disabled : null,
            ]}>
            {isUploadingPhotos ? (
              <ActivityIndicator size="small" color={colors.onPrimary} />
            ) : null}
            <Text style={[styles.continueText, { color: colors.onPrimary }]}>
              {isUploadingPhotos
                ? strings.tabs.uploadingMedia
                : strings.tabs.uploadSelectedPhotos}
            </Text>
          </Pressable>
        </View>
      ) : null}

      <View style={[styles.footer, { backgroundColor: colors.background }]}>
        <Pressable
          accessibilityRole="button"
          disabled={isPicking}
          onPress={() =>
            router.replace(
              shortLink
                ? { pathname: '/my-ads/[shortLink]', params: { shortLink } }
                : '/(tabs)',
            )
          }
          style={({ pressed }) => [
            styles.footerButton,
            styles.cancelButton,
            { borderColor: colors.backgroundSelected },
            pressed && !isPicking ? styles.pressed : null,
            isPicking ? styles.disabled : null,
          ]}>
          <Text style={[styles.cancelText, { color: colors.text }]}>{strings.tabs.backAd}</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{
            disabled: hasPendingUpload || isPicking,
          }}
          disabled={hasPendingUpload || isPicking}
          onPress={continueToDetails}
          style={({ pressed }) => [
            styles.footerButton,
            { backgroundColor: colors.primary },
            pressed && !hasPendingUpload && !isPicking
              ? styles.pressed
              : null,
            hasPendingUpload || isPicking
              ? styles.disabled
              : null,
          ]}>
          <Text style={[styles.continueText, { color: colors.onPrimary }]}>
            {strings.tabs.continueAd}
          </Text>
        </Pressable>
      </View>
      <CategoryPickerModal
        onClose={() => setIsCategoryPickerVisible(false)}
        onSelect={handleSelectCategory}
        visible={isCategoryPickerVisible}
      />
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  keyboardAvoidingView: { flex: 1 },
  scrollView: { flex: 1 },
  centered: {
    alignItems: 'center',
    flex: 1,
    gap: Spacing.three,
    justifyContent: 'center',
    padding: Spacing.four,
  },
  scrollContent: { gap: Spacing.four, padding: Spacing.four, paddingBottom: Spacing.three },
  titleRow: {
    alignItems: 'center',
    flexDirection: 'row-reverse',
    justifyContent: 'space-between',
  },
  title: { fontSize: 16, fontWeight: '700', textAlign: 'right' },
  headerCancelButton: {
    alignItems: 'center',
    borderRadius: 8,
    borderWidth: 1,
    justifyContent: 'center',
    minHeight: 36,
    paddingHorizontal: Spacing.three,
  },
  headerCancelText: { fontSize: 13, fontWeight: '500' },
  // description: { fontSize: 12, lineHeight: 25, textAlign: 'right' },
  section: { gap: Spacing.two },
  categoryTitle: { fontSize: 14, fontWeight: '500', textAlign: 'right' },
  categoryInput: {
    alignItems: 'center',
    borderRadius: 10,
    borderWidth: 1,
    flexDirection: 'row',
    justifyContent: 'space-between',
    minHeight: 48,
    paddingHorizontal: Spacing.three,
  },
  categoryInputText: { flex: 1, fontSize: 14, textAlign: 'right' },
  sectionHeader: { alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between' },
  photoSectionHeader: { flexDirection: 'row-reverse' },
  sectionTitle: { fontSize: 14, fontWeight: '500', textAlign: 'right' },
  counter: { fontSize: 14 },
  helper: { fontSize: 12, lineHeight: 22, textAlign: 'right' },
  fieldError: { fontSize: 12, lineHeight: 20, textAlign: 'right' },
  descriptionInput: {
    borderRadius: 10,
    fontFamily: FontFamilies.regular,
    fontSize: 14,
    minHeight: 180,
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.three,
    textAlign: 'right',
    writingDirection: 'rtl',
  },
  photoList: { alignItems: 'flex-start', flexDirection: 'row-reverse', flexWrap: 'wrap', gap: 12 },
  photoItem: { alignItems: 'center', gap: 3, minHeight: 104, position: 'relative', width: 92 },
  photoButton: {
    borderRadius: 4,
    height: 80,
    overflow: 'hidden',
    width: 80,
  },
  thumbnail: { height: 80, width: 80 },
  uploadOverlay: {
    alignItems: 'center',
    backgroundColor: Colors.light.overlay,
    bottom: 0,
    justifyContent: 'center',
    left: 0,
    position: 'absolute',
    right: 0,
    top: 0,
    opacity: 0.28,
  },
  failedMark: { fontSize: 20, fontWeight: '700' },
  removeButton: {
    alignItems: 'center',
    borderRadius: 12,
    height: 24,
    justifyContent: 'center',
    position: 'absolute',
    right: 4,
    top: -8,
    width: 24,
  },
  primaryLabel: { fontSize: 9, maxWidth: 92, textAlign: 'center' },
  retryLabel: { fontSize: 10, textAlign: 'center', textDecorationLine: 'underline' },
  mediaPickerButton: {
    alignItems: 'center',
    borderRadius: 4,
    borderStyle: 'dashed',
    borderWidth: 1,
    height: 80,
    justifyContent: 'center',
    paddingHorizontal: 2,
    width: 80,
  },
  videoPickerRow: { flexDirection: 'row-reverse' },
  videoCard: {
    alignItems: 'center',
    borderRadius: 10,
    flexDirection: 'row',
    gap: Spacing.two,
    justifyContent: 'space-between',
    minHeight: 58,
    paddingHorizontal: Spacing.three,
  },
  videoInfo: { flex: 1, gap: Spacing.one },
  videoName: { fontSize: 14, textAlign: 'right' },
  videoStatus: { fontSize: 12 },
  uploadingRow: { alignItems: 'center', flexDirection: 'row', gap: Spacing.one },
  removeVideoText: { fontSize: 24 },
  footer: {
    borderTopColor: Colors.light.border,
    borderTopWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    gap: Spacing.two,
    paddingBottom: 8,
    paddingHorizontal: Spacing.four,
    paddingTop: Spacing.two,
  },
  photoUploadFooter: {
    borderTopColor: Colors.light.border,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: Spacing.four,
    paddingTop: Spacing.two,
  },
  photoUploadButton: {
    alignItems: 'center',
    borderRadius: 10,
    flexDirection: 'row-reverse',
    gap: Spacing.two,
    justifyContent: 'center',
    minHeight: 44,
  },
  photoPreviewModal: { flex: 1, paddingHorizontal: Spacing.four },
  photoPreviewHeader: {
    alignItems: 'center',
    flexDirection: 'row-reverse',
    justifyContent: 'space-between',
    minHeight: 56,
  },
  photoPreviewTitle: { fontSize: 17, fontWeight: '600' },
  photoPreviewClose: {
    alignItems: 'center',
    height: 40,
    justifyContent: 'center',
    width: 40,
  },
  photoPreviewImage: { flex: 1, width: '100%' },
  videoPreviewFrame: {
    alignItems: 'center',
    alignSelf: 'center',
    height: 300,
    justifyContent: 'center',
    width: '100%',
  },
  photoPreviewError: { lineHeight: 22, paddingVertical: Spacing.two, textAlign: 'right' },
  photoPreviewActions: {
    flexDirection: 'row-reverse',
    gap: Spacing.two,
    marginTop: 'auto',
    paddingBottom: Spacing.three,
    paddingTop: Spacing.two,
  },
  photoPreviewButton: {
    alignItems: 'center',
    borderRadius: 10,
    flex: 1,
    flexDirection: 'row',
    gap: Spacing.two,
    justifyContent: 'center',
    minHeight: 48,
  },
  photoPreviewButtonText: { fontSize: 15, fontWeight: '500' },
  footerButton: {
    alignItems: 'center',
    borderRadius: 10,
    flex: 1,
    justifyContent: 'center',
    minHeight: 48,
  },
  cancelButton: { borderWidth: 1 },
  cancelText: { fontSize: 15, fontWeight: '500' },
  continueText: { fontSize: 15, fontWeight: '500' },
  pressed: { opacity: 0.75 },
  disabled: { opacity: 0.55 },
  error: { lineHeight: 22, paddingHorizontal: Spacing.four, textAlign: 'right' },
  smallButton: {
    alignItems: 'center',
    borderRadius: 10,
    justifyContent: 'center',
    minHeight: 44,
    paddingHorizontal: Spacing.four,
  },
});
