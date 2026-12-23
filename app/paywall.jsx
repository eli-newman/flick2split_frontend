import { useState, useEffect, useRef } from 'react';
import { FREE_SCAN_LIMIT } from './config/limits';
import {
  Text, View, TouchableOpacity, StyleSheet, ActivityIndicator, Alert, ScrollView, Linking, SafeAreaView,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { StatusBar } from 'expo-status-bar';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { getOfferings, purchasePackage, restorePurchases } from './config/purchases';
import { useAuth } from './config/AuthContext';
import { logEvent } from './utils/analytics';

const TERMS_URL = 'https://flick2split.com/terms';
const PRIVACY_URL = 'https://flick2split.com/privacy';

export default function Paywall() {
  const router = useRouter();
  const { user } = useAuth();
  const params = useLocalSearchParams();
  const trigger = (typeof params?.trigger === 'string' && params.trigger) || 'unknown';

  const [offerings, setOfferings] = useState(null);
  const [loading, setLoading] = useState(true);
  const [purchasing, setPurchasing] = useState(null);

  const dismissedRef = useRef(false);
  const uidRef = useRef(user?.uid);
  uidRef.current = user?.uid;

  useEffect(() => {
    if (user?.isAnonymous) {
      Alert.alert('Sign in to continue', 'Please create an account or sign in to buy a scan credit.', [
        { text: 'OK', onPress: () => router.replace('/(auth)/sign-in') },
      ]);
    }
  }, [user, router]);

  useEffect(() => {
    logEvent(user?.uid, 'paywall_shown', { trigger });
    return () => {
      if (!dismissedRef.current) {
        dismissedRef.current = true;
        logEvent(uidRef.current, 'paywall_dismissed', { trigger });
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    loadOfferings();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const loadOfferings = async () => {
    let current = await getOfferings();

    // Dev-only mock offering for local testing / App Store screenshots
    if (__DEV__ && (!current || !current.availablePackages?.length)) {
      current = {
        availablePackages: [
          {
            identifier: 'scan_credit',
            product: { identifier: 'flick2split_scan_credit', priceString: '$1.99', price: 1.99, currencyCode: 'USD' },
          },
        ],
      };
    }

    setOfferings(current);
    setLoading(false);

    const pkgs = current?.availablePackages;
    if (!pkgs || pkgs.length === 0) {
      logEvent(user?.uid, 'paywall_offering_missing', { trigger });
    } else {
      logEvent(user?.uid, 'paywall_offering_loaded', {
        package_count: pkgs.length,
        currency_code: pkgs[0]?.product?.currencyCode || null,
        trigger,
      });
    }
  };

  const dismiss = () => {
    if (!dismissedRef.current) {
      dismissedRef.current = true;
      logEvent(uidRef.current, 'paywall_dismissed', { trigger });
    }
    router.back();
  };

  const handlePurchase = async (pkg) => {
    if (!pkg) return;
    setPurchasing(pkg.identifier);
    logEvent(user?.uid, 'paywall_purchase_initiated', { package_id: pkg.identifier, trigger });
    try {
      await purchasePackage(pkg);
      logEvent(user?.uid, 'paywall_purchase_succeeded', { package_id: pkg.identifier, trigger });
      Alert.alert(
        'Scan Credit Added!',
        'Your scan credit is ready to use.',
        [{ text: 'OK', onPress: () => router.back() }],
      );
    } catch (error) {
      logEvent(user?.uid, 'paywall_purchase_failed', {
        package_id: pkg.identifier,
        error_code: error?.code || error?.userInfo?.readableErrorCode || 'unknown',
        user_cancelled: !!error?.userCancelled,
        trigger,
      });
      if (!error?.userCancelled) {
        Alert.alert('Purchase Failed', 'Please try again later.');
      }
    } finally {
      setPurchasing(null);
    }
  };

  const handleRestore = async () => {
    logEvent(user?.uid, 'paywall_restore_attempted', { trigger });
    try {
      const customerInfo = await restorePurchases();
      const active = customerInfo?.entitlements?.active || {};
      const hasActive = Object.keys(active).length > 0;

      if (hasActive) {
        logEvent(user?.uid, 'paywall_restore_succeeded', { trigger });
        Alert.alert('Restored', 'Your purchases have been restored.', [
          { text: 'OK', onPress: () => router.back() },
        ]);
      } else {
        logEvent(user?.uid, 'paywall_restore_failed', { trigger, reason: 'no_active_entitlements' });
        Alert.alert('No previous purchases', 'We didn\'t find any purchases on this account.');
      }
    } catch (error) {
      const code = error?.code || error?.userInfo?.readableErrorCode;
      const msg = (error?.message || '').toLowerCase();
      const isNetwork =
        code === 'NETWORK_ERROR' ||
        code === 'unavailable' ||
        msg.includes('network') ||
        msg.includes('connection') ||
        msg.includes('offline');

      logEvent(user?.uid, 'paywall_restore_failed', {
        trigger,
        error_code: code || 'unknown',
        reason: isNetwork ? 'network' : 'sdk_error',
      });

      if (isNetwork) {
        Alert.alert('Couldn\'t reach the store', 'Couldn\'t reach the store. Check your connection.');
      } else {
        Alert.alert('Restore Failed', 'We hit an unexpected error. Please try again.');
      }
    }
  };

  const scanCreditPkg =
    offerings?.availablePackages?.find(p => p.product?.identifier?.includes('scan_credit')) ||
    offerings?.availablePackages?.find(p => p.identifier?.includes('scan_credit'));

  const priceDisplay = scanCreditPkg?.product?.priceString || '$1.99';
  const hasOfferings = !!scanCreditPkg;

  return (
    <View style={styles.root}>
      <LinearGradient
        colors={['#3442C6', '#5B42E8', '#7451FB', '#8360FF']}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={StyleSheet.absoluteFillObject}
      />
      <SafeAreaView style={styles.safeArea}>
        <StatusBar style="light" />
        <ScrollView contentContainerStyle={styles.container} showsVerticalScrollIndicator={false}>
          <TouchableOpacity style={styles.closeButton} onPress={dismiss}>
            <Ionicons name="close" size={28} color="white" />
          </TouchableOpacity>

          <View style={styles.header}>
            <View style={styles.iconContainer}>
              <Ionicons name="scan" size={48} color="#FFDF00" />
            </View>
            <Text style={styles.headerTitle}>Need Another Scan?</Text>
            <Text style={styles.headerSubtitle}>
              You get {FREE_SCAN_LIMIT} free scans a month.{'\n'}
              Buy an extra scan for {priceDisplay} — no subscription.
            </Text>
          </View>

          <View style={styles.features}>
            {[
              ['calendar-outline', FREE_SCAN_LIMIT + ' free receipt scans every month'],
              ['cart-outline', 'Extra scans are ' + priceDisplay + ' each — pay only when you need one'],
              ['flash-outline', 'Instant AI receipt itemization & tax/tip split'],
              ['heart-outline', 'No subscription, no auto-renewal'],
            ].map(([icon, text]) => (
              <View key={text} style={styles.featureRow}>
                <Ionicons name={icon} size={22} color="#4CDE80" />
                <Text style={styles.featureText}>{text}</Text>
              </View>
            ))}
          </View>

          {loading ? (
            <ActivityIndicator color="white" size="large" style={{ marginVertical: 40 }} />
          ) : !hasOfferings ? (
            <View style={styles.unavailableBox}>
              <Ionicons name="cloud-offline-outline" size={32} color="rgba(255,255,255,0.85)" />
              <Text style={styles.unavailableTitle}>Purchases temporarily unavailable</Text>
              <Text style={styles.unavailableSubtitle}>
                We couldn&apos;t load pricing from the store right now. Check your connection and try again, or enter your bill manually.
              </Text>
              <TouchableOpacity
                style={styles.retryButton}
                onPress={() => { setLoading(true); loadOfferings(); }}
              >
                <Text style={styles.retryButtonText}>Retry</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <View style={styles.options}>
              <TouchableOpacity
                style={[styles.optionCard, styles.optionCardPrimary]}
                onPress={() => handlePurchase(scanCreditPkg)}
                disabled={purchasing !== null}
              >
                {purchasing === scanCreditPkg.identifier ? (
                  <ActivityIndicator color="#3442C6" />
                ) : (
                  <View style={styles.optionRow}>
                    <View>
                      <Text style={styles.optionPrice}>
                        {priceDisplay}
                        <Text style={styles.optionPricePer}>/scan</Text>
                      </Text>
                      <Text style={styles.optionLabel}>Single Scan Credit</Text>
                    </View>
                    <Text style={styles.optionDetail}>One-time purchase</Text>
                  </View>
                )}
              </TouchableOpacity>
            </View>
          )}

          {hasOfferings && (
            <View style={styles.disclosure}>
              <Text style={styles.disclosureText}>
                Scan credits are one-time purchases and do not auto-renew. Payment is charged to
                your Apple ID account at confirmation of purchase.
              </Text>
              <View style={styles.legalLinks}>
                <TouchableOpacity onPress={() => Linking.openURL(TERMS_URL)}>
                  <Text style={styles.legalLink}>Terms of Service</Text>
                </TouchableOpacity>
                <Text style={styles.legalSep}>·</Text>
                <TouchableOpacity onPress={() => Linking.openURL(PRIVACY_URL)}>
                  <Text style={styles.legalLink}>Privacy Policy</Text>
                </TouchableOpacity>
              </View>
            </View>
          )}

          <TouchableOpacity style={styles.restoreButton} onPress={handleRestore}>
            <Text style={styles.restoreText}>Restore Purchases</Text>
          </TouchableOpacity>
        </ScrollView>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  safeArea: { flex: 1 },
  container: { paddingHorizontal: 24, paddingBottom: 40, paddingTop: 12 },
  closeButton: { alignSelf: 'flex-end', padding: 8 },
  header: { alignItems: 'center', marginTop: 8, marginBottom: 28 },
  iconContainer: {
    width: 84, height: 84, borderRadius: 42,
    backgroundColor: 'rgba(255,255,255,0.16)',
    justifyContent: 'center', alignItems: 'center', marginBottom: 16,
  },
  headerTitle: { fontSize: 28, fontWeight: '800', color: 'white', textAlign: 'center', marginBottom: 8 },
  headerSubtitle: { fontSize: 16, color: 'rgba(255,255,255,0.9)', textAlign: 'center', lineHeight: 22 },
  features: {
    backgroundColor: 'rgba(255,255,255,0.12)', borderRadius: 16,
    padding: 18, gap: 12, marginBottom: 24,
  },
  featureRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  featureText: { color: 'white', fontSize: 15, fontWeight: '500', flex: 1 },
  options: { gap: 12, marginBottom: 20 },
  optionCard: { backgroundColor: 'white', borderRadius: 16, padding: 18, minHeight: 74, justifyContent: 'center' },
  optionCardPrimary: { borderWidth: 2, borderColor: '#FFDF00' },
  optionRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  optionPrice: { fontSize: 24, fontWeight: '800', color: '#1E256E' },
  optionPricePer: { fontSize: 14, fontWeight: '600', color: '#5B6299' },
  optionLabel: { fontSize: 14, fontWeight: '600', color: '#3442C6', marginTop: 2 },
  optionDetail: { fontSize: 13, fontWeight: '600', color: '#5B6299' },
  unavailableBox: {
    backgroundColor: 'rgba(255,255,255,0.14)', borderRadius: 16,
    padding: 22, alignItems: 'center', gap: 10, marginBottom: 20,
  },
  unavailableTitle: { color: 'white', fontSize: 17, fontWeight: '700', textAlign: 'center' },
  unavailableSubtitle: { color: 'rgba(255,255,255,0.85)', fontSize: 14, textAlign: 'center', lineHeight: 20 },
  retryButton: { marginTop: 6, backgroundColor: 'white', paddingHorizontal: 24, paddingVertical: 10, borderRadius: 20 },
  retryButtonText: { color: '#3442C6', fontWeight: '700', fontSize: 15 },
  disclosure: { marginBottom: 16, gap: 8 },
  disclosureText: { color: 'rgba(255,255,255,0.75)', fontSize: 12, textAlign: 'center', lineHeight: 17 },
  legalLinks: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 10 },
  legalLink: { color: 'rgba(255,255,255,0.9)', fontSize: 12, textDecorationLine: 'underline' },
  legalSep: { color: 'rgba(255,255,255,0.6)', fontSize: 12 },
  restoreButton: { alignItems: 'center', paddingVertical: 12 },
  restoreText: { color: 'rgba(255,255,255,0.85)', fontSize: 14, fontWeight: '600' },
});
