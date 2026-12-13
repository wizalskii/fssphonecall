import Preferences from '../components/common/Preferences';
import { useState, useEffect, useRef, useCallback } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  isDesktop,
  setDesktopSetting,
  getDesktopVersion,
  checkForDesktopUpdate,
} from '../services/desktop';
import socketService, { getTestCallerId } from '../services/socketService';

function getSettingSync(key: string): string | null {
  return localStorage.getItem(key);
}

function saveSetting(key: string, value: string) {
  localStorage.setItem(key, value);
  if (isDesktop) {
    setDesktopSetting(key, value).catch(() => {});
  }
}

export default function Settings() {
  const navigate = useNavigate();
  const location = useLocation();
  const returnTo = (location.state as { from?: string } | null)?.from ?? '/';

  // Audio devices
  const [audioInputs, setAudioInputs] = useState<MediaDeviceInfo[]>([]);
  const [audioOutputs, setAudioOutputs] = useState<MediaDeviceInfo[]>([]);
  const [selectedInput, setSelectedInput] = useState(() => getSettingSync('audioInput') || '');
  const [selectedOutput, setSelectedOutput] = useState(() => getSettingSync('audioOutput') || '');

  const [micError, setMicError] = useState('');
  const [level, setLevel] = useState(0);
  const [replay, setReplay] = useState(true);
  const cancelTest = useRef<() => void>(() => {});
  // Mic test state
  const [micTesting, setMicTesting] = useState(false);
  const [micTestPhase, setMicTestPhase] = useState<'idle' | 'recording' | 'playing'>('idle');
  const micTestRef = useRef<{ stream?: MediaStream; recorder?: MediaRecorder; chunks: Blob[] }>({ chunks: [] });

  // Speaker test state
  const [speakerTesting, setSpeakerTesting] = useState(false);
  const speakerTestRef = useRef<AudioContext | null>(null);

  // Caller ID for testing. Only offered when the server allows it.
  const [testCallerIdAllowed, setTestCallerIdAllowed] = useState(socketService.allowsTestCallerId);
  const [testCid, setTestCid] = useState(getTestCallerId);
  const testCidValid = testCid === '' || /^[1-9][0-9]{0,9}$/.test(testCid);

  useEffect(() => socketService.onConnectionChange(() => {
    setTestCallerIdAllowed(socketService.allowsTestCallerId);
  }), []);

  const handleTestCidChange = useCallback((value: string) => {
    const digits = value.replace(/[^0-9]/g, '').slice(0, 10);
    setTestCid(digits);
    if (digits === '' || /^[1-9][0-9]{0,9}$/.test(digits)) socketService.setTestCallerId(digits);
  }, []);

  // Version & update check
  const [version, setVersion] = useState('Web');
  const [updateStatus, setUpdateStatus] = useState<string | null>(null);
  const [checkingUpdate, setCheckingUpdate] = useState(false);

  useEffect(() => {
    if (isDesktop) {
      getDesktopVersion().then(setVersion).catch(() => {});
    }
  }, []);

  // Cleanup mic test on unmount
  useEffect(() => {
    return () => {
      cancelTest.current();
      const ref = micTestRef.current;
      if (ref.stream) {
        ref.stream.getTracks().forEach(t => t.stop());
      }
      if (ref.recorder && ref.recorder.state === 'recording') {
        ref.recorder.stop();
      }
      if (speakerTestRef.current) {
        speakerTestRef.current.close().catch(() => {});
        speakerTestRef.current = null;
      }
    };
  }, []);

  // Enumerate audio devices
  useEffect(() => {
    async function loadDevices() {
      try {
        const devices = await navigator.mediaDevices.enumerateDevices();
        setAudioInputs(devices.filter(d => d.kind === 'audioinput'));
        setAudioOutputs(devices.filter(d => d.kind === 'audiooutput'));
      } catch {
        // Permission denied or no devices
      }
    }
    loadDevices();
    navigator.mediaDevices?.addEventListener('devicechange', loadDevices);
    window.addEventListener('mic-labels', loadDevices);
    return () => {
      navigator.mediaDevices?.removeEventListener('devicechange', loadDevices);
      window.removeEventListener('mic-labels', loadDevices);
    };
  }, []);

  // Handle input device change
  const handleInputChange = useCallback((deviceId: string) => {
    setSelectedInput(deviceId);
    saveSetting('audioInput', deviceId);
  }, []);

  // Handle output device change
  const handleOutputChange = useCallback((deviceId: string) => {
    setSelectedOutput(deviceId);
    saveSetting('audioOutput', deviceId);
  }, []);

  // Test microphone: record 3s then play back
  const testMic = useCallback(async () => {
    if (micTesting) return;
    let cancelled = false;
    let input: MediaStream | undefined;
    let output: HTMLAudioElement | undefined;
    let meter: AudioContext | undefined;
    let url = '';
    let frame = 0;
    const stopInput = () => {
      input?.getTracks().forEach(t => t.stop());
      cancelAnimationFrame(frame);
      if (meter && meter.state !== 'closed') void meter.close();
    };
    const cleanup = () => {
      cancelled = true;
      stopInput();
      output?.pause();
      if (url) URL.revokeObjectURL(url);
      window.removeEventListener('pagehide', cleanup);
    };
    cancelTest.current = cleanup;
    window.addEventListener('pagehide', cleanup);
    const finish = () => {
      if (cancelled) return;
      cleanup();
      setLevel(0);
      setMicTesting(false);
      setMicTestPhase('idle');
    };
    setMicError('');
    setMicTesting(true);
    setMicTestPhase('recording');

    try {
      const constraints: MediaStreamConstraints = {
        audio: selectedInput ? { deviceId: { exact: selectedInput } } : true,
      };
      const stream = await navigator.mediaDevices.getUserMedia(constraints);
      input = stream;
      if (cancelled) return stopInput();
      window.dispatchEvent(new Event('mic-labels'));
      meter = new AudioContext();
      const analyser = meter.createAnalyser();
      meter.createMediaStreamSource(stream).connect(analyser);
      const samples = new Uint8Array(analyser.fftSize);
      const measure = () => {
        analyser.getByteTimeDomainData(samples);
        setLevel(Math.min(100, Math.max(...samples.map(n => Math.abs(n-128))) * 2));
        frame = requestAnimationFrame(measure);
      };
      measure();
      if (!replay) {
        setTimeout(finish, 3000);
        return;
      }
      const recorder = new MediaRecorder(stream);
      recorder.onerror = finish;
      const chunks: Blob[] = [];
      micTestRef.current = { stream, recorder, chunks };

      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunks.push(e.data);
      };

      recorder.onstop = () => {
        stopInput();
        if (cancelled) return;
        setMicTestPhase('playing');

        const blob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
        url = URL.createObjectURL(blob);
        const audio = output = new Audio(url);

        // Set output device if supported
        if (selectedOutput && 'setSinkId' in audio) {
          (audio as HTMLAudioElement & { setSinkId: (id: string) => Promise<void> })
            .setSinkId(selectedOutput).catch(() => {});
        }

        audio.onended = audio.onerror = finish;
        audio.play().catch(finish);
      };

      recorder.start();
      setTimeout(() => {
        if (recorder.state === 'recording') recorder.stop();
        stopInput();
      }, 3000);
    } catch {
      if (!cancelled) setMicError('Unable to test this microphone. Check device access and selection.');
      finish();
    }
  }, [micTesting, selectedInput, selectedOutput, replay]);

  // Test speakers: play 440Hz tone for 0.5s
  const testSpeakers = useCallback(async () => {
    if (speakerTesting) return;
    setSpeakerTesting(true);

    try {
      const ctx = new AudioContext();
      speakerTestRef.current = ctx;

      // If output device selection is supported, try to set it
      if (selectedOutput && 'setSinkId' in ctx) {
        await (ctx as AudioContext & { setSinkId: (id: string) => Promise<void> })
          .setSinkId(selectedOutput).catch(() => {});
      }

      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = 440;
      gain.gain.value = 0.3;
      osc.connect(gain);
      gain.connect(ctx.destination);

      osc.start();
      osc.stop(ctx.currentTime + 1);
      osc.onended = () => {
        ctx.close();
        setSpeakerTesting(false);
      };
    } catch {
      setSpeakerTesting(false);
    }
  }, [speakerTesting, selectedOutput]);

  // Check for updates
  const checkForUpdate = useCallback(async () => {
    if (checkingUpdate) return;
    setCheckingUpdate(true);
    setUpdateStatus(null);

    try {
      if (isDesktop) {
        const result = await checkForDesktopUpdate();
        setUpdateStatus(result || 'UP TO DATE');
      } else {
        setUpdateStatus('UPDATES N/A IN BROWSER');
      }
    } catch {
      setUpdateStatus('CHECK FAILED');
    } finally {
      setCheckingUpdate(false);
    }
  }, [checkingUpdate]);

  return (
    <div className="min-h-screen flex items-center justify-center p-4" style={{ background: 'var(--console-bg)' }}>
      <div className="w-full max-w-lg">
        <div className="panel" style={{ border: '3px solid var(--panel-edge)', borderRadius: '4px', padding: '20px' }}>
          {/* Header */}
          <div className="flex justify-between items-center mb-4">
            <div className="screw" />
            <span className="panel-label">Settings</span>
            <div className="screw" />
          </div>

          <Preferences outputs={audioOutputs} />
          {/* Audio Input */}
          <div className="mb-5">
            <div className="panel-label mb-2">Audio Input</div>
            <select
              value={selectedInput}
              onChange={(e) => handleInputChange(e.target.value)}
              className="panel-input w-full px-3 py-2 text-sm mb-2"
              style={{ borderRadius: '2px', appearance: 'auto' }}
            >
              <option value="">DEFAULT DEVICE</option>
              {audioInputs.map(d => (
                <option key={d.deviceId} value={d.deviceId}>
                  {d.label || `Microphone ${d.deviceId.slice(0, 8)}`}
                </option>
              ))}
            </select>
            <label className="text-sm"><input type="checkbox" checked={replay} disabled={micTesting}
              onChange={e => setReplay(e.target.checked)} /> Play back test</label>
            {micTestPhase === 'recording' && <meter className="w-full" aria-label="Microphone level" max={100} value={level} />}
            <button
              onClick={testMic}
              disabled={micTesting}
              className="hw-btn px-3 py-1 text-xs text-gray-400 w-full"
            >
              {micTestPhase === 'recording'
                ? (replay ? 'RECORDING (3s)...' : 'MEASURING (3s)...')
                : micTestPhase === 'playing'
                  ? 'PLAYING BACK...'
                  : 'TEST MIC'}
            </button>
          </div>

          {micError && <p role="alert">{micError}</p>}
          {/* Audio Output */}
          <div className="mb-5">
            <div className="panel-label mb-2">Audio Output</div>
            <select
              value={selectedOutput}
              onChange={(e) => handleOutputChange(e.target.value)}
              className="panel-input w-full px-3 py-2 text-sm mb-2"
              style={{ borderRadius: '2px', appearance: 'auto' }}
            >
              <option value="">DEFAULT DEVICE</option>
              {audioOutputs.map(d => (
                <option key={d.deviceId} value={d.deviceId}>
                  {d.label || `Speaker ${d.deviceId.slice(0, 8)}`}
                </option>
              ))}
            </select>
            <button
              onClick={testSpeakers}
              disabled={speakerTesting}
              className="hw-btn px-3 py-1 text-xs text-gray-400 w-full"
            >
              {speakerTesting ? 'PLAYING TONE...' : 'TEST SPEAKERS'}
            </button>
          </div>

          {testCallerIdAllowed && (
            <div className="mb-5">
              <label htmlFor="test-caller-id" className="panel-label mb-2 block">Test caller ID</label>
              <input
                id="test-caller-id"
                value={testCid}
                inputMode="numeric"
                autoComplete="off"
                placeholder="Your own CID"
                aria-invalid={!testCidValid}
                onChange={e => handleTestCidChange(e.target.value)}
                className="panel-input w-full px-3 py-2 text-sm mb-2"
              />
              <div className="lcd-display p-2">
                <span className="lcd-text lcd-dim text-xs">
                  For testing only. Controllers see this CID instead of yours, marked as a test ID. Leave empty to use your own.
                </span>
              </div>
            </div>
          )}

          {/* About */}
          <div className="mb-5">
            <div className="panel-label mb-2">About</div>
            <div className="lcd-display p-3">
              <div className="flex justify-between items-center mb-1">
                <span className="panel-label">Version</span>
                <span className="lcd-text lcd-green text-xs">{version}</span>
              </div>
              <div className="flex justify-between items-center">
                <span className="panel-label">Platform</span>
                <span className="lcd-text lcd-dim text-xs">
                  {isDesktop ? 'DESKTOP' : 'BROWSER'}
                </span>
              </div>
            </div>
            <button
              onClick={checkForUpdate}
              disabled={checkingUpdate}
              className="hw-btn px-3 py-1 text-xs text-gray-400 w-full mt-2"
            >
              {checkingUpdate ? 'CHECKING...' : 'CHECK FOR UPDATES'}
            </button>
            {updateStatus && (
              <div className="lcd-display p-2 mt-2 text-center">
                <span className="lcd-text lcd-dim text-xs">{updateStatus}</span>
              </div>
            )}
          </div>

          {/* Back button */}
          <button
            onClick={() => navigate(returnTo)}
            className="hw-btn w-full p-3 text-sm text-gray-400 tracking-wider"
          >
            BACK
          </button>

          <div className="flex justify-between mt-4">
            <div className="screw" />
            <div className="screw" />
          </div>
        </div>
      </div>
    </div>
  );
}
