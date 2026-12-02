import { useCallback, useEffect } from 'react';
import type { Call, Controller, ErrorPayload } from '@fssphone/shared';
import socketService from '../services/socketService';
import { describeMicError } from '../utils/audioSettings';
import { deskReducer, initialDeskState, type DeskPhase } from '../utils/callState';
import { enableSounds, setToneVolume, startOfficeRing, stopTones } from '../utils/phoneSounds';
import { useSocket } from './useSocket';
import { useSyncReducer } from './useSyncReducer';
import { useWebRTC } from './useWebRTC';

const NOTICE_MS = 5000;
/** How long to wait for the server to confirm a sign-on before giving up. */
const SIGN_ON_TIMEOUT_MS = 10_000;

/** Tells the server this call is over. Unanswered calls are declined instead of hung up. */
function leaveCall(callId: string, phase: DeskPhase) {
  // While answering, the server may already have connected the call. Hanging up works either way.
  socketService.send({ type: phase === 'incoming' ? 'call:reject' : 'call:hangup', payload: { callId } });
}

export function useControllerPhone() {
  const { isConnected } = useSocket();
  const { state, ref, dispatch } = useSyncReducer(deskReducer, initialDeskState);

  const endCall = useCallback((text: string) => {
    const { call, phase } = ref.current;
    if (call && dispatch({ type: 'ended', callId: call.id, text })) leaveCall(call.id, phase);
  }, [dispatch, ref]);

  const voice = useWebRTC({
    isInitiator: false,
    onConnected: () => dispatch({ type: 'audio-connected' }),
    onFailed: () => endCall('Call Failed'),
  });
  const { prepareMicrophone, startAudio, cleanup, volume } = voice;

  const register = useCallback(() => {
    socketService.send({ type: 'controller:register', payload: { callsign: ref.current.position } });
  }, [ref]);

  const goOnline = useCallback((position: string) => {
    enableSounds();
    if (dispatch({ type: 'go-online', position })) register();
  }, [dispatch, register]);

  const goOffline = useCallback(() => {
    const { call, phase } = ref.current;
    if (!dispatch({ type: 'go-offline' })) return;
    if (call) leaveCall(call.id, phase);
    socketService.send({ type: 'controller:unregister' });
  }, [dispatch, ref]);

  const answer = useCallback(async () => {
    const callId = ref.current.call?.id;
    if (!callId || !dispatch({ type: 'answer' })) return;
    try {
      if (!await prepareMicrophone()) return;
    } catch (err) {
      dispatch({ type: 'mic-failed', callId, text: describeMicError(err) });
      return;
    }
    if (ref.current.phase === 'answering' && ref.current.call?.id === callId) {
      socketService.send({ type: 'call:answer', payload: { callId } });
    }
  }, [dispatch, prepareMicrophone, ref]);

  useEffect(() => {
    const onUpdated = (payload: unknown) => {
      if ((payload as Controller).connectionId !== socketService.connectionId) return;
      // The server confirmed a sign-on that was already canceled
      if (ref.current.phase === 'offline') return;
      dispatch({ type: 'registered' });
    };
    const onIncoming = (payload: unknown) => {
      const { id, pilotCid } = payload as Call;
      if (!dispatch({ type: 'incoming', call: { id, cid: pilotCid } })) {
        socketService.send({ type: 'call:reject', payload: { callId: id } });
      }
    };
    const onEstablished = (payload: unknown) => {
      const { id, pilotConnectionId, voice: transport } = payload as Call;
      if (dispatch({ type: 'established', callId: id })) startAudio(pilotConnectionId, id, transport);
      else socketService.send({ type: 'call:hangup', payload: { callId: id } });
    };
    const onEnded = (payload: unknown) => {
      dispatch({ type: 'ended', callId: (payload as { callId: string }).callId, text: 'Call Ended' });
    };
    const onError = (payload: unknown) => {
      const { code, message } = payload as ErrorPayload;
      dispatch({ type: 'server-error', code, message });
    };

    socketService.on('controller:updated', onUpdated);
    socketService.on('call:incoming', onIncoming);
    socketService.on('call:established', onEstablished);
    socketService.on('call:ended', onEnded);
    socketService.on('error', onError);
    const stopWatching = socketService.onConnectionChange(connected => {
      if (!connected) dispatch({ type: 'disconnected' });
      else if (ref.current.phase === 'registering') register();
    });

    return () => {
      socketService.off('controller:updated', onUpdated);
      socketService.off('call:incoming', onIncoming);
      socketService.off('call:established', onEstablished);
      socketService.off('call:ended', onEnded);
      socketService.off('error', onError);
      stopWatching();
      // Leaving the page hangs up and signs off
      goOffline();
      stopTones();
    };
  }, [dispatch, goOffline, ref, register, startAudio]);

  const { phase, notice } = state;
  useEffect(() => {
    if (phase !== 'registering' || !isConnected) return;
    const timer = setTimeout(() => {
      if (ref.current.phase !== 'registering') return;
      // Withdraw the request too, in case the server acts on it later
      socketService.send({ type: 'controller:unregister' });
      dispatch({ type: 'server-error', code: 'registration_failed', message: 'Sign-on timed out. Try again.' });
    }, SIGN_ON_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [phase, isConnected, dispatch, ref]);
  useEffect(() => {
    if (phase === 'incoming') startOfficeRing();
    return stopTones;
  }, [phase, volume]);

  useEffect(() => {
    // 'incoming' is included so the mic is released if answering fails.
    // Check the latest state: a new call may have been answered since this render.
    if (['offline', 'registering', 'ready', 'incoming'].includes(ref.current.phase)) cleanup();
  }, [phase, cleanup, ref]);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => dispatch({ type: 'clear-notice' }), NOTICE_MS);
    return () => clearTimeout(timer);
  }, [notice, dispatch]);

  const changeVolume = (step: number) => {
    const next = Math.min(1, Math.max(0.1, Math.round((volume + step) * 10) / 10));
    setToneVolume(next);
    voice.setVolume(next);
  };

  return {
    isConnected, state, voice, changeVolume,
    goOnline, goOffline, answer,
    decline: () => endCall('Call Declined'),
    hangUp: () => endCall('Call Ended'),
  };
}
