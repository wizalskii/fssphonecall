import { useCallback, useEffect, useRef, useState } from 'react';
import type { ICECandidateData, VoiceDescription, VoiceTransport, WebRTCSignal } from '@fssphone/shared';
import socketService from '../services/socketService';
import { VoiceSession, requestRoutes } from '../services/voiceSession';
import { openMicrophone, routeToSavedSpeaker } from '../utils/audioSettings';

const SERVER_URL = import.meta.env.VITE_SERVER_URL || 'http://localhost:3001';

export async function getIceServers(): Promise<RTCIceServer[]> {
  const servers: RTCIceServer[] = [{ urls: 'stun:stun.cloudflare.com:3478' }];
  try {
    const res = await fetch(`${SERVER_URL}/turn-credentials`, {
      headers: { Authorization: `Bearer ${localStorage.getItem('fssphone_token')}` },
    });
    if (res.ok) {
      const { username, credential } = await res.json() as { username: string; credential: string };
      servers.push(
        { urls: 'turn:turn.cloudflare.com:3478?transport=udp', username, credential },
        { urls: 'turns:turn.cloudflare.com:5349?transport=tcp', username, credential },
      );
    }
  } catch {
    // Keep going without a relay
  }
  return servers;
}

interface UseWebRTCProps {
  isInitiator: boolean;
  onConnected: () => void;
  onFailed: () => void;
}

/** Call audio. The phones only use what this returns, so the voice service can be replaced later. */
export function useWebRTC({ isInitiator, onConnected, onFailed }: UseWebRTCProps) {
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const [isMuted, setIsMuted] = useState(false);
  const [isHeld, setIsHeld] = useState(false);
  useEffect(() => {
    const recoverOutput = () => { if (audioRef.current?.srcObject) void routeToSavedSpeaker(audioRef.current); };
    navigator.mediaDevices?.addEventListener('devicechange', recoverOutput);
    return () => navigator.mediaDevices?.removeEventListener('devicechange', recoverOutput);
  }, []);
  const [audioBlocked, setAudioBlocked] = useState(false);
  const [volume, setVolume] = useState(1);

  const audioRef = useRef<HTMLAudioElement>(null);
  const session = useRef<VoiceSession | null>(null);
  const warm = useRef<ReturnType<typeof requestRoutes> | undefined>(undefined);
  const prefetch = useCallback(() => { warm.current = requestRoutes(getIceServers); }, []);
  const muted = useRef(false);
  const callbacks = useRef({ onConnected, onFailed });
  callbacks.current = { onConnected, onFailed };

  /** Ends the audio and turns the mic off. Safe to call at any time. */
  const cleanup = useCallback(() => {
    session.current?.close();
    session.current = null;
    muted.current = false;
    setIsMuted(false);
    setIsHeld(false);
    setRemoteStream(null);
    setAudioBlocked(false);
  }, []);

  /** Starts a new call attempt with the mic open but silent. Returns false if the call has already ended. */
  const prepareMicrophone = useCallback(async (): Promise<boolean> => {
    cleanup();
    const current = new VoiceSession({
      isInitiator,
      openMicrophone,
      getIceServers,
      getConnectionId: () => socketService.connectionId,
      send: msg => socketService.send(msg),
      onRemoteStream: setRemoteStream,
      onConnected: () => callbacks.current.onConnected(),
      onFailed: () => callbacks.current.onFailed(),
    });
    session.current = current;
    try {
      const routes = warm.current;
      warm.current = undefined;
      return await current.prepareMicrophone(routes && Date.now() - routes.requestedAt < 30000 ? routes : undefined);
    } catch (err) {
      // If this attempt was already canceled, its error no longer matters
      if (session.current !== current) return false;
      cleanup();
      throw err;
    }
  }, [cleanup, isInitiator]);

  const startAudio = useCallback((remoteId: string, callId: string, transport?: VoiceTransport) => {
    void session.current?.start(remoteId, callId, transport);
  }, []);

  const toggleMute = useCallback(() => {
    if (!session.current) return;
    muted.current = !muted.current;
    session.current.setMuted(muted.current);
    setIsMuted(muted.current);
  }, []);

  /** On hold, neither side hears the other. */
  const setHeld = useCallback((held: boolean) => {
    session.current?.setHeld(held);
    setIsHeld(held);
  }, []);

  const playRemoteAudio = useCallback(async () => {
    const audio = audioRef.current;
    if (!audio?.srcObject) return;
    try {
      await audio.play();
      setAudioBlocked(false);
    } catch (err) {
      if ((err as DOMException).name === 'NotAllowedError') setAudioBlocked(true);
    }
  }, []);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.srcObject = remoteStream;
    if (remoteStream) void routeToSavedSpeaker(audio).then(playRemoteAudio);
  }, [remoteStream, playRemoteAudio]);

  useEffect(() => {
    if (audioRef.current) audioRef.current.volume = volume;
  }, [volume]);

  useEffect(() => {
    if (audioRef.current) audioRef.current.muted = isHeld;
  }, [isHeld, remoteStream]);

  useEffect(() => {
    const onOffer = (p: unknown) => void session.current?.handleSignal('webrtc:offer', p as WebRTCSignal);
    const onAnswer = (p: unknown) => void session.current?.handleSignal('webrtc:answer', p as WebRTCSignal);
    const onCandidate = (p: unknown) =>
      void session.current?.handleSignal('webrtc:ice-candidate', p as ICECandidateData);
    const onPublished = (p: unknown) => void session.current?.handleSignal('voice:published', p as VoiceDescription);
    const onSubscribe = (p: unknown) => void session.current?.handleSignal('voice:subscribe', p as VoiceDescription);
    const onVoiceFailed = (p: unknown) => session.current?.handleServerFailure((p as { callId: string }).callId);
    socketService.on('voice:published', onPublished);
    socketService.on('voice:subscribe', onSubscribe);
    socketService.on('voice:failed', onVoiceFailed);
    socketService.on('webrtc:offer', onOffer);
    socketService.on('webrtc:answer', onAnswer);
    socketService.on('webrtc:ice-candidate', onCandidate);
    return () => {
      socketService.off('voice:published', onPublished);
      socketService.off('voice:subscribe', onSubscribe);
      socketService.off('voice:failed', onVoiceFailed);
      socketService.off('webrtc:offer', onOffer);
      socketService.off('webrtc:answer', onAnswer);
      socketService.off('webrtc:ice-candidate', onCandidate);
      // Never leave the mic on after leaving the page
      session.current?.close();
      session.current = null;
    };
  }, []);

  return {
    audioRef, audioBlocked, playRemoteAudio,
    isMuted, toggleMute, setHeld,
    volume, setVolume,
    prefetch, prepareMicrophone, startAudio, cleanup,
  };
}
