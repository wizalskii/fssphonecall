import { useCallback, useEffect, useRef, useState } from 'react';
import type { ICECandidateData, VoiceDescription, VoiceTransport, WebRTCSignal } from '@fssphone/shared';
import socketService from '../services/socketService';
import { requestRoutes, VoiceSession } from '../services/voiceSession';
import { openMicrophone, routeToSavedSpeaker } from '../utils/audioSettings';
import { getIceServers } from './useWebRTC';

interface Line {
  session: VoiceSession;
  audio: HTMLAudioElement;
  /** Settles once the mic is open. False if the call ended first. */
  opened: Promise<boolean>;
  held: boolean;
}

interface UseVoiceLinesProps {
  onConnected: (callId: string) => void;
  onFailed: (callId: string) => void;
}

/**
 * Call audio for the desk phone, which can have several calls at once. Each call gets
 * its own voice session and speaker, so a call on hold stays connected but silent in
 * both directions.
 */
export function useVoiceLines({ onConnected, onFailed }: UseVoiceLinesProps) {
  const lines = useRef(new Map<string, Line>());
  const ringingRoutes = useRef(new Map<string, ReturnType<typeof requestRoutes>>());
  const muted = useRef(false);
  const volumeRef = useRef(1);
  const [isMuted, setIsMuted] = useState(false);
  useEffect(() => {
    const recoverOutput = () => { for (const line of lines.current.values()) void routeToSavedSpeaker(line.audio); };
    navigator.mediaDevices?.addEventListener('devicechange', recoverOutput);
    return () => navigator.mediaDevices?.removeEventListener('devicechange', recoverOutput);
  }, []);
  const [audioBlocked, setAudioBlocked] = useState(false);
  const [volume, setVolumeState] = useState(1);
  const callbacks = useRef({ onConnected, onFailed });
  callbacks.current = { onConnected, onFailed };

  const play = useCallback(async (audio: HTMLAudioElement) => {
    if (!audio.srcObject) return;
    try {
      await audio.play();
    } catch (err) {
      if ((err as DOMException).name === 'NotAllowedError') setAudioBlocked(true);
    }
  }, []);

  /** Ends one call's audio and turns its mic off. Safe to call at any time. */
  const close = useCallback((callId: string) => {
    const line = lines.current.get(callId);
    if (!line) return;
    lines.current.delete(callId);
    line.session.close();
    line.audio.pause();
    line.audio.srcObject = null;
    if (lines.current.size === 0) {
      muted.current = false;
      setIsMuted(false);
      setAudioBlocked(false);
    }
  }, []);

  /** Closes every call that isn't in the list, so no mic outlives its call. */
  const keepOnly = useCallback((callIds: string[], ringingIds: string[]) => {
    // Use ringing time for the relay lookup. Never request the mic before Answer.
    const routes = ringingRoutes.current;
    for (const id of routes.keys()) if (!ringingIds.includes(id)) routes.delete(id);
    for (const id of ringingIds) {
      if (!routes.has(id)) routes.set(id, requestRoutes(getIceServers));
    }
    for (const callId of [...lines.current.keys()]) {
      if (!callIds.includes(callId)) close(callId);
    }
  }, [close]);

  /** Opens the mic for a call, silent until the call connects. Returns false if the call ended while waiting. */
  const open = useCallback((callId: string): Promise<boolean> => {
    close(callId);
    const audio = new Audio();
    audio.autoplay = true;
    audio.volume = volumeRef.current;
    const session = new VoiceSession({
      isInitiator: false,
      openMicrophone,
      getIceServers,
      getConnectionId: () => socketService.connectionId,
      send: msg => socketService.send(msg),
      onRemoteStream: stream => {
        audio.srcObject = stream;
        void routeToSavedSpeaker(audio).then(() => play(audio));
      },
      onConnected: () => callbacks.current.onConnected(callId),
      onFailed: () => callbacks.current.onFailed(callId),
    });
    session.setMuted(muted.current);
    const prefetched = ringingRoutes.current.get(callId);
    ringingRoutes.current.delete(callId);
    const opened = session.prepareMicrophone(prefetched).catch(err => {
      // If this attempt was already replaced or closed, its error no longer matters
      if (lines.current.get(callId)?.session !== session) return false;
      close(callId);
      throw err;
    });
    lines.current.set(callId, { session, audio, opened, held: false });
    return opened;
  }, [close, play]);

  /** Connects a call's audio once its mic is open. */
  const start = useCallback((callId: string, remoteId: string, transport?: VoiceTransport) => {
    const line = lines.current.get(callId);
    if (!line) return;
    void line.opened.then(ready => {
      if (ready && lines.current.get(callId) === line) void line.session.start(remoteId, callId, transport);
    }, () => {});
  }, []);

  const setHeld = useCallback((callId: string, held: boolean) => {
    const line = lines.current.get(callId);
    if (!line) return;
    line.held = held;
    line.session.setHeld(held);
    line.audio.muted = held;
  }, []);

  const toggleMute = useCallback(() => {
    if (lines.current.size === 0) return;
    muted.current = !muted.current;
    for (const line of lines.current.values()) line.session.setMuted(muted.current);
    setIsMuted(muted.current);
  }, []);

  const setVolume = useCallback((next: number) => {
    volumeRef.current = next;
    for (const line of lines.current.values()) line.audio.volume = next;
    setVolumeState(next);
  }, []);

  const playRemoteAudio = useCallback(async () => {
    setAudioBlocked(false);
    for (const line of lines.current.values()) await play(line.audio);
  }, [play]);

  useEffect(() => {
    const all = lines.current;
    const route = <P extends { callId: string }>(handle: (line: Line, payload: P) => void) =>
      (payload: unknown) => {
        const line = all.get((payload as P).callId);
        if (line) handle(line, payload as P);
      };
    const handlers = {
      'webrtc:offer': route<WebRTCSignal>((line, p) => void line.session.handleSignal('webrtc:offer', p)),
      'webrtc:answer': route<WebRTCSignal>((line, p) => void line.session.handleSignal('webrtc:answer', p)),
      'webrtc:ice-candidate': route<ICECandidateData>((line, p) => void line.session.handleSignal('webrtc:ice-candidate', p)),
      'voice:published': route<VoiceDescription>((line, p) => void line.session.handleSignal('voice:published', p)),
      'voice:subscribe': route<VoiceDescription>((line, p) => void line.session.handleSignal('voice:subscribe', p)),
      'voice:failed': route<{ callId: string }>((line, p) => line.session.handleServerFailure(p.callId)),
    };
    for (const [type, handler] of Object.entries(handlers)) socketService.on(type, handler);
    return () => {
      for (const [type, handler] of Object.entries(handlers)) socketService.off(type, handler);
      // Never leave a mic on after leaving the page
      for (const line of all.values()) {
        line.session.close();
        line.audio.srcObject = null;
      }
      all.clear();
    };
  }, []);

  return {
    open, start, setHeld, close, keepOnly,
    isMuted, toggleMute,
    audioBlocked, playRemoteAudio,
    volume, setVolume,
  };
}
