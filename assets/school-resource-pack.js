(() => {
  'use strict';

  const pack = document.querySelector('[data-pd-resource-pack]');
  const controls = pack?.querySelector('[data-school-pack-controls]');
  const button = controls?.querySelector('[data-copy-school-pack]');
  const status = controls?.querySelector('[data-school-pack-status]');
  if (!button || !status || !navigator.clipboard?.writeText) return;

  const links = [
    ...pack.querySelectorAll('[data-school-pack-link]'),
    ...Array.from(document.querySelectorAll('[data-school-pack-link]')).filter(link => !pack.contains(link))
  ];
  if (!links.length) return;

  button.addEventListener('click', async () => {
    status.textContent = '';
    try {
      const text = [
        'PilotDesk: free aviation tools for students',
        ...links.map(link => {
          const title = (link.querySelector('h3') ?? link).textContent.trim();
          const url = new URL(link.getAttribute('href'), 'https://www.pilot-desk.com/');
          return `${title}: ${url.href}`;
        })
      ].join('\n');
      await navigator.clipboard.writeText(text);
      status.textContent = 'Resource links copied.';
    } catch {
      status.textContent = 'Could not copy. You can still open and share each link individually.';
    }
  });
  controls.hidden = false;
})();
