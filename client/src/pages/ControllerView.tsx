import PhoneTools from '../components/common/PhoneTools';
import { useEffect, useState } from 'react';
import PageFooter from '../components/common/PageFooter';
import DeskPhone from '../components/deskphone/DeskPhone';
import { useControllerPhone } from '../hooks/useControllerPhone';
import { useVatsimStatus } from '../hooks/useVatsimStatus';
import '../components/common/phonePage.css';
import '../components/deskphone/deskphone.css';

export default function ControllerView() {
  const { status } = useVatsimStatus();
  const phone = useControllerPhone();
  const [position, setPosition] = useState('');
  const [sectors, setSectors] = useState('');

  // Fill in the position from VATSIM, but don't replace anything already entered
  useEffect(() => {
    if (status?.online && status.type === 'controller' && status.callsign) {
      const { callsign } = status;
      setPosition(current => current || callsign);
    }
  }, [status]);

  return (
    <main className="phone-page phone-page-desk" data-surface={localStorage.getItem('desk')}
      data-light={localStorage.getItem('lamp')} data-lcd={localStorage.getItem('lcd')}>
      <DeskPhone
        phone={phone}
        position={position}
        onPositionChange={setPosition}
        sectors={sectors}
        onSectorsChange={setSectors}
        alert={status?.requireConnection && !(status.type === 'controller' && status.zlc)
          ? 'Connect to VATSIM as a ZLC, Nassau Approach or Miami Oceanic position to sign on' : null}
      />
      <PhoneTools ringing={phone.state.lines.find(line => line.phase === 'incoming')?.id}
        answer={() => phone.answer()} mute={phone.voice.toggleMute} end={phone.hangUp} />
      <PageFooter />
    </main>
  );
}
