import { StyleSheet, View } from 'react-native';
import { useVideoPlayer, VideoView } from 'expo-video';

import { Colors } from '@/constants/theme';

interface AdVideoPreviewProps {
  height?: number;
  uri: string;
}

export function AdVideoPreview({ height = 200, uri }: AdVideoPreviewProps) {
  const player = useVideoPlayer(uri);

  return (
    <View style={[styles.container, { height }]}>
      <VideoView
        contentFit="contain"
        nativeControls
        player={player}
        style={[styles.video, { height }]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    backgroundColor: Colors.light.surfaceMuted,
    width: '100%',
  },
  video: {
    width: '100%',
  },
});
