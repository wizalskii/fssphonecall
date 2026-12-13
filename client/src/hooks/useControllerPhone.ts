import { useCallback, useEffect, useRef, useState } from 'react';
import type { Call, Controller, ErrorPayload } from '@fssphone/shared';
import socketService from '../services/socketService';
import { describeMicError } from '../utils/audioSettings';
import { deskReducer, initialDeskState, isLineTalking, selectedLine, type DeskLine } from '../utils/callState';
import { enableSounds, setToneVolume, startCallWaiting, startOfficeRing, startRingback, stopTones } from '../utils/phoneSounds';
import { useSocket } from './useSocket';
import { useSyncReducer } from './useSyncReducer';
import { useVoiceLines } from './useVoiceLines';

const NOTICE_MS = 5000;
/** How long to wait for the server to confirm a sign-on before giving up. */
const SIGN_ON_TIMEOUT_MS = 10_000;

/** Tells the server this call is over. Unanswered calls from pilots are declined instead of hung up. */
function leaveCall(line: DeskLine) {
  // While answering, the server may already have connected the call. Hanging up works either way.
  socketService.send({ type: line.phase === 'incoming' ? 'call:reject' : 'call:hangup', payload: { callId: line.id } });
}

export function useControllerPhone() {
  const dnd = useRef(false);
  const [quiet, setQuiet] = useState(false);
  const toggleQuiet = () => {
    dnd.current = !dnd.current;
    setQuiet(dnd.current);
  };
  const { isConnected } = useSocket();
  const { state, ref, dispatch } = useSyncReducer(deskReducer, initialDeskState);

  const endLine = useCallback((callId: string, text: string) => {
    const line = ref.current.lines.find(each => each.id === callId);
    if (line && dispatch({ type: 'ended', callId, text })) leaveCall(line);
  }, [dispatch, ref]);

  const voice = useVoiceLines({
    onConnected: callId => dispatch({ type: 'audio-connected', callId, at: Date.now() }),
    onFailed: callId => endLine(callId, 'Call Failed'),
  });
  const { open, start, setHeld, keepOnly, volume } = voice;

  const register = useCallback(() => {
    const { position, sectors } = ref.current;
    socketService.send({ type: 'controller:register', payload: { callsign: position, ...(sectors ? { sectors } : {}) } });
  }, [ref]);

  const goOnline = useCallback((position: string, sectors: string[] | null = null) => {
    enableSounds();
    if (dispatch({ type: 'go-online', position, sectors })) register();
  }, [dispatch, register]);

  const goOffline = useCallback(() => {
    const { lines } = ref.current;
    if (!dispatch({ type: 'go-offline' })) return;
    dnd.current = false;
    setQuiet(false);
    lines.forEach(leaveCall);
    socketService.send({ type: 'controller:unregister' });
  }, [dispatch, ref]);

  /** Answers the given line, or the selected one if it is ringing, or else the longest-ringing one. */
  const answer = useCallback(async (callId?: string) => {
    const { lines } = ref.current;
    const ringing = lines.filter(line => line.phase === 'incoming');
    const target = callId ?? (ringing.find(line => line.id === ref.current.selectedId) ?? ringing[0])?.id;
    if (!target || !dispatch({ type: 'answer', callId: target })) return;
    try {
      if (!await open(target)) return;
    } catch (err) {
      dispatch({ type: 'mic-failed', callId: target, text: describeMicError(err) });
      return;
    }
    if (ref.current.lines.find(line => line.id === target)?.phase === 'answering') {
      socketService.send({ type: 'call:answer', payload: { callId: target } });
    }
  }, [dispatch, open, ref]);

  const hold = useCallback(() => {
    const line = selectedLine(ref.current);
    if (line && isLineTalking(line)) socketService.send({ type: 'call:hold', payload: { callId: line.id } });
  }, [ref]);

  const resume = useCallback((callId?: string) => {
    const line = callId ? ref.current.lines.find(each => each.id === callId) : selectedLine(ref.current);
    if (line?.held) socketService.send({ type: 'call:resume', payload: { callId: line.id } });
  }, [ref]);

  /** A line key: answers a ringing call, takes a held call off hold, or just shows the call. */
  const pressLine = useCallback((callId: string) => {
    const line = ref.current.lines.find(each => each.id === callId);
    if (!line) return;
    if (line.phase === 'incoming') void answer(callId);
    else if (line.held) resume(callId);
    else dispatch({ type: 'select', callId });
  }, [answer, dispatch, ref, resume]);

  /** Calls a pilot by CID. Their phone must be open. */
  const dial = useCallback((cid: string) => {
    enableSounds();
    if (!dispatch({ type: 'dial', cid }) || ref.current.dialing !== cid) return;
    if (!socketService.send({ type: 'call:dial', payload: { cid } })) {
      dispatch({ type: 'server-error', code: 'call_failed', message: 'Call Failed' });
    }
  }, [dispatch, ref]);

  useEffect(() => {
    const isMine = (call: Call) => call.controllerConnectionId === socketService.connectionId;

    const onUpdated = (payload: unknown) => {
      if ((payload as Controller).connectionId !== socketService.connectionId) return;
      // The server confirmed a sign-on that was already canceled
      if (ref.current.phase === 'offline') return;
      dispatch({ type: 'registered' });
    };
    const onIncoming = (payload: unknown) => {
      const call = payload as Call;
      // A callback rings the pilot's phone, which handles it itself
      if (call.direction === 'outbound') return;
      const { id, pilotCid: cid, testCid } = call;
      if (dnd.current || !dispatch({ type: 'incoming', call: { id, cid, testCid }, at: Date.now() })) {
        socketService.send({ type: 'call:reject', payload: { callId: id } });
      }
    };
    const onRinging = (payload: unknown) => {
      const call = payload as Call;
      if (call.direction !== 'outbound' || !isMine(call)) return;
      const { id, pilotCid: cid, testCid } = call;
      if (!dispatch({ type: 'calling', call: { id, cid, testCid }, at: Date.now() })) {
        socketService.send({ type: 'call:hangup', payload: { callId: id } });
        return;
      }
      open(id).catch(err => endLine(id, describeMicError(err)));
    };
    const onEstablished = (payload: unknown) => {
      const call = payload as Call;
      if (!isMine(call)) return;
      if (dispatch({ type: 'established', callId: call.id })) start(call.id, call.pilotConnectionId, call.voice);
      else socketService.send({ type: 'call:hangup', payload: { callId: call.id } });
    };
    const onHeld = (payload: unknown) => {
      const { id } = payload as Call;
      if (dispatch({ type: 'held', callId: id })) setHeld(id, true);
    };
    const onResumed = (payload: unknown) => {
      const { id } = payload as Call;
      if (dispatch({ type: 'resumed', callId: id })) setHeld(id, false);
    };
    const onEnded = (payload: unknown) => {
      const { callId, reason } = payload as { callId: string; reason?: string };
      dispatch({ type: 'ended', callId, text: reason === 'Call rejected' ? 'Call Declined' : 'Call Ended' });
    };
    const onError = (payload: unknown) => {
      const { code, message } = payload as ErrorPayload;
      dispatch({ type: 'server-error', code, message });
    };

    const handlers: Record<string, (payload: unknown) => void> = {
      'controller:updated': onUpdated,
      'call:incoming': onIncoming,
      'call:ringing': onRinging,
      'call:established': onEstablished,
      'call:held': onHeld,
      'call:resumed': onResumed,
      'call:ended': onEnded,
      error: onError,
    };
    for (const [type, handler] of Object.entries(handlers)) socketService.on(type, handler);
    const stopWatching = socketService.onConnectionChange(connected => {
      if (!connected) dispatch({ type: 'disconnected' });
      else if (ref.current.phase === 'registering') register();
    });

    return () => {
      for (const [type, handler] of Object.entries(handlers)) socketService.off(type, handler);
      stopWatching();
      // Leaving the page hangs up and signs off
      goOffline();
      stopTones();
    };
  }, [dispatch, endLine, goOffline, open, ref, register, setHeld, start]);

  const { phase, notice, lines } = state;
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

  // One sound at a time: a full ring when free, a quiet blip when already talking
  const ringing = lines.some(line => line.phase === 'incoming');
  const talking = lines.some(isLineTalking);
  const calling = lines.some(line => line.phase === 'calling');
  useEffect(() => {
    if (ringing) (talking ? startCallWaiting : startOfficeRing)();
    else if (calling && !talking) startRingback();
    return stopTones;
  }, [ringing, talking, calling, volume]);

  useEffect(() => {
    // Every way a call can end removes its line, and this then turns its mic off.
    // Check the latest state: a new call may have been answered since this render.
    const current = ref.current.lines;
    keepOnly(
      current.filter(line => line.phase !== 'incoming').map(line => line.id),
      current.filter(line => line.phase === 'incoming').map(line => line.id),
    );
  }, [lines, keepOnly, ref]);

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

  const endSelected = (text: string) => {
    const line = selectedLine(ref.current);
    if (line) endLine(line.id, text);
  };

  return {
    isConnected, state, voice, changeVolume, quiet, toggleQuiet,
    goOnline, goOffline, answer, hold, resume, pressLine, dial,
    decline: () => endSelected('Call Declined'),
    hangUp: () => endSelected('Call Ended'),
    select: (callId: string) => dispatch({ type: 'select', callId }),
    pressKey: (key: string) => dispatch({ type: 'key', key }),
    backspace: () => dispatch({ type: 'backspace' }),
    showRecents: () => dispatch({ type: 'view', view: 'recents' }),
    showLines: () => dispatch({ type: 'view', view: 'lines' }),
    moveRecent: (step: number) => dispatch({ type: 'move', step }),
  };
}
