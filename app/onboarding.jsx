import { useCallback, useEffect, useRef, useState } from 'react';
import {
  View, Text, TouchableOpacity, StyleSheet, Dimensions, Animated,
  SafeAreaView, FlatList, Easing, Platform, ActivityIndicator, Image,
  AppState,
} from 'react-native';
import { useRouter, useFocusEffect } from 'expo-router';
import { VideoView, useVideoPlayer } from 'expo-video';
import { FREE_SCAN_LIMIT } from './config/limits';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useOnboarding } from './config/OnboardingContext';
import { signInWithApple, isAppleAuthAvailable } from './config/appleAuth';
import { signInWithGoogle, isGoogleAuthAvailable } from './config/googleAuth';

const SIGN_IN_SLIDE = {
  icon: 'cloud-done-outline',
  title: 'Save your scans and history',
  subtitle: 'Sign in to keep your receipts and splits across devices. Optional — you can always sign in later from Settings.',
  color: '#4CDE80',
  gradient: ['rgba(76,222,128,0.35)', 'rgba(76,222,128,0.05)'],
};

function socialMessageFor(e) {
  const code = e?.code || '';
  const map = {
    'apple/unavailable': 'Sign in with Apple is not available on this device.',
    'apple/credential-conflict': 'This Apple ID is already linked to another account.',
    'google/unavailable': 'Sign in with Google is not available on this device.',
    'google/credential-conflict': 'This Google account is already linked to another account.',
    'google/no-id-token': "Google didn't return a token. Please try again.",
    'auth/network-request-failed': 'Network error. Check your connection and try again.',
  };
  return map[code] || 'Sign-in failed. Please try again, or tap Maybe later.';
}

const { width, height } = Dimensions.get('window');

// The mascot clips are baked as full-screen 720x1600 backgrounds: the scene fills the
// top, then fades smoothly to one flat colour (#593FE6, measured from the encoded
// files) from ~455pt to ~575pt on an 874pt-tall reference screen. That flat colour is
// also the page colour behind the title, dots and buttons, so there is no tile edge.
const MASCOT_FLAT = '#593FE6';

const SLIDES = [
  {
    icon: 'camera-outline',
    title: 'Snap your receipt',
    subtitle: 'Point your camera at any restaurant bill. Our AI reads every item, tax, and tip in seconds.',
    color: '#4CDE80',
    gradient: ['rgba(76,222,128,0.35)', 'rgba(76,222,128,0.05)'],
    video: require('../assets/onboarding/snap.mp4'),
    poster: require('../assets/onboarding/snap-poster.png'),
  },
  {
    icon: 'sparkles',
    title: 'AI reads everything',
    subtitle: 'Every item is automatically extracted. Edit anything that looks off before splitting.',
    color: '#FFDF00',
    gradient: ['rgba(255,223,0,0.35)', 'rgba(255,223,0,0.05)'],
    video: require('../assets/onboarding/read.mp4'),
    poster: require('../assets/onboarding/read-poster.png'),
  },
  {
    icon: 'people',
    title: 'Split in seconds',
    subtitle: 'Tap who ordered what. Everyone gets an exact total with a Venmo button to pay instantly.',
    color: '#FF6B6B',
    gradient: ['rgba(255,107,107,0.35)', 'rgba(255,107,107,0.05)'],
    video: require('../assets/onboarding/split.mp4'),
    poster: require('../assets/onboarding/split-poster.png'),
  },
];

function BackgroundOrbs() {
  const orb1 = useRef(new Animated.Value(0)).current;
  const orb2 = useRef(new Animated.Value(0)).current;
  const orb3 = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const loop = (val, duration) =>
      Animated.loop(
        Animated.sequence([
          Animated.timing(val, { toValue: 1, duration, useNativeDriver: true, easing: Easing.inOut(Easing.sin) }),
          Animated.timing(val, { toValue: 0, duration, useNativeDriver: true, easing: Easing.inOut(Easing.sin) }),
        ])
      ).start();
    loop(orb1, 14000);
    loop(orb2, 18000);
    loop(orb3, 22000);
  }, [orb1, orb2, orb3]);

  const o1 = {
    transform: [
      { translateX: orb1.interpolate({ inputRange: [0, 1], outputRange: [-40, 60] }) },
      { translateY: orb1.interpolate({ inputRange: [0, 1], outputRange: [0, 80] }) },
      { scale: orb1.interpolate({ inputRange: [0, 1], outputRange: [1, 1.25] }) },
    ],
  };
  const o2 = {
    transform: [
      { translateX: orb2.interpolate({ inputRange: [0, 1], outputRange: [60, -50] }) },
      { translateY: orb2.interpolate({ inputRange: [0, 1], outputRange: [-30, 70] }) },
      { scale: orb2.interpolate({ inputRange: [0, 1], outputRange: [1.15, 0.95] }) },
    ],
  };
  const o3 = {
    transform: [
      { translateX: orb3.interpolate({ inputRange: [0, 1], outputRange: [-30, 50] }) },
      { translateY: orb3.interpolate({ inputRange: [0, 1], outputRange: [40, -40] }) },
      { scale: orb3.interpolate({ inputRange: [0, 1], outputRange: [1, 1.2] }) },
    ],
  };

  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <Animated.View style={[styles.orb, styles.orbA, o1]} />
      <Animated.View style={[styles.orb, styles.orbB, o2]} />
      <Animated.View style={[styles.orb, styles.orbC, o3]} />
    </View>
  );
}

// Small muted, looping, autoplaying mascot clip. The poster (first frame) sits
// underneath so the slide never flashes blank before the video is ready.
function MascotLoop({ video, poster, playing }) {
  const player = useVideoPlayer(video, (p) => {
    p.loop = true;
    p.muted = true;
    p.audioMixingMode = 'mixWithOthers';
  });

  useEffect(() => {
    try {
      if (playing) player.play();
      else player.pause();
    } catch {
      // Player may already be released while unmounting.
    }
  }, [player, playing]);

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      <Image source={poster} style={styles.mascotMedia} resizeMode="cover" />
      <VideoView
        player={player}
        style={[styles.mascotMedia, StyleSheet.absoluteFill]}
        contentFit="cover"
        nativeControls={false}
        allowsPictureInPicture={false}
        playsInline
      />
    </View>
  );
}

// Full-screen mascot backgrounds behind the slides. Each one crossfades with the
// swipe (scrollX), so moving between slides stays smooth. The last (sign-in) slide
// crossfades back to the original gradient and orbs.
function MascotBackdrops({ slides, scrollX, currentIndex, screenFocused, appActive }) {
  const last = slides.length - 1;
  const mascotOpacity = scrollX.interpolate({
    inputRange: [(last - 1) * width, last * width],
    outputRange: [1, 0],
    extrapolate: 'clamp',
  });
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: MASCOT_FLAT }]}>
      <Animated.View style={[StyleSheet.absoluteFill, { opacity: mascotOpacity }]}>
        {slides.map((slide, index) => {
          if (!slide.video) return null;
          const opacity =
            index === 0
              ? scrollX.interpolate({
                  inputRange: [0, width],
                  outputRange: [1, 0],
                  extrapolate: 'clamp',
                })
              : scrollX.interpolate({
                  inputRange: [(index - 1) * width, index * width, (index + 1) * width],
                  outputRange: [0, 1, 0],
                  extrapolate: 'clamp',
                });
          return (
            <Animated.View key={'bg-' + index} style={[StyleSheet.absoluteFill, { opacity }]}>
              <MascotLoop
                video={slide.video}
                poster={slide.poster}
                playing={index === currentIndex && screenFocused && appActive}
              />
            </Animated.View>
          );
        })}
      </Animated.View>
      <Animated.View style={[StyleSheet.absoluteFill, { opacity: Animated.subtract(1, mascotOpacity) }]}>
        <LinearGradient
          colors={['#2A36B8', '#5B42E8', '#7451FB', '#8360FF']}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={StyleSheet.absoluteFill}
        />
        <BackgroundOrbs />
      </Animated.View>
    </View>
  );
}

function Slide({ slide, index, scrollX, active = false }) {
  const inputRange = [(index - 1) * width, index * width, (index + 1) * width];

  const iconScale = scrollX.interpolate({
    inputRange,
    outputRange: [0.6, 1, 0.6],
    extrapolate: 'clamp',
  });
  const iconRotate = scrollX.interpolate({
    inputRange,
    outputRange: ['-12deg', '0deg', '12deg'],
    extrapolate: 'clamp',
  });
  const iconOpacity = scrollX.interpolate({
    inputRange,
    outputRange: [0, 1, 0],
    extrapolate: 'clamp',
  });
  const titleTranslate = scrollX.interpolate({
    inputRange,
    outputRange: [40, 0, -40],
    extrapolate: 'clamp',
  });
  const subtitleTranslate = scrollX.interpolate({
    inputRange,
    outputRange: [60, 0, -60],
    extrapolate: 'clamp',
  });
  const textOpacity = scrollX.interpolate({
    inputRange,
    outputRange: [0, 1, 0],
    extrapolate: 'clamp',
  });

  // Continuous halo pulse on the active icon
  const halo = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.loop(
      Animated.sequence([
        Animated.timing(halo, { toValue: 1, duration: 2200, useNativeDriver: true, easing: Easing.inOut(Easing.quad) }),
        Animated.timing(halo, { toValue: 0, duration: 2200, useNativeDriver: true, easing: Easing.inOut(Easing.quad) }),
      ])
    ).start();
  }, [halo]);
  const haloStyle = {
    opacity: halo.interpolate({ inputRange: [0, 1], outputRange: [0.15, 0.55] }),
    transform: [{ scale: halo.interpolate({ inputRange: [0, 1], outputRange: [1, 1.25] }) }],
  };
  const haloStyle2 = {
    opacity: halo.interpolate({ inputRange: [0, 1], outputRange: [0.45, 0.1] }),
    transform: [{ scale: halo.interpolate({ inputRange: [0, 1], outputRange: [1.1, 1.4] }) }],
  };

  if (slide.video) {
    // The mascot scene is drawn full-screen behind the list (MascotBackdrops);
    // the slide itself only carries the text, anchored low on the flat area.
    return (
      <View style={[styles.slide, styles.mascotSlide]}>
        <Animated.Text
          style={[
            styles.title,
            { opacity: textOpacity, transform: [{ translateY: titleTranslate }] },
          ]}
        >
          {slide.title}
        </Animated.Text>
        <Animated.Text
          style={[
            styles.subtitle,
            { opacity: textOpacity, transform: [{ translateY: subtitleTranslate }] },
          ]}
        >
          {slide.subtitle}
        </Animated.Text>
      </View>
    );
  }

  return (
    <View style={styles.slide}>
      <View style={styles.iconWrap}>
        <Animated.View
          style={[
            styles.halo,
            { backgroundColor: slide.color, shadowColor: slide.color },
            haloStyle,
          ]}
        />
        <Animated.View
          style={[
            styles.halo,
            styles.haloOuter,
            { borderColor: slide.color },
            haloStyle2,
          ]}
        />
        <Animated.View
          style={{
            opacity: iconOpacity,
            transform: [{ scale: iconScale }, { rotate: iconRotate }],
          }}
        >
          <LinearGradient
            colors={slide.gradient}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={[styles.iconContainer, { borderColor: `${slide.color}55` }]}
          >
            <Ionicons name={slide.icon} size={76} color={slide.color} />
          </LinearGradient>
        </Animated.View>
      </View>

      <Animated.Text
        style={[
          styles.title,
          { opacity: textOpacity, transform: [{ translateY: titleTranslate }] },
        ]}
      >
        {slide.title}
      </Animated.Text>
      <Animated.Text
        style={[
          styles.subtitle,
          { opacity: textOpacity, transform: [{ translateY: subtitleTranslate }] },
        ]}
      >
        {slide.subtitle}
      </Animated.Text>
    </View>
  );
}

function Dot({ index, scrollX }) {
  const inputRange = [(index - 1) * width, index * width, (index + 1) * width];
  const dotWidth = scrollX.interpolate({
    inputRange,
    outputRange: [8, 28, 8],
    extrapolate: 'clamp',
  });
  const opacity = scrollX.interpolate({
    inputRange,
    outputRange: [0.35, 1, 0.35],
    extrapolate: 'clamp',
  });
  return <Animated.View style={[styles.dot, { width: dotWidth, opacity }]} />;
}

export default function Onboarding() {
  const router = useRouter();
  const { completeOnboarding } = useOnboarding();
  const listRef = useRef(null);
  const scrollX = useRef(new Animated.Value(0)).current;
  const [currentIndex, setCurrentIndex] = useState(0);
  const [socialBusy, setSocialBusy] = useState(null); // 'apple' | 'google' | null
  const [authError, setAuthError] = useState('');
  const [appleAvailable, setAppleAvailable] = useState(false);
  const [googleAvailable, setGoogleAvailable] = useState(false);
  const [screenFocused, setScreenFocused] = useState(true);
  const [appActive, setAppActive] = useState(AppState.currentState !== 'background');

  // Pause the mascot clips while onboarding is not the focused screen or the app is backgrounded.
  useFocusEffect(
    useCallback(() => {
      setScreenFocused(true);
      return () => setScreenFocused(false);
    }, [])
  );
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => setAppActive(state === 'active'));
    return () => sub.remove();
  }, []);

  useEffect(() => {
    let cancelled = false;
    isAppleAuthAvailable()
      .then((ok) => { if (!cancelled) setAppleAvailable(!!ok && Platform.OS === 'ios'); })
      .catch(() => {});
    isGoogleAuthAvailable()
      .then((ok) => { if (!cancelled) setGoogleAvailable(!!ok); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, []);

  const slides = [...SLIDES, SIGN_IN_SLIDE];
  const signInIndex = slides.length - 1;

  // Subtle button pulse
  const buttonScale = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    Animated.loop(
      Animated.sequence([
        Animated.timing(buttonScale, { toValue: 1.035, duration: 1400, useNativeDriver: true, easing: Easing.inOut(Easing.quad) }),
        Animated.timing(buttonScale, { toValue: 1, duration: 1400, useNativeDriver: true, easing: Easing.inOut(Easing.quad) }),
      ])
    ).start();
  }, [buttonScale]);

  const goNext = () => {
    if (currentIndex < signInIndex) {
      listRef.current?.scrollToIndex({ index: currentIndex + 1, animated: true });
    } else {
      finish();
    }
  };

  const handleSocial = async (provider) => {
    setAuthError('');
    setSocialBusy(provider);
    try {
      if (provider === 'apple') {
        await signInWithApple();
      } else {
        await signInWithGoogle();
      }
      await finish();
    } catch (e) {
      const cancelled = e?.code === 'apple/cancelled' || e?.code === 'google/cancelled';
      if (e?.code === 'apple/profile-write-failed' || e?.code === 'google/profile-write-failed') {
        // The account is signed in; only the profile write failed. Continue.
        await finish();
        return;
      }
      if (!cancelled) setAuthError(socialMessageFor(e));
    } finally {
      setSocialBusy(null);
    }
  };

  const finish = async () => {
    await completeOnboarding();
    router.replace('/');
  };

  const isLast = currentIndex === SLIDES.length - 1;
  const onSignInStep = currentIndex === signInIndex;

  return (
    <View style={[styles.gradient, { backgroundColor: MASCOT_FLAT }]}>
      <MascotBackdrops
        slides={slides}
        scrollX={scrollX}
        currentIndex={currentIndex}
        screenFocused={screenFocused}
        appActive={appActive}
      />
      <SafeAreaView style={styles.safeArea}>
        <View style={styles.topRow}>
          <View style={styles.brandRow}>
            <Text style={styles.brand}>FLICK</Text>
            <Text style={styles.brandAccent}>2</Text>
            <Text style={styles.brand}>SPLIT</Text>
          </View>
          {!onSignInStep ? (
            <TouchableOpacity style={styles.skipButton} onPress={finish} hitSlop={12}>
              <Text style={styles.skipText}>Skip</Text>
            </TouchableOpacity>
          ) : (
            <View style={styles.skipButton} />
          )}
        </View>

        <Animated.FlatList
          ref={listRef}
          data={slides}
          keyExtractor={(_, i) => `slide-${i}`}
          horizontal
          pagingEnabled
          showsHorizontalScrollIndicator={false}
          bounces={false}
          renderItem={({ item, index }) => (
            <Slide
              slide={item}
              index={index}
              scrollX={scrollX}
              active={index === currentIndex && screenFocused && appActive}
            />
          )}
          extraData={[currentIndex, screenFocused, appActive]}
          onScroll={Animated.event(
            [{ nativeEvent: { contentOffset: { x: scrollX } } }],
            { useNativeDriver: false }
          )}
          onMomentumScrollEnd={(e) => {
            const i = Math.round(e.nativeEvent.contentOffset.x / width);
            setCurrentIndex(i);
          }}
          scrollEventThrottle={16}
          style={styles.list}
        />

        <View style={styles.bottom}>
          <View style={styles.dots}>
            {slides.map((_, i) => (
              <Dot key={i} index={i} scrollX={scrollX} />
            ))}
          </View>

          {onSignInStep ? (
            <View style={{ width: '100%' }}>
              {appleAvailable && (
                <TouchableOpacity
                  style={[styles.appleButton, socialBusy === 'apple' && styles.buttonBusy]}
                  onPress={() => handleSocial('apple')}
                  disabled={!!socialBusy}
                  activeOpacity={0.85}
                >
                  {socialBusy === 'apple' ? (
                    <ActivityIndicator color="white" />
                  ) : (
                    <>
                      <Ionicons name="logo-apple" size={20} color="white" style={{ marginRight: 8 }} />
                      <Text style={styles.appleButtonText}>Continue with Apple</Text>
                    </>
                  )}
                </TouchableOpacity>
              )}

              {googleAvailable && (
                <TouchableOpacity
                  style={[styles.googleButton, socialBusy === 'google' && styles.buttonBusy]}
                  onPress={() => handleSocial('google')}
                  disabled={!!socialBusy}
                  activeOpacity={0.85}
                >
                  {socialBusy === 'google' ? (
                    <ActivityIndicator color="#1F1F1F" />
                  ) : (
                    <>
                      <Ionicons name="logo-google" size={20} color="#1F1F1F" style={{ marginRight: 8 }} />
                      <Text style={styles.googleButtonText}>Continue with Google</Text>
                    </>
                  )}
                </TouchableOpacity>
              )}

              {authError ? <Text style={styles.authError}>{authError}</Text> : null}

              <TouchableOpacity
                style={styles.maybeLaterButton}
                onPress={finish}
                disabled={!!socialBusy}
                hitSlop={12}
              >
                <Text style={styles.maybeLaterText}>Maybe later</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <Animated.View style={{ transform: [{ scale: buttonScale }], width: '100%' }}>
              <TouchableOpacity style={styles.button} onPress={goNext} activeOpacity={0.85}>
                <Text style={styles.buttonText}>
                  {isLast ? 'Get Started — Free' : 'Continue'}
                </Text>
                <View style={styles.buttonIconBubble}>
                  <Ionicons
                    name={isLast ? 'arrow-forward' : 'chevron-forward'}
                    size={18}
                    color="white"
                  />
                </View>
              </TouchableOpacity>
            </Animated.View>
          )}

          {!onSignInStep && (
            <Text style={styles.freeNote}>
              {isLast ? `${FREE_SCAN_LIMIT} free scans a month · No credit card needed` : 'Swipe to learn more'}
            </Text>
          )}
        </View>
      </SafeAreaView>
    </View>
  );
}

const ORB_SIZE = Math.max(width, height) * 0.7;

const styles = StyleSheet.create({
  gradient: { flex: 1 },
  safeArea: { flex: 1 },
  orb: {
    position: 'absolute',
    width: ORB_SIZE,
    height: ORB_SIZE,
    borderRadius: ORB_SIZE / 2,
    opacity: 0.35,
  },
  orbA: {
    backgroundColor: '#A88BFF',
    top: -ORB_SIZE * 0.4,
    left: -ORB_SIZE * 0.3,
  },
  orbB: {
    backgroundColor: '#5B42E8',
    bottom: -ORB_SIZE * 0.45,
    right: -ORB_SIZE * 0.35,
  },
  orbC: {
    backgroundColor: '#FF8FA3',
    top: height * 0.25,
    right: -ORB_SIZE * 0.5,
    opacity: 0.18,
  },

  topRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 28,
    paddingTop: 8,
  },
  brandRow: { flexDirection: 'row', alignItems: 'center' },
  brand: {
    color: 'white',
    fontSize: 18,
    fontWeight: '900',
    letterSpacing: 1.5,
    textShadowColor: 'rgba(0,0,0,0.25)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 4,
  },
  brandAccent: {
    color: '#FFDF00',
    fontSize: 22,
    fontWeight: '900',
    letterSpacing: 1.5,
  },
  skipButton: { paddingVertical: 8, paddingHorizontal: 6 },
  skipText: {
    color: 'rgba(255,255,255,0.7)',
    fontSize: 15,
    fontWeight: '600',
  },

  list: { flex: 1 },

  slide: {
    width,
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 32,
  },
  mascotSlide: {
    justifyContent: 'flex-end',
    paddingBottom: 28,
  },
  mascotMedia: {
    width: '100%',
    height: '100%',
  },
  iconWrap: {
    width: 220,
    height: 220,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 48,
  },
  halo: {
    position: 'absolute',
    width: 220,
    height: 220,
    borderRadius: 110,
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.9,
    shadowRadius: 40,
  },
  haloOuter: {
    backgroundColor: 'transparent',
    borderWidth: 1,
  },
  iconContainer: {
    width: 168,
    height: 168,
    borderRadius: 44,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1.5,
    backgroundColor: 'rgba(255,255,255,0.06)',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.25,
    shadowRadius: 16,
  },
  title: {
    fontSize: 32,
    fontWeight: '900',
    color: 'white',
    textAlign: 'center',
    marginBottom: 14,
    letterSpacing: -0.6,
    textShadowColor: 'rgba(0,0,0,0.25)',
    textShadowOffset: { width: 0, height: 2 },
    textShadowRadius: 8,
  },
  subtitle: {
    fontSize: 17,
    color: 'rgba(255,255,255,0.85)',
    textAlign: 'center',
    lineHeight: 26,
    maxWidth: 340,
  },

  bottom: {
    paddingHorizontal: 28,
    paddingBottom: 24,
    alignItems: 'center',
  },
  dots: {
    flexDirection: 'row',
    marginBottom: 24,
    gap: 8,
    height: 8,
    alignItems: 'center',
  },
  dot: {
    height: 8,
    borderRadius: 4,
    backgroundColor: 'white',
  },
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'white',
    borderRadius: 20,
    paddingVertical: 18,
    paddingHorizontal: 24,
    width: '100%',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.25,
    shadowRadius: 16,
    elevation: 8,
  },
  buttonText: {
    fontSize: 17,
    fontWeight: '800',
    color: '#3442C6',
    letterSpacing: 0.2,
  },
  buttonIconBubble: {
    marginLeft: 12,
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: '#3442C6',
    alignItems: 'center',
    justifyContent: 'center',
  },
  appleButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'black',
    borderRadius: 20,
    paddingVertical: 18,
    marginBottom: 12,
    minHeight: 58,
  },
  appleButtonText: {
    color: 'white',
    fontSize: 17,
    fontWeight: '700',
  },
  googleButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'white',
    borderRadius: 20,
    paddingVertical: 18,
    marginBottom: 12,
    minHeight: 58,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.25,
    shadowRadius: 16,
    elevation: 8,
  },
  googleButtonText: {
    color: '#1F1F1F',
    fontSize: 17,
    fontWeight: '700',
  },
  buttonBusy: { opacity: 0.7 },
  authError: {
    color: '#FFD6D6',
    fontSize: 14,
    textAlign: 'center',
    marginTop: 4,
    marginBottom: 4,
  },
  maybeLaterButton: {
    alignItems: 'center',
    paddingVertical: 14,
    marginTop: 4,
  },
  maybeLaterText: {
    color: 'rgba(255,255,255,0.85)',
    fontSize: 16,
    fontWeight: '600',
    textDecorationLine: 'underline',
  },
  freeNote: {
    marginTop: 14,
    fontSize: 13,
    color: 'rgba(255,255,255,0.65)',
    textAlign: 'center',
    fontWeight: '500',
  },
});
