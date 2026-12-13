/**
 * Framed clone — app shell.
 *
 * Navigation is a tiny state machine, no router: tabs (camera / gallery /
 * settings) with capture, develop and detail pushed over them. Photo records
 * live in app/data/photoService and are mirrored into AsyncStorage so the
 * contact sheet survives a restart.
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View, Text, StyleSheet, BackHandler } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as MediaLibrary from 'expo-media-library';
import * as Sharing from 'expo-sharing';

import { S01Onboarding } from './app/screens/S01Onboarding';
import { S02Camera } from './app/screens/S02Camera';
import { S04Capture } from './app/screens/S04Capture';
import { S05Develop } from './app/screens/S05Develop';
import { S06Gallery } from './app/screens/S06Gallery';
import { S07PhotoDetail } from './app/screens/S07PhotoDetail';
import { S08Settings, DEFAULT_SETTINGS, type Settings } from './app/screens/S08Settings';
import { S09Export } from './app/screens/S09Export';
import { BottomNav } from './app/components/BottomNav';
import {
  createPhoto,
  deletePhoto,
  getLooks,
  getPhotoDetail,
  getPhotos,
  hydrate,
  setDevelopedUri,
  toggleFavorite,
  totalStorageBytes,
  updatePhotoEdits,
  type Photo,
} from './app/data/photoService';

type Tab = 'camera' | 'gallery' | 'settings';
type Overlay =
  | null
  | { kind: 'capture'; photoId: string }
  | { kind: 'develop'; photoId: string; from: 'capture' | 'detail' }
  | { kind: 'detail'; photoId: string };

const STORAGE_KEY = 'framed.photos.v1';
const SETTINGS_KEY = 'framed.settings.v1';
const ONBOARDED_KEY = 'framed.onboarded.v1';

function AppShell() {
  const insets = useSafeAreaInsets();
  const [ready, setReady] = useState(false);
  const [onboarded, setOnboarded] = useState(false);
  const [tab, setTab] = useState<Tab>('camera');
  const [overlay, setOverlay] = useState<Overlay>(null);
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [exportFor, setExportFor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const looks = getLooks();
  const overlayRef = useRef<Overlay>(null);

  overlayRef.current = overlay;

  const sync = useCallback(() => {
    setPhotos(getPhotos({ sort: 'newest' }));
  }, []);

  // Boot: hydrate photos, settings, onboarding flag.
  useEffect(() => {
    (async () => {
      try {
        const [rawPhotos, rawSettings, rawOnboarded] = await Promise.all([
          AsyncStorage.getItem(STORAGE_KEY),
          AsyncStorage.getItem(SETTINGS_KEY),
          AsyncStorage.getItem(ONBOARDED_KEY),
        ]);
        if (rawPhotos) hydrate(JSON.parse(rawPhotos) as Photo[]);
        if (rawSettings) setSettings({ ...DEFAULT_SETTINGS, ...JSON.parse(rawSettings) });
        if (rawOnboarded === 'yes') {
          setOnboarded(true);
          setTab('camera');
        }
        sync();
      } catch {
        // Corrupt store: start clean rather than crash.
        hydrate([]);
      } finally {
        setLoading(false);
        setReady(true);
      }
    })();
  }, [sync]);

  // Persist after every mutation.
  useEffect(() => {
    if (!ready) return;
    AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(photos)).catch(() => {});
  }, [photos, ready]);

  useEffect(() => {
    if (!ready) return;
    AsyncStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)).catch(() => {});
  }, [settings, ready]);

  // Android back closes the top overlay first.
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (overlayRef.current) {
        setOverlay(null);
        return true;
      }
      if (tab !== 'camera') {
        setTab('camera');
        return true;
      }
      return false;
    });
    return () => sub.remove();
  }, [tab]);

  const startOnboardingDone = async () => {
    setOnboarded(true);
    setTab('camera');
    AsyncStorage.setItem(ONBOARDED_KEY, 'yes').catch(() => {});
  };

  const handleCapture = (uri: string, width: number, height: number) => {
    const photo = createPhoto({ uri, width, height, fileSize: 0 });
    sync();
    setOverlay({ kind: 'capture', photoId: photo.id });
  };

  const handleSaveDevelop = (
    photoId: string,
    edits: { look: string | null; grain: number; halation: number; lightLeak: number },
  ) => {
    updatePhotoEdits({ photoId, ...edits });
    const updated = getPhotoDetail(photoId);
    // No pixel pass yet: the developed frame is the same file, marked as developed.
    if (updated) setDevelopedUri(photoId, updated.uri, updated.fileSize);
    sync();
    setOverlay(null);
    setTab('gallery');
  };

  const saveToLibrary = async (photo: Photo) => {
    try {
      const perm = await MediaLibrary.requestPermissionsAsync();
      if (!perm.granted) {
        return { success: false, error: 'Photos permission denied. Enable it in Android settings.' };
      }
      await MediaLibrary.saveToLibraryAsync(photo.developedUri ?? photo.uri);
      return { success: true };
    } catch (e) {
      return {
        success: false,
        error: e instanceof Error ? e.message : 'Could not write to your photos.',
      };
    }
  };

  const sharePhoto = async (photo: Photo) => {
    try {
      const available = await Sharing.isAvailableAsync();
      if (!available) return { success: false, error: 'Sharing is not available on this device.' };
      await Sharing.shareAsync(photo.developedUri ?? photo.uri, {
        mimeType: 'image/jpeg',
        dialogTitle: 'Share frame',
      });
      return { success: true };
    } catch (e) {
      return { success: false, error: e instanceof Error ? e.message : 'Share failed.' };
    }
  };

  if (!ready) {
    return (
      <View style={styles.splash}>
        <StatusBar style="light" />
        <Text style={styles.splashMark}>✦</Text>
        <Text style={styles.splashText}>FRAMED</Text>
      </View>
    );
  }

  if (!onboarded) {
    return (
      <View style={styles.root}>
        <StatusBar style="light" />
        <S01Onboarding onContinue={startOnboardingDone} />
      </View>
    );
  }

  const overlayPhoto =
    overlay && 'photoId' in overlay ? getPhotoDetail(overlay.photoId) : null;

  return (
    <View style={styles.root}>
      <StatusBar style="light" />

      {overlay?.kind === 'capture' && overlayPhoto && (
        <S04Capture
          photoUri={overlayPhoto.uri}
          onRetake={() => {
            deletePhoto(overlayPhoto.id);
            sync();
            setOverlay(null);
            setTab('camera');
          }}
          onDevelop={() =>
            setOverlay({ kind: 'develop', photoId: overlayPhoto.id, from: 'capture' })
          }
        />
      )}

      {overlay?.kind === 'develop' && overlayPhoto && (
        <S05Develop
          photoUri={overlayPhoto.uri}
          looks={looks}
          initial={{
            look: overlayPhoto.lookApplied,
            grain: overlayPhoto.grain,
            halation: overlayPhoto.halation,
            lightLeak: overlayPhoto.lightLeak,
          }}
          onSave={(edits) => handleSaveDevelop(overlayPhoto.id, edits)}
          onCancel={() => {
            if (overlay.from === 'capture') {
              setOverlay({ kind: 'capture', photoId: overlayPhoto.id });
            } else {
              setOverlay({ kind: 'detail', photoId: overlayPhoto.id });
            }
          }}
        />
      )}

      {overlay?.kind === 'detail' && overlayPhoto && (
        <S07PhotoDetail
          photo={overlayPhoto}
          onBack={() => setOverlay(null)}
          onFavorite={() => {
            toggleFavorite(overlayPhoto.id);
            sync();
          }}
          onEdit={() =>
            setOverlay({ kind: 'develop', photoId: overlayPhoto.id, from: 'detail' })
          }
          onShare={() => setExportFor(overlayPhoto.id)}
          onDelete={() => {
            deletePhoto(overlayPhoto.id);
            sync();
            setOverlay(null);
            setTab('gallery');
          }}
        />
      )}

      {!overlay && (
        <View style={[styles.body, { paddingTop: tab === 'camera' ? 0 : insets.top }]}>
          {tab === 'camera' && (
            <S02Camera
              gridLines={settings.gridLines}
              onCapture={handleCapture}
              onOpenGallery={() => setTab('gallery')}
            />
          )}

          {tab === 'gallery' && (
            <S06Gallery
              photos={photos}
              loading={loading}
              onPhotoPress={(p) => setOverlay({ kind: 'detail', photoId: p.id })}
              onScan={() => setTab('camera')}
            />
          )}

          {tab === 'settings' && (
            <S08Settings
              settings={settings}
              looks={looks}
              photoCount={photos.length}
              storageBytes={totalStorageBytes()}
              onChange={setSettings}
            />
          )}

          <View style={{ paddingBottom: insets.bottom, backgroundColor: '#141414' }}>
            <BottomNav active={tab} onChange={setTab} />
          </View>
        </View>
      )}

      {exportFor && getPhotoDetail(exportFor) && (
        <S09Export
          photo={getPhotoDetail(exportFor)!}
          visible
          onClose={() => setExportFor(null)}
          onSave={saveToLibrary}
          onShare={sharePhoto}
        />
      )}
    </View>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <AppShell />
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#000000' },
  body: { flex: 1 },
  splash: {
    flex: 1,
    backgroundColor: '#000000',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
  },
  splashMark: { color: '#1d4ed8', fontSize: 56 },
  splashText: { color: '#ffffff', fontSize: 14, fontWeight: '700', letterSpacing: 4 },
});
