import { Link } from 'react-router-dom';

/** Sits outside the phones so they can look like real ones. */
export default function PageFooter() {
  return (
    <footer className="phone-page-footer">
      <Link to="/">Exit</Link>
    </footer>
  );
}
