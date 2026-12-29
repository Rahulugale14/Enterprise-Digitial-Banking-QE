export function HelpPage() {
  return (
    <>
      <h1>Help</h1>
      <p><a href="/terms.html" target="_blank" rel="noopener noreferrer" data-testid="terms-link">Terms and conditions (opens in a new tab)</a></p>
      <iframe title="Help centre" src="/help-frame.html" width="100%" height="180" data-testid="help-frame" />
    </>
  );
}
