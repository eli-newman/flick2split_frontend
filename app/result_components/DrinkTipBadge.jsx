import React, { useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { DRINK_TIP_JOKES, nextJokeIndex } from '../utils/drinkTipJokes';

/**
 * Small "Tip doesn't include drinks" pill with a rotating one-liner.
 * Tap it to see another joke.
 *
 * variant: 'card' (translucent white on the purple Add Tip card) or
 *          'light' (white card on the split screen).
 * showJoke: whether to show the joke line under the pill.
 */
export const DrinkTipBadge = ({ variant = 'card', showJoke = true, style }) => {
  const [jokeIndex, setJokeIndex] = useState(() => nextJokeIndex());
  const joke = DRINK_TIP_JOKES[jokeIndex] || DRINK_TIP_JOKES[0];
  const light = variant === 'light';

  return (
    <TouchableOpacity
      style={[styles.wrap, style]}
      onPress={() => setJokeIndex((i) => nextJokeIndex(i))}
      activeOpacity={0.75}
      accessibilityRole="button"
      accessibilityLabel={"Tip doesn't include drinks. Tap for another joke."}
    >
      <View style={[styles.pill, light && styles.pillLight]}>
        <Ionicons name="cafe-outline" size={13} color={light ? '#3442C6' : '#FFFFFF'} style={styles.icon} />
        <Text style={[styles.pillText, light && styles.pillTextLight]}>Tip doesn&apos;t include drinks</Text>
      </View>
      {showJoke && (
        <Text style={[styles.joke, light && styles.jokeLight]}>
          &quot;{joke.text}&quot;
          <Text style={[styles.tag, light && styles.tagLight]}>  — {joke.tag}</Text>
        </Text>
      )}
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  wrap: {
    alignItems: 'flex-start',
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 4,
    paddingHorizontal: 10,
    borderRadius: 999,
    backgroundColor: 'rgba(255, 255, 255, 0.18)',
    borderWidth: 1,
    borderColor: 'rgba(76, 222, 128, 0.7)',
  },
  pillLight: {
    backgroundColor: 'rgba(52, 66, 198, 0.08)',
    borderColor: 'rgba(76, 222, 128, 0.9)',
  },
  icon: {
    marginRight: 5,
  },
  pillText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
  pillTextLight: {
    color: '#3442C6',
  },
  joke: {
    marginTop: 6,
    color: 'rgba(255, 255, 255, 0.85)',
    fontSize: 12,
    fontStyle: 'italic',
    lineHeight: 16,
  },
  jokeLight: {
    color: '#555',
  },
  tag: {
    color: 'rgba(255, 255, 255, 0.65)',
    fontStyle: 'italic',
  },
  tagLight: {
    color: '#777',
  },
});

export default DrinkTipBadge;
