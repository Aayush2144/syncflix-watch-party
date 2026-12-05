import React from 'react';
import { StyleSheet, Switch, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { BeatEnvelope } from '@syncflix/shared';
import { theme } from '../theme';

interface MusicSyncVisualizerProps {
  enabled: boolean;
  beat: BeatEnvelope | null;
  reducedMotion: boolean;
  tempoLock: boolean;
  onToggleTempoLock?: (val: boolean) => void;
}

export function MusicSyncVisualizer({
  enabled,
  beat,
  reducedMotion,
  tempoLock,
  onToggleTempoLock,
}: MusicSyncVisualizerProps) {
  if (!enabled) return null;

  const bands = beat?.bands?.length ? beat.bands : new Array(16).fill(0.15);
  const bpm = beat?.bpm ? Math.round(beat.bpm) : 0;
  const energy = beat?.energy ?? 0;
  const isOnset = Boolean(beat?.onset) && !reducedMotion;

  return (
    <View style={[styles.container, isOnset && styles.containerOnset]}>
      <View style={styles.headerRow}>
        <View style={styles.titleRow}>
          <View style={[styles.pulseDot, isOnset && styles.pulseDotActive]} />
          <Ionicons name="musical-notes" size={16} color={theme.colors.accentBright} />
          <Text style={styles.title}>MUSIC SYNC</Text>
          <View style={styles.bpmBadge}>
            <Text style={styles.bpmText}>{bpm > 0 ? `${bpm} BPM` : 'DETECTING BPM'}</Text>
          </View>
        </View>
        {onToggleTempoLock && (
          <View style={styles.tempoLockRow}>
            <Text style={styles.tempoLabel}>Tempo lock</Text>
            <Switch
              value={tempoLock}
              onValueChange={onToggleTempoLock}
              trackColor={{ false: '#2A2A35', true: theme.colors.accent }}
              thumbColor="#FFFFFF"
            />
          </View>
        )}
      </View>

      <View style={styles.barsRow} accessibilityLabel="Audio beat visualizer">
        {bands.slice(0, 16).map((level, idx) => {
          const clamped = reducedMotion
            ? 0.25 + (idx % 3) * 0.1
            : Math.max(0.12, Math.min(1, level + (isOnset ? 0.18 : 0)));
          return (
            <View
              key={idx}
              style={[
                styles.bar,
                {
                  height: Math.round(8 + clamped * 34),
                  backgroundColor:
                    clamped > 0.72
                      ? '#FFFFFF'
                      : clamped > 0.45
                      ? theme.colors.accentBright
                      : theme.colors.accent,
                  opacity: 0.5 + clamped * 0.5,
                },
              ]}
            />
          );
        })}
      </View>

      <View style={styles.footerRow}>
        <Text style={styles.metaText}>
          Energy {Math.round(energy * 100)}% • {reducedMotion ? 'Reduced motion active' : 'Live beat envelope'}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    backgroundColor: '#13131C',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: 'rgba(206, 17, 38, 0.35)',
    padding: 12,
    marginTop: 10,
  },
  containerOnset: {
    borderColor: theme.colors.accentBright,
    backgroundColor: '#1A1118',
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
    gap: 8,
    flexWrap: 'wrap',
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  pulseDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: theme.colors.textMuted,
  },
  pulseDotActive: {
    backgroundColor: theme.colors.accentBright,
  },
  title: {
    color: theme.colors.text,
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.8,
  },
  bpmBadge: {
    backgroundColor: theme.colors.accentSoft,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  bpmText: {
    color: theme.colors.accentBright,
    fontSize: 11,
    fontWeight: '700',
  },
  tempoLockRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  tempoLabel: {
    color: theme.colors.textSecondary,
    fontSize: 12,
    fontWeight: '500',
  },
  barsRow: {
    height: 46,
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    gap: 4,
    paddingHorizontal: 2,
  },
  bar: {
    flex: 1,
    borderRadius: 4,
  },
  footerRow: {
    marginTop: 8,
  },
  metaText: {
    color: theme.colors.textMuted,
    fontSize: 11,
  },
});
