import './content/style.css';

export default defineContentScript({
  matches: ['<all_urls>'],
  runAt: 'document_start',
  main() {},
});
