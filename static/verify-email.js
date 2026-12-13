const form = document.getElementById('verifyAccountForm');
if (form) {
  const fragment = new URLSearchParams(window.location.hash.slice(1));
  if (fragment.has('verification')) {
    form.elements.token.value = fragment.get('verification') || '';
    window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search);
  }

  const button = form.querySelector('button[type="submit"]');
  button.disabled = !form.elements.token.value;
  if (button.disabled) {
    document.getElementById('verification-page-status').textContent =
      'This link is missing a verification code. Open the full link from the email, or request another below.';
  }
}
