import { useNavigate } from 'react-router-dom';

export default function PrivacyPolicy() {
  const navigate = useNavigate();

  return (
    <div className="min-h-screen p-4" style={{ background: 'var(--console-bg)' }}>
      <div className="max-w-3xl mx-auto">
        <div
          className="panel"
          style={{ border: '3px solid var(--panel-edge)', borderRadius: 4, padding: 20 }}
        >
          <div className="flex items-center justify-between mb-6">
            <h1 className="lcd-text lcd-green text-xl">Privacy Policy</h1>
            <button
              className="hw-btn px-3 py-1 text-xs text-gray-400"
              onClick={() => navigate(-1)}
            >
              Back
            </button>
          </div>

          <p className="lcd-text lcd-dim text-xs mb-6">Last updated: December 2, 2026</p>

          <div className="space-y-6 text-sm leading-relaxed" style={{ color: '#999' }}>
            <section>
              <h2 className="lcd-text lcd-amber text-base mb-2">1. Data Controller</h2>
              <p>
                This vFSS Phone Simulator ("Service") is operated by ZLC ARTCC as a VATSIM training
                and testing tool. For questions about this policy, contact us via the ZLC ARTCC website.
              </p>
            </section>

            <section>
              <h2 className="lcd-text lcd-amber text-base mb-2">2. Data We Collect</h2>
              <p className="mb-2">When you sign in via VATSIM Connect, we receive and process:</p>
              <ul className="list-disc list-inside space-y-1 ml-2">
                <li><strong>VATSIM CID</strong> — your unique VATSIM identifier</li>
                <li><strong>Full name</strong> — as registered with VATSIM</li>
                <li><strong>ATC rating</strong> — your controller rating level</li>
              </ul>
              <p className="mt-2">
                We do <strong>not</strong> request or store your email address, country, or VATSIM password.
              </p>
            </section>

            <section>
              <h2 className="lcd-text lcd-amber text-base mb-2">3. Legal Basis for Processing</h2>
              <p>
                We process your data based on your <strong>consent</strong> (Article 6(1)(a) GDPR), given
                when you choose to sign in with your VATSIM account. You may withdraw consent at any
                time by signing out and ceasing to use the Service.
              </p>
            </section>

            <section>
              <h2 className="lcd-text lcd-amber text-base mb-2">4. How We Use Your Data</h2>
              <ul className="list-disc list-inside space-y-1 ml-2">
                <li>To sign you in and check your controller rating</li>
                <li>
                  To share your VATSIM CID, but <strong>not your name</strong>, with other users. When you
                  call a controller, your CID is their caller ID. If you sign on as a controller, your
                  CID and position are sent to everyone connected. Pilots' phones only show the position.
                </li>
                <li>To associate controller registrations and call records with your VATSIM CID</li>
                <li>To keep a short activity record so abuse can be dealt with, and to block accounts that abuse the Service</li>
              </ul>
            </section>

            <section>
              <h2 className="lcd-text lcd-amber text-base mb-2">5. Data Storage and Retention</h2>
              <p>
                Your VATSIM profile data is stored in a short-lived JSON Web Token (JWT) in your
                browser's local storage. The token expires after 8 hours. Your name is never stored on the
                server.
              </p>
              <p className="mt-2">
                The server keeps an activity record by CID: when you sign on or off as a controller, and
                when you place, answer, decline or end a call, including who the call was with and how
                long it lasted. <strong>Calls are not recorded</strong>, and nothing said on a call is
                kept. Activity records are deleted after <strong>14 days</strong>. The people who run the
                Service can view them to deal with abuse.
              </p>
              <p className="mt-2">
                If an account is blocked for abuse, its CID and the reason are kept until the block is
                removed. A timer that limits how often you can call is kept for up to a minute.
              </p>
            </section>

            <section>
              <h2 className="lcd-text lcd-amber text-base mb-2">6. Voice Communication</h2>
              <p>
                Voice calls use WebRTC. Call audio is encrypted in transit and travels either
                through Cloudflare's real-time media network or directly between the two
                participants, depending on what the call supports. Audio is <strong>not recorded
                or stored</strong>. Our server only handles the connection setup needed to start
                the call.
              </p>
            </section>

            <section>
              <h2 className="lcd-text lcd-amber text-base mb-2">7. Third-Party Services</h2>
              <ul className="list-disc list-inside space-y-1 ml-2">
                <li>
                  <strong>VATSIM Connect</strong> — used for authentication. VATSIM's own privacy
                  policy governs how they handle your data.
                </li>
                <li>
                  <strong>Cloudflare Realtime</strong> — carries call audio and helps browsers
                  connect (STUN, TURN and media relay). Cloudflare sees your IP address and
                  forwards the encrypted audio; it does not record it for us.
                </li>
              </ul>
            </section>

            <section>
              <h2 className="lcd-text lcd-amber text-base mb-2">8. Your Rights</h2>
              <p className="mb-2">Under the GDPR, you have the right to:</p>
              <ul className="list-disc list-inside space-y-1 ml-2">
                <li><strong>Access</strong> — request a copy of data we hold about you</li>
                <li><strong>Rectification</strong> — your data comes from VATSIM; update it there</li>
                <li><strong>Erasure</strong> — sign out and clear browser storage; activity records are deleted after 14 days</li>
                <li><strong>Withdraw consent</strong> — stop using the Service at any time</li>
                <li><strong>Lodge a complaint</strong> — with your local data protection authority</li>
              </ul>
            </section>

            <section>
              <h2 className="lcd-text lcd-amber text-base mb-2">9. Cookies</h2>
              <p>
                This Service does not use cookies. Authentication tokens are stored in browser
                local storage and are not sent to third parties. Device choices
                and phone preferences stay on this device. Controller recents are held in memory while
                the phone is open. Optional desktop alerts contain no caller details. The optional
                simulator link sends only the call phase, mute and hold flags to the local simulator.
              </p>
            </section>

            <section>
              <h2 className="lcd-text lcd-amber text-base mb-2">10. Changes to This Policy</h2>
              <p>
                We may update this policy from time to time. The "Last updated" date at the top
                of this page reflects the most recent revision.
              </p>
            </section>
          </div>
        </div>
      </div>
    </div>
  );
}
