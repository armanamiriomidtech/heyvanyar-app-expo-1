import { Tabs } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import Svg, { Path } from 'react-native-svg';
import { Platform, useColorScheme } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { strings } from '@/constants/strings';
import { Colors, FontFamilies } from '@/constants/theme';

export default function TabsLayout() {
  const scheme = useColorScheme();
  const colors = Colors[scheme === 'dark' ? 'dark' : 'light'];
  const insets = useSafeAreaInsets();

  // تشخیص حالت ناوبری سه‌دکمه‌ای در اندروید
  const isButtonNavModeAndroid = Platform.OS === 'android' && insets.bottom >= 24;

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.textSecondary,
        tabBarStyle: {
          backgroundColor: colors.background,
          borderTopColor: colors.backgroundElement,
          height: 76 + insets.bottom + (isButtonNavModeAndroid ? 8 : 0),
          paddingBottom: insets.bottom + (isButtonNavModeAndroid ? 8 : 0),
          paddingTop: 6,
        },
        tabBarItemStyle: { paddingVertical: 4 },
        tabBarLabelStyle: {
          fontSize: 12,
          fontFamily: FontFamilies.regular,
          includeFontPadding: true,
          lineHeight: 28,
        },
      }}>
      <Tabs.Screen
        name="profile"
        options={{
          title: strings.tabs.profile,
          tabBarIcon: ({ color, focused }) => (
            <Svg height={24} viewBox="0 0 24 24" width={24}>
              {focused ? (
                <>
                  <Path
                    d="M17 14H7c-2.21 0-4 1.79-4 4v3c0 .55.45 1 1 1h16c.55 0 1-.45 1-1v-3c0-2.21-1.79-4-4-4"
                    fill={color}
                  />
                  <Path d="M12 2a5 5 0 1 0 0 10 5 5 0 1 0 0-10" fill={color} />
                </>
              ) : (
                <>
                  <Path
                    d="M12 12c2.76 0 5-2.24 5-5s-2.24-5-5-5-5 2.24-5 5 2.24 5 5 5m0-8c1.65 0 3 1.35 3 3s-1.35 3-3 3-3-1.35-3-3 1.35-3 3-3"
                    fill={color}
                  />
                  <Path
                    d="M17 14H7c-2.21 0-4 1.79-4 4v3c0 .55.45 1 1 1h16c.55 0 1-.45 1-1v-3c0-2.21-1.79-4-4-4m2 6H5v-2c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2z"
                    fill={color}
                  />
                </>
              )}
            </Svg>
          ),
        }}
      />
      <Tabs.Screen
        name="chat"
        options={{
          title: strings.tabs.chat,
          tabBarIcon: ({ color, focused }) => (
            <Svg height={24} viewBox="0 0 24 24" width={24}>
              <Path
                d={
                  focused
                    ? 'M20 3H4c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h3v2c0 .36.19.69.51.87a1 1 0 0 0 1-.01L13.27 19h6.72c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2Z'
                    : 'M20 3H4c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h3v2c0 .36.19.69.51.87a1 1 0 0 0 1-.01L13.27 19h6.72c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2Zm0 14h-7c-.18 0-.36.05-.51.14L9 19.23V18c0-.55-.45-1-1-1H4V5h16z'
                }
                fill={color}
              />
            </Svg>
          ),
        }}
      />
      <Tabs.Screen
        name="ads"
        options={{
          title: strings.tabs.ads,
          tabBarStyle: { display: 'none' },
          tabBarIcon: ({ color, focused }) => (
            focused ? (
              <Svg height={24} viewBox="0 0 24 24" width={24}>
                <Path
                  d="M19 3H5c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2m-2 10h-4v4h-2v-4H7v-2h4V7h2v4h4z"
                  fill={color}
                />
              </Svg>
            ) : (
              <SymbolView
                name={{ ios: 'plus.app', android: 'add_circle_outline', web: 'add_circle_outline' }}
                size={22}
                tintColor={color}
              />
            )
          ),
        }}
      />
      <Tabs.Screen
        name="bookmarks"
        options={{
          title: strings.tabs.bookmarks,
          tabBarIcon: ({ color, focused }) => (
            focused ? (
              <Svg height={24} viewBox="0 0 24 24" width={24}>
                <Path
                  d="M18 2H6c-1.1 0-2 .9-2 2v17c0 .36.19.69.5.86.31.18.69.18 1 0l6.5-3.72 6.5 3.72c.15.09.32.13.5.13s.35-.04.5-.14a1 1 0 0 0 .5-.86V4c0-1.1-.9-2-2-2"
                  fill={color}
                />
              </Svg>
            ) : (
              <SymbolView
                name={{ ios: 'bookmark', android: 'bookmark_border', web: 'bookmark_border' }}
                size={22}
                tintColor={color}
              />
            )
          ),
        }}
      />
      <Tabs.Screen
        name="index"
        options={{
          title: strings.tabs.home,
          tabBarIcon: ({ color, focused }) => (
            focused ? (
              <Svg height={24} viewBox="0 0 24 24" width={24}>
                <Path
                  d="M12.71 2.29a.996.996 0 0 0-1.41 0l-9.01 9c-.29.29-.37.72-.22 1.09s.52.62.92.62h1v7c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2v-7h1c.4 0 .77-.24.92-.62.15-.37.07-.8-.22-1.09z"
                  fill={color}
                />
              </Svg>
            ) : (
              <SymbolView
                name={{ ios: 'house', android: 'home', web: 'home' }}
                size={22}
                tintColor={color}
              />
            )
          ),
        }}
      />
    </Tabs>
  );
}
