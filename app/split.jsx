import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  FlatList,
  Modal,
  ScrollView,
  Alert,
  Share,
  Animated,
  Easing,
  SafeAreaView,
  Switch
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useCurrencyConverter, CurrencyConverterButton, CurrencyConverterModal } from "./CurrencyConverter";
import { currencies } from './utils/currencies';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useAuth } from './config/AuthContext';
import { useRequireAuth } from './auth/SignUpSheetContext';
import { logEvent } from './utils/analytics';
import { collection, addDoc, setDoc, doc, updateDoc, serverTimestamp } from 'firebase/firestore';
import { db } from './config/firebase';
import { maybePromptForReview } from './utils/reviewPrompt';
import { computeGuestShares, billHasDrinks, isDrinkItem } from './utils/drinkTip';

// Import custom components
import Header from './split_components/Header';
import HelpModal from './split_components/HelpModal';
import GuestNameInput from './split_components/GuestNameInput';
import ItemSelection from './split_components/ItemSelection';
import SplitModal from './split_components/SplitModal';
import GuestSummary from './split_components/GuestSummary';
import CelebrationView from './split_components/CelebrationView';

// Import utility functions
import { 
  formatCurrency, 
  formatCurrencyAmount, 
  calculateSubtotal, 
  handleShare as shareDetails 
} from './split_components/text_message';

export default function SplitBill() {
  const router = useRouter();
  const params = useLocalSearchParams();
  const { user, userProfile } = useAuth();
  
  // Parse the bill data from params
  const [billData, setBillData] = useState(() => {
    if (!params.billData) return null;
    try { return JSON.parse(params.billData); } catch { return null; }
  });
  
  // State for the current guest
  const [guestName, setGuestName] = useState('');
  const [showNameInput, setShowNameInput] = useState(true);
  const [availableItems, setAvailableItems] = useState([]);
  const [selectedItems, setSelectedItems] = useState([]);
  const [previousGuests, setPreviousGuests] = useState([]);
  const [expandedGuest, setExpandedGuest] = useState(null);
  const [frequentGuests, setFrequentGuests] = useState([]);
  const [splitId, setSplitId] = useState(null);

  // State for split modal
  const [splitModalVisible, setSplitModalVisible] = useState(false);
  const [itemToSplit, setItemToSplit] = useState(null);
  const [splitCount, setSplitCount] = useState('2');
  const [helpVisible, setHelpVisible] = useState(false);
  
  // Track whether state was restored from AsyncStorage
  const restoredRef = useRef(false);

  // "No tip on drinks": ON by default. Only matters when the bill has drinks.
  const [noTipOnDrinks, setNoTipOnDrinks] = useState(true);
  // Firestore doc ids of the saved split, so later toggle/drink edits can update it
  const savedSplitRef = useRef(null);

  // Add animation values
  const celebrationScale = useRef(new Animated.Value(0)).current;
  const celebrationOpacity = useRef(new Animated.Value(0)).current;
  const confettiY = useRef(new Animated.Value(-100)).current;
  const confettiX = useRef(Array(20).fill().map(() => new Animated.Value(0))).current;
  
  // Currency conversion setup
  const {
    showCurrencyModal,
    setShowCurrencyModal,
    originalCurrency,
    setOriginalCurrency,
    targetCurrency, 
    setTargetCurrency,
    exchangeRate,
    showOriginalDropdown,
    setShowOriginalDropdown,
    showTargetDropdown,
    setShowTargetDropdown,
    originalSearchQuery,
    setOriginalSearchQuery,
    targetSearchQuery,
    setTargetSearchQuery,
    convertCurrency
  } = useCurrencyConverter(billData?.currency || 'USD');
  
  // Help modal toggle
  const toggleHelp = () => {
    setHelpVisible(!helpVisible);
  };

  // Save split progress to AsyncStorage whenever it changes
  const saveSplitProgress = useCallback(async (guests, available, selected, nameInput, name) => {
    try {
      await AsyncStorage.setItem('splitProgress', JSON.stringify({
        previousGuests: guests,
        availableItems: available,
        selectedItems: selected,
        showNameInput: nameInput,
        guestName: name,
        billDataKey: JSON.stringify(billData?.items),
      }));
    } catch (e) {
      // silent fail
    }
  }, [billData]);

  // Restore split progress and frequent guests on mount
  useEffect(() => {
    (async () => {
      try {
        const [saved, savedFrequent] = await Promise.all([
          AsyncStorage.getItem('splitProgress'),
          AsyncStorage.getItem('frequentGuests'),
        ]);
        if (savedFrequent) {
          const parsed = JSON.parse(savedFrequent);
          if (Array.isArray(parsed)) setFrequentGuests(parsed);
        }
        if (saved && billData) {
          const progress = JSON.parse(saved);
          // Only restore if it's the same bill
          if (progress.billDataKey === JSON.stringify(billData.items) && progress.previousGuests?.length > 0) {
            restoredRef.current = true;
            setPreviousGuests(progress.previousGuests);
            setAvailableItems(progress.availableItems);
            setSelectedItems(progress.selectedItems);
            setShowNameInput(progress.showNameInput);
            setGuestName(progress.guestName || '');
          }
        }
      } catch (e) {
        // silent fail, will initialize normally
      }
    })();
  }, []);

  // Save progress whenever guests change
  useEffect(() => {
    if (previousGuests.length > 0) {
      saveSplitProgress(previousGuests, availableItems, selectedItems, showNameInput, guestName);
    }
  }, [previousGuests, availableItems, selectedItems, showNameInput, guestName]);

  // Clear saved progress when split is complete (all items assigned)
  useEffect(() => {
    if (availableItems.length === 0 && previousGuests.length > 0) {
      AsyncStorage.removeItem('splitProgress');
    }
  }, [availableItems.length, previousGuests.length]);

  // Initialize available items from bill data and recalculate subtotal
  useEffect(() => {
    if (billData) {
      // Skip initialization if state was restored from AsyncStorage
      if (restoredRef.current) {
        restoredRef.current = false; // Reset so future billData changes work
        // Still recalculate subtotal if needed
        const recalculatedSubtotal = billData.items.reduce((sum, item) => sum + item.price, 0);
        if (billData.subtotal !== recalculatedSubtotal) {
          setBillData(prev => ({
            ...prev,
            subtotal: recalculatedSubtotal
          }));
        }
        return;
      }

      // Create expanded items array based on quantities
      let expandedItems = [];
      let recalculatedSubtotal = 0;

      billData.items.forEach((item, index) => {
        const quantity = parseInt(item.quantity) || 1;
        const pricePerItem = item.price / quantity;
        recalculatedSubtotal += item.price;

        for (let i = 0; i < quantity; i++) {
          expandedItems.push({
            ...item,
            is_drink: isDrinkItem(item),
            id: `item-${index}-${i}`,
            originalId: `item-${index}`,
            isSplit: false,
            splitPart: null,
            splitTotal: null,
            quantity: 1,
            price: pricePerItem
          });
        }
      });

      // Update available items without triggering a re-render of billData
      setAvailableItems(expandedItems);

      // Only update billData if subtotal has changed
      if (billData.subtotal !== recalculatedSubtotal) {
        setBillData(prev => ({
          ...prev,
          subtotal: recalculatedSubtotal
        }));
      }
    }
  }, [billData?.items]); // Only depend on billData.items
  
  const handleNextAfterName = () => {
    if (!guestName.trim()) {
      Alert.alert("Name Required", "Please enter a guest name to continue.");
      return;
    }
    
    // Check if the name already exists in previousGuests
    if (previousGuests.some(guest => guest.name.toLowerCase() === guestName.trim().toLowerCase())) {
      Alert.alert("Duplicate Name", "A guest with this name already exists. Please use a different name.");
      return;
    }
    
    setShowNameInput(false);
  };
  
  const toggleItemSelection = (itemId) => {
    const item = availableItems.find(item => item.id === itemId);
    
    if (selectedItems.some(i => i.id === itemId)) {
      // Remove from selected
      setSelectedItems(selectedItems.filter(i => i.id !== itemId));
    } else {
      // Add to selected
      setSelectedItems([...selectedItems, item]);
    }
  };
  
  const openSplitModal = (item) => {
    setItemToSplit(item);
    setSplitModalVisible(true);
  };
  
  const handleSplitItem = () => {
    const count = parseInt(splitCount);
    if (isNaN(count) || count < 2) {
      Alert.alert("Invalid Input", "Please enter a number greater than 1.");
      return;
    }
    
    // Remove the original item from available and selected items
    const updatedAvailable = availableItems.filter(item => item.id !== itemToSplit.id);
    const updatedSelected = selectedItems.filter(item => item.id !== itemToSplit.id);
    
    // Create split items
    const splitItems = [];
    const splitPrice = itemToSplit.price / count;
    
    for (let i = 1; i <= count; i++) {
      splitItems.push({
        ...itemToSplit,
        id: `${itemToSplit.id}-split-${i}`,
        originalId: itemToSplit.originalId,
        name: `${i}/${count} ${itemToSplit.name}`,
        price: splitPrice,
        isSplit: true,
        splitPart: i,
        splitTotal: count
      });
    }
    
    // Add split items to available items
    const insertIndex = updatedAvailable.findIndex(item => 
      item.originalId === itemToSplit.originalId && item.isSplit
    );
    
    if (insertIndex !== -1) {
      // Insert after the last split item from the same original
      let lastSplitIndex = insertIndex;
      while (
        lastSplitIndex + 1 < updatedAvailable.length && 
        updatedAvailable[lastSplitIndex + 1].originalId === itemToSplit.originalId &&
        updatedAvailable[lastSplitIndex + 1].isSplit
      ) {
        lastSplitIndex++;
      }
      updatedAvailable.splice(lastSplitIndex + 1, 0, ...splitItems);
    } else {
      // Insert at the position of the original item
      const originalIndex = availableItems.findIndex(item => item.id === itemToSplit.id);
      updatedAvailable.splice(originalIndex, 0, ...splitItems);
    }
    
    setAvailableItems(updatedAvailable);
    setSelectedItems(updatedSelected);
    setSplitModalVisible(false);
  };
  
  // Handle confirming items for current guest
  const confirmGuestItems = async () => {
    if (selectedItems.length === 0) {
      Alert.alert("No Items Selected", "Please select at least one item for this guest.");
      return;
    }
    
    // Create guest entry with their items; shares are computed for everyone below
    const newGuest = {
      name: guestName,
      items: selectedItems,
    };
    
    // Add guest to list and update available items
    const remainingItems = availableItems.filter(
      item => !selectedItems.some(selected => selected.id === item.id)
    );
    const allAssigned = remainingItems.length === 0;

    // Tax is proportional to each guest's subtotal. Tip is proportional to each
    // guest's non-drink items when "No tip on drinks" is on and the bill has drinks.
    const updatedGuests = computeGuestShares([...previousGuests, newGuest], billData, {
      noTipOnDrinks,
      allAssigned,
    });
    setPreviousGuests(updatedGuests);

    // Log split_started on first guest
    if (previousGuests.length === 0) {
      logEvent(user?.uid, 'split_started', {
        guest_count: 1,
        total_amount: billData?.total || 0,
      });
    }

    // When all items are assigned, log completion and save to Firestore
    if (remainingItems.length === 0) {
      logEvent(user?.uid, 'split_completed', {
        guest_count: updatedGuests.length,
        total_amount: billData?.total || 0,
      });
      if (user?.uid) {
        try {
          const guestSnapshot = updatedGuests.map(g => ({
            name: g.name,
            total: g.total,
            subtotal: g.subtotal,
            tax: g.tax,
            tip: g.tip,
            items: g.items.map(i => ({ name: i.name, price: i.price, is_drink: isDrinkItem(i) })),
          }));

          const docRef = await addDoc(collection(db, 'users', user.uid, 'splits'), {
            bill: {
              restaurant: billData?.restaurant || '',
              currency: billData?.currency || 'USD',
              total: billData?.total || 0,
            },
            guests: guestSnapshot,
            createdAt: serverTimestamp(),
          });

          const newSplitId = docRef.id;
          setSplitId(newSplitId);
          savedSplitRef.current = { id: newSplitId, uid: user.uid };

          // Write public summary (world-readable) for shareable guest link
          await setDoc(doc(db, 'publicSplits', newSplitId), {
            restaurant: billData?.restaurant || '',
            currency: billData?.currency || 'USD',
            guests: guestSnapshot,
            createdAt: serverTimestamp(),
          });
        } catch (e) {
          console.warn('[split-save] Firestore write failed', { uid: user?.uid, code: e?.code, message: e?.message });
        }
      }

      // Wait ~1.5s after the celebration animation kicks in before prompting
      // so we don't interrupt the success moment.
      setTimeout(() => {
        maybePromptForReview(user?.uid);
      }, 1500);

      // Persist guest names for quick-add in future splits (max 20, most recent first)
      try {
        const newNames = updatedGuests.map(g => g.name);
        const merged = [
          ...newNames,
          ...frequentGuests.filter(n => !newNames.includes(n)),
        ].slice(0, 20);
        setFrequentGuests(merged);
        await AsyncStorage.setItem('frequentGuests', JSON.stringify(merged));
      } catch {
        // silent
      }
    }

    // Reset for next guest
    setAvailableItems(remainingItems);
    setSelectedItems([]);
    setShowNameInput(true);
    setGuestName('');
  };
  
  // Does this bill have any drinks? (checks unassigned, selected and assigned items)
  const [drinksDetected, setDrinksDetected] = useState(false);
  useEffect(() => {
    const found = billHasDrinks(availableItems) ||
      billHasDrinks(selectedItems) ||
      previousGuests.some(g => billHasDrinks(g.items));
    if (found) setDrinksDetected(true);
  }, [availableItems, selectedItems, previousGuests]);
  // Stays visible once drinks were seen, so unmarking the last drink doesn't hide the toggle mid-split.
  const hasDrinks = drinksDetected;
  const splitComplete = availableItems.length === 0 && previousGuests.length > 0;

  const buildGuestSnapshot = (guests) => guests.map(g => ({
    name: g.name,
    total: g.total,
    subtotal: g.subtotal,
    tax: g.tax,
    tip: g.tip,
    items: g.items.map(i => ({ name: i.name, price: i.price, is_drink: isDrinkItem(i) })),
  }));

  // If the split was already saved and the user then changes the toggle or a
  // drink flag, keep the saved split (and its share link) in sync.
  const syncSavedSplit = async (guests, bill) => {
    const saved = savedSplitRef.current;
    if (!saved || !guests.length) return;
    try {
      const guestSnapshot = buildGuestSnapshot(guests);
      await updateDoc(doc(db, 'users', saved.uid, 'splits', saved.id), {
        guests: guestSnapshot,
        noTipOnDrinks: !!noTipOnDrinks && billHasDrinks(bill?.items),
      });
      await setDoc(doc(db, 'publicSplits', saved.id), { guests: guestSnapshot }, { merge: true });
    } catch (e) {
      console.warn('[split-save] Firestore update failed', { code: e?.code, message: e?.message });
    }
  };

  // Recompute every guest's shares with a (possibly changed) bill or toggle.
  const recomputeGuests = (guests, bill, excludeDrinks, allAssigned) =>
    computeGuestShares(guests, bill, { noTipOnDrinks: excludeDrinks, allAssigned });

  const handleToggleNoTipOnDrinks = (value) => {
    setNoTipOnDrinks(value);
    if (previousGuests.length > 0) {
      const updated = recomputeGuests(previousGuests, billData, value, splitComplete);
      setPreviousGuests(updated);
      if (splitComplete) syncSavedSplit(updated, billData);
    }
    logEvent(user?.uid, 'no_tip_on_drinks_toggled', { enabled: value });
  };

  // Flip the drink flag on an item (and all its copies/split parts).
  const toggleItemDrink = (item) => {
    const key = item.originalId;
    const next = !isDrinkItem(item);
    const flip = (i) => (i.originalId === key ? { ...i, is_drink: next } : i);

    setAvailableItems(prev => prev.map(flip));
    setSelectedItems(prev => prev.map(flip));



    if (previousGuests.length > 0) {
      const flippedGuests = previousGuests.map(g => ({ ...g, items: (g.items || []).map(flip) }));
      const updated = recomputeGuests(flippedGuests, billData, noTipOnDrinks, splitComplete);
      setPreviousGuests(updated);
      if (splitComplete) syncSavedSplit(updated, billData);
    }
  };

  const toggleGuestDetails = (index) => {
    if (expandedGuest === index) {
      setExpandedGuest(null);
    } else {
      setExpandedGuest(index);
    }
  };
  
  // Format guest details for sharing
  const requireAuth = useRequireAuth();
  const handleShare = async () => {
    requireAuth(
      () => shareDetails(
        previousGuests,
        billData,
        targetCurrency,
        originalCurrency,
        exchangeRate,
        Share,
        userProfile?.venmoUsername,
        splitId,
      ),
      {
        surface: 'post_split_share',
        title: 'Share this split with your friends',
        subtitle: 'Sign up to send everyone their share and keep this split in your history.',
      },
    );
  };
  
  // Reset currency conversion
  const handleReset = () => {
    // Reset to original currency and clear target currency
    setOriginalCurrency(billData?.currency || 'USD');
    setTargetCurrency(null);
    
    // Reset any search queries
    setOriginalSearchQuery('');
    setTargetSearchQuery('');
    
    // Show brief confirmation
    Alert.alert('Reset Complete', 'Currency conversion has been reset', [
      { text: 'OK', style: 'default' }
    ], { cancelable: true });
  };
  
  // Add animation function
  const playCelebrationAnimation = () => {
    // Reset animation values
    celebrationScale.setValue(0);
    celebrationOpacity.setValue(0);
    confettiY.setValue(-100);
    confettiX.forEach(x => x.setValue(Math.random() * 300 - 150));
    
    // Play animations
    Animated.parallel([
      Animated.timing(celebrationScale, {
        toValue: 1,
        duration: 600,
        useNativeDriver: true,
        easing: Easing.elastic(1.2),
      }),
      Animated.timing(celebrationOpacity, {
        toValue: 1,
        duration: 400,
        useNativeDriver: true,
      }),
      Animated.timing(confettiY, {
        toValue: 400,
        duration: 2000,
        useNativeDriver: true,
      }),
      ...confettiX.map(x => 
        Animated.sequence([
          Animated.delay(Math.random() * 500),
          Animated.timing(x, {
            toValue: Math.random() * 100 - 50,
            duration: 2000,
            useNativeDriver: true,
            easing: Easing.bezier(0.25, 0.1, 0.25, 1),
          })
        ])
      )
    ]).start();
  };
  
  // Trigger animation when all items are assigned
  useEffect(() => {
    if (availableItems.length === 0 && previousGuests.length > 0) {
      playCelebrationAnimation();
    }
  }, [availableItems.length, previousGuests.length]);
  
  if (!billData) {
    return (
      <View style={styles.container}>
        <StatusBar style="light" />
        <Text style={styles.errorText}>No bill data available</Text>
        <TouchableOpacity 
          style={styles.backButton}
          onPress={() => router.replace("/")}
        >
          <Text style={styles.backButtonText}>Go Back</Text>
        </TouchableOpacity>
      </View>
    );
  }

  return (
    <>
      <LinearGradient
        colors={['#3442C6', '#5B42E8', '#7451FB', '#8360FF']}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={StyleSheet.absoluteFillObject}
      />
      <SafeAreaView style={styles.safeArea}>
        <View style={styles.container}>
          <StatusBar style="light" />
          
          {/* Header Component */}
          <Header 
            title="Split Bill" 
            onBackPress={() => router.back()} 
            onHelpPress={() => setHelpVisible(true)} 
          />

          {/* Help Modal */}
          <HelpModal 
            visible={helpVisible} 
            onClose={() => setHelpVisible(false)} 
          />

          <ScrollView style={styles.content}>
            {hasDrinks && (billData.tip || 0) > 0 && (
              <View style={styles.drinkToggleCard}>
                <View style={styles.drinkToggleTextWrap}>
                  <View style={styles.drinkToggleTitleRow}>
                    <Ionicons name="cafe" size={18} color="#3442C6" style={styles.drinkToggleIcon} />
                    <Text style={styles.drinkToggleTitle}>No tip on drinks</Text>
                  </View>
                  <Text style={styles.drinkToggleSubtitle}>
                    {noTipOnDrinks
                      ? 'Tip is split by food only. Tap the cup on an item to mark or unmark a drink.'
                      : 'Tip is split across everything, drinks included.'}
                  </Text>
                </View>
                <Switch
                  value={noTipOnDrinks}
                  onValueChange={handleToggleNoTipOnDrinks}
                  trackColor={{ false: '#D1D5DB', true: '#4CDE80' }}
                  thumbColor="#FFFFFF"
                  ios_backgroundColor="#D1D5DB"
                  accessibilityLabel="No tip on drinks"
                />
              </View>
            )}

            {availableItems.length > 0 ? (
              // Show guest name input or item selection only if there are items left
              showNameInput ? (
                <GuestNameInput
                  guestName={guestName}
                  setGuestName={setGuestName}
                  onNext={handleNextAfterName}
                  frequentGuests={frequentGuests}
                  existingGuests={previousGuests.map(g => g.name)}
                />
              ) : (
                <ItemSelection 
                  guestName={guestName}
                  availableItems={availableItems}
                  selectedItems={selectedItems}
                  onItemSelect={toggleItemSelection}
                  onSplitItem={openSplitModal}
                  onConfirm={confirmGuestItems}
                  onToggleDrink={toggleItemDrink}
                  formatCurrency={(price) => formatCurrency(price)}
                />
              )
            ) : (
              // Animated celebration card when all items are assigned
              <CelebrationView 
                celebrationScale={celebrationScale}
                celebrationOpacity={celebrationOpacity}
                confettiY={confettiY}
                confettiX={confettiX}
                onShare={handleShare}
                onShowCurrencyModal={() => setShowCurrencyModal(true)}
                onReset={handleReset}
                targetCurrency={targetCurrency}
                originalCurrency={originalCurrency}
              />
            )}
            
            {/* Previous Guests Summary - always show this section */}
            {previousGuests.length > 0 && (
              <GuestSummary 
                guests={previousGuests}
                expandedGuest={expandedGuest}
                toggleGuestDetails={toggleGuestDetails}
                formatCurrencyAmount={(amount) => formatCurrencyAmount(
                  amount, 
                  targetCurrency, 
                  originalCurrency, 
                  billData
                )}
                originalCurrency={originalCurrency}
                targetCurrency={targetCurrency}
                exchangeRate={exchangeRate}
                onToggleDrink={toggleItemDrink}
              />
            )}
          </ScrollView>
          
          {/* Split Modal */}
          <SplitModal 
            visible={splitModalVisible}
            onClose={() => setSplitModalVisible(false)}
            splitCount={splitCount}
            setSplitCount={setSplitCount}
            onConfirm={handleSplitItem}
          />
          
          {/* Currency Converter Modal */}
          <CurrencyConverterModal
            visible={showCurrencyModal}
            onClose={() => setShowCurrencyModal(false)}
            originalCurrency={originalCurrency}
            onOriginalCurrencySelect={setOriginalCurrency}
            targetCurrency={targetCurrency}
            onTargetCurrencySelect={setTargetCurrency}
            onConvert={convertCurrency}
            showOriginalDropdown={showOriginalDropdown}
            setShowOriginalDropdown={setShowOriginalDropdown}
            showTargetDropdown={showTargetDropdown}
            setShowTargetDropdown={setShowTargetDropdown}
            originalSearchQuery={originalSearchQuery}
            setOriginalSearchQuery={setOriginalSearchQuery}
            targetSearchQuery={targetSearchQuery}
            setTargetSearchQuery={setTargetSearchQuery}
          />
        </View>
      </SafeAreaView>
    </>
  );
}

const styles = StyleSheet.create({
  drinkToggleCard: {
    backgroundColor: 'white',
    borderRadius: 16,
    paddingVertical: 12,
    paddingHorizontal: 16,
    marginBottom: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.1,
    shadowRadius: 8,
    elevation: 5,
  },
  drinkToggleTextWrap: {
    flex: 1,
    marginRight: 12,
  },
  drinkToggleTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  drinkToggleIcon: {
    marginRight: 6,
  },
  drinkToggleTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#3442C6',
  },
  drinkToggleSubtitle: {
    fontSize: 12,
    color: '#666',
    marginTop: 3,
    lineHeight: 16,
  },
  safeArea: {
    flex: 1,
  },
  container: {
    flex: 1,
    backgroundColor: 'transparent',
    paddingTop: 30,
  },
  backgroundElements: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: -1,
  },
  header: {
    paddingHorizontal: 20,
    marginBottom: 15,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
    paddingTop: 0,
    height: 40,
  },
  backButtonSmall: {
    position: 'absolute',
    left: 20,
    padding: 5,
    zIndex: 1,
  },
  helpButton: {
    position: 'absolute',
    right: 20,
    padding: 5,
    zIndex: 1,
  },
  title: {
    fontSize: 24,
    fontWeight: '700',
    color: 'white',
    textAlign: 'center',
  },
  content: {
    paddingHorizontal: 20,
  },
  card: {
    backgroundColor: 'white',
    borderRadius: 20,
    padding: 20,
    marginBottom: 20,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.1,
    shadowRadius: 8,
    elevation: 5,
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: '#3442C6',
    marginBottom: 15,
  },
  nameInput: {
    borderWidth: 1,
    borderColor: '#ddd',
    borderRadius: 8,
    padding: 12,
    fontSize: 16,
    marginBottom: 20,
  },
  nextButton: {
    backgroundColor: '#3442C6',
    paddingVertical: 14,
    borderRadius: 30,
    alignItems: 'center',
  },
  nextButtonText: {
    color: 'white',
    fontWeight: '700',
    fontSize: 16,
  },
  itemsList: {
    marginBottom: 20,
  },
  itemRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 12,
    paddingHorizontal: 15,
    backgroundColor: '#f8f8f8',
    borderRadius: 8,
    marginBottom: 10,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.1,
    shadowRadius: 2,
    elevation: 2,
    alignItems: 'center',
  },
  selectedItem: {
    backgroundColor: 'rgba(76, 222, 128, 0.15)',
    borderLeftWidth: 4,
    borderLeftColor: '#4CDE80',
  },
  itemNameContainer: {
    flex: 2,
    flexDirection: 'row',
    alignItems: 'center',
  },
  itemName: {
    color: '#333',
    flex: 1,
  },
  checkmark: {
    marginLeft: 8,
  },
  itemPriceContainer: {
    flex: 1,
    flexDirection: 'row',
    justifyContent: 'flex-end',
    alignItems: 'center',
  },
  itemPrice: {
    color: '#333',
    fontWeight: '500',
  },
  splitButton: {
    padding: 8,
    marginLeft: 8,
  },
  buttonContainer: {
    marginTop: 10,
  },
  confirmButton: {
    backgroundColor: '#4CDE80',
    paddingVertical: 14,
    borderRadius: 30,
    alignItems: 'center',
  },
  confirmButtonText: {
    color: 'white',
    fontWeight: '700',
    fontSize: 16,
  },
  noItemsText: {
    textAlign: 'center',
    color: '#666',
    marginVertical: 20,
    fontStyle: 'italic',
  },
  guestSummary: {
    marginBottom: 15,
    borderWidth: 1,
    borderColor: '#f0f0f0',
    borderRadius: 8,
    overflow: 'hidden',
  },
  guestSummaryHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 12,
    paddingHorizontal: 15,
    backgroundColor: '#f9f9f9',
    alignItems: 'center',
  },
  guestName: {
    fontWeight: '600',
    color: '#333',
  },
  guestTotalContainer: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  guestTotal: {
    color: '#3442C6',
    fontWeight: '600',
    marginRight: 5,
  },
  guestDetails: {
    padding: 15,
    backgroundColor: 'white',
  },
  guestItemRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 6,
  },
  guestItemName: {
    color: '#666',
  },
  guestItemPrice: {
    color: '#666',
  },
  guestItemTotal: {
    fontWeight: '600',
    color: '#333',
    marginTop: 5,
  },
  guestItemTotalPrice: {
    fontWeight: '600',
    color: '#3442C6',
    marginTop: 5,
  },
  guestItemDivider: {
    height: 1,
    backgroundColor: '#f0f0f0',
    marginVertical: 10,
  },
  guestItemSubtotal: {
    fontWeight: '600',
    color: '#333',
  },
  guestItemSubtotalPrice: {
    fontWeight: '600',
    color: '#3442C6',
  },
  modalOverlay: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: 'rgba(0, 0, 0, 0.7)',
    padding: 20,
  },
  modalContent: {
    backgroundColor: 'white',
    padding: 30,
    borderRadius: 20,
    width: '90%',
    maxWidth: 400,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.3,
    shadowRadius: 20,
    elevation: 10,
  },
  modalTitle: {
    fontSize: 24,
    fontWeight: 'bold',
    marginBottom: 25,
    color: '#3442C6',
    textAlign: 'center',
  },
  helpSection: {
    marginBottom: 22,
    width: '100%',
  },
  helpSectionTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    marginBottom: 8,
    color: '#3442C6',
  },
  helpText: {
    fontSize: 16,
    lineHeight: 22,
    color: '#444',
  },
  closeButton: {
    backgroundColor: '#3442C6',
    paddingVertical: 14,
    paddingHorizontal: 40,
    borderRadius: 30,
    marginTop: 20,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.2,
    shadowRadius: 8,
    elevation: 5,
  },
  closeButtonText: {
    color: 'white',
    fontWeight: 'bold',
    fontSize: 16,
    textAlign: 'center',
  },
  splitInput: {
    borderWidth: 1,
    borderColor: '#ddd',
    borderRadius: 8,
    padding: 12,
    fontSize: 18,
    width: '50%',
    textAlign: 'center',
    marginBottom: 20,
  },
  modalButtons: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    width: '100%',
  },
  modalCancelButton: {
    paddingVertical: 12,
    paddingHorizontal: 20,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#ddd',
    flex: 1,
    marginRight: 10,
    alignItems: 'center',
  },
  modalCancelText: {
    color: '#666',
  },
  modalConfirmButton: {
    backgroundColor: '#3442C6',
    paddingVertical: 12,
    paddingHorizontal: 20,
    borderRadius: 8,
    flex: 1,
    marginLeft: 10,
    alignItems: 'center',
  },
  modalConfirmText: {
    color: 'white',
    fontWeight: '600',
  },
  backButton: {
    backgroundColor: 'white',
    paddingVertical: 16,
    paddingHorizontal: 40,
    borderRadius: 30,
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.2,
    shadowRadius: 8,
    elevation: 5,
  },
  backButtonText: {
    color: '#3442C6',
    fontWeight: '700',
    fontSize: 18,
  },
  errorText: {
    color: 'white',
    fontSize: 18,
    textAlign: 'center',
    marginBottom: 20,
    paddingHorizontal: 30,
  },
  completionText: {
    textAlign: 'center',
    color: '#666',
    marginVertical: 20,
    fontStyle: 'italic',
  },
  shareButton: {
    width: '100%',
    marginTop: 20,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 8,
    borderRadius: 30,
  },
  shareButtonGradient: {
    flexDirection: 'row',
    paddingVertical: 16,
    borderRadius: 30,
    alignItems: 'center',
    justifyContent: 'center',
  },
  shareIcon: {
    marginRight: 10,
  },
  shareButtonText: {
    color: 'white',
    fontWeight: '700',
    fontSize: 18,
  },
  currencyButtonsContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 15,
  },
  currencyConverterButton: {
    backgroundColor: "#8360FF", // Purple color matching gradient
    borderRadius: 25,
    padding: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.2,
    shadowRadius: 4,
    elevation: 3,
    flex: 1,
  },
  resetIconButton: {
    backgroundColor: "white",
    borderRadius: 30,
    width: 50,
    height: 50,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 10,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.2,
    shadowRadius: 3,
    elevation: 2,
  },
  currencyIcon: {
    marginRight: 8,
  },
  currencyButtonText: {
    fontSize: 16,
    fontWeight: "600",
    color: "white",
  },
  conversionActiveContainer: {
    marginTop: 15,
    alignItems: 'center',
  },
  currencyBadge: {
    backgroundColor: 'rgba(52, 66, 198, 0.15)',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 20,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: 'rgba(52, 66, 198, 0.3)',
  },
  currencyBadgeText: {
    color: 'white',
    fontWeight: '600',
    fontSize: 15,
  },
  conversionInfoBox: {
    backgroundColor: 'rgba(52, 66, 198, 0.05)',
    borderRadius: 8,
    padding: 12,
    marginBottom: 15,
    borderLeftWidth: 3,
    borderLeftColor: '#3442C6',
  },
  conversionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 4,
  },
  conversionTitle: {
    fontSize: 14,
    fontWeight: '600',
    color: '#3442C6',
  },
  conversionText: {
    fontSize: 13,
    color: '#666',
  },
  celebrationContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    width: '100%',
    height: 200,
    marginBottom: 20,
    overflow: 'hidden',
  },
  confetti: {
    position: 'absolute',
    width: 15,
    height: 15,
    borderRadius: 3,
    top: 0,
    left: '50%',
    zIndex: 1,
  },
  successCircle: {
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: '#4CDE80',
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 6,
    elevation: 8,
    borderWidth: 4,
    borderColor: 'white',
    marginBottom: 20,
  },
}); 

