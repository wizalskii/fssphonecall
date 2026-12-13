import { useCallback, useEffect, useMemo, useSyncExternalStore } from 'react';
import type { Call, ErrorPayload } from '@fssphone/shared';
import { getControllers, subscribeToControllers } from '../services/controllerDirectory';
import socketService from '../services/socketService';
import { describeMicError } from '../utils/audioSettings';
import { initialPilotState, isPilotInCall, pilotReducer } from '../utils/callState';
import type { PilotState } from '../utils/callState';
import { callDisplayName, toContacts, type Contact } from '../utils/contacts';
import { enableSounds, startBusyTone, startCellRing, startHoldMusic, startRingback, stopTones } from '../utils/phoneSounds';
import { useSocket } from './useSocket';
import { useSyncReducer } from './useSyncReducer';
import { useWebRTC } from './useWebRTC';

const END_SCREEN_MS = 2500;
const BUSY_SCREEN_MS = 4000;

function hangUp(callId: string) {
  socketService.send({ type: 'call:hangup', payload: { callId } });
}

/** Tells the server this call is over. A callback that is still ringing is declined instead of hung up. */
function leaveCall({ phase, callId }: PilotState) {
  if (!callId) return;
  // While answering, the server may already have connected the call. Hanging up works either way.
  if (phase === 'incoming') socketService.send({ type: 'call:reject', payload: { callId } });
  else hangUp(callId);
}

/** Tells the server whether this page's phone can ring. Only the pilot's phone can. */
function announce(ready: boolean) {
  socketService.send({ type: 'phone:ready', payload: { ready } });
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
    const before = ref.current;
    const ended = dispatch(text ? { type: 'fail', text } : { type: 'hangup' });
    if (ended) leaveCall(before);
  }, [dispatch, ref]);

  const voice = useWebRTC({
    isInitiator: true,
    onConnected: () => dispatch({ type: 'audio-connected' }),
    onFailed: () => endCall('Call Failed'),
  });
  const { prefetch, prepareMicrophone, startAudio, cleanup, setHeld } = voice;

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

  /** Picks up a call from a controller. */
  const answer = useCallback(async () => {
    const { callId } = ref.current;
    if (!callId || !dispatch({ type: 'answer' })) return;
    enableSounds();
    try {
      if (!await prepareMicrophone()) return;
    } catch (err) {
      endCall(describeMicError(err));
      return;
    }
    if (ref.current.phase === 'answering' && ref.current.callId === callId) {
      socketService.send({ type: 'call:answer', payload: { callId } });
    }
  }, [dispatch, endCall, prepareMicrophone, ref]);

  useEffect(() => {
    const isMine = (call: Call) => call.pilotConnectionId === socketService.connectionId;

    const onRinging = (payload: unknown) => {
      const call = payload as Call;
      // A controller's own callback also arrives as 'ringing' on the desk phone
      if (call.direction === 'outbound' || !isMine(call)) return;
      dispatch({ type: 'ringing', callId: call.id });
      if (ref.current.callId !== call.id) hangUp(call.id);
    };
    const onIncoming = (payload: unknown) => {
      const call = payload as Call;
      if (call.direction !== 'outbound' || !isMine(call)) return;
      const position = getControllers().find(controller => controller.id === call.controllerId)?.callsign;
      if (!dispatch({ type: 'incoming', callId: call.id, contact: { id: call.controllerId, name: callDisplayName(position) } })) {
        socketService.send({ type: 'call:reject', payload: { callId: call.id } });
      } else prefetch();
    };
    const onEstablished = (payload: unknown) => {
      const call = payload as Call;
      if (!isMine(call)) return;
      if (dispatch({ type: 'established', callId: call.id })) startAudio(call.controllerConnectionId, call.id, call.voice);
    };
    const onHeld = (payload: unknown) => {
      if (dispatch({ type: 'held', callId: (payload as Call).id })) setHeld(true);
    };
    const onResumed = (payload: unknown) => {
      if (dispatch({ type: 'resumed', callId: (payload as Call).id })) setHeld(false);
    };
    const onEnded = (payload: unknown) => {
      const { callId, reason } = payload as { callId: string; reason?: string };
      dispatch({ type: 'ended', callId, reason });
    };
    const onError = (payload: unknown) => {
      const { code, retryAfter, message } = payload as ErrorPayload;
      dispatch({ type: 'server-error', code, retryAfter, message });
    };

    socketService.on('call:ringing', onRinging);
    socketService.on('call:incoming', onIncoming);
    socketService.on('call:held', onHeld);
    socketService.on('call:resumed', onResumed);
    socketService.on('call:established', onEstablished);
    socketService.on('call:ended', onEnded);
    socketService.on('error', onError);
    const stopWatching = socketService.onConnectionChange(connected => {
      if (!connected) dispatch({ type: 'disconnected' });
      else announce(true);
    });
    if (socketService.isConnected) announce(true);

    return () => {
      announce(false);
      socketService.off('call:ringing', onRinging);
      socketService.off('call:incoming', onIncoming);
      socketService.off('call:held', onHeld);
      socketService.off('call:resumed', onResumed);
      socketService.off('call:established', onEstablished);
      socketService.off('call:ended', onEnded);
      socketService.off('error', onError);
      stopWatching();

      const { phase, callId, cancelPending } = ref.current;
      if (callId) leaveCall(ref.current);
      else if (phase === 'dialing' || cancelPending) hangUpWhenConfirmed();
      dispatch({ type: 'disconnected' });
      stopTones();
    };
  }, [dispatch, prefetch, ref, setHeld, startAudio]);

  // Sounds and the mic follow the call state, so every way a call can end is covered
  const { phase, busy, held } = state;
  useEffect(() => {
    if (phase === 'ringing') startRingback();
    else if (phase === 'incoming') startCellRing();
    else if (held) startHoldMusic();
    else if (phase === 'ended' && busy) startBusyTone();
    return stopTones;
  }, [phase, busy, held]);

  useEffect(() => {
    // Check the latest state: a new call may have started since this render
    if (!isPilotInCall(ref.current.phase)) cleanup();
    if (phase !== 'ended') return;
    const timer = setTimeout(() => dispatch({ type: 'dismiss' }), busy ? BUSY_SCREEN_MS : END_SCREEN_MS);
    return () => clearTimeout(timer);
  }, [phase, busy, cleanup, dispatch, ref]);

  return { isConnected, controllers, contacts, state, voice, call, answer, hangUp: () => endCall() };
}
