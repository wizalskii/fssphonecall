import { useCallback, useEffect, useMemo, useSyncExternalStore } from 'react';
import type { Call, ErrorPayload } from '@fssphone/shared';
import { getControllers, subscribeToControllers } from '../services/controllerDirectory';
import socketService from '../services/socketService';
import { describeMicError } from '../utils/audioSettings';
import { initialPilotState, isPilotInCall, pilotReducer } from '../utils/callState';
import { toContacts, type Contact } from '../utils/contacts';
import { enableSounds, startBusyTone, startRingback, stopTones } from '../utils/phoneSounds';
import { useSocket } from './useSocket';
import { useSyncReducer } from './useSyncReducer';
import { useWebRTC } from './useWebRTC';

const END_SCREEN_MS = 2500;
const BUSY_SCREEN_MS = 4000;

function hangUp(callId: string) {
  socketService.send({ type: 'call:hangup', payload: { callId } });
}

/** The pilot left before the server replied, so hang up the call when it's confirmed. */
function hangUpWhenConfirmed() {
  const stop = () => {
    socketService.off('call:ringing', onRinging);
    socketService.off('error', stop);
    stopWatching();
  };
  const onRinging = (payload: unknown) => {
    hangUp((payload as Call).id);
    stop();
  };
  const stopWatching = socketService.onConnectionChange(connected => { if (!connected) stop(); });
  socketService.on('call:ringing', onRinging);
  socketService.on('error', stop);
}

export function usePilotCall() {
  const { isConnected } = useSocket();
  const { state, ref, dispatch } = useSyncReducer(pilotReducer, initialPilotState);
  const controllers = useSyncExternalStore(subscribeToControllers, getControllers);
  const contacts = useMemo(() => toContacts(controllers), [controllers]);

  const endCall = useCallback((text?: string) => {
    const { callId } = ref.current;
    const ended = dispatch(text ? { type: 'fail', text } : { type: 'hangup' });
    if (ended && callId) hangUp(callId);
  }, [dispatch, ref]);

  const voice = useWebRTC({
    isInitiator: true,
    onConnected: () => dispatch({ type: 'audio-connected' }),
    onFailed: () => endCall('Call Failed'),
  });
  const { prepareMicrophone, startAudio, cleanup } = voice;

  const call = useCallback(async (contact: Contact) => {
    if (!dispatch({ type: 'dial', contact })) return;
    enableSounds();
    if (!socketService.isConnected) {
      endCall('Call Failed');
      return;
    }
    try {
      if (!await prepareMicrophone()) return;
    } catch (err) {
      endCall(describeMicError(err));
      return;
    }
    if (dispatch({ type: 'mic-ready' })
      && !socketService.send({ type: 'call:initiate', payload: { controllerId: contact.id } })) {
      // It never reached the server, so don't wait for a reply
      dispatch({ type: 'disconnected' });
    }
  }, [dispatch, endCall, prepareMicrophone]);

  useEffect(() => {
    const onRinging = (payload: unknown) => {
      const { id } = payload as Call;
      dispatch({ type: 'ringing', callId: id });
      if (ref.current.callId !== id) hangUp(id);
    };
    const onEstablished = (payload: unknown) => {
      const { id, controllerConnectionId, voice: transport } = payload as Call;
      if (dispatch({ type: 'established', callId: id })) startAudio(controllerConnectionId, id, transport);
    };
    const onEnded = (payload: unknown) => {
      const { callId, reason } = payload as { callId: string; reason?: string };
      dispatch({ type: 'ended', callId, reason });
    };
    const onError = (payload: unknown) => {
      dispatch({ type: 'server-error', code: (payload as ErrorPayload).code });
    };

    socketService.on('call:ringing', onRinging);
    socketService.on('call:established', onEstablished);
    socketService.on('call:ended', onEnded);
    socketService.on('error', onError);
    const stopWatching = socketService.onConnectionChange(connected => {
      if (!connected) dispatch({ type: 'disconnected' });
    });

    return () => {
      socketService.off('call:ringing', onRinging);
      socketService.off('call:established', onEstablished);
      socketService.off('call:ended', onEnded);
      socketService.off('error', onError);
      stopWatching();

      const { phase, callId, cancelPending } = ref.current;
      if (callId) hangUp(callId);
      else if (phase === 'dialing' || cancelPending) hangUpWhenConfirmed();
      dispatch({ type: 'disconnected' });
      stopTones();
    };
  }, [dispatch, ref, startAudio]);

  // Sounds and the mic follow the call state, so every way a call can end is covered
  const { phase, busy } = state;
  useEffect(() => {
    if (phase === 'ringing') startRingback();
    else if (phase === 'ended' && busy) startBusyTone();
    return stopTones;
  }, [phase, busy]);

  useEffect(() => {
    // Check the latest state: a new call may have started since this render
    if (!isPilotInCall(ref.current.phase)) cleanup();
    if (phase !== 'ended') return;
    const timer = setTimeout(() => dispatch({ type: 'dismiss' }), busy ? BUSY_SCREEN_MS : END_SCREEN_MS);
    return () => clearTimeout(timer);
  }, [phase, busy, cleanup, dispatch, ref]);

  return { isConnected, contacts, state, voice, call, hangUp: () => endCall() };
}
