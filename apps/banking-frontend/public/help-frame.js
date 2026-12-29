document.getElementById('contact-support')?.addEventListener('click', () => {
  const message = document.getElementById('help-msg');
  if (message) message.textContent = 'Support will contact you shortly';
});
