import React, { useEffect, useRef, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { RoomMember } from '@syncflix/shared';
import { theme } from '../theme';

interface VoiceChatBarProps {
  userId: string;
  members: RoomMember[];
  incomingSignal: { from: string; signal: unknown } | null;
  onSendSignal: (to: string | undefined, signal: unknown) => void;
  onVoiceStateChange: (muted: boolean) => void;
}

export function VoiceChatBar({
  userId,
  members,
  incomingSignal,
  onSendSignal,
  onVoiceStateChange,
}: VoiceChatBarProps) {
  const [joinedVoice, setJoinedVoice] = useState(false);
  const [muted, setMuted] = useState(true);
  const [voiceNote, setVoiceNote] = useState<string | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const peersRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const audioElsRef = useRef<Map<string, HTMLAudioElement>>(new Map());

  const cleanupVoice = () => {
    for (const pc of peersRef.current.values()) {
      pc.close();
    }
    peersRef.current.clear();
    for (const audio of audioElsRef.current.values()) {
      audio.srcObject = null;
      audio.remove();
    }
    audioElsRef.current.clear();
    localStreamRef.current?.getTracks().forEach((t) => t.stop());
    localStreamRef.current = null;
    setJoinedVoice(false);
    setMuted(true);
    onVoiceStateChange(true);
  };

  useEffect(() => {
    return () => cleanupVoice();
  }, []);

  const createPeer = (remoteId: string, initiator: boolean) => {
    if (Platform.OS !== 'web' || typeof RTCPeerConnection === 'undefined') return null;
    let pc = peersRef.current.get(remoteId);
    if (pc) return pc;

    pc = new RTCPeerConnection({
      iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
    });
    peersRef.current.set(remoteId, pc);

    localStreamRef.current?.getTracks().forEach((track) => {
      pc?.addTrack(track, localStreamRef.current!);
    });

    pc.onicecandidate = (e) => {
      if (e.candidate) {
        onSendSignal(remoteId, { candidate: e.candidate });
      }
    };

    pc.ontrack = (e) => {
      const stream = e.streams[0];
      if (!stream) return;
      let audio = audioElsRef.current.get(remoteId);
      if (!audio) {
        audio = document.createElement('audio');
        audio.autoplay = true;
        audioElsRef.current.set(remoteId, audio);
      }
      audio.srcObject = stream;
    };

    if (initiator) {
      pc.createOffer()
        .then((offer) => pc!.setLocalDescription(offer).then(() => offer))
        .then((offer) => onSendSignal(remoteId, { sdp: offer }))
        .catch(() => {});
    }

    return pc;
  };

  useEffect(() => {
    if (!incomingSignal || !joinedVoice || Platform.OS !== 'web') return;
    const { from, signal } = incomingSignal;
    if (from === userId) return;

    const payload = signal as { sdp?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit };
    const pc = createPeer(from, false);
    if (!pc) return;

    if (payload.sdp) {
      void pc.setRemoteDescription(new RTCSessionDescription(payload.sdp)).then(async () => {
        if (payload.sdp?.type === 'offer') {
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          onSendSignal(from, { sdp: answer });
        }
      });
    } else if (payload.candidate) {
      void pc.addIceCandidate(new RTCIceCandidate(payload.candidate)).catch(() => {});
    }
  }, [incomingSignal, joinedVoice]);

  const toggleJoinVoice = async () => {
    setVoiceNote(null);
    if (joinedVoice) {
      cleanupVoice();
      return;
    }

    if (Platform.OS !== 'web') {
      setJoinedVoice(true);
      setMuted(false);
      onVoiceStateChange(false);
      setVoiceNote('Voice signaling active (native audio requires dev-client WebRTC build).');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      localStreamRef.current = stream;
      setJoinedVoice(true);
      setMuted(false);
      onVoiceStateChange(false);

      for (const m of members) {
        if (m.userId !== userId && !m.voiceMuted) {
          createPeer(m.userId, true);
        }
      }
    } catch {
      setVoiceNote('Microphone permission denied or unavailable.');
    }
  };

  const toggleMute = () => {
    const nextMuted = !muted;
    setMuted(nextMuted);
    localStreamRef.current?.getAudioTracks().forEach((t) => {
      t.enabled = !nextMuted;
    });
    onVoiceStateChange(nextMuted);
  };

  const activeSpeakers = members.filter((m) => !m.voiceMuted).length;

  return (
    <View style={styles.bar}>
      <View style={styles.left}>
        <Ionicons
          name={joinedVoice ? 'radio' : 'mic-off-outline'}
          size={16}
          color={joinedVoice ? theme.colors.success : theme.colors.textSecondary}
        />
        <View>
          <Text style={styles.title}>Voice Chat</Text>
          <Text style={styles.sub}>
            {activeSpeakers} active • {voiceNote || (joinedVoice ? 'Connected via WebRTC' : 'Tap to join voice')}
          </Text>
        </View>
      </View>

      <View style={styles.actions}>
        {joinedVoice && (
          <Pressable
            onPress={toggleMute}
            style={[styles.btn, muted ? styles.btnMuted : styles.btnLive]}
          >
            <Ionicons name={muted ? 'mic-off' : 'mic'} size={15} color="#FFF" />
            <Text style={styles.btnText}>{muted ? 'Muted' : 'Mic On'}</Text>
          </Pressable>
        )}
        <Pressable
          onPress={toggleJoinVoice}
          style={[styles.btn, joinedVoice ? styles.btnLeave : styles.btnJoin]}
        >
          <Text style={styles.btnText}>{joinedVoice ? 'Leave Voice' : 'Join Voice'}</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#14141E',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: theme.colors.border,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginTop: 10,
    gap: 10,
    flexWrap: 'wrap',
  },
  left: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
  },
  title: {
    color: '#FFF',
    fontSize: 13,
    fontWeight: '700',
  },
  sub: {
    color: theme.colors.textSecondary,
    fontSize: 11,
  },
  actions: {
    flexDirection: 'row',
    gap: 8,
  },
  btn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
  },
  btnJoin: {
    backgroundColor: theme.colors.accent,
  },
  btnLeave: {
    backgroundColor: '#2A2A36',
  },
  btnLive: {
    backgroundColor: '#15803D',
  },
  btnMuted: {
    backgroundColor: '#7F1D1D',
  },
  btnText: {
    color: '#FFF',
    fontSize: 12,
    fontWeight: '700',
  },
});
